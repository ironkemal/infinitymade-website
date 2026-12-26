#!/bin/sh
# Trägt fehlende Zugangsdaten in .env ein. Eingabe bleibt unsichtbar, Enter überspringt.
set -eu
umask 077
cd "$(dirname "$0")"
DATEI=${1:-.env}
QUELLE=${2:-/opt/calendar-api/.env.calendar}
setze() { # Name Wert
  { grep -v "^$1=" "$DATEI" || true; printf '%s=%s\n' "$1" "$2"; } > "$DATEI.neu"
  mv "$DATEI.neu" "$DATEI"
}
if grep -q '^SUPABASE_SERVICE_ROLE_KEY=$' "$DATEI"; then
  w=$(sed -n 's/^SUPABASE_SERVICE_ROLE_KEY=//p' "$QUELLE" | head -1)
  [ -n "$w" ] && setze SUPABASE_SERVICE_ROLE_KEY "$w" && echo "SUPABASE_SERVICE_ROLE_KEY: bu sunucudan alındı"
fi
[ -t 0 ] && trap 'stty echo' EXIT INT TERM
for n in $(sed -n 's/^\([A-Z_]*\)=$/\1/p' "$DATEI"); do
  printf '%s: ' "$n"
  [ -t 0 ] && stty -echo
  IFS= read -r w || w=
  [ -t 0 ] && stty echo
  if [ -n "$w" ]; then setze "$n" "$w"; echo " kaydedildi"; else echo " atlandı"; fi
done
offen=$(sed -n 's/^\([A-Z_]*\)=$/\1/p' "$DATEI" | tr '\n' ' ')
echo "Hâlâ boş: ${offen:-yok}"
[ -n "${3:-}" ] || docker compose up -d --force-recreate
