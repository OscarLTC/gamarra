import { Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/archivo/wdth.css'
import './styles.css'
import './finder.css'
import Finder from './Finder.jsx'

// The phone opens the LAN link with ?key=...: keep it as a cookie and remove it from the address.
const url = new URL(location.href), key = url.searchParams.get('key')
if (key && /^[\w-]+$/.test(key)) {
  document.cookie = `key=${key}; path=/; max-age=31536000; samesite=strict`
  url.searchParams.delete('key')
  history.replaceState(null, '', url)
}

// Owner tools (3D editor and walk mode) only exist in the local version.
// The mode is checked inline so the public build drops those files.
const Editor = import.meta.env.MODE === 'public' ? null : lazy(() => import('./Editor.jsx'))
const WalkMode = import.meta.env.MODE === 'public' ? null : lazy(() => import('./WalkMode.jsx'))
const screen = () => {
  if (WalkMode && location.hash.startsWith('#recorrido')) return 'walk'
  if (Editor && /^#(mapa$|point-|edificio-)/.test(location.hash)) return 'editor'
  return 'finder'
}

function Root() {
  const [current, setCurrent] = useState(screen)
  useEffect(() => {
    const update = () => setCurrent(screen())
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  return <Suspense fallback={null}>{current === 'walk' ? <WalkMode /> : current === 'editor' ? <Editor /> : <Finder />}</Suspense>
}
createRoot(document.getElementById('root')).render(<Root />)
