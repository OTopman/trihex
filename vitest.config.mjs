import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.test.ts'],
    exclude: [
      'test/trihex-redis-live-cluster.test.ts',
      'test/trihex-real-road-recall.test.ts',
      'test/trihex-massive-scale.test.ts',
      'test/trihex-concurrency-scaling.test.ts',
      '**/node_modules/**',
      '**/dist/**',
      'test/distribution/**',
      'test/integration/**',
      'packages/**',
    ],
    testTimeout: 30000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/types.ts', 'src/constants.ts'],
    },
  },
});
