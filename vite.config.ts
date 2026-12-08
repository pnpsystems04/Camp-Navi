import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import express from 'express';
import { registerTileRoutes } from './server/tileRoutes';
import { createRateLimitGate, rateLimit, requestClientKey } from './server/security';
import {defineConfig} from 'vite';

const IGNORED_WATCH_DIRS = /(^|[\\/])(\.system_generated|\.tmp\.driveupload|\.obsidian|\.codex-tmp|\.freebuff|\.impeccable|work|brag-output|dist|2026-[^\\/]+)([\\/]|$)/;

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), {
      name: 'campnavi-bounded-tiles',
      configureServer(server) {
        const tiles = express();
        tiles.use('/tiles', rateLimit(createRateLimitGate({ max: 300, windowMs: 60_000 }), requestClientKey));
        registerTileRoutes(tiles);
        server.middlewares.use(tiles);
      },
    }],
    optimizeDeps: {
      entries: ['index.html'],
      include: ['maplibre-gl', '@supabase/supabase-js', 'lucide-react', 'qrcode'],
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify - file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true'
        ? null
        : {
            ignored: [
              IGNORED_WATCH_DIRS,
              '**/.system_generated/**',
              '**/.tmp.driveupload/**',
              '**/dist/**',
              '**/2026-*/**',
            ],
          },
    },
  };
});
