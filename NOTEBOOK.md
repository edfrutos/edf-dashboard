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
| **Tema oscuro** | Interfaz con tema oscuro y componentes shadcn/ui |

### Stack técnico

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS 4, shadcn/ui, TanStack Query
- **Backend**: Express 5, Node.js
- **API Plesk**: REST API v2 (HTTPS, API Key)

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

### 2.3 Integración Plesk

- [x] Variables de entorno: `PLESK_URL`, `PLESK_API_KEY`, `PLESK_INSECURE_SKIP_TLS`, `PLESK_USER`, `PLESK_PASSWORD` (opcionales, para XML API), `PLESK_CPU_CORES` (núcleos para load average), `DEBUG_PLESK_CPU=1` (depuración CPU)
- [x] CPU: heurística l1 (% vs load average): l1>100 → load×100; decimales en (0.1,20) → load average. API devuelve `cpuUsageNote` (exact/estimated). Tooltip en barra CPU según origen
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

- [x] **Añadir dominio**: Abre /admin/domain/list en Plesk (requiere PLESK_URL)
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
- [ ] **Variables de entorno**: Documentar `VITE_API_URL` si se usa API en otro puerto

### 3.5 Seguridad y despliegue

- [ ] **API Key en frontend**: No exponer `PLESK_API_KEY` — el proxy backend ya evita esto
- [ ] **HTTPS en producción**: Configurar certificado para el dashboard
- [ ] **Autenticación**: Si el dashboard debe ser privado, añadir login

### 3.6 Mejoras futuras sugeridas

#### Prioridad alta

- [ ] **Alertas SSL**: Notificaciones cuando un certificado vaya a expirar en <30 días
- [ ] **Exportar datos**: Exportar dominios o métricas a CSV/Excel
- [ ] **Tema claro/oscuro**: Selector de tema en lugar de solo oscuro

#### Prioridad media

- [ ] **Gráficas históricas**: CPU, RAM y disco en el tiempo (si hay datos históricos)
- [ ] **Logs recientes**: Últimos accesos o errores del servidor
- [ ] **Notificaciones reales**: Campana con alertas (SSL, dominios inactivos, etc.)
- [ ] **CI/CD**: GitHub Actions para tests E2E y despliegue

#### Prioridad baja

- [ ] **Multi-servidor**: Gestionar varios Plesk desde un solo dashboard
- [ ] **PWA**: Instalación como app y modo offline básico
- [ ] **Dashboard personalizable**: Widgets configurables en el panel principal

---

## 4. Comandos útiles

```sh
# Desarrollo (frontend + API en puerto 4080)
npm run dev

# Solo backend (API en puerto 3001 por defecto)
npm run dev:server

# Probar conexión Plesk
curl http://localhost:4080/api/plesk-test

# Build producción
npm run build

# Tests E2E (Playwright, API mock). Primera vez: npx playwright install
npm run test:e2e
npm run test:e2e:ui   # Con interfaz
```

---

## 5. Estructura del proyecto

```text
edf-dashboard/
├── server/
│   ├── dev-server.js      # Servidor unificado (Vite + Express)
│   ├── index.js           # Solo API (modo separado)
│   ├── routes/
│   │   ├── domains.js     # /api/domains
│   │   └── server.js      # /api/server
│   └── services/
│       ├── plesk.js       # Cliente API REST Plesk v2
│       ├── pleskXml.js    # Cliente XML API (estadísticas: CPU, RAM, disco, uptime, webspace)
│       └── sslCertificate.js
├── src/
│   ├── api/
│   │   ├── client.ts      # Cliente HTTP
│   │   └── queries.ts     # React Query hooks
│   ├── components/
│   │   ├── dashboard/     # DomainCard, DomainsTable, ServerStatus, StatsCard
│   │   ├── layout/        # DashboardLayout, Header, Sidebar
│   │   └── ui/            # shadcn components
│   ├── data/
│   │   └── mockData.ts    # Datos de ejemplo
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
│   ├── app.spec.ts            # Tests navegación
│   └── dominios.spec.ts       # Tests lista, búsqueda, vista
├── playwright.config.ts   # Config Playwright
├── .env                   # PLESK_URL, PLESK_API_KEY, PORT, etc.
├── README.md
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

---

### Rama feature/ssl — concluida

**Resumen de la rama**: SSL real por dominio, estadísticas servidor/dominios vía XML API, hostname dinámico, corrección métrica CPU.

### Rama feature/terminal-config-ayuda — concluida (fusionada)

**Resumen de la rama**: Terminal SSH (web + comando), páginas Configuración y Ayuda, enlaces Plesk, botón Añadir dominio, Perfil con datos reales, Configuración usuarios+servidor.

### Última actualización

Marzo 2026 — CPU mejorada, auditoría web, accesibilidad. Tests E2E (Playwright). .gitignore: playwright-report/, test-results/; reportes generados fuera de control de versiones.
