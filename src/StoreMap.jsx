// 3D view of a single store: inside its building, or the building within Gamarra.
import { useEffect, useRef, useState } from 'react'
import { CityScene } from './cityScene.js'
import { buildingName, whereInside } from './directions.js'

export default function StoreMap({ data, store, building, back }) {
  const canvas = useRef(), labels = useRef(), panel = useRef(), scene = useRef()
  const [inside, setInside] = useState(store.floor != null), [failed, setFailed] = useState(false)

  useEffect(() => {
    const ignore = () => {}
    const events = { building: id => id === store.building && setInside(true), floor: ignore, point: ignore, place: ignore, walk: ignore, drag: ignore }
    let observer
    document.fonts.load('500 16px "Archivo Variable"').catch(ignore) // street names are drawn with this font
    try { scene.current = new CityScene(canvas.current, labels.current, data.city, events) } catch (e) { console.error(e); setFailed(true); return }
    const measure = () => scene.current?.setCovered(0, innerHeight - panel.current.getBoundingClientRect().top)
    observer = new ResizeObserver(measure)
    observer.observe(panel.current)
    measure()
    return () => { observer.disconnect(); scene.current?.dispose(); scene.current = null }
  }, [])
  useEffect(() => {
    // `category` makes the camera frame only the buildings with a matching store: here, this one.
    scene.current?.setState({ buildings: data.buildings, points: data.stores, matching: new Set([store.id]), selected: inside ? store.building : null, floor: inside ? store.floor : null, active: store.id, draft: null, viewer: null, streetView: false, picking: false, route: null, category: 'store', noHeader: true })
  }, [inside])

  return <div className="store-map">
    <div className="canvas-box" ref={canvas} /><div className="label-layer" ref={labels} />
    <button className="action map-back" onClick={back}>← Volver</button>
    <div className="map-panel" ref={panel}>
      <div><b>{store.name}</b><span>{buildingName(building)}</span><span className="floor">{whereInside(store)}</span></div>
      {failed ? <p>Tu navegador no pudo abrir el mapa 3D.</p> : <div className="switch" role="group" aria-label="Qué ver">
        <button aria-pressed={inside} onClick={() => setInside(true)}>Dentro de la galería</button>
        <button aria-pressed={!inside} onClick={() => setInside(false)}>Dónde queda</button>
      </div>}
      {inside && store.approximate && <p className="muted small">El punto dentro del piso es referencial. Guíate por el número de tienda.</p>}
    </div>
    <a className="osm" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
  </div>
}
