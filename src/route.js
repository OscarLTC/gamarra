// "Mi ruta": in which order to visit the chosen stores and along which streets.
import { nearestPoint } from './geo.js'

/** Street network: each segment is split every 8 m so it can be entered and left at any point. */
export function buildNetwork(streets) {
  const nodes = [], id = new Map(), adjacency = []
  const nodeAt = p => { const k = p.join(); if (!id.has(k)) { id.set(k, nodes.length); nodes.push(p); adjacency.push([]) } return id.get(k) }
  const connect = (a, b) => { const d = Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]); adjacency[a].push([b, d]); adjacency[b].push([a, d]) }
  for (const c of streets) if (!/^(Estación|Parque)/.test(c.n)) for (let i = 1; i < c.g.length; i++) {
    const a = c.g[i - 1], b = c.g[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8)
    let u = nodeAt(a)
    for (let j = 1; j <= n; j++) { const v = j === n ? nodeAt(b) : nodeAt([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]); connect(u, v); u = v }
  }
  // Only the largest part: an isolated passage could not be reached.
  const group = nodes.map(() => -1), sizes = []
  nodes.forEach((_, i) => {
    if (group[i] >= 0) return
    const g = sizes.length, stack = [i]
    sizes.push(0); group[i] = g
    while (stack.length) { const u = stack.pop(); sizes[g]++; for (const [v] of adjacency[u]) if (group[v] < 0) { group[v] = g; stack.push(v) } }
  })
  const largest = sizes.indexOf(Math.max(...sizes))
  return { nodes, adjacency, reachable: nodes.map((_, i) => i).filter(i => group[i] === largest) }
}
const nearestNode = (network, dist) => { let m = -1, d = Infinity; for (const i of network.reachable) { const x = dist(network.nodes[i]); if (x < d) { d = x; m = i } } return m }

/** Street distances from one node (Dijkstra with a heap). */
function shortestFrom(network, o) {
  const d = new Float64Array(network.nodes.length).fill(Infinity), prev = new Int32Array(network.nodes.length).fill(-1), h = [[0, o]]
  d[o] = 0
  while (h.length) {
    const [x, u] = h[0], last = h.pop()
    if (h.length) {
      let i = 0
      for (;;) { let c = 2 * i + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++; if (h[c][0] >= last[0]) break; h[i] = h[c]; i = c }
      h[i] = last
    }
    if (x > d[u]) continue
    for (const [v, w] of network.adjacency[u]) if (x + w < d[v]) {
      d[v] = x + w; prev[v] = u
      let i = h.push(null) - 1
      while (i && h[(i - 1) >> 1][0] > d[v]) { h[i] = h[(i - 1) >> 1]; i = (i - 1) >> 1 }
      h[i] = [d[v], v]
    }
  }
  return { d, prev }
}

/** Shortest order to visit all without returning. D is the distance matrix; with fixedStart, it starts at 0. */
export function bestOrder(D, fixedStart) {
  const n = D.length
  if (n < 2) return n ? [0] : []
  if (n <= 12) { // exact
    const T = 1 << n, c = Array.from({ length: T }, () => new Float64Array(n).fill(Infinity)), from = Array.from({ length: T }, () => new Int8Array(n).fill(-1))
    for (let i = 0; i < (fixedStart ? 1 : n); i++) c[1 << i][i] = 0
    for (let m = 1; m < T; m++) for (let u = 0; u < n; u++) if (c[m][u] < Infinity) for (let v = 0; v < n; v++) if (!(m & (1 << v))) {
      const x = c[m][u] + D[u][v], q = m | (1 << v)
      if (x < c[q][v]) { c[q][v] = x; from[q][v] = u }
    }
    let m = T - 1, u = c[m].indexOf(Math.min(...c[m]))
    const r = []
    while (u >= 0) { r.push(u); const a = from[m][u]; m ^= 1 << u; u = a }
    return r.reverse()
  }
  // With many galleries: always the nearest next, then the crossings are undone.
  const tourLength = r => r.reduce((s, v, i) => s + (i ? D[r[i - 1]][v] : 0), 0)
  let best = null
  for (let s = 0; s < (fixedStart ? 1 : n); s++) {
    let r = [s]
    while (r.length < n) { const u = r.at(-1); let b = -1; for (let v = 0; v < n; v++) if (!r.includes(v) && (b < 0 || D[u][v] < D[u][b])) b = v; r.push(b) }
    for (let improved = true; improved;) {
      improved = false
      for (let i = fixedStart ? 1 : 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) {
        const q = [...r.slice(0, i), ...r.slice(i, j + 1).reverse(), ...r.slice(j + 1)]
        if (tourLength(q) < tourLength(r) - 1e-6) { r = q; improved = true }
      }
    }
    if (!best || tourLength(r) < tourLength(best)) best = r
  }
  return best
}

const num = s => parseInt(String(s).match(/\d+/)?.[0]) || 1e6
/** Groups by gallery, orders the galleries by street and the stores from the bottom floor up. */
export function buildRoute(stores, outlines, network, start) {
  const byBuilding = new Map()
  for (const p of stores) byBuilding.set(p.building, [...(byBuilding.get(p.building) || []), p])
  const buildingIds = [...byBuilding.keys()], nodes = buildingIds.map(id => nearestNode(network, ([x, z]) => nearestPoint(x, z, outlines.get(id), true).d))
  if (start) nodes.unshift(nearestNode(network, ([x, z]) => Math.hypot(x - start.x, z - start.z)))
  const V = nodes.map(n => shortestFrom(network, n)), order = bestOrder(V.map(v => nodes.map(n => v.d[n])), !!start)
  let path = [], meters = 0
  const legs = order.map((k, i) => {
    if (!i) return 0
    const a = order[i - 1], t = []
    for (let u = nodes[k]; u >= 0; u = V[a].prev[u]) t.push(network.nodes[u])
    path = [...path, ...t.reverse()]
    meters += V[a].d[nodes[k]]
    return V[a].d[nodes[k]]
  })
  if (start && path.length) path = [[start.x, start.z], ...path]
  // Remove points on the same straight line so the drawn path is even.
  path = path.filter((p, i) => !i || p[0] !== path[i - 1][0] || p[1] !== path[i - 1][1]).reduce((r, p) => {
    const [a, b] = r.slice(-2)
    if (b && Math.abs((b[0] - a[0]) * (p[1] - b[1]) - (b[1] - a[1]) * (p[0] - b[0])) < 0.5 && (b[0] - a[0]) * (p[0] - b[0]) + (b[1] - a[1]) * (p[1] - b[1]) > 0) r.pop()
    r.push(p)
    return r
  }, [])
  // Unconfirmed floors go first: ask at the entrance. The rest, from the bottom up.
  const stops = order.map((k, i) => ({ k: start ? k - 1 : k, leg: legs[i] })).filter(x => x.k >= 0).map(({ k, leg }) => ({
    building: buildingIds[k], leg, stores: byBuilding.get(buildingIds[k]).sort((a, b) => (a.floor ?? -99) - (b.floor ?? -99) || num(a.stand) - num(b.stand) || a.name.localeCompare(b.name, 'es')),
  }))
  return { stops, path, meters }
}
