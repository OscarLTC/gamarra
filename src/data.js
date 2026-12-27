// Shared by the public app, the 3D editor and walk mode.
/** Internet version (`npm run deploy`): read-only, with the data copied as files. */
export const IS_PUBLIC = import.meta.env.MODE === 'public'
const STATIC_FILES = { '/city.json': 'city.json', '/api/data': 'data.json' }
export const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
export const byName = (a, b) => a.name.localeCompare(b.name, 'es')

export async function request(url, method = 'GET', body) {
  if (IS_PUBLIC) url = STATIC_FILES[url]
  const isPhoto = body instanceof ArrayBuffer
  const r = await fetch(url, { method, headers: body && { 'content-type': isPhoto ? 'image/jpeg' : 'application/json' }, body: body && (isPhoto ? body : JSON.stringify(body)) })
  const d = await r.json().catch(() => null)
  // No JSON means our server did not answer: treat it as no connection, not as a rejection.
  if (!r.ok || !d) throw Object.assign(new Error(d?.error || 'No se pudo conectar con el guardado'), { status: d ? r.status : 0 })
  return d
}

/** OpenStreetMap buildings + corrections. A store on a floor above the recorded ones makes the building taller. */
export function resolveBuildings(city, corrections, points, covers = {}) {
  const highest = new Map(), lowest = new Map()
  for (const p of points) if (p.floor != null) {
    highest.set(p.building, Math.max(highest.get(p.building) || 0, p.floor))
    lowest.set(p.building, Math.max(lowest.get(p.building) || 0, -p.floor))
  }
  return new Map((city?.buildings || []).map(e => {
    const c = corrections[e.id]
    return [e.id, {
      id: e.id, cover: covers[e.id] || 0, name: c ? c.name : e.n || '', address: c?.address || '', approximate: !!c?.approximate, street: e.d || '',
      floors: Math.max(c?.floors ?? e.p, highest.get(e.id) || 0), basements: Math.max(c?.basements ?? 0, lowest.get(e.id) || 0),
      isGallery: !!e.gal || !!c?.name, estimated: !!e.est && (!c || c.source === 'tg'),
    }]
  }))
}

// crypto.randomUUID does not exist on http pages, such as when the phone connects over wifi.
export const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('')
export const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-') }
export const shortDate = s => new Date(s + 'T12:00').toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })

/** Shrinks the photo to 1280 px and converts it to JPEG. This also removes hidden data such as the GPS position. */
export async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const f = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.8))
    if (!b) throw new Error('vacía')
    return await b.arrayBuffer()
  } finally { URL.revokeObjectURL(url) }
}

export const floorLabel = p => (p == null ? 'Piso por confirmar' : p < 0 ? `Sótano ${-p}` : `Piso ${p}`)
export const floorsOf = b => [...Array.from({ length: b.basements }, (_, i) => i - b.basements), ...Array.from({ length: b.floors }, (_, i) => i + 1)]
