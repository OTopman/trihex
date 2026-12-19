import { defineConfig } from 'vitest/config';

/**
 * Configuration for tests in test/distribution/ that run against the built dist/ output.
 * Usage: `npm run test:dist` (builds first).
 */
export default defineConfig({
  test: {
    globals: true,
    include: ['test/distribution/**/*.test.ts'],
    testTimeout: 30000,
  },
});
