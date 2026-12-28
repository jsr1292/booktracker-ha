import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  server: {
    proxy: {
      '/api': 'http://localhost:3444'
    }
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'manual',
      // includeAssets removed — globPatterns already covers all files; having both caused duplicate precache entries
      manifest: false,
      workbox: {
        // Precache ALL app shell assets — ensures offline load
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,webp}'],
        // Launch images are not part of the app shell: iOS fetches the one it needs when the app
        // is added to the Home Screen, and there is a pair for every iPhone size.
        globIgnores: ['**/splashes/**'],
        // Take control immediately when new SW activates
        clientsClaim: true,
        skipWaiting: true,
        // Fallback to index.html for navigation requests (SPA routing)
        navigateFallback: 'index.html',
        // No runtimeCaching. API calls are NOT cached — always hit the server for fresh data.
        // The server-first db.ts layer handles offline fallback via IndexedDB.
      }
    })
  ]
})
