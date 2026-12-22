// Keeps reading positions and the list of library folders the same on every
// device, using one small JSON file in the app's private Drive folder
// (appDataFolder). It never touches your books.

import * as db from './db.js'
import * as drive from './drive.js'

const NAME = 'pustakam-sync.json'
let timer = 0
let running = null
export const status = { last: 0, state: 'idle', error: '' }
export const events = new EventTarget()
const emit = detail => events.dispatchEvent(new CustomEvent('change', { detail }))

db.getSetting('lastSync', 0).then(v => { status.last = v })

export function soon(ms = 15_000) {
  clearTimeout(timer)
  timer = setTimeout(() => syncNow().catch(() => {}), ms)
}

const compact = p => ({
  t: p.t, f: Math.round((p.fraction || 0) * 10000) / 10000, pg: p.page || 0, n: p.total || 0,
  c: p.cfi || '', d: p.done || 0, nm: p.name, ti: p.title, x: p.ext, fo: p.folder || '', s: p.size || 0,
})
const expand = (id, r) => ({
  id, t: r.t, fraction: r.f, page: r.pg, total: r.n, cfi: r.c, done: r.d || 0,
  name: r.nm, title: r.ti, ext: r.x, folder: r.fo, size: r.s,
})

export function syncNow({ keepalive = false } = {}) {
  if (running) return running
  if (!drive.isAuthorized() || !navigator.onLine) {
    status.state = 'waiting'
    emit({})
    return Promise.resolve(false)
  }
  running = (async () => {
    status.state = 'syncing'
    emit({})
    try {
      let fileId = await db.get('kv', 'syncFileId')
      let remote = null
      if (fileId) {
        try { remote = await drive.appRead(fileId) } catch (e) {
          if (/\(404\)/.test(e.message)) fileId = null
          else throw e
        }
      }
      if (!fileId) {
        const f = await drive.appFind(NAME)
        if (f) { fileId = f.id; remote = await drive.appRead(fileId) }
      }
      remote = remote && typeof remote === 'object' ? remote : {}
      const rp = remote.progress || {}

      // reading positions: newest wins, per book
      const local = new Map((await db.all('progress')).map(p => [p.id, p]))
      const merged = { ...rp }
      const toLocal = []
      let push = !fileId
      for (const [id, p] of local) {
        const r = rp[id]
        if (!r || (p.t || 0) > (r.t || 0)) { merged[id] = compact(p); push = true }
      }
      for (const [id, r] of Object.entries(rp)) {
        const p = local.get(id)
        if (!p || (r.t || 0) > (p.t || 0)) toLocal.push(expand(id, r))
      }
      if (toLocal.length) await db.putMany('progress', toLocal)

      // library folders: the newer list wins
      const libsAt = await db.getSetting('libsAt', 0)
      let libsChanged = false
      if ((remote.libsAt || 0) > libsAt && Array.isArray(remote.libs)) {
        const mine = new Map((await db.getSetting('libraries', [])).map(l => [l.id, l]))
        const next = remote.libs.map(l => ({ count: 0, scannedAt: 0, ...mine.get(l.id), id: l.id, name: l.name }))
        await db.setSetting('libraries', next)
        await db.setSetting('libsAt', remote.libsAt)
        libsChanged = true
      } else if (libsAt > (remote.libsAt || 0)) push = true

      // pinned folders: the newer list wins
      const pinsAt = await db.getSetting('pinsAt', 0)
      if ((remote.pinsAt || 0) > pinsAt && Array.isArray(remote.pins)) {
        await db.setSetting('pins', remote.pins)
        await db.setSetting('pinsAt', remote.pinsAt)
        libsChanged = true
      } else if (pinsAt > (remote.pinsAt || 0)) push = true

      // bookmarks: newest list wins, per book
      const bmLocal = await db.getSetting('bookmarks', {})
      const bmRemote = remote.bookmarks || {}
      const bmMerged = { ...bmRemote }
      let bmChanged = false
      for (const [id, b] of Object.entries(bmLocal)) {
        if (!bmRemote[id] || (b.t || 0) > (bmRemote[id].t || 0)) { bmMerged[id] = b; push = true }
      }
      for (const [id, b] of Object.entries(bmRemote)) {
        if (!bmLocal[id] || (b.t || 0) > (bmLocal[id].t || 0)) { bmLocal[id] = b; bmChanged = true }
      }
      if (bmChanged) await db.setSetting('bookmarks', bmLocal)

      // reading time: each device owns its own numbers; keep the larger count for each day
      const stLocal = await db.getSetting('readStats', {})
      const stRemote = remote.readStats || {}
      let stChanged = false
      for (const [dev, days] of Object.entries(stRemote)) {
        const mine = stLocal[dev] || (stLocal[dev] = {})
        for (const [k, v] of Object.entries(days)) if ((mine[k] || 0) < v) { mine[k] = v; stChanged = true }
      }
      for (const [dev, days] of Object.entries(stLocal)) {
        const theirs = stRemote[dev] || {}
        for (const [k, v] of Object.entries(days)) if ((theirs[k] || 0) < v) push = true
      }
      if (stChanged) await db.setSetting('readStats', stLocal)
      // keep about a year of daily totals
      const cutoff = new Date(Date.now() - 400 * 86400e3).toISOString().slice(0, 10)
      for (const days of Object.values(stLocal)) for (const k of Object.keys(days)) if (k < cutoff) delete days[k]

      if (push) {
        const libs = await db.getSetting('libraries', [])
        const out = {
          v: 1, at: Date.now(), progress: merged,
          libs: libs.map(l => ({ id: l.id, name: l.name })),
          libsAt: Math.max(libsAt, remote.libsAt || 0),
          pins: await db.getSetting('pins', []),
          pinsAt: Math.max(pinsAt, remote.pinsAt || 0),
          bookmarks: bmMerged,
          readStats: stLocal,
        }
        fileId = await drive.appWrite(fileId, NAME, out, { keepalive })
        await db.put('kv', fileId, 'syncFileId')
      }
      status.last = Date.now()
      status.state = 'ok'
      status.error = ''
      await db.setSetting('lastSync', status.last)
      emit({ pulled: toLocal.length + (bmChanged || stChanged ? 1 : 0), libsChanged })
      return true
    } catch (e) {
      status.state = 'error'
      status.error = e.message
      emit({})
      throw e
    } finally {
      running = null
    }
  })()
  return running
}
