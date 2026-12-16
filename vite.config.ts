import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  server: { proxy: { '/api': process.env.EARLYVO_API_TARGET || 'http://127.0.0.1:8000' } },
  build: {
    rollupOptions: {
      input: { guest: resolve(import.meta.dirname, 'index.html'), partner: resolve(import.meta.dirname, 'partner/index.html') },
    },
  },
});
