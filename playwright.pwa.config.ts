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
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'npm run build && node server/dev-server.js',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    // Entorno fijo, sea cual sea el .env local: dotenv no sobrescribe variables ya definidas (aunque
    // estén vacías). Sin Plesk, la API responde error salvo /api/config y /api/health, que es lo que el
    // test necesita para distinguir datos guardados de datos de ejemplo (y no consulta ningún Plesk real).
    env: {
      NODE_ENV: 'production',
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DASHBOARD_USER: USER,
      DASHBOARD_PASSWORD: PASSWORD,
      PLESK_URL: '',
      PLESK_API_KEY: '',
      PLESK_USER: '',
      PLESK_PASSWORD: '',
      LOG_FILES: '',
      TLS_CERT_FILE: '',
      TLS_KEY_FILE: '',
    },
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: 'sesion.spec.ts',
      use: { ...devices['Desktop Chrome'], httpCredentials: { username: USER, password: PASSWORD } },
    },
    // El cierre de sesión depende de la contraseña que recuerda el navegador, no de la de Playwright
    { name: 'sesion', testMatch: 'sesion.spec.ts', use: { ...devices['Desktop Chrome'] } },
  ],
});
