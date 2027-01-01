import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

// Pinned so formatted times don't depend on the machine running the suite.
process.env.TZ = 'UTC';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'server',
          root: 'server',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          setupFiles: ['src/testing/setup.ts'],
        },
      },
      {
        plugins: [vue()],
        test: {
          name: 'client',
          root: 'client',
          environment: 'jsdom',
          include: ['src/**/*.test.ts'],
          setupFiles: ['src/testing/setup.ts'],
        },
      },
      {
        test: {
          name: 'contract',
          root: 'tests/contract',
          environment: 'node',
          include: ['**/*.test.ts'],
          setupFiles: ['../../server/src/testing/env.ts'],
        },
      },
      {
        test: {
          name: 'php',
          root: 'tests/php',
          environment: 'node',
          include: ['**/*.test.ts'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['server/src/**/*.ts', 'client/src/**/*.{ts,vue}'],
      exclude: [
        '**/*.test.ts',
        '**/testing/**',
        '**/types.ts',
        // Entry points: covered by process.test.ts and the e2e suite, which run
        // them in processes that v8 coverage can't see.
        'server/src/index.ts',
        'server/src/main.ts',
        'server/src/seed-demo.ts',
        'client/src/main.ts',
      ],
      reporter: ['text', 'html'],
      thresholds: { statements: 98, lines: 98, branches: 94, functions: 94 },
    },
  },
});
