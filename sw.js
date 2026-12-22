// Pustakam service worker: keeps the app itself on the device so it opens
// without internet. Your books are stored separately (IndexedDB), not here.
// This file is generated; the version changes whenever any app file changes.

const VERSION = '15b208bfd4'
const APP_CACHE = 'pk-app-' + VERSION
const RUNTIME = 'pk-runtime-v1'
const FILES = [
  "./",
  "app.css",
  "config.js",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "index.html",
  "js/app.js",
  "js/db.js",
  "js/drive.js",
  "js/icons.js",
  "js/library.js",
  "js/look.js",
  "js/reader.js",
  "js/readers/ebook.js",
  "js/readers/pdf.js",
  "js/readers/text.js",
  "js/sync.js",
  "js/ui.js",
  "manifest.webmanifest",
  "themes.css",
  "vendor/foliate/comic-book.js",
  "vendor/foliate/epub.js",
  "vendor/foliate/epubcfi.js",
  "vendor/foliate/fb2.js",
  "vendor/foliate/fixed-layout.js",
  "vendor/foliate/footnotes.js",
  "vendor/foliate/mobi.js",
  "vendor/foliate/overlayer.js",
  "vendor/foliate/paginator.js",
  "vendor/foliate/progress.js",
  "vendor/foliate/search.js",
  "vendor/foliate/text-walker.js",
  "vendor/foliate/tts.js",
  "vendor/foliate/vendor/fflate.js",
  "vendor/foliate/vendor/zip.js",
  "vendor/foliate/view.js",
  "vendor/fonts/fraunces-latin-700-normal.woff2",
  "vendor/fonts/hind-guntur-telugu-400-normal.woff2",
  "vendor/fonts/hind-guntur-telugu-600-normal.woff2",
  "vendor/fonts/hind-guntur-telugu-700-normal.woff2",
  "vendor/fonts/plus-jakarta-sans-latin-500-normal.woff2",
  "vendor/fonts/plus-jakarta-sans-latin-700-normal.woff2",
  "vendor/fonts/plus-jakarta-sans-latin-800-normal.woff2",
  "vendor/mammoth/mammoth.browser.min.js",
  "vendor/pdfjs/iccs/CGATS001Compat-v2-micro.icc",
  "vendor/pdfjs/pdf.min.mjs",
  "vendor/pdfjs/pdf.worker.min.mjs",
  "vendor/pdfjs/standard_fonts/FoxitDingbats.pfb",
  "vendor/pdfjs/standard_fonts/FoxitFixed.pfb",
  "vendor/pdfjs/standard_fonts/FoxitFixedBold.pfb",
  "vendor/pdfjs/standard_fonts/FoxitFixedBoldItalic.pfb",
  "vendor/pdfjs/standard_fonts/FoxitFixedItalic.pfb",
  "vendor/pdfjs/standard_fonts/FoxitSerif.pfb",
  "vendor/pdfjs/standard_fonts/FoxitSerifBold.pfb",
  "vendor/pdfjs/standard_fonts/FoxitSerifBoldItalic.pfb",
  "vendor/pdfjs/standard_fonts/FoxitSerifItalic.pfb",
  "vendor/pdfjs/standard_fonts/FoxitSymbol.pfb",
  "vendor/pdfjs/standard_fonts/LiberationSans-Bold.ttf",
  "vendor/pdfjs/standard_fonts/LiberationSans-BoldItalic.ttf",
  "vendor/pdfjs/standard_fonts/LiberationSans-Italic.ttf",
  "vendor/pdfjs/standard_fonts/LiberationSans-Regular.ttf",
  "vendor/pdfjs/wasm/jbig2.wasm",
  "vendor/pdfjs/wasm/jbig2_nowasm_fallback.js",
  "vendor/pdfjs/wasm/openjpeg.wasm",
  "vendor/pdfjs/wasm/openjpeg_nowasm_fallback.js",
  "vendor/pdfjs/wasm/qcms_bg.wasm"
]

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP_CACHE).then(c => c.addAll(FILES)))
})

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('pk-app-') && k !== APP_CACHE) await caches.delete(k)
    await self.clients.claim()
  })())
})

self.addEventListener('message', e => {
  if (e.data === 'skipWaiting') self.skipWaiting()
})

async function cacheFirst(req, cacheName) {
  const hit = await caches.match(req, { ignoreSearch: true })
  if (hit) return hit
  const res = await fetch(req)
  if (res.ok || res.type === 'opaque') (await caches.open(cacheName)).put(req, res.clone())
  return res
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(RUNTIME)
  const hit = await cache.match(req)
  const net = fetch(req).then(res => {
    if (res.ok || res.type === 'opaque') cache.put(req, res.clone())
    return res
  }).catch(() => hit)
  return hit || net
}

async function networkFirst(req) {
  try {
    const res = await fetch(req)
    if (res.ok || res.type === 'opaque') (await caches.open(RUNTIME)).put(req, res.clone())
    return res
  } catch (e) {
    const hit = await caches.match(req)
    if (hit) return hit
    throw e
  }
}

// A book shared to Pustakam from another app (Android's Share menu) arrives
// here as a form post. Keep it for the page, then open the app.
self.addEventListener('fetch', e => {
  const req = e.request
  const url0 = new URL(req.url)
  if (req.method === 'POST' && url0.origin === self.location.origin && url0.pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      try {
        const form = await req.formData()
        const file = form.getAll('book').find(f => f && typeof f === 'object' && f.size)
        if (file) {
          const c = await caches.open('pk-share')
          await c.put('./shared-book', new Response(file, { headers: { 'x-name': encodeURIComponent(file.name || 'book'), 'content-type': file.type || 'application/octet-stream' } }))
          return Response.redirect('./?shared=1', 303)
        }
      } catch (err) { /* fall through */ }
      return Response.redirect('./?shared=0', 303)
    })())
    return
  }
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  // Google Drive API calls always go straight to the network
  if (url.hostname === 'www.googleapis.com' || url.hostname === 'oauth2.googleapis.com') return

  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') {
      e.respondWith(caches.match('./', { ignoreSearch: true }).then(hit => hit || fetch(req)))
      return
    }
    e.respondWith(cacheFirst(req, APP_CACHE))
    return
  }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(staleWhileRevalidate(req))
    return
  }
  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(cacheFirst(req, RUNTIME))
    return
  }
  if (url.hostname === 'accounts.google.com' && url.pathname.startsWith('/gsi/client')) {
    e.respondWith(networkFirst(req))
  }
})
