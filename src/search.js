// Store search: what people type -> stores, best located first.
import { norm } from './data.js'
import { categoryName } from './categories.js'

export const HOME_CATEGORIES = [['jeans', 'Jeans'], ['polos', 'Polos'], ['vestidos', 'Vestidos'], ['streetwear', 'Streetwear'], ['deportivo', 'Deportivo'], ['ninos', 'Niños y bebés']]

const STOPWORDS = new Set('a al con de del el en la las lo los para por que un una unos unas y o ropa tienda tiendas busco quiero comprar donde gamarra'.split(' '))
// Everyday words -> the category name stored in the data.
const SYNONYMS = {
  zapato: 'calzado', zapatilla: 'calzado', sandalia: 'calzado', bebe: 'ninos', nino: 'ninos', nina: 'ninos', buzo: 'deportivo', deporte: 'deportivo', leggin: 'deportivo',
  camiseta: 'polos', hoodie: 'poleras', chaqueta: 'casacas', tela: 'telas', dama: 'mujer', caballero: 'hombre', varon: 'hombre', urbano: 'streetwear', denim: 'jeans', pantalon: 'jeans', gorro: 'gorras',
}
const singular = w => (w.length > 4 ? w.replace(/es$|s$/, '') : w)
const stem = w => { const s = singular(w); return norm(SYNONYMS[w] || SYNONYMS[s] || SYNONYMS[w.replace(/s$/, '')] || s) }
const wordsOf = query => {
  const all = norm(query).split(/[^a-z0-9]+/).filter(Boolean), useful = all.filter(w => !STOPWORDS.has(w))
  return (useful.length ? useful : all).map(stem)
}

/** 0 = floor and stand known, 1 = only one of them, 2 = neither. */
export const locationRank = s => (s.floor != null && s.stand ? 0 : s.floor != null || s.stand ? 1 : 2)
const byUsefulness = (a, b) => locationRank(a) - locationRank(b) || !!(b.photo || b.logo) - !!(a.photo || a.logo) || a.name.localeCompare(b.name, 'es')

export const inCategory = (stores, id) => stores.filter(s => s.categories.includes(id)).sort(byUsefulness)
export const inBuilding = (stores, id) => stores.filter(s => s.building === id).sort((a, b) => (a.floor ?? 99) - (b.floor ?? 99) || byUsefulness(a, b))

/** exact is false when no store has every word and the closest ones are returned instead. */
export function searchStores(stores, buildings, query) {
  const words = wordsOf(query)
  if (!words.length) return { stores: [], exact: true }
  const scored = stores.map(store => {
    const b = buildings.get(store.building), name = norm(store.name)
    const text = norm([store.name, store.note, b?.name, b?.address || b?.street, ...store.categories.flatMap(r => [r, categoryName[r]])].filter(Boolean).join(' '))
    const inText = w => (/^\d+$/.test(w) ? new RegExp(`(^|\\D)${w}(\\D|$)`).test(`${text} ${store.stand}`) : text.includes(w))
    return { store, hits: words.filter(inText).length, named: words.every(w => name.includes(w)) }
  })
  const best = Math.max(0, ...scored.map(s => s.hits))
  if (!best) return { stores: [], exact: false }
  return { stores: scored.filter(s => s.hits === best).sort((a, b) => b.named - a.named || byUsefulness(a.store, b.store)).map(s => s.store), exact: best === words.length }
}
