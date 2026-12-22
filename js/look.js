// Looks: the whole app's visual style. The choice is kept on this device and
// applied before the page paints (see the small script in index.html).

export const STYLES = [
  { id: 'glass', name: 'Liquid Glass', note: 'Frosted glass over a soft sky', tc: ['#c9d2f3', '#1c2142'],
    art: { b: 'linear-gradient(160deg,#9ab4dc,#c7c3ef)', c: ['#fde9c4', '#e6dcff', '#ffd9e3'], a: '#0a84ff', r: 7, sh: '0 3px 6px rgb(40 60 120 / .25)' } },
  { id: 'm3', name: 'Material 3 Expressive', note: "Android's bold colour and shapes", tc: ['#fdf7ff', '#141218'],
    art: { b: '#fdf7ff', c: ['#ffd8e4', '#c4eed0', '#e8def8'], a: '#6750a4', r: '50% 50% 9px 9px / 30% 30% 9px 9px|9px|9px 22px 9px 9px' } },
  { id: 'aur', name: 'Aurora', note: 'Glowing colours behind dark glass', tc: ['#0c0a24', '#0c0a24'], dark: true,
    art: { b: 'radial-gradient(circle at 20% 30%,#7b3fe4,transparent 55%),radial-gradient(circle at 85% 75%,#1fc7c1,transparent 55%),radial-gradient(circle at 70% 10%,#ff5fa2,transparent 45%),#0c0a24', c: ['rgb(255 255 255 / .16)', '#8b5cf6aa', '#14b8a6aa'], a: '#a78bfa', r: 7, bd: '1px solid rgb(255 255 255 / .25)' } },
  { id: 'clay', name: 'Claymorphism', note: 'Puffy, soft and playful', tc: ['#f5dfe9', '#2a1f33'],
    art: { b: '#f5dfe9', c: ['#a8e6cf', '#ffd27a', '#c3b1ff'], a: '#e0487a', r: 11, sh: '3px 4px 7px rgb(130 70 120 / .3),inset -2px -3px 5px rgb(0 0 0 / .08),inset 2px 2px 5px rgb(255 255 255 / .8)' } },
  { id: 'neu', name: 'Neumorphism', note: 'Shapes pressed into one surface', tc: ['#e3e6ec', '#2b2e36'],
    art: { b: '#e3e6ec', c: ['#e3e6ec', '#e3e6ec', '#e3e6ec'], a: '#5b67f0', r: 9, sh: '3px 3px 6px #c1c5ce,-3px -3px 6px #fff' } },
  { id: 'sk', name: 'Wooden shelf', note: 'Cloth-bound books on real wood', tc: ['#4a2f1b', '#4a2f1b'], dark: true,
    art: { b: 'repeating-linear-gradient(92deg,rgb(0 0 0 / .08) 0 2px,transparent 2px 9px),#5a3a22', c: ['#7a1f1f', '#1e3d59', '#2f5a3f'], a: '#d9a64a', r: '2px 5px 5px 2px', sh: 'inset 4px 0 0 rgb(0 0 0 / .3),2px 4px 5px rgb(0 0 0 / .5)' } },
  { id: 'ben', name: 'Bento', note: 'Tiles of different sizes', tc: ['#f2f0eb', '#111111'],
    art: { b: '#f2f0eb', c: ['#ffcf4a', '#c9e7ff', '#181818'], a: '#181818', r: 10, bento: true } },
  { id: 'nb', name: 'Neubrutalism', note: 'Thick outlines, loud colours', tc: ['#fff4d6', '#1b1b1b'],
    art: { b: '#fff4d6', c: ['#ff5c8a', '#7aa0ff', '#ffd23f'], a: '#000', r: 2, bd: '2px solid #000', sh: '3px 3px 0 #000' } },
  { id: 'ed', name: 'Editorial', note: 'A literary magazine on paper', tc: ['#fbfaf7', '#15130f'],
    art: { b: '#fbfaf7', c: ['#efebe3', '#16130f', '#b23a2a'], a: '#16130f', r: 0, bd: '1px solid #d9d4ca', rule: true } },
  { id: 'dd', name: 'Data-dense', note: 'More books on every screen', tc: ['#f6f8fa', '#0d1117'],
    art: { b: '#f6f8fa', c: ['#1a7f37', '#8250df', '#0969da'], a: '#0969da', r: 4, rows: true } },
  { id: 'chr', name: 'Chrome', note: 'Polished metal and gold', tc: ['#1c1e24', '#1c1e24'], dark: true,
    art: { b: 'linear-gradient(170deg,#1a1c22,#3a3e48 50%,#15161a)', c: ['linear-gradient(160deg,#5b6170,#262930)', 'linear-gradient(160deg,#e8cf8e,#a88234)', 'linear-gradient(160deg,#eef1f6,#9aa3b4)'], a: 'linear-gradient(90deg,#9aa3b5,#fff)', r: 7, bd: '1px solid rgb(255 255 255 / .3)' } },
  { id: 'am', name: 'AMOLED black', note: 'Pure black, saves battery', tc: ['#000000', '#000000'], dark: true,
    art: { b: '#000', c: ['#111', '#ff8a3d', '#111'], a: '#ff8a3d', r: 7, bd: '1px solid #2a2a2a' } },
]

const KEY = 'pk.style'
const darkMQ = matchMedia('(prefers-color-scheme: dark)')

export function currentLook() {
  let v = 'glass'
  try { v = localStorage.getItem(KEY) || 'glass' } catch {}
  return STYLES.some(s => s.id === v) ? v : 'glass'
}

export function applyLook(id) {
  if (!STYLES.some(s => s.id === id)) id = 'glass'
  try { localStorage.setItem(KEY, id) } catch {}
  document.documentElement.dataset.style = id
  syncThemeColor()
}

// The phone's status bar colour follows the look (the reader sets its own).
export function syncThemeColor() {
  if (document.body?.classList.contains('reading')) return
  const s = STYLES.find(x => x.id === currentLook())
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', darkMQ.matches ? s.tc[1] : s.tc[0])
}
darkMQ.addEventListener('change', syncThemeColor)

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

function art(a) {
  const radii = String(a.r ?? 7).split('|')
  const covers = a.c.map((c, i) => {
    const r = radii[i] ?? radii[0]
    const st = `background:${c};border-radius:${/[a-z%]/.test(r) ? r : r + 'px'};${a.bd ? 'border:' + a.bd + ';' : ''}${a.sh ? 'box-shadow:' + a.sh + ';' : ''}`
    return `<i style="${esc(st)}"></i>`
  }).join('')
  const cls = ['lk-art', a.bento && 'bento', a.rows && 'rows', a.rule && 'rule'].filter(Boolean).join(' ')
  return `<span class="${cls}" style="${esc('background:' + a.b)}"><em style="${esc('background:' + a.a)}"></em>${covers}</span>`
}

export function looksHTML() {
  const cur = currentLook()
  return `<div class="looks" role="radiogroup" aria-label="Look">${STYLES.map(s => `
    <button class="lk" role="radio" aria-checked="${s.id === cur}" data-look="${s.id}">
      ${art(s.art)}
      <span class="lk-t"><b>${esc(s.name)}</b><small>${esc(s.note)}${s.dark ? ' · always dark' : ''}</small></span>
    </button>`).join('')}</div>`
}
