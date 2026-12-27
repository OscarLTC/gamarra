import { floorLabel } from './data.js'
import { formatMeters } from './geo.js'
import { purchaseSummary } from './purchase.js'
import { Thumbnail } from './photos.jsx'

const place = p => [p.floor == null ? 'Pregunta el piso' : floorLabel(p.floor), p.stand && `Tienda ${p.stand}`].filter(Boolean).join(', ')
const minutes = m => Math.max(1, Math.round(m / 60)) // 60 m per minute: walking in Gamarra is slow

/** The route as a message, for WhatsApp. */
export function routeText(r, describeBuilding, visited) {
  const t = ['*Mi ruta en Gamarra*']
  r.stops.forEach((s, i) => {
    const e = describeBuilding(s.building)
    t.push('', `*${i + 1}. ${e.name}*${e.address ? `\n${e.address}` : ''}`)
    for (const p of s.stores) t.push(`${visited.has(p.id) ? '✓' : '-'} ${p.name}: ${place(p)}${purchaseSummary(p) ? `. ${purchaseSummary(p)}` : ''}${p.phone ? `. ${p.phone}` : ''}`)
  })
  return t.join('\n').replace(/\u00a0/g, ' ')
}

export default function RoutePanel({ r, visited, describeBuilding, start, onToggle, onRemove, onClear, onOpen, pickStart, clearStart, goBack, notify }) {
  const total = r.stops.reduce((s, x) => s + x.stores.length, 0), visitedCount = r.stops.reduce((s, x) => s + x.stores.filter(p => visited.has(p.id)).length, 0)
  const message = () => routeText(r, describeBuilding, visited)
  // The clipboard needs https or localhost; over wifi the old method is used.
  const copyMessage = async () => {
    let ok = false
    try { await navigator.clipboard.writeText(message()); ok = true } catch {
      const t = document.createElement('textarea')
      t.value = message(); document.body.append(t); t.select(); ok = document.execCommand('copy'); t.remove()
    }
    notify(ok ? 'Ruta copiada' : 'No se pudo copiar')
  }
  return <>
    <div className="section head">
      <button className="go-back" onClick={goBack}>← Todo Gamarra</button>
      <h2>Mi ruta</h2>
      {total > 0 && <>
        <p>{total} {total === 1 ? 'tienda' : 'tiendas'} en {r.stops.length} {r.stops.length === 1 ? 'galería' : 'galerías'}{r.meters > 0 && <>. A pie son unos {formatMeters(r.meters)}, {minutes(r.meters)} min</>}.{visitedCount > 0 && <span className="verified"> Ya visitaste {visitedCount}.</span>}</p>
        <p className="muted">{start ? (start.gps ? 'Empieza donde estás.' : 'Empieza en el punto que elegiste.') : 'Empieza en la galería que hace el camino más corto.'} <button className="text-link" onClick={pickStart}>{start ? 'Cambiar inicio' : 'Elegir inicio'}</button>{start && <> <button className="text-link spaced" onClick={clearStart}>Quitar inicio</button></>}</p>
      </>}
    </div>
    {!total ? <div className="section"><p className="muted">Abre una tienda y toca «Agregar a mi ruta». Aquí verás en qué orden visitarlas, por galería y piso.</p><button className="btn-primary" onClick={goBack}>Buscar tiendas</button></div> : <>
      <ol className="route">{r.stops.map((s, i) => { const e = describeBuilding(s.building); return <li key={s.building}>
        <h3><b>{i + 1}</b><span>{e.name}<small>{[e.address, s.leg > 0 && `a ${formatMeters(s.leg)}`].filter(Boolean).join(' · ')}</small></span></h3>
        <ul>{s.stores.map(p => <li key={p.id} className={visited.has(p.id) ? 'visited' : ''}>
          <input type="checkbox" checked={visited.has(p.id)} onChange={() => onToggle(p.id)} aria-label={`Ya visité ${p.name}`} />
          <button className={'store' + (p.photo || p.logo ? ' with-thumb' : '')} onClick={() => onOpen(p)}><Thumbnail p={p} /><b>{p.name}</b><span>{place(p)}</span>{purchaseSummary(p) && <span>{purchaseSummary(p)}</span>}</button>
          <button className="text-link" onClick={() => onRemove(p)} aria-label={`Quitar ${p.name} de la ruta`}>Quitar</button>
        </li>)}</ul>
      </li> })}</ol>
      <div className="section foot row">
        <a className="btn-primary btn-link" href={`https://wa.me/?text=${encodeURIComponent(message())}`} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>
        <button className="text-link" onClick={copyMessage}>Copiar</button><button className="text-link" onClick={onClear}>Vaciar</button>
      </div>
    </>}
  </>
}
