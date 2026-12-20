import { defineConfig } from 'vite';

// Server bundle: shared TypeScript is inlined, npm dependencies (ws) stay external.
export default defineConfig({
  build: {
    ssr: true,
    target: 'node22',
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: '[name].js' } },
  },
  ssr: { noExternal: ['@spycraft/shared'] },
});
