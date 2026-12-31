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
```

`npm start` arranca el servidor en modo producción (`NODE_ENV=production`): sirve la build de `dist/` y la API en el mismo puerto, sin Vite. Si falta `dist/`, avisa de que no encuentra los ficheros estáticos: hay que ejecutar antes `npm run build`.

> **Ejecuta siempre como `edf-dashboard`** (`sudo -u edf-dashboard …`), nunca como root: un `dist/` o un `node_modules/` de root impide que el panel y `scripts/deploy.sh` los actualicen. No uses `npm prune --omit=dev`: quita Vite y después `npm run build` falla con `vite: not found`.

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
>
> En ese caso añade también `PLESK_PUBLIC_URL=https://tu-servidor:8443`, la dirección con la que abres Plesk en el navegador. La usan los enlaces a Plesk y el comando SSH; sin ella, esos enlaces salen desactivados.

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
# Para actualizar plugins desde el panel: PrivateTmp=false y /tmp en ReadWritePaths (docs/actualizar-plugins.md)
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
        # Subir el ZIP de un plugin o tema desde el panel (Plugins y temas de WordPress); por defecto nginx corta en 1 MB
        client_max_body_size 100m;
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

**Bloqueo por intentos fallidos.** Tras 10 contraseñas distintas incorrectas desde una misma IP en 15 minutos, el panel la bloquea otros 15 (respuesta `429`), aunque después acierte. Repetir la misma contraseña no cuenta. Queda en el registro (`journalctl -u edf-dashboard | grep auth`), y reiniciar el servicio borra los bloqueos. Necesita la línea `X-Forwarded-For` de arriba: sin ella, el panel ve todas las visitas como `127.0.0.1` y un atacante bloquearía a todos. No frena un ataque repartido entre muchas IP, así que la contraseña debe ser larga igualmente.

## 5. Actualizar

`scripts/deploy.sh` hace todo el proceso y, si la versión nueva no arranca, vuelve a la anterior:

```sh
sudo -u edf-dashboard /opt/edf-dashboard/app/scripts/deploy.sh
```

1. Descarga `origin/main`. Se niega si hay cambios locales en ficheros del repositorio.
2. Instala dependencias (`npm ci`).
3. Construye en `dist-next/` y lo cambia por `dist/` al terminar, así que el panel en marcha no sirve una build a medias.
4. Reinicia el servicio y espera a que `/api/health` responda (30 s).
5. **Si algo falla** después de cambiar de versión (instalación, build o salud), vuelve al commit anterior, restaura su `dist/` y reinicia. Termina con error.

Para reiniciar, el script usa `sudo -n systemctl restart edf-dashboard`: necesita la regla de `sudoers` del apartado siguiente. Si lo ejecutas tú con un usuario que ya puede usar `sudo`, no hace falta.

El método manual sigue valiendo:

```sh
cd /opt/edf-dashboard/app
sudo -u edf-dashboard git pull
sudo -u edf-dashboard npm ci
sudo -u edf-dashboard npm run build
sudo systemctl restart edf-dashboard
```

### Copia de seguridad

Todo lo que no está en el repositorio es el `.env` y la carpeta `data/` (histórico de métricas, estado e historial de los avisos, servidores añadidos y última revisión de WordPress). Como root:

```sh
(umask 077; tar -C /opt/edf-dashboard/app -czf /root/edf-dashboard-$(date +%F).tar.gz .env data)
```

La copia contiene contraseñas: guárdala en un sitio protegido. Los despliegues no tocan ninguno de los dos.

## 6. Despliegue automático (CD)

Con esto configurado, cada merge a `main` se despliega solo. El workflow `.github/workflows/deploy.yml` espera a que el CI pase en ese commit, entra por SSH con una clave que **solo puede ejecutar `scripts/deploy.sh`** y le pasa el commit. Si el despliegue falla (y vuelve a la versión anterior), la ejecución sale en rojo en *Actions* con el registro completo. Mientras falten los secretos, el workflow termina sin hacer nada y deja un aviso.

Si SSH no llega a conectar, se reintenta hasta dos veces más desde otra máquina de GitHub (`deploy-attempt.yml`). Cualquier otro fallo no se reintenta. Si ocurre a menudo, busca en el cortafuegos del servidor (Imunify360, Fail2Ban) conexiones rechazadas al puerto 22.

En el servidor (como root):

```sh
# 1. El usuario del panel necesita un shell para el comando de SSH (la clave sigue limitada a deploy.sh)
getent passwd edf-dashboard | cut -d: -f7          # si sale /usr/sbin/nologin o /bin/false:
usermod -s /bin/bash edf-dashboard

# 2. Permiso para reiniciar el servicio, y nada más
echo 'edf-dashboard ALL=(root) NOPASSWD: /usr/bin/systemctl restart edf-dashboard' > /etc/sudoers.d/edf-dashboard-deploy
chmod 440 /etc/sudoers.d/edf-dashboard-deploy
visudo -cf /etc/sudoers.d/edf-dashboard-deploy
```

Comprueba que `systemctl` está en `/usr/bin` (`command -v systemctl`) y que `node`, `npm` y `git` están en el `PATH` de una sesión no interactiva. Si instalaste Node con nvm no lo estarán: usa el paquete de NodeSource o el de la distribución.

En tu ordenador, crea una clave solo para desplegar:

```sh
ssh-keygen -t ed25519 -N '' -C 'github-actions edf-dashboard' -f edf-deploy
```

Añade la parte pública en el servidor, restringida a ejecutar el script (`restrict` desactiva terminal, reenvíos y demás):

```sh
install -d -m 700 -o edf-dashboard -g edf-dashboard /opt/edf-dashboard/.ssh
echo "restrict,command=\"/opt/edf-dashboard/app/scripts/deploy.sh\" $(cat edf-deploy.pub)" >> /opt/edf-dashboard/.ssh/authorized_keys
chown edf-dashboard: /opt/edf-dashboard/.ssh/authorized_keys
chmod 600 /opt/edf-dashboard/.ssh/authorized_keys
```

Si `sshd` limita los usuarios (`AllowUsers` o `AllowGroups` en `/etc/ssh/sshd_config`), añade `edf-dashboard`. Si el puerto SSH solo está abierto a ciertas IP, GitHub Actions no podrá entrar: sus IP cambian constantemente. En ese caso usa un *self-hosted runner* en el propio servidor.

Prueba la clave desde tu ordenador. Tiene que desplegar el último `main`, o decir que no hay nada que hacer:

```sh
ssh -i edf-deploy edf-dashboard@tu-servidor
```

Guarda los secretos en GitHub, en el entorno `production` (*Settings → Environments*, que te permite además exigir aprobación antes de cada despliegue):

```sh
gh secret set DEPLOY_HOST --env production --body 'tu-servidor'
gh secret set DEPLOY_USER --env production --body 'edf-dashboard'
gh secret set DEPLOY_PORT --env production --body '22'          # opcional, 22 por defecto
gh secret set DEPLOY_SSH_KEY --env production < edf-deploy
ssh-keyscan -t ed25519 tu-servidor | gh secret set DEPLOY_KNOWN_HOSTS --env production
```

Antes de guardar `DEPLOY_KNOWN_HOSTS`, comprueba que la huella que da `ssh-keyscan -t ed25519 tu-servidor | ssh-keygen -lf -` coincide con la del servidor (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`). Si no la verificas, un tercero podría hacerse pasar por el servidor. Después borra la clave privada de tu ordenador (`rm edf-deploy`): solo la necesita GitHub.

Para probar sin esperar a un merge: *Actions → Despliegue → Run workflow*. Despliega el último `main`.

## 7. Avisos por correo y Telegram

El panel puede avisarte aunque nadie lo tenga abierto. Usa los datos que ya consulta cada 5 minutos:

| Aviso | Cuándo | Gravedad |
|---|---|---|
| Servicio detenido | Dos comprobaciones seguidas (10 min). No cuenta los de `PLESK_SERVICES_EXPECTED_STOPPED` | crítico |
| Disco o RAM altos | Uso ≥ `ALERT_DISK_PERCENT` (90 %) o ≥ `ALERT_RAM_PERCENT` (95 %); se da por resuelto 5 puntos por debajo | aviso (crítico desde el 98 %) |
| SSL | Vencido, no confiable o que vence en ≤ `ALERT_SSL_DAYS` (14) días. Se comprueba cada 6 h; no cuenta los dominios de `PLESK_DOMAINS_EXPECTED_INACTIVE` | crítico o aviso |
| Certificado de Plesk | El del propio panel de Plesk (puerto 8443), con el mismo margen de días. Usa `PLESK_PUBLIC_URL` o, si no está, `PLESK_URL`. Con `PLESK_INSECURE_SKIP_TLS=1` solo se mira cuándo vence | crítico o aviso |
| Web caída o con error | La portada de un dominio activo no contesta, da un error 5xx o termina en el «error crítico» de WordPress, dos comprobaciones seguidas (cada 5 min). `ALERT_WEB_EXCLUDE` excluye webs y `ALERT_WEB_CHECK=0` lo desactiva | crítico |
| Plesk no responde | Tres comprobaciones fallidas seguidas (15 min) | crítico |
| WordPress vulnerable | Un plugin, tema o WordPress con un fallo conocido de gravedad crítica o alta. Se comprueba cada 12 h; necesita `WORDFENCE_API_KEY` (§9) | crítico o aviso |
| WordPress con errores | WP Toolkit no puede leer una web (base de datos caída, error de PHP…). En la misma revisión de cada 12 h | aviso |
| Actualizaciones de WordPress | Versiones nuevas de WordPress, plugins y temas que se pueden instalar, en un mensaje aparte. Cada una se cuenta una vez, sin recordatorios; `ALERT_WP_UPDATES=0` lo desactiva | informativo |

- **Webs:** se vigilan todos los dominios activos de Plesk y los WordPress instalados en una carpeta. Un 401, 403 o 404 no es una caída, y un certificado inválido tiene su propio aviso. Los dominios que no resuelven en el DNS no se avisan. La petición sale del equipo donde está el panel: si es el propio servidor, un corte de red externo no se detecta desde ahí.
- Cada comprobación manda **un solo mensaje** con lo nuevo y lo resuelto. Lo que siga pendiente se recuerda cada `ALERT_REMIND_HOURS` (24; `0` = nunca).
- Al cerrarse un aviso, el mensaje dice por qué: **✅ Resuelto** si el problema se arregló («nginx vuelve a funcionar») y **🔕 Sin vigilar** si lo has excluido en el `.env` o ya no está en Plesk. Si falta el dato (Plesk no lo devuelve o no se pudo comprobar el certificado), el aviso sigue abierto.
- **Historial:** Configuración muestra los últimos 50 mensajes (también los que fallaron), guardados en `data/alerts-history.json`. Además, cada envío queda en el registro del sistema: `journalctl -u edf-dashboard | grep alerts`.
- `ALERT_PANEL_URL` añade al final de cada aviso un enlace a la dirección que le pongas (la del panel o la de Plesk). El nombre del servidor de la primera línea no es un enlace.
- **Cada despliegue reinicia el servicio**, pero eso no repite avisos: el estado se guarda en `data/alerts-state.json`.
- Si un aviso no llega por ningún canal, se reintenta en la siguiente comprobación.
- Servicios, disco, RAM y caídas necesitan `PLESK_USER` y `PLESK_PASSWORD`. Sin ellos, solo se vigilan los certificados.

Configura uno de los dos canales o los dos en el `.env` y reinicia con `sudo systemctl restart edf-dashboard`. Después, en **Configuración → Avisos por correo y Telegram**, pulsa **Enviar mensaje de prueba**.

### Telegram

1. En Telegram, abre **@BotFather**, envía `/newbot` y sigue los pasos. Te dará un **token** como `123456789:AA…`. Trátalo como una contraseña.
2. Abre el chat con tu bot nuevo y envíale cualquier mensaje. Un bot no puede escribirte hasta que tú le hablas primero.
3. Para conseguir tu **chat id**, ejecuta en el servidor (cambia `<TOKEN>`):

   ```bash
   curl -s "https://api.telegram.org/bot<TOKEN>/getUpdates" | grep -o '"chat":{"id":-\?[0-9]*'
   ```

   Sale algo como `"chat":{"id":123456789`. Para un grupo, añade el bot al grupo, escribe algo allí y usa el id negativo que aparezca.
4. En el `.env`:

   ```env
   TELEGRAM_BOT_TOKEN=123456789:AA…
   TELEGRAM_CHAT_ID=123456789
   ```

El servidor tiene que poder conectar con `api.telegram.org` por HTTPS (puerto 443 de salida).

### Correo

Con el panel en el propio servidor de Plesk, basta con el destinatario. El correo sale por el Postfix de Plesk (`localhost:25`, sin contraseña):

```env
ALERT_EMAIL_TO=tu-correo@ejemplo.com
# Remitente: mejor una dirección de un dominio alojado en este Plesk, con SPF y DKIM activos,
# para que Gmail u Outlook no lo manden a spam
ALERT_EMAIL_FROM=EDF Dashboard <avisos@tu-dominio.es>
```

Para otro servidor SMTP (el de tu proveedor de correo, por ejemplo):

```env
SMTP_HOST=smtp.ejemplo.com
SMTP_PORT=587          # 465 con SMTP_SECURE=1
SMTP_USER=avisos@ejemplo.com
SMTP_PASSWORD=…
```

En `localhost` no se valida el certificado de Postfix: es el del hostname, no el de «localhost», y el correo no sale de la máquina. Con cualquier otro servidor, la validación TLS es estricta.

Si la prueba falla, el panel muestra el motivo (por ejemplo `Connection refused` o `Invalid login`) y lo deja en el registro: `journalctl -u edf-dashboard | grep alerts`.

## 8. Varios servidores

En **Configuración → Servidores → Añadir servidor** puedes añadir otros Plesk. El del `.env` es el principal y no se edita desde la web. Con dos o más aparece un selector en el menú lateral, que cambia todo el panel de uno a otro.

Necesitas, de cada servidor:

1. **Dirección**, siempre por HTTPS: `https://servidor.ejemplo.es:8443`.
2. **API key**. Se crea en ese servidor, como root. `-ip-address` la limita a la IP pública del panel (recomendado):

   ```bash
   plesk bin secret_key --create -ip-address IP_DEL_PANEL -description "EDF Dashboard"
   ```

3. **Usuario y contraseña de administrador** (opcional): dan las métricas, los servicios y la actividad. Sin ellos solo se ven los dominios.

Antes de guardar se prueba la conexión. Si falla, revisa que el cortafuegos de ese servidor deje entrar a la IP del panel por el puerto 8443, y que Fail2Ban o Imunify360 no la tengan bloqueada.

- **Credenciales:** se guardan en `data/servers.json` con permisos `600`, sin cifrar, igual que las del `.env`. La web nunca las vuelve a mostrar. Trata ese fichero, y sus copias de seguridad, como el `.env`.
- **Avisos:** cada servidor tiene los suyos, por los mismos canales y con los mismos umbrales. El mensaje dice de cuál es.
- **Registros (`LOG_FILES`):** solo los del servidor donde está instalado el panel, porque se leen del disco.
- **WordPress (§9):** se revisan las instalaciones de WP Toolkit de cada servidor, con la misma clave de Wordfence.

## 9. Vulnerabilidades de WordPress

La tarjeta **Vulnerabilidades de WordPress** de `/servidor` lista los plugins, temas y versiones de WordPress que tienen fallos conocidos, con la versión que los corrige. Los de gravedad **crítica o alta** se avisan también por Telegram y correo (§7), una vez, y otra cuando se resuelven.

Cómo funciona:

1. **Inventario:** el panel pide a WP Toolkit, por la API REST de Plesk y con la misma `PLESK_API_KEY`, la lista de instalaciones y, de cada una, sus plugins y temas con WP-CLI (`plugin list` y `theme list`, sin ejecutar su código). También cuenta los desactivados: sus ficheros siguen en el servidor.
2. **Base de fallos:** descarga entera la base pública de [Wordfence Intelligence](https://www.wordfence.com/threat-intel/) y la compara en el propio servidor. A Wordfence no le llega qué webs ni qué plugins tienes.
3. Lo hace **cada 12 h** (la primera, 10 minutos después de arrancar) y con el botón **Comprobar ahora**. El último resultado se guarda en `data/wordpress.json`, y la lista de plugins de cada web en `data/wordpress-inventory.json` (la usa la tarjeta **Plugins y temas de WordPress**).

La misma revisión trae qué plugins y temas, y qué WordPress, tienen **versión nueva**, que el panel principal muestra en el widget **Actualizaciones de WordPress**. Es lo que cada WordPress comprobó la última vez (lo hace solo dos veces al día): el panel no fuerza otra comprobación, porque con los plugins sin cargar se perderían los avisos de los de pago, como Divi.

El widget señala lo que puede faltar en esa lista: las webs que no se pudieron leer y las que llevan **más de dos días sin buscar actualizaciones** (suele ser WP-Cron parado, o un plugin que las desactiva). Límite conocido: un plugin de pago que solo añade su aviso mientras está cargado, sin guardarlo en WordPress, no aparece. Si falla la descarga de Wordfence, las actualizaciones se siguen leyendo y las vulnerabilidades se quedan como estaban.

WP Toolkit tiene su propio escáner, pero no lo ofrece ni por su línea de comandos ni por su API, así que el panel no puede leerlo.

**Activarlo:**

1. Crea una cuenta gratuita en wordfence.com y, en [Account → Integrations](https://www.wordfence.com/account/integrations), genera una clave para el *Vulnerability Data Feed*. Solo se muestra una vez.
2. Añádela al `.env` y reinicia:

   ```env
   WORDFENCE_API_KEY=…
   ```

   ```bash
   sudo systemctl restart edf-dashboard
   journalctl -u edf-dashboard | grep wordpress   # «Vulnerabilidades de WordPress: se comprueban cada 12 h»
   ```

3. En `/servidor`, pulsa **Comprobar ahora**. Tarda un poco: WP-CLI arranca cada WordPress.

El servidor tiene que poder conectar con `www.wordfence.com` por HTTPS. Si una instalación no se puede leer (base de datos caída, WordPress roto), la tarjeta lo dice y sus avisos se quedan como estaban.

**Corregir lo que salga:** los plugins y temas de pago (WP Rocket, ARMember, Divi…) no se actualizan desde wordpress.org. Para actualizar uno en todas las webs a la vez con su ZIP, usa la tarjeta **Plugins y temas de WordPress** de `/servidor` o `scripts/wp-plugin-update.sh` ([guía](actualizar-plugins.md)). Actualizar desde el panel exige cambiar una vez el servicio (`PrivateTmp=false` y `/tmp` en `ReadWritePaths`), como explica la guía. Sin ese cambio, la tarjeta solo busca.

## Instalar como app (PWA)

El panel se puede instalar como una app: en Chrome o Edge, con el icono de instalar de la barra de direcciones; en Safari (iPhone/iPad), con *Compartir → Añadir a pantalla de inicio*. Solo funciona por **HTTPS** (las opciones A y B lo cumplen) o en `localhost`.

- **Sin conexión** la interfaz abre igualmente y muestra los últimos datos de la API guardados en el dispositivo, de como mucho 24 horas, con un aviso y su fecha. No se guardan `/api/health` ni los registros del servidor. Lo que no estaba guardado aparece como datos de ejemplo, rotulado.
- **Ojo en equipos compartidos:** esos datos quedan en el navegador (Cache Storage). Para borrarlos, en Chrome: *Configuración → Privacidad → Datos de sitios*, o en DevTools *Application → Storage → Clear site data*.
- **Actualizaciones:** tras cada despliegue, el panel abierto avisa de que hay una versión nueva y se actualiza al pulsar «Actualizar» (no a mitad de una tarea). Comprueba si hay versión nueva cada hora.
- El manifiesto se pide con credenciales (`crossorigin="use-credentials"`), así que la instalación funciona con la contraseña del panel. El navegador la pide antes, al abrir la página.

## Frontend y API en orígenes distintos (`VITE_API_URL`)

No hace falta en ninguna de las dos opciones anteriores: el frontend llama a `/api` en su mismo origen. Solo sirve si publicas el frontend (`dist/`) en un sitio y la API (`npm run dev:server`, `server/index.js`) en otro:

- `VITE_API_URL` es la URL base de la API, **con** `/api` al final (p. ej. `https://api.ejemplo.es/api`). Se lee **al hacer la build** (`VITE_API_URL=… npm run build`); cambiarla en el servidor no tiene efecto hasta volver a construir.
- En el servidor de la API, `CORS_ORIGIN` tiene que incluir el origen del frontend; si no, el navegador bloquea las respuestas.
- Las peticiones van con `credentials: 'include'`, pero el navegador solo envía la contraseña Basic si ya se autenticó antes en el origen de la API. Por eso es más sencillo servirlo todo desde el mismo origen.
