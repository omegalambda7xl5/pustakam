// EPUB, MOBI, AZW/AZW3 (Kindle), FB2 and CBZ comics, rendered by foliate-js.
// Swipe or tap the left/right edge to turn pages, tap the middle for the menu.

import '../../vendor/foliate/view.js'
import { Overlayer } from '../../vendor/foliate/overlayer.js'

const css = ({ fg, bg, link, size, dark, force }) => `
  html { color-scheme: ${dark ? 'dark' : 'light'}; }
  html, body { color: ${fg} !important; background: ${bg} !important; }
  body { font-size: ${size}% !important; }
  p, li, blockquote, dd { line-height: 1.62; widows: 2; orphans: 2; }
  a:link, a:visited { color: ${link} !important; }
  img, svg, video { max-width: 100%; height: auto; }
  pre { white-space: pre-wrap !important; }
  ${force ? `body * { color: inherit !important; background-color: transparent !important; border-color: currentColor !important; }` : ''}
`

export async function open(stage, file, { saved, onRelocate, onTap, prefs }) {
  const view = document.createElement('foliate-view')
  view.className = 'fv'
  stage.append(view)
  await view.open(file)
  const { book } = view
  let flow = prefs.flow || 'paginated'

  book.transformTarget?.addEventListener('data', ({ detail }) => {
    detail.data = Promise.resolve(detail.data).catch(() => '')
  })

  function applyPrefs(p) {
    prefs = { ...prefs, ...p }
    const r = view.renderer
    if (!view.isFixedLayout) {
      flow = prefs.flow || 'paginated'
      r.setAttribute('flow', flow)
      r.setAttribute('max-inline-size', '660px')
      r.setAttribute('gap', '6%')
      r.setAttribute('margin', '40px')
      r.setStyles?.(css(prefs))
    }
  }
  applyPrefs({})

  const zone = (clientX, rect) => {
    const vr = view.getBoundingClientRect()
    const f = (clientX - vr.left) / (vr.width || 1)
    if (flow === 'paginated' || view.isFixedLayout) {
      if (f < 0.27) return 'left'
      if (f > 0.73) return 'right'
    }
    return 'middle'
  }
  const act = z => {
    if (z === 'left') view.goLeft()
    else if (z === 'right') view.goRight()
    else onTap?.()
  }
  const onKey = e => {
    if (e.key === 'ArrowLeft') view.goLeft()
    else if (e.key === 'ArrowRight' || e.key === ' ') view.goRight()
  }

  view.addEventListener('load', ({ detail: { doc } }) => {
    doc.addEventListener('keydown', onKey)
    doc.addEventListener('click', e => {
      if (e.defaultPrevented || e.target.closest?.('a[href]')) return
      const sel = doc.getSelection?.()
      if (sel && !sel.isCollapsed) return
      const fr = e.view?.frameElement
      const x = (fr ? fr.getBoundingClientRect().left : 0) + e.clientX
      act(zone(x))
    })
  })
  // taps on the page margins (outside the book's own frame)
  view.addEventListener('click', e => act(zone(e.clientX)))

  view.addEventListener('relocate', ({ detail: d }) => {
    const loc = d.location
    const label = d.pageItem?.label ? `Page ${d.pageItem.label}`
      : loc?.total ? `${loc.current + 1} / ${loc.total}` : ''
    onRelocate?.({ fraction: d.fraction || 0, cfi: d.cfi || '', label, page: loc ? loc.current + 1 : 0, total: loc?.total || 0, toc: d.tocItem?.label || '' })
  })

  await view.init({ lastLocation: saved?.cfi || null, showTextStart: !saved })
  if (!saved?.cfi && saved?.fraction) await view.goToFraction(saved.fraction)


  // ---- search inside the book (foliate does the work, and marks the hits on the page) ----
  async function search(q, { onHit, onProgress, signal } = {}) {
    let hits = 0
    for await (const r of view.search({ query: q, draw: Overlayer.highlight, drawOptions: { color: 'rgb(255 194 26 / .55)' } })) {
      if (signal?.aborted) break
      if (r === 'done') break
      if (r.progress != null) onProgress?.(r.progress)
      for (const it of r.subitems || []) {
        if (hits >= 500) break
        hits++
        onHit?.({ cfi: it.cfi, label: r.label || '', pre: it.excerpt?.pre || '', match: it.excerpt?.match || '', post: it.excerpt?.post || '' })
      }
    }
    return hits
  }

  // ---- read aloud with foliate's TTS walker: sentence by sentence, following along ----
  const plain = ssml => {
    const x = new DOMParser().parseFromString(ssml, 'application/xml')
    const out = []
    let curr = { text: '', mark: null }
    const walk = node => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) curr.text += c.nodeValue
        else if (c.nodeType === 1) {
          if (c.localName === 'mark') { if (curr.text.trim()) out.push(curr); curr = { text: '', mark: c.getAttribute('name') } }
          else walk(c)
        }
      }
    }
    walk(x.documentElement)
    if (curr.text.trim()) out.push(curr)
    return out.map(o => ({ ...o, text: o.text.replace(/\s+/g, ' ').trim() })).filter(o => o.text)
  }
  async function* speakIter() {
    if (view.isFixedLayout) throw new Error("This book is made of page images, so there's no text to read aloud.")
    await view.initTTS('sentence')
    const range = view.lastLocation?.range
    let ssml = range ? view.tts.from(range) : view.tts.start()
    let guard = 0
    while (guard < 4000) {
      guard++
      if (!ssml) {
        const before = view.renderer.getContents?.()[0]?.index
        await view.renderer.nextSection?.()
        await new Promise(r => setTimeout(r, 250))
        const after = view.renderer.getContents?.()[0]?.index
        if (after == null || after === before) return
        await view.initTTS('sentence')
        ssml = view.tts.start()
        continue
      }
      const tts = view.tts
      for (const { text, mark } of plain(ssml)) yield { text, start: () => { if (mark) try { tts.setMark(mark) } catch {} } }
      ssml = view.tts.next()
    }
  }

  const title = book.metadata?.title
  return {
    kind: 'ebook',
    fixed: view.isFixedLayout,
    title: typeof title === 'string' ? title : (title && Object.values(title)[0]) || '',
    getToc: async () => book.toc || [],
    goToToc: item => view.goTo(item.href),
    goToFraction: f => view.goToFraction(f),
    goToPos: pos => pos.cfi ? view.goTo(pos.cfi).catch(() => view.goToFraction(pos.fraction || 0)) : view.goToFraction(pos.fraction || 0),
    goToResult: r => view.goTo(r.cfi),
    clearSearch: () => { try { view.clearSearch() } catch {} },
    search,
    speakIter,
    lang: () => { const l = book.metadata?.language; return (Array.isArray(l) ? l[0] : l) || '' },
    next: () => view.goRight(),
    prev: () => view.goLeft(),
    setPrefs: applyPrefs,
    keydown: onKey,
    destroy() {
      try { view.close() } catch { /* ignore */ }
      view.remove()
    },
  }
}
