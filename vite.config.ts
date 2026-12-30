import { build, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { versionOf } from './scripts/version.ts';
import { WAITS } from './tests/helpers/busy.ts';

const version = versionOf(import.meta.dirname);

const START = /<!-- src\/start\.ts.*?-->/;

/** Writes src/start.ts into index.html, in the place of the comment there. As a file of its own it would arrive after the first paint. */
const startInPage = (define: Record<string, string>): Plugin => ({
  name: 'start-in-page',
  transformIndexHtml: {
    order: 'post',
    async handler(html) {
      if (!START.test(html)) throw new Error('index.html has no place for src/start.ts');
      const out = await build({
        configFile: false,
        logLevel: 'warn',
        define,
        build: { write: false, target: 'es2022', rolldownOptions: { input: 'src/start.ts', output: { format: 'iife' } } },
      });
      if (!Array.isArray(out) && !('output' in out)) throw new Error('src/start.ts was not built');
      const { code } = [out].flat()[0]!.output[0];
      return html.replace(START, () => `<script>${code.trim().replaceAll('</script', '<\\/script')}</script>`);
    },
  },
});

export default defineConfig(({ mode }) => {
  const define = {
    __PREVIEW__: JSON.stringify(mode !== 'production'),
    __BUILD__: JSON.stringify(version.time),
    __COMMIT__: JSON.stringify(version.label),
  };
  return {
    define,
    plugins: [startInPage(define)],
    build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
    test: {
      projects: [
        { extends: true, test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], testTimeout: 30_000 } },
        { extends: true, test: { name: 'sim', include: ['tests/sim/**/*.test.ts'], setupFiles: ['tests/helpers/limit.ts'], testTimeout: WAITS } },
      ],
    },
  };
});
