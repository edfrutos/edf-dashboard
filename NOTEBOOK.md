# NOTEBOOK — EDF Dashboard (Plesk Admin)

Documento de seguimiento del proyecto: funcionalidad, estado actual y tareas pendientes.

---

## 1. Funcionalidad de la aplicación

**EDF Dashboard** es un panel de administración web para servidores **Plesk**. Permite visualizar dominios, certificados SSL, estado del servidor y métricas en tiempo real.

### Características principales

| Funcionalidad | Descripción |
| ------------- | ----------- |
| **Datos en vivo** | Conexión a la API REST de Plesk v2 para obtener dominios y estado del servidor |
| **Fallback a mock** | Si la API no está disponible, usa datos de ejemplo para desarrollo/demo |
| **Vista dual** | Dominios mostrados en tarjetas o en tabla |
| **Indicador de origen** | Badge "Datos en vivo desde Plesk" o "Usando datos de ejemplo" según la fuente |
| **Histórico, actividad y registros** | Gráficas de 7 días, Registro de acciones de Plesk y final de los ficheros de log |
| **Avisos** | Campana en el panel, y mensajes por Telegram y correo aunque nadie lo tenga abierto |
| **Varios servidores** | Otros Plesk añadidos desde Configuración, con selector en el menú |
| **Vulnerabilidades de WordPress** | Plugins, temas y WordPress de WP Toolkit cruzados con Wordfence Intelligence; avisos de lo crítico y alto |
| **Actualizaciones de WordPress** | Widget del panel principal con los plugins y temas que tienen versión nueva en cada web (de la misma revisión cada 12 h) |
| **Plugins y temas de WordPress** | Buscar en qué webs está un plugin o tema y actualizarlo en todas con un ZIP subido desde el navegador (solo el servidor del panel); los temas no se activan nunca |
| **App instalable (PWA)** | Con los últimos datos guardados sin conexión; adaptada a móvil |
| **Panel personalizable** | Widgets visibles, orden y ancho, por navegador |
| **Tema oscuro** | Interfaz con tema oscuro y componentes shadcn/ui |

### Stack técnico

- **Frontend**: React 19, TypeScript 6, Vite 8, Tailwind CSS 4, shadcn/ui, TanStack Query 5, React Router 8, Recharts 3
- **Backend**: Express 5, Node.js 22
- **Calidad**: ESLint 10, Vitest 5 (unitarios), Playwright (E2E), GitHub Actions (CI), Dependabot (semanal)
- **API Plesk**: REST API v2 (API key) y XML API (usuario y contraseña de administrador)

---

## 2. Lo que se ha hecho

### 2.1 Frontend

- [x] **Layout**: Sidebar con navegación, Header con búsqueda y estado
- [x] **Dashboard (Panel)**: Página principal con resumen
- [x] **Stats cards**: Dominios totales, certificados SSL válidos, alertas SSL, ancho de banda
- [x] **Dominios**: Vista en tarjetas (`DomainCard`) y vista en tabla (`DomainsTable`)
- [x] **Estado del servidor**: Hostname, versión Plesk, CPU/RAM/Disco (barras de progreso)
- [x] **ErrorBoundary**: Captura errores de React y muestra fallback
- [x] **Normalización de IPs**: Soporte para IPs como string o como objeto `{ipv4, netmask, interface, type}`

### 2.2 Backend

- [x] **Servidor unificado**: `dev-server.js` — Express + Vite en el mismo puerto (4080)
- [x] **Rutas API**:
  - `GET /api/domains` — Lista de dominios con detalles
  - `GET /api/domains/:id` — Detalle de un dominio
  - `GET /api/server` — Estado del servidor
  - `GET /api/server/history?range=24h|7d` — Histórico de CPU, RAM y disco
  - `GET /api/server/activity?limit=1-200` — Registro de acciones de Plesk
  - `GET /api/server/logs` y `/logs/:id?lines=1-1000` — Ficheros de `LOG_FILES` y su final
  - `GET /api/alerts` y `POST /api/alerts/test` — Estado de los avisos y mensaje de prueba
  - `GET /api/server/wordpress` y `POST /api/server/wordpress/scan` — Vulnerabilidades de WordPress y «Comprobar ahora»
  - `GET /api/server/wordpress/plugins[/search?q=]` y `POST …/plugins/{refresh,upload,update}` — Plugins: buscar, actualizar la lista, subir un ZIP y actualizar
  - `GET|POST /api/servers`, `PUT|DELETE /api/servers/:id` — Servidores añadidos (nunca devuelve credenciales)
  - Las rutas de dominios, servidor, configuración, usuario, clientes y prueba aceptan `?server=<id>`; sin él, el principal
  - Las que cambian algo exigen la cabecera `X-EDF-Request: 1` (CSRF)
  - `GET /api/health` — Health check
  - `GET /api/plesk-test` — Prueba de conexión a Plesk
  - `GET /api/config` — Configuración frontend (pleskPanelBase, sshHost)
  - `GET /api/user` — Usuario administrador actual (desde Plesk o PLESK_USER)
  - `GET /api/clients` — Lista de clientes/usuarios de Plesk
- [x] **Servicio Plesk** (`server/services/plesk.js`):
  - `getDomains()` — Lista dominios
  - `getDomainById(id)` — Detalle de dominio
  - `getServerInfo()` — Info del servidor
  - `getServerIps()` — IPs del servidor (normalizadas a string)
  - `getClients()` — Lista clientes/usuarios (admins, resellers, customers)
  - `getAdminUser()` — Usuario admin actual (Plesk o PLESK_USER)
- [x] **Mapeo de datos**: Conversión de respuestas Plesk al formato del dashboard
- [x] **Soporte TLS**: `PLESK_INSECURE_SKIP_TLS=1` para certificados autofirmados
- [x] **Acceso al proxy** (`server/security.js`): Basic auth (`DASHBOARD_USER`/`DASHBOARD_PASSWORD`), escucha en `127.0.0.1` por defecto; fuera de loopback exige credenciales y TLS (`TLS_CERT_FILE`/`TLS_KEY_FILE`) o el proceso no arranca
- [x] **Bloqueo por intentos** (`server/loginThrottle.js`): 10 contraseñas distintas incorrectas en 15 min bloquean la IP otros 15
- [x] **Estado real de los servicios**: con `PLESK_SERVICES_EXPECTED_STOPPED` para los detenidos a propósito (p. ej. `fail2ban` si se usa Imunify360)

### 2.3 Integración Plesk

- [x] Variables de entorno: `PLESK_URL`, `PLESK_PUBLIC_URL` (enlaces del navegador, si `PLESK_URL` es local), `PLESK_API_KEY`, `PLESK_INSECURE_SKIP_TLS`, `PLESK_USER` y `PLESK_PASSWORD` (opcionales, para la XML API), `PLESK_CPU_FORMAT` y `PLESK_CPU_CORES`, `DEBUG_PLESK_CPU=1`. Lista completa en `.env.example`
- [x] CPU: `l1` de la XML API es el % de uso, como documenta Plesk; con `PLESK_CPU_FORMAT=load` se estima como load average / `PLESK_CPU_CORES`. La API devuelve `cpuUsageNote` (exact/estimated) y la barra de CPU lo explica
- [x] Normalización de IPs en backend y frontend (objetos → strings)
- [x] Fallback a datos mock cuando la API falla o no está configurada

### 2.4 Documentación

- [x] README con instrucciones de integración Plesk
- [x] Comando `curl http://localhost:4080/api/plesk-test` para probar conexión

---

## 3. Lo que queda por hacer

### 3.1 Páginas y rutas

| Ruta | Estado | Notas |
| ---- | ------ | ----- |
| `/` (Panel) | ✅ Hecho | Dashboard principal |
| `/dominios` | ✅ Hecho | Página dedicada con búsqueda, tarjetas y tabla |
| `/ssl` | ✅ Hecho | SSL/TLS — gestión de certificados por dominio |
| `/servidor` | ✅ Hecho | Vista detallada del servidor (estado, CPU, RAM, disco) |
| `/configuracion` | ✅ Hecho | Gestión de usuarios + configuración servidor (Imunify 360, Monitoring, BD, correo, etc.) |
| `/perfil` | ✅ Hecho | Mi Cuenta — información del perfil de administrador |
| `/ayuda` | ✅ Hecho | Enlaces a docs.plesk.com y recursos |

### 3.2 Acciones implementadas

- [x] **Añadir dominio**: Abre /admin/domain/list en Plesk (requiere conocer la dirección pública: `PLESK_URL` o `PLESK_PUBLIC_URL`)
- [x] **Abrir sitio**: Abre `https://{dominio}` en nueva pestaña
- [x] **Configurar**: Abre panel Plesk del dominio (requiere PLESK_URL)
- [x] **Renovar SSL**: Abre gestión SSL en Plesk (requiere PLESK_URL)
- [x] **Buscar dominio**: Header busca y navega a /dominios?q=; Dominios sincroniza con URL

### 3.3 Datos y métricas

- [x] **CPU / RAM / Disco / Uptime reales**: Implementado vía XML API (`server.get_stat`). Requiere `PLESK_USER` y `PLESK_PASSWORD` en .env
- [x] **Disco y ancho de banda por dominio**: Implementado vía XML API (`webspace.get` con disk_usage, stat). Requiere `PLESK_USER` y `PLESK_PASSWORD`
- [x] **Hostname dinámico en sidebar**: Usa datos de `/api/server` (fallback a `srv-plesk-01.ejemplo.es` si no hay datos)

### 3.4 Mejoras sugeridas

- [x] **Refresco automático**: Polling cada 5 min en dominios, servidor y clientes (TanStack Query refetchInterval; un intervalo menor puede hacer que Fail2Ban o Imunify360 bloqueen la IP del dashboard)
- [x] **Filtros en tabla**: Por estado, SSL, subdominios (Select en Dominios)
- [x] **Ordenación**: En tabla de dominios (cabeceras clicables en DomainsTable)
- [x] **Paginación**: 20 por página en tarjetas y tabla, controles prev/next y números
- [x] **Tests E2E**: Playwright con API mock (intercept route), app.spec + dominios.spec
- [x] **Carga bajo demanda**: cada página con `React.lazy` (code splitting)
- [x] **Variables de entorno**: `VITE_API_URL` documentada en `docs/despliegue.md` (solo para frontend y API en orígenes distintos; se fija en la build)

### 3.5 Seguridad y despliegue

- [x] **API Key en frontend**: `PLESK_API_KEY` y demás credenciales de Plesk solo viven en el backend; el frontend habla con el proxy
- [x] **HTTPS en producción**: HTTPS nativo con `TLS_CERT_FILE` + `TLS_KEY_FILE`, o `HOST` local detrás de un proxy HTTPS
- [x] **Autenticación**: HTTP Basic en `server/security.js`, obligatoria si `HOST` no es local
- [x] **Despliegue**: `docs/despliegue.md` (systemd, nginx + Let's Encrypt o TLS nativo, instalación en el propio Plesk, actualizaciones) y `npm start` para producción

### 3.6 Mejoras futuras sugeridas

#### Prioridad alta

- [x] **Alertas SSL**: La campana lista certificados vencidos, no confiables y que vencen en ≤ 30 días; cada alerta abre `/ssl?q=<dominio>`
- [x] **Exportar dominios a CSV**: Botón en `/dominios` que exporta lo filtrado (todas las páginas); formato para Excel en español (`;`, coma decimal, BOM UTF-8)
- [x] **Exportar métricas del servidor**: Botón en `/servidor` que descarga una instantánea (una métrica por fila: CPU, RAM, disco, servicios); lo que Plesk no da queda vacío, no a 0

#### Prioridad media

- [x] **Gráficas históricas**: CPU, RAM y disco de las últimas 24 h o 7 días en `/servidor` (Recharts). El backend muestrea Plesk cada 5 min y guarda 7 días en `data/metrics-history.json`; `/api/server` reutiliza la última consulta para no aumentar la carga sobre Plesk
- [x] **Actividad reciente**: Tabla en `/servidor` con las últimas acciones del Registro de acciones de Plesk (XML API `event_log`): qué objeto se creó, cambió o borró, quién, cuándo y desde qué IP, con filtro por texto. `/api/server/activity` pide solo las últimas 200 y reutiliza la consulta 1 min. Requiere `PLESK_USER` y `PLESK_PASSWORD` de administrador
- [x] **Logs de errores**: Tarjeta «Registros del servidor» en `/servidor` con las últimas 200 líneas de los ficheros de `LOG_FILES` (nginx, Apache, Plesk…), con filtro por nivel (todo, errores y avisos, solo errores) y por texto. La API de Plesk no los expone: el backend los lee del disco (`server/services/logFiles.js`), así que requiere el panel en el mismo servidor y permiso de lectura (`docs/despliegue.md`)
- [x] **Notificaciones**: La campana avisa de servicios detenidos (salvo `PLESK_SERVICES_EXPECTED_STOPPED`), certificados SSL y dominios expirados, inactivos (salvo `PLESK_DOMAINS_EXPECTED_INACTIVE`) o que caducan en ≤ 30 días; críticos primero
- [x] **Dominios inactivos en la campana**: Aviso leve por cada dominio suspendido o desactivado (sus subdominios inactivos se agrupan en él); `PLESK_DOMAINS_EXPECTED_INACTIVE` excluye los que lo están a propósito, sus subdominios y sus alertas SSL
- [x] **Tests unitarios del servidor**: `server/test/` (seguridad, XML API, rutas); Vitest con proyectos `frontend` y `server`
- [x] **Tests de componentes**: `NotificationsMenu`, `DomainsTable`, `ServerStatus`, `DomainCard`, `Header` (búsqueda, refresco, menú de cuenta) y las páginas `Dominios` y `SSL` (filtros, `?q=`, paginación, CSV, renovar SSL) con Testing Library + user-event
- [x] **CD**: Cada merge a `main` con el CI en verde se despliega por SSH (`.github/workflows/deploy.yml`) con una clave restringida a `scripts/deploy.sh`, que actualiza, construye aparte, reinicia, comprueba `/api/health` y vuelve a la versión anterior si algo falla. Configuración en `docs/despliegue.md` §6; sin los secretos `DEPLOY_*` no hace nada

#### Prioridad baja

- [x] **Avisos por correo y Telegram**: el servidor avisa aunque nadie tenga el panel abierto. Cubre servicios detenidos (confirmados en 10 min), disco o RAM sobre el umbral (con histéresis), SSL vencido, no confiable o que vence en ≤ 14 días (comprobado cada 6 h) y Plesk sin responder 15 min. Un mensaje por cambio, recordatorio cada 24 h y aviso al resolverse; el estado persiste entre reinicios (`data/alerts-state.json`). Tarjeta en Configuración con canales, avisos activos y mensaje de prueba. Guía en `docs/despliegue.md` §7
- [x] **Multi-servidor**: varios Plesk desde un solo panel. Se añaden en Configuración (con prueba de conexión) y se cambia de uno a otro con el selector del menú. Guía en `docs/despliegue.md` §8
- [x] **PWA**: Instalable como app (`vite-plugin-pwa`, manifiesto con credenciales por la autenticación Basic, iconos en `public/`). Sin conexión abre con los últimos datos de la API guardados (≤ 24 h, NetworkFirst) y un aviso con su fecha (`OfflineBanner`, `src/lib/connection.ts`: el service worker marca las respuestas de caché con `X-Served-From-Cache`). Aviso de versión nueva tras cada despliegue (`UpdatePrompt`). Test contra la build de producción: `npm run test:e2e:pwa`
- [x] **Dashboard personalizable**: botón «Personalizar» en `/` para mostrar, ocultar, ordenar y elegir el ancho de los widgets (resumen, dominios, estado del servidor, histórico, actividad reciente y registros). Se guarda por navegador en `localStorage` (`src/lib/dashboardLayout.ts`, validado y completado con los valores por defecto), igual que la vista tarjetas/tabla. Los widgets ocultos no se montan ni piden datos

#### Descartado

- ~~**Tema claro/oscuro**~~: La aplicación es solo de modo oscuro por decisión de diseño (ver `CLAUDE.md`)

---

## 4. Comandos útiles

```sh
# Desarrollo (frontend + API en puerto 4080)
npm run dev

# Solo backend (API en puerto 3001 por defecto)
npm run dev:server

# Probar conexión Plesk
curl http://localhost:4080/api/plesk-test

# Build producción y arranque en modo producción (sirve dist/ + API, sin Vite)
npm run build
npm start

# Comprobaciones (las mismas que ejecuta el CI)
npm run typecheck
npm run lint
npm test             # Vitest, una pasada

# Tests E2E (Playwright, API mock). Primera vez: npx playwright install
npm run test:e2e
npm run test:e2e:ui   # Con interfaz
```

---

## 5. Estructura del proyecto

```text
edf-dashboard/
├── .github/
│   ├── workflows/ci.yml   # Tipos, lint, Vitest, build y E2E en cada PR y push a main
│   ├── workflows/deploy.yml          # Despliegue tras el CI en main (hasta tres intentos)
│   ├── workflows/deploy-attempt.yml  # Un intento por SSH
│   └── dependabot.yml     # Actualizaciones semanales de npm agrupadas
├── data/                  # Histórico, avisos y servers.json (credenciales); fuera de git
├── public/                # Logo e iconos
├── scripts/deploy.sh      # Despliegue en el servidor, con vuelta atrás
├── server/
│   ├── dev-server.js      # Servidor unificado (Vite + Express)
│   ├── index.js           # Solo API (modo separado)
│   ├── security.js        # Basic auth, dirección de escucha y TLS
│   ├── loginThrottle.js   # Bloqueo por contraseñas incorrectas
│   ├── test/              # Vitest (node)
│   ├── routes/
│   │   ├── app.js         # Monta las rutas /api tras basicAuth()
│   │   ├── domains.js     # /api/domains
│   │   ├── server.js      # /api/server (estado, histórico, actividad, logs)
│   │   ├── alerts.js      # /api/alerts
│   │   └── servers.js     # /api/servers
│   └── services/
│       ├── plesk.js       # Cliente API REST Plesk v2
│       ├── pleskXml.js    # Cliente XML API (estadísticas: CPU, RAM, disco, uptime, webspace)
│       ├── servers.js     # Servidor del .env y los añadidos en Configuración
│       ├── metricsHistory.js  # Muestreo cada 5 min
│       ├── alerts.js, alertMonitor.js, alertHistory.js, notifiers.js  # Avisos
│       ├── logFiles.js    # Final de los ficheros de LOG_FILES
│       └── sslCertificate.js
├── src/
│   ├── api/
│   │   ├── client.ts      # Cliente HTTP
│   │   └── queries.ts     # React Query hooks
│   ├── components/
│   │   ├── dashboard/     # Tarjetas y tablas: dominios, servidor, avisos, servidores, registros…
│   │   ├── layout/        # DashboardLayout, Header, NotificationsMenu, Sidebar, MobileNav, ServerSelector
│   │   ├── pwa/           # Aviso de versión nueva y de falta de conexión
│   │   └── ui/            # shadcn components
│   ├── data/
│   │   └── mockData.ts    # Datos de ejemplo
│   ├── lib/               # Lógica sin interfaz: formato, CSV, notificaciones, conexión, servidor elegido…
│   ├── test/              # Vitest (frontend): setup, tests de src/lib y de componentes
│   ├── pages/
│   │   ├── Index.tsx      # Dashboard
│   │   ├── Dominios.tsx   # /dominios
│   │   ├── SSL.tsx        # /ssl
│   │   ├── Servidor.tsx   # /servidor
│   │   ├── Configuracion.tsx  # /configuracion
│   │   ├── Perfil.tsx     # /perfil
│   │   ├── Ayuda.tsx      # /ayuda
│   │   └── NotFound.tsx
│   └── types/
│       └── domain.ts      # Domain, ServerStats
├── e2e/
│   ├── fixtures/api-mock.ts   # Mocks API para tests
│   └── *.spec.ts              # Un fichero por función (dominios, avisos, servidores, móvil…)
├── playwright.config.ts   # Config Playwright
├── .env                   # PLESK_URL, PLESK_API_KEY, PORT, etc.
├── README.md
├── docs/despliegue.md     # Guía de despliegue
├── AUDITORIA-WEB.md       # Auditoría calidad web
└── NOTEBOOK.md            # Este archivo
```

---

## 6. Historial de cambios relevantes

| Fecha | Cambio |
| ----- | ------ |
| — | Integración inicial con Plesk API |
| — | Soporte certificados autofirmados (`PLESK_INSECURE_SKIP_TLS`) |
| — | Normalización de IPs (objeto `{ipv4, netmask, interface, type}` → string) |
| — | Servidor unificado Vite + Express en mismo puerto |
| — | Endpoint `/api/plesk-test` para verificar conexión |
| — | SSL real: conexión HTTPS a cada dominio para obtener certificado (la API Plesk no lo expone) |
| — | Acciones menú: Abrir sitio, Configurar, Renovar SSL (usan PLESK_URL para panel) |
| — | URLs Plesk Obsidian: /smb/web/overview/id/{id}/type/{domain\|site}, /modules/sslit/index.php/index/certificate/id/{id} |
| — | Configurar: subdominios type=domain; dominios principales type=site (p. ej. ejemplo.com, multisitio) |
| — | Estadísticas reales: XML API con PLESK_USER/PLESK_PASSWORD — server.get_stat (CPU, RAM, disco, uptime), webspace.get (disco, tráfico por dominio) |
| — | Hostname dinámico en sidebar desde /api/server |
| — | Corrección CPU: según docs Plesk, l1 ya viene en % (0-100). Uso directo + cap 100 en pleskXml y server route |
| — | Página /servidor: vista detallada del estado del servidor |
| — | Búsqueda Header: navega a /dominios?q=; Dominios sincroniza búsqueda con URL |
| — | Terminal SSH: botón shell abre diálogo con comando `ssh root@host` y copiar (host desde PLESK_URL) |
| — | Configuración: sugerencias servidor (seguridad, backups, correo, DNS, API, etc.) |
| — | Ayuda: enlaces a docs.plesk.com, centro de ayuda, API REST |
| — | Terminal SSH: enlace a terminal web Plesk (/modules/ssh-terminal/) |
| — | Configuración: enlaces directos a Plesk (admin/domain/list, firewall, Fail2Ban, ModSecurity, etc.) |
| — | Añadir dominio: botón abre /admin/domain/list en Plesk |
| — | Menú usuario: Perfil → /perfil, Configuración → /configuracion, Cerrar sesión (toast + home) |
| — | Botón Refresh: invalida queries y muestra toast |
| — | Campana notificaciones: dropdown con placeholder "No hay notificaciones nuevas" |
| — | Perfil: datos reales del admin desde /api/user (Plesk clients o PLESK_USER) |
| — | Configuración: gestión de usuarios (lista desde /api/clients, enlaces a Plesk para crear/editar) |
| — | Configuración: sección servidor restaurada (Seguridad, BD, Correo, Backups, Tareas, DNS, API) |
| — | Seguridad: Imunify 360 en lugar de "Seguridad (en general)" |
| — | DNS y red: Monitoring en lugar de "Servidores DNS (en general)" |
| — | Refresco automático: polling 30 s en useDomains, useServerStats, useClients |
| — | Filtros en Dominios: estado, SSL, subdominios (Select); ordenación en tabla (cabeceras clicables) |
| — | Tests E2E: Playwright, e2e/fixtures/api-mock.ts, app.spec (navegación), dominios.spec (lista, búsqueda, vista) |
| — | Paginación: 20 por página, controles prev/next, números de página, "Mostrando X-Y de Z dominios" |
| — | Accesibilidad: enlace Saltar al contenido (DashboardLayout), lang="es" (index.html), aria-label en búsquedas (Header, Dominios) |
| — | CPU mejorada: detección automática load average vs % (l1>100, decimales en 0.1–20), `PLESK_CPU_CORES` en .env, `cpuUsageNote` (exact/estimated), tooltip en ServerStatus |
| — | Auditoría web: AUDITORIA-WEB.md; corrección MD060 tablas markdown |
| — | .gitignore: playwright-report/, test-results/; dejar de rastrear reportes generados por Playwright |
| — | Puerto del servidor unificado: 3002 → 4080; refresco automático: 30 s → 5 min (un intervalo menor dispara Fail2Ban en Plesk) |
| 2026-12-03 | Corrección de bugs de la revisión de Codex (incluida la adversarial); acceso al proxy con Basic auth y TLS (`server/security.js`) |
| 2026-12-03 | Estado real de los servicios, `PLESK_SERVICES_EXPECTED_STOPPED` y documentación de Imunify360; retirada de datos personales |
| 2026-12-03 – 12-07 | Subidas de versión mayor: Vite 8, React Router 7 → 8, ESLint 10, React 19, Tailwind CSS 4, TypeScript 6 |
| 2026-12-04 | CI con GitHub Actions (tipos, lint, Vitest, build, E2E) y Dependabot semanal con grupos |
| 2026-12-04 | Limpieza: código, dependencias y restos de plantilla sin uso; 3 errores de ESLint corregidos |
| 2026-12-05 | Rendimiento: cada página se carga bajo demanda con `React.lazy` |
| 2026-12-08 | Alertas SSL en la campana (el punto rojo ya no sale siempre); `/ssl` acepta `?q=` |
| 2026-12-08 | Tests unitarios del servidor: 40 tests de `security.js`, `pleskXml.js` y rutas |
| 2026-12-08 | Exportación de dominios a CSV; etiquetas de estado compartidas en `src/lib/statusLabels.ts` |
| 2026-12-08 | Tests de componentes (Testing Library); el disco por dominio pasa de MB a GB con 1024, como el backend (antes 1000) |
| 2026-12-08 | Guía de despliegue (`docs/despliegue.md`), `npm start` para producción y `VITE_API_URL` documentada |
| 2026-12-08 | Campana ampliada: servicios detenidos y caducidad de dominios además de SSL (`src/lib/notifications.ts`, `NotificationsMenu`) |
| 2026-12-15 | Exportación de las métricas del servidor a CSV (`src/lib/serverCsv.ts`) |
| 2026-12-15 | Dominios inactivos en la campana, con `PLESK_DOMAINS_EXPECTED_INACTIVE` para excluir los que lo están a propósito |
| 2026-12-17 | Tests de componentes de `DomainCard`, `Header` y las páginas `Dominios` y `SSL` (28 tests nuevos) |
| 2026-12-17 | Histórico de CPU, RAM y disco: muestreador en el backend (`server/services/metricsHistory.js`), `/api/server/history` y gráficas en `/servidor` con Recharts |
| 2026-12-20 | Logo nuevo (servidor en 3D) en la pestaña, la app instalada y el menú, que ahora dice «EDF Dashboard» |
| 2026-12-20 | Bloqueo temporal de la IP tras 10 contraseñas incorrectas (`server/loginThrottle.js`) |
| 2026-12-20 | Panel utilizable en móvil y tableta: por debajo de 1024 px el menú lateral se abre con un botón (`MobileNav`) en vez de ocupar 256 px fijos |
| 2026-12-20 | Avisos: historial de los últimos 50 mensajes en Configuración y cada envío en el log; el nombre del servidor ya no sale como enlace en Telegram |
| 2026-12-20 | Varios servidores Plesk: se añaden en Configuración, con selector en el menú, e histórico y avisos de cada uno (`server/services/servers.js`) |
| 2026-12-20 | Despliegue: hasta dos reintentos desde otra máquina si SSH no llega a conectar (`deploy-attempt.yml`) |
| 2026-12-20 | `PLESK_PUBLIC_URL`: los enlaces a Plesk y el comando SSH ya no usan `localhost` cuando el panel está en el propio servidor |
| 2027-01-01 | **Cerrar sesión** cierra la sesión de verdad (`server/logout.js`, `src/lib/session.ts`): antes solo mostraba el mensaje y el navegador seguía recordando la contraseña |
| 2026-12-31 | Avisos de webs caídas o con error (`server/services/webCheck.js`, cada 5 min) y de la caducidad del certificado del propio Plesk, que venció el 30 de diciembre sin que el panel lo dijera |
| 2026-12-31 | Actualizaciones de WordPress que no se comunicaban: aviso por Telegram y correo de cada una (una vez), también las del propio WordPress; aviso de las webs que no se pueden leer; el widget señala esas webs, las que llevan más de 2 días sin buscar actualizaciones y las revisiones fallidas; un fallo de Wordfence ya no las bloquea |
| 2026-12-30 | Widget **Actualizaciones de WordPress** en el panel principal: plugins y temas con versión nueva en cada web, según la última comprobación de cada WordPress. La lista ya no fuerza esa comprobación (`--skip-update-check`), que borraba los avisos de actualización de los plugins de pago |
| 2026-12-22 | Tarjeta **Plugins de WordPress**: lo mismo que el script desde el panel, con subida del ZIP, confirmación escribiendo el slug y aviso por Telegram y correo (`server/services/wpPlugins.js`) |
| 2026-12-22 | La tarjeta busca y actualiza también **temas** (Divi): `wp theme install --force`, sin activarlos nunca |
| 2026-12-22 | `scripts/wp-plugin-update.sh`: busca un plugin en todas las webs de WP Toolkit y lo actualiza con un ZIP ([guía](docs/actualizar-plugins.md)) |
| 2026-12-22 | Vulnerabilidades de WordPress: inventario de WP Toolkit cruzado con Wordfence Intelligence cada 12 h, tarjeta en `/servidor` y avisos de lo crítico y alto (`server/services/wordpress.js`) |
| 2026-12-19 | Avisos: el mensaje de cierre distingue lo resuelto (✅) de lo que ya no se vigila (🔕), y un dato que falta ya no cierra el aviso |
| 2026-12-19 | Avisos por correo y Telegram (servicios, disco/RAM, SSL, Plesk caído) con antirrepetición y mensaje de prueba. Corregido `networkMode: 'always'`, que no había llegado a `App.tsx` con la PWA |
| 2026-12-18 | Panel principal personalizable: widgets visibles, orden y ancho, guardados en el navegador |
| 2026-12-18 | `overrides` de `glob` (14) y `minimatch` (11) en `workbox-build`/`filelist`: cierran 3 alertas de Dependabot (solo de build) que Dependabot no podía actualizar |
| 2026-12-18 | PWA: instalable, modo sin conexión con los últimos datos guardados y aviso de versión nueva |
| 2026-12-18 | Despliegue automático: `scripts/deploy.sh` (con vuelta atrás) y workflow `deploy.yml` por SSH tras el CI |
| 2026-12-18 | Registros del servidor en `/servidor`: final de los logs de `LOG_FILES` (`logFiles.js`, `/api/server/logs`, `LogsCard`) |
| 2026-12-18 | Actividad reciente en `/servidor`: Registro de acciones de Plesk (`getActionLog` en `pleskXml.js`, `/api/server/activity`, `ActivityLogCard`) |

---

### Rama feature/ssl — concluida

**Resumen de la rama**: SSL real por dominio, estadísticas servidor/dominios vía XML API, hostname dinámico, corrección métrica CPU.

### Rama feature/terminal-config-ayuda — concluida (fusionada)

**Resumen de la rama**: Terminal SSH (web + comando), páginas Configuración y Ayuda, enlaces Plesk, botón Añadir dominio, Perfil con datos reales, Configuración usuarios+servidor.

### Última actualización

1 de enero de 2027 — Cerrar sesión funciona. Antes: avisos de webs caídas y del certificado de Plesk. Antes: avisos de las actualizaciones de WordPress y de las webs que no se pueden leer. Antes: actualizaciones de WordPress en el panel principal. Antes: plugins de WordPress: buscar y actualizar con un ZIP desde el panel. Antes: vulnerabilidades de WordPress (WP Toolkit + Wordfence). Antes: varios servidores, avisos por Telegram y correo con historial, bloqueo por intentos, móvil, logo nuevo, reintentos del despliegue y `PLESK_PUBLIC_URL`.
