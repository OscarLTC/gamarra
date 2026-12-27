// Walk mode queue: every change is saved on the phone first (IndexedDB) and uploaded when there is a connection.
// One entry per store and one per photo: editing the same one twice only uploads the last version.
import { request } from './data.js'

const pending = new Map(), listeners = new Set()
let db = null, uploading = false, rerun = false, v = Date.now()
export const status = { persisted: true, error: '' }

const toPromise = r => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error) })
const storeOf = (n, mode) => db.transaction(n, mode).objectStore(n)
async function write(n, k, value) {
  if (!db) return
  try {
    const t = db.transaction(n, 'readwrite'), o = t.objectStore(n)
    value === undefined ? o.delete(k) : o.put(value, k)
    await new Promise((ok, fail) => { t.oncomplete = ok; t.onerror = t.onabort = () => fail(t.error) })
  } catch (e) { console.error(e); status.persisted = false }
}
const notify = () => listeners.forEach(f => f())
export const listen = f => { listeners.add(f); return () => listeners.delete(f) }
export const pendingList = () => [...pending.values()]

export async function openQueue() {
  if (db) return
  try {
    const r = indexedDB.open('gamarra-walk', 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('queue'); r.result.createObjectStore('cache') }
    db = await toPromise(r)
    for (const e of await toPromise(storeOf('queue', 'readonly').getAll())) pending.set(e.k, e)
    navigator.storage?.persist?.().catch(() => {})
  } catch (e) { console.error(e); status.persisted = false }
}
/** Fetches from the server and keeps a copy; without a connection it returns the last copy. */
export async function fetchCached(url) {
  try { const d = await request(url); await write('cache', url, d); return d }
  catch (e) {
    if (e.status) throw e
    const d = db && (await toPromise(storeOf('cache', 'readonly').get(url)).catch(() => null))
    if (!d) throw e
    return d
  }
}
export async function enqueue(type, id, data) {
  const k = `${type === 'photo' || type === 'cover' ? type : 'point'}:${id}`, e = { k, type, id, data, v: ++v }
  pending.set(k, e)
  if (type === 'delete') { pending.delete(`photo:${id}`); await write('queue', `photo:${id}`) }
  await write('queue', k, e)
  notify(); upload()
}
/** Points from the server with the pending changes on top. */
export function applyPending(points) {
  const m = new Map(points.map(p => [p.id, p]))
  for (const e of pending.values()) if (e.type === 'point') m.set(e.id, e.data); else if (e.type === 'delete') m.delete(e.id)
  return [...m.values()]
}
export async function upload() {
  if (uploading) { rerun = true; return } // something new came in: upload it when this round ends
  if (!pending.size) return
  uploading = true
  rerun = false
  let error = ''
  // Photos go first, so no store points to a photo that never arrived.
  for (const e of pendingList().sort((a, b) => (b.type === 'photo') - (a.type === 'photo') || a.v - b.v)) {
    try {
      if (e.type === 'photo') await request(`/api/photos/${e.id}`, 'PUT', e.data)
      else if (e.type === 'cover') Object.assign(e, await request(`/api/covers/${e.id}`, 'PUT', e.data))
      else if (e.type === 'delete') await request(`/api/points/${e.id}`, 'DELETE')
      else await request(`/api/points/${e.id}`, 'PUT', e.data)
      listeners.forEach(f => f(e))
      if (pending.get(e.k)?.v === e.v) { pending.delete(e.k); await write('queue', e.k) }
    } catch (x) {
      if (!x.status) { error = ''; break } // no connection: retry later
      error = x.message
      if (x.status === 401) break
    }
  }
  status.error = error
  uploading = false
  notify()
  if (rerun) upload()
}
addEventListener('online', upload)
document.addEventListener('visibilitychange', () => { if (!document.hidden) upload() })
setInterval(upload, 15000)
