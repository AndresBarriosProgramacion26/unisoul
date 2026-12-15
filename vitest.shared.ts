import { defineConfig } from 'vitest/config';

export const nodeTestConfig = defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    passWithNoTests: false,
  },
});
