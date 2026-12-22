// PDF reader built on pdf.js: one continuous vertical scroll, only the pages
// near the screen are drawn (so 1,000-page scans stay light on memory),
// pinch or double-tap to zoom, and the PDF's own table of contents.

import * as pdfjs from '../../vendor/pdfjs/pdf.min.mjs'

const BASE = new URL('../../vendor/pdfjs/', import.meta.url).href
pdfjs.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.mjs'

const GAP = 10
const MIN_Z = 0.6
const MAX_Z = 5
const ANCHOR = 0.35 // the reading line, as a share of screen height

export async function open(stage, file, { saved, onRelocate, onTap }) {
  const data = new Uint8Array(await file.arrayBuffer())
  const task = pdfjs.getDocument({
    data,
    wasmUrl: BASE + 'wasm/',
    standardFontDataUrl: BASE + 'standard_fonts/',
    iccUrl: BASE + 'iccs/',
    cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/cmaps/',
    cMapPacked: true,
    enableXfa: false,
  })
  task.onPassword = (answer, reason) => {
    const p = window.prompt(reason === 2 ? 'Wrong password. Try again:' : 'This PDF is locked with a password:')
    if (p === null) task.destroy()
    else answer(p)
  }
  const doc = await task.promise
  const n = doc.numPages
  const vp1 = (await doc.getPage(1)).getViewport({ scale: 1 })

  const ratios = new Float64Array(n).fill(vp1.height / vp1.width)
  const known = new Uint8Array(n)
  known[0] = 1
  const tops = new Float64Array(n)
  const heights = new Float64Array(n)

  const scroll = document.createElement('div')
  scroll.className = 'pdf-scroll'
  scroll.tabIndex = 0
  const pages = document.createElement('div')
  pages.className = 'pdf-pages'
  scroll.append(pages)
  stage.append(scroll)

  const slots = []
  const frag = document.createDocumentFragment()
  for (let i = 0; i < n; i++) {
    const s = document.createElement('div')
    s.className = 'pdf-page'
    s.dataset.i = i
    s.dataset.n = i + 1
    slots.push(s)
    frag.append(s)
  }
  pages.append(frag)

  let zoom = 1
  let pad = 8
  let pageW = 0
  let left = 0
  let contentW = 0
  let gen = 0 // bumps on every zoom/resize so stale renders are thrown away
  let destroyed = false

  function layout() {
    const cw = scroll.clientWidth || stage.clientWidth || 360
    pad = cw < 600 ? 6 : 24
    const fitW = Math.min(cw - pad * 2, 1000)
    pageW = Math.max(120, fitW * zoom)
    contentW = Math.max(cw, pageW + pad * 2)
    left = (contentW - pageW) / 2
    let t = pad
    for (let i = 0; i < n; i++) {
      tops[i] = t
      heights[i] = pageW * ratios[i]
      t += heights[i] + GAP
    }
    pages.style.width = contentW + 'px'
    pages.style.height = (t - GAP + pad) + 'px'
    for (let i = 0; i < n; i++) {
      const st = slots[i].style
      st.top = tops[i] + 'px'
      st.left = left + 'px'
      st.width = pageW + 'px'
      st.height = heights[i] + 'px'
    }
  }

  function pageAt(y) {
    let lo = 0, hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (tops[mid] <= y) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  // where the reader is: page index + how far down that page
  function anchor() {
    const y = scroll.scrollTop + scroll.clientHeight * ANCHOR
    const i = pageAt(y)
    return { i, within: Math.max(0, Math.min(1, (y - tops[i]) / (heights[i] || 1))) }
  }

  function goTo(i, within = 0) {
    i = Math.max(0, Math.min(n - 1, i))
    scroll.scrollTop = Math.max(0, tops[i] + within * heights[i] - scroll.clientHeight * ANCHOR)
  }

  // ---- drawing pages ----
  const tasks = new Map()
  const drawn = new Map() // i -> gen it was drawn at
  const visible = new Set()

  async function draw(i) {
    if (destroyed || tasks.has(i) || drawn.get(i) === gen) return
    const myGen = gen
    const slot = slots[i]
    let rt
    tasks.set(i, { cancel: () => rt?.cancel() })
    try {
      const page = await doc.getPage(i + 1)
      const base = page.getViewport({ scale: 1 })
      if (!known[i]) {
        known[i] = 1
        const r = base.height / base.width
        if (Math.abs(r - ratios[i]) > 0.003) {
          const a = anchor()
          ratios[i] = r
          layout()
          goTo(a.i, a.within)
        }
      }
      if (myGen !== gen || !visible.has(i) || destroyed) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
      let scale = (pageW / base.width) * dpr
      const px = base.width * base.height * scale * scale
      const maxPx = 12e6
      if (px > maxPx) scale *= Math.sqrt(maxPx / px)
      const vp = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(vp.width)
      canvas.height = Math.floor(vp.height)
      rt = page.render({ canvas, viewport: vp })
      await rt.promise
      if (myGen !== gen || !visible.has(i) || destroyed) return
      slot.querySelector('canvas')?.remove()
      slot.append(canvas)
      slot.classList.add('drawn')
      drawn.set(i, myGen)
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException') console.warn('page', i + 1, e)
    } finally {
      tasks.delete(i)
    }
  }

  function release(i) {
    tasks.get(i)?.cancel()
    const c = slots[i].querySelector('canvas')
    if (c) { c.width = 0; c.height = 0; c.remove() }
    slots[i].classList.remove('drawn')
    drawn.delete(i)
  }

  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      const i = +e.target.dataset.i
      if (e.isIntersecting) { visible.add(i); draw(i) }
      else { visible.delete(i); release(i) }
    }
  }, { root: scroll, rootMargin: '120% 40%' })

  function redrawVisible() {
    for (const i of visible) draw(i)
  }

  // ---- zoom ----
  function setZoom(z, ox, oy, cx, cy) {
    z = Math.max(MIN_Z, Math.min(MAX_Z, z))
    if (Math.abs(z - zoom) < 0.01) return
    if (ox === undefined) {
      cx = scroll.clientWidth / 2
      cy = scroll.clientHeight * ANCHOR
      ox = scroll.scrollLeft + cx
      oy = scroll.scrollTop + cy
    }
    const i = pageAt(oy)
    const within = (oy - tops[i]) / (heights[i] || 1)
    const fx = (ox - left) / (pageW || 1)
    zoom = z
    gen++
    layout()
    scroll.scrollTop = tops[i] + within * heights[i] - cy
    scroll.scrollLeft = left + fx * pageW - cx
    // keep the old (blurry) canvases until sharp ones replace them
    redrawVisible()
  }

  // pinch with two fingers
  let pinch = null
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  scroll.addEventListener('touchstart', e => {
    if (e.touches.length !== 2) return
    e.preventDefault()
    const [a, b] = e.touches
    const r = scroll.getBoundingClientRect()
    const cx = (a.clientX + b.clientX) / 2 - r.left
    const cy = (a.clientY + b.clientY) / 2 - r.top
    pinch = { d0: dist(a, b), z0: zoom, cx, cy, ox: scroll.scrollLeft + cx, oy: scroll.scrollTop + cy, s: 1 }
    pages.style.transformOrigin = `${pinch.ox}px ${pinch.oy}px`
  }, { passive: false })
  scroll.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return
    e.preventDefault()
    const [a, b] = e.touches
    pinch.s = Math.max(MIN_Z / pinch.z0, Math.min(MAX_Z / pinch.z0, dist(a, b) / pinch.d0))
    pages.style.transform = `scale(${pinch.s})`
  }, { passive: false })
  const endPinch = e => {
    if (!pinch || e.touches.length >= 2) return
    const p = pinch
    pinch = null
    pages.style.transform = ''
    setZoom(p.z0 * p.s, p.ox, p.oy, p.cx, p.cy)
    suppressTap = Date.now() + 400
  }
  scroll.addEventListener('touchend', endPinch)
  scroll.addEventListener('touchcancel', endPinch)

  // ctrl + wheel / trackpad pinch on a computer
  scroll.addEventListener('wheel', e => {
    if (!e.ctrlKey) return
    e.preventDefault()
    const r = scroll.getBoundingClientRect()
    const cx = e.clientX - r.left, cy = e.clientY - r.top
    setZoom(zoom * Math.exp(-e.deltaY / 300), scroll.scrollLeft + cx, scroll.scrollTop + cy, cx, cy)
  }, { passive: false })

  // tap = show/hide bars, double tap = zoom
  let down = null
  let lastTap = 0
  let tapTimer = 0
  let suppressTap = 0
  scroll.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: Date.now() } })
  scroll.addEventListener('pointerup', e => {
    if (!down || pinch || Date.now() < suppressTap) { down = null; return }
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y)
    const long = Date.now() - down.t > 350
    down = null
    if (moved > 12 || long) return
    const now = Date.now()
    if (now - lastTap < 300) {
      clearTimeout(tapTimer)
      lastTap = 0
      const r = scroll.getBoundingClientRect()
      const cx = e.clientX - r.left, cy = e.clientY - r.top
      setZoom(zoom < 1.4 ? 2.2 : 1, scroll.scrollLeft + cx, scroll.scrollTop + cy, cx, cy)
      return
    }
    lastTap = now
    tapTimer = setTimeout(() => onTap?.(), 280)
  })

  // ---- position reporting ----
  let raf = 0
  scroll.addEventListener('scroll', () => {
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0
      const { i, within } = anchor()
      onRelocate?.({ page: i + 1, total: n, fraction: (i + within) / n, label: `${i + 1} / ${n}` })
    })
  }, { passive: true })

  let lastW = 0
  const ro = new ResizeObserver(() => {
    const w = scroll.clientWidth
    if (!w || w === lastW) return
    lastW = w
    const a = anchor()
    gen++
    layout()
    goTo(a.i, a.within)
    redrawVisible()
  })

  layout()
  slots.forEach(s => io.observe(s))
  ro.observe(scroll)

  // restore position
  if (saved?.fraction) {
    const f = Math.max(0, Math.min(0.99999, saved.fraction)) * n
    goTo(Math.floor(f), f - Math.floor(f))
  }
  {
    const a = anchor()
    onRelocate?.({ page: a.i + 1, total: n, fraction: (a.i + a.within) / n, label: `${a.i + 1} / ${n}` })
  }
  scroll.focus({ preventScroll: true })

  // ---- table of contents from the PDF outline ----
  async function getToc() {
    const outline = await doc.getOutline().catch(() => null)
    if (!outline?.length) return []
    const map = items => items.map(o => ({ label: o.title, dest: o.dest, subitems: o.items?.length ? map(o.items) : null }))
    return map(outline)
  }
  async function goToToc(item) {
    let dest = item.dest
    if (typeof dest === 'string') dest = await doc.getDestination(dest)
    if (!Array.isArray(dest)) return
    const ref = dest[0]
    const idx = typeof ref === 'number' ? ref : await doc.getPageIndex(ref)
    goTo(idx, 0)
  }


  // ---- text of a page (for search and read-aloud). Scanned pages have none. ----
  const textCache = new Map()
  async function pageText(i) {
    if (textCache.has(i)) return textCache.get(i)
    const page = await doc.getPage(i + 1)
    const tc = await page.getTextContent()
    let out = ''
    for (const it of tc.items) {
      if (!('str' in it)) continue
      out += it.str
      if (it.hasEOL) out += '\n'
      else if (it.str && !/\s$/.test(it.str)) out += ' '
    }
    out = out.replace(/[ \t]+/g, ' ').replace(/-\n(?=\p{Ll})/gu, '').trim()
    if (textCache.size > 80) textCache.delete(textCache.keys().next().value)
    textCache.set(i, out)
    return out
  }

  async function search(q, { onHit, onProgress, signal } = {}) {
    const needle = q.normalize('NFC').toLocaleLowerCase()
    let hits = 0, empty = 0
    for (let i = 0; i < n; i++) {
      if (signal?.aborted || destroyed) return hits
      const text = (await pageText(i)).replace(/\s+/g, ' ')
      if (!text) empty++
      const low = text.normalize('NFC').toLocaleLowerCase()
      let at = low.indexOf(needle)
      while (at >= 0 && hits < 500) {
        hits++
        onHit?.({ page: i + 1, label: `Page ${i + 1}`, fraction: i / n,
          pre: text.slice(Math.max(0, at - 40), at), match: text.slice(at, at + needle.length), post: text.slice(at + needle.length, at + needle.length + 60) })
        at = low.indexOf(needle, at + needle.length)
      }
      if (i % 4 === 0 || i === n - 1) onProgress?.((i + 1) / n, empty === i + 1)
      if (i % 10 === 9) await new Promise(r => setTimeout(r))
    }
    return hits
  }

  // read aloud: page by page from where you are, turning pages as it goes
  async function* speakIter() {
    let i = anchor().i, blank = 0
    for (; i < n; i++) {
      const text = await pageText(i)
      if (!text) {
        if (++blank >= 3 && blank === i - anchor().i + 1) throw new Error("This PDF is scanned pictures of pages, so there's no text to read aloud.")
        continue
      }
      blank = 0
      const page = i
      for (const para of text.split(/\n{2,}|(?<=[.!?।॥])\s*\n/)) {
        const t = para.replace(/\s*\n\s*/g, ' ').trim()
        if (t) yield { text: t, start: () => { if (anchor().i !== page) goTo(page, 0) } }
      }
    }
  }

  return {
    kind: 'pdf',
    total: n,
    getToc,
    goToToc,
    goToFraction: f => { const x = Math.max(0, Math.min(0.99999, f)) * n; goTo(Math.floor(x), x - Math.floor(x)) },
    goToPage: p => goTo(p - 1, 0),
    goToPos: pos => { const x = Math.max(0, Math.min(0.99999, pos.fraction || 0)) * n; goTo(Math.floor(x), x - Math.floor(x)) },
    goToResult: r => goTo(r.page - 1, 0),
    search,
    speakIter,
    next: () => scroll.scrollBy({ top: scroll.clientHeight * 0.88 }),
    prev: () => scroll.scrollBy({ top: -scroll.clientHeight * 0.88 }),
    zoomIn: () => setZoom(zoom * 1.25),
    zoomOut: () => setZoom(zoom / 1.25),
    zoomFit: () => setZoom(1),
    get zoom() { return zoom },
    destroy() {
      destroyed = true
      io.disconnect()
      ro.disconnect()
      for (const t of tasks.values()) t.cancel()
      for (let i = 0; i < n; i++) release(i)
      scroll.remove()
      Promise.resolve(task.destroy()).catch(() => {})
    },
  }
}
