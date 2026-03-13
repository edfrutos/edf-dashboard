import { defineConfig, devices } from '@playwright/test';

/**
 * Tests E2E con API mock.
 * Requiere: npm run dev (o webServer lo inicia automáticamente)
 * Primera vez: npx playwright install (descarga navegadores)
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:3002',
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3002',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  /* Si el puerto 3002 ya está en uso (p. ej. dev en otra terminal), los tests usarán ese servidor. */
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
