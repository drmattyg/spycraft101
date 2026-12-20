import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'packages/tests/integration/**/*.test.ts'],
    testTimeout: 20000,
  },
});
