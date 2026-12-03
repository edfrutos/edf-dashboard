# GEMINI.md — Contexto del Proyecto EDF Dashboard

Este archivo proporciona el contexto necesario para trabajar en el proyecto **EDF Dashboard**, un panel de administración web para servidores **Plesk**.

## 🚀 Resumen del Proyecto

**EDF Dashboard** es una aplicación full-stack que permite visualizar y gestionar dominios, certificados SSL y métricas de servidores Plesk en tiempo real.

-   **Frontend**: React 18 (TypeScript), Vite, Tailwind CSS, shadcn/ui, TanStack Query (React Query).
-   **Backend**: Express 5 (Node.js) actuando como proxy para la API de Plesk (REST v2 y XML API).
-   **Integración**: Soporta conexión en vivo con Plesk mediante API Key o credenciales de administrador (para métricas avanzadas). Incluye un fallback a datos locales (`mockData.ts`) si el servidor no está configurado.

## 🏗️ Arquitectura y Estructura

### Backend (`/server`)
-   `dev-server.js`: Servidor unificado que sirve tanto la API como el frontend de Vite en el puerto **4080**.
-   `index.js`: Servidor de solo API (puerto **3001**).
-   `services/plesk.js`: Cliente para la API REST v2 de Plesk.
-   `services/pleskXml.js`: Cliente para la XML API de Plesk (usado para estadísticas de CPU, RAM, Disco y Uptime).
-   `routes/`: Definición de endpoints para dominios y estado del servidor.

### Frontend (`/src`)
-   `api/client.ts`: Cliente de API centralizado que utiliza `fetch`.
-   `api/queries.ts`: Hooks de React Query para fetching de datos con refresco automático (5 min; un intervalo menor puede hacer que Fail2Ban o Imunify360 bloqueen la IP del dashboard).
-   `components/dashboard/`: Componentes principales como `DomainsTable`, `DomainCard` y `ServerStatus`.
-   `pages/`: Vistas de la aplicación (Panel, Dominios, SSL, Servidor, Configuración, Perfil, Ayuda).
-   `types/domain.ts`: Definiciones de TypeScript para los modelos de datos.

### Tests (`/e2e` y `/src/test`)
-   **E2E**: Playwright para pruebas de flujo completo con interceptación de API (mocks).
-   **Unitarios**: Vitest para pruebas de componentes y lógica.

## 🛠️ Comandos Clave

| Comando | Descripción |
| :--- | :--- |
| `npm run dev` | Inicia el servidor unificado (Frontend + API) en `http://localhost:4080` |
| `npm run dev:server` | Inicia solo el backend en el puerto `3001` |
| `npm run build` | Genera el build de producción en `dist/` |
| `npm run test` | Ejecuta tests unitarios con Vitest |
| `npm run test:e2e` | Ejecuta tests de extremo a extremo con Playwright |
| `npm run lint` | Ejecuta el linter (ESLint) |

## ⚙️ Configuración (.env)

El proyecto requiere las siguientes variables de entorno para la integración real con Plesk:

```env
PLESK_URL=https://tu-servidor.plesk.page:8443
PLESK_API_KEY=tu-api-key-de-plesk
# Opcionales para estadísticas reales vía XML API
PLESK_USER=admin
PLESK_PASSWORD=tu-password
# Otras opciones
PLESK_INSECURE_SKIP_TLS=1
PORT=4080
```

## 📝 Convenciones de Desarrollo

1.  **Componentes UI**: Utilizar componentes de `src/components/ui/` (basados en shadcn/ui). No crear componentes base nuevos si ya existen.
2.  **Estado y Datos**: Usar siempre TanStack Query para el fetching de datos desde la API. El polling está configurado globalmente a 30 segundos.
3.  **Seguridad**: Nunca exponer credenciales en el frontend. Toda comunicación con Plesk debe pasar por el proxy del backend.
4.  **Estilo**: Seguir las convenciones de Tailwind CSS para el diseño. La aplicación es puramente en modo oscuro por diseño actual.
5.  **Seguimiento**: Consultar `NOTEBOOK.md` para ver el estado actual de las funcionalidades y tareas pendientes.
6.  **Calidad**: Revisar `AUDITORIA-WEB.md` para asegurar el cumplimiento de estándares de accesibilidad y rendimiento.

## 📂 Archivos de Documentación Relevantes

-   `README.md`: Instrucciones de inicio rápido e integración.
-   `NOTEBOOK.md`: Diario del proyecto, funcionalidades implementadas y TODOs.
-   `AUDITORIA-WEB.md`: Informe de accesibilidad (WCAG), rendimiento y SEO.
