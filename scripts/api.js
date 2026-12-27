// Local storage in data/. This computer has direct access; other devices on the network need the key from `npm run phone`.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanPurchase } from '../src/purchase.js'

const DATA_FILE = process.env.GAMARRA_DATA || fileURLToPath(new URL('../data/gamarra.json', import.meta.url))
const PHOTOS_DIR = join(dirname(DATA_FILE), 'photos')
let queue = Promise.resolve()

const readData = async () => JSON.parse(await readFile(DATA_FILE, 'utf8'))
const updateData = fn => {
  const turn = queue.then(async () => {
    const d = await readData()
    fn(d)
    await writeFile(DATA_FILE + '.tmp', JSON.stringify(d, null, 1))
    await rename(DATA_FILE + '.tmp', DATA_FILE)
  })
  queue = turn.catch(() => {})
  return turn
}
const cleanText = (v, n) => String(v ?? '').trim().slice(0, n)
const cleanInt = (v, min, max) => Math.min(max, Math.max(min, Math.round(Number(v)) || min))
const badRequest = m => Object.assign(new Error(m), { status: 400 })

function cleanPoint(p, id) {
  const name = cleanText(p.name, 80)
  if (!name) throw badRequest('Falta el nombre')
  if (!cleanText(p.building, 30) || !Number.isFinite(p.x) || !Number.isFinite(p.z)) throw badRequest('Falta la ubicación')
  return {
    id, name, building: cleanText(p.building, 30),
    categories: (Array.isArray(p.categories) ? p.categories : []).slice(0, 12).map(r => cleanText(r, 30)),
    floor: p.floor == null ? null : cleanInt(p.floor, -5, 40),
    stand: cleanText(p.stand, 30), phone: cleanText(p.phone, 30), instagram: cleanText(p.instagram, 60), note: cleanText(p.note, 600),
    x: p.x, z: p.z, ...(['osm', 'tg'].includes(p.source) ? { source: p.source } : {}),
    ...(/^https:\/\/todogamarra\.com\/stores\/[\w-]+$/.test(p.url) ? { url: p.url } : {}),
    ...(Number.isSafeInteger(p.photo) ? { photo: p.photo } : {}), ...(/^\d{4}-\d\d-\d\d$/.test(p.verifiedOn) ? { verifiedOn: p.verifiedOn } : {}),
    ...(/^logo-[\w-]{1,34}$/.test(p.logo) ? { logo: p.logo } : {}), ...(/^https:\/\/[\w.-]+(\/[\w./-]*)?$/.test(p.website) ? { website: p.website.slice(0, 120) } : {}),
    ...cleanPurchase(p),
    ...(p.approximate === true ? { approximate: true } : {}), ...(p.probable === true ? { probable: true } : {}),
  }
}
async function readBody(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw badRequest('Se espera JSON')
  let s = ''
  for await (const c of req) if ((s += c).length > 20000) throw badRequest('Demasiado grande')
  try { return JSON.parse(s) } catch { throw badRequest('JSON inválido') }
}

async function readImage(req) {
  if (req.headers['content-type'] !== 'image/jpeg') throw badRequest('Se espera una foto JPEG')
  const t = []
  let n = 0
  for await (const c of req) { if ((n += c.length) > 4e6) throw badRequest('La foto pesa demasiado'); t.push(c) }
  const b = Buffer.concat(t)
  if (b[0] !== 0xff || b[1] !== 0xd8) throw badRequest('La foto no es válida')
  return b
}
const isAllowed = req => {
  if (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return true
  const c = process.env.GAMARRA_KEY
  return !!c && (req.headers.cookie || '').split(/;\s*/).includes(`key=${c}`)
}

async function savePhoto(id, req) {
  const b = await readImage(req), f = join(PHOTOS_DIR, id + '.jpg')
  await mkdir(PHOTOS_DIR, { recursive: true })
  await writeFile(f + '.tmp', b)
  await rename(f + '.tmp', f)
  return createHash('sha1').update(b).digest('hex')
}
/** Credit of someone else's photo. Only valid for that exact image: replacing it removes the credit. */
const creditFor = (d, id, sha) => {
  const c = d.credits?.[id]
  if (c && c.sha !== sha) delete d.credits[id]
  return d.credits?.[id] || null
}

export async function api(req, res, next) {
  const [, root, resource, id] = req.url.split('?')[0].split('/')
  if (root !== 'api') return next()
  const send = (status, o) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)) }
  try {
    if (!isAllowed(req)) return send(401, { error: 'Este enlace no tiene permiso. Vuelve a escanear el código de tu computadora.' })
    if (req.method === 'GET' && resource === 'data') return send(200, await readData())
    if (!/^[\w-]{1,40}$/.test(id || '') || id === '__proto__') return send(404, { error: 'No existe' })
    if (resource === 'points' && req.method === 'PUT') {
      const p = cleanPoint(await readBody(req), id)
      await updateData(d => { const i = d.points.findIndex(q => q.id === id); i < 0 ? d.points.push(p) : (d.points[i] = p) })
      return send(200, p)
    }
    if (resource === 'points' && req.method === 'DELETE') {
      await updateData(d => { d.points = d.points.filter(p => p.id !== id) })
      return send(200, {})
    }
    if (resource === 'photos') {
      if (req.method === 'PUT') {
        const sha = await savePhoto(id, req)
        let credit
        await updateData(d => { credit = creditFor(d, id, sha) })
        return send(200, { credit })
      }
      const b = req.method === 'GET' && (await readFile(join(PHOTOS_DIR, id + '.jpg')).catch(() => null))
      if (!b) return send(404, { error: 'No existe' })
      res.setHeader('content-type', 'image/jpeg')
      res.setHeader('cache-control', 'private, max-age=31536000')
      return res.end(b)
    }
    // Facade photo. Kept apart from `buildings` so it does not overwrite the corrected name or floors.
    if (resource === 'covers' && /^\d{1,20}$/.test(id)) {
      if (req.method === 'PUT') {
        const photo = Date.now()
        const sha = await savePhoto('cover-' + id, req)
        let credit
        await updateData(d => { d.covers = { ...d.covers, [id]: photo }; credit = creditFor(d, 'cover-' + id, sha) })
        return send(200, { photo, credit })
      }
      if (req.method === 'DELETE') {
        await updateData(d => { if (d.covers) delete d.covers[id] })
        await rm(join(PHOTOS_DIR, `cover-${id}.jpg`), { force: true })
        return send(200, {})
      }
    }
    if (resource === 'buildings' && req.method === 'PUT') {
      const b = await readBody(req)
      const e = { name: cleanText(b.name, 80), floors: cleanInt(b.floors, 1, 40), basements: cleanInt(b.basements, 0, 5) }
      // Once corrected it is no longer imported data, but it keeps the address.
      await updateData(d => { if (d.buildings[id]?.address) e.address = d.buildings[id].address; d.buildings[id] = e })
      return send(200, e)
    }
    send(404, { error: 'No existe' })
  } catch (e) { send(e.status || 500, { error: e.status ? e.message : 'No se pudo guardar' }) }
}
