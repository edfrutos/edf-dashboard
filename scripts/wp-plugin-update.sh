#!/usr/bin/env bash
# Busca un plugin en todas las instalaciones de WordPress de WP Toolkit y, si se quiere, lo actualiza
# en todas las que lo tienen con un ZIP (pensado para plugins de pago, que no salen de wordpress.org).
#
# Uso, como root en el servidor de Plesk:  bash wp-plugin-update.sh [texto a buscar]
# Guía completa: docs/actualizar-plugins.md
set -uo pipefail

bold=$'\e[1m'; red=$'\e[31m'; green=$'\e[32m'; yellow=$'\e[33m'; dim=$'\e[2m'; reset=$'\e[0m'
[ -t 1 ] || { bold=''; red=''; green=''; yellow=''; dim=''; reset=''; }

die() { echo "${red}Error:${reset} $*" >&2; exit 1; }
warn() { echo "${yellow}Aviso:${reset} $*" >&2; }

# WP-CLI de una instalación, a través de WP Toolkit (se ejecuta con el usuario de esa web)
wp() {
  local id=$1
  shift
  plesk ext wp-toolkit --wp-cli -instance-id "$id" -- "$@"
}

# Pregunta sí/no; $2 = respuesta por defecto (s o n)
ask_yes() {
  local answer prompt='[s/N]'
  [ "${2:-n}" = s ] && prompt='[S/n]'
  read -r -p "$1 $prompt " answer || exit 1
  answer=${answer:-${2:-n}}
  [[ $answer =~ ^[sSyY] ]]
}

[ "$(id -u)" -eq 0 ] || die "ejecútalo como root (sudo bash $0)"
command -v plesk >/dev/null || die "no encuentro el comando plesk: ¿estás en el servidor de Plesk?"
command -v python3 >/dev/null || die "hace falta python3 para leer las listas de WP-CLI"
plesk ext wp-toolkit --help >/dev/null 2>&1 || die "WP Toolkit no está instalado en este Plesk"

# ---------- 1. Qué plugin buscar ----------
term=${1:-}
while [ -z "$term" ]; do
  read -r -p "Plugin a buscar (nombre o parte, p. ej. «rocket» o «WP Rocket»): " term || exit 1
  term=$(echo "$term" | xargs)
done

echo
echo "Buscando «${bold}$term${reset}» en las instalaciones de WP Toolkit…"

# Instalaciones: «id url» (la primera columna es el id; la dirección, la que empieza por http)
mapfile -t installs < <(plesk ext wp-toolkit --list 2>/dev/null |
  awk '$1 ~ /^[0-9]+$/ { for (i = 2; i <= NF; i++) if ($i ~ /^https?:\/\//) { print $1, $i; break } }')
[ "${#installs[@]}" -gt 0 ] || die "WP Toolkit no tiene ninguna instalación de WordPress"

# De la lista JSON de WP-CLI, los plugins cuyo slug o nombre contienen el texto: «slug<TAB>versión<TAB>estado<TAB>nombre»
filter_plugins() {
  python3 -c '
import json, sys
term = sys.argv[1].lower()
lines = [l.strip() for l in sys.stdin.read().splitlines() if l.strip().startswith("[")]
for line in reversed(lines):
    try:
        data = json.loads(line)
    except ValueError:
        continue
    for p in data:
        name, title = str(p.get("name", "")), str(p.get("title") or "")
        if term in name.lower() or term in title.lower():
            clean = lambda s: str(s or "").replace("\t", " ")
            print("\t".join(clean(x) for x in (name, p.get("version"), p.get("status"), title)))
    break
else:
    sys.exit(2)
' "$1"
}

found=()   # «id<TAB>url<TAB>slug<TAB>versión<TAB>estado<TAB>nombre»
failed=()
for line in "${installs[@]}"; do
  id=${line%% *}
  url=${line#* }
  [ -t 1 ] && printf '%s  %-45s\r' "${dim}·${reset}" "$url"
  if ! out=$(wp "$id" plugin list --format=json --fields=name,title,status,version --skip-plugins --skip-themes 2>/dev/null) ||
    ! matches=$(printf '%s\n' "$out" | filter_plugins "$term"); then
    failed+=("$url")
    continue
  fi
  while IFS= read -r m; do
    [ -n "$m" ] && found+=("$id"$'\t'"$url"$'\t'"$m")
  done <<<"$matches"
done
[ -t 1 ] && printf '%-60s\r' ''

for url in "${failed[@]}"; do warn "no se pudieron leer los plugins de $url"; done

if [ "${#found[@]}" -eq 0 ]; then
  echo "Ninguna de las ${#installs[@]} instalaciones tiene un plugin que coincida con «$term»."
  exit 0
fi

# Slugs distintos encontrados, en orden de aparición
mapfile -t slugs < <(printf '%s\n' "${found[@]}" | cut -f3 | awk '!seen[$0]++')

echo
echo "${bold}Encontrado en ${#installs[@]} instalaciones revisadas:${reset}"
for slug in "${slugs[@]}"; do
  title=$(printf '%s\n' "${found[@]}" | awk -F'\t' -v s="$slug" '$3 == s { print $6; exit }')
  echo
  echo "  ${bold}$title${reset} ${dim}($slug)${reset}"
  printf '%s\n' "${found[@]}" | awk -F'\t' -v s="$slug" '$3 == s { printf "    %-40s %-12s %s\n", $2, $4, $5 }'
done
echo

ask_yes "¿Quieres subir una actualización?" || { echo "Sin cambios."; exit 0; }

# ---------- 2. Qué plugin actualizar y con qué ZIP ----------
slug=${slugs[0]}
if [ "${#slugs[@]}" -gt 1 ]; then
  echo "Hay varios plugins que coinciden. ¿Cuál actualizas?"
  choice=''
  select choice in "${slugs[@]}"; do
    [ -n "$choice" ] && break
  done
  [ -n "$choice" ] || exit 1
  slug=$choice
fi
mapfile -t targets < <(printf '%s\n' "${found[@]}" | awk -F'\t' -v s="$slug" '$3 == s')

while :; do
  read -r -e -p "Ruta del ZIP en este servidor (p. ej. /root/$slug.zip): " zip || exit 1
  zip=${zip/#\~/$HOME}
  [ -f "$zip" ] && break
  warn "no existe el fichero «$zip». Súbelo antes (ver docs/actualizar-plugins.md)."
done

# Carpetas de primer nivel del ZIP: la del plugin tiene que llamarse como su slug
top=$(python3 -c '
import sys, zipfile
try:
    names = zipfile.ZipFile(sys.argv[1]).namelist()
except zipfile.BadZipFile:
    sys.exit(1)
print("\n".join(sorted({n.split("/")[0] for n in names if "/" in n and not n.startswith("__MACOSX")})))
' "$zip") || die "«$zip» no es un ZIP válido"
if ! grep -qx "$slug" <<<"$top"; then
  warn "dentro del ZIP no está la carpeta «$slug» (contiene: $(echo "$top" | paste -sd, -))."
  warn "WordPress lo instalaría como otro plugin en vez de actualizar el existente."
  ask_yes "¿Seguir de todas formas?" || exit 1
fi

echo
echo "¿Qué hago con la activación?"
echo "  1) Activarlo en todas (en una red multisitio, en toda la red)"
echo "  2) Respetar el estado actual de cada web (activo o desactivado)"
mode=''
while [[ ! $mode =~ ^[12]$ ]]; do read -r -p "Elige 1 o 2 [1]: " mode || exit 1; mode=${mode:-1}; done

echo
echo "${bold}Se va a actualizar «$slug» con $(basename "$zip") en ${#targets[@]} instalaciones:${reset}"
printf '%s\n' "${targets[@]}" | awk -F'\t' '{ printf "  %-40s ahora %s (%s)\n", $2, $4, $5 }'
echo
echo "${yellow}Antes de seguir, haz una copia de esas webs (WP Toolkit → Copia de seguridad).${reset}"
ask_yes "¿Actualizar ahora?" || { echo "Cancelado: no se ha cambiado nada."; exit 0; }

# ---------- 3. Actualizar y activar ----------
# El ZIP va a /tmp con permisos de lectura: WP-CLI se ejecuta con el usuario de cada web y no puede leer /root
tmpzip=$(mktemp /tmp/wp-plugin-update.XXXXXX.zip) || die "no se pudo crear el fichero temporal"
trap 'rm -f "$tmpzip"' EXIT
install -m 644 "$zip" "$tmpzip"

ok=0
errors=()
for t in "${targets[@]}"; do
  IFS=$'\t' read -r id url _ before status _ <<<"$t"
  echo
  echo "${bold}== $url${reset} ${dim}(instalación $id)${reset}"
  flags=(--force)
  if [ "$mode" = 1 ]; then
    if wp "$id" core is-installed --network >/dev/null 2>&1; then flags+=(--activate-network); else flags+=(--activate); fi
  fi
  if ! wp "$id" plugin install "$tmpzip" "${flags[@]}"; then
    errors+=("$url: falló la instalación")
    continue
  fi
  after=$(wp "$id" plugin get "$slug" --field=version 2>/dev/null)
  now=$(wp "$id" plugin get "$slug" --field=status 2>/dev/null)
  code=$(curl -sk -o /dev/null -m 20 -w '%{http_code}' "$url" || true)
  echo "  $before → ${after:-?} · $status → ${now:-?} · la web responde HTTP $code"
  if [[ ! $code =~ ^[23] ]]; then
    errors+=("$url: actualizado a ${after:-?}, pero la web responde HTTP $code: revísala")
  else
    ok=$((ok + 1))
  fi
done

echo
echo "${bold}Resumen:${reset} ${green}$ok correctas${reset} de ${#targets[@]}."
for e in "${errors[@]}"; do echo "  ${red}✗${reset} $e"; done
echo
echo "Comprueba el resultado en el panel: Servidor → Vulnerabilidades de WordPress → Comprobar ahora."
[ "${#errors[@]}" -eq 0 ]
