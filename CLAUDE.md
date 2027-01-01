# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Qué es este proyecto

**EDF Dashboard** es un panel de administración web full-stack para servidores **Plesk**. Permite visualizar dominios, certificados SSL y métricas del servidor en tiempo real. Si el backend no está configurado, cae automáticamente a datos de ejemplo (`src/data/mockData.ts`).

Stack: React 19 + TypeScript, Vite, Tailwind CSS 4, shadcn/ui, TanStack Query (frontend) · Express 5 + Node.js (backend proxy hacia la API de Plesk).

## Comandos esenciales

```bash
npm run dev          # Servidor unificado (frontend + API) en http://localhost:4080
npm run dev:server   # Solo el backend Express en puerto 3001
npm run build        # Build de producción en dist/
npm start            # Producción: NODE_ENV=production, sirve dist/ + API en el puerto 4080 (sin Vite)
npm run lint         # ESLint
npm run typecheck    # TypeScript (app + node) sin emitir
npm run test         # Tests unitarios con Vitest (una sola pasada)
npm run test:watch   # Tests unitarios en modo watch
npm run test:e2e     # Tests E2E con Playwright (arranca el servidor solo si no está activo)
npm run test:e2e:ui  # Tests E2E con interfaz visual de Playwright
npm run test:e2e:pwa # PWA contra la build de producción con auth Basic (service worker, manifiesto, sin conexión)
scripts/deploy.sh    # En el servidor: actualiza a origin/main, construye, reinicia y vuelve atrás si falla
scripts/wp-plugin-update.sh  # En el servidor, como root: busca un plugin en todas las webs de WP Toolkit y lo actualiza con un ZIP (docs/actualizar-plugins.md)
```

Primera vez con Playwright: `npx playwright install` (descarga navegadores).

## Arquitectura

### Backend (`/server`)

- `dev-server.js` — servidor **unificado** (ViteExpress): sirve la API Express y el frontend Vite en el mismo puerto (4080). Sin CORS, sin proxy. **Este es el proceso principal para desarrollo** y también el de producción: con `NODE_ENV=production` (`npm start`) sirve `dist/` sin cargar Vite. Guía de despliegue en `docs/despliegue.md`; CD con `.github/workflows/deploy.yml` (SSH tras el CI en `main`) y `scripts/deploy.sh`.
- `index.js` — solo API, puerto 3001 (uso con `dev:server`).
- `services/plesk.js` — cliente REST v2 de Plesk (axios + API Key). Errores de TLS autofirmado, ECONNREFUSED y 401 se manejan aquí.
- `services/pleskXml.js` — cliente XML API de Plesk. Necesario para CPU, RAM, disco, uptime y el Registro de acciones (la REST v2 no expone estos datos). Requiere `PLESK_USER` + `PLESK_PASSWORD`. Del Registro de acciones (`event_log`) se usan solo `get-last-id` y `get_events`: nunca `get`, que con `flush_selected_range` lo borra.
- `services/metricsHistory.js` — muestreador: consulta Plesk cada 5 min y guarda 7 días de CPU, RAM y disco en `data/metrics-history.json` (excluido de git). `/api/server` reutiliza su última consulta si tiene menos de 1 min, así la carga sobre Plesk no crece con los navegadores abiertos.
- `routes/domains.js` y `routes/server.js` — endpoints `/api/domains`, `/api/server`, `/api/server/history?range=24h|7d` (7 días agregado en tramos de 30 min), `/api/server/activity?limit=1-200` (últimas acciones del Registro de acciones; 50 por defecto) y `/api/server/logs[/:id]?lines=1-1000` (final de los ficheros de log).
- `services/alerts.js`, `notifiers.js` y `alertMonitor.js`, más `routes/alerts.js`: avisos por correo (nodemailer) y Telegram. Escuchan cada muestreo del servidor (`metricsSampler.onTick`) y comprueban el SSL cada 6 h con `fetchDashboardDomains()` (de `routes/domains.js`). `AlertTracker` evita repetir avisos y guarda su estado en `data/alerts-state.json`; `alertHistory.js` guarda los últimos 50 mensajes en `data/alerts-history.json`. `GET /api/alerts` da el estado; `POST /api/alerts/test` exige la cabecera `X-EDF-Request: 1` (CSRF) y deja 30 s entre pruebas. `webCheck.js` pide cada 5 min la portada de los dominios activos (avisos `web:`; `ALERT_WEB_CHECK`, `ALERT_WEB_EXCLUDE`) y `getPanelCertificate()` (`sslCertificate.js`) vigila el certificado del 8443 (`panelssl:`) sin pasar por la API de Plesk, que falla cuando ese certificado vence.
- `services/servers.js` y `routes/servers.js` — varios servidores. El principal sale del `.env`; los añadidos en Configuración están en `data/servers.json` (permisos 600, la API solo devuelve `toPublic()`). Las funciones de `plesk.js` y `pleskXml.js` reciben el servidor como último parámetro; en las rutas hay que pasar siempre `req.plesk` (lo pone `resolveServer` a partir de `?server=<id>`), porque sin él preguntan al principal. Cada servidor tiene su muestreador, su histórico y su monitor de avisos (`runtimeFor`, `startServerAlerts`). Lo que cambia algo exige `requireOwnHeader` (CSRF).
- `services/wordpress.js` — vulnerabilidades de WordPress. El inventario (WordPress, plugins y temas de cada instalación) sale de WP Toolkit por la pasarela de línea de comandos de la REST (`runPleskCli` en `plesk.js`, `POST /api/v2/cli/extension/call`), con parámetros fijos y `--skip-plugins --skip-themes`. Lo compara con la base de Wordfence Intelligence (`WORDFENCE_API_KEY`), que se descarga entera y se recorre por trozos (`forEachFeedRecord`) sin enviar nada de las webs. `WordPressScanner` comprueba cada 12 h, guarda el último resultado en `data/wordpress.json` (o `wordpress-<id>.json`) y avisa a `AlertMonitor` con `onScan` (solo gravedad crítica o alta: `evaluateWordPress`). Rutas `GET /api/server/wordpress` y `POST /api/server/wordpress/scan` (CSRF, 1 min entre pulsaciones). La misma lista (`--skip-update-check`: nunca forzar la comprobación de WordPress, que sin plugins cargados borra las actualizaciones de los de pago) da las actualizaciones pendientes (`updates` de cada web), que muestra el widget `UpdatesCard` del panel principal; la del núcleo y `updatesCheckedAt` se leen de los transients `update_core` y `update_plugins` (`wp transient get`, sin forzar nada). Avisa también de las webs que no se pueden leer (`evaluateWordPressSites`) y, una vez, de cada actualización nueva (`toldUpdates` en el estado de `AlertTracker`; `ALERT_WP_UPDATES=0` lo desactiva). Si solo falla Wordfence, el resultado es `ok: false` con `sites`. WP Toolkit no expone su propio escáner por CLI ni por su API.
- `services/wpPlugins.js` — `PluginManager`: buscar un plugin o tema en la lista que deja cada revisión (`data/wordpress-inventory.json`) y actualizarlo con un ZIP (`wp plugin|theme install --force`; un tema nunca se activa), como `scripts/wp-plugin-update.sh`. El ZIP se sube en bruto (`POST /api/server/wordpress/plugins/upload`, CSRF) a `/tmp` con permisos 644, porque WP-CLI corre con el usuario de cada web. Solo en el servidor principal con `PLESK_URL` en loopback, y exige `PrivateTmp=false` y `/tmp` en `ReadWritePaths` (`uploadProblem()` lo comprueba). La actualización exige escribir el slug, solo toca webs que ya tienen el plugin, va de una en una en segundo plano y avisa con `notifyAction` (Telegram y correo).
- `services/logFiles.js` — lee el final (≤ 256 KiB) de los ficheros de `LOG_FILES` y clasifica cada línea en error, aviso o información. Solo esos ficheros: el navegador elige por id, nunca envía rutas.

### Frontend (`/src`)

- `api/client.ts` — cliente de API centralizado con `fetch`. La base URL es `/api` (mismo origen) o `VITE_API_URL`.
- `api/queries.ts` — todos los hooks de React Query. Polling cada **5 minutos** (un intervalo menor puede hacer que la protección del servidor —Fail2Ban o Imunify360— bloquee la IP del dashboard). El flag `sessionStorage.useMockData=true` desactiva el fetching real y usa mock data.
- `lib/selectedServer.ts` — servidor que se está viendo (`localStorage`). En `queries.ts`, toda consulta que dependa de él usa `useServerId()` y lo lleva en su `queryKey`.
- `types/domain.ts` — modelos `Domain` y `ServerStats`. Fuente de verdad de tipos compartidos.
- `data/mockData.ts` — datos de ejemplo usados como fallback cuando la API no responde.
- `components/dashboard/` — `DomainsTable`, `DomainCard`, `ServerStatus`, `StatsCard`, `StatusBadge`, las tarjetas de `/servidor` y `CustomizeDashboardDialog`. El panel `/` se compone de widgets según `lib/dashboardLayout.ts` (catálogo, anchos permitidos, validación de lo guardado) y `hooks/useDashboardLayout.ts` (`localStorage`, sincronizado entre pestañas); un widget nuevo se añade en `WIDGETS`, `DEFAULT_LAYOUT` y el `switch` de `pages/Index.tsx`.
- `components/layout/` — `DashboardLayout`, `Header`, `Sidebar`, `MobileNav`. Por debajo de `lg` (1024 px) la barra lateral se oculta y el mismo contenido (`SidebarContent`) se abre desde un botón de la cabecera.
- `components/pwa/` — `UpdatePrompt` (aviso de versión nueva) y `OfflineBanner` (sin conexión; estado en `lib/connection.ts`, alimentado por `api/client.ts`). El service worker solo existe en la build de producción (`vite.config.ts`, `vite-plugin-pwa`); en Vitest `virtual:pwa-register/react` es un mock (`src/test/mocks/pwaRegister.ts`).
- `pages/` — rutas: `/` (Index), `/dominios`, `/ssl`, `/servidor`, `/configuracion`, `/perfil`, `/ayuda`.

### Tests

- **Unitarios** (`src/test/`): Vitest + jsdom + jest-dom. Los tests van en `src/**/*.{test,spec}.{ts,tsx}`.
- **E2E** (`e2e/`): Playwright contra `http://localhost:4080`. Los mocks de API se definen en `e2e/fixtures/api-mock.ts`.

## Variables de entorno (`.env`)

```env
PLESK_URL=https://tu-servidor.plesk.page:8443
PLESK_PUBLIC_URL=https://tu-servidor.plesk.page:8443  # Enlaces a Plesk y SSH en el navegador, si PLESK_URL es localhost
PLESK_API_KEY=tu-api-key-aqui
PLESK_USER=admin                  # Para estadísticas vía XML API
PLESK_PASSWORD=tu-password        # Para estadísticas vía XML API
PLESK_INSECURE_SKIP_TLS=1         # Si Plesk usa certificado autofirmado
PLESK_CPU_FORMAT=percent          # percent (doc. Plesk) | load (l1 = load average × 100)
PLESK_CPU_CORES=4                 # nproc del servidor (solo con PLESK_CPU_FORMAT=load)
PLESK_SERVICES_EXPECTED_STOPPED=fail2ban  # Servicios detenidos a propósito (p. ej. si usas Imunify360)
PLESK_DOMAINS_EXPECTED_INACTIVE=antiguo.es  # Dominios inactivos a propósito (y sus subdominios): sin aviso en la campana
DEBUG_PLESK_CPU=1                 # Muestra el valor raw de l1 en consola
LOG_FILES=nginx=/var/log/nginx/error.log  # Logs que muestra /servidor (Nombre=/ruta, solo con el panel en el servidor)
TELEGRAM_BOT_TOKEN=123:AA…        # Avisos por Telegram (con TELEGRAM_CHAT_ID)
ALERT_EMAIL_TO=yo@ejemplo.com     # Avisos por correo (Postfix local o SMTP_HOST/SMTP_USER/…); umbrales ALERT_*
WORDFENCE_API_KEY=…               # Vulnerabilidades de WordPress (gratuita en wordfence.com → Integrations)
PORT=4080
HOST=127.0.0.1                    # Por defecto solo local; fuera de loopback exige credenciales y TLS
DASHBOARD_USER=admin              # Autenticación HTTP Basic del panel (obligatoria si HOST no es local)
DASHBOARD_PASSWORD=cambia-esto
TLS_CERT_FILE=/ruta/cert.pem      # HTTPS (obligatorio si HOST no es local)
TLS_KEY_FILE=/ruta/key.pem
CORS_ORIGIN=http://localhost:4080 # Solo server/index.js
```

## Convenciones clave

- **Componentes UI**: usar exclusivamente los de `src/components/ui/` (shadcn/ui). No crear primitivos nuevos si ya existen.
- **Datos**: toda llamada a la API pasa por los hooks de `api/queries.ts`. No llamar `api/client.ts` directamente desde páginas.
- **Seguridad**: las credenciales de Plesk nunca llegan al frontend; toda comunicación con Plesk pasa por el proxy del backend. El acceso al proxy se controla en `server/security.js` (Basic auth + dirección de escucha); no montar rutas antes de `basicAuth()`. `server/loginThrottle.js` bloquea 15 min la IP que prueba 10 contraseñas distintas. `server/logout.js` (`GET /api/logout`) cierra la sesión Basic: responde 401 una vez a la contraseña buena para que el navegador la olvide; el service worker no debe interceptarlo.
- **Modo oscuro**: la aplicación es puramente dark-mode; no añadir lógica de tema claro.
- **Estado del proyecto**: consultar `NOTEBOOK.md` para funcionalidades implementadas y TODOs activos.
