import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: process.env.VITE_BASE ?? '/trihex/',
  resolve: {
    alias: {
      trihex: path.resolve(__dirname, '../../dist/esm/index.js'),
      '@trihex/deckgl': path.resolve(__dirname, '../../packages/deckgl/dist/esm/index.js'),
    },
  },
  build: {
    outDir: 'dist',
    target: 'es2022',
  },
});
