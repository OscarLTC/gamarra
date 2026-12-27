import { useEffect, useMemo, useRef, useState } from 'react'
import { CityScene } from './cityScene.js'
import { toMeters, insideMap, formatMeters, phoneHeading } from './geo.js'
import { byName, resolveBuildings, shortDate, floorLabel, today, norm, newId, floorsOf, request, shrinkPhoto } from './data.js'
import { PhotoCredit, Thumbnail, GalleryThumbnail, photoUrl, coverUrl } from './photos.jsx'
import { CATEGORIES, categoryName } from './categories.js'
import { withPurchase, lowestPrice, purchaseSummary, formatSoles } from './purchase.js'
import { PurchaseFields, PurchaseInfo } from './PurchaseInfo.jsx'
import { buildRoute, buildNetwork } from './route.js'
import { readSaved, writeSaved } from './savedStores.js'
import { buildingName } from './directions.js'
import RoutePanel from './RoutePanel.jsx'

const SALE_TYPES = [['wholesale', 'Por mayor'], ['retail', 'Por menor']]

const storeDetail = p => [p.floor != null && floorLabel(p.floor), p.stand && `Tienda ${p.stand}`].filter(Boolean).join(', ')

// Google does not allow copying Maps photos, but linking to a search for the store is fine.
const mapsUrl = (p, b) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([p.name, b.name, b.address || b.street, 'Gamarra, La Victoria, Lima'].filter(Boolean).join(', '))

export default function Editor() {
  const [city, setCity] = useState(null)
  const [points, setPoints] = useState([])
  const [corrections, setCorrections] = useState({})
  const [covers, setCovers] = useState({})
  const [credits, setCredits] = useState({}) // author and license, by photo name
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const [selected, setSelected] = useState(null)
  const [floor, setFloor] = useState(null)
  const [active, setActive] = useState(null)
  const [form, setForm] = useState(null)
  const [editingBuilding, setEditingBuilding] = useState(false)
  const [notice, setNotice] = useState(null)
  const [viewer, setViewer] = useState(null) // where I am looking from: {x, z, gps}
  const [streetView, setStreetView] = useState(false)
  const [pickPrompt, setPickPrompt] = useState('') // message shown while the starting point is being picked
  const [locating, setLocating] = useState(false)
  const [saleType, setSaleType] = useState('') // wholesale or retail
  const [maxPrice, setMaxPrice] = useState('') // highest price
  const [route, setRoute] = useState(readSaved) // stores to visit: [{id, done}]; stays in this browser
  const [showRoute, setShowRoute] = useState(false)
  const [start, setStart] = useState(null)
  const pickingRouteStart = useRef(false) // the point being picked is the start of the route, not a place to look from
  const compassOn = useRef(true)
  const container = useRef(), labelLayer = useRef(), scene = useRef(), handlers = useRef({})

  useEffect(() => {
    Promise.all([request('/city.json'), request('/api/data'), document.fonts.load('500 16px "Archivo Variable"')]).then(([c, d]) => {
      setCity(c); setPoints(d.points); setCorrections(d.buildings); setCovers(d.covers || {}); setCredits(d.credits || {})
      const m = location.hash.match(/^#(edificio|point)-([\w-]+)$/), p = m?.[1] === 'point' && d.points.find(p => p.id === m[2])
      if (p) { setSelected(p.building); setFloor(p.floor); setActive(p.id) }
      else if (m?.[1] === 'edificio' && c.buildings.some(e => e.id === m[2])) setSelected(m[2])
    }).catch(e => setError(e.message))
  }, [])

  const buildings = useMemo(() => resolveBuildings(city, corrections, points, covers), [city, corrections, points, covers])

  const query = norm(q.trim())
  const words = query.split(/\s+/).filter(Boolean)
  const matchesAll = t => words.every(w => (/^\d+$/.test(w) ? new RegExp(`(^|\\D)${w}(\\D|$)`).test(t) : t.includes(w)))
  const found = useMemo(() => points.filter(p => !query || matchesAll(norm([p.floor != null && floorLabel(p.floor), buildings.get(p.building)?.address, p.name, p.stand, p.note, p.instagram, buildings.get(p.building)?.name, buildings.get(p.building)?.street, ...p.categories.map(r => categoryName[r]), p.wholesale && 'por mayor', p.retail && 'por menor'].filter(Boolean).join(' ')))).sort(byName), [points, query, buildings])
  const max = Number(maxPrice) > 0 ? Number(maxPrice) : 0
  const matches = useMemo(() => found.filter(p => (!saleType || p[saleType]) && (!max || (lowestPrice(p, saleType) ?? Infinity) <= max)), [found, saleType, max])
  const hasPrices = useMemo(() => points.some(p => lowestPrice(p)), [points])
  const distanceTo = p => Math.hypot(p.x - viewer.x, p.z - viewer.z)
  const results = useMemo(() => {
    const a = category ? matches.filter(p => p.categories.includes(category)) : matches
    return viewer ? [...a].sort((p, q) => distanceTo(p) - distanceTo(q)) : a
  }, [matches, category, viewer])
  const matching = useMemo(() => new Set(results.map(p => p.id)), [results])
  const outlines = useMemo(() => new Map((city?.buildings || []).map(e => [e.id, e.g])), [city])
  const anchors = useMemo(() => new Map((city?.buildings || []).map(e => [e.id, e.g[0]])), [city])
  const buildingDistance = id => { const [x, z] = anchors.get(id); return Math.hypot(x - viewer.x, z - viewer.z) }
  // Galleries that match by name or address, or that have matching stores; the ones with more come first.
  const countByBuilding = useMemo(() => results.reduce((m, p) => m.set(p.building, (m.get(p.building) || 0) + 1), new Map()), [results])
  // What each gallery sells, from most to least common.
  const soldByBuilding = useMemo(() => {
    const m = new Map()
    for (const p of points) { const c = m.get(p.building) || {}; for (const r of p.categories) if (r !== 'ropa') c[r] = (c[r] || 0) + 1; m.set(p.building, c) }
    return new Map([...m].map(([id, c]) => [id, Object.keys(c).sort((a, b) => c[b] - c[a])]))
  }, [points])
  const galleries = useMemo(() => [...buildings.values()].filter(b => b.isGallery && b.name && (countByBuilding.has(b.id) || (!category && !saleType && !max && (!query || matchesAll(norm(`${b.name} ${b.address || b.street}`))))))
    .map(b => ({ ...b, n: countByBuilding.get(b.id) || 0, sells: (soldByBuilding.get(b.id) || []).slice(0, 3), ownMatch: !!query && matchesAll(norm(`${b.name} ${b.address || b.street}`)) })).sort((a, c) => c.ownMatch - a.ownMatch || (viewer ? buildingDistance(a.id) - buildingDistance(c.id) : c.n - a.n) || byName(a, c)), [query, category, saleType, max, buildings, countByBuilding, viewer, soldByBuilding])
  const [animated, setAnimated] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [tab, setTab] = useState('galleries')
  const [listOpen, setListOpen] = useState(innerWidth > 720)

  const filtered = !!(category || saleType || max)
  const clearFilters = () => { setCategory(''); setQ(''); setSaleType(''); setMaxPrice('') }

  useEffect(() => writeSaved(route), [route])
  const inRoute = useMemo(() => new Set(route.map(x => x.id)), [route]), visited = useMemo(() => new Set(route.filter(x => x.done).map(x => x.id)), [route])
  const network = useMemo(() => city && buildNetwork(city.streets), [city])
  // Marking a store as visited does not change the order: only which stores, where they are and the start count.
  const routeStores = useMemo(() => points.filter(p => inRoute.has(p.id)), [points, inRoute])
  const plan = useMemo(() => network && buildRoute(routeStores, outlines, network, start), [network, JSON.stringify(routeStores), start])
  const mapRoute = useMemo(() => (showRoute && plan?.stops.length ? { path: plan.path, order: new Map(plan.stops.map((s, i) => [s.building, i + 1])) } : null), [showRoute, plan])
  const routeIds = useMemo(() => new Set(routeStores.map(p => p.id)), [routeStores])
  const toggleRoute = p => {
    if (inRoute.has(p.id)) { const before = route; setRoute(route.filter(x => x.id !== p.id)); return setNotice({ t: `Quitaste ${p.name} de tu ruta`, undo: () => { setRoute(before); setNotice(null) } }) }
    setRoute([...route, { id: p.id }])
    setNotice({ t: 'Agregada a tu ruta', undo: openRoute, actionLabel: 'Ver ruta' })
  }
  const openRoute = () => { setSelected(null); setFloor(null); setActive(null); setForm(null); setEditingBuilding(false); setPickPrompt(''); setNotice(null); setShowRoute(true) }
  const openFromRoute = p => { if (!matching.has(p.id)) clearFilters(); goToPoint(p) }

  const openQueue = id => { setStreetView(false); setPickPrompt(''); setSelected(id); setFloor(null); setActive(null); setForm(null); setEditingBuilding(false) }
  const goToPoint = p => { setStreetView(false); setPickPrompt(''); setSelected(p.building); setFloor(p.floor); setActive(p.id); setForm(null); setEditingBuilding(false) }
  const showFloor = n => {
    if (form) setForm({ ...form, floor: n, probable: false })
    setFloor(n === floor && !form ? null : n)
    setActive(null)
  }
  const standAt = (x, z, gps) => {
    const here = { ...scene.current.toStreet(x, z), gps }
    setViewer(here); setStart(here)
    if (pickingRouteStart.current) { pickingRouteStart.current = false; return setPickPrompt('') }
    setSelected(null); setFloor(null); setActive(null); setForm(null); setEditingBuilding(false); setPickPrompt(''); setStreetView(true)
  }
  const stopPicking = () => { pickingRouteStart.current = false; setPickPrompt('') }
  const locateMe = () => {
    // On iPhone the compass needs permission, which can only be requested inside the click.
    window.DeviceOrientationEvent?.requestPermission?.().catch(() => {})
    compassOn.current = true
    const pickManually = m => { setLocating(false); setSelected(null); setFloor(null); setActive(null); setStreetView(false); setPickPrompt(m) }
    if (!navigator.geolocation) return pickManually('Este navegador no da tu ubicación. Toca el mapa donde estás.')
    setLocating(true)
    navigator.geolocation.getCurrentPosition(g => {
      const p = toMeters(g.coords.latitude, g.coords.longitude)
      if (!insideMap(p)) return pickManually(`Estás a ${formatMeters(Math.hypot(p.x, p.z))} de Gamarra. Toca el mapa para elegir desde dónde mirar.`)
      setLocating(false); standAt(p.x, p.z, true)
      if (g.coords.accuracy > 60) setNotice({ t: `Tu ubicación es aproximada, con un margen de ${formatMeters(g.coords.accuracy)}` })
    }, e => pickManually(e.code === 1 ? 'No diste permiso para ver tu ubicación. Toca el mapa donde estás.' : 'No se pudo obtener tu ubicación. Toca el mapa donde estás.'), { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 })
  }
  handlers.current = {
    walk: (x, z) => setViewer({ x, z, gps: false }),
    drag: () => { compassOn.current = false },
    building: openQueue, floor: showFloor,
    point: id => { const p = points.find(p => p.id === id); if (p && !form) goToPoint(p) },
    place: (x, z) => { if (pickPrompt) { if (insideMap({ x, z })) standAt(x, z, false) } else if (form) setForm({ ...form, x, z, approximate: false }) },
  }

  useEffect(() => {
    if (!city) return
    const on = Object.fromEntries(['building', 'floor', 'point', 'place', 'walk', 'drag'].map(k => [k, (...a) => handlers.current[k](...a)]))
    try { scene.current = new CityScene(container.current, labelLayer.current, city, on) }
    catch (e) { console.error(e); setError('Tu navegador no pudo iniciar el 3D. Activa la aceleración por hardware y recarga.'); return }
    return () => { scene.current?.dispose(); scene.current = null }
  }, [city])
  useEffect(() => { scene.current?.setState({ buildings, points, matching: showRoute && !selected ? routeIds : matching, route: mapRoute, selected, floor, active, draft: form, viewer, streetView: streetView, picking: !!pickPrompt, category }) }, [buildings, points, matching, category, mapRoute, showRoute, routeIds, selected, floor, active, form, viewer, streetView, pickPrompt])
  // While the position comes from the GPS the view follows it; walking by hand stops that.
  const followGps = streetView && !!viewer?.gps
  useEffect(() => {
    if (!followGps) return
    const id = navigator.geolocation.watchPosition(g => {
      const p = toMeters(g.coords.latitude, g.coords.longitude)
      if (insideMap(p)) setViewer(y => (y?.gps && Math.hypot(p.x - y.x, p.z - y.z) > 3 ? { ...scene.current.toStreet(p.x, p.z), gps: true } : y))
    }, () => {}, { enableHighAccuracy: true })
    return () => navigator.geolocation.clearWatch(id)
  }, [followGps])
  useEffect(() => {
    if (!streetView) return
    const f = e => { const r = compassOn.current ? phoneHeading(e) : null; if (r != null) scene.current?.lookTo(r) }
    const ev = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'
    addEventListener(ev, f)
    return () => removeEventListener(ev, f)
  }, [streetView])
  useEffect(() => {
    if (city) history.replaceState(null, '', active ? `#point-${active}` : selected ? `#edificio-${selected}` : '#mapa')
  }, [city, selected, active])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), notice.undo ? 9000 : 3500)
    return () => clearTimeout(t)
  }, [notice])
  useEffect(() => {
    const f = e => {
      if (e.key !== 'Escape') return
      if (pickPrompt) stopPicking(); else if (streetView) setStreetView(false); else if (form) setForm(null); else if (editingBuilding) setEditingBuilding(false); else if (floor != null) { setFloor(null); setActive(null) } else if (selected) setSelected(null); else setShowRoute(false)
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  })

  const save = async p => {
    const r = await request(`/api/points/${p.id}`, 'PUT', p)
    setPoints(a => [...a.filter(x => x.id !== r.id), r])
    return r
  }
  const replacePhoto = async (p, file) => {
    try {
      const f = await shrinkPhoto(file).catch(() => { throw new Error('No se pudo leer esa imagen. Prueba con otra.') })
      const r = await request(`/api/photos/${p.id}`, 'PUT', f)
      setCredits(c => ({ ...c, [p.id]: r.credit }))
      await save({ ...p, photo: Date.now() })
      setNotice({ t: 'Foto guardada' })
    } catch (e) { setNotice({ t: e.message }) }
  }
  const uploadCover = async (id, buf) => { const r = await request(`/api/covers/${id}`, 'PUT', buf); setCredits(c => ({ ...c, [`cover-${id}`]: r.credit })); setCovers(a => ({ ...a, [id]: r.photo })) }
  const replaceCover = async (b, file) => {
    try {
      await uploadCover(b.id, await shrinkPhoto(file).catch(() => { throw new Error('No se pudo leer esa imagen. Prueba con otra.') }))
      setNotice({ t: 'Portada guardada' })
    } catch (e) { setNotice({ t: e.message }) }
  }
  const removeCover = async b => {
    try {
      // Keep a copy in memory so it can be undone.
      const r = await fetch(coverUrl(b)), backup = r.ok && (await r.arrayBuffer())
      await request(`/api/covers/${b.id}`, 'DELETE')
      setCovers(({ [b.id]: _, ...a }) => a)
      setNotice({ t: 'Quitaste la portada', undo: backup && (() => uploadCover(b.id, backup).then(() => setNotice(null), e => setNotice({ t: e.message }))) })
    } catch (e) { setNotice({ t: e.message }) }
  }
  const deletePoint = async p => {
    try {
      await request(`/api/points/${p.id}`, 'DELETE')
      setPoints(a => a.filter(x => x.id !== p.id)); setActive(null)
      setNotice({ t: `Eliminaste ${p.name}`, undo: () => save(p).then(() => setNotice(null), e => setNotice({ t: e.message })) })
    } catch (e) { setNotice({ t: e.message }) }
  }
  const addPoint = () => {
    const e = city.buildings.find(e => e.id === selected), n = floor ?? 1
    // Starting position: the center of the outline. Tapping the floor on the map refines it.
    const c = [0, 1].map(i => e.g.reduce((s, p) => s + p[i], 0) / e.g.length)
    setFloor(n); setActive(null)
    setForm({ id: newId(), isNew: true, building: selected, name: '', categories: category ? [category] : [], floor: n, stand: '', phone: '', instagram: '', note: '', x: c[0], z: c[1] })
  }

  const b = selected && buildings.get(selected)
  const showList = !!(query || filtered || streetView || listOpen || showRoute)
  const panel = useRef(), panelOpen = !!(form || b || showList)
  // The map is centered in the space the panel leaves free.
  useEffect(() => {
    const e = panel.current, measure = () => {
      const isPhone = innerWidth <= 720, r = panelOpen && e ? e.getBoundingClientRect() : null
      scene.current?.setCovered(r && !isPhone ? r.right : 0, r && isPhone ? innerHeight - r.top : 0)
    }
    measure()
    const o = new ResizeObserver(measure)
    if (e) o.observe(e)
    addEventListener('resize', measure)
    return () => { o.disconnect(); removeEventListener('resize', measure) }
  }, [city, panelOpen, !!form, selected, showList])

  if (error) return <div className="splash"><h1>Gamarra</h1><p>{error}</p><p className="muted">Abre la página con <code>npm run dev</code> desde la carpeta del proyecto.</p></div>
  return <>
    <main><div className="canvas-box" ref={container} /><div className="label-layer" ref={labelLayer} /></main>
    {!city && <div className="splash"><h1>Gamarra</h1><p className="muted">Encendiendo la ciudad…</p></div>}
    {city && <>
      {!form && !b && !showRoute && <header>
        <h1><a className="home" href="#">Gamarra</a></h1>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Galería, marca o prenda" aria-label="Buscar" />
        <div className="chips" role="group" aria-label="Rubros">
          {CATEGORIES.map(([id, n]) => {
            const c = matches.filter(p => p.categories.includes(id)).length
            return <button key={id} aria-pressed={category === id} className={c ? '' : 'empty'} onClick={() => setCategory(category === id ? '' : id)}>{n}{c > 0 && <small>{c}</small>}</button>
          })}
        </div>
      </header>}
      {panelOpen && <aside ref={panel} className={form || b ? 'tall' : showRoute ? 'route-view' : ''}>
        {form ? <PointForm key={form.id} f={form} set={setForm} b={b} onFloorChange={n => { setFloor(n); setForm(f => ({ ...f, floor: n, probable: false })) }}
            onClose={() => setForm(null)} onSave={async p => { const r = await save(withPurchase(p, points.find(x => x.id === p.id), today())); setQ(''); setSaleType(''); setMaxPrice(''); if (category && !r.categories.includes(category)) setCategory(''); goToPoint(r); setNotice({ t: 'Point guardado' }) }} />
          : b ? <BuildingPanel {...{ b, floor, active, category, editingBuilding, setEditingBuilding, showFloor, goToPoint, deletePoint, addPoint, replacePhoto, replaceCover, removeCover, credits, inRoute, toggleRoute, showRoute }} shown={results.filter(p => p.building === selected)} total={points.filter(p => p.building === selected).length}
            goBack={() => openQueue(null)} clearFilters={clearFilters} edit={p => { setFloor(p.floor); setForm({ ...p }) }}
            saveBuilding={async d => { const r = await request(`/api/buildings/${selected}`, 'PUT', d); setCorrections(c => ({ ...c, [selected]: r })); setFloor(null); setEditingBuilding(false); setNotice({ t: 'Edificio actualizado' }) }} />
          : showRoute && plan ? <RoutePanel {...{ visited, start }} r={plan} describeBuilding={id => { const e = buildings.get(id); return { name: buildingName(e), address: e.name ? e.address || e.street : '' } }}
            onToggle={id => setRoute(route.map(x => (x.id === id ? { id, done: !x.done } : x)))} onRemove={toggleRoute} onOpen={openFromRoute} notify={t => setNotice({ t })}
            onClear={() => { const before = route; setRoute([]); setNotice({ t: 'Vaciaste tu ruta', undo: () => { setRoute(before); setNotice(null) } }) }}
            pickStart={() => { setStreetView(false); pickingRouteStart.current = true; setPickPrompt('Toca el mapa donde vas a empezar.') }} clearStart={() => setStart(null)} goBack={() => { stopPicking(); setShowRoute(false) }} />
          : <>
            <div className="tabs" role="group" aria-label="Ver por">
              <button aria-pressed={tab === 'galleries'} onClick={() => setTab('galleries')}>Galerías<small>{galleries.length}</small></button>
              <button aria-pressed={tab === 'brands'} onClick={() => setTab('brands')}>Marcas<small>{results.length}</small></button>
              <button className="close" onClick={() => { setListOpen(false); clearFilters() }}>Cerrar</button>
            </div>
            <div className="list-filters">
              <div className="chips" role="group" aria-label="Tipo de venta">{SALE_TYPES.map(([id, n]) => { const c = found.filter(p => p[id] && (!category || p.categories.includes(category))).length; return <button key={id} aria-pressed={saleType === id} className={c ? '' : 'empty'} onClick={() => setSaleType(saleType === id ? '' : id)}>{n}{c > 0 && <small>{c}</small>}</button> })}</div>
              {hasPrices && <label>Hasta S/<input type="number" inputMode="decimal" min={1} step="any" value={maxPrice} onChange={e => setMaxPrice(e.target.value)} /></label>}
            </div>
            <div className="list">
              {tab === 'galleries' && galleries.map(g => <button key={g.id} className={g.cover ? 'poster' : ''} onClick={() => openQueue(g.id)}><GalleryThumbnail b={g} /><b>{g.name}</b>{g.n > 0 && <em>{g.n} {g.n === 1 ? 'marca' : 'marcas'}</em>}<span>{[g.address || g.street, viewer && formatMeters(buildingDistance(g.id))].filter(Boolean).join(' · ')}</span>{g.sells.length > 0 && <span>{g.sells.map(r => categoryName[r]).join(', ')}</span>}</button>)}
              {tab === 'brands' && results.map(p => <button key={p.id} className={p.photo || p.logo ? 'with-thumb' : ''} onClick={() => goToPoint(p)}><Thumbnail p={p} /><b>{p.name}</b>{(max || viewer) && <em>{max ? formatSoles(lowestPrice(p, saleType)) : formatMeters(distanceTo(p))}</em>}<span>{[buildings.get(p.building)?.name || buildings.get(p.building)?.street, storeDetail(p)].filter(Boolean).join(' · ')}</span>{purchaseSummary(p) && <span>{purchaseSummary(p)}</span>}</button>)}
              {!(tab === 'brands' ? results : galleries).length && !results.length && <p className="muted">{saleType && !found.some(p => p[saleType]) ? `Ninguna de estas tiendas dice aún si vende ${SALE_TYPES.find(([id]) => id === saleType)[1].toLowerCase()}. Agrégalo desde su ficha, con «Editar».` : max ? 'Nada a ese precio. Solo aparecen las tiendas con precio anotado.' : category && !saleType && !query ? `Aún no hay points de ${categoryName[category]}. Toca un edificio y agrega el primero.` : 'Nada coincide. Prueba con otro nombre o quita el rubro.'}</p>}
            </div>
            <a className="walk-link" href="#recorrido">Modo recorrido: verifica y agrega marcas</a>
          </>}
      </aside>}
      {!form && <div className="viewer-bar">
        {pickPrompt ? <><p role="status">{pickPrompt}</p><button onClick={locateMe}>Usar mi GPS</button><button onClick={stopPicking}>Cancelar</button></>
          : streetView ? <><button className="on" onClick={() => setStreetView(false)}>Volver al mapa</button><button onClick={locateMe} disabled={locating}>{locating ? 'Buscándote…' : 'Usar mi GPS'}</button><button onClick={() => { pickingRouteStart.current = false; setStreetView(false); setPickPrompt('Toca el mapa para elegir desde dónde mirar.') }}>Elegir punto</button></>
          : <button disabled={locating} onClick={() => (viewer ? standAt(viewer.x, viewer.z, viewer.gps) : locateMe())}>{locating ? 'Buscándote…' : 'Ver desde donde estoy'}</button>}
        {!pickPrompt && !showRoute && <button onClick={() => { setStreetView(false); openRoute() }}>Mi ruta{routeStores.length > 0 && <small>{routeStores.length}</small>}</button>}
      </div>}
      {!streetView && <div className="map-controls" role="group" aria-label="Mover el mapa">
        <button className="zoom" onClick={() => scene.current?.zoomBy(0.65)}>Acercar</button>
        <button className="zoom" onClick={() => scene.current?.zoomBy(1.5)}>Alejar</button>
        <button onClick={() => scene.current?.rotateBy(Math.PI / 4)}>Girar</button>
        <button onClick={() => scene.current?.resetView()}>Centrar</button>
        {!selected && <button onClick={() => { scene.current?.setAnimated(!animated); setAnimated(!animated) }} aria-label={animated ? 'Pausar el movimiento de la calle' : 'Animar la calle'} title={animated ? 'Detener gente y carros' : 'Mover gente y carros'}>{animated ? 'Pausar' : 'Animar'}</button>}
      </div>}
      {!panelOpen && !pickPrompt && !streetView && <button className="open-list" onClick={() => setListOpen(true)}>Ver galerías</button>}
      {streetView && <p className="hint">Arrastra para mirar, toca la calle para caminar</p>}
      {notice && <div className="notice" role="status">{notice.t}{notice.undo && <button onClick={notice.undo}>{notice.actionLabel || 'Deshacer'}</button>}</div>}
      <a className="osm" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
    </>}
  </>
}

function BuildingPanel({ b, floor, active, shown, total, category, editingBuilding, setEditingBuilding, showFloor, goToPoint, deletePoint, addPoint, replacePhoto, replaceCover, removeCover, credits, inRoute, toggleRoute, showRoute, goBack, clearFilters, edit, saveBuilding }) {
  const unplaced = shown.filter(p => p.floor == null), activeRef = useRef()
  useEffect(() => { activeRef.current?.scrollIntoView({ block: 'nearest' }) }, [active])
  const renderStore = p => <li key={p.id} ref={p.id === active ? activeRef : null} className={p.id === active ? 'active' : ''}>
    <button className={'store' + (p.photo || p.logo ? ' with-thumb' : '')} onClick={() => goToPoint(p)}><Thumbnail p={p} /><b>{p.name}</b><span>{[p.stand && `Tienda ${p.stand}`, p.categories.map(r => categoryName[r] || r).join(', ')].filter(Boolean).join(' · ')}</span>{p.id !== active && purchaseSummary(p) && <span>{purchaseSummary(p)}</span>}</button>
    {p.id === active && <StoreDetails p={p} isInRoute={inRoute.has(p.id)} toggleRoute={toggleRoute} mapsHref={mapsUrl(p, b)} credit={credits[p.id]} replacePhoto={replacePhoto} edit={() => edit(p)} deletePoint={() => deletePoint(p)} />}
  </li>
  return <>
    <div className="section head">
      <button className="go-back" onClick={goBack}>← {showRoute ? 'Mi ruta' : 'Todo Gamarra'}</button>
      {b.cover > 0 && <img className="cover" src={coverUrl(b)} alt={`Fachada de ${buildingName(b)}`} />}
      <h2>{buildingName(b)}</h2>
      {editingBuilding ? <BuildingForm b={b} onClose={() => setEditingBuilding(false)} onSave={saveBuilding} />
        : <p className="muted">{b.name && (b.address || b.street) && `${b.address || b.street} · `}{b.floors} {b.floors === 1 ? 'piso' : 'pisos'}{b.estimated && ' (estimado)'}{b.basements > 0 && ` y ${b.basements} ${b.basements === 1 ? 'sótano' : 'sótanos'}`} <button className="text-link" onClick={() => setEditingBuilding(true)}>Corregir</button>{b.isGallery && b.name && <> <a className="text-link" href={`#recorrido-${b.id}`}>Recorrer</a></>}</p>}
      {!editingBuilding && (b.name || b.cover > 0) && <div className="row">
        <label className="upload">{b.cover ? 'Cambiar portada' : 'Agregar foto de la fachada'}<input type="file" accept="image/*" onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) replaceCover(b, f) }} /></label>
        {b.cover > 0 && <button className="text-link" onClick={() => removeCover(b)}>Quitar</button>}
      </div>}
      {b.cover > 0 && <PhotoCredit c={credits[`cover-${b.id}`]} />}
      {shown.length < total && <p className="muted">Ves {shown.length} de {total} points{category && ` (${categoryName[category]})`}. <button className="text-link" onClick={clearFilters}>Ver todos</button></p>}
    </div>
    <div className="tower">
      {unplaced.length > 0 && <details key={b.id} open={unplaced.length <= 3 || unplaced.length === shown.length || unplaced.some(p => p.id === active) || undefined}>
        <summary>{unplaced.length} {unplaced.length === 1 ? 'marca' : 'marcas'} con piso por confirmar</summary><ul>{unplaced.map(renderStore)}</ul>
      </details>}
      {floorsOf(b).reverse().map(n => {
        const here = shown.filter(p => p.floor === n)
        return <section key={n} className={(n === floor ? 'open' : '') + (here.length ? ' has-stores' : '')}>
          <button className="level" aria-pressed={n === floor} aria-label={floorLabel(n)} onClick={() => showFloor(n)}>{n < 0 ? `S${-n}` : n}</button>
          {here.length ? <ul>{here.map(renderStore)}</ul> : <button className="vacant" tabIndex={-1} aria-hidden onClick={() => showFloor(n)}>{n === floor ? 'Sin points en este piso' : ''}</button>}
        </section>
      })}
    </div>
    <div className="section foot"><button className="btn-primary" onClick={addPoint}>Agregar point{floor != null && ` en ${floorLabel(floor).toLowerCase()}`}</button></div>
  </>
}

function StoreDetails({ p, mapsHref, isInRoute, toggleRoute, credit, replacePhoto, edit, deletePoint }) {
  const n = p.phone.replace(/\D/g, ''), wa = /^9\d{8}$/.test(n) ? '51' + n : /^519\d{8}$/.test(n) ? n : '', ig = p.instagram.replace(/^@/, '').trim()
  return <div className="details">
    {p.photo > 0 && <><img src={photoUrl(p)} alt={`Tienda ${p.name}`} /><PhotoCredit c={credit} /></>}
    <PurchaseInfo p={p} />
    <button className={isInRoute ? 'btn-secondary' : 'btn-primary'} onClick={() => toggleRoute(p)}>{isInRoute ? 'Quitar de mi ruta' : 'Agregar a mi ruta'}</button>
    <label className="upload">{p.photo ? 'Cambiar foto' : 'Agregar foto de la tienda'}<input type="file" accept="image/*" onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) replacePhoto(p, f) }} /></label>
    {p.verifiedOn && <p className="verified">Verificada en persona el {shortDate(p.verifiedOn)}</p>}
    {p.note && <p>{p.note}</p>}
    {p.phone && <p>{p.phone}</p>}
    {p.logo && <p className="muted">Logo tomado de la web de la marca.</p>}
    {p.probable && <p className="muted">Piso probable, según el número de tienda.</p>}
    {p.source === 'osm' && <p className="muted">Dato de OpenStreetMap, sin verificar.</p>}
    {p.source === 'tg' && <p className="muted">{p.approximate && 'El punto dentro del piso es referencial. '}Fuente: {p.url ? <a href={p.url} target="_blank" rel="noreferrer">Todo Gamarra</a> : 'Todo Gamarra'}.</p>}
    <div className="row">
      {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">WhatsApp</a>}
      {/^[\w.]{1,30}$/.test(ig) && <a href={`https://www.instagram.com/${ig}/`} target="_blank" rel="noreferrer">Instagram</a>}
      {p.website && <a href={p.website} target="_blank" rel="noreferrer">Web</a>}
      <a href={mapsHref} target="_blank" rel="noreferrer">Buscar en Google Maps</a>
    </div>
    <div className="row">
      <button className="text-link" onClick={edit}>Editar</button><button className="text-link" onClick={deletePoint}>Eliminar</button>
    </div>
  </div>
}

function useSubmit(fn) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  return { error, setError, busy, submit: async v => { setBusy(true); setError(''); try { await fn(v) } catch (e) { setError(e.message); setBusy(false) } } }
}

function BuildingForm({ b, onClose, onSave }) {
  const [d, set] = useState({ name: b.name, floors: b.floors, basements: b.basements }), { error, busy, submit } = useSubmit(onSave)
  return <form className="fields" onSubmit={e => { e.preventDefault(); submit({ ...d, floors: +d.floors, basements: +d.basements }) }}>
    <label>Nombre de la galería<input autoFocus maxLength={80} value={d.name} onChange={e => set({ ...d, name: e.target.value })} /></label>
    <div className="two-cols">
      <label>Pisos<input type="number" required min={1} max={40} value={d.floors} onChange={e => set({ ...d, floors: e.target.value })} /></label>
      <label>Sótanos<input type="number" required min={0} max={5} value={d.basements} onChange={e => set({ ...d, basements: e.target.value })} /></label>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="row"><button className="btn-primary" disabled={busy}>Guardar</button><button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button></div>
  </form>
}

function PointForm({ f, set, b, onFloorChange, onClose, onSave }) {
  const { error, setError, busy, submit } = useSubmit(onSave)
  const field = k => ({ value: f[k], onChange: e => set({ ...f, [k]: e.target.value }) })
  const levels = floorsOf(b).reverse()
  return <form className="editor" onSubmit={e => { e.preventDefault(); if (!f.name.trim()) return setError('Escribe el nombre del point.'); const { isNew, ...p } = f; submit(p) }}>
    <div className="section head"><h2>{f.isNew ? 'Nuevo point' : 'Editar point'}</h2><p className="muted">{buildingName(b)}. {f.floor == null ? 'Elige el piso y luego tócalo en el mapa.' : 'Toca el piso en el mapa para ubicarlo.'}</p></div>
    <div className="section fields scroll">
      <label>Nombre<input autoFocus maxLength={80} {...field('name')} /></label>
      <fieldset><legend>Rubros</legend><div className="chips">{CATEGORIES.map(([id, n]) => <button type="button" key={id} aria-pressed={f.categories.includes(id)} onClick={() => set({ ...f, categories: f.categories.includes(id) ? f.categories.filter(r => r !== id) : [...f.categories, id] })}>{n}</button>)}</div></fieldset>
      <div className="two-cols">
        <label>Piso<select value={f.floor ?? ''} onChange={e => onFloorChange(e.target.value === '' ? null : +e.target.value)}><option value="">Por confirmar</option>{f.floor != null && !levels.includes(f.floor) && <option value={f.floor}>{floorLabel(f.floor)}</option>}{levels.map(n => <option key={n} value={n}>{floorLabel(n)}</option>)}</select></label>
        <label>Tienda o stand<input maxLength={30} {...field('stand')} /></label>
      </div>
      <PurchaseFields f={f} set={set} />
      <label>WhatsApp o teléfono<input type="tel" maxLength={30} {...field('phone')} /></label>
      <label>Instagram<input maxLength={60} placeholder="@marca" {...field('instagram')} /></label>
      <label>Nota<textarea rows={3} maxLength={600} {...field('note')} /></label>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <div className="section foot row"><button className="btn-primary" disabled={busy}>Guardar point</button><button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button></div>
  </form>
}
