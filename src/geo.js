// Same origin and scale as scripts/prepare_data.py: meters from the center of Gamarra, x to the east, z to the south.
const LAT0 = -12.0655, LON0 = -77.0137
export const toMeters = (lat, lon) => ({ x: (lon - LON0) * 111320 * Math.cos((LAT0 * Math.PI) / 180), z: (LAT0 - lat) * 110600 })
export const toLatLon = ({ x, z }) => ({ lat: LAT0 - z / 110600, lon: LON0 + x / (111320 * Math.cos((LAT0 * Math.PI) / 180)) })
export const insideMap = ({ x, z }) => x > -510 && x < 575 && z > -495 && z < 670
export const formatMeters = d => (d < 1000 ? `${Math.max(5, Math.round(d / 5) * 5)}\u00a0m` : `${(d / 1000).toFixed(1)}\u00a0km`)

export function insidePolygon(x, z, g) {
  let c = false
  for (let i = 0, j = g.length - 1; i < g.length; j = i++) {
    const [a, b] = g[i], [u, v] = g[j]
    if (b > z !== v > z && x < ((u - a) * (z - b)) / (v - b) + a) c = !c
  }
  return c
}
/** Nearest point of a line; with closed=true, of a polygon. */
export function nearestPoint(x, z, g, closed) {
  let r = { d: Infinity }
  for (let i = closed ? 0 : 1; i < g.length; i++) {
    const [a, b] = g[(i || g.length) - 1], [u, v] = g[i], L = (u - a) ** 2 + (v - b) ** 2 || 1
    const t = Math.max(0, Math.min(1, ((x - a) * (u - a) + (z - b) * (v - b)) / L)), px = a + t * (u - a), pz = b + t * (v - b), d = Math.hypot(x - px, z - pz)
    if (d < r.d) r = { d, x: px, z: pz, heading: Math.atan2(u - a, -(v - b)) }
  }
  return r
}
/** Heading of the phone's rear camera, in radians from north, or null. */
export function phoneHeading(e) {
  if (e.webkitCompassHeading != null) return (e.webkitCompassHeading * Math.PI) / 180
  if (!e.absolute || e.alpha == null) return null
  const [a, b, g] = [e.alpha, e.beta, e.gamma].map(v => (v * Math.PI) / 180)
  return Math.atan2(-Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g), -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g))
}
/** A spot inside the outline, as far as possible from the taken ones. It is only indicative. */
export function freeSpot(g, taken) {
  const xs = g.map(p => p[0]), zs = g.map(p => p[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, h = Math.max(...zs) - z0, c = []
  for (let i = 1; i < 24; i++) for (let j = 1; j < 24; j++) {
    const x = x0 + (w * i) / 24, z = z0 + (h * j) / 24
    if (insidePolygon(x, z, g)) c.push({ x, z, d: Math.min(nearestPoint(x, z, g, true).d * 2, ...taken.map(o => Math.hypot(o.x - x, o.z - z))) })
  }
  const m = c.length ? c.reduce((a, b) => (b.d > a.d ? b : a)) : { x: x0 + w / 2, z: z0 + h / 2 }
  return { x: Math.round(m.x * 10) / 10, z: Math.round(m.z * 10) / 10 }
}
