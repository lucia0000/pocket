import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

/** Blocks every outside request in the published app: only its own files may load. */
const contentPolicy = (): Plugin => ({
  name: 'pocket-content-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content:
          "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'",
      },
    },
  ],
})

export default defineConfig({
  base: '/pocket/',
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.1.0') },
  // Fonts stay separate files: the content policy blocks fonts embedded as data.
  build: { assetsInlineLimit: 0 },
  plugins: [
    react(),
    contentPolicy(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['apple-touch-icon.png', 'icon.svg'],
      manifest: {
        name: 'Pocket',
        short_name: 'Pocket',
        description: 'A private, offline budget.',
        lang: 'en',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/pocket/',
        scope: '/pocket/',
        id: '/pocket/',
        background_color: '#f5efec',
        theme_color: '#f5efec',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,woff2,png,svg}'], cleanupOutdatedCaches: true },
    }),
  ],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
