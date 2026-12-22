# Actualizar un plugin o un tema en todas las webs

Buscar un plugin en todas las instalaciones de WordPress de WP Toolkit y actualizarlo de una vez, con un ZIP, en todas las que lo tienen. Está pensado para los **plugins de pago** (WP Rocket, ARMember, Divi Engine…), que no se actualizan desde wordpress.org y que la tarjeta **Vulnerabilidades de WordPress** del panel marca cuando tienen fallos conocidos.

Hay dos formas de hacerlo, con los mismos pasos:

- **Desde el panel**: la tarjeta **Plugins y temas de WordPress** de `/servidor`. Subes el ZIP desde el navegador. Sirve también para **temas de pago** como Divi ([más abajo](#temas-divi)).
- **Desde la terminal**: `scripts/wp-plugin-update.sh`, como root en el servidor. Sirve también si el panel no está disponible. Solo actualiza plugins.

Las dos usan WP-CLI a través de WP Toolkit, así que cada web se actualiza con su propio usuario, igual que si lo hicieras desde su escritorio de WordPress.

## Desde el panel

En `/servidor`, tarjeta **Plugins y temas de WordPress**:

1. **Busca** el plugin, por su carpeta (`wp-rocket`) o por su nombre (`WP Rocket`). La búsqueda usa la lista de plugins y temas de la última comprobación de vulnerabilidades (cada 12 h). Si acabas de instalar o cambiar algo, pulsa antes **Actualizar lista**.
2. Pulsa **Actualizar con un ZIP…** en el plugin que quieras y, en la ventana:
   - elige el **ZIP** de la versión nueva (hasta 100 MB);
   - marca las **webs** donde actualizarlo (salen todas las que lo tienen);
   - elige si **activarlo en todas** (en una red multisitio, en toda la red) o **respetar el estado** de cada web;
   - **escribe el nombre de la carpeta del plugin** (`wp-rocket`) para confirmar.
3. El panel sube el ZIP y comprueba que dentro está la carpeta del plugin. Después lo instala en cada web, de una en una, y comprueba que su portada sigue respondiendo. El progreso y el resultado salen en la misma tarjeta.
4. Al terminar:
   - borra el ZIP;
   - vuelve a leer los plugins de esas webs;
   - lanza una comprobación de vulnerabilidades, que cierra los avisos de lo que ya está corregido;
   - te manda por Telegram y correo, si están configurados, un resumen de lo que se ha instalado y dónde.

   El aviso llega siempre, también cuando la actualización la has lanzado tú: si alguien entrara en el panel con tu contraseña y lo usara, te enterarías.

### Plugins en una carpeta doble

Si un plugin sale con un nombre doble, como `divi-mega-menu/divi-mega-menu`, es que está instalado una carpeta más adentro de lo normal (`plugins/divi-mega-menu/divi-mega-menu/`). Suele pasar al subir a mano un ZIP que traía una carpeta de más. Se actualiza igual (para confirmar, escribe el nombre doble tal cual), y el panel lo corrige:

- comprueba que el ZIP trae la carpeta de fuera (`divi-mega-menu/`), y lo instala ahí;
- el plugin pasa a llamarse `divi-mega-menu`. WordPress lo ve como otro plugin, así que con **Respetar el estado** el panel lo vuelve a activar donde estaba activo (en una red multisitio, en toda la red);
- la configuración se conserva, porque está en la base de datos;
- el resultado dice «Carpeta doble corregida». Si no se pudiera activar, sale como error para que lo actives en WP Toolkit.

### Temas (Divi…)

La búsqueda encuentra también los temas: salen después de los plugins, con la etiqueta **Tema**. Buscar `divi` enseña los plugins de Divi (Divi Form Builder…) y el tema **Divi**, cada uno por separado.

Un tema se actualiza igual, con su ZIP (`wp theme install <zip> --force`), con dos diferencias:

- **No se activa ni se desactiva nunca.** Activar un tema cambiaría el aspecto de la web, así que la ventana no ofrece esa opción.
- **Las mayúsculas cuentan.** La carpeta del tema Divi es `Divi`, con D mayúscula: es lo que hay que escribir para confirmar, y el ZIP de Elegant Themes trae la carpeta `Divi/`.

Si una web usa un **tema hijo** (`Divi Child`), la lista dice que Divi es **tema padre del activo**. Actualiza el padre, `Divi`: el hijo guarda tus cambios y no se toca.

Haz antes una copia de seguridad de esas webs en WP Toolkit (*Copia de seguridad / restauración*).

### Activarlo (una vez)

Actualizar desde el panel solo funciona en el **servidor donde está instalado el panel**, el principal con `PLESK_URL=https://127.0.0.1:8443`. En los servidores añadidos en Configuración se puede buscar, pero no actualizar, porque el ZIP tiene que estar en el mismo equipo que WordPress.

El panel deja el ZIP en `/tmp`, que es donde WP-CLI puede leerlo con el usuario de cada web. El servicio que propone la [guía de despliegue](despliegue.md#3-servicio-systemd) le da un `/tmp` privado (`PrivateTmp=true`) y no le deja escribir fuera de su carpeta (`ProtectSystem=strict`). Hasta que lo cambies, la tarjeta busca pero dice por qué no puede actualizar. Para activarlo:

```bash
sudo systemctl edit edf-dashboard
```

Escribe esto en el hueco que deja el editor:

```ini
[Service]
PrivateTmp=false
ReadWritePaths=/tmp
```

Y reinicia:

```bash
sudo systemctl restart edf-dashboard
```

`ReadWritePaths` se suma al que ya tenía, así que el panel puede seguir escribiendo en su carpeta. El resto del endurecimiento se queda como estaba.

Además, el nginx que publica el panel tiene que aceptar ficheros grandes. Por defecto corta en 1 MB, y la ventana diría «nginx ha rechazado el fichero por tamaño». En Plesk, en el subdominio del panel, ve a **Configuración de Apache y nginx → Directivas adicionales de nginx** y añade, dentro del bloque `location / { … }` que ya pusiste al instalarlo:

```nginx
client_max_body_size 100m;
```

**Lo que supone:** quien entre en el panel puede instalar código en tus webs. Hasta ahora, el panel solo podía leer. Por eso el panel exige escribir el nombre del plugin para confirmar, solo instala en webs que ya tienen ese plugin y te avisa de cada actualización. Usa una contraseña larga en `DASHBOARD_PASSWORD`. Si prefieres que el panel no pueda instalar nada, no hagas este cambio: la búsqueda funciona igual y puedes actualizar con el script.

## Desde la terminal: `scripts/wp-plugin-update.sh`

Se ejecuta **en el servidor de Plesk, como root**.

### Qué hace, paso a paso

1. **Busca el plugin.** Pide un texto (por ejemplo `rocket` o `WP Rocket`) y lo busca en el nombre de la carpeta (*slug*) y en el nombre visible de los plugins de cada instalación. Muestra en qué webs está, con su versión y si está activo. Si coinciden varios plugins (`rocket` encuentra también *Lazy Load by WP Rocket*), los lista por separado.
2. **Pregunta si quieres actualizar.** Si dices que no, termina sin tocar nada. Si dices que sí:
   - si coinciden varios plugins, te pide elegir uno;
   - te pide la **ruta del ZIP en el servidor** y comprueba que existe y que es un ZIP válido;
   - comprueba que dentro del ZIP está la carpeta del plugin (`wp-rocket/…`). Si no está, WordPress lo instalaría como un plugin distinto en vez de actualizar el que hay, así que te avisa y por defecto se detiene;
   - te pregunta qué hacer con la activación: **activarlo en todas** (en una red multisitio, en toda la red) o **respetar el estado** que tenía en cada web;
   - te enseña la lista de webs que va a actualizar y te pide confirmación. Ese es el momento de hacer la copia de seguridad.
3. **Actualiza y activa.** Copia el ZIP a `/tmp` con permisos de lectura, porque WP-CLI se ejecuta con el usuario de cada web y no puede leer `/root`. Después, en cada web que tiene el plugin:
   - lo reinstala con `wp plugin install <zip> --force`, que sustituye los ficheros y **conserva su configuración**;
   - lo activa, si lo elegiste (`--activate`, o `--activate-network` en una red multisitio);
   - muestra la versión y el estado de antes y de después, y comprueba que la web sigue respondiendo.

   Al final da un resumen con las webs que fallaron o que no responden, y borra el ZIP de `/tmp`.

Solo toca las webs que **ya tienen** el plugin. Si una web no se puede leer (base de datos caída, WordPress roto), lo avisa y sigue con las demás.

### Antes de empezar

#### 1. Pon el script en `/root`

El script llega al servidor con cada despliegue del panel, en `/opt/edf-dashboard/app/scripts/`. Esa carpeta pertenece al usuario `edf-dashboard`, así que **no lo ejecutes como root desde allí**: si alguien llegara a controlar el panel, podría cambiar el script y conseguir que root ejecute lo que quisiera. Haz una copia que solo pueda modificar root:

```bash
install -m 700 -o root -g root /opt/edf-dashboard/app/scripts/wp-plugin-update.sh /root/wp-plugin-update.sh
```

Cuando el script cambie en el repositorio, revisa la diferencia antes de volver a copiarlo (`diff /root/wp-plugin-update.sh /opt/edf-dashboard/app/scripts/wp-plugin-update.sh`).

#### 2. Sube el ZIP al servidor

Descarga la versión nueva desde tu cuenta del fabricante (wp-rocket.me, Divi Engine, ARMember…) y súbela al servidor. Desde el Mac, en la carpeta donde está el ZIP:

```bash
scp wp-rocket_3.24.4.zip root@tu-servidor:/root/   # la misma dirección que usas para entrar por SSH
```

También puedes subirlo con el **Administrador de archivos** de Plesk a cualquier carpeta y dar esa ruta al script.

#### 3. Haz una copia de seguridad

En **WP Toolkit**, haz una copia de cada web afectada (*Copia de seguridad / restauración → Copia de seguridad*). Si la versión nueva rompe algo, podrás volver atrás en un clic.

### Uso

```bash
bash /root/wp-plugin-update.sh            # te pregunta qué plugin buscar
bash /root/wp-plugin-update.sh rocket     # o se lo das directamente
```

Ejemplo:

```text
Buscando «rocket» en las instalaciones de WP Toolkit…

Encontrado en 6 instalaciones revisadas:

  WP Rocket (wp-rocket)
    https://efjdev.com                       3.21.2       inactive
    https://edefrutos2023.xyz                3.21.2       inactive

¿Quieres subir una actualización? [s/N] s
Ruta del ZIP en este servidor (p. ej. /root/wp-rocket.zip): /root/wp-rocket_3.24.4.zip

¿Qué hago con la activación?
  1) Activarlo en todas (en una red multisitio, en toda la red)
  2) Respetar el estado actual de cada web (activo o desactivado)
Elige 1 o 2 [1]: 1

Se va a actualizar «wp-rocket» con wp-rocket_3.24.4.zip en 2 instalaciones:
  https://efjdev.com                       ahora 3.21.2 (inactive)
  https://edefrutos2023.xyz                ahora 3.21.2 (inactive)

Antes de seguir, haz una copia de esas webs (WP Toolkit → Copia de seguridad).
¿Actualizar ahora? [s/N] s

== https://efjdev.com (instalación 1)
Success: Installed 1 of 1 plugins.
  3.21.2 → 3.24.4 · inactive → active · la web responde HTTP 200

== https://edefrutos2023.xyz (instalación 9)
Success: Installed 1 of 1 plugins.
  3.21.2 → 3.24.4 · inactive → active-network · la web responde HTTP 200

Resumen: 2 correctas de 2.
```

Al terminar, en el panel: **Servidor → Vulnerabilidades de WordPress → Comprobar ahora**. Lo corregido desaparece de la lista y te llega el aviso de **✅ Resuelto** por Telegram y correo.

## Detalles y límites

- **Activar en una red multisitio** (`--activate-network`) lo activa en todos los subsitios. Si solo lo quieres en algunos, elige **Respetar el estado** y actívalo a mano en esos subsitios.
- **Respetar el estado** deja cada web como estaba: un plugin activo sigue activo con la versión nueva, y uno desactivado sigue desactivado (pero ya sin el fallo).
- **Plugins gratuitos de wordpress.org:** no hace falta ZIP. WP Toolkit los actualiza solo, o puedes hacerlo con `plesk ext wp-toolkit --wp-cli -instance-id <id> -- plugin update <slug>`.
- **Comprobar que la web responde** solo pide la portada: un error en otras páginas no se detecta. Revisa la web si el plugin es importante.
- Necesita `python3`, que viene con Ubuntu, para leer las listas de WP-CLI y comprobar el ZIP.
- Mensajes de error frecuentes:
  - `no se pudieron leer los plugins de …`: esa instalación no responde a WP-CLI. Mírala en WP Toolkit.
  - `falló la instalación`: lee el mensaje de WP-CLI que sale justo encima. Lo habitual es un ZIP dañado o sin espacio en disco.
  - `la web responde HTTP 500`: la versión nueva ha roto algo. Restaura la copia o desactiva el plugin con `plesk ext wp-toolkit --wp-cli -instance-id <id> -- plugin deactivate <slug>`.
