#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════════════
#  Praxura On-Premise — install.sh (Playbook Phase 2.1c)
# ════════════════════════════════════════════════════════════════════════════
#
#  Erzeugt: 11.09.2026 · Design gesperrt in onprem/REGISTER.md §7G (Konsultation
#  mit dem onprem-Agenten, 16-Schritt-Tabelle, zwei Gegenlesen-Runden — O-63/
#  O-64/O-65) und §7H/O-66 (SMTP-Schritt — seit 02.10.2026 ersetzt, s. u.; damals: SMTP
#  wird HIER gefragt, nicht im Assistenten — GoTrue liest seine Umgebung nur
#  beim Start, ein Browser-Formular käme dort nie an). NICHT ohne erneute
#  Konsultation umbauen — jede Zeile hier hat einen Grund, der dort steht.
#  12.09.2026: Schritt 16 (§7J, O-45 b) richtet die nächtliche Selbst-
#  Aktualisierung ein — install.sh checkt weiterhin den onprem/-Baum aus
#  (§7J J10: NICHT aus dem Bundle, das ist eine offene, spätere Entscheidung).
#  13.09.2026: Schritt 12 (O-26) fragt das Yedekleme-Ziel ab und Schritt 16
#  richtet zusätzlich `praxura-backup.timer` ein (backup.sh, geteilte Routine
#  mit update.sh — onprem/REGISTER.md O-26).
#
#  02.10.2026 (KHS K2.1/K2.5): Schritt 11 fragt den Update-Kanal (beta/stable,
#  O-148) statt SMTP — seit O-142 (01.10.2026) entstehen Konten ohne Mail,
#  die Box braucht keinen Mailserver mehr (optional nur fuer Patientenmails,
#  von Hand in .env, siehe .env.template §4).
#
#  07.10.2026 (K2b.7a): Jeton gilt 14 Tage (SETUP_TOKEN_SEIT); --neuer-jeton gibt
#  einen neuen aus, solange die Einrichtung offen ist; wiederholter Lauf leert
#  den Jeton nach Abschluss (lib-setup-jeton.sh).
#
#  07.10.2026 (O-173, guvenlik S-22): Verschlüsselte Sicherung mit age.
#  Schritt 2 prüft/installiert age; Erstinstallation erzeugt Schlüsselpaar,
#  zeigt privaten Schlüssel einmalig (reveal_once) im selben Block wie DEK;
#  neuer Modus --sicherungsschluessel zur Schlüsselverwaltung.
#
#  Was dieses Skript TUT: Hardware/Software prüfen, .env erzeugen, Geheimnisse
#  AUF DIESEM SERVER würfeln (G2 — keins davon kommt von uns oder geht an uns),
#  ANON_KEY/SERVICE_ROLE_KEY aus JWT_SECRET ableiten (O-60 — NICHT würfeln),
#  Update-Kanal abfragen (O-148), Yedekleme-Ziel abfragen (O-26), die Box
#  hochfahren, mit dem abgeleiteten Schlüssel wirklich testen, die nächtliche
#  Selbst-Aktualisierung UND die nächtliche Yedekleme einrichten.
#
#  Was dieses Skript NICHT TUT: kein Owner-Konto, kein Praxisname. Sobald im
#  Browser der erste Bildschirm des Assistenten (Phase 2.2) erscheint, ist die
#  Aufgabe dieses Skripts erledigt.
#
#  Fehlermodell (K10 — wir kommen nicht in die Box): jeder Schritt meldet
#  [ok]/[fehler]; ein Fehler nennt GEFUNDEN · ERWARTET · WAS TUN und STOPPT.
#  Kein Schritt läuft nach einem Fehler weiter. Alles geht zusätzlich nach
#  install.log — AUSSER den Geheimnissen selbst (nur "erzeugt", nie der Wert).
#
#  Erneuter Lauf: ohne --neu bricht das Skript ab, wenn .env schon existiert
#  (Idempotenz, RELEASE-STANDARD.md §5.5/1 — erzeugte Geheimnisse werden nicht
#  zweimal erzeugt). --neu LÖSCHT die Datenbank — die Bestätigung kommt früh
#  (Schritt 0), die eigentliche Löschung aber erst NACH allen Vorprüfungen
#  (unmittelbar vor Schritt 5): eine Box, die an Schritt 3 (Port belegt)
#  scheitert, soll dabei keine vorhandene Datenbank verloren haben.
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

LOG_FILE="$SCRIPT_DIR/install.log"
ENV_FILE="$SCRIPT_DIR/.env"
ENV_TEMPLATE="$SCRIPT_DIR/.env.template"

# ── Ausgabe-Helfer ───────────────────────────────────────────────────────────
# log(): Bildschirm UND install.log. Für Geheimnis-Werte NIE benutzen — dafür
# gibt es reveal_once(), die absichtlich NICHT nach install.log schreibt.
log() { printf '%s\n' "$*" | tee -a "$LOG_FILE"; }
ok()   { log "  [ok] $*"; }
warn() { log "  [warn] $*"; }
reveal_once() {  # bewusst OHNE tee — siehe Kopf der Datei
  if [ "${FENSTER:-0}" -eq 1 ]; then printf '@@PRAXURA GEHEIM %s\n' "$*"; else printf '%s\n' "$*"; fi
}

# ── Fenster-Modus (--fenster, Konsey 2026-10-13 Stufe 2) ─────────────────────
# Das Windows-Einrichtungsfenster (installieren/install.ps1) startet install.sh
# ohne Terminal und beantwortet die Fragen selbst. Protokoll auf stdout:
#   @@PRAXURA FRAGE <id> <Text>   → Fenster fragt, schreibt EINE Antwortzeile
#   @@PRAXURA GEHEIM <Zeile>      → nur im Schlüssel-Fenster zeigen, nie loggen
#   @@PRAXURA FEHLER <Titel>\t<Gefunden>\t<Was tun>
# Antworten kommen über fd 3 (die stdin-Pipe des Fensters) — Einrichtungscode
# und GESICHERT stehen damit nie in argv, env oder einer Datei (guvenlik).
# Alle anderen Befehle bekommen /dev/null als stdin: ein `docker compose run`
# darf keine Antwort verschlucken.
frage() {
  # $1 Variablenname · $2 Frage-ID · $3 Text (wie bisher bei read -p)
  if [ "${FENSTER:-0}" -eq 1 ]; then
    printf '@@PRAXURA FRAGE %s %s\n' "$2" "$3"
    if ! read -r "$1" <&3; then
      fail "Setup aborted" "no answer to '$2' (window closed?)" "an answer" "Start the setup again."
    fi
  else
    read -r -p "$3" "$1"
  fi
}

fail() {
  # $1 Titel · $2 gefunden · $3 erwartet · $4 was-tun
  log ""
  log "  ✗ [error] $1"
  log "      Found:       $2"
  log "      Expected:    $3"
  log "      What to do:  $4"
  log ""
  log "  Full log: $LOG_FILE"
  exit 1
}

# ist_ja ANTWORT — y/yes (und für das Windows-Fenster weiterhin j/ja) = ja.
ist_ja() {
  case "$1" in y|Y|yes|Yes|YES|j|J|ja|Ja|JA) return 0 ;; *) return 1 ;; esac
}

# env_get KEY — liest eine "KEY=WERT"-Zeile aus .env zurück. Bewusst NICHT
# "grep … | cut …" ohne Absicherung: unter `set -o pipefail` macht ein
# NICHT gefundener Schlüssel grep zu einem Fehlschlag, und dieser Fehlschlag
# reisst unter `set -e` das ganze Skript OHNE Fehlermeldung mit — genau in
# der Zeile, die eigentlich eine ordentliche Meldung erzeugen soll (mit
# lokalem bash nachvollzogen, onprem-Gegenlesen 11.09.2026). Das
# nachgestellte "|| true" faengt NUR den Exit-Code ab, nicht die Ausgabe:
# awk gibt bei keinem Treffer ohnehin sauber eine leere Zeile zurueck.
env_get() {
  awk -F= -v k="$1" '$1==k{sub(/^[^=]*=/,""); print; f=1} END{if(!f) print ""}' "$ENV_FILE" 2>/dev/null || true
}

# set_env KEY VALUE — ersetzt "KEY=" Zeile in .env, ohne den Wert zu loggen.
#
# ACHTUNG: der Wert geht über ENVIRON, NICHT über ein zweites "-v v=...".
# awks "-v"-Zuweisung interpretiert Backslash-Escapes im ÜBERGEBENEN Wert
# (z. B. wird "\b" zu einem Backspace-Byte). ENVIRON liest die Shell-Variable
# roh, ohne dass awk sie nochmal interpretiert.
set_env() {
  local key="$1"
  export SET_ENV_VALUE="$2"
  if grep -q "^${key}=" "$ENV_FILE"; then
    local tmp; tmp="$(mktemp -p "$SCRIPT_DIR")"
    awk -v k="$key" 'BEGIN{FS=OFS="="} $1==k{$0=k"="ENVIRON["SET_ENV_VALUE"]} {print}' "$ENV_FILE" > "$tmp"
    mv "$tmp" "$ENV_FILE"
  else
    # Alte .env ohne Zeilenende am Schluss: sonst klebte der Schlüssel an die letzte Zeile.
    if [ -s "$ENV_FILE" ] && [ -n "$(tail -c 1 "$ENV_FILE")" ]; then printf '\n' >> "$ENV_FILE"; fi
    printf '%s=%s\n' "$key" "$SET_ENV_VALUE" >> "$ENV_FILE"
  fi
  unset SET_ENV_VALUE
}

# O-175: als install-sicherungsschluessel.sh auf einer ALTEN Box (update.sh legt
# die Kopie ab) fehlen lib-ip.sh/lib-setup-jeton.sh evtl. — der Modus
# --sicherungsschluessel braucht keine ihrer Funktionen. Jeder andere Modus
# bricht wie bisher am fehlenden source ab.
_NUR_SCHLUESSEL=0
for _a in "$@"; do [ "$_a" = "--sicherungsschluessel" ] && _NUR_SCHLUESSEL=1; done

# Geteilte IP-Ermittlung mit ip-melden.sh (K2b.6, O-161 L3)
# shellcheck source=./lib-ip.sh
if [ "$_NUR_SCHLUESSEL" -ne 1 ] || [ -f "$SCRIPT_DIR/lib-ip.sh" ]; then source "$SCRIPT_DIR/lib-ip.sh"; fi

# Einrichtungs-Jeton und Hygiene (K2b.7a, O-161 K2b.7)
# shellcheck source=./lib-setup-jeton.sh
if [ "$_NUR_SCHLUESSEL" -ne 1 ] || [ -f "$SCRIPT_DIR/lib-setup-jeton.sh" ]; then source "$SCRIPT_DIR/lib-setup-jeton.sh"; fi

NEU=0
NEUER_JETON=0
SICHERUNGSSCHLUESSEL=0
# K2b.14 (O-176): der Starter (praxura.de/install.sh bzw. install.ps1) hat den
# Kanal schon gewählt und das Bundle aus GENAU diesem Image geholt — Schritt 11
# fragt dann nicht noch einmal (sonst Bundle aus einem Kanal, Image aus dem
# anderen = O-157).
KANAL_VORGABE=""
# Linux (Terminal): Sicherungsziel nur per Option, keine Frage (wir richten die Boxen ein).
BACKUP_ZIEL_VORGABE=""
BACKUP_ZIEL_GESETZT=0
FENSTER=0
KI_EIN=0
for arg in "$@"; do
  [ "$arg" = "--fenster" ] && FENSTER=1
  [ "$arg" = "--ki" ] && KI_EIN=1
  [ "$arg" = "--neu" ] && NEU=1
  case "$arg" in --sicherungsziel=*|--backup-target=*) BACKUP_ZIEL_VORGABE="${arg#*=}"; BACKUP_ZIEL_GESETZT=1 ;; esac
  [ "$arg" = "--neuer-jeton" ] && NEUER_JETON=1
  [ "$arg" = "--sicherungsschluessel" ] && SICHERUNGSSCHLUESSEL=1
  case "$arg" in --kanal=*) KANAL_VORGABE="${arg#--kanal=}" ;; esac
done
case "$KANAL_VORGABE" in
  ""|beta|stable) : ;;
  *) echo "Unknown channel in --kanal=: '$KANAL_VORGABE' (allowed: beta, stable)" >&2; exit 1 ;;
esac

MODUS_ANZAHL=$(( NEU + NEUER_JETON + SICHERUNGSSCHLUESSEL ))
if [ "$MODUS_ANZAHL" -gt 1 ]; then
  fail "Conflicting options" "--neu, --neuer-jeton or --sicherungsschluessel combined" "exactly one mode" \
    "Pick one mode: 'sudo bash install.sh --neu' (reinstall) OR 'sudo bash install.sh --neuer-jeton' (new setup link) OR 'sudo bash install.sh --sicherungsschluessel' (backup key)."
fi

if [ "$SICHERUNGSSCHLUESSEL" -eq 1 ]; then
  printf '\n─── %s (--sicherungsschluessel) ───\n' "$(date '+%Y-%m-%d %H:%M:%S')" >> "$LOG_FILE"
  log "Praxura On-Premise — backup key $(date '+%Y-%m-%d %H:%M:%S')"
  log ""
elif [ "$NEUER_JETON" -eq 1 ]; then
  printf '\n─── %s (--neuer-jeton) ───\n' "$(date '+%Y-%m-%d %H:%M:%S')" >> "$LOG_FILE"
  log "Praxura On-Premise — new setup link $(date '+%Y-%m-%d %H:%M:%S')"
  log ""
else
  : > "$LOG_FILE"
  log "Praxura On-Premise — setup $(date '+%Y-%m-%d %H:%M:%S')"
  log ""
fi

# Das Skript fragt mehrfach interaktiv (Adresse, TLS-Modus, Kanal, ggf. --neu-
# Bestätigung, ggf. Docker-Installation). Aus einer Pipe heraus gestartet
# (z. B. "curl … | sudo bash") liest `read` dann vom Installationsskript
# selbst statt von einer Person — das Fehlermodell (K10: klare Meldung statt
# stillem Abbruch) wäre komplett umgangen (Gegenlesen 11.09.2026, 3. Runde).
if [ "$FENSTER" -eq 1 ]; then
  # Nur auf ausdrücklichen Wunsch (--fenster): Antwortkanal auf fd 3 legen,
  # stdin aller übrigen Befehle = /dev/null (s. frage()). Ohne --fenster gilt
  # die Terminal-Pflicht unten unverändert.
  exec 3<&0 0</dev/null
elif [ "$NEUER_JETON" -ne 1 ] && [ ! -t 0 ]; then
  fail "No interactive terminal" "input does not come from a keyboard (e.g. from a pipe)" \
    "run directly in a terminal" \
    "Use the starter: curl --proto '=https' --tlsv1.2 -fsSL https://praxura.de/install.sh | sudo bash — or run 'sudo bash install.sh' directly in an SSH session."
fi

# ── Schritt 0 — Wurzel + Idempotenz ─────────────────────────────────────────
if [ "$SICHERUNGSSCHLUESSEL" -ne 1 ] && [ "$NEUER_JETON" -ne 1 ]; then
  log "[0/17] Root and re-run check"
fi
if [ "$(id -u)" -ne 0 ]; then
  fail "Not root" "user $(id -un)" "root (needed for Docker, ports 80/443, file permissions)" \
    "Run again with 'sudo bash install.sh'."
fi

if [ "$NEUER_JETON" -eq 1 ]; then
  if [ ! -f "$ENV_FILE" ]; then
    fail "Box was never set up" "no .env file ($ENV_FILE)" "existing .env file" \
      "This box was never set up. Run a normal install: 'sudo bash install.sh'."
  fi

  STATUS_ABG="$(setup_abgeschlossen_lesen)"
  case "$STATUS_ABG" in
    ja)
      SITE_URL_JETON="$(env_get SITE_URL)"
      [ -n "$SITE_URL_JETON" ] || SITE_URL_JETON="https://<adresse>"
      fail "Setup is already finished" "finished in the database" "setup still open" \
        "Log in at ${SITE_URL_JETON}/login.html; forgotten password: 'sudo bash reset-owner-passwort.sh'."
      ;;
    unbekannt)
      fail "Database not readable" "database does not answer or praxura_setup is missing" "readable database" \
        "Run 'docker compose up -d' and try again after 1 minute."
      ;;
    nein)
      : # Einrichtung ist offen — weiter
      ;;
  esac

  JETON="$(setup_jeton_neu)"
  if ! docker compose up -d --no-deps api >>"$LOG_FILE" 2>&1; then
    fail "Could not restart the api service" "'docker compose up -d --no-deps api' failed" "running api service" \
      "Check the container logs: 'docker compose logs api'."
  fi
  ok "New setup link created, api restarted"

  if [ "${PRAXURA_BROWSER_OEFFNEN:-}" = "1" ]; then
    log ""
    log "  The browser will open shortly."
    log ""
  else
    SITE_URL_JETON="$(env_get SITE_URL)"
    [ -n "$SITE_URL_JETON" ] || SITE_URL_JETON="https://<adresse>"
    reveal_once ""
    reveal_once "  ════════════════════════════════════════════════════════════════"
    reveal_once "  Create the owner account (email + password)"
    reveal_once ""
    reveal_once "  Open this link in the browser (one-time, valid 14 days, NOT in install.log):"
    reveal_once ""
    reveal_once "    ${SITE_URL_JETON}/setup.html#${JETON}"
    reveal_once ""
    reveal_once "  Whoever opens the link first creates the owner account — do not forward it."
    reveal_once "  ════════════════════════════════════════════════════════════════"
    reveal_once ""
  fi
  exit 0
fi

# ── Modus: --sicherungsschluessel (O-173, guvenlik S-22) ─────────────────────
if [ "$SICHERUNGSSCHLUESSEL" -eq 1 ]; then
  if [ ! -f "$ENV_FILE" ]; then
    fail "Box was never set up" "no .env file ($ENV_FILE)" "existing .env file" \
      "This box was never set up. Run a normal install: 'sudo bash install.sh'."
  fi

  # Gleiche Sperre wie update.sh/backup.sh: sonst könnte ein nächtliches Update
  # .env während der Eingabe zurückrollen oder diese Rettungskopie löschen (O-175).
  exec 9>"$SCRIPT_DIR/.praxura-update.lock"
  if ! flock -n 9; then
    fail "An update or backup is running" ".praxura-update.lock is held" "free lock" \
      "Wait a few minutes and run again."
  fi

  # age-Werkzeuge prüfen und bei Bedarf installieren
  if ! command -v age >/dev/null 2>&1 || ! command -v age-keygen >/dev/null 2>&1; then
    if command -v apt-get >/dev/null 2>&1; then
      log "  age / age-keygen missing — installing package 'age'..."
      if ! apt-get install -y age >>"$LOG_FILE" 2>&1; then
        fail "Could not install age" "apt-get install -y age failed" "package 'age' from universe" \
          "Enable universe: sudo add-apt-repository universe && sudo apt-get update && sudo apt-get install -y age"
      fi
    else
      fail "age / age-keygen missing" "not installed" "age and age-keygen on the host" \
        "Install age (Ubuntu: sudo add-apt-repository universe && sudo apt-get install -y age)."
    fi
  fi

  ALT_EMPFAENGER="$(env_get BACKUP_EMPFAENGER)"
  if [ -n "$ALT_EMPFAENGER" ]; then
    log ""
    log "  ⚠️  .env already has a backup key:"
    log "      BACKUP_EMPFAENGER=${ALT_EMPFAENGER}"
    log ""
    log "      If you replace it, existing backups can only be restored"
    log "      with the OLD private key!"
    log ""
    frage ers_confirm ersetzen "  Replace the backup key? [y/N] "
    if ! ist_ja "$ers_confirm" && [ "$ers_confirm" != "ERSETZEN" ]; then
      fail "Not confirmed" "'$ers_confirm'" "'y'" "Aborted, the existing backup key was not changed."
    fi
  fi

  log ""
  log "  How should the backup key be set up?"
  log "    [1] Generate a new key pair on the box (recommended)"
  log "    [2] Paste your own public key (age1...)"
  frage wahl schluesselart "  Choice [1/2] (Enter = 1): "
  wahl="${wahl:-1}"

  case "$wahl" in
    1)
      age_out="$(age-keygen 2>/dev/null || true)"
      sec_k="$(printf '%s\n' "$age_out" | grep -E '^AGE-SECRET-KEY-1[0-9A-Z]{58}$' | tr -d '[:space:]' || true)"
      pub_k="$(printf '%s\n' "$age_out" | grep -E '^# public key: age1[0-9a-z]{58}$' | sed 's/^# public key: //' | tr -d '[:space:]' || true)"
      unset age_out
      if [ -z "$sec_k" ] || [ -z "$pub_k" ]; then
        fail "age-keygen failed" "could not create a key pair" "valid age keys" \
          "Check that 'age-keygen' works."
      fi
      pub_check="$(printf '%s\n' "$sec_k" | age-keygen -y 2>/dev/null | tr -d '[:space:]' || true)"
      if [ "$pub_check" != "$pub_k" ]; then
        unset sec_k pub_k pub_check
        fail "Key pair invalid" "derived public key does not match" "matching pair" \
          "Try again: sudo bash install.sh --sicherungsschluessel"
      fi
      unset pub_check

      set_env BACKUP_EMPFAENGER "$pub_k"

      reveal_once ""
      reveal_once "  ════════════════════════════════════════════════════════════════"
      reveal_once "  BACKUP KEY (private age key):"
      reveal_once "  (shown ONLY now, NOT stored on the box, NOT in install.log)"
      reveal_once ""
      reveal_once "    ${sec_k}"
      reveal_once ""
      reveal_once "  Public key (stored in .env):"
      reveal_once "    ${pub_k}"
      reveal_once ""
      reveal_once "  Store it in the password vault or on a SECOND medium — NOT in"
      reveal_once "  the backup folder! Without this private key every backup"
      reveal_once "  made from now on is UNREADABLE."
      reveal_once "  ════════════════════════════════════════════════════════════════"
      reveal_once ""

      while true; do
        frage gesichert_bestaetigt gesichert "  Private key saved? [y/N] "
        { ist_ja "$gesichert_bestaetigt" || [ "$gesichert_bestaetigt" = "GESICHERT" ]; } && break
        log "  Not confirmed — answer 'y' only AFTER the key has been saved."
      done
      unset sec_k pub_k
      ;;
    2)
      frage pub_eingabe age_pub "  Public key (age1...): "
      pub_eingabe="$(printf '%s' "$pub_eingabe" | tr -d '[:space:]')"
      if ! printf '%s' "$pub_eingabe" | grep -qE '^age1[0-9a-z]{58}$'; then
        fail "Invalid age key" "$pub_eingabe" "format ^age1[0-9a-z]{58}$ (62 characters)" \
          "Enter a valid public age key (e.g. created with 'age-keygen')."
      fi
      set_env BACKUP_EMPFAENGER "$pub_eingabe"
      ok "Public backup key written to .env: $pub_eingabe"
      log "  (The private key stays outside the box and never comes here.)"
      unset pub_eingabe
      ;;
    *)
      fail "Invalid choice" "'$wahl'" "1 or 2" "Run again and choose 1 or 2."
      ;;
  esac

  # Kein Container-Neustart nötig: backup.sh läuft auf dem Host und liest
  # .env vor jedem Lauf eigenständig via env_wert() aus. Die Docker-Container
  # benötigen BACKUP_EMPFAENGER nicht (Verschlüsselung erfolgt auf dem Host).
  ok "Backup key set up (no container restart needed)"
  exit 0
fi

if [ -f "$ENV_FILE" ] && [ "$NEU" -ne 1 ]; then
  AUFRAEUM_ERG="$(setup_jeton_aufraeumen)"
  case "$AUFRAEUM_ERG" in
    geleert)
      ok "Setup token removed from .env (setup finished)"
      docker compose up -d --no-deps api >>"$LOG_FILE" 2>&1 || warn "Could not restart the api service after removing the setup token"
      ;;
    unbekannt)
      warn "Setup status not readable — token kept"
      ;;
  esac

  WAS_TUN="Restart the box: 'docker compose up -d'."
  if [ "$AUFRAEUM_ERG" = "offen" ]; then
    WAS_TUN="$WAS_TUN New setup link: 'sudo bash install.sh --neuer-jeton'."
  fi
  WAS_TUN="$WAS_TUN Really reinstall (DELETES THE DATABASE): 'bash install.sh --neu'."

  fail ".env already exists" "$ENV_FILE" "no .env, OR --neu set on purpose" "$WAS_TUN"
fi

NEU_BESTAETIGT=0
if [ "$NEU" -eq 1 ] && [ -d "$SCRIPT_DIR/volumes/db/data" ]; then
  log ""
  log "  ⚠️  --neu: new secrets will be created, but the existing database in"
  log "      volumes/db/data uses the OLD secrets. It will be PERMANENTLY DELETED"
  log "      after the pre-checks."
  frage confirm loeschen "  Delete the existing database? [y/N] "
  if ! ist_ja "$confirm" && [ "$confirm" != "LÖSCHEN" ]; then
    fail "Not confirmed" "'$confirm'" "'y'" "Aborted, nothing was changed."
  fi
  NEU_BESTAETIGT=1
fi
ok "root, fresh setup possible"

# ── Schritt 1 — Hardware ─────────────────────────────────────────────────────
log "[1/17] Hardware check"
CPU_COUNT="$(nproc 2>/dev/null || echo 0)"
MEM_KB="$(awk '/MemTotal/{print $2}' /proc/meminfo 2>/dev/null || echo 0)"
MEM_GB=$(( MEM_KB / 1024 / 1024 ))
DISK_KB="$(df -Pk "$SCRIPT_DIR" 2>/dev/null | awk 'NR==2{print $4}' || echo 0)"
DISK_GB=$(( DISK_KB / 1024 / 1024 ))

# O-174 (K2b.18 b): unsere Images gibt es nur für amd64 — auf ARM (z. B. Hetzner
# CAX) bräche das erste "docker compose pull" mitten in der Einrichtung mit
# "no matching manifest" ab. Lieber hier, vor jeder Änderung, klar abbrechen.
ARCH="$(uname -m 2>/dev/null || echo unbekannt)"
[ "$ARCH" = "x86_64" ] || fail "CPU architecture not supported" "$ARCH" "x86_64 (Intel/AMD)" \
  "Use an x86 server (Hetzner e.g. CX33, not CAX/ARM) — see KURULUM.md Weg C."
[ "$CPU_COUNT" -ge 2 ] || fail "Too few CPU cores" "$CPU_COUNT" "at least 2" "Use a server with at least 2 vCPU."
# Schwelle 3, nicht 4: ein nominell "4 GB"-Server meldet durch Kernel-/
# Hypervisor-Reservierung oft nur 3,7-3,9 GB freien MemTotal — die
# ganzzahlige Division rundet das auf 3 ab. Echte Anforderung bleibt 4 GB.
[ "$MEM_GB" -ge 3 ] || fail "Not enough RAM" "${MEM_GB} GB" "at least 4 GB (may show as ~3 GB)" "Use a server with at least 4 GB RAM."
# Harte Grenze 15 GB, Empfehlung 40 GB (22.10.2026, Kemal): Images ~6-8 GB, ein
# Update hält alte + neue Images kurz gleichzeitig (~2×), dazu DB, Storage, Logs
# und der lokale Arbeitsordner von backup.sh. 15 GB reicht für die Einrichtung;
# für Updates muss die Praxis Platz schaffen — dafür die Warnung darunter.
# 40 GB als harte Grenze sperrte 40-GB-Server aus (frei ~36 GB, O-174).
[ "$DISK_GB" -ge 15 ] || fail "Not enough free disk" "${DISK_GB} GB" "at least 15 GB (40 GB recommended)" "Free up space or use a bigger server."
[ "$DISK_GB" -ge 40 ] || warn "Only ${DISK_GB} GB free — works, but 40 GB is recommended. Updates briefly need twice the space for images — check with df -h, keep backups on an external target."
ok "${CPU_COUNT} vCPU · ${MEM_GB} GB RAM · ${DISK_GB} GB free"

if command -v swapon >/dev/null 2>&1; then
  swapon --show 2>/dev/null | grep -q . || warn "No swap configured — under memory pressure the kernel kills a container instead of slowing down."
else
  warn "swapon not found — could not check swap."
fi

# K2b.18 c (onprem O-161 K2b.7 (e), guvenlik S-50 Bed. 4): nur WARNEN, nicht
# ändern — die Box gehört der Praxis (K10), wir sagen es nur. Ohne sshd (z. B.
# Windows/WSL-Box) gibt es nichts zu prüfen.
if command -v sshd >/dev/null 2>&1; then
  if sshd -T 2>/dev/null | grep -qi '^passwordauthentication yes'; then
    warn "SSH allows password login — unsafe for a server on the internet. See KURULUM.md (Linux-Server absichern)."
  fi
fi

# ── Schritt 2 — Software ─────────────────────────────────────────────────────
log "[2/17] Software check"
command -v curl >/dev/null 2>&1 || fail "curl missing" "not installed" "curl" "apt install curl"
command -v openssl >/dev/null 2>&1 || fail "openssl missing" "not installed" "openssl" "apt install openssl"

if ! command -v age >/dev/null 2>&1 || ! command -v age-keygen >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then
    log "  age / age-keygen missing — installing package 'age'..."
    if ! apt-get install -y age >>"$LOG_FILE" 2>&1; then
      fail "Could not install age" "apt-get install -y age failed" "package 'age' from universe" \
        "Enable universe: sudo add-apt-repository universe && sudo apt-get update && sudo apt-get install -y age"
    fi
  else
    fail "age / age-keygen missing" "not installed" "age and age-keygen on the host" \
      "Install age (Ubuntu: sudo add-apt-repository universe && sudo apt-get install -y age)."
  fi
fi
ok "age + age-keygen present"

if ! printf 'x' | base64 -w0 >/dev/null 2>&1; then
  fail "base64 does not support -w0" "$(base64 --version 2>&1 | head -1)" "GNU coreutils base64" \
    "This script is tested on Ubuntu 24.04 only. Other OS: ask the onprem agent."
fi
ok "base64 -w0 available (GNU coreutils)"

# O-249 (01.12.2026): Semver-Vergleich fuer Docker-Engine- und Compose-Mindestversion.
# Gibt 0 zurueck, wenn $1 >= $2 (Format X.Y.Z, fuehrendes 'v' und Suffixe werden ignoriert).
version_mindestens() {
  local ist="${1#v}" min="${2#v}"
  ist="$(printf '%s' "$ist" | grep -oE '^[0-9]+(\.[0-9]+){0,2}' || true)"
  min="$(printf '%s' "$min" | grep -oE '^[0-9]+(\.[0-9]+){0,2}' || true)"
  [ -n "$ist" ] && [ -n "$min" ] || return 1
  awk -v a="$ist" -v b="$min" 'BEGIN{
    na=split(a, pa, "."); nb=split(b, pb, ".");
    for (i=1; i<=3; i++) {
      va=(i<=na ? pa[i]+0 : 0); vb=(i<=nb ? pb[i]+0 : 0);
      if (va > vb) exit 0;
      if (va < vb) exit 1;
    }
    exit 0;
  }'
}

MIN_DOCKER_VERSION="24.0.0"
MIN_COMPOSE_VERSION="2.20.0"

# K2b.14: Docker installiert der Starter (aus dem signierten apt-Repository,
# guvenlik S-52 Nr. 9) — hier nur noch die Prüfung, kein 'get.docker.com | sh'.
if ! command -v docker >/dev/null 2>&1; then
  fail "Docker not installed" "not installed" "Docker Engine >= ${MIN_DOCKER_VERSION} + Compose plugin >= ${MIN_COMPOSE_VERSION}" "Use the starter (installs Docker): curl --proto '=https' --tlsv1.2 -fsSL https://praxura.de/install.sh | sudo bash"
fi
docker compose version >/dev/null 2>&1 || fail "Docker Compose plugin missing" "not found" "'docker compose' >= ${MIN_COMPOSE_VERSION} (plugin, not the old docker-compose)" "apt install docker-compose-plugin"

DOCKER_VER_IST="$(docker version --format '{{.Server.Version}}' 2>/dev/null || docker version --format '{{.Client.Version}}' 2>/dev/null || true)"
DOCKER_VER_IST="$(printf '%s' "$DOCKER_VER_IST" | tr -d '\r\n')"
if [ -n "$DOCKER_VER_IST" ] && ! version_mindestens "$DOCKER_VER_IST" "$MIN_DOCKER_VERSION"; then
  fail "Docker Engine too old (O-249)" "$DOCKER_VER_IST" ">= ${MIN_DOCKER_VERSION}" \
    "Update Docker from the official apt repository (apt-get update && apt-get install --only-upgrade docker-ce docker-ce-cli containerd.io docker-compose-plugin)."
fi

COMPOSE_VER_IST="$(docker compose version --short 2>/dev/null | sed 's/^v//' | tr -d '\r\n' || true)"
if [ -n "$COMPOSE_VER_IST" ] && ! version_mindestens "$COMPOSE_VER_IST" "$MIN_COMPOSE_VERSION"; then
  fail "Docker Compose plugin too old (O-249)" "$COMPOSE_VER_IST" ">= ${MIN_COMPOSE_VERSION}" \
    "Update the Docker Compose plugin (apt-get update && apt-get install --only-upgrade docker-compose-plugin)."
fi
ok "docker ${DOCKER_VER_IST:-?} + docker compose ${COMPOSE_VER_IST:-?} present (minimum versions met, O-249)"

# ── Schritt 3 — Ports ─────────────────────────────────────────────────────────
log "[3/17] Port check (80, 443)"
if command -v ss >/dev/null 2>&1; then
  for port in 80 443; do
    if ss -ltn 2>/dev/null | awk '{print $4}' | grep -q ":${port}\$"; then
      besetzer="$(ss -ltnp 2>/dev/null | awk -v p=":${port}\$" '$4 ~ p {print $0}' | head -1)"
      # K2b.3 (08.10.2026 gemessen): bei --neu hält die EIGENE laufende Box den Port —
      # sie wird nach den Vorprüfungen ohnehin gestoppt (docker compose down, unten).
      # onprem 08.10: nur wenn genau DIESES Compose-Projekt den Port veröffentlicht.
      if [ "$NEU_BESTAETIGT" -eq 1 ] && printf '%s' "$besetzer" | grep -q 'docker-proxy' \
         && docker compose port caddy "$port" 2>/dev/null | grep -q ":${port}\$"; then
        log "  Port ${port} belongs to the running box — it will be stopped (--neu)"
        continue
      fi
      fail "Port ${port} is in use" "${besetzer:-unknown process}" "port ${port} free (Caddy needs it)" \
        "Stop the service on port ${port} or install on another server."
    fi
  done
  ok "80 and 443 are free"
else
  warn "'ss' not found — port check skipped. 'docker compose up' will report a conflict later, less clearly."
fi

# ── Schritt 4 — Einrichtungscode / Adresse (O-161, K2b.5b) ─────────────────────
log "[4/17] Setup code / box address"

# Umgebung vor Vorlage: erlaubt den lokalen Test gegen merkez/test/dev-server.js (docker compose
# übernimmt ein exportiertes MERKEZ_URL per ${MERKEZ_URL:-} auch in den kayit-Dienst).
MERKEZ_URL_VORLAGE="${MERKEZ_URL:-}"
[ -n "$MERKEZ_URL_VORLAGE" ] || MERKEZ_URL_VORLAGE="$(awk -F= '$1=="MERKEZ_URL"{sub(/^[^=]*=/,""); print; f=1} END{if(!f) print ""}' "$ENV_TEMPLATE" 2>/dev/null || true)"
if [ -z "$MERKEZ_URL_VORLAGE" ] && [ -f "$ENV_FILE" ]; then
  MERKEZ_URL_VORLAGE="$(env_get MERKEZ_URL)"
fi

KAYIT_CODE=""
KAYIT_MODUS="adresse"
SITE_URL=""
HOST_PART=""
CADDY_TLS_MODUS_VALUE="klassisch"
CADDY_TLS_ARG_VALUE="internal"

# Wiederholungsprüfung: Vor dem Code-Dialog prüfen, ob die Box schon registriert ist (O-161)
# (Fehler wird toleriert, da das Image beim Erstlauf noch fehlen darf; --pull never: vor der
# Kanalwahl in Schritt 11 kein Image holen — Schritt 13 prüft nach dem Pull erneut)
durum_json_vorab="$(docker compose --profile kurulum run --rm --no-deps --pull never kayit --durum --json 2>/dev/null || true)"
if printf '%s' "$durum_json_vorab" | grep -qE '"registriert"[[:space:]]*:[[:space:]]*true'; then
  durum_fqdn="$(printf '%s' "$durum_json_vorab" | sed -n 's/.*"fqdn"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
  durum_ad="$(printf '%s' "$durum_json_vorab" | sed -n 's/.*"ad"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
  [ -n "$durum_fqdn" ] || fail "Box identity without address" "registered as ${durum_ad:-?}, but no fqdn" "box.json with fqdn" \
    "Contact support (reconnect code) — do NOT delete the box identity."
  SITE_URL="https://${durum_fqdn}"
  HOST_PART="${durum_fqdn}"
  KAYIT_MODUS="vorhanden"
  log "  Box already registered as ${durum_ad:-$durum_fqdn} (${SITE_URL})"
  ok "Existing identity reused (KAYIT_MODUS=vorhanden)"
elif [ -z "$MERKEZ_URL_VORLAGE" ]; then
  log "  No MERKEZ_URL configured — setup code not available."
  log "  Using manual address entry."
else
  log "  Enter the setup code (XXXX-XXXX-XXXX-XXXX)."
  log "  (Enter with nothing = configure your own address manually)"
  # Sichtbare Eingabe, drei Versuche (Kemal 12.10.2026, erste Einrichtung von Hand:
  # blind getippt, vertippt, Abbruch der ganzen Einrichtung). Der Code ist einmalig
  # und 14 Tage gültig; geloggt wird er weiterhin nie (read schreibt nicht ins Protokoll).
  code_versuche=0
  while :; do
    frage RAW_CODE code "  Setup code: "
    CLEAN_CODE="$(printf '%s' "$RAW_CODE" | tr -d '[:space:]')"
    [ -n "$CLEAN_CODE" ] || break
    # Alphabet: FORMAT_KUTU (0123456789ABCDEFGHJKMNPQRSTVWXYZ, inkl. I, L, O-Toleranz)
    if printf '%s' "$CLEAN_CODE" | grep -qE '^[0-9A-Za-z]{4}-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}$'; then
      KAYIT_CODE="$CLEAN_CODE"; break
    elif printf '%s' "$CLEAN_CODE" | grep -qE '^[0-9A-Za-z]{16}$'; then
      KAYIT_CODE="${CLEAN_CODE:0:4}-${CLEAN_CODE:4:4}-${CLEAN_CODE:8:4}-${CLEAN_CODE:12:4}"; break
    fi
    code_versuche=$((code_versuche + 1))
    if [ "$code_versuche" -ge 3 ]; then
      fail "Invalid code format" "input does not match XXXX-XXXX-XXXX-XXXX" \
        "XXXX-XXXX-XXXX-XXXX (16 letters/digits)" \
        "Enter the setup code from Praxura in the format XXXX-XXXX-XXXX-XXXX."
    fi
    echo "  That does not match XXXX-XXXX-XXXX-XXXX (16 characters, dashes optional). Try again."
  done
  if [ -n "$KAYIT_CODE" ]; then
    KAYIT_MODUS="code"
    ok "Setup code captured (not logged)"
    log "  The code only assigns the box name and certificate. Email and password"
    log "  are created at the very end — via the link shown then."
  fi
  unset RAW_CODE CLEAN_CODE
fi

if [ "$KAYIT_MODUS" = "adresse" ]; then
  log "  Which address will the practice computers use to open the box?"
  log "  Example: https://praxis.home.arpa  (no port — Caddy listens on 443)"
  frage SITE_URL_INPUT adresse "  SITE_URL: "
  case "$SITE_URL_INPUT" in
    https://*) : ;;
    *) fail "Wrong scheme" "$SITE_URL_INPUT" "https://… (no http, TLS is required)" "Start again with https://." ;;
  esac
  # Port oder Pfad im Host-Anteil verboten (O-59: Caddy site-address matcht
  # exakten Host, keinen Pfad).
  HOST_PART="${SITE_URL_INPUT#https://}"
  HOST_PART="${HOST_PART%/}"
  case "$HOST_PART" in
    *:*) fail "Address contains a port" "$SITE_URL_INPUT" "no port — https://name, without :nnnn" \
      "Enter it without a port. Caddy always listens on 443." ;;
    */*) fail "Address contains a path" "$SITE_URL_INPUT" "host only — https://name, no /something" \
      "Enter only the domain/host name, nothing after the first '/'." ;;
  esac
  SITE_URL="https://${HOST_PART}"
  ok "SITE_URL = ${SITE_URL}"
fi

# ── Jetzt erst, nach allen Vorprüfungen: alte Datenbank löschen (falls --neu) ─
if [ "$NEU_BESTAETIGT" -eq 1 ]; then
  log "Pre-checks passed — deleting the existing database now (--neu)"
  # O-161 (K3, K2b.5): `docker compose down -v` würde auch `kimlik` und `acmedns`
  # vernichten. Der Einrichtungscode ist einmalig und Merkez kennt den alten Schlüssel;
  # ein gelöschtes kimlik-Volume erzeugt jedes Mal einen Support-Fall (kod-rebind).
  # Daher nur Container stoppen (--remove-orphans) und gezielt NUR db-config,
  # caddy_config (caddy_data nur ohne Namensdienst, s. u.) löschen. kimlik + acmedns bleiben.
  docker compose --profile diktat down --remove-orphans >/dev/null 2>&1 || true
  # Projektname = oberste `name:`-Zeile der Compose-Datei (nur Spalte 0 — das
  # eingerückte `name:` unter networks ist der Netzname, nicht das Projekt).
  PROJEKT_NAME="${COMPOSE_PROJECT_NAME:-}"
  if [ -z "$PROJEKT_NAME" ] && [ -f "$SCRIPT_DIR/docker-compose.yml" ]; then
    PROJEKT_NAME="$(awk '/^name:[[:space:]]*/{sub(/\r$/, "", $2); print $2; exit}' "$SCRIPT_DIR/docker-compose.yml" 2>/dev/null || true)"
  fi
  [ -n "$PROJEKT_NAME" ] || PROJEKT_NAME="$(basename "$SCRIPT_DIR")"
  NEU_VOLUMES="db-config caddy_data caddy_config"
  # guvenlik S-47 Nachtrag 08.10.2026: Box mit Namensdienst (Code/registriert) behält
  # caddy_data (LE-Konto + Zertifikat). Sonst je --neu ein neues LE-Konto + Zertifikat:
  # 5/Woche je Name (Box bis 168 h ohne Zertifikat, O-172), mit CAA accounturi (K2b.4b)
  # gar keins. Kein Sicherheitsverlust — kimlik + acmedns bleiben ohnehin; Kompromittierung
  # läuft über S-47 Bed. 4 (Wiederverbindungs-Code, Widerruf), nicht über --neu.
  if [ "$KAYIT_MODUS" != "adresse" ]; then
    NEU_VOLUMES="db-config caddy_config"
    log "  caddy_data kept (Let's Encrypt account + box certificate)"
  fi
  for vol in $NEU_VOLUMES; do
    v_ids="$(docker volume ls -q --filter "label=com.docker.compose.project=${PROJEKT_NAME}" --filter "label=com.docker.compose.volume=${vol}" 2>/dev/null || true)"
    if [ -n "$v_ids" ]; then
      # shellcheck disable=SC2086  # mehrere IDs möglich
      docker volume rm $v_ids >/dev/null 2>&1 || warn "Could not remove volume ${vol} (container still running?) — check 'docker volume ls'"
    fi
  done
  rm -rf "$SCRIPT_DIR/volumes/db/data" "$SCRIPT_DIR/volumes/storage"
  # O-191: --neu erzeugt einen NEUEN Datenschlüssel. Bliebe die alte
  # sicherung.json liegen, trüge sie den Abdruck des alten Schlüssels als
  # `_erst` weiter — die gesunde, frische Box zeigte nach der ersten Sicherung
  # dauerhaft „Schlüssel weicht ab" (onprem 11.10.2026).
  rm -f "$SCRIPT_DIR/volumes/status/sicherung.json"
  ok "Old database removed"
fi

# ── Schritt 5 — .env aus Vorlage ─────────────────────────────────────────────
log "[5/17] Create .env from template"
[ -f "$ENV_TEMPLATE" ] || fail "Template missing" "$ENV_TEMPLATE not found" "onprem/.env.template" "Run the starter again (it fetches the full bundle)."
cp "$ENV_TEMPLATE" "$ENV_FILE"
chmod 600 "$ENV_FILE"
chown root:root "$ENV_FILE" 2>/dev/null || true
ok ".env created, chmod 600 (O-61)"

# K4: KI nur auf ausdrücklichen Wunsch. Wirksam erst, wenn das Zentrum die Box freigibt
# (merkez-admin ki-an) und der Praxisinhaber in den Einstellungen einwilligt.
if [ "$KI_EIN" -eq 1 ]; then
  set_env AI_MODE jeton
  set_env AI_PROVIDER azure
  set_env AI_ACTIVATION_READY 1
  set_env AI_MAIL_READY 1
  set_env AI_ALLOW_FREETEXT 1
  ok "AI module prepared (--ki)"
fi

if [ "$KAYIT_MODUS" != "code" ]; then
  set_env SITE_URL "$SITE_URL"
  set_env API_EXTERNAL_URL "$SITE_URL"
  set_env SUPABASE_PUBLIC_URL "$SITE_URL"
fi

# ── Schritt 6 — Geheimnisse würfeln (G2, ausschliesslich auf diesem Server) ──
log "[6/17] Generate secrets (on this server, G2)"
# Alle Werte als HEX, nicht Base64: POSTGRES_PASSWORD landet in mehreren
# postgres://user:PASSWORT@host-Verbindungs-URIs (docker-compose.yml) — ein
# zufälliges '/' oder '+' aus Base64 wäre dort ein URL-Sonderzeichen und
# bräche das Parsing gelegentlich, abhängig vom Zufall. Hex hat dieses
# Problem strukturell nicht (Alphabet 0-9a-f), deshalb einheitlich hex.
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
JWT_SECRET="$(openssl rand -hex 32)"
SECRET_KEY_BASE="$(openssl rand -hex 32)"
# 16 Zeichen = AES-128-Schlüssel, wie Upstreams eigener Default
# "supabaserealtime" (ebenfalls 16 Zeichen) — NICHT -hex 16 (das wären 32).
REALTIME_DB_ENC_KEY="$(openssl rand -hex 8)"
S3_KEY_ID="$(openssl rand -hex 16)"
S3_KEY_SECRET="$(openssl rand -hex 32)"
DATA_ENCRYPTION_KEY="$(openssl rand -hex 32)"
# Einrichtungs-Jeton für den Assistenten (O-62) — HIER erzeugt, nicht erst im
# Ausgabe-Schritt: der `api`-Container liest seine Umgebung beim Start, ein
# Wert, der erst NACH "docker compose up" entsteht, kommt nie an (Gegenlesen
# 11.09.2026 — ursprünglich stand das im letzten Schritt und war wirkungslos).
SETUP_TOKEN="$(openssl rand -hex 24)"
# S-21 (KHS K2.6): eine Rolle je Dienst, ein Passwort je Rolle — wer den
# rest/auth/storage-Container uebernimmt, kennt damit NICHT das Superuser-
# Passwort (volumes/db/praxura-rollen.sql, laeuft nach 99-roles.sql).
PG_AUTHENTICATOR_PASSWORD="$(openssl rand -hex 24)"
PG_AUTH_ADMIN_PASSWORD="$(openssl rand -hex 24)"
PG_STORAGE_ADMIN_PASSWORD="$(openssl rand -hex 24)"

# O-173 (guvenlik S-22): Schlüsselpaar für verschlüsselte Sicherung (age)
# Ausgabe NUR in Shell-Variablen — privater Schlüssel NIE auf Platte, NIE in install.log!
AGE_KEYPAIR="$(age-keygen 2>/dev/null || true)"
AGE_SECRET_KEY="$(printf '%s\n' "$AGE_KEYPAIR" | grep -E '^AGE-SECRET-KEY-1[0-9A-Z]{58}$' | tr -d '[:space:]' || true)"
BACKUP_EMPFAENGER="$(printf '%s\n' "$AGE_KEYPAIR" | grep -E '^# public key: age1[0-9a-z]{58}$' | sed 's/^# public key: //' | tr -d '[:space:]' || true)"
unset AGE_KEYPAIR
[ -n "$AGE_SECRET_KEY" ] && [ -n "$BACKUP_EMPFAENGER" ] || fail "age-keygen failed" "could not create a key pair" "valid age key pair" \
  "Check the age installation (age-keygen)."
pub_check="$(printf '%s\n' "$AGE_SECRET_KEY" | age-keygen -y 2>/dev/null | tr -d '[:space:]' || true)"
if [ "$pub_check" != "$BACKUP_EMPFAENGER" ]; then
  unset AGE_SECRET_KEY BACKUP_EMPFAENGER pub_check
  fail "Key pair invalid" "derived public key does not match" "matching pair" \
    "Check the age installation (age-keygen)."
fi
unset pub_check

set_env POSTGRES_PASSWORD "$POSTGRES_PASSWORD"
set_env JWT_SECRET "$JWT_SECRET"
set_env SECRET_KEY_BASE "$SECRET_KEY_BASE"
set_env REALTIME_DB_ENC_KEY "$REALTIME_DB_ENC_KEY"
set_env S3_PROTOCOL_ACCESS_KEY_ID "$S3_KEY_ID"
set_env S3_PROTOCOL_ACCESS_KEY_SECRET "$S3_KEY_SECRET"
set_env DATA_ENCRYPTION_KEY "$DATA_ENCRYPTION_KEY"
set_env BACKUP_EMPFAENGER "$BACKUP_EMPFAENGER"
set_env SETUP_TOKEN "$SETUP_TOKEN"
set_env SETUP_TOKEN_SEIT "$(date +%s)"
set_env PG_AUTHENTICATOR_PASSWORD "$PG_AUTHENTICATOR_PASSWORD"
set_env PG_AUTH_ADMIN_PASSWORD "$PG_AUTH_ADMIN_PASSWORD"
set_env PG_STORAGE_ADMIN_PASSWORD "$PG_STORAGE_ADMIN_PASSWORD"
ok "Secrets and backup key generated (values NOT logged)"

# ── Schritt 7 — ANON_KEY / SERVICE_ROLE_KEY aus JWT_SECRET ableiten (O-60) ───
log "[7/17] Derive ANON_KEY / SERVICE_ROLE_KEY from JWT_SECRET"
# HS256, per Hand — kein Node auf dem Host nötig (Herleitung gegen Node
# gegengeprüft, onprem/REGISTER.md O-60). exp = 10 Jahre, NICHT JWT_EXPIRY
# (das ist die Sitzungsdauer eingeloggter Nutzer, nicht der API-Schlüssel).
b64url() { base64 -w0 | tr '+/' '-_' | tr -d '='; }
sign_jwt() {
  local role="$1"
  local now exp header payload signing_input signature
  now="$(date +%s)"
  exp=$(( now + 10*365*24*3600 ))
  header='{"alg":"HS256","typ":"JWT"}'
  payload="{\"role\":\"${role}\",\"iss\":\"supabase\",\"iat\":${now},\"exp\":${exp}}"
  signing_input="$(printf '%s' "$header" | b64url).$(printf '%s' "$payload" | b64url)"
  signature="$(printf '%s' "$signing_input" | openssl dgst -sha256 -hmac "$JWT_SECRET" -binary | b64url)"
  printf '%s.%s' "$signing_input" "$signature"
}
ANON_KEY="$(sign_jwt anon)"
SERVICE_ROLE_KEY="$(sign_jwt service_role)"
set_env ANON_KEY "$ANON_KEY"
set_env SERVICE_ROLE_KEY "$SERVICE_ROLE_KEY"
ok "ANON_KEY / SERVICE_ROLE_KEY derived (not random)"

# ── Schritt 8 — SUPABASE_PUBLIC_WSS (O-52 b) ─────────────────────────────────
log "[8/17] SUPABASE_PUBLIC_WSS"
# Ein Origin (Normalfall, siehe .env.template §3): 'self' im CSP deckt das
# eigene wss:// schon ab — Feld bleibt leer, kein Rätselraten nötig.
set_env SUPABASE_PUBLIC_WSS ""
ok "left empty (SUPABASE_PUBLIC_URL = SITE_URL, one origin)"

# ── Schritt 9 — Pflichtfeld-Tor (O-53) ───────────────────────────────────────
log "[9/17] Check required fields before anything starts"
PFLICHTFELDER="ANON_KEY SERVICE_ROLE_KEY JWT_SECRET POSTGRES_PASSWORD DATA_ENCRYPTION_KEY BACKUP_EMPFAENGER SETUP_TOKEN PG_AUTHENTICATOR_PASSWORD PG_AUTH_ADMIN_PASSWORD PG_STORAGE_ADMIN_PASSWORD"
if [ "$KAYIT_MODUS" != "code" ]; then
  PFLICHTFELDER="SITE_URL SUPABASE_PUBLIC_URL $PFLICHTFELDER"
fi
for key in $PFLICHTFELDER; do
  wert="$(env_get "$key")"
  [ -n "$wert" ] || fail "Required field empty: ${key}" "empty" "generated value" "Run again with --neu — this points to a bug in step 6/7."
  if [ "$key" = "SITE_URL" ] || [ "$key" = "SUPABASE_PUBLIC_URL" ]; then
    [ "$wert" != "https://praxis.local" ] || fail "Placeholder not replaced: ${key}" "$wert" "real address" "Enter a valid SITE_URL."
  fi
  if [ "$key" = "BACKUP_EMPFAENGER" ]; then
    printf '%s' "$wert" | grep -qE '^age1[0-9a-z]{58}$' || fail "BACKUP_EMPFAENGER invalid" "$wert" "format ^age1[0-9a-z]{58}$" "Run again with --neu."
  fi
done
ok "all required fields set"


# ── Lokale Zertifizierungsstelle für "eigene Adresse" (K2b.19, O-177, guvenlik S-53) ──
# Caddy's eigene interne CA legte einen unbeschränkten Root-Schlüssel auf die Box:
# wer die Box übernimmt, könnte Zertifikate für JEDE Domain ausstellen, und jeder
# Praxisrechner vertraut ihnen (S-43). Stattdessen: Root + Zwischen-CA mit
# Namensbeschränkung auf genau diesen Box-Namen (IP-Adressen ausgeschlossen, nur
# serverAuth); der Root-Schlüssel entsteht in /dev/shm und wird gelöscht. Caddy
# bekommt nur den Root OHNE Schlüssel + die Zwischen-CA (5 Jahre, Caddy erneuert
# sie nicht). Gemessen 08.10.2026 (WSL, echtes Caddy-Image): Box-Name 200,
# evil.example und IP-Blatt von der Zwischen-CA → "verification failed".
CA_DIR="$SCRIPT_DIR/volumes/caddy-ca"

lokaler_name_pruefen() {
  # $1 = Hostname. Nur EIN eigener Name darf in der Beschränkung stehen — ein
  # Oberbegriff (fritz.box, home.arpa) gäbe das ganze Heimnetz frei (S-53 Nr. 4).
  local h="$1" teile
  case "$h" in
    ''|.*|*..*|*.) fail "Invalid box name" "'$h'" "full name, e.g. praxis.home.arpa" "Run again (--neu) and enter the full name." ;;
  esac
  if printf '%s' "$h" | grep -qE '^[0-9.]+$|:'; then
    fail "IP address instead of a name" "'$h'" "a name, not an IP" "Run again (--neu), e.g. https://praxis.home.arpa — the box only answers to its name."
  fi
  teile="$(printf '%s' "$h" | awk -F. '{print NF}')"
  if [ "$teile" -lt 3 ]; then
    fail "Box name too short" "'$h' ($teile parts)" "at least three parts, e.g. praxis.home.arpa or pc-name.fritz.box" \
      "Run again (--neu). Names like 'fritz.box', 'home.arpa', 'praxis.local' or 'praxis.lan' do not work."
  fi
  case "$h" in
    *.local) fail "Suffix .local not possible" "'$h'" "e.g. praxis.home.arpa" "Run again (--neu) with a name under home.arpa or fritz.box." ;;
  esac
}

lokale_ca_vorbereiten() {
  # $1 = Hostname. Behält eine vorhandene CA, wenn sie GENAU für diesen Namen gilt
  # und die Zwischen-CA noch > 90 Tage läuft — sonst neu (Geräte müssen dann den
  # neuen Root importieren; install.ps1 entfernt den alten per Fingerabdruck).
  local h="$1" nc tmpk
  lokaler_name_pruefen "$h"
  install -d -m 0755 "$CA_DIR"
  if [ -f "$CA_DIR/root.crt" ] && [ -f "$CA_DIR/intermediate.crt" ] && [ -f "$CA_DIR/intermediate.key" ] \
     && openssl x509 -in "$CA_DIR/root.crt" -noout -ext nameConstraints 2>/dev/null | sed -e 's/^[[:space:]]*//' | grep -Fxq "DNS:$h" \
     && openssl x509 -in "$CA_DIR/intermediate.crt" -noout -checkend 7776000 >/dev/null 2>&1; then
    ok "Local certificate authority for $h present (name matches, valid > 90 days)"
  else
    nc="critical,permitted;DNS:$h,excluded;IP:0.0.0.0/0.0.0.0,excluded;IP:::/::"
    tmpk="$(mktemp -d -p /dev/shm 2>/dev/null || mktemp -d)"
    chmod 700 "$tmpk"
    # Auch Strg+C/SIGTERM zwischen Erzeugen und Löschen darf root.key nicht liegen lassen
    # (install.sh hat sonst keinen EXIT-Trap — wird unten wieder aufgehoben).
    _CA_TMPK="$tmpk"
    trap 'rm -rf -- "${_CA_TMPK:-/nonexistent-praxura}"' EXIT
    trap 'rm -rf -- "${_CA_TMPK:-/nonexistent-praxura}"; exit 130' INT TERM HUP
    openssl req -x509 -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
      -keyout "$tmpk/root.key" -out "$tmpk/root.crt" -days 1856 -subj "/CN=Praxura Box CA $h" \
      -addext "basicConstraints=critical,CA:true,pathlen:1" -addext "keyUsage=critical,keyCertSign,cRLSign" \
      -addext "extendedKeyUsage=serverAuth" -addext "nameConstraints=$nc" -addext "subjectKeyIdentifier=hash" \
      >>"$LOG_FILE" 2>&1 || { rm -rf -- "${tmpk:?}"; fail "Root certificate not created" "openssl req" "OpenSSL 3" "Check the log: $LOG_FILE"; }
    # Jeder Fehlerpfad räumt tmpk (mit root.key) selbst — set -e bräche sonst hier ab und
    # ließe den Root-Schlüssel liegen (im mktemp-Fallback sogar auf der Platte).
    openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout "$tmpk/intermediate.key" \
      -out "$tmpk/int.csr" -subj "/CN=Praxura Box Intermediate $h" >>"$LOG_FILE" 2>&1 \
      || { rm -rf -- "${tmpk:?}"; fail "Intermediate key not created" "openssl req" "OpenSSL 3" "Check the log: $LOG_FILE"; }
    printf 'basicConstraints=critical,CA:true,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\nextendedKeyUsage=serverAuth\nnameConstraints=%s\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\n' "$nc" > "$tmpk/int.ext"
    openssl x509 -req -in "$tmpk/int.csr" -CA "$tmpk/root.crt" -CAkey "$tmpk/root.key" \
      -set_serial "0x$(openssl rand -hex 16)" -days 1826 -extfile "$tmpk/int.ext" -out "$tmpk/intermediate.crt" >>"$LOG_FILE" 2>&1 \
      || { rm -rf -- "${tmpk:?}"; fail "Intermediate certificate not created" "openssl x509 -req" "signed intermediate CA" "Check the log: $LOG_FILE"; }
    rm -f -- "$tmpk/root.key"   # S-53 Nr. 1: der Root-Schlüssel existiert nach diesem Punkt nirgends mehr
    install -m 0644 "$tmpk/root.crt" "$CA_DIR/root.crt"
    install -m 0644 "$tmpk/intermediate.crt" "$CA_DIR/intermediate.crt"
    install -m 0600 "$tmpk/intermediate.key" "$CA_DIR/intermediate.key"
    rm -rf -- "${tmpk:?}"
    trap - EXIT INT TERM HUP; _CA_TMPK=""
    LOKALE_CA_NEU=1
    ok "Local certificate authority for $h created (this name only, root key deleted)"
  fi
  printf 'pki {\n\tca local {\n\t\troot {\n\t\t\tcert /etc/praxura/ca/root.crt\n\t\t}\n\t\tintermediate {\n\t\t\tcert /etc/praxura/ca/intermediate.crt\n\t\t\tkey /etc/praxura/ca/intermediate.key\n\t\t}\n\t}\n}\nskip_install_trust\n' > "$CA_DIR/pki.caddy"
  chmod 0644 "$CA_DIR/pki.caddy"
  # Altlast einer früheren Caddy-eigenen CA (S-43 b): Schlüssel weg aus caddy_data.
  docker compose run --rm --no-deps --pull never --entrypoint sh caddy -c 'rm -rf /data/caddy/pki/authorities/local' >>"$LOG_FILE" 2>&1 || true
}
LOKALE_CA_NEU=0

# ── Schritt 10 — TLS-Modus ───────────────────────────────────────────────────
log "[10/17] TLS mode"
if [ "$KAYIT_MODUS" = "code" ] || [ "$KAYIT_MODUS" = "vorhanden" ]; then
  if [ "$KAYIT_MODUS" = "code" ]; then
    log "  TLS: Let's Encrypt via the Praxura name service (DNS-01) — set after registration."
  else
    log "  TLS: Let's Encrypt via the Praxura name service (DNS-01) — checked before start."
  fi
else
  set_env CADDY_TLS_MODUS "klassisch"
  CADDY_TLS_MODUS_VALUE="klassisch"
  log "  Is ${SITE_URL} reachable from outside this network via a real domain"
  log "  (public DNS), AND should Let's Encrypt issue a real certificate?"
  frage tls_antwort tls "  Set up a real certificate? [y/N] "
  if ist_ja "$tls_antwort"; then
    frage acme_mail acme_mail "  Email for Let's Encrypt notices: "
    [ -n "$acme_mail" ] || fail "No email address" "empty" "a valid email address" "Run again and enter an address."
    CADDY_TLS_ARG_VALUE="$acme_mail"
    set_env CADDY_TLS_ARG "$CADDY_TLS_ARG_VALUE"
    set_env HSTS_MAX_AGE "86400"   # O-172: 1 Tag, bis eine Erneuerung beobachtet ist (nicht 2 Jahre)
    ok "TLS: Let's Encrypt (${acme_mail})"
  else
    lokaler_name_pruefen "$HOST_PART"   # früh scheitern, nicht erst vor dem Start
    CADDY_TLS_ARG_VALUE="internal"
    set_env CADDY_TLS_ARG "$CADDY_TLS_ARG_VALUE"
    set_env HSTS_MAX_AGE "0"
    ok "TLS: the box's own certificate authority (only for ${HOST_PART}, LAN only)"
    log "  ⚠️  Every practice computer must trust the box root certificate once"
    log "      (the last step shows where it is), otherwise the browser shows a warning."
  fi
fi

# ── Schritt 11 — Update-Kanal (KHS K2.1, onprem O-148) ───────────────────────
# Ersetzt den früheren SMTP-Schritt (O-66) — seit O-142 (01.10.2026) braucht
# die Box keinen Mailserver mehr, Konten entstehen ohne Mail.
#
# ⚠️ Die Vorlage (.env.template) behält ':stable' als Wert — der Kanal wird
# NUR hier in die .env geschrieben. Stünde ':beta' in der Vorlage, würde
# update.sh's .env-Zusammenführung (J4) jede ':stable'-Box beim nächsten
# Update still auf beta umstellen (onprem-Vorprüfung 02.10.2026).
# Kanalwechsel später = nur VORWÄRTS sinnvoll: beta→stable, solange stable
# älter ist, hält der Migrations-Runner mit 'downgrade' an (migrate.js).
log "[11/17] Update channel"
if [ -n "$KANAL_VORGABE" ]; then
  kanal="$KANAL_VORGABE"
  log "  chosen by the starter: ${kanal}"
elif [ "$FENSTER" -eq 1 ]; then
  log "  beta   = every published version (test/pilot box, decision K-1)"
  log "  stable = only versions that ran 72 hours on a test box first"
  frage kanal kanal "  Channel [beta/stable] (Enter = beta): "
  kanal="${kanal:-beta}"
else
  # Linux-Terminal: keine Frage — ohne --kanal= gilt beta (Entscheidung K-1).
  kanal="beta"
  log "  no --kanal= given: beta"
fi
case "$kanal" in
  beta|stable) : ;;
  *) fail "Unknown channel" "'$kanal'" "beta or stable" "Run again with --kanal=beta or --kanal=stable." ;;
esac
api_img="$(env_get PRAXURA_API_IMAGE)"
fe_img="$(env_get PRAXURA_FRONTEND_IMAGE)"
api_img="${api_img%:*}:${kanal}"
fe_img="${fe_img%:*}:${kanal}"
# Vorab prüfen, ob es den Kanal in der Registry überhaupt gibt — sonst
# scheiterte das erst in Schritt 13, nach allen Fragen (Y2: ':stable' wurde
# bis 0.2.0 nie veröffentlicht). Ohne Netz kein Abbruch, nur eine Warnung.
if ! docker manifest inspect "$api_img" >/dev/null 2>&1; then
  if [ "$kanal" = "stable" ] && [ -n "$KANAL_VORGABE" ]; then
    fail "Channel 'stable' not available" "$api_img not in the registry" "the channel the starter fetched the bundle from" "Run the starter again — it falls back to 'beta'."
  elif [ "$kanal" = "stable" ]; then
    warn "Channel 'stable' is not published (yet): $api_img — using 'beta'"
    if [ "$FENSTER" -eq 1 ]; then
      frage auf_beta auf_beta "  Use 'beta' instead? [Y/n] "
      if [ "$auf_beta" = "n" ] || [ "$auf_beta" = "N" ]; then
        fail "Channel 'stable' not available" "$api_img not in the registry" "a published channel" "Install with channel 'beta' — ':stable' only exists after 72 h of test operation (RELEASE-STANDARD.md §6.3)."
      fi
    fi
    kanal="beta"
    api_img="${api_img%:*}:beta"
    fe_img="${fe_img%:*}:beta"
  else
    warn "Registry not reachable or image missing ($api_img) — step 13 will try anyway."
  fi
fi
set_env PRAXURA_API_IMAGE "$api_img"
set_env PRAXURA_FRONTEND_IMAGE "$fe_img"
ok "Channel: ${kanal} ($api_img)"

# ── Schritt 12 — Sicherungsziel (O-26) ───────────────────────────────────────
# Windows-Fenster fragt weiterhin. Linux-Terminal fragt NICHT mehr (Kemal
# 22.12.2026: die Boxen richten wir selbst ein) — Ziel per --sicherungsziel=PFAD,
# sonst bleibt es in der Box, mit deutlicher Warnung hier und in install.log.
# Später änderbar: BACKUP_ZIEL in .env.
log "[12/17] Backup target (nightly backup + backup before database updates)"
if [ "$FENSTER" -eq 1 ]; then
  log "  Without a target, backups live ON THIS BOX'S DISK — a disk failure loses"
  log "  them TOGETHER with the database. Recommended: a mounted drive (NAS, network share, external disk)."
  frage backup_ziel sicherungsziel "  Backup target (empty = on the box, otherwise the path of a mounted drive, e.g. /mnt/sicherung): "
else
  backup_ziel="$BACKUP_ZIEL_VORGABE"
fi
if [ -n "$backup_ziel" ]; then
  if [ ! -d "$backup_ziel" ]; then
    warn "Path is not a directory: $backup_ziel — saved anyway, but the first backup will fail. Make the mount permanent (fstab), then once: sudo touch '$backup_ziel/.praxura-backup-ziel'"
  else
    # O-154: Markierung "dieses Ziel ist eingebunden" — backup.sh schreibt nur
    # dorthin, wo sie liegt. Ist die Platte spaeter nicht eingesteckt, fehlt
    # sie (leerer Einhaengepunkt) und die Sicherung bricht laut ab, statt
    # still auf die Box-Platte zu schreiben.
    touch "$backup_ziel/.praxura-backup-ziel" 2>/dev/null \
      || warn "Could not write the marker file ($backup_ziel) — is the target writable?"
  fi
  set_env BACKUP_ZIEL "$backup_ziel"
  ok "Backup target: $backup_ziel (off the box)"
else
  set_env BACKUP_ZIEL ""
  warn "No backup target — backups stay on the box (backups/). Change later via BACKUP_ZIEL in .env (or install with --sicherungsziel=/path)."
fi

# ── Schritt 13 — pull, Volumes, Registrierung + up ───────────────────────────
log "[13/17] Pull images, register identity and start"
if ! docker compose pull 2>&1 | tee -a "$LOG_FILE"; then
  fail "Could not pull images" "docker compose pull failed" \
    "${api_img} and ${fe_img} reachable (ghcr.io, no login)" \
    "Check the server's internet connection ('curl -I https://ghcr.io'). If 'stable' was never published: 'bash install.sh --neu --kanal=beta'."
fi
# K2b.14 (O-176): Dateien und Images müssen aus DERSELBEN Version stammen —
# sonst läuft z. B. eine neuere compose-Datei gegen ein älteres Image (O-157).
# Fängt auch ab, dass ':stable' während der Einrichtung weitergezogen ist.
# Hart nur auf dem Starter-Weg (--kanal= gesetzt): ein git-Checkout trägt die
# manifest.json von HEAD, ':stable' kann dort legitim älter sein → nur Warnung.
bundle_surum=""
if [ -f "$SCRIPT_DIR/manifest.json" ]; then
  bundle_surum="$(grep -o '"surum"[[:space:]]*:[[:space:]]*"[^"]*"' "$SCRIPT_DIR/manifest.json" | head -1 | sed 's/.*"\([^"]*\)"$/\1/' || true)"
fi
if [ -n "$bundle_surum" ]; then
  _abweichung=""
  for _img in "$api_img" "$fe_img"; do
    _v="$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.version"}}' "$_img" 2>/dev/null || true)"
    [ "$_v" != "<no value>" ] || _v=""
    [ "$_v" = "$bundle_surum" ] || _abweichung="$_abweichung $_img='${_v:-unbekannt}'"
  done
  if [ -z "$_abweichung" ]; then
    ok "Files and images: version ${bundle_surum}"
  elif [ -n "$KANAL_VORGABE" ]; then
    fail "Versions do not match" "files ${bundle_surum},${_abweichung}" "same version" \
      "Run the starter again (fetches files and image from the same channel)."
  else
    warn "Files ${bundle_surum}, images${_abweichung} — installed without the starter; update.sh aligns them on its next run."
  fi
else
  warn "manifest.json missing — version check skipped (installed without the starter)"
fi

# Volumes vorbereiten (K13) — in JEDEM Weg (code/adresse/vorhanden)
log "  Preparing volumes for identity and DNS (K13)..."
if ! docker compose --profile kurulum run --rm --no-deps --entrypoint true kayit 2>&1 | tee -a "$LOG_FILE"; then
  fail "Could not prepare volumes" "kayit entrypoint true failed" \
    "volume initialisation (kimlik/acmedns)" \
    "Check Docker permissions and disk space."
fi
ok "Volumes for box identity and DNS prepared (K13)"

# Registrierung im Code-Weg
if [ "$KAYIT_MODUS" = "code" ]; then
  # Nochmals --durum prüfen: falls schon registriert → überspringen
  durum_json_nochmals="$(docker compose --profile kurulum run --rm --no-deps kayit --durum --json 2>/dev/null || true)"
  if printf '%s' "$durum_json_nochmals" | grep -qE '"registriert"[[:space:]]*:[[:space:]]*true'; then
    durum_fqdn="$(printf '%s' "$durum_json_nochmals" | sed -n 's/.*"fqdn"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
    durum_ad="$(printf '%s' "$durum_json_nochmals" | sed -n 's/.*"ad"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
    [ -n "$durum_fqdn" ] || fail "Box identity without address" "registered as ${durum_ad:-?}, but no fqdn" "box.json with fqdn" \
      "Contact support (reconnect code) — do NOT delete the box identity."
    SITE_URL="https://${durum_fqdn}"
    HOST_PART="${durum_fqdn}"
    set_env SITE_URL "$SITE_URL"
    set_env API_EXTERNAL_URL "$SITE_URL"
    set_env SUPABASE_PUBLIC_URL "$SITE_URL"
    KAYIT_MODUS="vorhanden"
    log "  Box already registered as ${durum_ad:-$durum_fqdn} (${SITE_URL})"
    ok "Registration skipped (already present)"
    unset KAYIT_CODE
  else
    log "  Requesting a name suggestion from Merkez..."
    gewaehlter_name=""
    while true; do
      vorschlag_json="$(KAYIT_CODE="$KAYIT_CODE" docker compose --profile kurulum run --rm --no-deps -e KAYIT_CODE kayit --nur-vorschlag --json 2>>"$LOG_FILE" || true)"
      fehler_msg="$(printf '%s' "$vorschlag_json" | sed -n 's/.*"fehler"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
      if [ -n "$fehler_msg" ]; then
        fail "Name suggestion failed" "$fehler_msg" "valid name suggestion from Merkez" \
          "Check the setup code and that MERKEZ_URL is reachable."
      fi
      v_name="$(printf '%s' "$vorschlag_json" | sed -n 's/.*"name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
      v_fqdn="$(printf '%s' "$vorschlag_json" | sed -n 's/.*"fqdn"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
      if [ -z "$v_fqdn" ]; then
        fail "Invalid answer from Merkez" "$vorschlag_json" "JSON with fqdn and name" \
          "Check that MERKEZ_URL is reachable."
      fi
      log "  Suggested address: https://${v_fqdn}"
      if printf '%s' "$vorschlag_json" | grep -qE '"rebind"[[:space:]]*:[[:space:]]*true'; then
        gewaehlter_name="$v_name"
        log "  Reconnect code: keeping the previous address"
        break
      fi
      # Linux-Terminal: Vorschlag ohne Frage übernehmen (Namen sind ohnehin zufällig).
      if [ "$FENSTER" -ne 1 ]; then
        gewaehlter_name="$v_name"
        break
      fi
      frage name_antwort name "  Use this name? [Y/n] (n = suggest another): "
      if [ -z "$name_antwort" ] || ist_ja "$name_antwort"; then
        gewaehlter_name="$v_name"
        break
      fi
      log "  Requesting a new name suggestion..."
    done

    log "  Registering box as '${gewaehlter_name}' with Merkez..."
    LAN_IP="$(lan_ip_ermitteln)"
    # Leere IP = Netz noch nicht bereit (DHCP). NICHT still auf 'internet' fallen —
    # der Modus wird hier einmalig festgelegt (O-161 L1) und bliebe dauerhaft falsch.
    [ -n "$LAN_IP" ] || fail "No network address found" "no default route" "connected network" \
      "Check the network, wait a few seconds and run install.sh again (the code is not used up yet)."
    ip_modus="internet"
    ip_param="--internet"
    if ist_rfc1918 "$LAN_IP"; then
      ip_modus="lan"
      ip_param="--lan-ip $LAN_IP"
    fi

    # shellcheck disable=SC2086
    reg_json="$(KAYIT_CODE="$KAYIT_CODE" docker compose --profile kurulum run --rm --no-deps -e KAYIT_CODE kayit --name "$gewaehlter_name" $ip_param --json 2>>"$LOG_FILE" || true)"
    unset KAYIT_CODE

    fehler_msg="$(printf '%s' "$reg_json" | sed -n 's/.*"fehler"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
    if [ -n "$fehler_msg" ]; then
      fail "Registration with Merkez failed" "$fehler_msg" "successful registration" \
        "Check the message (internet, setup code). Details in $LOG_FILE. Code already used: contact support."
    fi

    reg_fqdn="$(printf '%s' "$reg_json" | sed -n 's/.*"fqdn"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
    if [ -z "$reg_fqdn" ]; then
      fail "No FQDN in the registration answer" "$reg_json" "JSON with fqdn" \
        "Contact support."
    fi

    if printf '%s' "$reg_json" | grep -qE '"ip"[[:space:]]*:[[:space:]]*\{[^{}]*"ok"[[:space:]]*:[[:space:]]*false'; then
      warn "Address registered, but IP not set yet — the next IP sync will do it"
    fi

    SITE_URL="https://${reg_fqdn}"
    HOST_PART="${reg_fqdn}"
    set_env SITE_URL "$SITE_URL"
    set_env API_EXTERNAL_URL "$SITE_URL"
    set_env SUPABASE_PUBLIC_URL "$SITE_URL"
    ok "Box registered: ${SITE_URL}"

    # Modus einmalig bei der Einrichtung festlegen (K2b.6 / L1, L5, L10)
    ip_modus_yaz "$SCRIPT_DIR/volumes/ip" "$LAN_IP" >/dev/null || fail "Could not write the IP mode" \
      "write error in $SCRIPT_DIR/volumes/ip" "volumes/ip writable" \
      "Check write permissions on volumes/ip."
  fi
fi

# Verzeichnis für IP-Mount vor erstem Start immer anlegen (L5, Adress-Weg ohne Dateien)
mkdir -p "$SCRIPT_DIR/volumes/ip"
chmod 0755 "$SCRIPT_DIR/volumes/ip"
# O-191: Host-Zustandsdateien für /api/status (in `api` :ro gemountet).
mkdir -p "$SCRIPT_DIR/volumes/status"
chmod 0755 "$SCRIPT_DIR/volumes/status"

# Im Weg 'vorhanden' (falls Datei fehlt): Modus ebenfalls festlegen (L1, L10)
if [ "$KAYIT_MODUS" = "vorhanden" ] && [ ! -f "$SCRIPT_DIR/volumes/ip/modus" ]; then
  v_rc=0
  v_modus="$(ip_modus_yaz "$SCRIPT_DIR/volumes/ip" "$(lan_ip_ermitteln)")" || v_rc=$?
  if [ "$v_rc" -eq 1 ]; then
    warn "No network address — IP mode will be set on the next update"
  elif [ "$v_rc" -ne 0 ]; then
    warn "Could not set the IP mode (code $v_rc) — check write permissions on volumes/ip"
  fi
fi

# TLS-Modus für Code-/Vorhanden-Weg festlegen (K2b.4, O-161 / O-171):
# Liegt NACH der Registrierung und textlich VOR dem ersten 'docker compose up -d',
# das caddy startet (onprem-tls-modus).
if [ "$KAYIT_MODUS" = "code" ] || [ "$KAYIT_MODUS" = "vorhanden" ]; then
  durum_tls_json="$(docker compose --profile kurulum run --rm --no-deps --pull never kayit --durum --json 2>/dev/null || true)"
  if printf '%s' "$durum_tls_json" | grep -qE '"acmedns"[[:space:]]*:[[:space:]]*true'; then
    set_env CADDY_TLS_MODUS "acmedns"
    set_env HSTS_MAX_AGE "86400"
    CADDY_TLS_MODUS_VALUE="acmedns"
    ok "TLS: Let's Encrypt via the Praxura name service (DNS-01)"
  else
    set_env CADDY_TLS_MODUS "klassisch"
    set_env CADDY_TLS_ARG "internal"
    set_env HSTS_MAX_AGE "0"
    CADDY_TLS_MODUS_VALUE="klassisch"
    CADDY_TLS_ARG_VALUE="internal"
    warn "Box certificate access missing — falling back to an internal certificate"
    log "      What to do: run install.sh again; if that does not help: support (KURULUM.md §10)"
  fi
fi

# Pflichtfeld-Tor direkt vor dem Start: SITE_URL darf nicht leer und kein Platzhalter sein
site_tor="$(env_get SITE_URL)"
[ -n "$site_tor" ] || fail "Required field empty before start: SITE_URL" "empty" "an address" "Repeat registration or address entry."
[ "$site_tor" != "https://praxis.local" ] || fail "Placeholder in SITE_URL not replaced" "$site_tor" "real address" "Repeat registration with Merkez or address entry."
for k in API_EXTERNAL_URL SUPABASE_PUBLIC_URL; do
  v="$(env_get "$k")"
  [ -n "$v" ] && [ "$v" != "https://praxis.local" ] || fail "Required field $k invalid before start" "${v:-empty}" "real address" "Repeat registration or address entry."
done

# K2b.19: lokale CA nur bei klassisch+internal; sonst darf keine pki-Datei Caddy
# eine interne CA aufzwingen (acmedns: S-47 Bedingung 2).
if [ "$(env_get CADDY_TLS_MODUS)" != "acmedns" ] && [ "$(env_get CADDY_TLS_ARG)" = "internal" ]; then
  _ca_host="${site_tor#https://}"; _ca_host="${_ca_host%%/*}"
  lokale_ca_vorbereiten "$_ca_host"
else
  rm -f -- "$CA_DIR/pki.caddy"
fi

if ! docker compose up -d 2>&1 | tee -a "$LOG_FILE"; then
  log "  Last lines of 'api' (most common cause — migration chain):"
  docker compose logs --tail=40 api 2>&1 | tee -a "$LOG_FILE" || true
  fail "Could not start the containers" "docker compose up -d failed" "all containers started" \
    "Send the 'api' log lines above (also in $LOG_FILE) to support."
fi
ok "Containers started"

# ── Schritt 14 — Gesundheitsprüfung ──────────────────────────────────────────
log "[14/17] Waiting until all services are healthy (up to 3 minutes)"
# Geteilte Prüfung mit update.sh (O-45 (b), §7J J5 Schritt 9) — EIN Ort,
# damit die beiden nie auseinanderdriften (O-63 ist genau das einmal passiert).
# shellcheck source=./lib-health.sh
source "$SCRIPT_DIR/lib-health.sh"
warte_auf_gesundheit 180 || fail "Not all containers became healthy" "not all containers 'running'+'healthy' after 3 minutes" "8 containers, all 'running' + 'healthy'" \
  "Check 'docker compose ps --all' and 'docker compose logs' on the server."
# O-193 (0.6.0): gesund ≠ bereit — der Wartungsmodus (Baseline-Migration
# gescheitert) zählt im api-Healthcheck als gesund. Ohne diese Prüfung stünde
# unten „Installation fertig", während die Box nur die Wartungsmeldung zeigt.
install_bereit="$(bereitschaft_pruefen 60)"
[ "$install_bereit" = "ok" ] || fail "The database is not ready" "/health/ready: $install_bereit" "/health/ready 200" \
  "Check 'docker compose logs api' on the server (lines [migrate])."

# ── Schritt 15 — Schlüsselbeweis (O-60) ──────────────────────────────────────
log "[15/17] Test the derived keys for real"
# --resolve: SITE_URL loest sich auf DIESEM Server selbst noch nirgends auf
# (der hosts-/DNS-Hinweis kommt erst im letzten Schritt) — ohne diesen Zwang
# scheitert der Test an einer Namensaufloesung, nicht am Schluessel, und
# fuehrt bei --neu in einen Datenverlust-Zirkel (O-65, Gegenlesen 11.09.2026).
# "localhost" waere FALSCH: Caddy matcht auf den Host-Namen (O-59).
RESOLVE_ARG="--resolve"
RESOLVE_VAL="${HOST_PART}:443:127.0.0.1"
# ⚠️ O-76 (12.09.2026, erster echter End-zu-Ende-Lauf, Ubuntu 24.04 + echtes
# systemd + echtes GHCR-Image): DIESER Test lief zuvor gegen den nackten
# Wurzelpfad "/rest/v1/" — PostgREST baut dafuer sein volles OpenAPI-Dokument
# ueber JEDE Relation/RPC (bei unserer Groesse: 92 Relationen, 108 Beziehungen,
# 292 RPCs). Das ist KEIN Cache-Problem (Schema-Cache laedt in <1ms) sondern
# eine echte, jedes Mal >3s dauernde Katalog-Abfrage — und kollidiert
# deterministisch mit Supabase's eigenem, fest einprogrammiertem
# "statement_timeout=3s" fuer die Rolle `anon` (gemessen: 5/5 Versuche exakt
# ~3.0s, HTTP 500 "canceling statement due to statement timeout"; derselbe
# Server antwortete auf "/rest/v1/profiles?limit=1" in ~15ms mit HTTP 200).
# Ergebnis: Schritt 14 schlug auf JEDER echten Installation IMMER fehl —
# nicht testumgebungsspezifisch, sondern eine echte, schemagroessenbedingte
# Blockade. Ziel ist jetzt eine gezielte, immer vorhandene Tabelle statt des
# vollen Wurzelpfads — `profiles` ist Teil von 0000_baseline.sql und existiert
# auf jeder Installation, RLS filtert für `anon` auf eine leere Liste ([]),
# aber der HTTP-Status beweist weiterhin exakt das, was O-60 wissen will.
# 22.10.2026 (Beta-Test Linux, HTTP 401 + PostgREST error=42501): seit 0072
# darf anon auf profiles nur noch 11 Spalten lesen — ohne select= fragt PostgREST
# alle Spalten ab und bekommt "permission denied". `id` gehoert zu den freigegebenen.
TESTPFAD="${SITE_URL}/rest/v1/profiles?select=id&limit=1"
# Caddy kann bereits gesund sein, während die Zertifikatsausstellung läuft.
# Alle Modi begrenzt prüfen; öffentliche CA strikt, interne CA mit eigener Root.
tls_pruef_args=(-fsS)
if [ "$CADDY_TLS_MODUS_VALUE" = "klassisch" ] && [ "$CADDY_TLS_ARG_VALUE" = "internal" ]; then
  tls_pruef_args=(-fsS --cacert "${CA_DIR}/root.crt")
fi
log "  Waiting for a trusted HTTPS certificate (up to 5 minutes) ..."
zert_da=0
zert_deadline=$((SECONDS + 300))
for _ in $(seq 1 60); do
  [ "$SECONDS" -ge "$zert_deadline" ] && break
  if curl --connect-timeout 3 --max-time 5 "${tls_pruef_args[@]}" "$RESOLVE_ARG" "$RESOLVE_VAL" -o /dev/null "${SITE_URL}/login.html"; then
    zert_da=1; break
  fi
  [ "$SECONDS" -ge "$zert_deadline" ] && break
  sleep 5
done
[ "$zert_da" -eq 1 ] || fail "HTTPS certificate cannot be verified" "TLS check failed within the time limit" "valid certificate chain for the box address" \
  "Check DNS, clock and certificate. With the box's own CA check the root file; do not bypass with -k."
ok "HTTPS certificate chain verified; check trust on the practice devices separately"

ohne_key="$(curl --connect-timeout 3 --max-time 5 -sk "$RESOLVE_ARG" "$RESOLVE_VAL" -o /dev/null -w '%{http_code}' "$TESTPFAD" || echo 000)"
mit_key="$(curl --connect-timeout 3 --max-time 5 -sk "$RESOLVE_ARG" "$RESOLVE_VAL" -o /dev/null -w '%{http_code}' -H "Authorization: Bearer ${ANON_KEY}" -H "apikey: ${ANON_KEY}" "$TESTPFAD" || echo 000)"
# Verfälschter Schlüssel — NUR im Authorization-Header, apikey bleibt echt:
# Kongs key-auth prüft ausschliesslich den apikey-Header als Zeichenkette
# gegen sein eigenes kong.yml (aus demselben .env erzeugt) und würde einen
# ZUGLEICH verfälschten apikey schon selbst mit 401 abweisen — der Test
# bewiese dann nur "Kong vergleicht Zeichenketten", nicht "die Signatur wird
# geprüft". Nur mit echtem apikey + kaputter Signatur im Authorization-Header
# erreicht die Anfrage wirklich PostgREST, wo O-60s eigentliche Sorge liegt
# (3. Gegenlesen-Runde, 11.09.2026 — 2. Runde hatte beide Header verfälscht
# und damit am Kong-Layer gemessen, nicht am PostgREST-Layer).
mit_kaputtem_key="$(curl --connect-timeout 3 --max-time 5 -sk "$RESOLVE_ARG" "$RESOLVE_VAL" -o /dev/null -w '%{http_code}' -H "Authorization: Bearer ${ANON_KEY}x" -H "apikey: ${ANON_KEY}" "$TESTPFAD" || echo 000)"

if [ "$mit_key" != "200" ]; then
  fail "Derived key not accepted" "HTTP ${mit_key} with apikey" "HTTP 200" \
    "JWT_SECRET changed after derivation, or Kong/PostgREST not ready yet. Try 'bash install.sh --neu' again."
fi
if [ "$mit_kaputtem_key" = "200" ]; then
  fail "Test is blind — a forged key was accepted too" "HTTP 200 with a deliberately wrong signature" "HTTP 401" \
    "Kong/PostgREST do not verify the signature — ask the onprem agent BEFORE the box goes live."
fi
if [ "$ohne_key" != "401" ]; then
  warn "Without apikey: HTTP ${ohne_key} instead of 401 — check Kong before the box goes live."
fi
ok "ANON_KEY accepted (200), forged key rejected, no key rejected (${ohne_key})"

# SERVICE_ROLE_KEY separat pruefen — eine falsch abgeleitete Signatur waere
# sonst erst im Assistenten (Phase 2.2, service_role-Aufrufe) aufgefallen.
mit_service_key="$(curl --connect-timeout 3 --max-time 5 -sk "$RESOLVE_ARG" "$RESOLVE_VAL" -o /dev/null -w '%{http_code}' -H "Authorization: Bearer ${SERVICE_ROLE_KEY}" -H "apikey: ${SERVICE_ROLE_KEY}" "$TESTPFAD" || echo 000)"
if [ "$mit_service_key" != "200" ]; then
  fail "SERVICE_ROLE_KEY not accepted" "HTTP ${mit_service_key}" "HTTP 200" \
    "Same as ANON_KEY — try 'bash install.sh --neu' again."
fi
ok "SERVICE_ROLE_KEY accepted (200)"

# ── Schritt 16 — Selbst-Update einrichten (O-45 (b), §7J) ───────────────────
# update.sh + lib-health.sh liegen bereits in diesem Verzeichnis (Teil des
# ausgecheckten onprem/-Baums, wie install.sh selbst — J10 in §7J: das Bundle
# ersetzt diesen Weg NICHT, das ist eine offene, spätere Entscheidung).
log "[16/17] Set up automatic updates + backups (nightly)"
chmod +x "$SCRIPT_DIR/update.sh" "$SCRIPT_DIR/lib-health.sh" "$SCRIPT_DIR/lib-ip.sh" "$SCRIPT_DIR/ip-melden.sh"

# O-191: stand.json schon jetzt schreiben — sonst zeigt /api/status bis zum
# ersten nächtlichen Update keinen Image-Digest. Fehler → egal.
if declare -F status_stand_yaz >/dev/null 2>&1; then
  status_stand_yaz "$SCRIPT_DIR" installiert || true
fi

# Taban für update.sh's erste .env-Zusammenführung (§7J J4): ohne diese Kopie
# hätte der allererste Lauf nichts, wogegen er "was haben WIR geändert"
# vergleichen könnte.
mkdir -p "$SCRIPT_DIR/.praxura-stand"
# O-100 (guvenlik-Review, 13.09.2026): update.sh legt hier später echte
# .env-Schnappschüsse ab (Secrets im Klartext) — das Verzeichnis bekommt von
# Anfang an dieselbe 0700-Sperre wie backup.sh's Zielverzeichnisse, nicht erst
# beim ersten update.sh-Lauf.
chmod 700 "$SCRIPT_DIR/.praxura-stand"
cp "$ENV_TEMPLATE" "$SCRIPT_DIR/.praxura-stand/env.taban.template"

# Sapma-Tabanı (§7J J3) SOFORT aus dem committeten manifest.json säen — sonst
# hätte der erste update.sh-Lauf gar keine Basis ("ilk_kosu") und würde eine
# Kundenänderung, die zwischen Installation und erstem Update passiert, beim
# ersten Update stillschweigend überschreiben (onprem-Gegenlesen 12.09.2026).
# manifest.json liegt bereits fertig neben install.sh (derselbe onprem/-Baum,
# keine Bundle-Extraktion nötig — J10).
if [ -f "$SCRIPT_DIR/manifest.json" ]; then
  {
    printf '{'
    ilk=1
    while IFS=$'\t' read -r yol sha; do
      [ -z "$yol" ] && continue
      [ "$yol" = ".env.template" ] && continue
      [ "$ilk" -eq 1 ] || printf ','
      ilk=0
      printf '\n  "%s": "%s"' "$yol" "$sha"
    done < <(grep -oE '"yol"[[:space:]]*:[[:space:]]*"[^"]+"[[:space:]]*,[[:space:]]*"sha256"[[:space:]]*:[[:space:]]*"[0-9a-f]{64}"' "$SCRIPT_DIR/manifest.json" \
      | sed -E 's/"yol"[[:space:]]*:[[:space:]]*"([^"]+)".*"sha256"[[:space:]]*:[[:space:]]*"([0-9a-f]{64})"/\1\t\2/')
    printf '\n}\n'
  } > "$SCRIPT_DIR/.praxura-stand/dateien-sha.json"
fi

if command -v systemctl >/dev/null 2>&1; then
  cat > /etc/systemd/system/praxura-update.service <<EOF
[Unit]
Description=Praxura On-Premise — update compose/.env/images (O-45 b)
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
WorkingDirectory=${SCRIPT_DIR}
ExecStart=/usr/bin/env bash ${SCRIPT_DIR}/update.sh
EOF

  cat > /etc/systemd/system/praxura-update.timer <<EOF
[Unit]
Description=Praxura On-Premise — nightly update (timer)

[Timer]
# Nachtfenster bewusst: ein schlechtes Release soll nicht während der
# Praxis-Öffnungszeiten landen. Der eigentliche Schutz gegen schlechte
# Releases ist das 72h-Soak vor :stable (RELEASE-STANDARD.md §6.3), nicht
# dieser Zeitpunkt.
OnCalendar=*-*-* 02:00:00 Europe/Berlin
RandomizedDelaySec=7200
Persistent=true

[Install]
WantedBy=timers.target
EOF

  systemctl daemon-reload
  systemctl enable --now praxura-update.timer >/dev/null 2>&1
  ok "praxura-update.timer active (nightly 02:00 Europe/Berlin + up to 2h random delay)"

  # ── Backup timer (O-26) — runs BEFORE praxura-update.timer ────────────────
  # O-26 design note: the nightly backup runs before the update window
  # (02:00 + up to 2 h) with a narrow jitter; both share the same
  # .praxura-update.lock (backup.sh takes it unless PRAXURA_LOCK_HELD is set) —
  # whichever starts first wins that night, so pg_dump and `up -d` never overlap.
  chmod +x "$SCRIPT_DIR/backup.sh"
  # restore.sh (O-26, 12.09.2026): not a scheduled job — a manual disaster
  # recovery tool without a systemd unit. Only the executable bit is set.
  chmod +x "$SCRIPT_DIR/restore.sh" 2>/dev/null || true
  cat > /etc/systemd/system/praxura-backup.service <<EOF
[Unit]
Description=Praxura On-Premise — nightly backup (O-26)
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
WorkingDirectory=${SCRIPT_DIR}
ExecStart=/usr/bin/env bash ${SCRIPT_DIR}/backup.sh --sebep nightly
EOF

  cat > /etc/systemd/system/praxura-backup.timer <<EOF
[Unit]
Description=Praxura On-Premise — nightly backup (timer)

[Timer]
# 01:00 + narrow jitter — before the 02:00+2h update window so the two
# do not collide. The shared .praxura-update.lock is an extra safety net.
OnCalendar=*-*-* 01:00:00 Europe/Berlin
RandomizedDelaySec=900
Persistent=true

[Install]
WantedBy=timers.target
EOF

  systemctl daemon-reload
  # O-173 (guvenlik 07.10.2026): erst NACH der GESICHERT-Bestätigung einschalten (s. u.) —
  # bräche die Einrichtung vorher ab, würden nächtliche Sicherungen auf einen Schlüssel
  # verschlüsselt, den nie jemand gesehen hat.
  BACKUP_TIMER_EINSCHALTEN=1
  ok "praxura-backup.timer set up (nightly 01:00 Europe/Berlin + up to 15 min) — enabled after the keys are confirmed"
else
  warn "systemctl not found — automatic updates/backups NOT set up. Schedule 'bash update.sh --jetzt' / 'bash backup.sh --sebep manuel' via cron."
fi

# ── IP-Timer (K2b.6, O-161 / L7, L10) ───────────────────────────────────────
timer_rc=0
ip_timer_kur "$SCRIPT_DIR" || timer_rc=$?
case "$timer_rc" in
  0) ok "praxura-ip.timer active (every 2 min, first run 1 min after boot)" ;;
  1) warn "systemctl not found — praxura-ip.timer NOT set up. Schedule the IP report via cron." ;;
  2) : ;; # kein Namensdienst — still
  3) warn "not run as root — praxura-ip.timer not set up" ;;
  4) warn "could not set up praxura-ip.timer (systemd) — details: systemctl status praxura-ip.timer" ;;
  *) warn "could not set up praxura-ip.timer (code $timer_rc)" ;;
esac

# ── Schritt 17 — Ausgabe ──────────────────────────────────────────────────────
# Die Route zu einer beliebigen oeffentlichen Adresse zeigt zuverlaessiger
# auf die echte Praxisnetz-Schnittstelle als andere Schnittstellen — letztere koennen
# auch eine interne Docker-Bridge-Adresse (typ. 172.17.0.1) an erster Stelle
# zurückgeben (O-59-Nachbarfund, Gegenlesen 11.09.2026). Trotzdem nur ein
# Hinweis, keine Wahrheit — immer gegen die tatsächliche Praxisnetz-IP prüfen.
LAN_IP="$(lan_ip_ermitteln)"

log "[17/17] Done"
log ""
log "  Box address:          ${SITE_URL}"
[ -n "$LAN_IP" ] && log "  A server IP:          ${LAN_IP} (CHECK that this is the real practice network IP, not e.g. a Docker-internal one)"
if [ "$KAYIT_MODUS" = "code" ] || [ "$KAYIT_MODUS" = "vorhanden" ]; then
  log ""
  log "  Address: ${SITE_URL} — opens directly on every device in the practice network."
  log "  Note: FRITZ!Box DNS rebind protection can block local resolution of public domains."
  log "        Add an exception for '${HOST_PART}' in the router (details: KURULUM.md)."
else
  # O-59: Caddy antwortet NUR auf den Host-Namen in SITE_URL — die IP allein
  # oeffnet nichts. Ohne diese Zeile draengt sich der Eindruck auf, die Adresse
  # stehe schon "fertig" da; sie ist erst nach diesem Schritt auf jedem
  # Praxisrechner verwendbar (onprem-Review 12.09.2026).
  if [ -n "$LAN_IP" ]; then
    log ""
    log "  Add this on EVERY practice computer, otherwise ${SITE_URL} is not found:"
    log "    — hosts file (Windows: C:\\Windows\\System32\\drivers\\etc\\hosts, Mac/Linux: /etc/hosts):"
    log "        ${LAN_IP}  ${HOST_PART}"
    log "    — OR: as an A record in the practice router/DNS, then no per-computer entry is needed"
  fi
fi
if [ "$CADDY_TLS_MODUS_VALUE" = "acmedns" ]; then
  log "  Certificate:          Let's Encrypt — nothing to import on any device."
elif [ "$CADDY_TLS_MODUS_VALUE" = "klassisch" ] && [ "$CADDY_TLS_ARG_VALUE" = "internal" ]; then
  log "  Box certificate:      ${CA_DIR}/root.crt"
  log "                        — import once as trusted on every practice computer."
  if [ "$LOKALE_CA_NEU" -eq 1 ]; then
    log "                        ⚠️ NEWLY created: on devices that already have an older Praxura box"
    log "                        certificate, remove the old one and import this one."
  fi
fi
log ""
reveal_once "  ════════════════════════════════════════════════════════════════"
reveal_once "  EMERGENCY SECRETS (shown ONLY now):"
reveal_once ""
reveal_once "  1) DATA_ENCRYPTION_KEY (database encryption of patient fields):"
reveal_once "     ${DATA_ENCRYPTION_KEY}"
reveal_once ""
reveal_once "  2) BACKUP KEY (private age key for restore):"
reveal_once "     ${AGE_SECRET_KEY}"
reveal_once ""
reveal_once "     Public recipient (stored in .env):"
reveal_once "     ${BACKUP_EMPFAENGER}"
reveal_once ""
reveal_once "  Store both keys in the password vault — NOT in the"
reveal_once "  backup folder (O-61, O-173, S-22)!"
reveal_once "  Without the backup key every backup is unreadable;"
reveal_once "  without DATA_ENCRYPTION_KEY the patient data in the DB is unreadable."
reveal_once "  ════════════════════════════════════════════════════════════════"
reveal_once ""
# O-29 (2) / O-173: bis hierher wurden die Schlüssel nur GEZEIGT, nie eine Bestätigung
# VERLANGT — ein Enter-Reflex ohne Lesen/Sichern war möglich. Eine gemeinsame Schleife,
# bis die Bestätigung wirklich kommt.
while true; do
  frage schluessel_bestaetigt gesichert "  BOTH keys saved? [y/N] "
  { ist_ja "$schluessel_bestaetigt" || [ "$schluessel_bestaetigt" = "GESICHERT" ]; } && break
  log "  Not confirmed — answer 'y' only AFTER both keys have been saved."
done
unset DATA_ENCRYPTION_KEY AGE_SECRET_KEY
if [ "${BACKUP_TIMER_EINSCHALTEN:-0}" = "1" ]; then
  systemctl enable --now praxura-backup.timer >/dev/null 2>&1 \
    && ok "praxura-backup.timer active" \
    || warn "could not enable praxura-backup.timer — 'sudo systemctl enable --now praxura-backup.timer'"
fi
log "  License:              ${SITE_URL}/LICENSE.txt"
log "  Setup log:            $LOG_FILE (no secrets)"
log ""
# Beta-Test Linux 22.10.2026: Der Setup-Link stand ÜBER „Weiter im Browser: login.html"
# — geklickt wurde der unterste Link, die Praxis stand am Login ohne Konto. Darum hier
# kein Login-Link mehr (den gibt es erst nach dem Konto, setup.html führt hin) und der
# Konto-Link als LETZTE Ausgabe, eingerahmt.
if [ "${PRAXURA_BROWSER_OEFFNEN:-}" = "1" ]; then
  log "  The browser opens automatically at the end of the setup."
  log ""
else
  reveal_once "  ════════════════════════════════════════════════════════════════"
  reveal_once "  LAST STEP: create the owner account (email + password)"
  reveal_once ""
  reveal_once "  Open this link in the browser (one-time, valid 14 days, NOT in install.log):"
  reveal_once ""
  reveal_once "    ${SITE_URL}/setup.html#${SETUP_TOKEN}"
  reveal_once ""
  reveal_once "  Whoever opens the link first creates the owner account — do not forward it."
  reveal_once "  Link lost/expired: sudo bash ${SCRIPT_DIR}/install.sh --neuer-jeton"
  reveal_once "  ════════════════════════════════════════════════════════════════"
  reveal_once ""
fi
