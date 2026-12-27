import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { api } from './scripts/api.js'

const localApi = {
  name: 'local-api',
  configureServer: s => void s.middlewares.use(api),
  configurePreviewServer: s => void s.middlewares.use(api),
}
export default defineConfig({
  plugins: [react(), localApi],
  server: { watch: { ignored: ['**/data/**'] } },
  build: { chunkSizeWarningLimit: 1200 },
})
