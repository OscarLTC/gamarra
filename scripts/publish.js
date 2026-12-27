// Builds the internet version in site/: read-only, with a copy of the data and the photos in use.
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url)), outDir = root + 'site/'
await build({ root: root, mode: 'public', base: './', logLevel: 'warn', build: { outDir: outDir, emptyOutDir: true } })
const d = JSON.parse(await readFile(root + 'data/gamarra.json', 'utf8'))
await writeFile(outDir + 'data.json', JSON.stringify(d))
const used = new Set([...d.points.filter(p => p.photo).map(p => p.id), ...d.points.filter(p => p.logo).map(p => p.logo), ...Object.keys(d.covers || {}).map(id => 'cover-' + id)])
await mkdir(outDir + 'photos', { recursive: true })
const available = new Set(await readdir(root + 'data/photos'))
for (const id of used) available.has(id + '.jpg') ? await copyFile(`${root}data/photos/${id}.jpg`, `${outDir}photos/${id}.jpg`) : console.warn('Falta la foto', id)
// Not offered to search engines for now: only people with the link get in.
const html = await readFile(outDir + 'index.html', 'utf8')
await writeFile(outDir + 'index.html', html.replace('<head>', '<head>\n<meta name="robots" content="noindex">'))
await writeFile(outDir + '.nojekyll', '')
console.log(`Listo: ${d.points.length} tiendas y ${used.size} imágenes en site/`)

// With --push it replaces the gh-pages branch, which only holds this generated copy. The source lives in main.
if (process.argv.includes('--push')) {
  const { execFileSync } = await import('node:child_process')
  const git = (...a) => execFileSync('git', a, { cwd: outDir, stdio: ['ignore', 'ignore', 'inherit'] })
  const id = execFileSync('gh', ['api', 'user', '-q', '"\\(.id)+\\(.login)"'], { encoding: 'utf8' }).trim(), login = id.split('+')[1]
  git('init', '-q', '-b', 'main')
  git('add', '-A')
  // GitHub's anonymous email: yours does not end up in the public repository.
  git('-c', `user.name=${login}`, '-c', `user.email=${id}@users.noreply.github.com`, '-c', 'core.autocrlf=false', 'commit', '-q', '--allow-empty', '-m', 'Update the map\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>')
  git('push', '-q', '-f', `https://github.com/${login}/gamarra.git`, 'main:gh-pages')
  console.log(`Subido. En un par de minutos se verá en https://${login.toLowerCase()}.github.io/gamarra/`)
}
