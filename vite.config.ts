import { defineConfig } from 'vitest/config';
import { versionOf } from './scripts/version.ts';

const version = versionOf(import.meta.dirname);

export default defineConfig(({ mode }) => ({
  define: {
    __PREVIEW__: JSON.stringify(mode !== 'production'),
    __BUILD__: JSON.stringify(version.time),
    __COMMIT__: JSON.stringify(version.label),
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: {
    projects: [
      { extends: true, test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], testTimeout: 30_000 } },
      { extends: true, test: { name: 'sim', include: ['tests/sim/**/*.test.ts'], testTimeout: 120_000 } },
    ],
  },
}));
