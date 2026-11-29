// `vite build` -> dist/inject.js, added to Immich's pages by the plugin's proxy (or a plugin host).
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    lib: {
      entry: 'src/main.ts',
      name: 'ImmichVideoInject',
      formats: ['iife'],
      fileName: () => 'inject.js',
    },
  },
});
