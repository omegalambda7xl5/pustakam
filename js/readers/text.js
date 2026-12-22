// Plain text (TXT, MD) and Word (DOCX) books, shown as one scrolling column.

let mammothP = null
function loadMammoth() {
  if (window.mammoth) return Promise.resolve(window.mammoth)
  mammothP ||= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = new URL('../../vendor/mammoth/mammoth.browser.min.js', import.meta.url).href
    s.onload = () => resolve(window.mammoth)
    s.onerror = () => { mammothP = null; reject(new Error('Could not load the Word reader')) }
    document.head.append(s)
  })
  return mammothP
}

function decodeText(buf) {
  const bytes = new Uint8Array(buf)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

// keep only harmless tags from converted Word documents
function clean(html) {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  tpl.content.querySelectorAll('script,style,iframe,object,embed,link,meta').forEach(n => n.remove())
  tpl.content.querySelectorAll('*').forEach(n => {
    for (const a of [...n.attributes]) {
      if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name)
    }
  })
  return tpl.content
}

export async function open(stage, file, { saved, onRelocate, onTap, prefs, kind }) {
  const scroll = document.createElement('div')
  scroll.className = 'txt-scroll'
  const col = document.createElement('article')
  col.className = 'txt-col'
  scroll.append(col)
  stage.append(scroll)

  const buf = await file.arrayBuffer()
  if (kind === 'docx') {
    const mammoth = await loadMammoth()
    const { value } = await mammoth.convertToHtml({ arrayBuffer: buf })
    col.append(clean(value))
    col.classList.add('docx')
  } else {
    const text = decodeText(buf)
    // render in chunks so a 5 MB novel doesn't freeze the phone
    const parts = text.split(/\n{2,}/)
    const frag = document.createDocumentFragment()
    for (const p of parts) {
      const el = document.createElement('p')
      el.textContent = p
      frag.append(el)
    }
    col.append(frag)
  }

  const setPrefs = p => {
    prefs = { ...prefs, ...p }
    col.style.fontSize = (prefs.size / 100) * 18 + 'px'
  }
  setPrefs({})

  let raf = 0
  const report = () => {
    const max = scroll.scrollHeight - scroll.clientHeight
    const f = max > 0 ? scroll.scrollTop / max : 0
    onRelocate?.({ fraction: f, label: Math.round(f * 100) + '%' })
  }
  scroll.addEventListener('scroll', () => {
    if (raf) return
    raf = requestAnimationFrame(() => { raf = 0; report() })
  }, { passive: true })

  let down = null
  scroll.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: Date.now() } })
  scroll.addEventListener('pointerup', e => {
    if (!down) return
    const tap = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10 && Date.now() - down.t < 350
    down = null
    if (tap && !getSelection().toString()) onTap?.()
  })

  const goToFraction = f => {
    scroll.scrollTop = f * (scroll.scrollHeight - scroll.clientHeight)
  }
  requestAnimationFrame(() => {
    if (saved?.fraction) goToFraction(saved.fraction)
    report()
  })
  scroll.tabIndex = 0
  scroll.focus({ preventScroll: true })


  // ---- search and read-aloud over the paragraphs ----
  const paras = () => [...col.querySelectorAll('p, li, h1, h2, h3, h4, blockquote, td')].filter(el => !el.querySelector('p, li'))
  async function search(q, { onHit, onProgress } = {}) {
    const needle = q.normalize('NFC').toLocaleLowerCase()
    const list = paras()
    let hits = 0
    list.forEach((el, idx) => {
      const text = el.textContent.replace(/\s+/g, ' ')
      const low = text.normalize('NFC').toLocaleLowerCase()
      let at = low.indexOf(needle)
      while (at >= 0 && hits < 500) {
        hits++
        onHit?.({ idx, label: Math.round(idx / Math.max(1, list.length) * 100) + '%', pre: text.slice(Math.max(0, at - 40), at), match: text.slice(at, at + needle.length), post: text.slice(at + needle.length, at + needle.length + 60) })
        at = low.indexOf(needle, at + needle.length)
      }
    })
    onProgress?.(1)
    return hits
  }
  const flash = el => {
    el.scrollIntoView({ block: 'center' })
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash')
  }
  async function* speakIter() {
    const list = paras()
    const top = scroll.getBoundingClientRect().top + 60
    let start = list.findIndex(el => el.getBoundingClientRect().bottom > top)
    if (start < 0) start = 0
    for (let i = start; i < list.length; i++) {
      const el = list[i]
      const text = el.textContent.replace(/\s+/g, ' ').trim()
      if (text) yield { text, start: () => { list.forEach(x => x.classList.remove('speaking')); el.classList.add('speaking'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }) } }
    }
  }

  return {
    kind: 'text',
    getToc: async () => [],
    goToFraction,
    goToPos: pos => goToFraction(pos.fraction || 0),
    goToResult: r => { const el = paras()[r.idx]; if (el) flash(el) },
    stopSpeaking: () => col.querySelectorAll('.speaking').forEach(x => x.classList.remove('speaking')),
    search,
    speakIter,    next: () => scroll.scrollBy({ top: scroll.clientHeight * 0.88 }),
    prev: () => scroll.scrollBy({ top: -scroll.clientHeight * 0.88 }),
    setPrefs,
    destroy: () => scroll.remove(),
  }
}
