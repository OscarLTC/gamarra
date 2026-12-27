import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { insidePolygon, nearestPoint, formatMeters } from './geo.js'
import { floorsOf } from './data.js'
import { storeImage, coverUrl } from './photos.jsx'
import { categoryName } from './categories.js'
import { StreetLife } from './streetLife.js'

import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { LIGHT, NIGHT, DIM, encodeBuilding, lightPoolMaterial, buildingsMaterial } from './nightStyle.js'

const FLOOR_HEIGHT = 3.2 // meters per floor
const FLATTENED = 0.03
const EYE_HEIGHT = 1.7, WALK_SPEED = 9 // eye height (m) and walking speed (m/s)
// Phones skip the bloom pass and get less shadow, fewer people and a resolution that adjusts itself.
const lite = matchMedia('(pointer: coarse)').matches || innerWidth < 720
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

const shapeOf = g => new THREE.Shape(g.map(([x, z]) => new THREE.Vector2(x, -z)))
const extrude = (g, h) => new THREE.ExtrudeGeometry(shapeOf(g), { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2)
const flat = (g, y) => new THREE.ShapeGeometry(shapeOf(g)).rotateX(-Math.PI / 2).translate(0, y, 0)

function ribbon(g, width, y) {
  const pos = []
  for (let i = 1; i < g.length; i++) {
    let [ax, byName] = g[i - 1], [bx, bz] = g[i]
    const L = Math.hypot(bx - ax, bz - byName) || 1, ux = (bx - ax) / L, uz = (bz - byName) / L, m = width / 2, e = width * 0.35
    ax -= ux * e; byName -= uz * e; bx += ux * e; bz += uz * e
    const nx = -uz * m, nz = ux * m
    pos.push(ax + nx, y, byName + nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz, ax + nx, y, byName + nz, bx - nx, y, bz - nz, ax - nx, y, byName - nz)
  }
  const o = new THREE.BufferGeometry()
  o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  o.computeVertexNormals()
  return o
}

// Marker parts, created once and shared.
const parts = {}
const once = (k, f) => (parts[k] ??= f())
/** Light dot where the store is; the selected one is white. Its label says what it sells. */
function storeMarker(selected) {
  const g = new THREE.Group()
  const disc = (r, h, m) => { const d = new THREE.Mesh(once('d' + r, () => new THREE.CylinderGeometry(r, r, h, 40)), m); d.position.y = h / 2; g.add(d) }
  disc(3.4, 0.1, once('halo', () => new THREE.MeshBasicMaterial({ color: '#ffcf96', transparent: true, opacity: 0.28, depthWrite: false })))
  disc(1.7, 0.3, once('center' + selected, () => new THREE.MeshBasicMaterial({ color: selected ? '#ffffff' : '#ffcf96' })))
  return g
}

function streetLabel(n, a, b) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), F = '500 42px "Archivo Variable", sans-serif'
  x.font = F
  c.width = Math.ceil(x.measureText(n).width) + 16; c.height = 60
  x.font = F; x.fillStyle = NIGHT.label; x.textBaseline = 'middle'; x.fillText(n, 8, 31)
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8
  const m = new THREE.Mesh(new THREE.PlaneGeometry(c.width / 8, c.height / 8), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }))
  let r = Math.atan2(-(b[1] - a[1]), b[0] - a[0])
  if (r > Math.PI / 2) r -= Math.PI
  if (r <= -Math.PI / 2) r += Math.PI
  m.rotation.set(-Math.PI / 2, 0, r)
  m.position.set((a[0] + b[0]) / 2, 0.25, (a[1] + b[1]) / 2)
  return m
}

/** 3D map. on: { building(id), floor(n), point(id), place(x, z), walk(x, z), drag() } */
export class CityScene {
  constructor(container, labelLayer, city, on) {
    Object.assign(this, { container, labelLayer, on, blocks: new Map(), floors: [], labels: [], state: {}, selected: null, hoveredId: null })
    const r = (this.r = new THREE.WebGLRenderer({ antialias: lite, powerPreference: 'high-performance' }))
    this.resolution = Math.min(devicePixelRatio, lite ? 1.5 : 1.75)
    this.frameTimes = []
    r.setPixelRatio(this.resolution)
    r.shadowMap.enabled = true
    r.shadowMap.autoUpdate = false
    container.append(r.domElement)
    this.s = new THREE.Scene()
    this.s.background = new THREE.Color(NIGHT.sky)
    this.s.fog = new THREE.Fog(NIGHT.sky, 700, 1700)
    this.cam = new THREE.PerspectiveCamera(32, 1, 2, 4000)
    this.ctl = new OrbitControls(this.cam, r.domElement)
    Object.assign(this.ctl, { enableDamping: !reducedMotion, dampingFactor: 0.12, minDistance: 25, maxDistance: 1300, maxPolarAngle: 1.45, zoomToCursor: true, screenSpacePanning: false })
    this.ctl.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
    this.ctl.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE }
    this.ctl.addEventListener('start', () => (this.flight = null))
    this.ctl.addEventListener('change', () => (this.dirty = true))
    this.s.add(new THREE.HemisphereLight('#c3c8e0', '#26262c', 2.1))
    const sun = new THREE.DirectionalLight('#d5ddff', 1.5)
    sun.position.set(-420, 620, 260)
    sun.castShadow = true
    sun.shadow.mapSize.setScalar(lite ? 1536 : 4096)
    Object.assign(sun.shadow.camera, { left: -760, right: 760, top: 760, bottom: -760, near: 10, far: 1800 })
    sun.shadow.normalBias = 0.6
    sun.shadow.radius = 3
    this.s.add(sun)
    this.streets = city.streets.filter(c => !/^(Estación|Parque)/.test(c.n))
    this.keys = new Set()
    this.margin = { x: 0, y: 0 }; this.marginTarget = { x: 0, y: 0 }
    if (!lite) {
      this.comp = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }))
      this.comp.addPass(new RenderPass(this.s, this.cam))
      this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.55, 0.95)
      this.comp.addPass(this.bloom)
      this.comp.addPass(new OutputPass())
    }
    this.buildCity(city)
    this.bindEvents()
    this.frameView(true)
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(container)
    this.resize()
    this.t = performance.now()
    r.setAnimationLoop(t => this.frame(t))
  }

  buildCity({ buildings, streets, parks, metro }) {
    const lam = color => new THREE.MeshLambertMaterial({ color })
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2), lam(NIGHT.ground))
    const roads = new THREE.Mesh(mergeGeometries(streets.map(c => ribbon(c.g, [0, 3, 8, 15][c.k], 0.1))), lam(NIGHT.street))
    const greens = new THREE.Mesh(mergeGeometries(parks.map(g => flat(g, 0.05))), lam(NIGHT.park))
    for (const m of [ground, roads, greens]) { m.receiveShadow = true; this.s.add(m) }
    const rails = metro.map(g => { const a = ribbon(g, 4, 9), b = ribbon(g, 4, 8); return mergeGeometries([a, b]) })
    if (rails.length) {
      const m = new THREE.Mesh(mergeGeometries(rails), new THREE.MeshLambertMaterial({ color: NIGHT.metro, side: THREE.DoubleSide }))
      m.castShadow = true; this.metro = m; this.s.add(m)
    }
    const used = {}
    for (const c of streets.filter(c => c.n && c.k > 1).map(c => ({ ...c, a: c.g[0], b: c.g.at(-1) })).map(c => ({ ...c, L: Math.hypot(c.a[0] - c.b[0], c.a[1] - c.b[1]) })).sort((a, b) => b.L - a.L)) {
      const n = c.n.replace(/^Avenida/, 'Av.').replace(/^Jirón/, 'Jr.').replace(/^Pasaje/, 'Psje.').replace(/^Prolongación/, 'Prol.')
      const m = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2], placed = (used[n] ??= [])
      if (c.L < n.length * 3.2 || placed.some(q => Math.hypot(q[0] - m[0], q[1] - m[1]) < 260)) continue
      placed.push(m); this.s.add(streetLabel(n, c.a, c.b))
    }
    // Each building is a 1 m tall piece scaled to its real or estimated height.
    const geos = buildings.map(b => extrude(b.g, 1)), vertexCount = geos.reduce((s, g) => s + g.attributes.position.count, 0)
    this.batch = new THREE.BatchedMesh(buildings.length, vertexCount, vertexCount, buildingsMaterial())
    this.batch.castShadow = this.batch.receiveShadow = true
    this.city = new THREE.Group()
    this.city.add(this.batch)
    this.s.add(this.city)
    this.byBatchId = []
    buildings.forEach((b, i) => {
      const k = this.batch.addInstance(this.batch.addGeometry(geos[i]))
      const xs = b.g.map(p => p[0]), zs = b.g.map(p => p[1])
      const e = { ...b, k, x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2, radius: Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 }
      this.blocks.set(b.id, e); this.byBatchId[k] = e
      geos[i].dispose()
    })
    this.outlines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true }))
    this.city.add(this.outlines)
    // Rooftop boxes: they give scale to large roofs.
    this.rooftopBoxes = buildings.map(b => this.blocks.get(b.id)).filter(e => {
      const l = (e.side = Math.min(5, e.radius * 0.32))
      return e.radius > 7 && [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => insidePolygon(e.x + a * l, e.z + b * l, e.g))
    })
    this.rooftops = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), lam('#3a3a42'), this.rooftopBoxes.length)
    this.rooftops.castShadow = true; this.rooftops.frustumCulled = false
    this.lightPools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), lightPoolMaterial(), buildings.length)
    this.lightPools.count = 0; this.lightPools.frustumCulled = false
    this.city.add(this.rooftops)
    this.life = new StreetLife(this.streets, metro, lite ? 220 : 1200)
    this.moving = !reducedMotion
    this.clock = 0
    this.s.add(this.life)
    this.s.add(this.lightPools)
    this.markers = new THREE.Group()
    this.tower = new THREE.Group()
    this.s.add(this.markers, this.tower)
    this.viewer = new THREE.Mesh(mergeGeometries([new THREE.CylinderGeometry(1.6, 1.6, 0.3, 32), new THREE.SphereGeometry(0.9, 24, 16).translate(0, 1.6, 0)].map(g => g.toNonIndexed())), new THREE.MeshBasicMaterial({ color: NIGHT.viewer }))
    this.viewer.visible = false
    this.s.add(this.viewer)
    // Shopping route, drawn over the streets.
    this.path = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#ffcf96', transparent: true, side: THREE.DoubleSide }))
    this.path.visible = false
    this.path.frustumCulled = false
    this.path.renderOrder = 5
    this.s.add(this.path)
  }

  /** buildings: Map id -> {name,floors,basements}; points; matching: Set of ids; selected, floor, active, draft; viewer {x,z}|null; streetView: on foot; picking: choosing a starting point; route: {path, order: Map building -> number}|null */
  setState(state) {
    const before = this.state
    this.state = state
    this.counts = new Map()
    this.lights = new Map()
    for (const p of state.points) {
      if (!state.matching.has(p.id)) continue
      this.counts.set(p.building, (this.counts.get(p.building) || 0) + 1)
      const m = this.lights.get(p.building) || 0
      const bit = p.floor > 0 && p.floor <= Math.min(22, state.buildings.get(p.building)?.floors || 0) ? 2 ** (p.floor - 1) : DIM
      if (Math.floor(m / bit) % 2 === 0) this.lights.set(p.building, m + bit)
    }
    if (state.buildings !== before.buildings || state.matching !== before.matching) this.updateHeights()
    this.paint()
    const buildingChanged = state.selected !== before.selected, b = state.selected && state.buildings.get(state.selected)
    const shapeChanged = b && b !== before.buildings?.get(state.selected)
    if (buildingChanged || shapeChanged) this.buildTower(b)
    if (state.route && (state.route !== before.route || state.streetView !== before.streetView)) {
      const c = state.route.path, l = Math.max(0, ...['0', '1'].map(k => Math.max(...c.map(p => p[k])) - Math.min(...c.map(p => p[k]))))
      this.path.geometry.dispose()
      this.path.geometry = c.length > 1 ? ribbon(c, state.streetView ? 1.1 : THREE.MathUtils.clamp(l / 110, 2, 7), state.streetView ? 0.14 : 0.35) : new THREE.BufferGeometry()
    }
    this.path.visible = !!state.route?.path.length && !state.selected
    // From above it shows through buildings; on foot it does not.
    this.path.material.depthTest = !!state.streetView
    this.path.material.opacity = state.streetView ? 0.55 : 0.95
    this.viewer.visible = !!state.viewer && !state.streetView
    if (state.viewer) this.viewer.position.set(state.viewer.x, 0.3, state.viewer.z)
    if (state.streetView) this.enterStreet(state.viewer)
    else if (this.walker) this.leaveStreet()
    else if (buildingChanged || shapeChanged || state.category !== before.category || state.route !== before.route || state.floor !== before.floor) this.frameView()
    this.updateMarkers()
    this.dirty = this.shadowDirty = true
  }

  /** Heights, outlines, rooftop boxes and light pools. */
  updateHeights() {
    const m = new THREE.Matrix4(), pos = [], col = [], g1 = new THREE.Color(NIGHT.line), g2 = new THREE.Color(NIGHT.lineGallery)
    let poolCount = 0
    for (const e of this.blocks.values()) {
      const b = this.state.buildings.get(e.id), h = b.floors * FLOOR_HEIGHT, hasStores = this.counts.has(e.id), c = hasStores ? LIGHT : b.isGallery ? g2 : g1
      e.h = h
      this.batch.setMatrixAt(e.k, m.makeScale(1, h, 1))
      const addLine = (c, ...v) => { pos.push(...v); col.push(c.r, c.g, c.b, c.r, c.g, c.b) }
      e.g.forEach(([x, z], i) => {
        const [u, v] = e.g[(i + 1) % e.g.length]
        addLine(b.isGallery || hasStores ? g2 : g1, x, 0, z, x, h, z)
        addLine(c, x, h, z, u, h, v)
      })
      if (hasStores) this.lightPools.setMatrixAt(poolCount++, m.makeScale(e.radius * 4.2, 1, e.radius * 4.2).setPosition(e.x, 0.3, e.z))
    }
    this.lightPools.count = poolCount
    this.lightPools.instanceMatrix.needsUpdate = true
    this.rooftopBoxes.forEach((e, i) => this.rooftops.setMatrixAt(i, m.makeScale(e.side, 2.6, e.side * 1.3).setPosition(e.x, e.h, e.z)))
    this.rooftops.instanceMatrix.needsUpdate = true
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    this.outlines.geometry.dispose(); this.outlines.geometry = g
  }

  paint() {
    const c = new THREE.Color()
    for (const e of this.blocks.values()) {
      const b = this.state.buildings?.get(e.id)
      if (!b) continue
      encodeBuilding(c, this.state.selected ? 0 : this.lights.get(e.id) || 0, b.floors, e.id === this.hoveredId ? 0.26 : (b.isGallery ? 0.12 : 0.066) * (this.state.selected ? 0.45 : 1))
      this.batch.setColorAt(e.k, c)
      this.batch.setVisibleAt(e.k, e.id !== this.state.selected)
    }
    this.dirty = true
  }

  buildTower(b) {
    this.tower.traverse(o => { o.geometry?.dispose(); o.material?.dispose() })
    this.tower.clear()
    this.floors = []
    if (!b) return
    const e = this.blocks.get(b.id), line = []
    e.g.forEach(([x, z], i) => { const [u, v] = e.g[(i + 1) % e.g.length]; for (const y of [0.35, 2.7]) line.push(x, y, z, u, y, v); line.push(x, 0, z, x, 2.7, z) })
    floorsOf(b).forEach((n, i) => {
      const g = new THREE.Group()
      const slab = new THREE.Mesh(extrude(e.g, 0.35), new THREE.MeshLambertMaterial({ color: NIGHT.slab }))
      slab.castShadow = slab.receiveShadow = true
      const wall = new THREE.Mesh(extrude(e.g, 2.35).translate(0, 0.35, 0), new THREE.MeshBasicMaterial({ color: '#c9cbe0', transparent: true, opacity: 0.05, depthWrite: false }))
      const lg = new THREE.BufferGeometry()
      lg.setAttribute('position', new THREE.Float32BufferAttribute(line, 3))
      const l = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#8d8d99' }))
      g.add(slab, wall, l)
      slab.userData.floor = wall.userData.floor = n
      g.position.y = 0.4 + i * FLOOR_HEIGHT
      this.tower.add(g)
      this.floors.push({ n, i, g, slab, wall })
    })
    this.floorGap = FLOOR_HEIGHT + Math.max(2.6, Math.min(8, 42 / this.floors.length))
  }

  floorOffset(q) { return 0.4 + q.i * this.floorGap }

  updateMarkers() {
    const { points, matching, selected, floor, active, draft, buildings } = this.state
    for (const q of this.floors) {
      const hasStores = points.some(p => p.building === selected && matching.has(p.id) && p.floor === q.n)
      q.g.visible = floor == null || q.n <= floor
      q.slab.material.color.set(hasStores ? NIGHT.slabWithStores : q.n === floor ? NIGHT.slabActive : NIGHT.slab)
      q.wall.material.opacity = q.n === floor ? 0.02 : 0.05
    }
    for (const m of [...this.markers.children]) m.removeFromParent()
    this.labelLayer.replaceChildren()
    this.labels = []
    // On the map the word "Galería" is redundant.
    const shorten = n => n.replace(/^Galer[ií]as?\s+/i, '')
    const addLabel = (kind, text, pos, priority, onClick, note, photo, num) => {
      const el = document.createElement(onClick ? 'button' : 'span')
      el.className = 'label ' + kind
      el.textContent = (num ? `${num}. ` : '') + shorten(text)
      if (photo) { const f = new Image(); f.src = photo; f.alt = ''; el.prepend(f); el.classList.add('with-photo') }
      if (note) { const s = document.createElement('small'); s.textContent = note; el.append(s) }
      if (onClick) { el.type = 'button'; el.onclick = onClick }
      this.labelLayer.append(el)
      this.labels.push({ el, pos, priority, w: 0, kind })
    }
    if (this.walker) {
      for (const e of this.blocks.values()) {
        const n = this.counts.get(e.id), b = buildings.get(e.id)
        if (!n && !(b.isGallery && b.name)) continue
        const c = nearestPoint(this.walker.x, this.walker.z, e.g, true)
        if (c.d > (n ? 260 : 90)) continue
        const y = Math.min(e.h, 4 + c.d * 0.11), v = new THREE.Vector3()
        // Points along the facade, nearest first: the label goes on the first one visible on screen.
        const wall = [[c.x, c.z]]
        e.g.forEach(([a, b], i) => { const [u, w] = e.g[(i + 1) % e.g.length], m = Math.ceil(Math.hypot(u - a, w - b) / 5); for (let j = 0; j < m; j++) wall.push([a + ((u - a) * j) / m, b + ((w - b) * j) / m]) })
        const dist = p => Math.hypot(p[0] - this.walker.x, p[1] - this.walker.z)
        wall.sort((a, b) => dist(a) - dist(b))
        const anchor = () => { const p = wall.find(p => { v.set(p[0], y, p[1]).project(this.cam); return v.z < 1 && Math.abs(v.x) < 0.85 && Math.abs(v.y) < 0.8 }) || wall[0]; return [p[0], y, p[1]] }
        addLabel(n ? 'with-stores' : 'gallery', b.name || (n === 1 ? points.find(p => p.building === e.id && matching.has(p.id)).name : `${n} points`), anchor, (n ? 1000 : 500) - c.d, () => this.on.building(e.id), formatMeters(c.d), b.cover && coverUrl(b), this.state.route?.order.get(e.id))
      }
    } else if (!selected) {
      for (const e of this.blocks.values()) {
        const b = buildings.get(e.id), n = this.counts.get(e.id)
        if (n) addLabel('with-stores', b.name || (n === 1 ? points.find(p => p.building === e.id && matching.has(p.id)).name : `${n} points`), () => [e.x, e.h, e.z], 100 + n + (b.name ? 20 : 0), () => this.on.building(e.id), b.name && !this.state.route ? String(n) : '', !this.state.route && b.cover && coverUrl(b), this.state.route?.order.get(e.id))
        else if (b.isGallery && b.name) addLabel('gallery', b.name, () => [e.x, e.h, e.z], 10, () => this.on.building(e.id), '', b.cover && coverUrl(b))
      }
      if (this.metro) addLabel('metro', 'Estación Gamarra', () => [141, 12, -10], 90)
    } else {
      // On crowded floors the markers shrink so they do not overlap.
      const scale = new Map(), byFloor = new Map()
      for (const p of points) if (p.building === selected && (p.floor != null || !p.approximate)) byFloor.set(p.floor ?? 1, [...(byFloor.get(p.floor ?? 1) || []), p])
      for (const [n, a] of byFloor) {
        const d = Math.min(...a.flatMap((p, i) => a.slice(i + 1).map(q => Math.hypot(p.x - q.x, p.z - q.z))), nearestPoint(a[0].x, a[0].z, this.blocks.get(selected).g, true).d * 2.2)
        scale.set(n, THREE.MathUtils.clamp(d / 7, 0.32, 0.8))
      }
      // What it sells, in one or two words. If the floor is crowded, only for the selected store.
      const sells = (p, isActive) => (isActive || (byFloor.get(p.floor ?? 1)?.length || 0) <= 10 ? p.categories.filter(r => r !== 'ropa').slice(0, 2).map(r => categoryName[r] || r).join(', ') : '')
      const drawMarker = (p, kind, onClick) => {
        const q = this.floors.find(q => q.n === (p.floor ?? 1))
        if (!q?.g.visible) return
        const m = storeMarker(kind.includes('active'))
        m.position.set(p.x, 0.35, p.z)
        m.scale.setScalar((scale.get(p.floor ?? 1) || 0.8) * (kind.includes('active') ? 1.3 : 1))
        m.traverse(o => (o.userData.point = p.id))
        // Markers follow their floor while the building opens up.
        m.userData.q = q
        this.markers.add(m)
        // With the whole building in view, names are summarized per floor; only the selected one is drawn here.
        if (floor == null && !kind.includes('active')) return
        addLabel(kind + ' store-name', p.name || 'Nuevo point', () => [p.x, q.g.position.y + 3, p.z], kind.includes('active') ? 300 : 250 + q.n, onClick, sells(p, kind.includes('active')), storeImage(p))
      }
      for (const p of points) if (p.building === selected && matching.has(p.id) && p.id !== draft?.id && (p.floor != null || !p.approximate) && (floor == null || (p.floor ?? 1) === floor)) drawMarker(p, 'with-stores' + (p.id === active ? ' active' : ''), () => this.on.point(p.id))
      if (draft) drawMarker(draft, 'with-stores active')
      const side = p => 0.91 * p[0] + 0.41 * p[1]
      const e = this.blocks.get(selected), nearEdge = e.g.reduce((a, p) => (side(p) < side(a) ? p : a)), farEdge = e.g.reduce((a, p) => (side(p) > side(a) ? p : a))
      this.farEdge = farEdge
      for (const q of this.floors) if (q.g.visible) addLabel('level-tag' + (q.n === floor ? ' active' : ''), q.n < 0 ? 'S' + -q.n : String(q.n), () => [nearEdge[0], q.g.position.y + 1.2, nearEdge[1]], 200, () => this.on.floor(q.n))
    }
    if (selected && floor == null && !draft) {
      for (const q of this.floors) {
        const here = points.filter(p => p.building === selected && p.floor === q.n && matching.has(p.id)).map(p => p.name)
        if (here.length) addLabel('store-names', here.slice(0, 3).join(', '), () => [this.farEdge[0], q.g.position.y + 1.4, this.farEdge[1]], 220, () => this.on.floor(q.n), here.length > 3 ? `+${here.length - 3}` : '')
      }
    }
    if (this.viewer.visible) addLabel('viewer', this.state.viewer.gps ? 'Estás aquí' : 'Tu punto', () => [this.viewer.position.x, 3, this.viewer.position.z], 400)
    this.tooltip = document.createElement('div')
    this.tooltip.className = 'tooltip'
    this.tooltip.hidden = true
    this.labelLayer.append(this.tooltip)
    this.labels.sort((a, b) => b.priority - a.priority)
    for (const r of this.labels) { r.w = r.el.offsetWidth; r.hh = r.el.offsetHeight }
  }

  /** If the point falls inside a building (inaccurate GPS), moves it to the nearest street. */
  toStreet(x, z) {
    if (!this.isInside(x, z)) return { x, z }
    const c = this.nearestStreet(x, z)
    return { x: c.x, z: c.z }
  }
  isInside(x, z) {
    for (const e of this.blocks.values()) if (Math.abs(x - e.x) <= e.radius && Math.abs(z - e.z) <= e.radius && insidePolygon(x, z, e.g)) return true
    return false
  }
  nearestStreet(x, z) { return this.streets.map(c => nearestPoint(x, z, c.g)).reduce((a, b) => (b.d < a.d ? b : a)) }

  enterStreet(viewer) {
    if (this.walker) {
      // Our own steps are already applied; only a change coming from the GPS matters.
      if (viewer.gps) { this.walker.x = viewer.x; this.walker.z = viewer.z }
      return
    }
    let yaw = this.nearestStreet(viewer.x, viewer.z).heading
    const nearest = this.state.points.filter(p => this.state.matching.has(p.id)).sort((a, b) => Math.hypot(a.x - viewer.x, a.z - viewer.z) - Math.hypot(b.x - viewer.x, b.z - viewer.z))[0]
    // Look along the street, towards the side of the nearest point.
    if (nearest && Math.sin(yaw) * (nearest.x - viewer.x) - Math.cos(yaw) * (nearest.z - viewer.z) < 0) yaw += Math.PI
    // With a route, look where the walk goes.
    const c = this.state.route?.path, s = c?.find(p => Math.hypot(p[0] - viewer.x, p[1] - viewer.z) > 12)
    if (s && Math.hypot(c[0][0] - viewer.x, c[0][1] - viewer.z) < 12) yaw = Math.atan2(s[0] - viewer.x, viewer.z - s[1])
    this.walker = { x: viewer.x, z: viewer.z, yaw, pitch: 0.06, ux: viewer.x, uz: viewer.z }
    this.flight = null
    this.ctl.enabled = false
    this.s.fog.near = 140; this.s.fog.far = 750
    this.cam.near = 0.3; this.cam.updateProjectionMatrix()
  }
  leaveStreet() {
    this.ctl.target.set(this.walker.x, 0, this.walker.z)
    this.walker = null
    this.keys.clear()
    this.ctl.enabled = true
    this.s.fog.near = 700; this.s.fog.far = 1700
    this.cam.near = 2; this.cam.updateProjectionMatrix()
    this.frameView()
  }
  lookTo(yaw) { if (this.walker) { this.walker.yaw = yaw; this.dirty = true } }
  moveTo(x, z) {
    const p = this.walker
    if (this.isInside(x, z) && !this.isInside(p.x, p.z)) return
    p.x = x; p.z = z
    this.dirty = true
    if (Math.hypot(x - p.ux, z - p.uz) > 2) { p.ux = x; p.uz = z; this.on.walk(x, z) }
  }

  /** Moves the camera to where the selection needs it. */
  frameView(instantly) {
    const e = this.state.selected && this.blocks.get(this.state.selected)
    let focus, dist, pitch, turn = -0.42
    const framed = !e && (this.state.category || this.state.route) ? [...[...this.counts.keys()].map(id => this.blocks.get(id)), ...(this.state.route && this.state.viewer ? [this.state.viewer] : [])] : []
    if (framed.length && this.state.route) ({ focus, dist, pitch, turn } = this.fitRoute([...framed.flatMap(e => (e.g ? e.g.flatMap(([x, z]) => [[x, z], [x, z, e.h + 14]]) : [[e.x, e.z]])), ...this.state.route.path]))
    else if (framed.length) {
      // Frame every building that has the chosen category.
      const [x0, x1, z0, z1] = [Math.min(...framed.map(e => e.x)), Math.max(...framed.map(e => e.x)), Math.min(...framed.map(e => e.z)), Math.max(...framed.map(e => e.z))]
      const freeAspect = Math.max(0.4, (this.container.clientWidth - this.marginTarget.x) / this.container.clientHeight)
      focus = new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2)
      // A single building needs its surroundings to be recognised.
      dist = THREE.MathUtils.clamp(Math.hypot(x1 - x0, z1 - z0) * 1.45 / Math.min(1, freeAspect) + 160, framed.length === 1 ? 620 : 260, 1250); pitch = 0.9
    } else if (!e) { focus = new THREE.Vector3(10, 0, 10); dist = this.cam.aspect < 1 ? 900 : 700; pitch = 0.98 }
    else {
      const q = this.floors.find(q => q.n === this.state.floor), towerHeight = this.floors.length * this.floorGap, asp = Math.min(1, this.cam.aspect || 1)
      focus = new THREE.Vector3(e.x, q ? this.floorOffset(q) : towerHeight / 2, e.z)
      dist = (q ? Math.max(e.radius * 4.6, 60) : Math.max(towerHeight * 2.5, e.radius * 5, 80)) / asp
      pitch = q ? 0.62 : 1.12
    }
    // From very far away the fog would hide the route.
    this.ctl.maxDistance = Math.max(1300, dist)
    this.s.fog.near = Math.max(700, dist); this.s.fog.far = Math.max(1700, dist * 2)
    const pos = new THREE.Vector3(Math.sin(turn) * Math.sin(pitch), Math.cos(pitch), Math.cos(turn) * Math.sin(pitch)).multiplyScalar(dist).add(focus)
    if (instantly || reducedMotion) { this.ctl.target.copy(focus); this.cam.position.copy(pos); this.ctl.update(); this.flight = null }
    else this.flight = { focus, pos }
    this.dirty = true
  }
  setAnimated(enabled) { this.moving = enabled; this.dirty = true }
  resetView() { this.frameView() }
  zoomBy(f) {
    const d = this.cam.position.clone().sub(this.ctl.target)
    d.setLength(THREE.MathUtils.clamp(d.length() * f, this.ctl.minDistance, this.ctl.maxDistance))
    this.flight = { focus: this.ctl.target.clone(), pos: d.add(this.ctl.target) }
  }
  rotateBy(a) {
    const d = this.cam.position.clone().sub(this.ctl.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), a)
    this.flight = { focus: this.ctl.target.clone(), pos: d.add(this.ctl.target) }
  }

  rayFrom(ev) {
    const c = this.r.domElement.getBoundingClientRect(), ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(((ev.clientX - c.left) / c.width) * 2 - 1, 1 - ((ev.clientY - c.top) / c.height) * 2), this.cam)
    return ray
  }
  hitTest(ev) {
    const ray = this.rayFrom(ev)
    if (this.walker || this.state.picking) {
      const s = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())
      if (this.state.picking) return s ? { place: s } : {}
      const b = ray.intersectObject(this.batch)[0], ds = s ? s.distanceTo(this.cam.position) : Infinity
      if (b && b.distance < ds) return { building: this.byBatchId[b.batchId].id }
      return ds < 150 ? { walk: s } : {}
    }
    if (this.state.selected) {
      const m = ray.intersectObjects(this.markers.children)[0]
      if (m && !this.state.draft) return { point: m.object.userData.point }
      // With a floor selected, aim at its slab and not at the glass walls.
      const visibleFloors = this.floors.filter(q => q.g.visible), chosen = this.state.floor != null && visibleFloors.find(q => q.n === this.state.floor)
      const h = chosen && ray.intersectObject(chosen.slab)[0]
      if (h) return { place: h.point, floor: chosen.n }
      const p = ray.intersectObjects(visibleFloors.flatMap(q => [q.slab, q.wall]))[0]
      if (p) return { floor: p.object.userData.floor }
    }
    const b = ray.intersectObject(this.batch)[0]
    return b ? { building: this.byBatchId[b.batchId].id } : {}
  }
  bindEvents() {
    const el = this.r.domElement
    let down = null, lastMove = 0
    let prev = null
    el.addEventListener('pointerdown', e => { down = prev = [e.clientX, e.clientY]; if (this.walker) el.setPointerCapture(e.pointerId) })
    el.addEventListener('pointerup', e => {
      if (!down || e.button || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return
      const t = this.hitTest(e)
      if (t.point) this.on.point(t.point)
      else if (t.walk) this.moveTo(t.walk.x, t.walk.z)
      else if (t.place) this.on.place(t.place.x, t.place.z)
      else if (t.floor != null) this.on.floor(t.floor)
      else if (t.building && !this.state.draft) this.on.building(t.building)
    })
    el.addEventListener('pointermove', e => {
      if (this.walker && e.buttons && prev) {
        const f = this.cam.fov / 57.3 / this.container.clientHeight
        this.walker.yaw -= (e.clientX - prev[0]) * f
        this.walker.pitch = THREE.MathUtils.clamp(this.walker.pitch + (e.clientY - prev[1]) * f, -0.9, 1.2)
        prev = [e.clientX, e.clientY]
        this.dirty = true
        this.on.drag()
        return
      }
      if (e.buttons || e.pointerType === 'touch' || performance.now() - lastMove < 50) return
      lastMove = performance.now()
      const t = this.hitTest(e), id = t.building || null
      el.style.cursor = this.state.picking || this.state.draft ? (t.place ? 'crosshair' : '') : id || t.point || (t.floor != null && !t.place) ? 'pointer' : ''
      if (id !== this.hoveredId) { this.hoveredId = id; this.paint() }
      this.showTooltip(id, e)
    })
    el.addEventListener('wheel', e => { if (this.walker) { e.preventDefault(); this.walkBy(-Math.sign(e.deltaY) * 3) } }, { passive: false })
    this.onKey = e => {
      const t = { ArrowUp: 'w', ArrowDown: 's', ArrowLeft: 'a', ArrowRight: 'd' }[e.key] || e.key.toLowerCase()
      if (!this.walker || !'wasd'.includes(t) || e.ctrlKey || e.metaKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return
      e.preventDefault()
      e.type === 'keydown' ? this.keys.add(t) : this.keys.delete(t)
    }
    this.releaseKeys = () => this.keys.clear()
    addEventListener('keydown', this.onKey); addEventListener('keyup', this.onKey); addEventListener('blur', this.releaseKeys)
    el.addEventListener('pointerleave', () => { if (this.hoveredId) { this.hoveredId = null; this.paint() } this.showTooltip(null) })
  }
  /** Tooltip with the name of the building under the cursor. */
  showTooltip(id, ev) {
    const b = id && !this.state.picking && this.state.buildings.get(id), n = this.counts.get(id)
    this.tooltip.hidden = !b
    if (!b) return
    const t = document.createElement('b'), s = document.createElement('span'), c = this.container.getBoundingClientRect()
    t.textContent = b.name || b.street || 'Edificio'
    s.textContent = [`${b.floors} ${b.floors === 1 ? 'level-tag' : 'pisos'}`, n && `${n} ${n === 1 ? 'point' : 'points'}`].filter(Boolean).join(' · ')
    this.tooltip.replaceChildren(t, s)
    this.tooltip.style.transform = `translate(${Math.min(ev.clientX - c.left + 16, c.width - 230)}px,${ev.clientY - c.top + 18}px)`
  }
  /** Area covered by the panels: the view center shifts so it does not end up underneath. */
  setCovered(x, y) {
    const changed = x !== this.marginTarget.x || y !== this.marginTarget.y
    this.marginTarget = { x, y }
    if (changed && this.state.route && !this.state.selected && !this.walker) this.frameView()
  }
  /** Turn, center and distance that fit the whole route in the free space. */
  fitRoute(coords) {
    const w = this.container.clientWidth, h = this.container.clientHeight, cam = new THREE.PerspectiveCamera(32, w / h, 2, 4000), v = new THREE.Vector3()
    const lx = Math.max(0.15, (w - this.marginTarget.x - (w < 600 ? 90 : 210)) / w), ly = Math.max(0.15, (h - this.marginTarget.y - 110) / h), portrait = w < h
    let m = null, axis = -0.42
    if (portrait) {
      // On narrow screens the map turns so the route runs along or across the screen.
      let l = 0
      for (const a of coords) for (const b of coords) { const n = Math.hypot(a[0] - b[0], a[1] - b[1]); if (n > l) { l = n; axis = Math.atan2(a[0] - b[0], a[1] - b[1]) } }
      axis -= Math.PI * Math.round((axis + 0.42) / Math.PI)
    }
    for (const turn of portrait ? [axis, axis + Math.PI / 2] : [axis]) {
      const pitch = portrait ? 0.5 : 0.85
      const f = new THREE.Vector3((Math.min(...coords.map(p => p[0])) + Math.max(...coords.map(p => p[0]))) / 2, 0, (Math.min(...coords.map(p => p[1])) + Math.max(...coords.map(p => p[1]))) / 2)
      let d = 300
      for (let n = 0; d < 2700 && n < 160; n++, d *= 1.06) {
        cam.position.set(Math.sin(turn) * Math.sin(pitch), Math.cos(pitch), Math.cos(turn) * Math.sin(pitch)).multiplyScalar(d).add(f)
        cam.lookAt(f); cam.updateMatrixWorld()
        const q = coords.map(p => v.set(p[0], p[2] || 0, p[1]).project(cam).toArray()), X = q.map(p => p[0]), Y = q.map(p => p[1])
        const cx = (Math.min(...X) + Math.max(...X)) / 2, cy = (Math.min(...Y) + Math.max(...Y)) / 2
        if (Math.max(...X) - Math.min(...X) <= 2 * lx && Math.max(...Y) - Math.min(...Y) <= 2 * ly) {
          // Shift the center so the whole set ends up in the middle.
          if (Math.abs(cx) < 0.03 && Math.abs(cy) < 0.03) break
          const s = v.set(cx, cy, 0.5).unproject(cam).sub(cam.position), t = -cam.position.y / s.y
          f.set(cam.position.x + s.x * t, 0, cam.position.z + s.z * t)
          d /= 1.06
        }
      }
      if (!m || d < m.dist * 0.95) m = { turn, pitch, focus: f, dist: Math.min(d, 2700) }
    }
    return m
  }
  walkBy(m) { this.moveTo(this.walker.x + Math.sin(this.walker.yaw) * m, this.walker.z - Math.cos(this.walker.yaw) * m) }
  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight
    if (!w || !h) return
    this.r.setSize(w, h)
    this.comp?.setPixelRatio(this.r.getPixelRatio())
    this.comp?.setSize(w, h)
    this.applyOffset()
    this.cam.aspect = w / h
    this.cam.updateProjectionMatrix()
    this.dirty = this.shadowDirty = true
  }

  applyOffset() {
    const w = this.container.clientWidth, h = this.container.clientHeight
    this.cam.setViewOffset(w, h, -this.margin.x / 2, this.margin.y / 2, w, h)
  }

  frame(t) {
    const dt = Math.min(0.05, (t - this.t) / 1000), k = reducedMotion ? 1 : 1 - Math.exp(-dt * 6)
    this.t = t
    let moving = false
    const approach = (o, c, v) => {
      if (o[c] === v) return
      o[c] = Math.abs(v - o[c]) < 0.004 ? v : o[c] + (v - o[c]) * k
      moving = true
    }
    approach(this.city.scale, 'y', this.state.selected ? FLATTENED : 1)
    if (this.metro) approach(this.metro.scale, 'y', this.state.selected ? FLATTENED : 1)
    for (const q of this.floors) approach(q.g.position, 'y', this.floorOffset(q))
    for (const m of this.markers.children) m.position.y = m.userData.q.g.position.y + 0.35
    // On phones the shadow is redone when the motion ends, not on every frame.
    if (moving) { this.dirty = true; if (lite) this.shadowLater = true; else this.shadowDirty = true }
    else if (this.shadowLater) { this.shadowLater = false; this.shadowDirty = this.dirty = true }
    if (this.flight) {
      this.cam.position.lerp(this.flight.pos, k); this.ctl.target.lerp(this.flight.focus, k)
      if (this.cam.position.distanceTo(this.flight.pos) < 0.05) this.flight = null
      this.dirty = true
    }
    if (this.margin.x !== this.marginTarget.x || this.margin.y !== this.marginTarget.y) {
      for (const c of ['x', 'y']) this.margin[c] = Math.abs(this.marginTarget[c] - this.margin[c]) < 0.5 ? this.marginTarget[c] : this.margin[c] + (this.marginTarget[c] - this.margin[c]) * k
      this.applyOffset(); this.dirty = true
    }
    const fov = this.walker ? 62 : 32
    if (this.cam.fov !== fov) { approach(this.cam, 'fov', fov); this.cam.updateProjectionMatrix(); this.dirty = true }
    if (this.walker) {
      const p = this.walker, turn = (this.keys.has('d') ? 1 : 0) - (this.keys.has('a') ? 1 : 0), forward = (this.keys.has('w') ? 1 : 0) - (this.keys.has('s') ? 1 : 0)
      if (turn) { p.yaw += turn * dt * 1.6; this.dirty = true; this.on.drag() }
      if (forward) this.walkBy(forward * WALK_SPEED * dt)
      const pos = new THREE.Vector3(p.x, EYE_HEIGHT, p.z), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(p.pitch, -p.yaw, 0, 'YXZ'))
      if (this.cam.position.distanceTo(pos) > 0.01 || this.cam.quaternion.angleTo(q) > 0.001) {
        this.cam.position.lerp(pos, k); this.cam.quaternion.slerp(q, Math.min(1, k * 2)); this.dirty = true
      }
    } else this.ctl.update()
    // The street is animated at about 30 frames per second, and only while visible.
    this.life.visible = !this.state.selected
    let onlyLife = false
    if (this.moving && !this.state.selected) {
      this.clock += dt
      if (this.clock > (lite ? 0.06 : 0.03)) { this.life.advance(this.clock, this.walker ? 1 : 1.7); this.clock = 0; onlyLife = !this.dirty; this.dirty = true }
    }
    if (!this.dirty) return
    this.dirty = false
    if (this.shadowDirty) { this.r.shadowMap.needsUpdate = true; this.shadowDirty = false }
    this.rooftops.visible = !this.state.selected
    if (this.bloom) this.bloom.strength = this.walker ? 0.2 : 0.42
    this.lightPools.material.opacity = (this.walker ? 0.13 : 0.5) * Math.max(0, (this.city.scale.y - FLATTENED) / (1 - FLATTENED))
    if (this.comp) this.comp.render()
    else { this.r.render(this.s, this.cam); if (!onlyLife) this.tuneResolution(t) }
    if (!onlyLife) this.placeLabels()
  }
  /** If moving the map is slow, lower the resolution; never raise it again, to avoid flicker. */
  tuneResolution(t) {
    const d = t - (this.lastFrame || t)
    this.lastFrame = t
    if (d <= 0 || d > 400) return // it was idle before
    this.frameTimes.push(d)
    if (this.frameTimes.length < 24) return
    const median = [...this.frameTimes].sort((a, b) => a - b)[12]
    this.frameTimes = []
    if (median < 24 || this.resolution <= 0.8) return
    this.resolution = Math.max(0.8, this.resolution * (median > 45 ? 0.72 : 0.86))
    this.r.setPixelRatio(this.resolution)
    this.dirty = true
  }
  placeLabels() {
    const w = this.container.clientWidth, h = this.container.clientHeight, v = new THREE.Vector3()
    // The panels count as occupied space: no name ends up under them.
    const occupied = [[-999, -999, this.marginTarget.x, h], [-999, h - this.marginTarget.y, w + 999, h + 999], [-999, -999, w + 999, this.state.selected || this.state.route || this.state.noHeader ? 0 : w > 1000 ? 78 : 126]], fixedCount = occupied.length
    // From far away only a few names; more appear when zooming in, including galleries without points.
    const distance = this.cam.position.distanceTo(this.ctl.target), small = w < 600
    const max = this.state.selected ? 99 : this.walker ? (small ? 6 : 11) : Math.round((small ? 6 : 11) * Math.max(1, 560 / distance))
    for (const r of this.labels) {
      if (r.kind === 'gallery' && !this.walker && distance > 420) { r.el.style.visibility = 'hidden'; continue }
      v.set(...r.pos()).project(this.cam)
      const x = ((v.x + 1) / 2) * w, y = ((1 - v.y) / 2) * h, floor = r.el.classList.contains('level-tag')
      const c = r.kind === 'store-names' ? [x + 12, y - r.hh / 2, x + 12 + r.w, y + r.hh / 2] : floor ? [x - r.w - 8, y - r.hh / 2, x - 8, y + r.hh / 2] : [x - r.w / 2, y - r.hh - 20, x + r.w / 2, y - 20]
      const sep = this.state.selected ? 3 : 12
      const ok = v.z < 1 && c[2] > 0 && c[0] < w && c[3] > 0 && c[1] < h && occupied.length - fixedCount < max && !occupied.some(u => c[0] < u[2] + sep && c[2] > u[0] - sep && c[1] < u[3] + sep && c[3] > u[1] - sep)
      r.el.style.visibility = ok ? 'visible' : 'hidden'
      if (ok) { occupied.push(c); r.el.style.transform = `translate(${c[0].toFixed(1)}px,${c[1].toFixed(1)}px)` }
    }
  }
  dispose() {
    this.r.setAnimationLoop(null); this.ro.disconnect(); removeEventListener('keydown', this.onKey); removeEventListener('keyup', this.onKey); removeEventListener('blur', this.releaseKeys); this.ctl.dispose()
    this.comp?.dispose(); this.r.dispose(); this.r.domElement.remove(); this.labelLayer.replaceChildren()
  }
}
