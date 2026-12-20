// Small UI helpers: escaping, covers, toasts, bottom sheets, and making the
// phone's Back button close the reader or a sheet instead of leaving the app.

import { icon } from './icons.js'
import { FORMATS } from './library.js'

export const $ = (s, root = document) => root.querySelector(s)
export const $$ = (s, root = document) => [...root.querySelectorAll(s)]

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export function bytes(n) {
  if (!n) return '—'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++ }
  return (n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)) + ' ' + u[i]
}

export function ago(t) {
  if (!t) return 'never'
  const s = (Date.now() - t) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return Math.round(s / 60) + ' min ago'
  if (s < 86400) return Math.round(s / 3600) + ' h ago'
  const d = Math.round(s / 86400)
  return d === 1 ? 'yesterday' : d + ' days ago'
}

export const num = n => new Intl.NumberFormat().format(n || 0)

function hash(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

// Every book wears a brown-paper cover with a school label on it.
// Kraft shade and label tilt vary a little per book; the label's border
// colour tells you the format.
export function cover(b, { progress = 0, offline = false, big = false } = {}) {
  const h = hash(b.id || b.name || '')
  const hue = 27 + (h % 9) - 4
  const lit = 44 + ((h >> 4) % 9) - 4
  const tilt = (((h >> 8) % 7) - 3) * 0.45
  const f = FORMATS[b.ext]
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100)
  return `<div class="cover${big ? ' big' : ''}" data-fmt="${esc(b.ext)}" style="--kh:${hue};--kl:${lit}%;--tilt:${tilt}deg">
    <div class="label"><span class="lt">${esc(b.title || b.name)}</span><span class="lf">${esc(f?.label || (b.ext || 'file').toUpperCase())}</span></div>
    ${pct ? `<i class="pbar"><b style="width:${pct}%"></b></i>` : ''}
    ${offline ? `<span class="badge" title="Available offline">${icon('check')}</span>` : ''}
  </div>`
}

// ---------- toast ----------
let toastTimer = 0
export function toast(msg, { action, onAction, ms = 3800, sticky = false } = {}) {
  const t = $('#toast')
  t.innerHTML = `<span class="tmsg">${esc(msg)}</span>${action ? `<button class="tact">${esc(action)}</button>` : ''}`
  t.classList.add('show')
  clearTimeout(toastTimer)
  if (action) $('.tact', t).onclick = () => { hideToast(); onAction?.() }
  if (!sticky) toastTimer = setTimeout(hideToast, ms)
  return { update: m => { const e = $('.tmsg', t); if (e) e.textContent = m }, hide: hideToast }
}
export function hideToast() { $('#toast').classList.remove('show') }

// ---------- back-button aware layers ----------
const layers = []
export function pushLayer(close) {
  layers.push(close)
  history.pushState({ pkLayer: layers.length }, '')
}
export function closeTop() {
  if (layers.length) history.back()
}
// Each pushed history entry remembers how many layers were open, so a jump of
// several steps (history.go(-3)) closes exactly the right number.
window.addEventListener('popstate', e => {
  const depth = e.state?.pkLayer || 0
  while (layers.length > depth) {
    const close = layers.pop()
    try { close?.() } catch (err) { console.error(err) }
  }
})
export function closeLayers(n) {
  if (n > 0) history.go(-n)
}
export const layerCount = () => layers.length

// ---------- bottom sheet ----------
export function sheet(html, { onOpen, cls = '' } = {}) {
  const wrap = $('#sheet')
  wrap.innerHTML = `<div class="scrim" data-close></div><div class="panel ${cls}" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`
  wrap.hidden = false
  requestAnimationFrame(() => wrap.classList.add('open'))
  const panel = $('.panel', wrap)
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    wrap.classList.remove('open')
    setTimeout(() => { if (!wrap.classList.contains('open')) { wrap.hidden = true; wrap.innerHTML = '' } }, 260)
  }
  pushLayer(close)
  wrap.onclick = e => { if (e.target.closest('[data-close]')) closeTop() }
  // drag the sheet down to close it
  let drag = null
  panel.addEventListener('pointerdown', e => {
    const top = panel.getBoundingClientRect().top
    if (e.clientY - top > 64 || panel.scrollTop > 0) return
    drag = { y: e.clientY, dy: 0, id: e.pointerId }
    panel.style.transition = 'none'
  })
  panel.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return
    drag.dy = Math.max(0, e.clientY - drag.y)
    if (drag.dy > 4) panel.setPointerCapture?.(e.pointerId)
    panel.style.transform = `translateY(${drag.dy}px)`
  })
  const end = () => {
    if (!drag) return
    const far = drag.dy > 90
    drag = null
    panel.style.transition = ''
    panel.style.transform = ''
    if (far) closeTop()
  }
  panel.addEventListener('pointerup', end)
  panel.addEventListener('pointercancel', end)
  onOpen?.(panel)
  return { panel, close: () => closeTop() }
}

export { icon }
