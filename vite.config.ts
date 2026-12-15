import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      input: { guest: resolve(import.meta.dirname, 'index.html'), partner: resolve(import.meta.dirname, 'partner/index.html') },
    },
  },
});
