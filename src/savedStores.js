// Stores the person saved: [{id, done}], kept in this browser and shared by the public app and the editor.
const STORAGE_KEY = 'savedStores', OLD_KEY = 'ruta' // the old key held {id, hecha}

export function readSaved() {
  try {
    const current = localStorage.getItem(STORAGE_KEY), list = JSON.parse(current ?? localStorage.getItem(OLD_KEY))
    return Array.isArray(list) ? list.filter(x => typeof x?.id === 'string').map(({ id, done, hecha }) => (done || hecha ? { id, done: true } : { id })) : []
  } catch { return [] }
}
export function writeSaved(list) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); localStorage.removeItem(OLD_KEY) } catch { /* storage blocked */ }
}
