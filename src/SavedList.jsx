// Stores the person saved, grouped by building in a short walking order.
import { useMemo } from 'react'
import { buildRoute, buildNetwork } from './route.js'
import { routeText } from './RoutePanel.jsx'
import { buildingName, whereInside } from './directions.js'
import { formatMeters } from './geo.js'

export default function SavedList({ data, saved, setSaved }) {
  const done = new Set(saved.filter(x => x.done).map(x => x.id)), ids = saved.map(x => x.id).join()
  const plan = useMemo(() => {
    const keep = new Set(saved.map(x => x.id))
    return buildRoute(data.stores.filter(s => keep.has(s.id)), new Map(data.city.buildings.map(e => [e.id, e.g])), buildNetwork(data.city.streets), null)
  }, [data, ids])
  const nameOf = id => { const b = data.buildings.get(id); return { name: buildingName(b), address: b.name ? b.address || b.street : '' } }
  const toggleDone = id => setSaved(saved.map(x => (x.id === id ? { id, done: !x.done } : x)))
  if (!plan.stops.length) return <><h1>Mi lista</h1><p>Aún no guardas tiendas.</p><a className="action primary" href="#">Buscar tiendas</a></>
  return <>
    <h1>Mi lista</h1>
    <p className="muted">{plan.stops.length > 1 ? `En este orden caminas menos: unos ${formatMeters(plan.meters)} en total.` : 'Marca las que ya visitaste.'}</p>
    <ol className="stops">{plan.stops.map((stop, i) => { const b = nameOf(stop.building); return <li key={stop.building}>
      <h2>{i + 1}. {b.name}</h2>{b.address && <p className="muted">{b.address}</p>}
      <ul>{stop.stores.map(s => <li key={s.id} className={done.has(s.id) ? 'done' : ''}>
        <input type="checkbox" checked={done.has(s.id)} onChange={() => toggleDone(s.id)} aria-label={`Ya visité ${s.name}`} />
        <a href={`#tienda-${s.id}`}><b>{s.name}</b><span className="muted">{whereInside(s)}</span></a>
        <button className="link" onClick={() => setSaved(saved.filter(x => x.id !== s.id))} aria-label={`Quitar ${s.name}`}>Quitar</button>
      </li>)}</ul>
    </li> })}</ol>
    <a className="action primary" href={`https://wa.me/?text=${encodeURIComponent(routeText(plan, nameOf, done))}`} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>
  </>
}
