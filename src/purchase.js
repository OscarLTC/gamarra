// Purchase info of a store. Used by the page and by the local API (scripts/api.js).
const toNumber = (v, min, max) => { const n = Number(v); return v !== '' && v != null && Number.isFinite(n) && n >= min ? Math.min(max, n) : null }
const toPrice = v => { const n = toNumber(v, 0.1, 99999); return n && Math.round(n * 100) / 100 }
const FIELDS = ['wholesale', 'retail', 'minUnits', 'wholesalePrice', 'retailPrice', 'hours']

/** Keeps only what has a value and makes sense: without wholesale there is no minimum, for example. */
export function cleanPurchase(p) {
  const minUnits = p.wholesale === true && toNumber(p.minUnits, 1, 99999), pm = p.wholesale === true && toPrice(p.wholesalePrice), pr = p.retail === true && toPrice(p.retailPrice)
  const hours = String(p.hours ?? '').trim().slice(0, 60)
  const c = {
    ...(p.wholesale === true ? { wholesale: true } : {}), ...(p.retail === true ? { retail: true } : {}),
    ...(minUnits ? { minUnits: Math.round(minUnits) } : {}), ...(pm ? { wholesalePrice: pm } : {}), ...(pr ? { retailPrice: pr } : {}), ...(hours ? { hours } : {}),
  }
  return Object.keys(c).length && /^\d{4}-\d\d-\d\d$/.test(p.purchaseDate) ? { ...c, purchaseDate: p.purchaseDate } : c
}
/** Merges the point with its cleaned purchase info. If it changed, stores the date: an old price is worth less. */
export function withPurchase(p, previous, date) {
  const c = cleanPurchase(p), a = cleanPurchase(previous || {}), r = { ...p }
  for (const k of [...FIELDS, 'purchaseDate']) delete r[k]
  if (FIELDS.some(k => c[k] !== a[k])) c.purchaseDate = date
  return { ...r, ...cleanPurchase(c) }
}
export const formatSoles = n => `S/\u00a0${Number.isInteger(n) ? n : n.toFixed(2)}`
/** Price used to compare: the one for the chosen sale type, or the lowest available. */
export const lowestPrice = (p, saleType) => { const a = [saleType !== 'retail' && p.wholesalePrice, saleType !== 'wholesale' && p.retailPrice].filter(Boolean); return a.length ? Math.min(...a) : null }
export const wholesaleText = p => (p.wholesale ? ['Por mayor', p.wholesalePrice && `desde ${formatSoles(p.wholesalePrice)}`, p.minUnits && `mínimo ${p.minUnits} ${p.minUnits === 1 ? 'unidad' : 'unidades'}`].filter(Boolean).join(', ') : '')
export const retailText = p => (p.retail ? ['Por menor', p.retailPrice && `desde ${formatSoles(p.retailPrice)}`].filter(Boolean).join(', ') : '')
/** Short version, for lists. */
export const purchaseSummary = p => [
  p.wholesale && ['Por mayor', p.wholesalePrice && formatSoles(p.wholesalePrice), p.minUnits && `(mín.\u00a0${p.minUnits})`].filter(Boolean).join(' '),
  p.retail && ['Por menor', p.retailPrice && formatSoles(p.retailPrice)].filter(Boolean).join(' '),
].filter(Boolean).join(' · ')
