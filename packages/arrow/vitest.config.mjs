import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    // Point at the locally built root package rather than any registry copy in node_modules.
    alias: {
      trihex: path.resolve(__dirname, '../../dist/esm/index.js'),
    },
  },
  test: {
    globals: true,
    include: ['test/**/*.test.ts'],
  },
});
