// Pustakam: the library screens (Library, Drive, Offline, Settings).

import { looksHTML, applyLook, currentLook, syncThemeColor, STYLES } from './look.js'
import { APP_VERSION } from '../config.js'
import * as db from './db.js'
import * as drive from './drive.js'
import * as lib from './library.js'
import * as sync from './sync.js'
import { openBook, openLocal, initReaderUI } from './reader.js'
import { $, $$, esc, icon, cover, toast, sheet, popMenu, toneOf, bytes, ago, num, pushLayer, closeLayers } from './ui.js'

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
  layout: 'grid',
  pins: [],
  folderFilter: null,
}
const known = new Map() // every book currently on screen, by id
const remember = b => { known.set(b.id, b); return b }
const progressMap = new Map()

// ---------------------------------------------------------------- boot
// Books opened with "Open with Pustakam" (PC) or shared to it (Android)
function takeIncomingFiles() {
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async params => {
      const h = params.files?.[0]
      if (!h) return
      try { openLocal(await h.getFile()) } catch (e) { toast(e.message) }
    })
  }
  const q = new URLSearchParams(location.search)
  if (!q.has('shared')) return
  history.replaceState(history.state, '', location.pathname)
  if (q.get('shared') === '0') { toast("That share didn't include a book file."); return }
  caches.open('pk-share').then(async c => {
    const r = await c.match('./shared-book')
    if (!r) return
    const blob = await r.blob()
    const name = decodeURIComponent(r.headers.get('x-name') || 'book')
    await c.delete('./shared-book')
    openLocal(new File([blob], name, { type: blob.type }))
  }).catch(e => toast(e.message))
}

async function boot() {
  syncThemeColor()
  registerSW()
  initReaderUI()
  bindChrome()
  await Promise.all([lib.loadIndex(), lib.loadOffline(), loadProgressMap()])
  S.libs = await lib.getLibraries()
  S.pins = await lib.getPins()
  S.layout = await db.getSetting('layout', 'grid')
  render()
  updateStatus()
  takeIncomingFiles()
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
  document.addEventListener('reader-closed', () => setTimeout(async () => {
    await loadProgressMap()
    refreshBadges()
    if (S.tab === 'home') renderContinue()
  }, 400))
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
  if (d.libsChanged) { S.libs = await lib.getLibraries(); S.pins = await lib.getPins() }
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
  // drop a book file anywhere on the window (laptop) to read it
  let dragN = 0, hint = null
  const isFiles = e => [...(e.dataTransfer?.types || [])].includes('Files')
  addEventListener('dragenter', e => {
    if (!isFiles(e)) return
    e.preventDefault()
    if (dragN++ === 0) { hint = document.createElement('div'); hint.className = 'drop-hint'; hint.textContent = 'Drop a book to read it'; document.body.append(hint) }
  })
  addEventListener('dragover', e => { if (isFiles(e)) e.preventDefault() })
  addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; hint?.remove(); hint = null } })
  addEventListener('drop', e => {
    if (!isFiles(e)) return
    e.preventDefault()
    dragN = 0; hint?.remove(); hint = null
    const f = e.dataTransfer.files?.[0]
    if (f) openLocal(f)
  })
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
    const fo = e.target.closest('[data-pin], [data-folder]')
    if (fo) {
      const id = fo.dataset.pin || fo.dataset.folder
      if (id === 'root' || id === 'shared') return
      e.preventDefault()
      folderSheet({ id, name: fo.dataset.name }, fo)
      return
    }
    const el = e.target.closest('[data-book]')
    if (!el) return
    e.preventDefault()
    bookSheet(known.get(el.dataset.book), el.querySelector('.cover') || el)
  })
  v.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-book]')) {
      e.preventDefault()
      openFromUI(known.get(e.target.dataset.book), e.target)
    }
  })
}

const TAB_ORDER = ['home', 'browse', 'offline', 'settings']
function go(tab) {
  if (tab === S.tab) { scrollTo({ top: 0, behavior: 'smooth' }); return }
  if (S.tab === 'browse') closeLayers(S.browse.length - 1)
  const dir = TAB_ORDER.indexOf(tab) < TAB_ORDER.indexOf(S.tab) ? 'back' : 'fwd'
  withTransition(() => {
    S.tab = tab
    scrollTo({ top: 0 })
    return render()
  }, dir)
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
  const lay = t.closest('[data-layout]')
  if (lay) { setLayout(lay.dataset.layout); return }
  const look = t.closest('[data-look]')
  if (look) { setLook(look.dataset.look); return }
  const pin = t.closest('[data-pin]')
  if (pin) { openPin({ id: pin.dataset.pin, name: pin.dataset.name }, S.tab); return }
  const more = t.closest('[data-more]')
  if (more) { e.stopPropagation(); bookSheet(known.get(more.dataset.more), more); return }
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

function setLook(id) {
  if (id === currentLook()) return
  withTransition(() => {
    applyLook(id)
    $$('[data-look]').forEach(b => b.setAttribute('aria-checked', b.dataset.look === id))
  }, 'fade')
  toast(STYLES.find(s => s.id === id).name)
}

async function setLayout(id) {
  if (id === S.layout) return
  S.layout = id
  db.setSetting('layout', id)
  await withTransition(() => {
    $$('[data-layout]').forEach(b => b.setAttribute('aria-checked', b.dataset.layout === id))
    if (S.tab === 'home') { if (S.q.trim()) renderResults(); else renderShelf() }
    else if (S.tab === 'browse') {
      const box = $('#blist .books')
      if (box) { box.className = booksClass(); box.innerHTML = booksHTML(S.folderBooks || []) }
    }
  })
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
  async 'pin-folder'() {
    const f = S.browse[S.browse.length - 1]
    await togglePin({ id: f.id, name: f.name })
    renderBrowse()
  },
  'clear-folder'() {
    S.folderFilter = null
    withTransition(() => { const p = $('.pins'); if (p) p.outerHTML = pinsHTML('home'); renderShelf() })
  },
  'folder-in-drive'() {
    const f = S.folderFilter
    if (!f) return
    S.folderFilter = null
    openPin(f, 'browse')
    render()
  },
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
  if (S.tab === 'home') return renderHome()
  if (S.tab === 'browse') return renderBrowse()
  if (S.tab === 'offline') return renderOffline()
  return renderSettings()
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

// ---------- layouts ----------
const LAYOUTS = [
  { id: 'grid', label: 'Grid', ic: 'grid_3x3' },
  { id: 'large', label: 'Large covers', ic: 'grid_2x2' },
  { id: 'list', label: 'List', ic: 'list' },
  { id: 'shelf', label: 'Shelf', ic: 'library_big' },
]
function layoutSwitch() {
  return `<div class="lswitch" role="radiogroup" aria-label="Layout">${LAYOUTS.map(l =>
    `<button role="radio" aria-checked="${S.layout === l.id}" data-layout="${l.id}" title="${l.label}" aria-label="${l.label}">${icon(l.ic)}</button>`).join('')}</div>`
}
const booksClass = () => `books L-${S.layout}`
const booksHTML = list => S.layout === 'list' ? list.map(b => bookRow(b)).join('') : list.map(bookTile).join('')

// Animate a screen change. dir: 'fwd' / 'back' slide sideways, 'fade' cross-fades.
function withTransition(fn, dir = 'fade') {
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const root = document.documentElement
    root.dataset.dir = dir
    const t = document.startViewTransition(fn)
    t.finished.finally(() => { if (root.dataset.dir === dir) delete root.dataset.dir })
    return t.updateCallbackDone
  }
  return Promise.resolve(fn())
}

// ---------- pinned folders ----------
const FOLDER_HUES = [36, 205, 352, 268, 150, 18]
function folderHue(id) {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return FOLDER_HUES[h % FOLDER_HUES.length]
}
const isPinned = id => S.pins.some(p => p.id === id)
function pinCount(id) {
  const l = S.libs.find(x => x.id === id)
  if (l) return l.count
  return lib.booksUnder(id).length
}
function pinsHTML(where) {
  if (!S.pins.length) {
    return where === 'home' && S.libs.length
      ? `<p class="pin-hint">${icon('pin')} Pin the folders you open most. In the Drive tab, open a folder and tap <b>Pin</b>.</p>` : ''
  }
  return `<section class="pins"><h2 class="sec">Pinned</h2>
    <div class="desk${S.pins.length === 1 ? ' one' : ''}">${S.pins.map((p, i) => {
      const n = pinCount(p.id)
      const active = S.folderFilter?.id === p.id
      const tall = S.pins.length > 2 && i % 3 === 0
      return `<button class="dcard${active ? ' on' : ''}${tall ? ' tall' : ''}" data-pin="${esc(p.id)}" data-name="${esc(p.name)}" data-tone="${toneOf(p.id)}" aria-pressed="${active}">
        <span class="dc-art">${icon('folder_open')}</span>
        <b>${esc(p.name)}</b><small>${n ? num(n) + (n === 1 ? ' book' : ' books') : 'Folder'}</small>
      </button>`
    }).join('')}</div></section>`
}

async function togglePin(folder) {
  const on = await lib.togglePin(folder)
  S.pins = await lib.getPins()
  if (!on && S.folderFilter?.id === folder.id) S.folderFilter = null
  sync.soon(5000)
  toast(on ? `Pinned ${folder.name}` : `Unpinned ${folder.name}`)
  return on
}

function openPin(p, where) {
  const inLibrary = lib.booksUnder(p.id).length > 0
  if (where === 'home' && inLibrary) {
    S.folderFilter = S.folderFilter?.id === p.id ? null : p
    withTransition(() => { $('.pins')?.outerHTML && ($('.pins').outerHTML = pinsHTML('home')); renderShelf() })
      .then(() => { if (S.folderFilter) $('#shelf')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) })
    return
  }
  // not scanned into the library: open it in the Drive tab
  if (S.tab !== 'browse') { S.tab = 'browse'; S.browse = [{ id: 'top', name: 'Drive' }]; updateStatus() }
  else closeLayers(S.browse.length - 1)
  setTimeout(() => openFolder({ id: p.id, name: p.name }), S.browse.length > 1 ? 120 : 0)
}

function folderSheet(f, anchor) {
  const pinned = isPinned(f.id)
  const inLib = S.libs.some(l => l.id === f.id)
  const n = pinCount(f.id)
  popMenu(anchor || document.body, {
    title: f.name, sub: n ? `${num(n)} books in your library` : 'Google Drive folder',
    items: [
      { label: 'Open', icon: 'folder_open', primary: true, onClick: () => setTimeout(() => openPin(f, S.tab), 250) },
      { label: pinned ? 'Unpin' : 'Pin to the top', icon: pinned ? 'pin_off' : 'pin', onClick: () => togglePin(f).then(() => render()) },
      !inLib && !['root', 'shared'].includes(f.id) && {
        label: 'Add to library', icon: 'folder_plus',
        onClick: () => {
          const auth = drive.ensureAuth()
          auth.catch(() => {})
          lib.addLibrary({ id: f.id, name: f.name }).then(libs => {
            S.libs = libs
            sync.soon(5000)
            startScan([libs.find(l => l.id === f.id)], auth)
          })
        },
      },
    ],
  })
}

// ---------- home / library ----------
function greeting() {
  const h = new Date().getHours()
  const part = h < 4 ? 'Reading late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
  const name = (localStorage.getItem('pk.name') || '').split(' ')[0]
  return name ? `${part}, ${name}` : part
}

async function renderHome() {
  const v = $('#view')
  if (!drive.hasClientId()) { v.innerHTML = setupHTML(); return }
  if (!drive.wasConnected() && !lib.indexSize()) { v.innerHTML = connectHTML(); return }
  const n = lib.indexSize()
  const off = lib.offline.size
  v.innerHTML = `
    <section class="hero">
      <p class="hi">${esc(greeting())}</p>
      <h1>Your library</h1>
      <p class="sum">${n ? `${num(n)} books${off ? `, ${num(off)} on this device` : ''}` : 'Empty so far'}<span id="readtime"></span></p>
      <label class="search">${icon('search')}<input id="q" type="search" enterkeyhint="search" placeholder="${n ? 'Search titles' : 'Search your books'}" value="${esc(S.q)}" autocomplete="off" spellcheck="false"><button class="ib clear" id="q-clear" aria-label="Clear search" ${S.q ? '' : 'hidden'}>${icon('x')}</button></label>
    </section>
    <div id="scan-slot">${scanHTML()}</div>
    <div id="results" hidden></div>
    <div id="home-main">
      ${pinsHTML('home')}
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

const dur = sec => sec < 3600 ? `${Math.max(1, Math.round(sec / 60))} min` : `${Math.floor(sec / 3600)} h ${Math.round(sec % 3600 / 60)} min`
async function renderReadTime() {
  const el = $('#readtime')
  if (!el) return
  const r = await lib.readingSummary()
  const bits = []
  if (r.today >= 60) bits.push(`read ${dur(r.today)} today`)
  else if (r.week >= 60) bits.push(`${dur(r.week)} this week`)
  if (r.streak >= 2) bits.push(`<span class="streak">${icon('flame')} ${r.streak}-day streak</span>`)
  el.innerHTML = bits.length ? ' · ' + bits.join(' · ') : ''
}

async function renderContinue() {
  renderReadTime()
  const el = $('#continue')
  if (!el) return
  const rec = (await lib.recent(20)).filter(p => (p.fraction > 0 || p.page > 0) && (!p.done || Date.now() - p.done < 86400e3 * 2)).slice(0, 14)
  if (!rec.length) { el.innerHTML = ''; return }
  el.innerHTML = `<h2 class="sec">Continue reading</h2>
    <div class="hscroll">${rec.map(p => {
      const b = remember(lib.bookById(p.id) ? { ...lib.bookById(p.id) } : { id: p.id, name: p.name, title: p.title, ext: p.ext, folder: p.folder, size: p.size })
      return `<div class="book cont" data-book="${esc(b.id)}" tabindex="0" role="button" aria-label="${esc(b.title)}">
        ${cover(b, { progress: p.fraction, offline: lib.offline.has(b.id), done: !!p.done })}
        <div class="bmeta"><b>${Math.round(p.fraction * 100)}%</b>${p.total && p.ext === 'pdf' ? ` · page ${num(p.page)} of ${num(p.total)}` : ''}<br><span>${esc(ago(p.t))}</span></div>
      </div>`
    }).join('')}</div>`
}

function shelfList() {
  let list = lib.loadIndexSync()
  if (S.folderFilter) list = lib.booksUnder(S.folderFilter.id)
  else if (S.libFilter) list = list.filter(b => b.libId === S.libFilter)
  if (S.sort === 'recent') list = [...list].sort((a, b) => (b.modified || '').localeCompare(a.modified || ''))
  else if (S.sort === 'read') list = [...list].sort((a, b) => (progressMap.get(b.id)?.t || 0) - (progressMap.get(a.id)?.t || 0))
  return list
}

let shelfIO = null
function renderShelf() {
  const el = $('#shelf')
  if (!el) return
  const list = shelfList()
  const total = lib.indexSize()
  const unscanned = S.libs.filter(l => !l.scannedAt)
  const ff = S.folderFilter
  const oldScan = ff && !lib.loadIndexSync().some(b => b.anc)
  const title = ff ? ff.name : S.libFilter ? (S.libs.find(l => l.id === S.libFilter)?.name || 'Library') : 'All books'
  el.innerHTML = `
    <div class="shelf-head">
      <h2 class="sec">${esc(title)} <span class="count">${num(list.length)}</span></h2>
      ${layoutSwitch()}
    </div>
    <div class="shelf-tools">
      ${ff ? `<button class="chipx" data-act="clear-folder">${icon('x')} Show all books</button>
              <button class="chipx" data-act="folder-in-drive">${icon('folder_open')} Open in Drive tab</button>`
    : S.libs.length > 1 ? `<div class="chips"><button data-lib="" class="${!S.libFilter ? 'on' : ''}">All <span>${num(total)}</span></button>${S.libs.map(l =>
      `<button data-lib="${esc(l.id)}" class="${S.libFilter === l.id ? 'on' : ''}">${esc(l.name)} <span>${num(l.count)}</span></button>`).join('')}</div>` : '<span></span>'}
      <div class="seg sm" role="group" aria-label="Sort"><button data-sort="title" class="${S.sort === 'title' ? 'on' : ''}">A–Z</button><button data-sort="recent" class="${S.sort === 'recent' ? 'on' : ''}">Newest</button><button data-sort="read" class="${S.sort === 'read' ? 'on' : ''}">Last read</button></div>
    </div>
    ${oldScan ? `<p class="hits">${icon('refresh_cw')} Books in this folder's subfolders appear after you scan again. <button class="linkbtn" data-act="rescan-all">Scan now</button></p>` : ''}
    ${!list.length ? `<div class="empty">${unscanned.length && !ff
      ? `<p>${esc(unscanned.map(l => l.name).join(', '))} ${unscanned.length > 1 ? "haven't" : "hasn't"} been scanned yet.</p><button class="btn" data-act="rescan-all">${icon('refresh_cw')} Scan now</button>`
      : '<p>No books here yet.</p>'}</div>` : ''}
    <div class="${booksClass()}" id="grid"></div>
    <div id="more" class="more"></div>`
  let shown = 0
  const grid = $('#grid')
  const step = () => {
    const next = list.slice(shown, shown + 60)
    grid.insertAdjacentHTML('beforeend', booksHTML(next))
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
  const f = lib.FORMATS[b.ext]
  const meta = S.layout === 'shelf' ? ''
    : S.layout === 'large'
      ? `<div class="bmeta big"><b>${esc(b.title)}</b><span>${esc(f?.label || b.ext.toUpperCase())}${b.size ? ', ' + bytes(b.size) : ''}${p ? `, ${Math.round(p.fraction * 100)}% read` : ''}</span></div>`
      : `<div class="bmeta"><span>${esc(b.folder || '')}</span></div>`
  return `<div class="book" data-book="${esc(b.id)}" tabindex="0" role="button" aria-label="${esc(b.title)}">
    ${cover(b, { progress: p?.fraction || 0, offline: lib.offline.has(b.id), done: !!p?.done })}${meta}
  </div>`
}

function bookRow(b, { more = true } = {}) {
  remember(b)
  const p = progressMap.get(b.id)
  const off = lib.offline.has(b.id)
  const f = lib.FORMATS[b.ext]
  return `<div class="row" data-book="${esc(b.id)}" tabindex="0" role="button">
    ${cover(b)}
    <span class="rt"><b>${esc(b.title)}</b><small>${esc(f?.label || b.ext.toUpperCase())}${b.size ? ', ' + bytes(b.size) : ''}${p ? `, ${Math.round(p.fraction * 100)}% read` : ''}${b.path || b.folder ? ' in ' + esc(b.path || b.folder) : ''}</small></span>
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
    ? `<div class="shelf-head"><p class="hits">${hits.length >= 300 ? 'Top 300' : num(hits.length)} ${hits.length === 1 ? 'book' : 'books'} match</p>${layoutSwitch()}</div><div class="${booksClass()}">${booksHTML(hits)}</div>`
    : `<div class="empty"><p>No book titles match “${esc(S.q)}”.</p>${S.libs.length ? '' : '<p>Add a folder to your library first, from the Drive tab.</p>'}</div>`
}

function refreshBadges() {
  $$('#view [data-book]').forEach(el => {
    const on = lib.offline.has(el.dataset.book)
    const c = el.querySelector('.cover')
    if (!c) return
    // reading progress and the finished tick
    const p = progressMap.get(el.dataset.book)
    if (!el.classList.contains('row')) {
      const done = !!p?.done, pct = Math.round((p?.fraction || 0) * 100)
      c.querySelector('.pbar')?.remove(); c.querySelector('.done-tick')?.remove()
      if (done) c.insertAdjacentHTML('beforeend', `<i class="pbar done"><b style="width:100%"></b></i><span class="done-tick" title="Finished">${icon('check')}</span>`)
      else if (pct) c.insertAdjacentHTML('beforeend', `<i class="pbar"><b style="width:${pct}%"></b></i>`)
    }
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
    v.innerHTML = `<div class="bhead"><h1>Google Drive</h1><p class="sub">Open a folder, then tap <b>Add to library</b> to bring its books into search, or <b>Pin</b> to keep it at the top.</p></div>
      ${!drive.isAuthorized() && navigator.onLine ? `<div class="card nudge"><p>${drive.wasConnected() ? 'Your Drive session ended (Google signs you out every hour).' : 'Drive isn\'t connected yet.'}</p><button class="btn" data-act="connect">${icon('cloud_check')} ${drive.wasConnected() ? 'Reconnect' : 'Connect'} Google Drive</button></div>` : ''}
      <div id="scan-slot">${scanHTML()}</div>
      ${pinsHTML('browse')}
      <h2 class="sec">Browse</h2>
      <div class="rows folders">
        ${folderRow({ id: 'root', name: 'My Drive' }, 'folder')}
        ${folderRow({ id: 'shared', name: 'Shared with me' }, 'users')}
      </div>
      ${S.libs.length ? `<h2 class="sec">In your library</h2><div class="rows folders">${S.libs.map(l => folderRow(l, 'library', `${num(l.count)} books, scanned ${ago(l.scannedAt)}`)).join('')}</div>` : ''}`
    return
  }

  const inLib = S.libs.some(l => l.id === top.id)
  const canAdd = !['root', 'shared'].includes(top.id)
  const pinned = isPinned(top.id)
  v.innerHTML = `${crumbs}
    <div class="bhead"><h1>${esc(top.name)}</h1>
      <div class="bactions">
        ${canAdd ? (inLib
    ? `<span class="pill ok">${icon('check')} In library</span>`
    : `<button class="btn" data-act="add-lib">${icon('folder_plus')} Add to library</button>`) : ''}
        ${canAdd ? `<button class="btn ghost${pinned ? ' pinned' : ''}" data-act="pin-folder" aria-pressed="${pinned}">${icon('pin')} ${pinned ? 'Pinned' : 'Pin'}</button>` : ''}
        ${navigator.onLine ? `<button class="btn ghost" data-act="keep-folder">${icon('download')} Keep offline</button>` : ''}
        <button class="ib" data-act="refresh-folder" aria-label="Refresh">${icon('refresh_cw')}</button>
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
    ${books.length ? `<div class="shelf-head"><h2 class="sec">${num(books.length)} ${books.length === 1 ? 'book' : 'books'}</h2>${layoutSwitch()}</div><div class="${booksClass()}">${booksHTML(books)}</div>` : ''}
    ${other ? `<p class="hits">${num(other)} other ${other === 1 ? 'file' : 'files'} here can't be read by Pustakam.</p>` : ''}
    ${!folders.length && !books.length ? '<div class="empty"><p>This folder has no books or folders.</p></div>' : ''}`
}

function folderRow(f, ic = 'folder', sub = '') {
  const pinned = isPinned(f.id)
  return `<button class="row folder" data-folder="${esc(f.id)}" data-name="${esc(f.name)}">
    <span class="fic" data-tone="${toneOf(f.id)}">${icon(ic)}</span><span class="rt"><b>${esc(f.name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${pinned ? `<span class="pin-dot" title="Pinned">${icon('pin')}</span>` : ''}${icon('chevron_right', 'chev')}</button>`
}

// ---------- book actions ----------
async function bookSheet(b, anchor) {
  if (!b) return
  const [f, p] = await Promise.all([lib.getFile(b.id), lib.getProgress(b.id)])
  const fmt = lib.FORMATS[b.ext]
  const local = b.id.startsWith('local:')
  const viaDrive = fmt?.kind === 'drive'
  const card = $(`#view [data-book="${CSS.escape(b.id)}"]`)
  popMenu(anchor || card || document.body, {
    title: b.title,
    sub: [fmt?.label || b.ext.toUpperCase(), b.size ? bytes(b.size) : '', p ? `${Math.round(p.fraction * 100)}% read` : ''].filter(Boolean).join(', '),
    items: [
      {
        label: p ? 'Continue reading' : viaDrive ? 'Open in Google Drive' : 'Read', icon: 'book_open', primary: true,
        onClick: () => {
          let auth
          if (!lib.offline.has(b.id) && !drive.isAuthorized() && navigator.onLine && !viaDrive) { auth = drive.ensureAuth(); auth.catch(() => {}) }
          setTimeout(() => openBook(b, { auth, from: card }), 250)
        },
      },
      !viaDrive && (f
        ? { label: 'Keep offline', checked: !!f.pinned, onClick: () => lib.setPinned(b.id, !f.pinned).then(() => { if (!f.pinned) persist(); toast(f.pinned ? 'No longer kept offline' : 'Kept offline') }) }
        : { label: 'Keep offline', icon: 'download', onClick: () => {
          if (!navigator.onLine) { toast("You're offline"); return }
          const auth = drive.isAuthorized() ? null : drive.ensureAuth()
          auth?.catch(() => {})
          downloadBooks([b], { pinned: true, auth })
        } }),
      f && { label: `Remove from this device (${bytes(f.size)})`, icon: 'trash_2', danger: true, onClick: () => lib.removeFile(b.id).then(() => toast('Removed from this device')) },
      !viaDrive && { label: p?.done ? 'Mark as not finished' : 'Mark as finished', icon: p?.done ? 'square' : 'circle_check', onClick: () => lib.setFinished(b, !p?.done).then(loadProgressMap).then(() => { render(); sync.soon(15_000); toast(p?.done ? 'Marked as not finished' : 'Marked as finished') }) },
      p && { label: 'Start from the beginning', icon: 'refresh_cw', onClick: () => lib.forgetProgress(b.id).then(() => render()) },
      !local && { label: 'Open in Google Drive', icon: 'external_link', href: drive.driveUrl(b.id) },
    ],
  })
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
      <h2 class="sec">Look</h2>
      ${looksHTML()}
      <p class="fine">Saved on this device. Books open in the reader's own day, sepia or night colours.</p>
    </section>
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
    <p class="fine center">Pustakam uses pdf.js, foliate-js and mammoth.js. Its look follows the design of Artefact by Chethan616 (MIT or Apache 2.0).</p>`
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
