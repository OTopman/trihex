import { defineConfig } from 'vitest/config';

/**
 * Integration tests that need external services (e.g. PostgreSQL in Docker).
 * Usage: npm run test:integration:postgres
 */
export default defineConfig({
  test: {
    globals: true,
    include: ['test/integration/**/*.test.ts'],
    testTimeout: 120000,
    hookTimeout: 120000,
    fileParallelism: false,
  },
});
