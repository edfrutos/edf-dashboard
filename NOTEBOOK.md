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

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui, TanStack Query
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

- [x] **Servidor unificado**: `dev-server.js` — Express + Vite en el mismo puerto (3002)
- [x] **Rutas API**:
  - `GET /api/domains` — Lista de dominios con detalles
  - `GET /api/domains/:id` — Detalle de un dominio
  - `GET /api/server` — Estado del servidor
  - `GET /api/health` — Health check
  - `GET /api/plesk-test` — Prueba de conexión a Plesk
- [x] **Servicio Plesk** (`server/services/plesk.js`):
  - `getDomains()` — Lista dominios
  - `getDomainById(id)` — Detalle de dominio
  - `getServerInfo()` — Info del servidor
  - `getServerIps()` — IPs del servidor (normalizadas a string)
- [x] **Mapeo de datos**: Conversión de respuestas Plesk al formato del dashboard
- [x] **Soporte TLS**: `PLESK_INSECURE_SKIP_TLS=1` para certificados autofirmados

### 2.3 Integración Plesk

- [x] Variables de entorno: `PLESK_URL`, `PLESK_API_KEY`, `PLESK_INSECURE_SKIP_TLS`
- [x] Normalización de IPs en backend y frontend (objetos → strings)
- [x] Fallback a datos mock cuando la API falla o no está configurada

### 2.4 Documentación

- [x] README con instrucciones de integración Plesk
- [x] Comando `curl http://localhost:3002/api/plesk-test` para probar conexión

---

## 3. Lo que queda por hacer

### 3.1 Páginas y rutas

| Ruta | Estado | Notas |
| ---- | ------ | ----- |
| `/` (Panel) | ✅ Hecho | Dashboard principal |
| `/dominios` | ✅ Hecho | Página dedicada con búsqueda, tarjetas y tabla |
| `/ssl` | ❌ Pendiente | SSL/TLS — gestión de certificados |
| `/servidor` | ❌ Pendiente | Vista detallada del servidor |
| `/configuracion` | ❌ Pendiente | Configuración del dashboard |
| `/ayuda` | ❌ Pendiente | Ayuda / documentación |

### 3.2 Acciones no implementadas

- [ ] **Añadir dominio**: Botón en sidebar — sin lógica
- [ ] **Abrir sitio**: Menú contextual en `DomainCard` — sin acción
- [ ] **Configurar**: Menú contextual en `DomainCard` — sin acción
- [ ] **Renovar SSL**: Menú contextual en `DomainCard` — sin acción
- [ ] **Buscar dominio**: Campo de búsqueda en Header — sin filtrado

### 3.3 Datos y métricas

- [ ] **CPU / RAM / Disco reales**: Actualmente se muestran valores fijos (0 % / 0 GB). La API de Plesk puede no exponerlos directamente; revisar endpoints disponibles
- [ ] **Hostname dinámico en sidebar**: Ahora hardcoded `srv-plesk-01.ejemplo.es` — usar datos de `/api/server`
- [ ] **Uptime del servidor**: Campo `uptime` devuelve `N/A` — verificar si Plesk lo expone

### 3.4 Mejoras sugeridas

- [ ] **Refresco automático**: Polling o WebSocket para actualizar datos sin recargar
- [ ] **Filtros en tabla**: Por estado, SSL, subdominios
- [ ] **Ordenación**: En tabla de dominios
- [ ] **Paginación**: Si hay muchos dominios
- [ ] **Tests E2E**: Pruebas de integración con API mock
- [ ] **Variables de entorno**: Documentar `VITE_API_URL` si se usa API en otro puerto

### 3.5 Seguridad y despliegue

- [ ] **API Key en frontend**: No exponer `PLESK_API_KEY` — el proxy backend ya evita esto
- [ ] **HTTPS en producción**: Configurar certificado para el dashboard
- [ ] **Autenticación**: Si el dashboard debe ser privado, añadir login

---

## 4. Comandos útiles

```sh
# Desarrollo (frontend + API en puerto 3002)
npm run dev

# Solo backend (API en puerto 3001 por defecto)
npm run dev:server

# Probar conexión Plesk
curl http://localhost:3002/api/plesk-test

# Build producción
npm run build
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
│       └── plesk.js       # Cliente API Plesk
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
│   │   └── NotFound.tsx
│   └── types/
│       └── domain.ts      # Domain, ServerStats
├── .env                   # PLESK_URL, PLESK_API_KEY, PORT, etc.
├── README.md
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

---

### Última actualización

Marzo 2025
