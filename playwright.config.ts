import { defineConfig } from '@playwright/test';

const external = process.env.BASE_URL;
const local = `http://localhost:${process.env.PORT ?? 4173}`;

// Some tests call the game's own code outside of a page, where nobody has written this into it as Vite does.
Object.assign(globalThis, { __PREVIEW__: true });

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  // Software WebGL is CPU heavy; more workers than this makes timings unreliable.
  workers: 2,
  fullyParallel: true,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: external ?? local,
    // Most tests need the small map: they know every tree on it. Those about the island itself empty this again with `ON_ISLAND`.
    storageState: { cookies: [], origins: [{ origin: new URL(external ?? local).origin, localStorage: [{ name: 'map', value: 'test' }] }] },
    // Pixel 9 Pro CSS size in landscape, minus nothing: full screen is the normal way to play.
    viewport: { width: 915, height: 412 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
    // Every test gets the files of this build from the server, and nothing that another one has stored. offline.spec.ts, which is about just that, allows them.
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  webServer: external
    ? undefined
    : { command: 'npm run serve', url: local, reuseExistingServer: !process.env.CI },
});
