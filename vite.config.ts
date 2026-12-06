import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // Versione del programma scritta nei backup: data e ora della costruzione
  define: { __VERSIONE_APP__: JSON.stringify(new Date().toISOString().slice(0, 16)) },
  plugins: [
    react(),
    // App installabile sul telefono e sul computer (PWA)
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Trader Assistant per EVE Online',
        short_name: 'Trader',
        description: 'Occasioni di station trading, ordini superati e profitti veri per EVE Online.',
        lang: 'it',
        start_url: '/',
        display: 'standalone',
        background_color: '#0b0f14',
        theme_color: '#0b0f14',
        icons: [
          { src: '/icona-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icona-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icona-maschera-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Salva solo i file del programma: i dati di mercato e del personaggio arrivano sempre freschi da CCP.
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        navigateFallback: '/index.html',
        // Toccando una notifica si apre il programma
        importScripts: ['/notifiche-sw.js'],
      },
    }),
  ],
  // In locale la porta deve restare 5173: è quella registrata come Callback URL presso CCP.
  server: { port: 5173, strictPort: true },
})