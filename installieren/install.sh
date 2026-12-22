#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════════════
# Praxura On-Premise — Starter-Skript (praxura.de/install.sh)
# ════════════════════════════════════════════════════════════════════════════
#
# Was: Lädt das Installations-Bundle direkt aus dem Container-Image des
#      gewählten Kanals (stable/beta) und startet daraus install.sh.
# Warum: Installationsdateien und Container-Images stammen aus demselben
#        freigegebenen Release-Artefakt statt aus Git (O-157 / O-176).
# Sicherheit (guvenlik S-52):
#      - Docker-Installation nur aus offiziellem apt-Repo mit GPG-Signatur
#      - Download stets über TLS 1.2+ (--proto '=https' --tlsv1.2 -fsSL)
#      - Anonymer Image-Pull aus GHCR ohne Tokens oder Geheimnisse
#      - Temporärordner via mktemp -d, Bereinigung über EXIT-Trap
#      - Festes Literal beim Löschen alter Installationsversuche
# Ausgabe Englisch, keine Rückfragen (22.12.2026, Kemal: die Linux-Boxen richten
# wir selbst ein) — Docker wird installiert, ein abgebrochener Versuch ersetzt,
# fehlt 'stable', gilt 'beta'. Nur ein ausdrückliches --kanal=stable bricht ab.
#
API_IMAGE_BASIS="ghcr.io/ironkemal/infinitymade-website/calendar-api"

log() { printf '%s\n' "$*"; }
ok()  { printf '  [ok] %s\n' "$*"; }

fehler() {
  printf 'ERROR: %s\n' "$1" >&2
  [ -n "${2:-}" ] && printf 'What to do: %s\n' "$2" >&2
  exit 1
}

hilfe() {
  cat <<'EOF'
Praxura On-Premise — starter
Usage:
  curl --proto '=https' --tlsv1.2 -fsSL https://praxura.de/install.sh | sudo bash
  curl --proto '=https' --tlsv1.2 -fsSL https://praxura.de/install.sh | sudo bash -s -- [OPTIONS]
Options:
  --kanal=beta|stable          Release channel (default: stable, falls back to beta
                               while stable is not published)
  --sicherungsziel=/mnt/path   Backup target on a mounted drive (default: on the box)
  --ki                         Prepare the AI module
  --help                       Show this help
Other options are passed on to install.sh. The starter only sets up a NEW box;
an existing one is updated by update.sh. Reinstall from scratch:
  sudo bash /opt/praxura/onprem/install.sh --neu
EOF
}

docker_installieren() {
  [ -f /etc/os-release ] || fehler "Could not detect the operating system (/etc/os-release missing)." \
    "Install Docker by hand: https://docs.docker.com/engine/install/"
  # shellcheck source=/dev/null
  . /etc/os-release
  case "${ID:-}" in
    ubuntu|debian) : ;;
    *) fehler "Automatic Docker install only supports Ubuntu and Debian (found: '${ID:-unknown}')." \
         "Install Docker by hand: https://docs.docker.com/engine/install/" ;;
  esac
  local codename="${VERSION_CODENAME:-}"
  [ -n "$codename" ] || fehler "VERSION_CODENAME missing in /etc/os-release." \
    "Install Docker by hand: https://docs.docker.com/engine/install/"

  log "Docker or the Docker Compose plugin is missing — installing from the official apt repository..."
  install -m 0755 -d /etc/apt/keyrings
  curl --proto '=https' --tlsv1.2 -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' \
    "$(dpkg --print-architecture)" "$ID" "$codename" > /etc/apt/sources.list.d/docker.list

  log "Installing Docker packages..."
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
  ok "Docker installed and started"
}

main() {
  set -euo pipefail

  # Hilfe auch ohne sudo
  local a; for a in "$@"; do case "$a" in --hilfe|-h|--help) hilfe; exit 0 ;; esac; done

  # 1. Root prüfen
  [ "$(id -u)" -eq 0 ] || fehler "This script needs root." \
    "Run with sudo: curl --proto '=https' --tlsv1.2 -fsSL https://praxura.de/install.sh | sudo bash"

  # 2. Prozessor-Architektur (O-174)
  [ "$(uname -m 2>/dev/null || echo unknown)" = "x86_64" ] || fehler \
    "The Praxura box only runs on x86_64 (Intel/AMD). ARM (e.g. Hetzner CAX, Raspberry Pi) is not supported." \
    "Use an x86_64 server (e.g. Hetzner CX series, Intel/AMD hardware)."

  # 3. Interaktives Terminal prüfen (install.sh fragt den Einrichtungscode)
  { : </dev/tty; } 2>/dev/null || fehler "No terminal available (/dev/tty cannot be opened)." \
    "The setup asks for the setup code — run it in an SSH session/terminal."

  # Argumente verarbeiten
  local kanal="stable" kanal_gewaehlt=0 weitere=()
  while [ $# -gt 0 ]; do
    case "$1" in
      --kanal=*) kanal="${1#--kanal=}"; kanal_gewaehlt=1; shift ;;
      --hilfe|-h|--help) hilfe; exit 0 ;;
      *) weitere+=("$1"); shift ;;
    esac
  done

  case "$kanal" in
    stable|beta) : ;;
    *) fehler "Unknown channel in --kanal=: '$kanal' (allowed: beta, stable)." \
         "Use --kanal=stable or --kanal=beta." ;;
  esac

  # 4. Zielordner /opt/praxura/onprem prüfen
  local ziel_ersetzen=0
  if [ -f "/opt/praxura/onprem/.env" ]; then
    fehler "A box is already set up here." \
      "Update: sudo bash /opt/praxura/onprem/update.sh --jetzt — reinstall from scratch: sudo bash /opt/praxura/onprem/install.sh --neu"
  elif [ -d "/opt/praxura/onprem" ]; then
    # Ohne .env = abgebrochene Einrichtung, keine Daten — ohne Rückfrage ersetzen.
    log "/opt/praxura/onprem exists without .env (aborted setup) — replacing it."
    ziel_ersetzen=1
  fi

  # 5. Docker und Compose prüfen
  if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
    docker_installieren
  fi
  systemctl enable --now docker >/dev/null 2>&1 || true

  # 6. Kanal prüfen
  if ! docker manifest inspect "$API_IMAGE_BASIS:$kanal" >/dev/null 2>&1; then
    if [ "$kanal" = "stable" ] && [ "$kanal_gewaehlt" -eq 0 ]; then
      log "Channel 'stable' is not published yet — using 'beta'."
      kanal="beta"
      docker manifest inspect "$API_IMAGE_BASIS:beta" >/dev/null 2>&1 || fehler \
        "Image '$API_IMAGE_BASIS:beta' not reachable." "Registry not reachable, check the internet connection."
    elif [ "$kanal" = "stable" ] && [ "$kanal_gewaehlt" -eq 1 ]; then
      fehler "Channel 'stable' is not published yet." \
        "Wait for the release or install with '--kanal=beta'."
    else
      fehler "Image '$API_IMAGE_BASIS:$kanal' not reachable." "Registry not reachable, check the internet connection."
    fi
  fi
  ok "Channel '$kanal' selected"

  # Temporärordner und Aufräum-Trap
  local tmp; tmp="$(mktemp -d)"
  trap 'docker rm -f praxura-starter-tmp >/dev/null 2>&1 || true; [ -n "${tmp:-}" ] && rm -rf "$tmp"' EXIT

  # 7. Image ziehen und Version ermitteln
  log "Pulling image '$API_IMAGE_BASIS:$kanal'..."
  docker pull "$API_IMAGE_BASIS:$kanal" >/dev/null

  local digest_ref; digest_ref="$(docker image inspect -f '{{index .RepoDigests 0}}' "$API_IMAGE_BASIS:$kanal" 2>/dev/null || true)"
  [ -n "$digest_ref" ] || fehler "Could not read the digest of '$API_IMAGE_BASIS:$kanal'." \
    "Check that the image was downloaded completely."

  local image_version; image_version="$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.version"}}' "$API_IMAGE_BASIS:$kanal" 2>/dev/null || true)"
  [ "$image_version" != "<no value>" ] || image_version=""
  log "Image: $digest_ref"
  log "Version: ${image_version:-unknown}"

  # 8. Bundle extrahieren
  docker rm -f praxura-starter-tmp >/dev/null 2>&1 || true
  docker create --name praxura-starter-tmp "$digest_ref" >/dev/null
  docker cp praxura-starter-tmp:/app/onprem-bundle "$tmp/bundle"
  docker rm -f praxura-starter-tmp >/dev/null 2>&1 || true

  [ -f "$tmp/bundle/install.sh" ] && [ -f "$tmp/bundle/manifest.json" ] || fehler \
    "The image contains no valid on-premise bundle." \
    "Check image '$digest_ref' — /app/onprem-bundle/install.sh or manifest.json is missing."

  # 9. Nach /opt/praxura/onprem verschieben
  install -d -m 0755 /opt/praxura
  [ "$ziel_ersetzen" -eq 1 ] && rm -rf -- /opt/praxura/onprem
  mv "$tmp/bundle" /opt/praxura/onprem

  local version="${image_version:-}"
  [ -n "$version" ] || version="$(grep -oE '"surum"[[:space:]]*:[[:space:]]*"[^"]+"' /opt/praxura/onprem/manifest.json 2>/dev/null | head -1 | sed -E 's/.*"([^"]+)"$/\1/')"
  log "Files of version ${version:-unknown} placed in /opt/praxura/onprem"

  # 10. Vor exec aufräumen und install.sh starten
  docker rm -f praxura-starter-tmp >/dev/null 2>&1 || true
  rm -rf -- "${tmp:?}"
  trap - EXIT

  cd /opt/praxura/onprem
  exec bash install.sh --kanal="$kanal" ${weitere[@]+"${weitere[@]}"} </dev/tty
}

main "$@"
