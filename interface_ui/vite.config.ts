import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const proxy = { '/api': { target: process.env.BACKEND_URL || 'http://localhost:8000', changeOrigin: true } }
const icon = (size: number, purpose?: 'maskable') => ({ src: purpose ? `maskable-icon-${size}x${size}.png` : `pwa-${size}x${size}.png`, sizes: `${size}x${size}`, type: 'image/png', ...(purpose ? { purpose } : {}) })

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest', srcDir: 'src', filename: 'sw.ts', registerType: 'prompt', injectRegister: false,
      includeAssets: ['favicon.ico', 'favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        id: '/', name: 'Chronicle', short_name: 'Chronicle', description: 'The sky and the Earth, live, with the source of every number.',
        start_url: '/', scope: '/', display: 'standalone', background_color: '#000000', theme_color: '#000000', categories: ['education', 'science'],
        icons: [icon(64), icon(192), icon(512), icon(512, 'maskable')],
      },
      injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'], maximumFileSizeToCacheInBytes: 4 * 1024 * 1024 },
      devOptions: { enabled: false },
    }),
  ],
  build: { rollupOptions: { output: { manualChunks: { three: ['three', '@react-three/fiber', '@react-three/drei'] } } }, chunkSizeWarningLimit: 1300 },
  server: { port: 5173, proxy }, // this computer only; add --host to reach it from a phone on your own network
  preview: { port: 4173, proxy },
})
