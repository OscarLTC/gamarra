import { shortDate } from './data.js'
import { wholesaleText, retailText } from './purchase.js'

export const PurchaseInfo = ({ p }) => (p.purchaseDate ? <div className="purchase">
  {p.wholesale && <p>{wholesaleText(p)}</p>}{p.retail && <p>{retailText(p)}</p>}{p.hours && <p>{p.hours}</p>}
  <p className="muted">Dato del {shortDate(p.purchaseDate)}</p>
</div> : null)

/** Purchase fields, the same in the editor and in walk mode. */
export function PurchaseFields({ f, set }) {
  const field = k => ({ value: f[k] ?? '', onChange: e => set({ ...f, [k]: e.target.value }) })
  const priceInput = { type: 'number', inputMode: 'decimal', min: 0.1, max: 99999, step: 'any' }
  return <>
    <fieldset><legend>Vende</legend><div className="chips">
      {[['wholesale', 'Por mayor'], ['retail', 'Por menor']].map(([k, t]) => <button type="button" key={k} aria-pressed={!!f[k]} onClick={() => set({ ...f, [k]: !f[k] })}>{t}</button>)}
    </div></fieldset>
    {f.wholesale && <div className="two-cols">
      <label>Por mayor desde (S/)<input {...priceInput} {...field('wholesalePrice')} /></label>
      <label>Mínimo de unidades<input type="number" inputMode="numeric" min={1} max={99999} step={1} {...field('minUnits')} /></label>
    </div>}
    {f.retail && <div className="two-cols"><label>Por menor desde (S/)<input {...priceInput} {...field('retailPrice')} /></label></div>}
    <label>Horario<input maxLength={60} placeholder="Lun. a sáb., 10 a 7" {...field('hours')} /></label>
  </>
}
