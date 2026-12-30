import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';
import { buildIdPlugin, resolveBuildId } from './scripts/build-id';

const buildId = resolveBuildId(process.env);

export default defineConfig({
  define: { __BUILD_ID__: JSON.stringify(buildId) },
  plugins: [
    react(),
    buildIdPlugin(buildId),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      manifest: false,
      injectRegister: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        // Precache only what the offline shell needs. The OS fetches the other icons at install and the iOS launch
        // images at launch; the og image is for link previews. Other manifest sizes are not shown by the shell.
        // icon-192 and icon-288 (the in-app logo srcSet, src/ui/appLogo.ts) stay IN: every image the shell names must be
        // precached or it is blank offline (failure 18; scripts/sw-offline.test.ts checks the built sw.js).
        globIgnores: ['splash/**', 'og-image.png', 'icon-maskable-*.png', 'icon-{48,72,96,128,144,152,256,384,512}.png', 'apple-touch-icon-167.png'],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: false,
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.{ts,mjs}', 'tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      exclude: ['src/domain/__tests__/**', 'src/domain/index.ts', 'src/domain/types.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 95 },
    },
  },
});
