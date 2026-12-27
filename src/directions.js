// Turns a store location into plain words and links.
import { floorLabel } from './data.js'
import { toLatLon } from './geo.js'

export const buildingName = b => b?.name || (b?.street ? `Edificio en ${b.street}` : 'Edificio sin nombre')
const addressOf = b => b?.address || b?.street || ''
const several = stand => / y |·|,/.test(stand)

/** "Piso 1, tienda 120", or what is missing. */
export const whereInside = s => [s.floor == null ? 'Piso por confirmar' : floorLabel(s.floor) + (s.probable ? ' (probable)' : ''), s.stand && `${several(s.stand) ? 'tiendas' : 'tienda'} ${s.stand}`].filter(Boolean).join(', ')

export function stepsTo(store, building) {
  const address = addressOf(building), steps = []
  if (building.name) steps.push(`Ve a ${building.name}${address ? `, en ${address}` : ''}.`)
  else steps.push(address ? `Ve a ${address}. El edificio no tiene nombre en nuestros datos: ábrelo en Google Maps.` : 'Abre la ubicación en Google Maps: no tenemos el nombre del edificio.')
  if (store.floor == null) steps.push('Pregunta el piso al entrar: todavía no lo tenemos confirmado.')
  else if (store.floor < 0) steps.push(`Baja al sótano ${-store.floor}${store.probable ? ' (probable, confírmalo al entrar)' : ''}.`)
  else if (store.floor === 1) steps.push(`Quédate en el primer piso${store.probable ? ' (probable, confírmalo al entrar)' : ''}.`)
  else steps.push(`Sube al piso ${store.floor}${store.probable ? ' (probable, confírmalo al entrar)' : ''}.`)
  steps.push(store.stand ? `Busca ${several(store.stand) ? 'las tiendas' : 'la tienda'} ${store.stand}.` : `Pregunta por ${store.name}: no tenemos su número de tienda.`)
  return steps
}

export function googleMapsUrl(store, building) {
  const { lat, lon } = toLatLon(store)
  const target = building.name && building.address ? `${building.name}, ${building.address}, La Victoria, Lima` : `${lat.toFixed(6)},${lon.toFixed(6)}`
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target)}`
}
export function whatsappUrl(phone) {
  const digits = phone.replace(/\D/g, ''), full = /^9\d{8}$/.test(digits) ? '51' + digits : digits
  return /^519\d{8}$/.test(full) ? `https://wa.me/${full}` : ''
}
export function instagramUrl(handle) {
  const user = handle.replace(/^@/, '').trim()
  return /^[\w.]{1,30}$/.test(user) ? `https://www.instagram.com/${user}/` : ''
}
