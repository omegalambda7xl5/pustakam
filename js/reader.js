// The reading screen: gets the book (from the offline store or Drive),
// picks the right reader, and handles the top/bottom bars, contents,
// themes, text size and saving your place.

import * as lib from './library.js'
import * as drive from './drive.js'
import * as sync from './sync.js'
import * as db from './db.js'
import { $, esc, icon, cover, sheet, pushLayer, closeTop, toast, bytes } from './ui.js'

const THEMES = {
  day: { bg: '#ffffff', fg: '#1b1a19', link: '#1d4ed8', dark: false },
  sepia: { bg: '#f1e7d0', fg: '#3a2d1d', link: '#8a4b14', dark: false },
  night: { bg: '#101113', fg: '#cdc8bf', link: '#93b4ff', dark: true, force: true },
}

let cur = null // { book, ctrl, abort, saveTimer, pos }
let prefs = { theme: 'auto', size: 100, flow: 'paginated', invert: false }
db.getSetting('readerPrefs', prefs).then(p => { prefs = { ...prefs, ...p } })

const R = () => $('#reader')
const resolvedTheme = () => prefs.theme === 'auto'
  ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day')
  : prefs.theme
const themePrefs = () => {
  const t = resolvedTheme()
  return { ...THEMES[t], size: prefs.size, flow: prefs.flow, theme: t }
}

function applyTheme() {
  const t = resolvedTheme()
  R().dataset.rtheme = t
  R().toggleAttribute('data-invert', !!prefs.invert)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[t].bg)
  cur?.ctrl?.setPrefs?.(themePrefs())
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (cur) applyTheme() })

function setBars(show) {
  R().classList.toggle('bars', show)
}
let barsTimer = 0
function flashBars() {
  setBars(true)
  clearTimeout(barsTimer)
  barsTimer = setTimeout(() => setBars(false), 2600)
}

function setLoading(on, msg = '', frac = -1) {
  const l = $('#r-load')
  l.hidden = !on
  if (!on) return
  $('.r-msg', l).textContent = msg
  const bar = $('.r-progress', l)
  bar.hidden = frac < 0
  if (frac >= 0) $('b', bar).style.width = Math.round(frac * 100) + '%'
}

async function getBlob(book, auth, signal) {
  const rec = await lib.getFile(book.id)
  if (rec?.blob) { lib.touchFile(book.id); return rec.blob }
  if (!navigator.onLine) throw new Error("This book isn't saved on this device yet, and you're offline. Open it once while online, or tap Keep offline before you travel.")
  if (auth) await auth
  else await drive.ensureAuth()
  setLoading(true, 'Downloading from Google Drive…', 0)
  const blob = await drive.download(book.id, {
    signal, size: book.size,
    onProgress: (got, total) => setLoading(true,
      total ? `Downloading ${bytes(got)} of ${bytes(total)}` : `Downloading ${bytes(got)}`,
      total ? got / total : 0),
  })
  setLoading(true, 'Saving for offline…', 1)
  await lib.saveFile(book, blob)
  return blob
}

const READERS = {
  pdf: () => import('./readers/pdf.js'),
  ebook: () => import('./readers/ebook.js'),
  text: () => import('./readers/text.js'),
  docx: () => import('./readers/text.js'),
}

export async function openBook(book, { auth, from } = {}) {
  const kind = lib.kindOf(book.ext)
  if (kind === 'drive') {
    window.open(drive.driveUrl(book.id), '_blank', 'noopener')
    return
  }
  if (cur) closeTop()

  const r = R()
  const show = () => {
    r.hidden = false
    r.classList.remove('ready')
    $('#r-title').textContent = book.title
    $('#r-sub').textContent = book.folder || ''
    $('#r-pos').textContent = ''
    $('#r-pct').textContent = ''
    $('#r-slider').value = 0
    $('.r-cover', r).innerHTML = cover(book, { big: true })
    setLoading(true, 'Opening…')
    applyTheme()
    setBars(true)
    document.body.classList.add('reading')
  }
  const fromCover = from?.querySelector?.('.cover')
  if (fromCover && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    fromCover.style.viewTransitionName = 'book'
    const t = document.startViewTransition(() => {
      fromCover.style.viewTransitionName = ''
      show()
      $('.r-cover .cover', r).style.viewTransitionName = 'book'
    })
    t.finished.finally(() => { const c = $('.r-cover .cover', r); if (c) c.style.viewTransitionName = '' })
  } else show()

  const abort = new AbortController()
  const me = { book, ctrl: null, abort, saveTimer: 0, pos: null }
  cur = me
  pushLayer(() => closeReader(me))

  try {
    const blob = await getBlob(book, auth, abort.signal)
    if (cur !== me) return
    setLoading(true, 'Opening…')
    const saved = await lib.getProgress(book.id)
    const mod = await READERS[kind]()
    const file = new File([blob], book.name || 'book', { type: blob.type })
    const stage = $('#r-stage')
    stage.innerHTML = ''
    me.ctrl = await mod.open(stage, file, {
      saved, kind,
      prefs: themePrefs(),
      onTap: () => { clearTimeout(barsTimer); setBars(!r.classList.contains('bars')) },
      onRelocate: pos => onRelocate(me, pos),
    })
    if (cur !== me) { me.ctrl.destroy(); return }
    if (me.ctrl.title && (!book.title || book.title === book.name)) $('#r-title').textContent = me.ctrl.title
    setLoading(false)
    r.classList.add('ready')
    flashBars()
    $('#r-toc').hidden = false
    me.ctrl.getToc?.().then(t => { if (cur === me) $('#r-toc').hidden = !t?.length })
  } catch (e) {
    if (cur !== me) return
    if (e.name === 'AbortError') return
    console.error(e)
    setLoading(true, '')
    $('#r-load .r-msg').innerHTML = `<b>Couldn't open this book.</b><br>${esc(e.message || e)}`
    if (e instanceof drive.AuthError) {
      $('#r-load .r-msg').insertAdjacentHTML('beforeend', `<br><button class="btn" id="r-retry">Reconnect Drive and try again</button>`)
      $('#r-retry').onclick = () => {
        const a = drive.ensureAuth()
        closeTop()
        setTimeout(() => openBook(book, { auth: a }), 300)
      }
    }
  }
}

function onRelocate(me, pos) {
  if (cur !== me) return
  me.pos = pos
  $('#r-pos').textContent = pos.label || ''
  $('#r-pct').textContent = Math.round((pos.fraction || 0) * 100) + '%'
  if (!sliding) $('#r-slider').value = Math.round((pos.fraction || 0) * 1000)
  clearTimeout(me.saveTimer)
  me.saveTimer = setTimeout(() => save(me), 1200)
}

async function save(me) {
  clearTimeout(me.saveTimer)
  if (!me.pos) return
  await lib.saveProgress(me.book, me.pos)
  sync.soon(30_000)
}

function closeReader(me) {
  if (cur !== me) return
  cur = null
  me.abort.abort()
  save(me).then(() => sync.soon(2500))
  try { me.ctrl?.destroy() } catch (e) { console.warn(e) }
  const r = R()
  r.hidden = true
  r.classList.remove('bars', 'ready')
  $('#r-stage').innerHTML = ''
  document.body.classList.remove('reading')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', matchMedia('(prefers-color-scheme: dark)').matches ? '#1c2142' : '#c9d2f3')
  document.dispatchEvent(new Event('reader-closed'))
}

export const isOpen = () => !!cur

// ---------- open a file from the phone / PC itself ----------
export async function openLocal(file) {
  const ext = lib.extOf(file.name)
  if (!lib.FORMATS[ext] || lib.kindOf(ext) === 'drive') {
    toast(`Pustakam can't read .${ext || '?'} files yet.`)
    return
  }
  let h = 0
  for (const c of file.name + file.size) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const book = { id: 'local:' + h.toString(36), name: file.name, title: lib.titleOf(file.name), ext, size: file.size, folder: 'On this device' }
  await lib.saveFile(book, file, { pinned: true })
  openBook(book)
}

// ---------- wiring for the bars and sheets ----------
let sliding = false
export function initReaderUI() {
  $('#r-back').onclick = () => closeTop()
  $('#r-cancel').onclick = () => closeTop()
  const slider = $('#r-slider')
  slider.addEventListener('input', () => {
    sliding = true
    $('#r-pct').textContent = Math.round(slider.value / 10) + '%'
    clearTimeout(barsTimer)
  })
  slider.addEventListener('change', () => {
    sliding = false
    cur?.ctrl?.goToFraction(slider.value / 1000)
  })
  $('#r-toc').onclick = showToc
  $('#r-aa').onclick = showSettings
  document.addEventListener('keydown', e => {
    if (!cur?.ctrl || e.target.matches?.('input,textarea')) return
    if (['ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); cur.ctrl.next() }
    else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); cur.ctrl.prev() }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && cur) {
      save(cur).then(() => sync.syncNow({ keepalive: true }).catch(() => {}))
    }
  })
}

async function showToc() {
  const me = cur
  if (!me?.ctrl) return
  const toc = await me.ctrl.getToc()
  if (!toc?.length) { toast('This book has no table of contents.'); return }
  const flat = []
  const walk = (items, depth) => {
    for (const it of items) {
      flat.push({ it, depth })
      if (it.subitems?.length && depth < 3) walk(it.subitems, depth + 1)
    }
  }
  walk(toc, 0)
  const current = me.pos?.toc || ''
  const s = sheet(`<h2 class="sh-title">Contents</h2><ol class="toc">${flat.map(({ it, depth }, i) =>
    `<li><button data-i="${i}" style="--d:${depth}" class="${it.label?.trim() === current.trim() && current ? 'on' : ''}">${esc(it.label?.trim() || 'Untitled')}</button></li>`).join('')}</ol>`,
  { cls: 'tall' })
  $('.toc .on', s.panel)?.scrollIntoView({ block: 'center' })
  s.panel.addEventListener('click', e => {
    const b = e.target.closest('button[data-i]')
    if (!b) return
    const { it } = flat[+b.dataset.i]
    s.close()
    setTimeout(() => me.ctrl?.goToToc(it), 120)
  })
}

async function showSettings() {
  const me = cur
  if (!me?.ctrl) return
  const k = me.ctrl.kind
  const f = await lib.getFile(me.book.id)
  const themeBtns = ['auto', 'day', 'sepia', 'night'].map(t =>
    `<button class="sw sw-${t}${prefs.theme === t ? ' on' : ''}" data-theme="${t}" aria-pressed="${prefs.theme === t}"><i></i>${t[0].toUpperCase() + t.slice(1)}</button>`).join('')
  const s = sheet(`
    <h2 class="sh-title">Reading</h2>
    <div class="row-lbl">Page colour</div>
    <div class="swatches">${themeBtns}</div>
    ${k === 'pdf' ? `
      <div class="row-lbl">Zoom <span class="hint">or pinch / double-tap the page</span></div>
      <div class="stepper"><button data-z="out" aria-label="Zoom out">${icon('zoom_out')}</button><button data-z="fit" class="wide">${icon('move_horizontal')} Fit width</button><button data-z="in" aria-label="Zoom in">${icon('zoom_in')}</button></div>
      <label class="toggle"><span><b>Invert colours at night</b><small>White text on black. Good for plain text, bad for scans and photos</small></span><input type="checkbox" id="r-inv" ${prefs.invert ? 'checked' : ''}><i></i></label>` : ''}
    ${k !== 'pdf' && !me.ctrl.fixed ? `
      <div class="row-lbl">Text size</div>
      <div class="stepper"><button data-s="-" aria-label="Smaller text">A−</button><output id="r-size">${prefs.size}%</output><button data-s="+" aria-label="Bigger text">A+</button></div>` : ''}
    ${k === 'ebook' && !me.ctrl.fixed ? `
      <div class="row-lbl">Layout</div>
      <div class="seg"><button data-flow="paginated" class="${prefs.flow !== 'scrolled' ? 'on' : ''}">Pages</button><button data-flow="scrolled" class="${prefs.flow === 'scrolled' ? 'on' : ''}">Scroll</button></div>` : ''}
    <label class="toggle"><span><b>Keep offline</b><small>Never removed to save space</small></span><input type="checkbox" id="r-pin" ${f?.pinned ? 'checked' : ''}><i></i></label>
    ${me.book.id.startsWith('local:') ? '' : `<a class="btn ghost full" href="${drive.driveUrl(me.book.id)}" target="_blank" rel="noopener">${icon('external_link')} Open in Google Drive</a>`}
  `)
  const p = s.panel
  const savePrefs = () => db.setSetting('readerPrefs', prefs)
  p.addEventListener('click', e => {
    const t = e.target.closest('[data-theme]')
    if (t) {
      prefs.theme = t.dataset.theme
      p.querySelectorAll('[data-theme]').forEach(b => { b.classList.toggle('on', b === t); b.setAttribute('aria-pressed', b === t) })
      applyTheme(); savePrefs()
    }
    const z = e.target.closest('[data-z]')
    if (z) me.ctrl[{ in: 'zoomIn', out: 'zoomOut', fit: 'zoomFit' }[z.dataset.z]]()
    const sz = e.target.closest('[data-s]')
    if (sz) {
      prefs.size = Math.max(70, Math.min(220, prefs.size + (sz.dataset.s === '+' ? 10 : -10)))
      $('#r-size', p).textContent = prefs.size + '%'
      me.ctrl.setPrefs?.(themePrefs()); savePrefs()
    }
    const fl = e.target.closest('[data-flow]')
    if (fl) {
      prefs.flow = fl.dataset.flow
      p.querySelectorAll('[data-flow]').forEach(b => b.classList.toggle('on', b === fl))
      me.ctrl.setPrefs?.(themePrefs()); savePrefs()
    }
  })
  const inv = $('#r-inv', p)
  if (inv) inv.onchange = e => { prefs.invert = e.target.checked; applyTheme(); savePrefs() }
  $('#r-pin', p).onchange = async e => {
    const ok = await lib.setPinned(me.book.id, e.target.checked)
    if (!ok) { e.target.checked = false; toast('Wait for the book to finish downloading first.') }
  }
}
