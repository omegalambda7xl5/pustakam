// The reading screen: gets the book (from the offline store or Drive),
// picks the right reader, and handles the top/bottom bars, contents,
// themes, text size and saving your place.

import { syncThemeColor } from './look.js'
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
let prefs = { theme: 'auto', size: 100, flow: 'paginated', invert: false, wake: true, dim: 0, warm: false, full: false, rate: 1 }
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
  const sh = $('#r-shade')
  sh.style.setProperty('--dim', String((prefs.dim || 0) / 100))
  sh.classList.toggle('warm', !!prefs.warm)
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

  if (prefs.full && document.fullscreenEnabled && !document.fullscreenElement) {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
  }
  const abort = new AbortController()
  const me = { book, ctrl: null, abort, saveTimer: 0, pos: null, marks: [], wasDone: false }
  cur = me
  pushLayer(() => closeReader(me))
  activity()
  keepAwake()
  lib.getBookmarks(book.id).then(m => { if (cur === me) { me.marks = m; markState() } })

  try {
    const blob = await getBlob(book, auth, abort.signal)
    if (cur !== me) return
    setLoading(true, 'Opening…')
    const saved = await lib.getProgress(book.id)
    me.wasDone = !!saved?.done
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
    $('#r-listen').hidden = !me.ctrl.speakIter || !('speechSynthesis' in window)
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
  activity()
  markState()
  if (!me.wasDone && lib.atEnd(pos) && me.ctrl) {
    me.wasDone = true
    toast('You reached the end. Marked as finished.')
  }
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
  ttsStop()
  flushTime()
  letSleep()
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  try { me.ctrl?.clearSearch?.() } catch {}
  cur = null
  me.abort.abort()
  save(me).then(() => sync.soon(2500))
  try { me.ctrl?.destroy() } catch (e) { console.warn(e) }
  const r = R()
  r.hidden = true
  r.classList.remove('bars', 'ready')
  $('#r-stage').innerHTML = ''
  document.body.classList.remove('reading')
  syncThemeColor()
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
  $('#r-toc').onclick = () => showNav()
  $('#r-aa').onclick = showSettings
  $('#r-bm').onclick = toggleBookmark
  $('#r-pos').onclick = showGoTo
  $('#r-listen').onclick = () => ttsStart()
  $('#tts-play').onclick = () => tts.paused ? ttsResume() : ttsPause()
  $('#tts-stop').onclick = () => ttsStop()
  $('#tts-rate').onclick = cycleRate
  $('#tts-sleep').onclick = cycleSleep
  for (const ev of ['pointerdown', 'wheel', 'keydown']) R().addEventListener(ev, activity, { passive: true })
  document.addEventListener('keydown', e => {
    if (!cur?.ctrl || e.target.matches?.('input,textarea,select') || e.altKey || e.metaKey) return
    if (document.querySelector('#sheet:not([hidden])') && e.key !== 'Escape') return
    const k = e.key
    if (['ArrowRight', 'PageDown'].includes(k) || (k === ' ' && !e.shiftKey)) { e.preventDefault(); cur.ctrl.next() }
    else if (['ArrowLeft', 'PageUp'].includes(k) || (k === ' ' && e.shiftKey)) { e.preventDefault(); cur.ctrl.prev() }
    else if (e.ctrlKey && k === 'f' || k === '/') { e.preventDefault(); showNav('search') }
    else if (e.ctrlKey) return
    else if (k === 'b') toggleBookmark()
    else if (k === 'f') toggleFull()
    else if (k === 'Escape') closeTop()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && cur) {
      flushTime()
      save(cur).then(() => sync.syncNow({ keepalive: true }).catch(() => {}))
    } else if (cur) { activity(); keepAwake() }
  })
  setInterval(tick, 15_000)
}

// ---------- contents, bookmarks and search, in one sheet ----------
const hl = h => `${esc(h.pre)}<mark>${esc(h.match)}</mark>${esc(h.post)}`
function jump(me, go) {
  const back = me.pos ? { ...me.pos } : null
  Promise.resolve(go()).then(() => {
    if (back && cur === me) toast('Jumped.', { action: 'Go back', ms: 6000, onAction: () => me.ctrl?.goToPos?.(back) })
  })
}

async function showNav(tab) {
  const me = cur
  if (!me?.ctrl) return
  const toc = (await me.ctrl.getToc?.()) || []
  const tabs = [toc.length && ['contents', 'Contents'], ['marks', 'Bookmarks'], me.ctrl.search && ['search', 'Search']].filter(Boolean)
  if (!tab || !tabs.some(t => t[0] === tab)) tab = me.navTab && tabs.some(t => t[0] === me.navTab) ? me.navTab : tabs[0][0]
  const s = sheet(`<div class="nav-tabs seg" role="tablist">${tabs.map(([id, l]) => `<button role="tab" data-tab="${id}">${l}</button>`).join('')}</div><div class="nav-body"></div>`, { cls: 'tall' })
  const body = $('.nav-body', s.panel)
  const show = id => {
    me.navTab = id
    s.panel.querySelectorAll('[data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === id); b.setAttribute('aria-selected', b.dataset.tab === id) })
    if (id === 'contents') {
      const flat = []
      const walk = (items, depth) => { for (const it of items) { flat.push({ it, depth }); if (it.subitems?.length && depth < 3) walk(it.subitems, depth + 1) } }
      walk(toc, 0)
      const current = (me.pos?.toc || '').trim()
      body.innerHTML = `<ol class="toc">${flat.map(({ it, depth }, i) =>
        `<li><button data-i="${i}" style="--d:${depth}" class="${current && it.label?.trim() === current ? 'on' : ''}">${esc(it.label?.trim() || 'Untitled')}</button></li>`).join('')}</ol>`
      $('.toc .on', body)?.scrollIntoView({ block: 'center' })
      body.onclick = e => {
        const b = e.target.closest('button[data-i]')
        if (!b) return
        const { it } = flat[+b.dataset.i]
        s.close()
        setTimeout(() => jump(me, () => me.ctrl?.goToToc(it)), 120)
      }
    } else if (id === 'marks') {
      const draw = () => {
        const here = nearMark(me)
        body.innerHTML = `<button class="btn ghost full" data-add ${here ? 'disabled' : ''}>${icon('bookmark')} ${here ? 'This page is bookmarked' : 'Bookmark this page'}</button>
          ${me.marks.length ? `<ul class="marks">${me.marks.map((m, i) => `<li><button class="mk" data-go="${i}"><b>${esc(m.label || Math.round(m.fraction * 100) + '%')}</b><small>${esc([m.toc, new Date(m.at).toLocaleDateString()].filter(Boolean).join(' · '))}</small></button>
            <button class="ib" data-del="${i}" aria-label="Delete bookmark">${icon('trash_2')}</button></li>`).join('')}</ul>`
          : '<p class="fine center">No bookmarks yet. Tap the bookmark at the top, or press B on a keyboard.</p>'}`
      }
      draw()
      body.onclick = async e => {
        if (e.target.closest('[data-add]')) { await addBookmark(me); draw(); return }
        const del = e.target.closest('[data-del]')
        if (del) { me.marks.splice(+del.dataset.del, 1); await saveMarks(me); draw(); return }
        const go = e.target.closest('[data-go]')
        if (go) { const m = me.marks[+go.dataset.go]; s.close(); setTimeout(() => jump(me, () => me.ctrl.goToPos(m)), 120) }
      }
    } else if (id === 'search') {
      const st = me.find || (me.find = { q: '', hits: [], done: true, pct: 0 })
      body.innerHTML = `<form class="search fsearch" role="search">${icon('search')}<input type="search" name="q" placeholder="Find words in this book" enterkeyhint="search" value="${esc(st.q)}" autocomplete="off"></form>
        <p class="hits" aria-live="polite"></p><ol class="results"></ol>`
      const input = $('input', body), list = $('.results', body), info = $('.hits', body)
      const line = (h, i) => `<li><button data-h="${i}"><small>${esc(h.label || '')}</small><span>${hl(h)}</span></button></li>`
      const status = () => {
        info.textContent = st.q ? (st.done ? (st.hits.length ? `${st.hits.length}${st.hits.length >= 500 ? '+' : ''} found` : st.noText ? 'No text found. This looks like a scanned book.' : 'Nothing found') : `Searching… ${Math.round(st.pct * 100)}% · ${st.hits.length} found`) : ''
      }
      list.innerHTML = st.hits.map(line).join(''); status()
      if (!st.q) setTimeout(() => input.focus(), 250)
      $('form', body).onsubmit = async e => {
        e.preventDefault()
        const q = input.value.trim()
        if (q.length < 2 || q === st.q && !st.done) return
        st.abort?.abort()
        me.ctrl.clearSearch?.()
        const ac = new AbortController()
        Object.assign(st, { q, hits: [], done: false, pct: 0, abort: ac, noText: false })
        list.innerHTML = ''; status(); input.blur()
        let pending = []
        const flush = () => { if (pending.length) { list.insertAdjacentHTML('beforeend', pending.join('')); pending = [] } status() }
        await me.ctrl.search(q, {
          signal: ac.signal,
          onHit: h => { st.hits.push(h); pending.push(line(h, st.hits.length - 1)); if (pending.length > 20) flush() },
          onProgress: (f, noText) => { st.pct = f; st.noText = !!noText; flush() },
        }).catch(err => console.warn(err))
        if (st.abort === ac) { st.done = true; flush() }
      }
      body.onclick = e => {
        const b = e.target.closest('[data-h]')
        if (!b) return
        const h = st.hits[+b.dataset.h]
        s.close()
        setTimeout(() => jump(me, () => me.ctrl.goToResult(h)), 120)
      }
    }
  }
  s.panel.addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) show(t.dataset.tab) })
  show(tab)
}

// ---------- bookmarks ----------
function nearMark(me) {
  const p = me.pos
  if (!p) return null
  return me.marks.find(m => (me.ctrl?.kind === 'pdf' && m.page && m.page === p.page) || (m.cfi && m.cfi === p.cfi) || Math.abs((m.fraction || 0) - (p.fraction || 0)) < 0.002) || null
}
function markState() {
  const me = cur
  const on = !!(me && nearMark(me))
  const b = $('#r-bm')
  b.classList.toggle('on', on)
  b.setAttribute('aria-pressed', on)
  b.setAttribute('aria-label', on ? 'Remove bookmark' : 'Bookmark this page')
}
async function saveMarks(me) {
  me.marks.sort((a, b) => (a.fraction || 0) - (b.fraction || 0))
  await lib.setBookmarks(me.book.id, me.marks)
  markState()
  sync.soon(20_000)
}
async function addBookmark(me) {
  const p = me.pos
  if (!p || nearMark(me)) return
  me.marks.push({ id: Date.now().toString(36), fraction: p.fraction || 0, cfi: p.cfi || '', page: p.page || 0, label: p.label || '', toc: p.toc || '', at: Date.now() })
  await saveMarks(me)
}
async function toggleBookmark() {
  const me = cur
  if (!me?.pos) return
  const m = nearMark(me)
  if (m) { me.marks.splice(me.marks.indexOf(m), 1); await saveMarks(me); toast('Bookmark removed') }
  else { await addBookmark(me); toast('Bookmarked', { action: 'See all', onAction: () => showNav('marks') }) }
}

// ---------- go to a page or a percentage ----------
function showGoTo() {
  const me = cur
  if (!me?.ctrl || !me.pos) return
  const pdf = me.ctrl.kind === 'pdf'
  const max = pdf ? me.ctrl.total : 100
  const now = pdf ? me.pos.page : Math.round((me.pos.fraction || 0) * 100)
  const s = sheet(`<h2 class="sh-title">${pdf ? 'Go to page' : 'Go to a place'}</h2>
    <form class="goto"><label class="field"><span>${pdf ? `Page (1 to ${max})` : 'Percent through the book (0 to 100)'}</span>
    <input type="number" name="n" inputmode="numeric" min="${pdf ? 1 : 0}" max="${max}" value="${now}" required></label>
    <button class="btn big">Go</button></form>`)
  const inp = $('input', s.panel)
  setTimeout(() => { inp.focus(); inp.select() }, 250)
  $('form', s.panel).onsubmit = e => {
    e.preventDefault()
    const v = Math.max(pdf ? 1 : 0, Math.min(max, Math.round(Number(inp.value))))
    if (!Number.isFinite(v)) return
    s.close()
    setTimeout(() => jump(me, () => pdf ? me.ctrl.goToPage(v) : me.ctrl.goToFraction(v / 100)), 120)
  }
}

// ---------- keep the screen on while reading ----------
let wake = null, lastActive = 0
function activity() {
  lastActive = Date.now()
  if (cur && !wake) keepAwake()
}
async function keepAwake() {
  if (!cur || !prefs.wake || wake || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return
  try {
    wake = await navigator.wakeLock.request('screen')
    wake.addEventListener('release', () => { wake = null })
  } catch { wake = null }
}
function letSleep() { wake?.release().catch(() => {}); wake = null }

// ---------- reading time ----------
let unsaved = 0
function tick() {
  if (!cur || document.visibilityState !== 'visible') return
  const idle = Date.now() - lastActive
  const listening = tts.on && !tts.paused
  if (idle < 180_000 || listening) unsaved += 15
  if (wake && idle > 600_000 && !listening) letSleep() // no taps for 10 minutes: let the screen sleep
  if (unsaved >= 60) flushTime()
}
function flushTime() {
  if (!unsaved) return
  const n = unsaved
  unsaved = 0
  lib.addReadingTime(n).catch(() => {})
}

// ---------- full screen ----------
function toggleFull() {
  if (!document.fullscreenEnabled) { toast('Full screen is not available here.'); return }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
}

// ---------- read aloud ----------
const tts = { on: false, paused: false, gen: null, item: null, token: 0, sleepAt: 0, sleepMin: 0, warned: false }
const RATES = [0.8, 1, 1.2, 1.4, 1.7, 2]
const SLEEP = [0, 15, 30, 45, 60]
const langOf = (text, fallback) => /[\u0C00-\u0C7F]/.test(text) ? 'te-IN' : /[\u0900-\u097F]/.test(text) ? 'hi-IN' : /[\u0B80-\u0BFF]/.test(text) ? 'ta-IN' : /[\u0C80-\u0CFF]/.test(text) ? 'kn-IN' : (fallback || navigator.language || 'en-IN')
function voiceFor(lang) {
  const all = speechSynthesis.getVoices()
  const want = lang.toLowerCase().replace('_', '-')
  const base = want.split('-')[0]
  return all.find(v => v.lang.toLowerCase().replace('_', '-') === want) || all.find(v => v.lang.toLowerCase().startsWith(base)) || null
}
function chunks(text) {
  const out = []
  let rest = text
  while (rest.length > 220) {
    let cut = -1
    for (const re of [/[.!?।॥;:](?=\s)/g, /,(?=\s)/g, /\s/g]) {
      let m, last = -1
      re.lastIndex = 0
      while ((m = re.exec(rest)) && m.index < 220) last = m.index + 1
      if (last > 40) { cut = last; break }
    }
    if (cut < 0) cut = 220
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut)
  }
  if (rest.trim()) out.push(rest.trim())
  return out
}
function say(text, lang, token) {
  return new Promise(resolve => {
    const parts = chunks(text)
    const voice = voiceFor(lang)
    if (!voice && !tts.warned && /^(te|hi|ta|kn)/.test(lang)) {
      tts.warned = true
      toast('No voice for this language is installed. On Android: Settings → Text-to-speech → install the language in Speech Services by Google.', { ms: 9000 })
    }
    let i = 0
    const next = () => {
      if (token !== tts.token) return resolve(false)
      if (i >= parts.length) return resolve(true)
      const u = new SpeechSynthesisUtterance(parts[i++])
      u.lang = lang
      if (voice) u.voice = voice
      u.rate = prefs.rate || 1
      u.onend = next
      u.onerror = e => { if (e.error === 'interrupted' || e.error === 'canceled') resolve(false); else next() }
      speechSynthesis.speak(u)
    }
    next()
  })
}
function ttsUI() {
  const box = $('#tts-play').closest('.r-tts')
  box.hidden = !tts.on
  R().classList.toggle('speaking', tts.on)
  $('#tts-play').classList.toggle('paused', tts.paused)
  $('#tts-play').setAttribute('aria-label', tts.paused ? 'Resume' : 'Pause')
  $('#tts-lbl').textContent = tts.paused ? 'Paused' : 'Reading aloud'
  $('#tts-rate').textContent = (prefs.rate || 1) + '×'
  $('#tts-sleep span').textContent = tts.sleepMin ? tts.sleepMin + ' min' : 'Off'
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = !tts.on ? 'none' : tts.paused ? 'paused' : 'playing'
}
async function ttsStart() {
  const me = cur
  if (!me?.ctrl?.speakIter) return
  if (!('speechSynthesis' in window)) { toast("This browser can't read aloud."); return }
  ttsStop()
  speechSynthesis.getVoices()
  Object.assign(tts, { on: true, paused: false, gen: me.ctrl.speakIter(), item: null, me })
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: me.book.title, artist: 'Pustakam' })
      navigator.mediaSession.setActionHandler('play', ttsResume)
      navigator.mediaSession.setActionHandler('pause', ttsPause)
      navigator.mediaSession.setActionHandler('stop', ttsStop)
    } catch {}
  }
  ttsUI()
  keepAwake()
  ttsLoop()
}
async function ttsLoop() {
  const token = ++tts.token
  const me = tts.me
  const fallback = me.ctrl.lang?.() || ''
  try {
    while (tts.on && !tts.paused && token === tts.token && cur === me) {
      if (!tts.item) {
        const r = await tts.gen.next()
        if (token !== tts.token) return
        if (r.done) { ttsStop(); toast('Finished reading aloud.'); return }
        tts.item = r.value
      }
      try { tts.item.start?.() } catch {}
      const ok = await say(tts.item.text, langOf(tts.item.text, fallback), token)
      if (!ok || token !== tts.token) return
      tts.item = null
      activity()
      if (tts.sleepAt && Date.now() >= tts.sleepAt) { tts.sleepAt = 0; tts.sleepMin = 0; ttsPause(); toast('Sleep timer: stopped reading.'); return }
    }
  } catch (e) {
    if (token === tts.token) { ttsStop(); toast(e.message || "Couldn't read this aloud.") }
  }
}
function ttsPause() {
  if (!tts.on) return
  tts.paused = true
  tts.token++
  speechSynthesis.cancel()
  ttsUI()
}
function ttsResume() {
  if (!tts.on) return
  tts.paused = false
  ttsUI()
  ttsLoop()
}
function ttsStop() {
  if (!tts.on) return
  tts.token++
  speechSynthesis.cancel()
  try { tts.gen?.return?.() } catch {}
  try { tts.me?.ctrl?.stopSpeaking?.() } catch {}
  Object.assign(tts, { on: false, paused: false, gen: null, item: null, sleepAt: 0, sleepMin: 0, me: null })
  ttsUI()
}
function cycleRate() {
  const i = RATES.indexOf(prefs.rate || 1)
  prefs.rate = RATES[(i + 1) % RATES.length]
  db.setSetting('readerPrefs', prefs)
  ttsUI()
  if (tts.on && !tts.paused) { tts.token++; speechSynthesis.cancel(); ttsLoop() } // apply now
}
function cycleSleep() {
  const i = SLEEP.indexOf(tts.sleepMin)
  tts.sleepMin = SLEEP[(i + 1) % SLEEP.length]
  tts.sleepAt = tts.sleepMin ? Date.now() + tts.sleepMin * 60_000 : 0
  ttsUI()
  toast(tts.sleepMin ? `Reading will stop in ${tts.sleepMin} minutes.` : 'Sleep timer off.')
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
    <div class="row-lbl">Brightness <span class="hint">dims the page below your phone's lowest setting</span></div>
    <div class="bright">${icon('sun_dim')}<input type="range" id="r-dim" min="0" max="70" step="5" value="${70 - (prefs.dim || 0)}" aria-label="Brightness">${icon('sun')}</div>
    <label class="toggle"><span><b>Warm light</b><small>Less blue light for night reading</small></span><input type="checkbox" id="r-warm" ${prefs.warm ? 'checked' : ''}><i></i></label>
    <label class="toggle"><span><b>Keep screen on</b><small>While you're reading. It sleeps after 10 minutes without a tap</small></span><input type="checkbox" id="r-wake" ${prefs.wake ? 'checked' : ''}><i></i></label>
    ${document.fullscreenEnabled ? `<label class="toggle"><span><b>Full screen</b><small>Hide the status bar while reading</small></span><input type="checkbox" id="r-full" ${prefs.full ? 'checked' : ''}><i></i></label>` : ''}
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
  $('#r-dim', p).oninput = e => { prefs.dim = 70 - Number(e.target.value); applyTheme() }
  $('#r-dim', p).onchange = savePrefs
  $('#r-warm', p).onchange = e => { prefs.warm = e.target.checked; applyTheme(); savePrefs() }
  $('#r-wake', p).onchange = e => { prefs.wake = e.target.checked; savePrefs(); if (prefs.wake) keepAwake(); else letSleep() }
  const full = $('#r-full', p)
  if (full) full.onchange = e => {
    prefs.full = e.target.checked; savePrefs()
    if (prefs.full !== !!document.fullscreenElement) toggleFull()
  }
  const inv = $('#r-inv', p)
  if (inv) inv.onchange = e => { prefs.invert = e.target.checked; applyTheme(); savePrefs() }
  $('#r-pin', p).onchange = async e => {
    const ok = await lib.setPinned(me.book.id, e.target.checked)
    if (!ok) { e.target.checked = false; toast('Wait for the book to finish downloading first.') }
  }
}
