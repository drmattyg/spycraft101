import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    // In dev the game server runs separately on 3000; same-origin in production.
    proxy: {
      '/ws': { target: 'ws://localhost:3000', ws: true },
      '/healthz': 'http://localhost:3000',
    },
  },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
});
