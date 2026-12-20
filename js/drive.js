// Google sign-in (Google Identity Services, token model) and Google Drive REST calls.
// No server is involved: the browser talks to Google directly with a short-lived token.

import { CLIENT_ID } from '../config.js'

const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly', // read your books
  'https://www.googleapis.com/auth/drive.appdata',  // private app folder for reading-position sync
].join(' ')
const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const TOKEN_KEY = 'pk.token'

export class AuthError extends Error {}
export class OfflineError extends Error {}

let tokenClient = null
let token = null
let tokenExp = 0
let waiters = []
let waitTimer = 0
let gisPromise = null
const listeners = new Set()

export const onAuthChange = fn => listeners.add(fn)
const emit = () => listeners.forEach(fn => { try { fn(isAuthorized()) } catch (e) { console.error(e) } })

export const getClientId = () => (localStorage.getItem('pk.clientId') || CLIENT_ID || '').trim()
export const hasClientId = () => /^[\w-]+\.apps\.googleusercontent\.com$/.test(getClientId())
export const clientIdFromConfig = () => !!CLIENT_ID && !localStorage.getItem('pk.clientId')
export function setClientId(id) {
  localStorage.setItem('pk.clientId', id.trim())
  tokenClient = null
}

try {
  const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null')
  if (t && t.exp > Date.now()) { token = t.token; tokenExp = t.exp }
} catch { /* ignore */ }

export const isAuthorized = () => !!token && Date.now() < tokenExp - 60_000
export const wasConnected = () => localStorage.getItem('pk.connected') === '1'
export const accountEmail = () => localStorage.getItem('pk.email') || ''

export function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  if (gisPromise) return gisPromise
  gisPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => { initClient(); resolve() }
    s.onerror = () => { gisPromise = null; s.remove(); reject(new OfflineError('Could not load Google sign-in')) }
    document.head.append(s)
  })
  return gisPromise
}

export const gisReady = () => !!window.google?.accounts?.oauth2

function initClient() {
  if (tokenClient) return tokenClient
  if (!gisReady() || !hasClientId()) return null
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: getClientId(),
    scope: SCOPES,
    callback: resp => {
      if (resp.error) return settle(new AuthError(resp.error_description || resp.error))
      token = resp.access_token
      tokenExp = Date.now() + (Number(resp.expires_in) || 3600) * 1000
      localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp: tokenExp }))
      localStorage.setItem('pk.connected', '1')
      settle(null)
    },
    error_callback: err => settle(new AuthError(
      err?.type === 'popup_closed' ? 'Sign-in window was closed'
        : err?.type === 'popup_failed_to_open' ? 'The sign-in window was blocked. Allow pop-ups for this site and try again.'
          : (err?.message || 'Sign-in did not finish'))),
  })
  return tokenClient
}

function settle(err) {
  clearTimeout(waitTimer)
  const w = waiters
  waiters = []
  for (const { resolve, reject } of w) err ? reject(err) : resolve(token)
  emit()
}

// Get a valid token. When a Google pop-up is needed this must be called
// synchronously from a tap/click handler (before any await), or the
// browser blocks the pop-up.
export function ensureAuth() {
  if (isAuthorized()) return Promise.resolve(token)
  if (!navigator.onLine) return Promise.reject(new OfflineError('You are offline'))
  const client = initClient()
  if (!client) return Promise.reject(new AuthError(hasClientId()
    ? 'Google sign-in is still loading. Try again in a moment.'
    : 'Add your Google Client ID in Settings first.'))
  return new Promise((resolve, reject) => {
    waiters.push({ resolve, reject })
    if (waiters.length > 1) return
    clearTimeout(waitTimer)
    waitTimer = setTimeout(() => settle(new AuthError('Sign-in timed out')), 180_000)
    client.requestAccessToken({ prompt: '', login_hint: accountEmail() || undefined })
  })
}

export function signOut() {
  try { if (token && gisReady()) google.accounts.oauth2.revoke(token, () => {}) } catch { /* ignore */ }
  token = null
  tokenExp = 0
  for (const k of [TOKEN_KEY, 'pk.connected', 'pk.email', 'pk.name']) localStorage.removeItem(k)
  emit()
}

async function call(url, opts = {}) {
  if (!navigator.onLine) throw new OfflineError('You are offline')
  if (!isAuthorized()) throw new AuthError('Drive needs reconnecting')
  let res
  try {
    res = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + token, ...(opts.headers || {}) } })
  } catch (e) {
    if (e.name === 'AbortError') throw e
    throw new OfflineError('Network problem. Check your internet connection.')
  }
  if (res.status === 401) {
    token = null
    tokenExp = 0
    localStorage.removeItem(TOKEN_KEY)
    emit()
    throw new AuthError('Drive needs reconnecting')
  }
  if (!res.ok) {
    let msg = res.statusText
    try { msg = (await res.json()).error?.message || msg } catch { /* ignore */ }
    throw new Error(`Google Drive said: ${msg} (${res.status})`)
  }
  return res
}

const qs = o => new URLSearchParams(o).toString()
const FIELDS = 'id,name,mimeType,size,modifiedTime,thumbnailLink,shortcutDetails'

// Every item directly inside a folder. folderId can be 'root' (My Drive) or 'shared' (Shared with me).
export async function listChildren(folderId, signal) {
  const q = folderId === 'shared'
    ? 'sharedWithMe = true and trashed = false'
    : `'${folderId}' in parents and trashed = false`
  const files = []
  let pageToken
  do {
    const p = {
      q, pageSize: 1000, fields: `nextPageToken,files(${FIELDS})`,
      orderBy: 'folder,name_natural', supportsAllDrives: true, includeItemsFromAllDrives: true,
    }
    if (pageToken) p.pageToken = pageToken
    const r = await (await call(`${API}/files?${qs(p)}`, { signal })).json()
    files.push(...(r.files || []))
    pageToken = r.nextPageToken
  } while (pageToken)
  return files
}

export async function getMeta(id) {
  const p = { fields: FIELDS + ',parents', supportsAllDrives: true }
  return (await call(`${API}/files/${encodeURIComponent(id)}?${qs(p)}`)).json()
}

// Download a file's bytes, reporting progress.
export async function download(id, { onProgress, signal, size } = {}) {
  const res = await call(`${API}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`, { signal })
  const total = Number(res.headers.get('content-length')) || Number(size) || 0
  const type = res.headers.get('content-type') || 'application/octet-stream'
  if (!res.body || !onProgress) return res.blob()
  const reader = res.body.getReader()
  const chunks = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    got += value.length
    onProgress(got, total)
  }
  return new Blob(chunks, { type })
}

export async function about() {
  const r = await (await call(`${API}/about?fields=user(displayName,emailAddress)`)).json()
  if (r.user?.emailAddress) localStorage.setItem('pk.email', r.user.emailAddress)
  if (r.user?.displayName) localStorage.setItem('pk.name', r.user.displayName)
  return r.user
}

// ---- private app folder (appDataFolder) used for sync ----
export async function appFind(name) {
  const p = { spaces: 'appDataFolder', q: `name = '${name}' and trashed = false`, fields: 'files(id,modifiedTime)', pageSize: 10 }
  const r = await (await call(`${API}/files?${qs(p)}`)).json()
  return r.files?.[0] || null
}

export async function appRead(id) {
  return (await call(`${API}/files/${encodeURIComponent(id)}?alt=media`)).json()
}

export async function appWrite(id, name, data, { keepalive = false } = {}) {
  const body = JSON.stringify(data)
  if (id) {
    await call(`${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body,
      keepalive: keepalive && body.length < 60_000,
    })
    return id
  }
  const b = 'pk' + Math.random().toString(36).slice(2)
  const meta = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/json' })
  const multipart = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`
  const r = await (await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body: multipart,
  })).json()
  return r.id
}

export const driveUrl = id => `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`
export const folderUrl = id => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`
