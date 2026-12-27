// Serves the page for your phone on the same wifi network, with a key in the link.
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { fileURLToPath } from 'node:url'
import { build, preview } from 'vite'
import qr from 'qrcode'

const keyFile = fileURLToPath(new URL('../data/key.txt', import.meta.url))
let key
try { key = readFileSync(keyFile, 'utf8').trim() } catch { /* first time */ }
if (!key) writeFileSync(keyFile, (key = randomBytes(9).toString('base64url')))
process.env.GAMARRA_KEY = key

const port = Number(process.env.PORT) || 5190
await build({ logLevel: 'warn' })
await preview({ preview: { host: true, port, strictPort: true } })
const ips = Object.entries(networkInterfaces()).flatMap(([n, a]) => a.filter(i => i.family === 'IPv4' && !i.internal).map(i => ({ n, ip: i.address })))
  .sort((a, b) => /wi-?fi|wlan/i.test(b.n) - /wi-?fi|wlan/i.test(a.n))
if (!ips.length) console.log('Tu computadora no está conectada a ninguna red.')
for (const [i, { n, ip }] of ips.entries()) {
  const url = `http://${ip}:${port}/?key=${key}#recorrido`
  console.log(`\n${n}: ${url}`)
  if (!i) console.log(await qr.toString(url, { type: 'terminal', small: true }))
}
console.log('Escanéalo con el celular conectado al mismo wifi. No compartas el enlace: permite editar tus datos.')
