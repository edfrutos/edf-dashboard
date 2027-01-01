# EDF Dashboard

[![CI](https://github.com/edfrutos/edf-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/edfrutos/edf-dashboard/actions/workflows/ci.yml)

Panel de administración para servidores **Plesk**: dominios, certificados SSL, tráfico y estado del servidor (CPU, RAM, disco, servicios). Si Plesk no está configurado o no responde, muestra datos de ejemplo.

- **Dominios y SSL:** filtros, búsqueda, exportación a CSV y enlaces directos a Plesk.
- **Servidor:** estado de los servicios, histórico de CPU, RAM y disco (7 días), actividad reciente y registros.
- **Avisos** por Telegram y correo cuando se cae una web o da error, se detiene un servicio, se llena el disco, vence un certificado (también el de Plesk) o Plesk no responde.
- **Vulnerabilidades de WordPress:** revisa cada 12 h los plugins, temas y versiones de WordPress de WP Toolkit con la base de Wordfence, y avisa de los fallos críticos y altos.
- **Plugins y temas de WordPress:** busca en qué webs está un plugin o tema (Divi incluido) y lo actualiza en todas con su ZIP, desde el panel o con `scripts/wp-plugin-update.sh` ([guía](docs/actualizar-plugins.md)).
- **Varios servidores Plesk**, que se añaden desde Configuración.
- **Móvil y escritorio:** se instala como app y, sin conexión, enseña los últimos datos. El panel principal se puede personalizar.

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

Si el panel está en el mismo servidor que Plesk y `PLESK_URL` es `https://localhost:8443`, añade `PLESK_PUBLIC_URL` con la dirección que abres en el navegador: la usan los enlaces a Plesk y el comando SSH.

El resto de opciones (TLS autofirmado, formato de CPU, servicios detenidos a propósito, registros, avisos, acceso desde la red con autenticación y HTTPS…) están documentadas en [`.env.example`](.env.example).

**Probar la conexión con Plesk:**

```sh
curl http://localhost:4080/api/plesk-test
```

Si falla, revisa `PLESK_URL`, `PLESK_API_KEY` y que la API key admita la IP desde la que se conecta el panel.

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
| `npm run test:e2e:pwa` | Tests de la app instalable, contra la build de producción |

## Seguridad

- Las credenciales de Plesk nunca llegan al navegador: todo pasa por el proxy Express.
- Por defecto el servidor solo escucha en `127.0.0.1`. Para exponerlo en la red son obligatorias las credenciales (`DASHBOARD_USER`/`DASHBOARD_PASSWORD`) y TLS (`TLS_CERT_FILE`/`TLS_KEY_FILE`); sin ellas no arranca.
- Tras 10 contraseñas distintas incorrectas en 15 minutos, la IP queda bloqueada otros 15.
- **Cerrar sesión** (menú de usuario) hace que el navegador olvide la contraseña y borra los datos guardados para verlos sin conexión. El navegador vuelve a pedir la contraseña en ese momento: pulsa **Cancelar** para salir.
- Las credenciales de los servidores añadidos desde la web se guardan sin cifrar en `data/servers.json` (permisos `600`). Trata ese fichero como el `.env`.

## Despliegue

Para dejarlo funcionando de forma permanente (servicio systemd, nginx con HTTPS o HTTPS nativo, instalación en el propio servidor Plesk, avisos, varios servidores y actualizaciones), consulta [`docs/despliegue.md`](docs/despliegue.md).

`VITE_API_URL` solo hace falta si el frontend y la API se publican en orígenes distintos; se fija al hacer la build. Detalles en la misma guía.

## Mantenimiento

- **CI** (GitHub Actions): tipos, lint, tests, build y E2E en cada PR y en cada push a `main`.
- **CD**: cada merge a `main` con el CI en verde se despliega solo por SSH, si están los secretos `DEPLOY_*`. Si el despliegue falla, vuelve a la versión anterior.
- **Dependabot**: alertas y PR de seguridad automáticos, más un PR semanal (lunes) con las actualizaciones menores agrupadas.

Documentación para agentes y estado del proyecto: [`CLAUDE.md`](CLAUDE.md), [`NOTEBOOK.md`](NOTEBOOK.md).
