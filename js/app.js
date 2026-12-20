// Pustakam: the library screens (Library, Drive, Offline, Settings).

import { APP_VERSION } from '../config.js'
import * as db from './db.js'
import * as drive from './drive.js'
import * as lib from './library.js'
import * as sync from './sync.js'
import { openBook, openLocal, initReaderUI } from './reader.js'
import { $, $$, esc, icon, cover, toast, sheet, bytes, ago, num, pushLayer, closeLayers } from './ui.js'

const S = {
  tab: 'home',
  libs: [],
  sort: 'title',
  libFilter: '',
  q: '',
  browse: [{ id: 'top', name: 'Drive' }],
  scan: null,
  dl: null,
  reg: null,
}
const known = new Map() // every book currently on screen, by id
const remember = b => { known.set(b.id, b); return b }
const progressMap = new Map()

// ---------------------------------------------------------------- boot
async function boot() {
  registerSW()
  initReaderUI()
  bindChrome()
  await Promise.all([lib.loadIndex(), lib.loadOffline(), loadProgressMap()])
  S.libs = await lib.getLibraries()
  render()
  updateStatus()
  if (drive.hasClientId() && navigator.onLine) startGoogle()
  addEventListener('online', () => { updateStatus(); if (drive.hasClientId()) startGoogle() })
  addEventListener('offline', updateStatus)
  drive.onAuthChange(ok => { updateStatus(); if (ok) afterAuth() })
  sync.events.addEventListener('change', e => {
    updateStatus()
    if (e.detail?.pulled || e.detail?.libsChanged) refreshFromSync(e.detail)
  })
  lib.events.addEventListener('offline', () => {
    if (S.tab === 'offline') render()
    else refreshBadges()
  })
  lib.events.addEventListener('progress', loadProgressMap)
  document.addEventListener('reader-closed', () => { if (S.tab === 'home') renderContinue() })
}

async function loadProgressMap() {
  progressMap.clear()
  for (const p of await db.all('progress')) progressMap.set(p.id, p)
}

function startGoogle() {
  drive.loadGis().then(() => { updateStatus(); if (drive.isAuthorized()) afterAuth() }).catch(() => {})
}

let afterAuthDone = 0
function afterAuth() {
  if (Date.now() - afterAuthDone < 30_000) return
  afterAuthDone = Date.now()
  if (!drive.accountEmail()) drive.about().then(() => { if (S.tab === 'settings') render() }).catch(() => {})
  sync.syncNow().catch(() => {})
  if (S.tab === 'browse' || S.tab === 'home') render()
}

async function refreshFromSync(d) {
  if (d.libsChanged) S.libs = await lib.getLibraries()
  await loadProgressMap()
  if (!isTyping()) render()
}

const isTyping = () => document.activeElement?.id === 'q'

// ---------------------------------------------------------------- chrome
function bindChrome() {
  $('.tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]')
    if (b) go(b.dataset.tab)
  })
  $('#btn-local').onclick = () => $('#local-file').click()
  $('#local-file').onchange = e => {
    const f = e.target.files?.[0]
    if (f) openLocal(f)
    e.target.value = ''
  }
  const v = $('#view')
  document.addEventListener('submit', e => {
    if (!e.target.matches('.cid-form')) return
    e.preventDefault()
    const b = e.target.querySelector('[data-act="save-cid"]')
    if (b) b.click()
  })
  v.addEventListener('click', onViewClick)
  v.addEventListener('contextmenu', e => {
    const el = e.target.closest('[data-book]')
    if (!el) return
    e.preventDefault()
    bookSheet(known.get(el.dataset.book))
  })
  v.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-book]')) {
      e.preventDefault()
      openFromUI(known.get(e.target.dataset.book), e.target)
    }
  })
}

function go(tab) {
  if (S.tab === 'browse' && tab !== 'browse') closeLayers(S.browse.length - 1)
  S.tab = tab
  render()
  scrollTo({ top: 0 })
}

function updateStatus() {
  const el = $('#status')
  const online = navigator.onLine
  let html = ''
  if (!online) html = `<span class="pill off">${icon('cloud_off')} Offline</span>`
  else if (drive.hasClientId() && drive.wasConnected() && !drive.isAuthorized()) {
    html = `<button class="pill warn" id="reconnect">${icon('refresh_cw')} Reconnect Drive</button>`
  } else if (sync.status.state === 'syncing') html = `<span class="pill quiet">${icon('loader_circle', 'spin')} Syncing</span>`
  else if (S.scan) html = `<span class="pill quiet">${icon('loader_circle', 'spin')} Scanning</span>`
  el.innerHTML = html
  const r = $('#reconnect')
  if (r) r.onclick = () => drive.ensureAuth().then(() => toast('Drive connected')).catch(e => toast(e.message))
  $$('.tabs [data-tab]').forEach(b => b.setAttribute('aria-current', b.dataset.tab === S.tab ? 'page' : 'false'))
}

// ---------------------------------------------------------------- clicks
function onViewClick(e) {
  const t = e.target
  const more = t.closest('[data-more]')
  if (more) { e.stopPropagation(); bookSheet(known.get(more.dataset.more)); return }
  const bk = t.closest('[data-book]')
  if (bk) { openFromUI(known.get(bk.dataset.book), bk); return }
  const act = t.closest('[data-act]')
  if (act) { actions[act.dataset.act]?.(act, e); return }
  const folder = t.closest('[data-folder]')
  if (folder) { openFolder({ id: folder.dataset.folder, name: folder.dataset.name }); return }
  const crumb = t.closest('[data-crumb]')
  if (crumb) { closeLayers(S.browse.length - 1 - Number(crumb.dataset.crumb)); return }
  const chip = t.closest('[data-lib]')
  if (chip) { S.libFilter = chip.dataset.lib; renderShelf(); return }
  const sort = t.closest('[data-sort]')
  if (sort) { S.sort = sort.dataset.sort; renderShelf(); return }
}

function openFromUI(book, el) {
  if (!book) return
  let auth
  if (!lib.offline.has(book.id) && lib.kindOf(book.ext) !== 'drive') {
    if (!navigator.onLine) {
      toast("This book isn't saved on this phone yet. Connect to the internet to open it.")
      return
    }
    if (!drive.isAuthorized()) { auth = drive.ensureAuth(); auth.catch(() => {}) }
  }
  openBook(book, { auth, from: el })
}

const actions = {
  connect() {
    drive.ensureAuth().then(() => {
      toast('Google Drive connected')
      S.tab = S.libs.length ? 'home' : 'browse'
      render()
    }).catch(e => toast(e.message))
  },
  'go-browse': () => go('browse'),
  'save-cid'(btn, e) {
    e.preventDefault()
    const v = $('#cid').value.trim()
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(v)) {
      $('#cid-err').textContent = 'That doesn\'t look like a Client ID. It ends with ".apps.googleusercontent.com".'
      return
    }
    drive.setClientId(v)
    toast('Client ID saved')
    render()
    startGoogle()
  },
  'open-local': () => $('#local-file').click(),
  'add-lib'(btn) {
    const f = S.browse[S.browse.length - 1]
    const auth = drive.ensureAuth()
    auth.catch(() => {})
    lib.addLibrary({ id: f.id, name: f.name }).then(libs => {
      S.libs = libs
      sync.soon(5000)
      renderBrowse()
      startScan([libs.find(l => l.id === f.id)], auth)
    })
  },
  'keep-folder'() {
    const f = S.browse[S.browse.length - 1]
    const books = (S.folderBooks || []).filter(b => lib.kindOf(b.ext) !== 'drive')
    if (!books.length) { toast('No readable books directly in this folder.'); return }
    const total = books.reduce((s, b) => s + (b.size || 0), 0)
    const s = sheet(`<h2 class="sh-title">Keep this folder offline?</h2>
      <p class="sh-text">Download <b>${num(books.length)} books</b> (${bytes(total)}) from <b>${esc(f.name)}</b> so you can read them without internet. Books inside its subfolders aren't included.</p>
      <p class="sh-text quiet">Books kept offline are never removed to save space. You can remove them from the Offline tab.</p>
      <div class="sh-actions"><button class="btn ghost" data-close>Not now</button><button class="btn" id="kf-go">${icon('download')} Download</button></div>`)
    $('#kf-go', s.panel).onclick = () => {
      const auth = drive.isAuthorized() ? null : drive.ensureAuth()
      s.close()
      downloadBooks(books, { pinned: true, auth })
    }
  },
  'refresh-folder': () => renderBrowse(),
  'rescan'(btn) {
    const l = S.libs.find(x => x.id === btn.dataset.id)
    const auth = drive.ensureAuth()
    auth.catch(() => {})
    startScan(l ? [l] : S.libs, auth)
  },
  'rescan-all'() {
    const auth = drive.ensureAuth()
    auth.catch(() => {})
    startScan(S.libs, auth)
  },
  'cancel-scan': () => S.scan?.abort.abort(),
  'remove-lib'(btn) {
    const l = S.libs.find(x => x.id === btn.dataset.id)
    if (!l) return
    const s = sheet(`<h2 class="sh-title">Remove “${esc(l.name)}” from the library?</h2>
      <p class="sh-text">Its ${num(l.count)} books disappear from search and the Library tab. Nothing is deleted from Google Drive, and books you downloaded stay on this device.</p>
      <div class="sh-actions"><button class="btn ghost" data-close>Keep it</button><button class="btn danger" id="rl-go">Remove</button></div>`)
    $('#rl-go', s.panel).onclick = async () => {
      S.libs = await lib.removeLibrary(l.id)
      if (S.libFilter === l.id) S.libFilter = ''
      await lib.loadIndex()
      sync.soon(4000)
      s.close()
      render()
    }
  },
  'sync-now'() {
    const go2 = () => sync.syncNow().then(ok => { toast(ok ? 'Synced' : 'Not synced'); render() }).catch(e => toast(e.message))
    if (drive.isAuthorized()) go2()
    else drive.ensureAuth().then(go2).catch(e => toast(e.message))
  },
  'sign-out'() {
    drive.signOut()
    toast('Signed out of Google. Your downloads stay on this device.')
    render()
  },
  'change-cid'() {
    const s = sheet(`<h2 class="sh-title">Google Client ID</h2>
      <form class="cid-form"><label class="field"><span>Client ID</span><input id="cid" value="${esc(drive.getClientId())}" autocomplete="off" spellcheck="false"></label>
      <p class="err" id="cid-err"></p>
      <div class="sh-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" data-act="save-cid">Save</button></div></form>`)
    s.panel.addEventListener('click', e => {
      const a = e.target.closest('[data-act="save-cid"]')
      if (a) { actions['save-cid'](a, e); if (drive.hasClientId()) s.close() }
    })
  },
  'clear-auto'() {
    lib.listFiles().then(async files => {
      for (const f of files) if (!f.pinned) await lib.removeFile(f.id)
      toast('Removed books that were only saved automatically')
      render()
    })
  },
  'update-app'() {
    if (!S.reg) { location.reload(); return }
    S.reg.update().then(() => {
      if (S.reg.waiting) S.reg.waiting.postMessage('skipWaiting')
      else toast(`You have the latest version (${APP_VERSION})`)
    })
  },
  'erase'() {
    const s = sheet(`<h2 class="sh-title">Erase Pustakam from this device?</h2>
      <p class="sh-text">Removes downloaded books, the library list, reading positions stored here and your sign-in. Your Google Drive is not touched, and reading positions synced to Drive come back when you sign in again.</p>
      <div class="sh-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn danger" id="er-go">Erase</button></div>`)
    $('#er-go', s.panel).onclick = async () => {
      drive.signOut()
      for (const n of ['kv', 'books', 'files', 'progress']) await db.clear(n)
      localStorage.clear()
      location.reload()
    }
  },
}

// ---------------------------------------------------------------- render
function render() {
  updateStatus()
  const v = $('#view')
  v.dataset.tab = S.tab
  if (S.tab === 'home') renderHome()
  else if (S.tab === 'browse') renderBrowse()
  else if (S.tab === 'offline') renderOffline()
  else renderSettings()
}

// ---------- home / library ----------
function setupHTML() {
  return `<section class="intro">
    ${stackArt()}
    <h1>All your books from Google Drive, on any phone or PC</h1>
    <p>One-time setup. Paste the Google Client ID you created (the setup guide that came with Pustakam shows every step).</p>
    <form class="cid-form">
      <label class="field"><span>Google Client ID</span><input id="cid" placeholder="123456789-abc.apps.googleusercontent.com" autocomplete="off" spellcheck="false" inputmode="url"></label>
      <p class="err" id="cid-err"></p>
      <button class="btn big" data-act="save-cid">Save and continue</button>
    </form>
    <p class="fine">While creating it, add this address under <b>Authorized JavaScript origins</b>:<br><code class="origin">${esc(location.origin)}</code></p>
    <button class="btn ghost" data-act="open-local">${icon('file_up')} Read a file from this device instead</button>
  </section>`
}

function connectHTML() {
  return `<section class="intro">
    ${stackArt()}
    <h1>Connect your Google Drive</h1>
    <p>Pustakam reads your books straight from Drive. It can't change or delete anything there: it only asks to read files, plus a private folder where it keeps your reading positions in sync.</p>
    <button class="btn big" data-act="connect">${icon('cloud_check')} Connect Google Drive</button>
    <p class="fine">Google may warn that the app isn't verified. That's expected for an app you made yourself: tap <b>Advanced</b>, then <b>Go to Pustakam</b>.</p>
    <button class="btn ghost" data-act="open-local">${icon('file_up')} Read a file from this device</button>
  </section>`
}

function stackArt() {
  const fake = [
    { id: 'a1', title: 'భారతీయ సాహిత్యం', ext: 'pdf' },
    { id: 'b2', title: 'Marketing Management', ext: 'epub' },
    { id: 'c3', title: 'Business Statistics', ext: 'pdf' },
  ]
  return `<div class="stack-art" aria-hidden="true">${fake.map(cover2 => cover(cover2)).join('')}</div>`
}

async function renderHome() {
  const v = $('#view')
  if (!drive.hasClientId()) { v.innerHTML = setupHTML(); return }
  if (!drive.wasConnected() && !lib.indexSize()) { v.innerHTML = connectHTML(); return }
  const n = lib.indexSize()
  v.innerHTML = `
    <div class="searchbar"><label class="search">${icon('search')}<input id="q" type="search" enterkeyhint="search" placeholder="${n ? `Search ${num(n)} books` : 'Search your books'}" value="${esc(S.q)}" autocomplete="off" spellcheck="false"><button class="ib clear" id="q-clear" aria-label="Clear search" ${S.q ? '' : 'hidden'}>${icon('x')}</button></label></div>
    <div id="scan-slot">${scanHTML()}</div>
    <div id="results" hidden></div>
    <div id="home-main">
      <section id="continue"></section>
      ${S.libs.length ? '' : `<section class="card nudge">
        <h2>Choose the folders that hold your books</h2>
        <p>Open the Drive tab, go into a folder such as <i>Books</i> or <i>Telugu Books</i>, and tap <b>Add to library</b>. Pustakam then lists every book inside it, subfolders included.</p>
        <button class="btn" data-act="go-browse">${icon('folder_open')} Choose folders</button></section>`}
      ${S.libs.length ? `<section class="shelf" id="shelf"></section>` : ''}
    </div>`
  const q = $('#q')
  let tmr = 0
  q.addEventListener('input', () => {
    S.q = q.value
    $('#q-clear').hidden = !S.q
    clearTimeout(tmr)
    tmr = setTimeout(renderResults, 110)
  })
  $('#q-clear').onclick = () => { q.value = ''; S.q = ''; $('#q-clear').hidden = true; renderResults(); q.focus() }
  renderContinue()
  if (S.libs.length) renderShelf()
  if (S.q) renderResults()
}

async function renderContinue() {
  const el = $('#continue')
  if (!el) return
  const rec = (await lib.recent(14)).filter(p => p.fraction < 0.995 || Date.now() - p.t < 86400e3 * 3)
  if (!rec.length) { el.innerHTML = ''; return }
  el.innerHTML = `<h2 class="sec">Continue reading</h2>
    <div class="hscroll">${rec.map(p => {
      const b = remember(lib.bookById(p.id) ? { ...lib.bookById(p.id) } : { id: p.id, name: p.name, title: p.title, ext: p.ext, folder: p.folder, size: p.size })
      return `<div class="book cont" data-book="${esc(b.id)}" tabindex="0" role="button" aria-label="${esc(b.title)}">
        ${cover(b, { progress: p.fraction, offline: lib.offline.has(b.id) })}
        <div class="bmeta"><b>${Math.round(p.fraction * 100)}%</b>${p.total && p.ext === 'pdf' ? ` · page ${num(p.page)} of ${num(p.total)}` : ''}<br><span>${esc(ago(p.t))}</span></div>
      </div>`
    }).join('')}</div>`
}

function shelfList() {
  let list = lib.loadIndexSync()
  if (S.libFilter) list = list.filter(b => b.libId === S.libFilter)
  if (S.sort === 'recent') list = [...list].sort((a, b) => (b.modified || '').localeCompare(a.modified || ''))
  return list
}

let shelfIO = null
function renderShelf() {
  const el = $('#shelf')
  if (!el) return
  const list = shelfList()
  const total = lib.indexSize()
  const unscanned = S.libs.filter(l => !l.scannedAt)
  el.innerHTML = `
    <div class="shelf-head">
      <h2 class="sec">${S.libFilter ? esc(S.libs.find(l => l.id === S.libFilter)?.name || 'Library') : 'All books'} <span class="count">${num(list.length)}</span></h2>
      <div class="seg sm" role="group" aria-label="Sort"><button data-sort="title" class="${S.sort === 'title' ? 'on' : ''}">A–Z</button><button data-sort="recent" class="${S.sort === 'recent' ? 'on' : ''}">Newest</button></div>
    </div>
    ${S.libs.length > 1 ? `<div class="chips"><button data-lib="" class="${!S.libFilter ? 'on' : ''}">All <span>${num(total)}</span></button>${S.libs.map(l =>
      `<button data-lib="${esc(l.id)}" class="${S.libFilter === l.id ? 'on' : ''}">${esc(l.name)} <span>${num(l.count)}</span></button>`).join('')}</div>` : ''}
    ${!list.length ? `<div class="empty">${unscanned.length
      ? `<p>${esc(unscanned.map(l => l.name).join(', '))} ${unscanned.length > 1 ? "haven't" : "hasn't"} been scanned yet.</p><button class="btn" data-act="rescan-all">${icon('refresh_cw')} Scan now</button>`
      : '<p>No books here yet.</p>'}</div>` : ''}
    <div class="grid" id="grid"></div>
    <div id="more" class="more"></div>`
  let shown = 0
  const grid = $('#grid')
  const step = () => {
    const next = list.slice(shown, shown + 60)
    grid.insertAdjacentHTML('beforeend', next.map(bookTile).join(''))
    shown += next.length
    if (shown >= list.length) shelfIO?.disconnect()
  }
  shelfIO?.disconnect()
  step()
  shelfIO = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) step() }, { rootMargin: '900px' })
  shelfIO.observe($('#more'))
}

function bookTile(b) {
  remember(b)
  const p = progressMap.get(b.id)
  return `<div class="book" data-book="${esc(b.id)}" tabindex="0" role="button" aria-label="${esc(b.title)}">
    ${cover(b, { progress: p?.fraction || 0, offline: lib.offline.has(b.id) })}
    <div class="bmeta"><span>${esc(b.folder || '')}</span></div>
  </div>`
}

function bookRow(b, { more = true } = {}) {
  remember(b)
  const p = progressMap.get(b.id)
  const off = lib.offline.has(b.id)
  const f = lib.FORMATS[b.ext]
  return `<div class="row" data-book="${esc(b.id)}" tabindex="0" role="button">
    ${cover(b)}
    <span class="rt"><b>${esc(b.title)}</b><small>${esc(f?.label || b.ext.toUpperCase())}${b.size ? ' · ' + bytes(b.size) : ''}${p ? ` · ${Math.round(p.fraction * 100)}% read` : ''}${b.path || b.folder ? ' · ' + esc(b.path || b.folder) : ''}</small></span>
    ${off ? `<span class="dot-off" title="Available offline">${icon('check')}</span>` : ''}
    ${f?.kind === 'drive' ? `<span class="tag">Opens in Drive</span>` : ''}
    ${more ? `<button class="ib more" data-more="${esc(b.id)}" aria-label="More for ${esc(b.title)}">${icon('ellipsis_vertical')}</button>` : ''}
  </div>`
}

function renderResults() {
  const r = $('#results')
  const main = $('#home-main')
  if (!r) return
  if (!S.q.trim()) { r.hidden = true; main.hidden = false; return }
  const hits = lib.search(S.q)
  main.hidden = true
  r.hidden = false
  r.innerHTML = hits.length
    ? `<p class="hits">${hits.length >= 300 ? 'Top 300' : num(hits.length)} ${hits.length === 1 ? 'book' : 'books'}</p><div class="rows">${hits.map(b => bookRow(b)).join('')}</div>`
    : `<div class="empty"><p>No book titles match “${esc(S.q)}”.</p>${S.libs.length ? '' : '<p>Add a folder to your library first, from the Drive tab.</p>'}</div>`
}

function refreshBadges() {
  $$('#view [data-book]').forEach(el => {
    const on = lib.offline.has(el.dataset.book)
    const c = el.querySelector('.cover')
    if (!c) return
    const badge = c.querySelector('.badge')
    if (on && !badge) c.insertAdjacentHTML('beforeend', `<span class="badge" title="Available offline">${icon('check')}</span>`)
    if (!on && badge) badge.remove()
  })
}

// ---------- scanning ----------
function scanHTML() {
  const s = S.scan
  if (!s) return ''
  return `<div class="scanbar" role="status">
    <span class="sb-ink"><i style="animation-duration:${1.2}s"></i></span>
    <span class="sb-text"><b>Scanning ${esc(s.name)}</b><small>${num(s.folders)} folders · ${num(s.books)} books found</small></span>
    <button class="btn ghost sm" data-act="cancel-scan">Stop</button>
  </div>`
}

async function startScan(libs, auth) {
  if (S.scan) { toast('A scan is already running'); return }
  libs = libs.filter(Boolean)
  if (!libs.length) return
  try { await auth } catch (e) { toast(e.message); return }
  const abort = new AbortController()
  let totalBooks = 0
  for (const l of libs) {
    S.scan = { name: l.name, folders: 0, books: 0, abort }
    paintScan()
    try {
      const r = await lib.scanLibrary(l, {
        signal: abort.signal,
        onProgress: p => { S.scan.folders = p.folders; S.scan.books = p.books; paintScan() },
      })
      totalBooks += r.books
    } catch (e) {
      S.scan = null
      paintScan()
      if (e.name === 'AbortError') toast('Scan stopped')
      else toast(`Scan of ${l.name} stopped: ${e.message}`)
      return
    }
  }
  S.scan = null
  S.libs = await lib.getLibraries()
  await lib.loadIndex()
  toast(`Found ${num(totalBooks)} books in ${libs.length === 1 ? libs[0].name : libs.length + ' folders'}`)
  render()
}

function paintScan() {
  const slot = $('#scan-slot')
  if (slot) slot.innerHTML = scanHTML()
  updateStatus()
}

// ---------- browse Drive ----------
function openFolder(f) {
  S.browse.push(f)
  pushLayer(() => { S.browse.pop(); if (S.tab === 'browse') renderBrowse() })
  renderBrowse()
  scrollTo({ top: 0 })
}

async function renderBrowse() {
  const v = $('#view')
  if (S.tab !== 'browse') return
  const top = S.browse[S.browse.length - 1]
  const crumbs = S.browse.length > 1
    ? `<nav class="crumbs" aria-label="Folder path">${S.browse.map((f, i) => i === S.browse.length - 1
      ? `<span aria-current="page">${esc(f.name)}</span>`
      : `<button data-crumb="${i}">${esc(f.name)}</button>${icon('chevron_right')}`).join('')}</nav>` : ''

  if (!drive.hasClientId()) { v.innerHTML = setupHTML(); return }

  if (top.id === 'top') {
    v.innerHTML = `<div class="bhead"><h1>Google Drive</h1><p class="sub">Open a folder and tap <b>Add to library</b> to bring its books into search.</p></div>
      ${!drive.isAuthorized() && navigator.onLine ? `<div class="card nudge"><p>${drive.wasConnected() ? 'Your Drive session ended (Google signs you out every hour).' : 'Drive isn\'t connected yet.'}</p><button class="btn" data-act="connect">${icon('cloud_check')} ${drive.wasConnected() ? 'Reconnect' : 'Connect'} Google Drive</button></div>` : ''}
      <div id="scan-slot">${scanHTML()}</div>
      <div class="rows folders">
        ${folderRow({ id: 'root', name: 'My Drive' }, 'folder')}
        ${folderRow({ id: 'shared', name: 'Shared with me' }, 'users')}
      </div>
      ${S.libs.length ? `<h2 class="sec">In your library</h2><div class="rows folders">${S.libs.map(l => folderRow(l, 'library', `${num(l.count)} books · scanned ${ago(l.scannedAt)}`)).join('')}</div>` : ''}`
    return
  }

  const inLib = S.libs.some(l => l.id === top.id)
  const canAdd = !['root', 'shared'].includes(top.id)
  v.innerHTML = `${crumbs}
    <div class="bhead"><h1>${esc(top.name)}</h1>
      <div class="bactions">
        ${canAdd ? (inLib
    ? `<span class="pill ok">${icon('check')} In library</span>`
    : `<button class="btn" data-act="add-lib">${icon('folder_plus')} Add to library</button>`) : ''}
        ${navigator.onLine ? `<button class="btn ghost" data-act="keep-folder">${icon('download')} Keep offline</button>` : ''}
        <button class="ib" data-act="refresh-folder" aria-label="Refresh">${icon('rotate_cw')}</button>
      </div></div>
    <div id="scan-slot">${scanHTML()}</div>
    <div id="blist"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>`

  let res = null
  let err = null
  try {
    res = await lib.listFolder(top.id, { fresh: true })
  } catch (e) { err = e }
  if (S.tab !== 'browse' || S.browse[S.browse.length - 1] !== top) return
  if (err && !(err instanceof drive.AuthError) && !(err instanceof drive.OfflineError)) {
    $('#blist').innerHTML = `<div class="empty"><p>${esc(err.message)}</p></div>`
    return
  }
  if (err) res = await lib.listFolder(top.id, { fresh: false })
  const bl = $('#blist')
  if (!res) {
    bl.innerHTML = `<div class="empty">${navigator.onLine
      ? `<p>Reconnect to Google Drive to open this folder.</p><button class="btn" data-act="connect">${icon('refresh_cw')} Reconnect</button>`
      : '<p>You\'re offline and this folder hasn\'t been opened before.</p>'}</div>`
    return
  }
  const items = res.items.map(lib.resolveItem)
  const folders = items.filter(lib.isFolder)
  const files = items.filter(i => !lib.isFolder(i))
  const books = files.filter(f => lib.formatOf(f.name)).map(f => lib.bookFrom(f, top.name))
  S.folderBooks = books
  const other = files.length - books.length
  bl.innerHTML = `
    ${res.cached ? `<p class="hits">${icon('cloud_off')} Saved list from ${esc(ago(res.at))}</p>` : ''}
    ${folders.length ? `<div class="rows folders">${folders.map(f => folderRow(f)).join('')}</div>` : ''}
    ${books.length ? `<h2 class="sec">${num(books.length)} ${books.length === 1 ? 'book' : 'books'}</h2><div class="rows">${books.map(b => bookRow(b)).join('')}</div>` : ''}
    ${other ? `<p class="hits">${num(other)} other ${other === 1 ? 'file' : 'files'} here can't be read by Pustakam.</p>` : ''}
    ${!folders.length && !books.length ? '<div class="empty"><p>This folder has no books or folders.</p></div>' : ''}`
}

function folderRow(f, ic = 'folder', sub = '') {
  return `<button class="row folder" data-folder="${esc(f.id)}" data-name="${esc(f.name)}">
    <span class="fic">${icon(ic)}</span><span class="rt"><b>${esc(f.name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${icon('chevron_right', 'chev')}</button>`
}

// ---------- book actions ----------
async function bookSheet(b) {
  if (!b) return
  const [f, p] = await Promise.all([lib.getFile(b.id), lib.getProgress(b.id)])
  const fmt = lib.FORMATS[b.ext]
  const local = b.id.startsWith('local:')
  const s = sheet(`
    <div class="bs-head">${cover(b, { progress: p?.fraction || 0 })}
      <div><h2>${esc(b.title)}</h2>
      <p>${esc(b.path || b.folder || '')}</p>
      <p class="quiet">${esc(fmt?.label || b.ext.toUpperCase())}${b.size ? ' · ' + bytes(b.size) : ''}${p ? ` · ${Math.round(p.fraction * 100)}% read, ${esc(ago(p.t))}` : ''}</p></div></div>
    <div class="bs-actions">
      <button class="btn big" id="bs-read">${icon('book_open')} ${p ? 'Continue reading' : fmt?.kind === 'drive' ? 'Open in Google Drive' : 'Read'}</button>
      ${fmt?.kind === 'drive' ? '' : f
    ? `<label class="toggle"><span><b>Keep offline</b><small>Saved on this device · ${bytes(f.size)}</small></span><input type="checkbox" id="bs-pin" ${f.pinned ? 'checked' : ''}><i></i></label>
           <button class="btn ghost" id="bs-rm">${icon('trash_2')} Remove from this device</button>`
    : `<button class="btn ghost" id="bs-dl">${icon('download')} Keep offline</button>`}
      ${p ? `<button class="btn ghost" id="bs-forget">${icon('rotate_cw')} Start from the beginning</button>` : ''}
      ${local ? '' : `<a class="btn ghost" href="${drive.driveUrl(b.id)}" target="_blank" rel="noopener">${icon('external_link')} Open in Google Drive</a>`}
    </div>`)
  const P = s.panel
  $('#bs-read', P).onclick = () => {
    const card = $(`#view [data-book="${CSS.escape(b.id)}"]`)
    let auth
    if (!lib.offline.has(b.id) && !drive.isAuthorized() && navigator.onLine && fmt?.kind !== 'drive') { auth = drive.ensureAuth(); auth.catch(() => {}) }
    s.close()
    setTimeout(() => openBook(b, { auth, from: card }), 60)
  }
  $('#bs-pin', P)?.addEventListener('change', e => lib.setPinned(b.id, e.target.checked).then(() => persist()))
  const rm = $('#bs-rm', P)
  if (rm) rm.onclick = async () => { await lib.removeFile(b.id); s.close(); toast('Removed from this device') }
  const dl = $('#bs-dl', P)
  if (dl) dl.onclick = () => {
    if (!navigator.onLine) { toast("You're offline"); return }
    const auth = drive.isAuthorized() ? null : drive.ensureAuth()
    auth?.catch(() => {})
    s.close()
    downloadBooks([b], { pinned: true, auth })
  }
  const fg = $('#bs-forget', P)
  if (fg) fg.onclick = async () => { await lib.forgetProgress(b.id); s.close(); render() }
}

async function persist() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist() } catch { /* ignore */ }
}

async function downloadBooks(books, { pinned, auth }) {
  if (S.dl) { toast('Another download is running. Try again when it finishes.'); return }
  try { await auth } catch (e) { toast(e.message); return }
  const abort = new AbortController()
  S.dl = { abort }
  const t = toast(`Saving 1 of ${books.length}…`, { sticky: true, action: 'Stop', onAction: () => abort.abort() })
  persist()
  let ok = 0
  try {
    for (let i = 0; i < books.length; i++) {
      const b = books[i]
      if (lib.offline.has(b.id)) { if (pinned) await lib.setPinned(b.id, true); ok++; continue }
      const blob = await drive.download(b.id, {
        signal: abort.signal, size: b.size,
        onProgress: (got, total) => t.update(`Saving ${i + 1} of ${books.length} · ${total ? Math.round(got / total * 100) + '%' : bytes(got)}`),
      })
      await lib.saveFile(b, blob, { pinned })
      ok++
    }
    toast(books.length === 1 ? 'Saved for offline reading' : `${num(ok)} books saved for offline reading`)
  } catch (e) {
    toast(e.name === 'AbortError' ? `Stopped. ${num(ok)} saved.` : `Download stopped: ${e.message}`)
  } finally {
    S.dl = null
  }
}

// ---------- offline ----------
async function renderOffline() {
  const v = $('#view')
  const files = await lib.listFiles()
  const limit = await lib.cacheLimit()
  const pinned = files.filter(f => f.pinned).reduce((s, f) => s + f.size, 0)
  const auto = files.filter(f => !f.pinned).reduce((s, f) => s + f.size, 0)
  let est = null
  try { est = await navigator.storage?.estimate?.() } catch { /* ignore */ }
  if (S.tab !== 'offline') return
  const free = est?.quota ? Math.max(0, est.quota - est.usage) : 0
  const scale = Math.max(limit + pinned, pinned + auto, 1)
  for (const f of files) remember({ ...f, folder: f.folder })
  v.innerHTML = `
    <div class="bhead"><h1>On this device</h1><p class="sub">Every book you open is saved here so it opens again without internet.</p></div>
    <section class="meter-card">
      <div class="meter" role="img" aria-label="${bytes(pinned + auto)} used by books">
        <i class="m-pin" style="width:${pinned / scale * 100}%"></i><i class="m-auto" style="width:${auto / scale * 100}%"></i>
      </div>
      <div class="legend">
        <span><i class="k-pin"></i><b>${bytes(pinned)}</b> kept offline</span>
        <span><i class="k-auto"></i><b>${bytes(auto)}</b> of ${bytes(limit)} recently opened</span>
      </div>
      <p class="fine">When recently opened books pass ${bytes(limit)}, the oldest are removed. Books you keep offline are never removed. ${free ? `This browser can still use about ${bytes(free)}.` : ''} Change the limit in Settings.</p>
    </section>
    ${files.length ? `<div class="rows">${files.map(f => `
      <div class="row" data-book="${esc(f.id)}" tabindex="0" role="button">
        ${cover(f)}
        <span class="rt"><b>${esc(f.title || f.name)}</b><small>${bytes(f.size)} · opened ${esc(ago(f.lastOpened))}</small></span>
        <button class="ib pin ${f.pinned ? 'on' : ''}" data-act="toggle-pin" data-id="${esc(f.id)}" aria-pressed="${f.pinned}" aria-label="${f.pinned ? 'Kept offline (tap to stop keeping it)' : 'Keep offline'}" title="${f.pinned ? 'Kept offline' : 'Keep offline'}">${icon('pin')}</button>
        <button class="ib" data-act="rm-file" data-id="${esc(f.id)}" aria-label="Remove from this device">${icon('trash_2')}</button>
      </div>`).join('')}</div>
      ${auto ? `<button class="btn ghost" data-act="clear-auto">${icon('trash_2')} Remove recently opened books</button>` : ''}`
    : `<div class="empty roomy">${stackArt()}<p>Nothing saved yet. Open a book, or use <b>Keep offline</b> on a book or a whole folder before you travel.</p></div>`}`
}

actions['toggle-pin'] = async (btn, e) => {
  e.stopPropagation()
  const on = !btn.classList.contains('on')
  await lib.setPinned(btn.dataset.id, on)
  if (on) persist()
  render()
}
actions['rm-file'] = async (btn, e) => {
  e.stopPropagation()
  await lib.removeFile(btn.dataset.id)
  render()
}

// ---------- settings ----------
async function renderSettings() {
  const v = $('#view')
  const limitMB = await db.getSetting('cacheLimitMB', 512)
  const email = drive.accountEmail()
  if (S.tab !== 'settings') return
  const lim = [256, 512, 1024, 2048, 5120, 10240]
  v.innerHTML = `
    <div class="bhead"><h1>Settings</h1></div>
    <section class="group">
      <h2 class="sec">Google account</h2>
      <div class="item"><span><b>${drive.isAuthorized() || email ? esc(email || 'Connected') : 'Not connected'}</b><small>${drive.isAuthorized() ? 'Connected now' : drive.wasConnected() ? 'Session ended, reconnect when you need Drive' : 'Connect to read books from Drive'}</small></span>
      ${drive.wasConnected() ? `<button class="btn ghost sm" data-act="sign-out">${icon('log_out')} Sign out</button>` : `<button class="btn sm" data-act="connect">Connect</button>`}</div>
      <div class="item"><span><b>Reading positions</b><small>${sync.status.state === 'error' ? 'Last sync failed: ' + esc(sync.status.error) : 'Synced ' + esc(ago(sync.status.last))} · shared by every device signed in to this account</small></span>
      <button class="btn ghost sm" data-act="sync-now">${icon('refresh_cw')} Sync now</button></div>
    </section>
    <section class="group">
      <h2 class="sec">Library folders</h2>
      ${S.libs.length ? S.libs.map(l => `<div class="item"><span><b>${esc(l.name)}</b><small>${num(l.count)} books · scanned ${esc(ago(l.scannedAt))}</small></span>
        <span class="btns"><button class="ib" data-act="rescan" data-id="${esc(l.id)}" aria-label="Scan ${esc(l.name)} again">${icon('refresh_cw')}</button>
        <button class="ib" data-act="remove-lib" data-id="${esc(l.id)}" aria-label="Remove ${esc(l.name)}">${icon('trash_2')}</button></span></div>`).join('')
    : '<p class="fine">No folders yet.</p>'}
      <div class="item plain"><button class="btn ghost sm" data-act="go-browse">${icon('folder_plus')} Add a folder</button>
      ${S.libs.length ? `<button class="btn ghost sm" data-act="rescan-all">${icon('refresh_cw')} Scan all again</button>` : ''}</div>
      <p class="fine">Added new books to Drive? Scan again to see them here.</p>
    </section>
    <section class="group">
      <h2 class="sec">Storage</h2>
      <label class="item"><span><b>Space for recently opened books</b><small>Books you keep offline don't count</small></span>
      <select id="limit">${lim.map(m => `<option value="${m}" ${m === limitMB ? 'selected' : ''}>${m >= 1024 ? m / 1024 + ' GB' : m + ' MB'}</option>`).join('')}</select></label>
    </section>
    <section class="group">
      <h2 class="sec">This app</h2>
      <div class="item"><span><b>Read a file from this device</b><small>PDF, EPUB, MOBI, AZW3, FB2, CBZ, TXT, DOCX</small></span><button class="btn ghost sm" data-act="open-local">${icon('file_up')} Open</button></div>
      <div class="item"><span><b>Google Client ID</b><small class="mono">${esc(drive.getClientId().slice(0, 18))}…${drive.clientIdFromConfig() ? ' (from config.js)' : ''}</small></span><button class="btn ghost sm" data-act="change-cid">Change</button></div>
      <div class="item"><span><b>Version ${esc(APP_VERSION)}</b><small>Updates arrive by themselves when you're online</small></span><button class="btn ghost sm" data-act="update-app">Check now</button></div>
      <div class="item"><span><b>Erase from this device</b><small>Downloads, library list and sign-in</small></span><button class="btn ghost sm danger" data-act="erase">Erase</button></div>
    </section>
    <p class="fine center">Pustakam uses pdf.js, foliate-js and mammoth.js (open source).</p>`
  $('#limit').onchange = async e => {
    await db.setSetting('cacheLimitMB', Number(e.target.value))
    const removed = await lib.enforceLimit()
    toast(removed.length ? `Limit saved. Removed ${removed.length} older ${removed.length === 1 ? 'book' : 'books'}.` : 'Limit saved')
  }
}

// ---------------------------------------------------------------- service worker
function registerSW() {
  if (!('serviceWorker' in navigator)) return
  const hadController = !!navigator.serviceWorker.controller
  navigator.serviceWorker.register('sw.js').then(reg => {
    if (!reg) return
    S.reg = reg
    const offer = w => toast('A new version of Pustakam is ready', { action: 'Update', sticky: true, onAction: () => w.postMessage('skipWaiting') })
    if (reg.waiting && hadController) offer(reg.waiting)
    reg.addEventListener('updatefound', () => {
      const w = reg.installing
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w) })
    })
  }).catch(e => console.warn('SW', e))
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return
    reloading = true
    location.reload()
  })
}

boot().catch(e => {
  console.error(e)
  $('#view').innerHTML = `<div class="empty"><p><b>Pustakam couldn't start.</b></p><p>${esc(e.message)}</p></div>`
})
