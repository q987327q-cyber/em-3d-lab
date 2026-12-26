import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: '3D 电磁学定则互动演示台',
        short_name: '3D电磁定则',
        description: '面向网课与 iPad 教学的 3D 左手定则、右手定则、安培定则互动演示与 GIF 教具生成器',
        theme_color: '#f8fafc',
        background_color: '#f8fafc',
        display: 'standalone',
        orientation: 'any',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        // Offline-first full precache: once opened once in China, every subsequent visit opens in <50ms
        // even offline or during GitHub Pages international gateway packet loss!
        globPatterns: ['**/*.{html,js,css,svg,png,ico,webmanifest}'],
        navigateFallback: 'index.html',
        ignoreURLParametersMatching: [/.*/],
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'vendor-three';
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
          if (id.includes('node_modules/gifenc')) return 'vendor-gif';
          return undefined;
        },
      },
    },
  },
});
