import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

const apiPort = Number(process.env.IMMERSIVE_PORT ?? 4317)

export default defineConfig({
  plugins: [react()],
  root: 'src/studio',
  publicDir: false,
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    sourcemap: true,
    // The lazily loaded 3D chunk (three.js, ~620 kB) is fetched only for 3D projects (D38).
    chunkSizeWarningLimit: 700,
    // Two pages: the Studio and the builder's capture page (same renderer, no editor).
    rollupOptions: {
      input: { index: resolve(import.meta.dirname, 'src/studio/index.html'), capture: resolve(import.meta.dirname, 'src/studio/capture.html'), player: resolve(import.meta.dirname, 'src/studio/player.html') },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true },
    },
  },
  preview: { host: '127.0.0.1' },
})
