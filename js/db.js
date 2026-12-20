// Small promise wrapper around IndexedDB.
// Stores:
//   kv        key/value settings and cached folder listings
//   books     the scanned library index (one record per book)
//   files     downloaded book files kept for offline reading
//   progress  reading position per book

const DB_NAME = 'pustakam'
const DB_VERSION = 1
let dbp

function open() {
  if (dbp) return dbp
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
      if (!db.objectStoreNames.contains('books')) {
        const s = db.createObjectStore('books', { keyPath: 'id' })
        s.createIndex('libId', 'libId')
      }
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('progress')) db.createObjectStore('progress', { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbp
}

const done = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})

async function store(name, mode = 'readonly') {
  const db = await open()
  return db.transaction(name, mode).objectStore(name)
}

export async function get(name, key) {
  return done((await store(name)).get(key))
}

export async function put(name, value, key) {
  const s = await store(name, 'readwrite')
  return done(key === undefined ? s.put(value) : s.put(value, key))
}

export async function del(name, key) {
  return done((await store(name, 'readwrite')).delete(key))
}

export async function all(name) {
  return done((await store(name)).getAll())
}

export async function keys(name) {
  return done((await store(name)).getAllKeys())
}

export async function clear(name) {
  return done((await store(name, 'readwrite')).clear())
}

// Write many records in one transaction (much faster for thousands of books).
export async function putMany(name, values) {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, 'readwrite')
    const s = tx.objectStore(name)
    for (const v of values) s.put(v)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

export async function delMany(name, ids) {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, 'readwrite')
    const s = tx.objectStore(name)
    for (const id of ids) s.delete(id)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

// All records of `name` whose index `index` equals `value`
export async function byIndex(name, index, value) {
  return done((await store(name)).index(index).getAll(value))
}

// Settings live in the kv store under "set:<name>"
export const getSetting = async (k, fallback) => {
  const v = await get('kv', 'set:' + k)
  return v === undefined ? fallback : v
}
export const setSetting = (k, v) => put('kv', v, 'set:' + k)
