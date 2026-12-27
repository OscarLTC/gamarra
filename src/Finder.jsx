// Public app: what are you looking for -> which stores sell it -> how to get there.
import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { IS_PUBLIC, resolveBuildings, shortDate, request } from './data.js'
import { HOME_CATEGORIES, inBuilding, inCategory, searchStores } from './search.js'
import { buildingName, googleMapsUrl, instagramUrl, stepsTo, whatsappUrl, whereInside } from './directions.js'
import { PhotoCredit, storeImage } from './photos.jsx'
import { PurchaseInfo } from './PurchaseInfo.jsx'
import { categoryName } from './categories.js'
import { readSaved, writeSaved } from './savedStores.js'
import SavedList from './SavedList.jsx'

const StoreMap = lazy(() => import('./StoreMap.jsx'))

/** '#lista/type/value/building', '#tienda-ID', '#ver-ID', '#guardadas' or home. Hashes stay in Spanish: people see and share them. */
function parseRoute() {
  const hash = location.hash.slice(1), store = hash.match(/^(tienda|point|ver)-([\w-]+)$/)
  if (store) return { page: store[1] === 'ver' ? 'map' : 'store', id: store[2] }
  if (hash === 'guardadas') return { page: 'saved' }
  const [page, kind, value = '', building = ''] = hash.split('/')
  if (page === 'lista' && ['c', 'q', 'g'].includes(kind) && value) {
    try { return { page: 'list', kind, value: decodeURIComponent(value), building } } catch { /* malformed link: go home */ }
  }
  return { page: 'home' }
}
const listHash = (kind, value, building) => `#lista/${kind}/${encodeURIComponent(value)}${building ? '/' + building : ''}`
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`

export default function Finder() {
  const [data, setData] = useState(null), [error, setError] = useState('')
  const [route, setRoute] = useState(parseRoute)
  const [saved, setSaved] = useState(readSaved)
  const scroller = useRef(), scrollByHash = useRef(new Map()), visited = useRef(0)

  useEffect(() => {
    Promise.all([request('/city.json'), request('/api/data')])
      .then(([city, d]) => setData({ city, stores: d.points, credits: d.credits || {}, buildings: resolveBuildings(city, d.buildings, d.points, d.covers) }))
      .catch(e => setError(e.message))
  }, [])
  useEffect(() => {
    const update = () => { visited.current++; setRoute(parseRoute()) }
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  useEffect(() => writeSaved(saved), [saved])
  // Going back to a list returns to where it was scrolled; a new page starts at the top.
  const place = route.page === 'list' && route.kind === 'q' ? 'search' : location.hash
  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = scrollByHash.current.get(place) || 0 }, [place, !!data])

  const back = () => { if (visited.current > 0) history.back(); else location.hash = '' }
  const type = text => {
    scrollByHash.current.delete('search')
    if (!text) { history.replaceState(null, '', location.pathname + location.search); return setRoute(parseRoute()) }
    // The first letter opens a new page; the next ones update it, so "back" leaves the search in one step.
    if (route.page === 'list' && route.kind === 'q') { history.replaceState(null, '', listHash('q', text)); setRoute(parseRoute()) } else location.hash = listHash('q', text)
  }
  const isSaved = id => saved.some(x => x.id === id)
  const toggleSaved = id => setSaved(isSaved(id) ? saved.filter(x => x.id !== id) : [...saved, { id }])

  if (error) return <div className="finder"><div className="page"><h1>Gamarra</h1><p>No se pudo cargar. Revisa tu conexión.</p><button className="action primary" onClick={() => location.reload()}>Reintentar</button></div></div>
  const store = data && (route.page === 'store' || route.page === 'map') && data.stores.find(s => s.id === route.id)
  const building = store && data.buildings.get(store.building)
  if (store && route.page === 'map') return <Suspense fallback={<div className="finder"><p className="page muted">Abriendo el mapa…</p></div>}><StoreMap {...{ data, store, building, back }} /></Suspense>
  const query = route.page === 'list' && route.kind === 'q' ? route.value : ''
  const savedCount = data ? saved.filter(x => data.stores.some(s => s.id === x.id)).length : 0

  return <div className="finder" ref={scroller} onScroll={e => scrollByHash.current.set(place, e.currentTarget.scrollTop)}>
    <div className="page">
      <div className="topbar">
        {route.page === 'home' ? <span className="brand">Gamarra</span> : <button className="back" onClick={query ? () => { history.replaceState(null, '', location.pathname); setRoute({ page: 'home' }) } : back}>← {query ? 'Inicio' : 'Volver'}</button>}
        {savedCount > 0 && route.page !== 'saved' && <a className="saved-link" href="#guardadas">Mi lista <b>{savedCount}</b></a>}
      </div>
      {route.page === 'saved' ? data && <SavedList {...{ data, saved, setSaved }} />
        : store ? <StorePage {...{ data, store, building }} saved={isSaved(store.id)} toggle={() => toggleSaved(store.id)} />
        : (route.page === 'store' || route.page === 'map') && data ? <><h1>Esa tienda ya no está</h1><a className="action primary" href="#">Buscar otra</a></>
        : <>
          {(route.page === 'home' || query) && <>
            {!query && <h1 className="question">¿Qué buscas en Gamarra?</h1>}
            <input key="search" type="search" className="search" value={query} onChange={e => type(e.target.value)} placeholder="Prenda, marca o galería" aria-label="¿Qué buscas en Gamarra?" autoComplete="off" enterKeyHint="search" onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
          </>}
          {!data ? <p className="muted">Cargando tiendas…</p> : route.page === 'home' ? <Categories data={data} /> : <Results data={data} route={route} />}
        </>}
    </div>
  </div>
}

function Categories({ data }) {
  const cards = useMemo(() => {
    const all = HOME_CATEGORIES.map(([id, label]) => ({ id, label, stores: inCategory(data.stores, id), logos: [] })), shown = new Set()
    // Each brand appears once on the screen; small categories pick first so none is left empty.
    for (const card of [...all].sort((a, b) => a.stores.length - b.stores.length)) for (const s of card.stores) {
      if (s.logo && !shown.has(s.logo) && card.logos.length < 3) { shown.add(s.logo); card.logos.push(s) }
    }
    return all
  }, [data])
  return <>
    <div className="categories">{cards.map(c => <a key={c.id} href={listHash('c', c.id)}>
      <b>{c.label}</b><span>{count(c.stores.length, 'tienda', 'tiendas')}</span>
      <div className="logos">{c.logos.map(s => <img key={s.logo} src={storeImage({ logo: s.logo })} alt="" />)}</div>
    </a>)}</div>
    <p className="muted">Te decimos en qué galería, piso y número de tienda está.</p>
    {!IS_PUBLIC && <p><a className="link" href="#mapa">Editar tiendas en el mapa</a></p>}
  </>
}

function Results({ data, route }) {
  const { kind, value, building } = route
  const found = useMemo(() => (kind === 'c' ? { stores: inCategory(data.stores, value), exact: true } : kind === 'g' ? { stores: inBuilding(data.stores, value), exact: true } : searchStores(data.stores, data.buildings, value)), [data, kind, value])
  const byBuilding = useMemo(() => {
    const totals = new Map()
    for (const s of found.stores) totals.set(s.building, (totals.get(s.building) || 0) + 1)
    return [...totals].filter(([id, n]) => n > 1 && data.buildings.get(id).name).sort((a, b) => b[1] - a[1]).slice(0, 4)
  }, [found])
  const shown = building ? found.stores.filter(s => s.building === building) : found.stores
  const title = kind === 'c' ? categoryName[value] || 'Tiendas' : kind === 'g' ? buildingName(data.buildings.get(value)) : ''
  const go = id => { history.replaceState(null, '', listHash(kind, value, id)); dispatchEvent(new HashChangeEvent('hashchange')) }
  return <>
    {title && <h1>{title}</h1>}
    {!found.stores.length ? <><p>No encontramos «{value}».</p><p className="muted">Prueba con una prenda, como «jeans», o con el nombre de una galería.</p></> : <>
      <p className="muted">{found.exact ? count(shown.length, 'tienda', 'tiendas') : `Nada coincide del todo con «${value}». Esto es lo más parecido:`}</p>
      {kind !== 'g' && (byBuilding.length > 1 || building) && <div className="filters" role="group" aria-label="Filtrar por galería">
        <span className="muted">Donde hay más:</span>
        {byBuilding.map(([id, n]) => <button key={id} aria-pressed={building === id} onClick={() => go(building === id ? '' : id)}>{buildingName(data.buildings.get(id)).replace(/^Galer[ií]a /, '')} <small>{n}</small></button>)}
      </div>}
      <ul className="results">{shown.map(s => <li key={s.id}><a href={`#tienda-${s.id}`}>
        <div><b>{s.name}</b><span>{buildingName(data.buildings.get(s.building))}</span><span className={s.floor == null ? 'muted' : 'floor'}>{whereInside(s)}</span></div>
        {storeImage(s) && <img className={s.photo ? 'photo' : ''} src={storeImage(s)} alt="" loading="lazy" />}
      </a></li>)}</ul>
    </>}
  </>
}

function StorePage({ data, store, building, saved, toggle }) {
  const whatsapp = whatsappUrl(store.phone), instagram = instagramUrl(store.instagram), neighbours = data.stores.filter(s => s.building === store.building).length
  const sells = store.categories.filter(r => r !== 'ropa').map(r => categoryName[r] || r)
  return <>
    {store.photo ? <><img className="hero" src={storeImage(store)} alt={`Tienda ${store.name}`} /><PhotoCredit c={data.credits[store.id]} /></> : store.logo && <img className="logo-big" src={storeImage(store)} alt={`Logo de ${store.name}`} />}
    <div><h1>{store.name}</h1>{sells.length > 0 && <p className="muted">{sells.join(', ')}</p>}</div>
    <section className="directions"><h2>Cómo llegar</h2><ol>{stepsTo(store, building).map(step => <li key={step}>{step}</li>)}</ol></section>
    <div className="actions">
      <a className="action primary" href={`#ver-${store.id}`}>Ver en el mapa</a>
      <a className="action" href={googleMapsUrl(store, building)} target="_blank" rel="noreferrer">Ir con Google Maps</a>
      {whatsapp && <a className="action" href={whatsapp} target="_blank" rel="noreferrer">Escribir por WhatsApp</a>}
      <button className="action" aria-pressed={saved} onClick={toggle}>{saved ? 'Quitar de mi lista' : 'Guardar en mi lista'}</button>
    </div>
    <PurchaseInfo p={store} />
    <div className="links">
      {instagram && <a className="link" href={instagram} target="_blank" rel="noreferrer">Instagram</a>}
      {store.website && <a className="link" href={store.website} target="_blank" rel="noreferrer">Página web</a>}
      {building.name && neighbours > 1 && <a className="link" href={listHash('g', building.id)}>Ver las {neighbours} tiendas de {building.name}</a>}
      {!IS_PUBLIC && <a className="link" href={`#point-${store.id}`}>Editar</a>}
    </div>
    <p className="muted small">{store.verifiedOn ? `Ubicación verificada en persona el ${shortDate(store.verifiedOn)}.` : <>Ubicación según {store.source === 'osm' ? <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> : store.url ? <a href={store.url} target="_blank" rel="noreferrer">Todo Gamarra</a> : 'una foto de la fachada'}. Puede haber cambiado: confírmala antes de ir.</>}</p>
  </>
}
