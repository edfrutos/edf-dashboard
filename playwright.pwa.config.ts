import { defineConfig, devices } from '@playwright/test';

/**
 * Test de la PWA contra la build de producción (en desarrollo no hay service worker),
 * con autenticación Basic como en un despliegue real. `npm run test:e2e:pwa`.
 */
const PORT = 4090;
const USER = 'admin';
const PASSWORD = 'prueba-pwa';

export default defineConfig({
  testDir: './e2e-pwa',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? 'list' : 'html',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    httpCredentials: { username: USER, password: PASSWORD },
    trace: 'on-first-retry',
  },
  webServer: {
    // Sin .env de Plesk: la API responde error salvo /api/config y /api/health, suficiente para la caché
    command: `npm run build && NODE_ENV=production PORT=${PORT} DASHBOARD_USER=${USER} DASHBOARD_PASSWORD=${PASSWORD} node server/dev-server.js`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
