# EDF Dashboard

[![CI](https://github.com/edfrutos/edf-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/edfrutos/edf-dashboard/actions/workflows/ci.yml)

Panel de administración para servidores **Plesk**: dominios, certificados SSL, tráfico y estado del servidor (CPU, RAM, disco, servicios). Si Plesk no está configurado o no responde, muestra datos de ejemplo.

**Stack:** React 19 + TypeScript, Vite, Tailwind CSS 4, shadcn/ui, TanStack Query · Express 5 como proxy hacia las API REST y XML de Plesk.

## Puesta en marcha

Requisitos: Node.js 22.22 o superior.

```sh
npm install
cp .env.example .env   # y rellena los datos de tu Plesk
npm run dev            # frontend + API en http://localhost:4080
```

Variables mínimas en `.env`:

```sh
PLESK_URL=https://tu-servidor:8443
PLESK_API_KEY=tu-api-key        # REST v2: dominios y SSL
PLESK_USER=admin                # XML API: CPU, RAM, disco, servicios
PLESK_PASSWORD=tu-password
```

El resto de opciones (TLS autofirmado, formato de CPU, servicios detenidos a propósito, acceso desde la red con autenticación y HTTPS…) están documentadas en [`.env.example`](.env.example).

**Probar la conexión con Plesk:**

```sh
curl http://localhost:4080/api/plesk-test
```

Si falla, revisa `PLESK_URL`, `PLESK_API_KEY` y que la API key no tenga restricción de IP.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor unificado (frontend + API) en el puerto 4080 |
| `npm run dev:server` | Solo la API, en el puerto 3001 |
| `npm run build` | Build de producción en `dist/` |
| `npm start` | Producción: sirve `dist/` y la API en el puerto 4080 (requiere `npm run build`) |
| `npm run typecheck` | Comprobación de tipos (app y servidor) |
| `npm run lint` | ESLint |
| `npm test` | Tests unitarios (Vitest) |
| `npm run test:e2e` | Tests E2E (Playwright; la primera vez: `npx playwright install chromium`) |

## Seguridad

- Las credenciales de Plesk nunca llegan al navegador: todo pasa por el proxy Express.
- Por defecto el servidor solo escucha en `127.0.0.1`. Para exponerlo en la red son obligatorias las credenciales (`DASHBOARD_USER`/`DASHBOARD_PASSWORD`) y TLS (`TLS_CERT_FILE`/`TLS_KEY_FILE`); sin ellas no arranca.

## Despliegue

Para dejarlo funcionando de forma permanente (servicio systemd, nginx con HTTPS o HTTPS nativo, instalación en el propio servidor Plesk y actualizaciones), consulta [`docs/despliegue.md`](docs/despliegue.md).

`VITE_API_URL` solo hace falta si el frontend y la API se publican en orígenes distintos; se fija al hacer la build. Detalles en la misma guía.

## Mantenimiento

- **CI** (GitHub Actions): tipos, lint, tests, build y E2E en cada PR y en cada push a `main`.
- **Dependabot**: alertas y PR de seguridad automáticos, más un PR semanal (lunes) con las actualizaciones menores agrupadas.

Documentación para agentes y estado del proyecto: [`CLAUDE.md`](CLAUDE.md), [`NOTEBOOK.md`](NOTEBOOK.md).
