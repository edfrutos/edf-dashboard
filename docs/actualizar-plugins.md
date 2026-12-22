# Actualizar un plugin en todas las webs

`scripts/wp-plugin-update.sh` busca un plugin en todas las instalaciones de WordPress de WP Toolkit y, si quieres, lo actualiza de una vez en todas las que lo tienen con un ZIP. Está pensado para los **plugins de pago** (WP Rocket, ARMember, Divi Engine…), que no se actualizan desde wordpress.org y que la tarjeta **Vulnerabilidades de WordPress** del panel marca cuando tienen fallos conocidos.

Se ejecuta **en el servidor de Plesk, como root**. Usa WP-CLI a través de WP Toolkit, así que cada web se actualiza con su propio usuario, igual que si lo hicieras desde su escritorio de WordPress.

## Qué hace, paso a paso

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

## Antes de empezar

### 1. Pon el script en `/root`

El script llega al servidor con cada despliegue del panel, en `/opt/edf-dashboard/app/scripts/`. Esa carpeta pertenece al usuario `edf-dashboard`, así que **no lo ejecutes como root desde allí**: si alguien llegara a controlar el panel, podría cambiar el script y conseguir que root ejecute lo que quisiera. Haz una copia que solo pueda modificar root:

```bash
install -m 700 -o root -g root /opt/edf-dashboard/app/scripts/wp-plugin-update.sh /root/wp-plugin-update.sh
```

Cuando el script cambie en el repositorio, revisa la diferencia antes de volver a copiarlo (`diff /root/wp-plugin-update.sh /opt/edf-dashboard/app/scripts/wp-plugin-update.sh`).

### 2. Sube el ZIP al servidor

Descarga la versión nueva desde tu cuenta del fabricante (wp-rocket.me, Divi Engine, ARMember…) y súbela al servidor. Desde el Mac, en la carpeta donde está el ZIP:

```bash
scp wp-rocket_3.24.4.zip root@tu-servidor:/root/   # la misma dirección que usas para entrar por SSH
```

También puedes subirlo con el **Administrador de archivos** de Plesk a cualquier carpeta y dar esa ruta al script.

### 3. Haz una copia de seguridad

En **WP Toolkit**, haz una copia de cada web afectada (*Copia de seguridad / restauración → Copia de seguridad*). Si la versión nueva rompe algo, podrás volver atrás en un clic.

## Uso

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
