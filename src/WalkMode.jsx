import { useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORIES, categoryName } from './categories.js'
import { byName, resolveBuildings, today, norm, newId, shrinkPhoto } from './data.js'
import { PhotoCredit, Thumbnail, GalleryThumbnail, coverUrl } from './photos.jsx'
import { freeSpot } from './geo.js'
import { withPurchase, cleanPurchase, purchaseSummary } from './purchase.js'
import { PurchaseFields } from './PurchaseInfo.jsx'
import * as queue from './syncQueue.js'

const memory = { read: k => { try { return JSON.parse(localStorage.getItem('walk-' + k)) } catch { return null } }, write: (k, v) => { try { localStorage.setItem('walk-' + k, JSON.stringify(v)) } catch { /* storage blocked */ } } }
const floorName = n => (n < 0 ? `Sótano ${-n}` : `Piso ${n}`)
const emptyForm = (categories = []) => ({ id: null, name: '', stand: '', categories, note: '', phone: '', instagram: '' })

export default function WalkMode() {
  const [city, setCity] = useState(null), [data, setData] = useState(null), [error, setError] = useState('')
  const [, redraw] = useState(0)
  const [selected, setSelected] = useState(() => location.hash.match(/^#recorrido-(\d+)$/)?.[1] || null)
  const [floor, setFloor] = useState(1)

  useEffect(() => {
    let alive = true
    // Whatever was uploaded becomes part of the base data.
    const unsubscribe = queue.listen(e => {
      if (!e) return redraw(n => n + 1)
      if (e.type === 'cover') setData(d => d && { ...d, covers: { ...d.covers, [e.id]: e.photo }, credits: { ...d.credits, [`cover-${e.id}`]: e.credit } })
      else if (e.type !== 'photo') setData(d => d && { ...d, points: [...d.points.filter(p => p.id !== e.id), ...(e.type === 'point' ? [e.data] : [])] })
    })
    queue.openQueue().then(() => Promise.all([queue.fetchCached('/city.json'), queue.fetchCached('/api/data')])).then(([c, d]) => { if (alive) { setCity(c); setData(d); queue.upload() } }).catch(e => alive && setError(e.message))
    return () => { alive = false; unsubscribe() }
  }, [])

  const queued = queue.pendingList()
  const points = data ? queue.applyPending(data.points) : []
  const buildings = useMemo(() => resolveBuildings(city, data?.buildings || {}, points, data?.covers), [city, data, queued.length])
  const b = selected && buildings.get(selected)
  const choose = (id, n) => { setSelected(id); setFloor(n ?? 1); history.replaceState(null, '', id ? `#recorrido-${id}` : '#recorrido'); document.querySelector('.walk').scrollTop = 0 }
  useEffect(() => { if (b) memory.write('last', { id: selected, floor }) }, [b?.id, floor])

  const pendingCount = queued.length
  const statusText = queue.status.error ? queue.status.error : pendingCount ? `${pendingCount} por subir` : 'Todo guardado'
  return <div className="walk">
    <div className="bar">
      {b ? <button className="go-back" onClick={() => choose(null)}>← Galerías</button> : <a className="go-back" href="#mapa">← Mapa 3D</a>}
      {data && <button className={'sync' + (pendingCount ? ' pending' : '')} onClick={() => queue.upload()}>{statusText}</button>}
    </div>
    {!queue.status.persisted && <p className="alert">Este navegador no deja guardar en el celular. No cierres la página hasta que diga «Todo guardado».</p>}
    {error ? <><h1>Recorrido</h1><p className="error">{error}</p><button className="btn-primary" onClick={() => location.reload()}>Reintentar</button></>
      : !data ? <p className="muted">Cargando galerías…</p>
      : b ? <FloorEditor key={selected} {...{ b, floor, setFloor }} credit={data.credits?.[`cover-${selected}`]} pendingCover={queued.find(e => e.k === 'cover:' + selected)} outline={city.buildings.find(e => e.id === selected).g} stores={points.filter(p => p.building === selected)} />
      : <GalleryList {...{ buildings, points, choose }} />}
  </div>
}

function GalleryList({ buildings, points, choose }) {
  const [q, setQ] = useState(''), last = memory.read('last'), u = last && buildings.get(last.id)
  const countByBuilding = new Map()
  for (const p of points) { const c = countByBuilding.get(p.building) || { n: 0, v: 0 }; c.n++; if (p.verifiedOn) c.v++; countByBuilding.set(p.building, c) }
  const a = [...buildings.values()].filter(b => b.isGallery && b.name && norm(`${b.name} ${b.address || b.street}`).includes(norm(q.trim()))).sort((x, y) => (countByBuilding.get(y.id)?.n || 0) - (countByBuilding.get(x.id)?.n || 0) || byName(x, y))
  return <>
    <h1>Recorrido</h1>
    {u && !q && <button className="btn-primary resume" onClick={() => choose(u.id, last.floor)}>Seguir en {u.name}, {floorName(last.floor).toLowerCase()}</button>}
    <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="¿En qué galería estás?" aria-label="Buscar galería" />
    <div className="list">{a.map(b => {
      const c = countByBuilding.get(b.id)
      return <button key={b.id} className={b.cover ? 'with-thumb' : ''} onClick={() => choose(b.id)}><GalleryThumbnail b={b} /><b>{b.name}</b>{c && <em>{c.v} de {c.n}</em>}<span>{b.address || b.street}</span></button>
    })}</div>
    {!a.length && <p className="muted">No está en la lista. Ponle nombre a su edificio desde el mapa 3D, con «Corregir», y aparecerá aquí.</p>}
  </>
}

/** Gallery facade. If the photo is not uploaded yet, shows the one saved on the phone. */
function GalleryCover({ b, pendingCover }) {
  const [local, setLocal] = useState(''), [problem, setProblem] = useState('')
  useEffect(() => {
    if (!pendingCover) return setLocal('')
    const u = URL.createObjectURL(new Blob([pendingCover.data], { type: 'image/jpeg' }))
    setLocal(u)
    return () => URL.revokeObjectURL(u)
  }, [pendingCover?.v])
  const src = local || (b.cover ? coverUrl(b) : '')
  const choose = async e => {
    const a = e.target.files[0]
    e.target.value = ''
    if (!a) return
    try { const f = await shrinkPhoto(a); setProblem(''); await queue.enqueue('cover', b.id, f) } catch { setProblem('No se pudo leer esa foto. Toma otra.') }
  }
  return <div className="cover-box">
    {src && <img className="cover" src={src} alt={`Fachada de ${b.name}`} />}
    <label className="camera">{src ? 'Cambiar fachada' : 'Tomar foto de la fachada'}<input type="file" accept="image/*" capture="environment" aria-label="Foto de la fachada" onChange={choose} /></label>
    {problem && <p className="error" role="alert">{problem}</p>}
  </div>
}

function FloorEditor({ b, floor, setFloor, outline, stores, pendingCover, credit }) {
  const [f, setF] = useState(() => { const g = memory.read('draft'); return g?.building === b.id ? { ...emptyForm(), ...g.f } : emptyForm() })
  const [photo, setPhoto] = useState(null), [preview, setPreview] = useState(''), [notice, setNotice] = useState(null), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false)
  const nameInput = useRef(), cameraInput = useRef(), topRef = useRef()
  useEffect(() => { memory.write('draft', { building: b.id, f }) }, [f])
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), notice.undo ? 8000 : 2500); return () => clearTimeout(t) }, [notice])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const here = stores.filter(p => p.floor === floor).sort((x, y) => (parseInt(x.stand) || 1e6) - (parseInt(y.stand) || 1e6) || byName(x, y))
  const unplaced = stores.filter(p => p.floor == null).sort(byName)
  const n = norm(f.name.trim())
  const similar = n.length > 1 && !f.id ? stores.filter(p => norm(p.name).includes(n)).slice(0, 4) : []
  const last = parseInt(memory.read('stand')?.[b.id + ':' + floor]), suggested = last ? String(last + 1) : ''

  const changeFloor = d => { let x = floor + d; if (x === 0) x += d; if (x >= -5 && x <= 40) { setFloor(x); setProblem('') } }
  const resetForm = r => { setF(emptyForm(r)); setPhoto(null); setPreview(''); setProblem(''); if (cameraInput.current) cameraInput.current.value = '' }
  const edit = p => { resetForm(); setF({ id: p.id, name: p.name, stand: p.stand, categories: p.categories, note: p.note, phone: p.phone, instagram: p.instagram, ...cleanPurchase(p) }); topRef.current.scrollIntoView({ block: 'start' }) }
  const undo = previous => () => { queue.enqueue('point', previous.id, previous); setNotice(null) }
  const locate = p => {
    // If it changes floor, or is new, find it a free spot in the outline.
    if (p.floor === floor && p.x != null) return {}
    return { ...freeSpot(outline, here), approximate: true }
  }
  const confirmStore = p => {
    const { probable, ...q } = p
    queue.enqueue('point', p.id, { ...q, ...locate(p), floor, verifiedOn: today() })
    setNotice({ t: `${p.name}, confirmada en ${floorName(floor).toLowerCase()}`, undo: undo(p) })
  }
  const removeStore = p => { queue.enqueue('delete', p.id); resetForm(); setNotice({ t: `Quitaste ${p.name}`, undo: undo(p) }) }

  const pickPhoto = async e => {
    const a = e.target.files[0]
    if (!a) return
    try { const buf = await shrinkPhoto(a); setPhoto(buf); setPreview(URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }))); setProblem('') }
    catch { setProblem('No se pudo leer esa foto. Toma otra.') }
  }
  const save = async e => {
    e.preventDefault()
    if (!f.name.trim()) { setProblem('Escribe el nombre de la marca.'); nameInput.current.focus(); return }
    setBusy(true)
    const previous = stores.find(p => p.id === f.id), id = f.id || newId()
    const { id: _, ...data } = f, { probable, ...base } = previous || { building: b.id, phone: '', instagram: '', floor: null }
    const p = withPurchase({ ...base, wholesale: false, retail: false, ...data, ...locate(base), id, name: f.name.trim(), stand: f.stand.trim(), categories: f.categories, note: f.note.trim(), phone: f.phone.trim(), instagram: f.instagram.trim(), hours: f.hours ?? '', floor, verifiedOn: today(), ...(photo ? { photo: Date.now() } : {}) }, previous, today())
    if (photo) await queue.enqueue('photo', id, photo)
    await queue.enqueue('point', id, p)
    if (parseInt(p.stand)) memory.write('stand', { ...memory.read('stand'), [b.id + ':' + floor]: p.stand })
    setBusy(false)
    resetForm(previous ? [] : f.categories) // neighboring stores usually sell the same
    setNotice({ t: `${p.name} guardada` })
    if (!previous) nameInput.current.focus()
  }

  return <>
    <h1 ref={topRef}>{b.name}</h1>
    <GalleryCover b={b} pendingCover={pendingCover} />
    {b.cover > 0 && !pendingCover && <PhotoCredit c={credit} />}
    <div className="elevator">
      <button onClick={() => changeFloor(-1)} aria-label="Bajar un piso">−</button>
      <div aria-live="polite"><strong>{floorName(floor)}</strong><span>{here.length ? `${here.filter(p => p.verifiedOn).length} de ${here.length} verificadas` : 'Sin marcas todavía'}</span></div>
      <button onClick={() => changeFloor(1)} aria-label="Subir un piso">+</button>
    </div>
    <form className="store-form" onSubmit={save}>
      <input ref={nameInput} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} maxLength={80} placeholder="Nombre de la marca" aria-label="Nombre de la marca" autoComplete="off" autoCapitalize="words" enterKeyHint="next" />
      {similar.length > 0 && <div className="similar"><span className="muted">¿Es una de estas?</span>{similar.map(p => <button type="button" key={p.id} onClick={() => edit(p)}>{p.name}<small>{p.floor == null ? 'sin piso' : floorName(p.floor)}</small></button>)}</div>}
      <div className="two-cols">
        <input value={f.stand} onChange={e => setF({ ...f, stand: e.target.value })} maxLength={30} inputMode="text" placeholder="N.º de tienda" aria-label="Número de tienda" autoComplete="off" />
        <label className={'camera' + (preview ? ' has-photo' : '')}>{preview ? <><img src={preview} alt="" />Otra foto</> : 'Tomar foto'}<input ref={cameraInput} type="file" accept="image/*" capture="environment" onChange={pickPhoto} /></label>
      </div>
      {suggested && !f.stand && !f.id && <button type="button" className="text-link suggestion" onClick={() => setF({ ...f, stand: suggested })}>Usar {suggested}, la que sigue</button>}
      <div className="chips" role="group" aria-label="Rubros">{CATEGORIES.map(([id, t]) => <button type="button" key={id} aria-pressed={f.categories.includes(id)} onClick={() => setF({ ...f, categories: f.categories.includes(id) ? f.categories.filter(r => r !== id) : [...f.categories, id] })}>{t}</button>)}</div>
      <details className="more" key={f.id || 'new'} open={!!cleanPurchase(f).purchaseDate || undefined}><summary>Precio, horario y contacto</summary><div className="fields">
        <PurchaseFields f={f} set={setF} />
        <label>WhatsApp<input type="tel" maxLength={30} value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></label>
        <label>Instagram<input maxLength={60} placeholder="@marca" autoCapitalize="none" value={f.instagram} onChange={e => setF({ ...f, instagram: e.target.value })} /></label>
      </div></details>
      {f.id && <input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} maxLength={600} placeholder="Nota" aria-label="Nota" />}
      {problem && <p className="error" role="alert">{problem}</p>}
      <button className="btn-primary" disabled={busy}>{f.id ? `Guardar en ${floorName(floor).toLowerCase()}` : 'Guardar y seguir'}</button>
      {f.id && <div className="row"><button type="button" className="text-link" onClick={() => resetForm()}>Cancelar</button><button type="button" className="text-link" onClick={() => removeStore(stores.find(p => p.id === f.id))}>Ya no existe, quitar</button></div>}
    </form>
    {here.length > 0 && <section><h2>En este piso</h2><ul>{here.map(p => <StoreRow key={p.id} p={p} onOpen={() => edit(p)} buttonLabel={!p.verifiedOn && 'Confirmar'} onAction={() => confirmStore(p)} />)}</ul></section>}
    {unplaced.length > 0 && <section><h2>Sin piso conocido</h2><p className="muted">Si ves una de estas aquí, tócala para dejarla en {floorName(floor).toLowerCase()}.</p><ul>{unplaced.map(p => <StoreRow key={p.id} p={p} onOpen={() => edit(p)} buttonLabel="Está aquí" onAction={() => confirmStore(p)} />)}</ul></section>}
    {notice && <div className="notice" role="status">{notice.t}{notice.undo && <button onClick={notice.undo}>Deshacer</button>}</div>}
  </>
}

const StoreRow = ({ p, onOpen, buttonLabel, onAction }) => <li>
  <button className={'store' + (p.photo || p.logo ? ' with-thumb' : '')} onClick={onOpen}><Thumbnail p={p} /><b>{p.name}</b><span>{[p.stand && `Tienda ${p.stand}`, p.probable && 'piso probable', p.categories.map(r => categoryName[r] || r).join(', ')].filter(Boolean).join(' · ')}</span>{purchaseSummary(p) && <span>{purchaseSummary(p)}</span>}</button>
  {buttonLabel ? <button className="confirm" onClick={onAction} aria-label={`${buttonLabel}: ${p.name}`}>{buttonLabel}</button> : <span className="ok">Verificada</span>}
</li>
