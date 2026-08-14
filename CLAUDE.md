# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Qué es este proyecto

**EDF Dashboard** es un panel de administración web full-stack para servidores **Plesk**. Permite visualizar dominios, certificados SSL y métricas del servidor en tiempo real. Si el backend no está configurado, cae automáticamente a datos de ejemplo (`src/data/mockData.ts`).

Stack: React 18 + TypeScript, Vite, Tailwind CSS, shadcn/ui, TanStack Query (frontend) · Express 5 + Node.js (backend proxy hacia la API de Plesk).

## Comandos esenciales

```bash
npm run dev          # Servidor unificado (frontend + API) en http://localhost:4080
npm run dev:server   # Solo el backend Express en puerto 3001
npm run build        # Build de producción en dist/
npm run lint         # ESLint
npm run test         # Tests unitarios con Vitest (una sola pasada)
npm run test:watch   # Tests unitarios en modo watch
npm run test:e2e     # Tests E2E con Playwright (arranca el servidor solo si no está activo)
npm run test:e2e:ui  # Tests E2E con interfaz visual de Playwright
```

Primera vez con Playwright: `npx playwright install` (descarga navegadores).

## Arquitectura

### Backend (`/server`)

- `dev-server.js` — servidor **unificado** (ViteExpress): sirve la API Express y el frontend Vite en el mismo puerto (4080). Sin CORS, sin proxy. **Este es el proceso principal para desarrollo.**
- `index.js` — solo API, puerto 3001 (uso con `dev:server`).
- `services/plesk.js` — cliente REST v2 de Plesk (axios + API Key). Errores de TLS autofirmado, ECONNREFUSED y 401 se manejan aquí.
- `services/pleskXml.js` — cliente XML API de Plesk. Necesario para CPU, RAM, disco y uptime (la REST v2 no expone estos datos). Requiere `PLESK_USER` + `PLESK_PASSWORD`.
- `routes/domains.js` y `routes/server.js` — endpoints `/api/domains` y `/api/server`.

### Frontend (`/src`)

- `api/client.ts` — cliente de API centralizado con `fetch`. La base URL es `/api` (mismo origen) o `VITE_API_URL`.
- `api/queries.ts` — todos los hooks de React Query. Polling cada **5 minutos** (un intervalo menor dispara Fail2Ban en Plesk). El flag `sessionStorage.useMockData=true` desactiva el fetching real y usa mock data.
- `types/domain.ts` — modelos `Domain` y `ServerStats`. Fuente de verdad de tipos compartidos.
- `data/mockData.ts` — datos de ejemplo usados como fallback cuando la API no responde.
- `components/dashboard/` — `DomainsTable`, `DomainCard`, `ServerStatus`, `StatsCard`, `StatusBadge`.
- `components/layout/` — `DashboardLayout`, `Header`, `Sidebar`.
- `pages/` — rutas: `/` (Index), `/dominios`, `/ssl`, `/servidor`, `/configuracion`, `/perfil`, `/ayuda`.

### Tests

- **Unitarios** (`src/test/`): Vitest + jsdom + Testing Library. Los tests van en `src/**/*.{test,spec}.{ts,tsx}`.
- **E2E** (`e2e/`): Playwright contra `http://localhost:4080`. Los mocks de API se definen en `e2e/fixtures/api-mock.ts`.

## Variables de entorno (`.env`)

```env
PLESK_URL=https://tu-servidor.plesk.page:8443
PLESK_API_KEY=tu-api-key-aqui
PLESK_USER=admin                  # Para estadísticas vía XML API
PLESK_PASSWORD=tu-password        # Para estadísticas vía XML API
PLESK_INSECURE_SKIP_TLS=1         # Si Plesk usa certificado autofirmado
PLESK_CPU_CORES=4                 # nproc del servidor (si Plesk devuelve load average)
DEBUG_PLESK_CPU=1                 # Muestra el valor raw de l1 en consola
PORT=4080
```

La Supabase integration (`src/integrations/supabase/`) está presente en el código pero no se usa activamente; las variables `VITE_SUPABASE_*` son opcionales.

## Convenciones clave

- **Componentes UI**: usar exclusivamente los de `src/components/ui/` (shadcn/ui). No crear primitivos nuevos si ya existen.
- **Datos**: toda llamada a la API pasa por los hooks de `api/queries.ts`. No llamar `api/client.ts` directamente desde páginas.
- **Seguridad**: las credenciales de Plesk nunca llegan al frontend; toda comunicación con Plesk pasa por el proxy del backend.
- **Modo oscuro**: la aplicación es puramente dark-mode; no añadir lógica de tema claro.
- **Estado del proyecto**: consultar `NOTEBOOK.md` para funcionalidades implementadas y TODOs activos.
