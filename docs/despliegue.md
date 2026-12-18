# Despliegue

Guía de referencia para dejar el panel funcionando de forma permanente en un servidor Linux. Hay dos opciones:

- **A. Detrás de un proxy HTTPS** (recomendada). El panel escucha solo en `127.0.0.1` y un nginx con Let's Encrypt lo publica. El certificado se renueva sin reiniciar el panel.
- **B. HTTPS nativo.** El propio panel sirve HTTPS con `TLS_CERT_FILE` y `TLS_KEY_FILE`. No necesita nada más, pero hay que reiniciarlo cada vez que se renueva el certificado.

En los dos casos el panel tiene que llevar **contraseña** (`DASHBOARD_USER` y `DASHBOARD_PASSWORD`): da acceso a los datos de todos los dominios de Plesk.

## 1. Instalar y construir

Requisitos: Node.js 22.22 o superior y git.

```sh
sudo useradd --system --create-home --home-dir /opt/edf-dashboard edf-dashboard
sudo -u edf-dashboard git clone https://github.com/edfrutos/edf-dashboard.git /opt/edf-dashboard/app
cd /opt/edf-dashboard/app
sudo -u edf-dashboard npm ci
sudo -u edf-dashboard npm run build
sudo -u edf-dashboard npm prune --omit=dev   # opcional: en producción no hacen falta Vite ni las herramientas de test
```

`npm start` arranca el servidor en modo producción (`NODE_ENV=production`): sirve la build de `dist/` y la API en el mismo puerto, sin Vite. Si falta `dist/`, avisa de que no encuentra los ficheros estáticos: hay que ejecutar antes `npm run build`.

## 2. Configurar `.env`

```sh
sudo -u edf-dashboard cp .env.example .env
sudo chmod 600 .env
```

Valores mínimos:

```sh
PLESK_URL=https://tu-servidor:8443
PLESK_API_KEY=…
PLESK_USER=admin
PLESK_PASSWORD=…

PORT=4080
DASHBOARD_USER=admin
DASHBOARD_PASSWORD=una-contraseña-larga-y-única
```

- **Opción A**: deja `HOST` sin definir. El panel escucha solo en `127.0.0.1`.
- **Opción B**: añade `HOST=0.0.0.0`, `TLS_CERT_FILE` y `TLS_KEY_FILE`. Si falta la contraseña o el certificado, el servidor **no arranca**: es intencionado.

> **Si el panel está en el mismo servidor que Plesk**, puedes usar `PLESK_URL=https://localhost:8443` con `PLESK_INSECURE_SKIP_TLS=1` (el certificado de Plesk no es para `localhost`). Así las peticiones no salen a la red, y no hace falta ponerle restricción de IP a la API key ni preocuparse de que Fail2Ban o Imunify360 bloqueen la IP del panel.

## 3. Servicio systemd

`/etc/systemd/system/edf-dashboard.service`:

```ini
[Unit]
Description=EDF Dashboard (panel de Plesk)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=edf-dashboard
# El .env se lee del directorio de trabajo
WorkingDirectory=/opt/edf-dashboard/app
Environment=NODE_ENV=production
ExecStart=/usr/bin/node server/dev-server.js
Restart=on-failure
RestartSec=5
# Endurecimiento básico
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/edf-dashboard/app
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

Ajusta la ruta de `node` si no es `/usr/bin/node` (compruébala con `which node`). En la opción B, si los certificados están fuera de `/opt/edf-dashboard`, el usuario `edf-dashboard` tiene que poder leerlos.

**Histórico de métricas.** Con `PLESK_USER` y `PLESK_PASSWORD` configurados, el servidor consulta Plesk cada 5 minutos (aunque nadie tenga el panel abierto) y guarda 7 días de CPU, RAM y disco en `data/metrics-history.json`, dentro del directorio de la aplicación. `ReadWritePaths` ya permite escribirlo, y `git pull` no lo toca (`data/` está en `.gitignore`). Si borras el directorio o reinstalas en otra ruta, el histórico empieza de cero. En los registros verás `[metrics] Histórico de métricas en …` al arrancar.

**Registros del servidor (`LOG_FILES`).** La tarjeta «Registros del servidor» de `/servidor` muestra las últimas 200 líneas de los ficheros que enumeres en `LOG_FILES` (solo esos; el navegador no puede pedir otras rutas):

```sh
LOG_FILES=nginx=/var/log/nginx/error.log,Apache=/var/log/apache2/error.log,Plesk=/var/log/plesk/panel.log
```

En CentOS/AlmaLinux el log de Apache es `/var/log/httpd/error_log`. Los de cada dominio están en `/var/www/vhosts/system/<dominio>/logs/error_log`.

El usuario `edf-dashboard` tiene que poder leerlos. Compruébalo con `sudo -u edf-dashboard head -1 /var/log/nginx/error.log`; si responde *Permission denied*, mira el grupo del fichero con `ls -l`:

- **Si el grupo es `adm`** (lo normal en Debian y Ubuntu para nginx y Apache), añade `SupplementaryGroups=adm` en la sección `[Service]` del servicio. Equivale a `sudo usermod -aG adm edf-dashboard`, pero solo afecta al panel.
- **Si no**, da permiso de lectura con ACL. Con `-d` también valen para los ficheros nuevos que cree la rotación de logs:

  ```sh
  sudo setfacl -m u:edf-dashboard:x /var/log/plesk          # poder entrar en el directorio
  sudo setfacl -m u:edf-dashboard:r /var/log/plesk/panel.log
  sudo setfacl -d -m u:edf-dashboard:r /var/log/plesk       # ficheros futuros
  ```

`ProtectSystem=strict` no impide leer `/var/log`: solo bloquea la escritura. Tras cambiar el servicio, `sudo systemctl daemon-reload && sudo systemctl restart edf-dashboard`. Si un fichero no se puede leer, la tarjeta lo dice y en `journalctl -u edf-dashboard` aparece `[logs] … no tiene permiso de lectura`.

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now edf-dashboard
journalctl -u edf-dashboard -f     # registros
curl http://127.0.0.1:4080/api/health
```

## 4. Opción A: nginx con HTTPS

Con un subdominio, por ejemplo `panel.ejemplo.es`, que apunte al servidor:

```nginx
server {
    # Con nginx ≥ 1.25.1 se prefiere «listen 443 ssl;» + «http2 on;»
    listen 443 ssl http2;
    server_name panel.ejemplo.es;

    ssl_certificate     /etc/letsencrypt/live/panel.ejemplo.es/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/panel.ejemplo.es/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:4080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        # Primera carga del panel: comprobar el SSL de todos los dominios puede tardar
        proxy_read_timeout 120s;
    }
}

server {
    listen 80;
    server_name panel.ejemplo.es;
    return 301 https://$host$request_uri;
}
```

Para el certificado: `sudo certbot --nginx -d panel.ejemplo.es`. Certbot lo renueva solo, y el panel no se entera porque no maneja el certificado.

> **En un servidor con Plesk**, no edites la configuración de nginx a mano: Plesk la regenera. Crea el subdominio en Plesk, activa Let's Encrypt desde **SSL/TLS** y añade el bloque `location / { … }` de arriba en **Configuración de Apache y nginx → Directivas adicionales de nginx** (*Apache & nginx Settings → Additional nginx directives*). Si Plesk se queja de que `location /` ya existe, desactiva el modo proxy (*Proxy mode*) en esa misma pantalla.

## 5. Actualizar

```sh
cd /opt/edf-dashboard/app
sudo -u edf-dashboard git pull
sudo -u edf-dashboard npm ci
sudo -u edf-dashboard npm run build
sudo -u edf-dashboard npm prune --omit=dev   # si lo usaste al instalar
sudo systemctl restart edf-dashboard
```

## Frontend y API en orígenes distintos (`VITE_API_URL`)

No hace falta en ninguna de las dos opciones anteriores: el frontend llama a `/api` en su mismo origen. Solo sirve si publicas el frontend (`dist/`) en un sitio y la API (`npm run dev:server`, `server/index.js`) en otro:

- `VITE_API_URL` es la URL base de la API, **con** `/api` al final (p. ej. `https://api.ejemplo.es/api`). Se lee **al hacer la build** (`VITE_API_URL=… npm run build`); cambiarla en el servidor no tiene efecto hasta volver a construir.
- En el servidor de la API, `CORS_ORIGIN` tiene que incluir el origen del frontend; si no, el navegador bloquea las respuestas.
- Las peticiones van con `credentials: 'include'`, pero el navegador solo envía la contraseña Basic si ya se autenticó antes en el origen de la API. Por eso es más sencillo servirlo todo desde el mismo origen.
