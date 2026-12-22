// The library: which file types we read, scanning Drive folders into a local
// index, searching it, the offline file cache, and reading positions.

import * as db from './db.js'
import * as drive from './drive.js'

// kind: which reader opens it. 'drive' = listed, but opened in Google Drive.
export const FORMATS = {
  pdf: { label: 'PDF', kind: 'pdf' },
  epub: { label: 'EPUB', kind: 'ebook' },
  mobi: { label: 'MOBI', kind: 'ebook' },
  azw: { label: 'AZW', kind: 'ebook' },
  azw3: { label: 'AZW3', kind: 'ebook' },
  kf8: { label: 'KF8', kind: 'ebook' },
  prc: { label: 'PRC', kind: 'ebook' },
  fb2: { label: 'FB2', kind: 'ebook' },
  fbz: { label: 'FBZ', kind: 'ebook' },
  'fb2.zip': { label: 'FB2', kind: 'ebook' },
  cbz: { label: 'CBZ', kind: 'ebook' },
  txt: { label: 'TXT', kind: 'text' },
  md: { label: 'MD', kind: 'text' },
  docx: { label: 'DOCX', kind: 'docx' },
  djvu: { label: 'DJVU', kind: 'drive' },
  cbr: { label: 'CBR', kind: 'drive' },
  doc: { label: 'DOC', kind: 'drive' },
  rtf: { label: 'RTF', kind: 'drive' },
}

export function extOf(name = '') {
  const n = name.toLowerCase()
  if (n.endsWith('.fb2.zip')) return 'fb2.zip'
  const i = n.lastIndexOf('.')
  return i > 0 ? n.slice(i + 1) : ''
}
export const formatOf = name => FORMATS[extOf(name)] || null
export const kindOf = ext => FORMATS[ext]?.kind || 'drive'

export function titleOf(name = '') {
  const e = extOf(name)
  const t = e ? name.slice(0, -(e.length + 1)) : name
  return t.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || name
}

export const norm = s => (s || '').toLowerCase().normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[_\-.,:;()[\]{}'"!?]+/g, ' ').replace(/\s+/g, ' ').trim()

const FOLDER = 'application/vnd.google-apps.folder'
const SHORTCUT = 'application/vnd.google-apps.shortcut'
export const isFolder = f => f.mimeType === FOLDER

// A Drive shortcut points at another file or folder: use the target instead.
export function resolveItem(f) {
  if (f.mimeType === SHORTCUT && f.shortcutDetails?.targetId) {
    return { ...f, id: f.shortcutDetails.targetId, mimeType: f.shortcutDetails.targetMimeType, shortcut: true }
  }
  return f
}

// Turn a Drive file into the book record the app uses everywhere.
export function bookFrom(item, folderName = '', extra = {}) {
  const ext = extOf(item.name)
  const title = titleOf(item.name)
  return {
    id: item.id, name: item.name, title, ext,
    size: Number(item.size) || 0, modified: item.modifiedTime || '',
    folder: folderName, thumb: item.thumbnailLink || '',
    key: norm(title), fkey: norm(folderName), ...extra,
  }
}

const slim = f => ({
  id: f.id, name: f.name, mimeType: f.mimeType, size: f.size, modifiedTime: f.modifiedTime,
  thumbnailLink: f.thumbnailLink, shortcutDetails: f.shortcutDetails,
})

// ---------- folder listings (cached for offline browsing) ----------
export async function listFolder(id, { fresh = true } = {}) {
  if (fresh && navigator.onLine && drive.isAuthorized()) {
    const items = (await drive.listChildren(id)).map(slim)
    await db.put('kv', { at: Date.now(), items }, 'list:' + id)
    return { items, cached: false }
  }
  const c = await db.get('kv', 'list:' + id)
  if (c) return { items: c.items, cached: true, at: c.at }
  return null
}

// ---------- libraries ----------
export const getLibraries = () => db.getSetting('libraries', [])
export async function setLibraries(libs) {
  await db.setSetting('libraries', libs)
  await db.setSetting('libsAt', Date.now())
}

export async function addLibrary(folder) {
  const libs = await getLibraries()
  if (!libs.some(l => l.id === folder.id)) libs.push({ id: folder.id, name: folder.name, count: 0, scannedAt: 0 })
  await setLibraries(libs)
  return libs
}

export async function removeLibrary(id) {
  const libs = (await getLibraries()).filter(l => l.id !== id)
  await setLibraries(libs)
  const old = await db.byIndex('books', 'libId', id)
  await db.delMany('books', old.map(b => b.id))
  index = null
  return libs
}

// Walk every folder under the library root and record each readable file.
export async function scanLibrary(lib, { onProgress, signal } = {}) {
  const queue = [{ id: lib.id, path: [], ids: [] }]
  const seen = new Set([lib.id])
  const books = new Map()
  let folders = 0
  let active = 0

  async function handle({ id, path, ids }) {
    if (signal?.aborted) throw new DOMException('Scan cancelled', 'AbortError')
    const items = (await drive.listChildren(id, signal)).map(slim)
    await db.put('kv', { at: Date.now(), items }, 'list:' + id)
    const folderName = path.length ? path[path.length - 1] : lib.name
    for (const raw of items) {
      const it = resolveItem(raw)
      if (isFolder(it)) {
        if (!seen.has(it.id)) {
          seen.add(it.id)
          queue.push({ id: it.id, path: [...path, it.name], ids: [...ids, id] })
        }
      } else if (formatOf(it.name) && !books.has(it.id)) {
        books.set(it.id, bookFrom(it, folderName, {
          folderId: id, anc: [...ids, id], path: [lib.name, ...path].join(' / '), libId: lib.id,
        }))
      }
    }
    folders++
    onProgress?.({ folders, pending: queue.length + active - 1, books: books.size })
  }

  await new Promise((resolve, reject) => {
    let failed = false
    const pump = () => {
      if (failed) return
      while (active < 4 && queue.length) {
        const job = queue.shift()
        active++
        handle(job).then(() => {
          active--
          if (!queue.length && !active) resolve()
          else pump()
        }, e => { failed = true; reject(e) })
      }
      if (!queue.length && !active) resolve()
    }
    pump()
  })

  // a book reachable from two library folders stays with the one that found it first
  const libIds = new Set((await getLibraries()).map(l => l.id))
  for (const b of await db.all('books')) {
    if (b.libId !== lib.id && libIds.has(b.libId)) books.delete(b.id)
  }
  const old = await db.byIndex('books', 'libId', lib.id)
  const gone = old.filter(b => !books.has(b.id)).map(b => b.id)
  if (gone.length) await db.delMany('books', gone)
  await db.putMany('books', [...books.values()])

  const libs = await getLibraries()
  const l = libs.find(x => x.id === lib.id)
  if (l) { l.count = books.size; l.scannedAt = Date.now(); l.folders = folders }
  await db.setSetting('libraries', libs) // counts are local; don't bump libsAt
  index = null
  return { books: books.size, folders }
}

// ---------- pinned folders ----------
export const getPins = () => db.getSetting('pins', [])
export async function setPins(pins) {
  await db.setSetting('pins', pins)
  await db.setSetting('pinsAt', Date.now())
}
export async function togglePin(folder) {
  const pins = await getPins()
  const i = pins.findIndex(p => p.id === folder.id)
  if (i >= 0) pins.splice(i, 1)
  else pins.push({ id: folder.id, name: folder.name })
  await setPins(pins)
  return i < 0
}
// books inside a folder, its subfolders included (needs a scan made by this version)
export function booksUnder(id) {
  return (index || []).filter(b => b.libId === id || b.folderId === id || b.anc?.includes(id))
}

// ---------- index + search ----------
let index = null
let byId = new Map()

export async function loadIndex() {
  if (index) return index
  index = await db.all('books')
  const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  index.sort((a, b) => coll.compare(a.title, b.title))
  byId = new Map(index.map(b => [b.id, b]))
  return index
}
export const loadIndexSync = () => index || []
export const bookById = id => byId.get(id)
export const indexSize = () => index?.length || 0

export function search(q, limit = 300) {
  const tokens = norm(q).split(' ').filter(Boolean)
  if (!tokens.length || !index) return []
  const out = []
  for (const b of index) {
    let score = 0
    if (tokens.every(t => b.key.includes(t))) score = b.key.startsWith(tokens[0]) ? 3 : 2
    else if (tokens.every(t => b.key.includes(t) || b.fkey.includes(t))) score = 1
    if (score) out.push([score, b])
  }
  out.sort((a, b) => b[0] - a[0])
  return out.slice(0, limit).map(x => x[1])
}

// ---------- offline files ----------
export const offline = new Set()
export const events = new EventTarget()
const changed = () => events.dispatchEvent(new Event('offline'))

export async function loadOffline() {
  offline.clear()
  for (const k of await db.keys('files')) offline.add(k)
}

export const getFile = id => db.get('files', id)

export async function saveFile(book, blob, { pinned = false } = {}) {
  const prev = await db.get('files', book.id)
  await db.put('files', {
    id: book.id, blob, size: blob.size, name: book.name, title: book.title, ext: book.ext,
    folder: book.folder || '', savedAt: Date.now(), lastOpened: Date.now(), pinned: pinned || !!prev?.pinned,
  })
  offline.add(book.id)
  await enforceLimit([book.id])
  changed()
}

export async function touchFile(id) {
  const f = await db.get('files', id)
  if (f) { f.lastOpened = Date.now(); await db.put('files', f) }
}

export async function setPinned(id, pinned) {
  const f = await db.get('files', id)
  if (!f) return false
  f.pinned = pinned
  await db.put('files', f)
  if (!pinned) await enforceLimit([])
  changed()
  return true
}

export async function removeFile(id) {
  await db.del('files', id)
  offline.delete(id)
  changed()
}

export async function listFiles() {
  const files = await db.all('files')
  return files.map(({ blob, ...rest }) => rest).sort((a, b) => b.lastOpened - a.lastOpened)
}

export const cacheLimit = async () => (await db.getSetting('cacheLimitMB', 512)) * 1048576

// Remove the least recently opened unpinned books until under the limit.
export async function enforceLimit(keep = []) {
  const limit = await cacheLimit()
  const files = await listFiles()
  let auto = files.filter(f => !f.pinned).reduce((s, f) => s + f.size, 0)
  if (auto <= limit) return []
  const removed = []
  for (const f of [...files].reverse()) {
    if (auto <= limit) break
    if (f.pinned || keep.includes(f.id)) continue
    await db.del('files', f.id)
    offline.delete(f.id)
    auto -= f.size
    removed.push(f)
  }
  if (removed.length) changed()
  return removed
}

// ---------- reading positions ----------
export const getProgress = id => db.get('progress', id)

// A book counts as finished once you reach its last page; it stays finished
// until you mark it unread or start it again.
export const atEnd = pos => (pos.total > 1 && pos.page >= pos.total) || (pos.fraction || 0) >= 0.985

export async function saveProgress(book, pos) {
  const prev = await db.get('progress', book.id)
  const rec = {
    id: book.id, name: book.name, title: book.title, ext: book.ext,
    folder: book.folder || '', size: book.size || 0,
    fraction: Math.max(0, Math.min(1, pos.fraction || 0)),
    page: pos.page || 0, total: pos.total || 0, cfi: pos.cfi || '', t: Date.now(),
    done: prev?.done || (atEnd(pos) ? Date.now() : 0),
  }
  await db.put('progress', rec)
  events.dispatchEvent(new Event('progress'))
  return rec
}

export async function recent(limit = 12) {
  const all = await db.all('progress')
  return all.sort((a, b) => b.t - a.t).slice(0, limit)
}

export async function forgetProgress(id) {
  await db.del('progress', id)
  events.dispatchEvent(new Event('progress'))
}

export async function setFinished(book, on) {
  const prev = await db.get('progress', book.id)
  const rec = {
    fraction: 0, page: 0, total: 0, cfi: '', ...prev,
    id: book.id, name: book.name, title: book.title, ext: book.ext, folder: book.folder || '', size: book.size || 0,
    done: on ? Date.now() : 0, t: Date.now(),
  }
  await db.put('progress', rec)
  events.dispatchEvent(new Event('progress'))
}

// ---------- bookmarks: { bookId: { t, list: [{ id, fraction, cfi, page, label, toc, at }] } } ----------
export async function getBookmarks(id) {
  const all = await db.getSetting('bookmarks', {})
  return all[id]?.list || []
}
export async function setBookmarks(id, list) {
  const all = await db.getSetting('bookmarks', {})
  all[id] = { t: Date.now(), list }
  await db.setSetting('bookmarks', all)
}

// ---------- reading time, per device so syncing never counts a minute twice ----------
// stats: { deviceId: { 'YYYY-MM-DD': seconds } }
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export async function deviceId() {
  let id = await db.getSetting('deviceId', '')
  if (!id) { id = Math.random().toString(36).slice(2, 10); await db.setSetting('deviceId', id) }
  return id
}
export async function addReadingTime(sec) {
  const dev = await deviceId()
  const all = await db.getSetting('readStats', {})
  const mine = all[dev] || (all[dev] = {})
  const k = dayKey()
  mine[k] = (mine[k] || 0) + sec
  await db.setSetting('readStats', all)
}
export async function readingSummary() {
  const all = await db.getSetting('readStats', {})
  const days = {}
  for (const dev of Object.values(all)) for (const [k, v] of Object.entries(dev)) days[k] = (days[k] || 0) + v
  const today = dayKey()
  let week = 0, streak = 0
  const d = new Date()
  for (let i = 0; i < 7; i++) { week += days[dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i))] || 0 }
  for (let i = days[today] ? 0 : 1; i < 3650; i++) {
    if ((days[dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i))] || 0) >= 60) streak++
    else break
  }
  return { today: days[today] || 0, week, streak }
}
