import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  root: 'src',
  base: './',
  css: {
    postcss: path.resolve(__dirname)
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    assetsInlineLimit: 0
  }
});
