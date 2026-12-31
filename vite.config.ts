import { defineConfig } from 'vite';

// GitHub Pages는 /mech-space-lab/ 하위 경로에서 제공된다
export default defineConfig({
  base: '/mech-space-lab/',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: { input: { game: 'index.html', gallery: 'gallery.html' } },
  },
});
