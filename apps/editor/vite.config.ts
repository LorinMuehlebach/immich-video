import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vite';

// URL path the editor is served under, next to Immich (deploy/nginx.conf.template uses the same).
const NAME = 'immich-video';
const BASE = `/${NAME}/`;
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const injectJs = resolve(repoRoot, 'packages/inject/dist/inject.js');
// The release, for the loader's status page: IMMICH_VIDEO_VERSION (the image workflow passes the
// tag's version), else the editor's package.json.
const version =
  process.env.IMMICH_VIDEO_VERSION || ((JSON.parse(readFileSync(resolve(here, 'package.json'), 'utf8')) as { version?: string }).version ?? '0.1.0');

/** The plugin manifest, read by immich-plugin-loader (immich-plugins: docs/plugin-contract.md). */
const manifest = JSON.stringify(
  { manifestVersion: 1, apiVersion: 1, name: NAME, title: 'Video editor', version, inject: 'inject.js', immich: ['3.4', '4.0'], shortcut: { title: 'Video editor', url: '' } },
  null,
  2,
);

/** Serves (dev) and emits (build) /immich-video/inject.js and /immich-video/plugin.json. */
function pluginFiles(): Plugin {
  return {
    name: 'immich-video-plugin-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0];
        if (url === `${BASE}plugin.json`) {
          res.setHeader('Content-Type', 'application/json');
          res.end(manifest);
          return;
        }
        if (url === `${BASE}inject.js` && existsSync(injectJs)) {
          res.setHeader('Content-Type', 'text/javascript');
          res.end(readFileSync(injectJs));
          return;
        }
        next();
      });
    },
    generateBundle() {
      if (existsSync(injectJs)) this.emitFile({ type: 'asset', fileName: 'inject.js', source: readFileSync(injectJs) });
      else this.warn('packages/inject/dist/inject.js missing: run `npm run build -w @immich-video/inject` first');
      this.emitFile({ type: 'asset', fileName: 'plugin.json', source: manifest });
    },
  };
}

// Dev: Immich at IMMICH_URL. Video elements can't send an API key header, so with IMMICH_API_KEY
// set the dev server adds it to every proxied request instead (dev only; never in production).
const immich = process.env.IMMICH_URL ?? 'http://127.0.0.1:2283';
const devApiKey = process.env.IMMICH_API_KEY;

export default defineConfig({
  base: BASE,
  plugins: [svelte(), pluginFiles()],
  server: {
    port: 5174,
    proxy: {
      '/api': { target: immich, changeOrigin: true, ...(devApiKey ? { headers: { 'x-api-key': devApiKey } } : {}) },
    },
  },
  worker: { format: 'es' },
  // The exporter's chunk (Mediabunny, ~590 kB) is loaded only when Export is opened.
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 700 },
});
