// What moves in the street: people, cars and the Line 1 train. It is ambience, not real data.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const CLOTHES_COLORS = ['#a58bff', '#6b9bee', '#f3c552', '#f0835f', '#f087b6', '#52ceb4', '#e8e4ee', '#e8635a']
const random = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647) })()

/** Path with accumulated distances, to move at constant speed. */
function pathOf(g) {
  const d = [0]
  for (let i = 1; i < g.length; i++) d.push(d[i - 1] + Math.hypot(g[i][0] - g[i - 1][0], g[i][1] - g[i - 1][1]))
  return { g, d, L: d.at(-1) }
}
function positionAt(r, s, o) {
  let i = 1
  while (i < r.d.length - 1 && r.d[i] < s) i++
  const [ax, byName] = r.g[i - 1], [bx, bz] = r.g[i], L = r.d[i] - r.d[i - 1] || 1, t = (s - r.d[i - 1]) / L
  o.ux = (bx - ax) / L; o.uz = (bz - byName) / L
  o.x = ax + (bx - ax) * t; o.z = byName + (bz - byName) * t
}
/** Joins the loose segments of the track into one continuous line. */
function joinSegments(segments) {
  const q = segments.map(t => [...t]).sort((a, b) => b.length - a.length), lines = []
  while (q.length) {
    let l = q.shift(), merged = true
    while (merged) {
      merged = false
      for (let i = 0; i < q.length; i++) {
        const c = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5, t = q[i]
        if (c(l.at(-1), t[0])) l = [...l, ...t.slice(1)]
        else if (c(l.at(-1), t.at(-1))) l = [...l, ...t.reverse().slice(1)]
        else if (c(l[0], t.at(-1))) l = [...t, ...l.slice(1)]
        else if (c(l[0], t[0])) l = [...t.reverse(), ...l.slice(1)]
        else continue
        q.splice(i, 1); merged = true; break
      }
    }
    lines.push(l)
  }
  return lines.map(pathOf).filter(r => r.L > 350).sort((a, b) => b.L - a.L).slice(0, 2)
}

export class StreetLife extends THREE.Group {
  constructor(streets, metro, people) {
    super()
    const isNear = c => c.g.some(([x, z]) => Math.hypot(x, z) < 430)
    const paths = streets.filter(isNear).map(c => ({ ...pathOf(c.g), k: c.k, weight: /Mariscal Agustín Gamarra/.test(c.n) ? 9 : c.k === 1 ? 0.6 : 1.4 })).filter(r => r.L > 12)
    const distribute = (n, a, fn) => {
      const total = a.reduce((s, r) => s + r.L * r.weight, 0)
      return a.length ? Array.from({ length: n }, () => { let t = random() * total; return fn(a.find(r => (t -= r.L * r.weight) <= 0) || a[0]) }) : []
    }
    this.people = distribute(people, paths, r => ({ r, s: random() * r.L, v: (0.8 + random() * 0.7) * (random() < 0.5 ? -1 : 1), side: (random() - 0.5) * [0, 2.4, 6, 13][r.k], f: random() * 6 }))
    this.cars = distribute(70, paths.filter(r => r.k === 3).map(r => ({ ...r, weight: 1 })), r => ({ r, s: random() * r.L, v: 6 + random() * 5, side: random() < 0.5 ? 2 : 4.8 }))
    const body = mergeGeometries([new THREE.CapsuleGeometry(0.24, 0.85, 3, 8).translate(0, 0.68, 0), new THREE.SphereGeometry(0.17, 8, 6).translate(0, 1.55, 0)])
    this.peopleMesh = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ emissive: '#ffffff', emissiveIntensity: 0.09 }), this.people.length)
    const c = new THREE.Color()
    this.people.forEach((_, i) => this.peopleMesh.setColorAt(i, c.set(CLOTHES_COLORS[i % CLOTHES_COLORS.length])))
    const paint = (g, r, gg, b) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([r, gg, b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g }
    // The front faces +z.
    const car = mergeGeometries([paint(new THREE.BoxGeometry(1.8, 0.7, 4.2).translate(0, 0.65, 0), 0.1, 0.1, 0.13), paint(new THREE.BoxGeometry(1.5, 0.6, 2.1).translate(0, 1.25, -0.2), 0.05, 0.05, 0.07),
      paint(new THREE.BoxGeometry(1.5, 0.22, 0.1).translate(0, 0.7, 2.12), 1.7, 1.5, 1.2), paint(new THREE.BoxGeometry(1.5, 0.18, 0.1).translate(0, 0.75, -2.12), 1.3, 0.12, 0.1)])
    this.carsMesh = new THREE.InstancedMesh(car, new THREE.MeshBasicMaterial({ vertexColors: true }), this.cars.length)
    const wagon = mergeGeometries([paint(new THREE.BoxGeometry(2.7, 3, 17), 0.42, 0.43, 0.47), paint(new THREE.BoxGeometry(2.76, 0.95, 15.6).translate(0, 0.45, 0), 1.5, 1.35, 1.05), paint(new THREE.BoxGeometry(2.76, 0.3, 17.02).translate(0, -0.75, 0), 0.1, 0.55, 0.28)])
    this.trains = joinSegments(metro).map((r, i) => {
      const o = {}
      let station = 0, d = Infinity
      for (let s = 0; s < r.L; s += 5) { positionAt(r, s, o); const k = Math.hypot(o.x - 141, o.z + 22); if (k < d) { d = k; station = s } }
      return { r, station: station + 44, s: i ? r.L * 0.15 : station - 60, wait: 0, direction: i ? -1 : 1 }
    })
    this.trainMesh = new THREE.InstancedMesh(wagon, new THREE.MeshBasicMaterial({ vertexColors: true }), this.trains.length * 5)
    for (const m of [this.peopleMesh, this.carsMesh, this.trainMesh]) { m.frustumCulled = false; this.add(m) }
    this.o = {}
    this.advance(0, 1.7)
  }
  setInstance(m, i, x, y, z, ux, uz, e) {
    // Matrix written directly: turns to face (ux, uz) with uniform scale.
    const a = m.instanceMatrix.array, k = i * 16
    a[k] = uz * e; a[k + 1] = 0; a[k + 2] = -ux * e; a[k + 3] = 0
    a[k + 4] = 0; a[k + 5] = e; a[k + 6] = 0; a[k + 7] = 0
    a[k + 8] = ux * e; a[k + 9] = 0; a[k + 10] = uz * e; a[k + 11] = 0
    a[k + 12] = x; a[k + 13] = y; a[k + 14] = z; a[k + 15] = 1
  }
  /** scale: from far away people are drawn a bit larger so they can be noticed. */
  advance(dt, scale) {
    const o = this.o
    this.people.forEach((p, i) => {
      p.s += p.v * dt; p.f += dt * 9
      if (p.s < 0 || p.s > p.r.L) { p.v *= -1; p.s = Math.min(p.r.L, Math.max(0, p.s)) }
      positionAt(p.r, p.s, o)
      const g = Math.sign(p.v)
      this.setInstance(this.peopleMesh, i, o.x - o.uz * p.side, 0.1 + Math.abs(Math.sin(p.f)) * 0.06 * scale, o.z + o.ux * p.side, o.ux * g, o.uz * g, scale)
    })
    this.cars.forEach((p, i) => {
      p.s = (p.s + p.v * dt) % p.r.L
      positionAt(p.r, p.s, o)
      this.setInstance(this.carsMesh, i, o.x - o.uz * p.side, 0.1, o.z + o.ux * p.side, o.ux, o.uz, 1)
    })
    this.trains.forEach((t, i) => {
      if (t.wait > 0) t.wait -= dt
      else {
        const before = t.s, remaining = Math.abs(t.station - t.s)
        t.s += t.direction * dt * Math.min(15, 2 + remaining * 0.35)
        if ((before - t.station) * (t.s - t.station) < 0) { t.s = t.station + t.direction * 0.01; t.wait = 6 }
        if (t.s > t.r.L + 200) t.s = -100
        if (t.s < -200) t.s = t.r.L + 100
      }
      for (let j = 0; j < 5; j++) {
        const s = t.s - j * 17.8, outside = s < 9 || s > t.r.L - 9
        positionAt(t.r, Math.min(t.r.L, Math.max(0, s)), o)
        this.setInstance(this.trainMesh, i * 5 + j, o.x, 10.7, o.z, o.ux, o.uz, outside ? 0 : 1)
      }
    })
    for (const m of [this.peopleMesh, this.carsMesh, this.trainMesh]) m.instanceMatrix.needsUpdate = true
  }
}
