import { defineConfig } from 'vite';
import { resolve } from 'path';

// base './' → every asset (JS, CSS, fonts, model, WASM) is resolved relative to the page, so the same
// build works at a domain root (Netlify) and under a sub-path (GitHub Pages project sites).
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        workout: resolve(__dirname, 'workout.html'),
        history: resolve(__dirname, 'history.html'),
      },
    },
  },
});
