#!/usr/bin/env bash
# Despliegue del panel en el servidor: actualiza a un commit de origin/main, instala, construye,
# reinicia el servicio y comprueba /api/health. Si algo falla después de cambiar de versión,
# vuelve a la anterior.
#
# Uso:
#   scripts/deploy.sh [<sha>]           a mano, como el usuario del panel
#   GitHub Actions lo lanza por SSH con una clave restringida a este comando
#   (command="…/scripts/deploy.sh" en authorized_keys): el sha llega en SSH_ORIGINAL_COMMAND.
#
# Sin sha despliega el último commit de origin/main. Un sha que no esté en origin/main se rechaza.
#
# Variables opcionales:
#   SERVICE      nombre del servicio systemd (edf-dashboard)
#   RESTART_CMD  orden de reinicio (sudo -n systemctl restart $SERVICE)
#   HEALTH_URL   URL de salud; por defecto se deduce de PORT y TLS_CERT_FILE del .env
#   HEALTH_TRIES intentos de la comprobación de salud, uno por segundo (30)
#
# Todo va dentro de main(): bash lee el fichero entero antes de ejecutar, así que el propio
# git pull puede cambiar este script sin romper la ejecución en curso.

set -Eeuo pipefail

main() {
  local app_dir
  app_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  cd "$app_dir"

  local service="${SERVICE:-edf-dashboard}"
  local restart_cmd="${RESTART_CMD:-sudo -n systemctl restart $service}"
  local tries="${HEALTH_TRIES:-30}"

  log() { printf '[deploy] %s\n' "$*"; }
  die() { printf '[deploy] ERROR: %s\n' "$*" >&2; exit 1; }

  # Un solo despliegue a la vez (dos merges seguidos)
  exec 9>"$app_dir/.deploy.lock"
  flock -w 600 9 || die 'otro despliegue sigue en marcha'

  # El sha puede llegar como argumento o, por SSH con command=, en SSH_ORIGINAL_COMMAND
  local requested="${1:-${SSH_ORIGINAL_COMMAND:-}}"
  requested="${requested//[[:space:]]/}"
  if [[ -n "$requested" && ! "$requested" =~ ^[0-9a-f]{40}$ ]]; then
    die "se esperaba un sha de 40 caracteres hexadecimales, no «${requested:0:60}»"
  fi

  [[ -z "$(git status --porcelain --untracked-files=no)" ]] ||
    die 'hay cambios locales en ficheros del repositorio; despliega a mano o descártalos'

  log 'Descargando origin/main'
  git fetch --quiet origin main
  local target
  target="${requested:-$(git rev-parse origin/main)}"
  git merge-base --is-ancestor "$target" origin/main 2>/dev/null ||
    die "el commit $target no está en origin/main"

  local previous
  previous="$(git rev-parse HEAD)"
  if [[ "$previous" == "$target" ]]; then
    log "Ya está en ${target:0:7}: nada que hacer"
    exit 0
  fi
  if git merge-base --is-ancestor "$target" "$previous"; then
    log "${target:0:7} es anterior a la versión actual (${previous:0:7}): nada que hacer"
    exit 0
  fi

  health_url() {
    if [[ -n "${HEALTH_URL:-}" ]]; then
      printf '%s' "$HEALTH_URL"
      return
    fi
    local port scheme=http
    port="$(env_value PORT)"
    [[ -n "$(env_value TLS_CERT_FILE)" ]] && scheme=https
    printf '%s://127.0.0.1:%s/api/health' "$scheme" "${port:-4080}"
  }

  # Valor de una variable del .env (sin interpretarlo como shell)
  env_value() {
    [[ -f .env ]] || return 0
    sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" .env | tail -n 1 | sed 's/[[:space:]]*#.*$//; s/^["'\'']//; s/["'\'']$//'
  }

  check_health() {
    local url i
    url="$(health_url)"
    for ((i = 1; i <= tries; i++)); do
      # -k: con TLS nativo el certificado es para el dominio, no para 127.0.0.1
      if curl -fsk --max-time 5 "$url" | grep -q '"status":"ok"'; then
        log "Salud correcta en $url"
        return 0
      fi
      sleep 1
    done
    printf '[deploy] %s no responde tras %s intentos\n' "$url" "$tries" >&2
    return 1
  }

  install_and_build() {
    npm ci --no-audit --no-fund --loglevel=error
    # Se construye aparte y se cambia al final: el panel en marcha sigue sirviendo el dist/ anterior
    rm -rf dist-next
    npm run --silent build -- --outDir dist-next --emptyOutDir --logLevel warn
    rm -rf dist-prev
    [[ -d dist ]] && mv dist dist-prev
    mv dist-next dist
  }

  rollback() {
    trap - ERR
    printf '[deploy] Fallo con %s: volviendo a %s\n' "${target:0:7}" "${previous:0:7}" >&2
    git reset --quiet --hard "$previous"
    if npm ci --no-audit --no-fund --loglevel=error; then
      if [[ -d dist-prev ]]; then
        rm -rf dist
        mv dist-prev dist
      fi
      $restart_cmd && check_health && printf '[deploy] Vuelta atrás completada: sigue %s\n' "${previous:0:7}" >&2
    else
      printf '[deploy] La vuelta atrás también ha fallado: revisa el servidor a mano\n' >&2
    fi
    exit 1
  }

  log "Actualizando ${previous:0:7} → ${target:0:7}"
  # Con la rama main local se sigue el mismo flujo que en docs/despliegue.md (git pull)
  git merge --quiet --ff-only "$target" || die "no se puede avanzar main a $target sin merge (¿commits locales?)"

  trap rollback ERR
  log 'Instalando dependencias y construyendo'
  install_and_build
  log "Reiniciando $service"
  $restart_cmd
  check_health
  trap - ERR

  rm -rf dist-prev
  log "Desplegado ${target:0:7}: $(git log -1 --format=%s)"
}

main "$@"
