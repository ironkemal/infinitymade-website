#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════════════
#  Praxura On-Premise — lokales Sprachdiktat ein- und ausschalten (optional)
# ════════════════════════════════════════════════════════════════════════════
#
#  Sprache wird auf DIESEM Server in Text umgewandelt (Container `diktat`, ohne
#  Internetzugang). Standard ist aus. Braucht 8 GB Arbeitsspeicher und einmalig
#  rund 600 MB Download. Praxura-Updates halten den Teil danach mit aktuell.
#
#  Aufruf:  sudo bash diktat.sh an | aus | status
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

log()  { printf '%s\n' "$*"; }
ok()   { log "  [ok] $*"; }
warn() { log "  [warn] $*"; }
fail() { printf '\n  ✗ %s\n      Was tun: %s\n\n' "$1" "${4:-$2}" >&2; exit 1; }

befehl="${1:-status}"
case "$befehl" in an|aus|status) ;; *) fail "Unbekannter Befehl: $befehl" "sudo bash diktat.sh an | aus | status" ;; esac

[ "$(id -u)" -eq 0 ] || fail "Kein Root" "Mit 'sudo bash diktat.sh $befehl' erneut starten."
[ -f .env ] || fail ".env nicht gefunden in $SCRIPT_DIR" "Im Installationsverzeichnis der Box ausführen (dort, wo install.sh liegt)."
command -v docker >/dev/null 2>&1 || fail "docker nicht gefunden" "Läuft die Box auf diesem Rechner?"
# shellcheck source=./lib-health.sh
source "$SCRIPT_DIR/lib-health.sh"

if [ "$befehl" = "status" ]; then
  if diktat_gewuenscht; then log "  Lokales Diktat: eingeschaltet (Zustand: $(diktat_zustand))"; else log "  Lokales Diktat: ausgeschaltet"; fi
  exit 0
fi

# Nicht gleichzeitig mit Update oder Sicherung (gleiche Sperre wie update.sh/backup.sh).
exec 9>"$SCRIPT_DIR/.praxura-update.lock"
flock -w 60 9 || fail "Gerade läuft ein Update oder eine Sicherung" "In einigen Minuten erneut versuchen."

setze_schalter() {
  local tmp; tmp="$(mktemp -p "$SCRIPT_DIR")"
  { grep -v '^DIKTAT_LOKAL=' .env || true; printf 'DIKTAT_LOKAL=%s\n' "$1"; } > "$tmp"
  chmod 600 "$tmp"; chown --reference=.env "$tmp" 2>/dev/null || true
  mv "$tmp" .env
}

if [ "$befehl" = "aus" ]; then
  setze_schalter 0
  diktat_abgleichen
  docker compose up -d --no-deps api >/dev/null || fail "Der Dienst 'api' ließ sich nicht neu starten" "'sudo docker compose up -d' ausführen."
  ok "Lokales Diktat ausgeschaltet"
  exit 0
fi

# 7 statt 8: ein 8-GB-Server meldet nach Abzug von Kernel/Hypervisor oft nur 7,x GB.
mem_gb=$(( $(awk '/^MemTotal:/{print $2}' /proc/meminfo) / 1024 / 1024 ))
[ "$mem_gb" -ge 7 ] || fail "Zu wenig Arbeitsspeicher für das lokale Diktat (${mem_gb} GB)" "Einen Server mit mindestens 8 GB verwenden. Es wurde nichts geändert."
frei_gb=$(( $(df -Pk "$SCRIPT_DIR" | awk 'NR==2{print $4}') / 1024 / 1024 ))
[ "$frei_gb" -ge 5 ] || fail "Zu wenig freier Speicherplatz (${frei_gb} GB)" "Mindestens 5 GB freimachen. Es wurde nichts geändert."

log "  Lade das Sprachmodell (rund 600 MB) …"
docker compose --profile diktat pull diktat || fail "Das Diktat-Paket konnte nicht geladen werden" "Internetverbindung prüfen und erneut starten. Es wurde nichts geändert."
setze_schalter 1
diktat_abgleichen
for _ in $(seq 1 60); do [ "$(diktat_zustand)" = "healthy" ] && break; sleep 2; done
if [ "$(diktat_zustand)" != "healthy" ]; then
  setze_schalter 0
  diktat_abgleichen
  fail "Das Diktat startet auf diesem Server nicht" "Praxura arbeitet unverändert weiter; der Schalter steht wieder auf aus. Bitte den Support ansprechen."
fi
docker compose up -d --no-deps api >/dev/null || fail "Der Dienst 'api' ließ sich nicht neu starten" "'sudo docker compose up -d' ausführen."
ok "Lokales Diktat eingeschaltet. Mikrofon-Knöpfe erscheinen nach dem Neuladen der Seite."
log "  Die Praxis kann das Diktat jederzeit sperren: Einstellungen → KI-Unterstützung → Aufgaben."
