#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════════════
#  Praxura On-Premise — update.sh (O-45 (b), Playbook Phase 2.1b)
# ════════════════════════════════════════════════════════════════════════════
#
#  Erzeugt: 12.09.2026 · Design gesperrt in onprem/REGISTER.md §7J (J1-J9,
#  Konsultation mit dem onprem-Agenten). NICHT ohne erneute Konsultation
#  umbauen — jede Entscheidung hier hat einen Grund, der dort steht.
#
#  Was dieses Skript TUT: das eigene `praxura/api`-Image ziehen, das darin
#  mitgelieferte Bundle (Compose + Volumes + Skripte) auspacken, gegen den
#  Stand auf der Box vergleichen, unsere Dateien byte-genau ersetzen (ausser
#  bei Fremdänderung — dann STOP), wenn eine Migration bevorsteht `backup.sh`
#  aufrufen (O-26, geteilte Routine mit dem nächtlichen Backup-Timer —
#  schlägt sie fehl, STOPPT das Update hier, ohne die Box anzufassen), `.env`
#  anhand einzelner Schlüssel zusammenführen (NIE komplett ersetzen), die Box
#  neu starten, ihre Gesundheit prüfen. Schlägt etwas fehl, werden nur
#  DATEIEN zurückgerollt — NIE die Image-Version (J6: das ist Aufgabe des
#  Backup-Runners, nicht dieses Skripts) und NIE die Datenbank (`backup.sh`
#  ist ein Sicherheitsnetz für den Menschen, kein automatisches Restore —
#  `restore.sh` bleibt offen, O-26).
#
#  Was dieses Skript NICHT TUT: Watchtower ersetzen (das gibt es hier nicht,
#  J8 — zwei Aktualisierer wären ein Wettlauf), Datenbank-Migrationen selbst
#  ausführen (die laufen im `api`-Container beim Start), Passwörter/Secrets
#  anfassen (nur bekannte Schlüssel werden zusammengeführt, nie generiert).
#
#  Aufruf: `bash update.sh` (vom Timer) oder `bash update.sh --jetzt` (manuell,
#  überspringt keine Schritte — nur ein Logging-Unterschied).
#
#  Fehlermodell: anders als install.sh (das interaktiv ist und bei jedem
#  Fehler sofort abbricht) läuft dieses Skript UNBEAUFSICHTIGT nachts. Ein
#  Fehler nach den beiden Gates in Schritt 7 bedeutet Dateien zurückrollen und
#  sauber beenden (exit 1 fürs Systemd-Log) — nie einen Container in halb
#  aktualisiertem Zustand hinterlassen.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

LOG_FILE="$SCRIPT_DIR/update.log"
ENV_FILE="$SCRIPT_DIR/.env"
STAND_DIR="$SCRIPT_DIR/.praxura-stand"
STAND_FILE="$STAND_DIR/praxura-stand.json"
LOCK_FILE="$SCRIPT_DIR/.praxura-update.lock"

# O-82 — Bildirim-Zustand (WER zuletzt benachrichtigt wurde) getrennt von
# STAND_FILE (WAS gerade der Zustand ist). Gleicher Grund wie DATEIEN_SHA_FILE
# weiter unten: zwei Aufgaben in einer Datei laufen bei einem Konflikt
# auseinander. NOTIFY_FILE wird NUR von durumu_yaz()/bildirim_degerlendir()
# geschrieben. OWNER_MAIL_CACHE wird NUR bei sonuc=ok aktualisiert (psql,
# also DB erreichbar) — der Mailversand selbst hängt dann NICHT mehr an einer
# erreichbaren DB (bakim_modu heisst gerade: DB evtl. auch nicht erreichbar).
NOTIFY_FILE="$STAND_DIR/son-bildirim.json"
OWNER_MAIL_CACHE="$STAND_DIR/owner-bilgi.json"
BILDIRIM_ARALIK_SANIYE=$((7*86400))

# ── Ausgabe-Helfer — gleiche Disziplin wie install.sh: Geheimnisse NIE loggen ─
log()  { printf '%s\n' "$(date '+%Y-%m-%d %H:%M:%S') $*" | tee -a "$LOG_FILE" >&2; }
ok()   { log "  [ok] $*"; }
warn() { log "  [warn] $*"; }

# Anders als install.sh's fail(): kein harter exit von hier aus — der Aufrufer
# entscheidet (Rollback vs. sauber beenden). Nur Logging.
fehler() {
  log ""
  log "  ✗ [fehler] $1"
  log "      Gefunden:  $2"
  log "      Erwartet:  $3"
  log "      Was tun:   $4"
  log ""
}

# lib-health.sh's Vertrag verlangt eine fail(), die NICHT zurückkehrt (siehe
# ihr Dateikopf) — für den einen Fall, den sie selbst auslöst (leere
# Dienstliste), gibt es ohnehin nichts zum Zurückrollen. Sonst würde
# lib-health.sh unter `set -e` mit "fail: command not found" abstürzen,
# ohne Log, ohne Rollback (onprem-Gegenlesen, 12.09.2026).
fail() {
  fehler "$1" "$2" "$3" "$4"
  exit 1
}

# 5 MB-Rotation, gleiche Disziplin wie install.log (§7G Kopf).
if [ -f "$LOG_FILE" ] && [ "$(wc -c < "$LOG_FILE")" -gt 5242880 ]; then
  mv "$LOG_FILE" "$LOG_FILE.alt"
fi

mkdir -p "$STAND_DIR"
# O-100 (guvenlik-Review, 13.09.2026): $STAND_DIR trägt Snapshot-Kopien der
# echten .env (POSTGRES_PASSWORD, SERVICE_ROLE_KEY, JWT_SECRET,
# DATA_ENCRYPTION_KEY, SMTP_PASS) und owner-bilgi.json (Owner-E-Mail/Praxis-
# name). Ohne dieses chmod erbte das Verzeichnis umask 022 → 0755, lesbar für
# jeden anderen lokalen Account auf der Maschine. `backup.sh` setzt für seine
# eigenen Zielverzeichnisse bereits `chmod 700` — hier fehlte der gleiche
# Standard.
# -R (onprem-Nachtrag, 14.09.2026): läuft bei JEDEM update.sh-Lauf, also auch
# auf einer Box, die vor diesem Fix schon Snapshots mit 0755 angelegt hatte —
# ein reines `chmod 700` auf $STAND_DIR hätte diese alten Unterordner nicht
# rückwirkend geschlossen (das obere Verzeichnis 700 blockiert zwar den
# Zugriffspfad, aber die Unterordner selbst blieben 0755 lesbar, falls je ein
# anderer Pfad dorthin führt). `go-rwx` statt `700`, weil rekursiv über
# Dateien UND Verzeichnisse läuft (Dateien brauchen kein x-Bit).
chmod -R go-rwx "$STAND_DIR" 2>/dev/null || true

# ── Schritt 0 — Lock + Vorprüfung ────────────────────────────────────────────
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  log "[0] Ein anderer Lauf ist bereits aktiv — beende ohne etwas zu tun."
  exit 0
fi

if [ ! -f "$ENV_FILE" ]; then
  log "[0] Keine .env gefunden — Box wurde nie mit install.sh eingerichtet. Beende."
  exit 0
fi

log "[1/11] update.sh gestartet ($([ "${1:-}" = "--jetzt" ] && echo "manuell" || echo "Timer"))"

# shellcheck source=./lib-health.sh
source "$SCRIPT_DIR/lib-health.sh"

# `PRAXURA_API_IMAGE` aus .env lesen, ohne die ganze Datei zu sourcen (Werte
# könnten Sonderzeichen enthalten, die die Shell interpretiert).
env_wert() {
  # Gleiches, geprüftes Muster wie install.sh's env_get(): $0 üzerinde direkt
  # `sub()` — $1'i temizleyip OFS'le yeniden birleştirmek (önceki hâli) baştaki
  # boşluğu SİLMİYOR, `docker pull " image"` gibi geçersiz bir isimle bitiyordu
  # (gerçek kutuya karşı test edilerek bulundu, 12.09.2026).
  awk -F= -v k="$1" '$1==k{ sub(/^[^=]*=/,""); print; f=1 } END{ if(!f) print "" }' "$ENV_FILE" 2>/dev/null || true
}
API_IMAGE="$(env_wert PRAXURA_API_IMAGE)"
if [ -z "$API_IMAGE" ]; then
  fehler "PRAXURA_API_IMAGE fehlt in .env" "leer" "ein Image-Tag" "install.sh erneut prüfen — diese Zeile sollte dort geschrieben worden sein."
  exit 1
fi

# Önce çalışan konteynerin içinden dener (hızlı yol). `bakim_modu`'da `api`
# sağlıksız/durmuş olabilir — o zaman `run --rm` ile imajdan tek seferlik bir
# konteyner başlatır (servis sağlıklı olmasa bile image kendisi çalışır).
mail_gonder_container() {
  local sonuc="$1" eposta isim
  [ -f "$OWNER_MAIL_CACHE" ] || { warn "  bildirim: owner e-postası önbellekte yok (henüz hiç 'ok' koşusu olmamış olabilir), mail atlanıyor"; return 1; }
  eposta="$(grep -oE '"email"[[:space:]]*:[[:space:]]*"[^"]*"' "$OWNER_MAIL_CACHE" 2>/dev/null | sed -E 's/.*"([^"]*)"$/\1/' || echo '')"
  isim="$(grep -oE '"business_name"[[:space:]]*:[[:space:]]*"[^"]*"' "$OWNER_MAIL_CACHE" 2>/dev/null | sed -E 's/.*"([^"]*)"$/\1/' || echo '')"
  [ -n "$eposta" ] || { warn "  bildirim: önbellek bozuk/boş, mail atlanıyor"; return 1; }
  # Rückgabe 0 = gesendet · 3 = SMTP nicht eingerichtet (O-185: kein Fallback, kein
  # "gesendet") · sonst Fehler. `|| rc=$?`, damit set -e hier nicht greift.
  local rc=0
  timeout 30 docker compose exec -T api node setup/update-alarm-mail.mjs "$sonuc" "$eposta" "$isim" </dev/null >>"$LOG_FILE" 2>&1 || rc=$?
  [ "$rc" -eq 0 ] && return 0
  if [ "$rc" -eq 3 ]; then log "  Bildirim atlandı: SMTP kurulu değil (sonuc=$sonuc)"; return 3; fi
  warn "  bildirim: 'exec' başarısız oldu (api container sağlıksız olabilir) — 'run --rm' ile tek seferlik deneniyor"
  # --pull never: compose'un `pull_policy: always`'ı olmasa bile 'run' varsayılan
  # olarak önce dışarı çıkmayı dener — internetsiz kutu (bakim_modu'nun en
  # olası eşlikçisi) bu yüzden burada da takılırdı (onprem-Gegenlesen 13.09.2026).
  # İmaj zaten yerel: konteyner ondan koşuyordu.
  rc=0
  timeout 30 docker compose run --rm --no-deps --pull never api node setup/update-alarm-mail.mjs "$sonuc" "$eposta" "$isim" </dev/null >>"$LOG_FILE" 2>&1 || rc=$?
  if [ "$rc" -eq 3 ]; then log "  Bildirim atlandı: SMTP kurulu değil (sonuc=$sonuc)"; fi
  return "$rc"
}

# ── Zertifikats-Ablauf (O-172, guvenlik S-47 Bed. 5, 08.10.2026) ───────────
# Gemessen wird das Zertifikat, das ein Browser bekommt (s_client gegen die
# eigene Box), nicht eine Datei in caddy_data (Caddys internes Layout).
# Steht VOR Schritt 1 (guvenlik S-47, 08.10.2026): Disk-Gate, fehlgeschlagener
# Pull oder fehlendes Bundle beenden den Lauf früh — die Warnung darf dann nicht schweigen.
# Nur Let's-Encrypt-Modi: bei 'internal' lebt das Blattzertifikat ~12 h, die
# 21-Tage-Schwelle würde jede Nacht auslösen. Eigener Zustand — NICHT
# son-bildirim.json, sonst überschriebe das "ok" des Updates den Alarm (Entwarnung).
ZERT_STAND="$STAND_DIR/son-zertifikat-bildirim.json"
# Box-Test 22.11.2026 / O-172 (ii): Ergebnis für Einstellungen → System. Wird hier nur gemerkt und
# in Schritt 7c (nach `source lib-ip.sh`) als volumes/status/zertifikat.json geschrieben.
# Inhalt geheimnisfrei: Art + Ablauf-Epoch + Messzeit (onprem 23.11.2026).
ZERT_JSON=""
zert_json_merken() { # $1 = le|lokale_ca  $2 = PEM-Text oder Dateipfad
  local art="$1" quelle="$2" ende epoch=null
  if [ -f "$quelle" ]; then ende="$(openssl x509 -in "$quelle" -noout -enddate 2>/dev/null || true)"
  else ende="$(printf '%s\n' "$quelle" | openssl x509 -noout -enddate 2>/dev/null || true)"; fi
  ende="${ende#notAfter=}"
  if [ -n "$ende" ]; then epoch="$(date -u -d "$ende" +%s 2>/dev/null || echo null)"; fi
  printf '%s' "$epoch" | grep -qE '^([0-9]{9,11}|null)$' || epoch=null
  ZERT_JSON="{\"v\":1,\"art\":\"$art\",\"not_after_epoch\":$epoch,\"gemessen_epoch\":$(date -u +%s)}"
}
zertifikat_pruefen() {
  local modus tls_arg host pem simdi letzte
  modus="$(env_wert CADDY_TLS_MODUS)"; tls_arg="$(env_wert CADDY_TLS_ARG)"
  if [ "$modus" != "acmedns" ] && { [ -z "$tls_arg" ] || [ "$tls_arg" = "internal" ]; }; then
    # K2b.19 (S-53 Nr. 5): die lokale Zwischen-CA erneuert sich NICHT selbst (Root-
    # Schlüssel gelöscht) — 90 Tage vorher warnen, Erneuerung: install.sh --neu + Geräte.
    local zw="$SCRIPT_DIR/volumes/caddy-ca/intermediate.crt"
    [ -f "$zw" ] || return 0
    zert_json_merken lokale_ca "$zw"
    if openssl x509 -in "$zw" -noout -checkend 7776000 >/dev/null 2>&1; then rm -f "$ZERT_STAND"; return 0; fi
    warn "  Lokale Zertifizierungsstelle läuft in < 90 Tagen ab ($(openssl x509 -in "$zw" -noout -enddate 2>/dev/null))"
    simdi="$(date -u +%s)"
    letzte="$(grep -oE '[0-9]+' "$ZERT_STAND" 2>/dev/null | head -1 || true)"
    if [ -n "$letzte" ] && [ $(( simdi - letzte )) -lt "$BILDIRIM_ARALIK_SANIYE" ]; then return 0; fi
    if mail_gonder_container lokale_ca_laeuft_ab; then
      printf '{ "son_gonderim_epoch": %s }\n' "$simdi" > "$ZERT_STAND"
    fi
    return 0
  fi
  host="$(env_wert SITE_URL)"; host="${host#https://}"; host="${host%%/*}"
  [ -n "$host" ] || return 0
  pem="$(timeout 15 openssl s_client -connect 127.0.0.1:443 -servername "$host" </dev/null 2>/dev/null \
    | sed -n '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/p' || true)"
  if [ -z "$pem" ]; then
    log "  Zertifikat: nicht lesbar (Caddy aus?) — keine Bewertung"
    return 0
  fi
  zert_json_merken le "$pem"
  if printf '%s\n' "$pem" | openssl x509 -noout -checkend 1814400 >/dev/null 2>&1; then
    rm -f "$ZERT_STAND"
    log "  Zertifikat: länger als 21 Tage gültig"
    return 0
  fi
  warn "  Zertifikat läuft in < 21 Tagen ab ($(printf '%s\n' "$pem" | openssl x509 -noout -enddate 2>/dev/null))"
  simdi="$(date -u +%s)"
  letzte="$(grep -oE '[0-9]+' "$ZERT_STAND" 2>/dev/null | head -1 || true)"
  if [ -n "$letzte" ] && [ $(( simdi - letzte )) -lt "$BILDIRIM_ARALIK_SANIYE" ]; then return 0; fi
  if mail_gonder_container zertifikat_laeuft_ab; then
    printf '{ "son_gonderim_epoch": %s }\n' "$simdi" > "$ZERT_STAND"
    ok "  Zertifikats-Warnung per Mail verschickt"
  fi
}
zertifikat_pruefen || true

# Disk-Gate erst NACH der Zertifikatsprüfung (guvenlik S-47, 08.10.2026): ein
# voller Datenträger darf die Ablaufwarnung nicht stummschalten.
# O-213 (e) (23.11.2026): bei < 8 % nicht stumm abbrechen — Status in STAND_FILE
# schreiben (dateien-sha.json bleibt erhalten) und gedrosselt Alarm-Mail senden.
SPEICHER_STAND="$STAND_DIR/son-speicher-bildirim.json"
speicher_stand_schreiben() {
  local sha_datei="$STAND_DIR/dateien-sha.json" dateien_json='{}'
  [ -f "$sha_datei" ] && dateien_json="$(cat "$sha_datei" 2>/dev/null || echo '{}')"
  cat > "$STAND_FILE.tmp" <<EOF
{
  "surum": "",
  "sonuc": "speicher_voll",
  "zaman": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "dateien": $dateien_json
}
EOF
  mv "$STAND_FILE.tmp" "$STAND_FILE"
}
MIN_SPEICHER_FREI_PCT=8
MIN_SPEICHER_FREI_GB=6
MIN_SPEICHER_FREI_MB=$((MIN_SPEICHER_FREI_GB * 1024))
# O-213 (c) (01.12.2026): Prozent- UND absolute GB-Untergrenze. Auf einer 40-GB-Platte
# waeren 8 % nur ~3,2 GB — zu knapp fuer doppelte Images + DB-Backup waehrend des Updates.
speicher_ausreichend() {
  local pct="${1:-}" mb="${2:-}"
  if [ -n "$pct" ] && [ "$pct" -lt "$MIN_SPEICHER_FREI_PCT" ]; then
    return 1
  fi
  if [ -n "$mb" ] && [ "$mb" -lt "$MIN_SPEICHER_FREI_MB" ]; then
    return 1
  fi
  return 0
}
platz_frei_pct=$(df -Pk "$SCRIPT_DIR" | awk 'NR==2 {print 100 - $5}' | tr -d '%')
platz_frei_mb=$(df -Pk "$SCRIPT_DIR" | awk 'NR==2 {print int($4 / 1024)}' | tr -d '[:space:]')
if ! speicher_ausreichend "$platz_frei_pct" "$platz_frei_mb"; then
  platz_frei_gb=$(( ${platz_frei_mb:-0} / 1024 ))
  fehler "Zu wenig freier Speicher für ein sicheres Update" "${platz_frei_pct:-?}% / ${platz_frei_gb} GB frei" "mindestens ${MIN_SPEICHER_FREI_PCT}% und mindestens ${MIN_SPEICHER_FREI_GB} GB frei" \
    "Speicher freigeben (alte Sicherungen prüfen, ungenutzte Images: 'docker image prune'), dann erneut versuchen."
  speicher_stand_schreiben 2>/dev/null || true
  simdi="$(date -u +%s)"
  letzte="$(grep -oE '[0-9]+' "$SPEICHER_STAND" 2>/dev/null | head -1 || true)"
  if [ -z "$letzte" ] || [ $(( simdi - letzte )) -ge "$BILDIRIM_ARALIK_SANIYE" ]; then
    if mail_gonder_container speicher_voll; then
      printf '{ "son_gonderim_epoch": %s }\n' "$simdi" > "$SPEICHER_STAND" 2>/dev/null || true
      ok "  Speicher-Warnung per Mail verschickt"
    fi
  fi
  exit 1
else
  rm -f "$SPEICHER_STAND"
fi

# ── Schritt 1 — nur das eigene Image ziehen ─────────────────────────────────
log "[2/11] Image ziehen: $API_IMAGE"
if ! docker pull "$API_IMAGE" >>"$LOG_FILE" 2>&1; then
  log "  Pull fehlgeschlagen — nichts wurde verändert. Nächster Versuch: nächste Nacht."
  exit 0
fi

# ── Schritt 2 — Bundle auspacken (KEIN Verzeichnis kopieren, siehe J2) ──────
BUNDLE_TMP="$(mktemp -d)"
trap 'rm -rf "$BUNDLE_TMP"; docker rm -f praxura-bundle-tmp >/dev/null 2>&1 || true' EXIT

docker rm -f praxura-bundle-tmp >/dev/null 2>&1 || true
docker create --name praxura-bundle-tmp "$API_IMAGE" >/dev/null
docker cp praxura-bundle-tmp:/app/onprem-bundle "$BUNDLE_TMP/bundle" >/dev/null 2>&1 || {
  fehler "Image enthält kein onprem-Bundle" "kein /app/onprem-bundle im Image" "das Bundle-Verzeichnis (siehe onprem/REGISTER.md O-45 (b) J2)" \
    "Dieses Image wurde ohne Bundle gebaut — 'praxura/api'-Dockerfile prüfen."
  exit 1
}
# O-26: Migration-Dateiliste des NEUEN Image — aus DEMSELBEN Konteyner
# kopiert (onprem, O-26 tasarım turu: zweiten `docker create` nicht öffnen).
# Nur Dateinamen zählen hier — checksum-Vergleich ist migrate.js's Job, nicht
# eine bash-Kopie davon (aşağıdaki Schritt 8'e bak).
docker cp praxura-bundle-tmp:/app/db/migrations "$BUNDLE_TMP/migrations" >/dev/null 2>&1 || true
docker rm -f praxura-bundle-tmp >/dev/null 2>&1 || true

MANIFEST="$BUNDLE_TMP/bundle/manifest.json"
if [ ! -f "$MANIFEST" ]; then
  fehler "Bundle hat kein manifest.json" "Datei fehlt" "manifest.json im Bundle" "Build-Pipeline prüfen."
  exit 1
fi

# Kleines JSON lesen ohne jq-Abhängigkeit (Ziel-Boxen haben es evtl. nicht) —
# node ist bereits Voraussetzung fürs übrige Projekt, aber NICHT für die Box.
# python3 ist auf schlanken Ubuntu-Minimalinstallationen ebenfalls nicht
# garantiert. Reines awk/sed für die paar flachen Felder, die wir brauchen.
manifest_feld() {
  # $1 = Feldname (Top-Level-String/Bool), einfache Werte reichen für J2's Schema.
  grep -oE "\"$1\"[[:space:]]*:[[:space:]]*\"?[^\",}]*\"?" "$MANIFEST" | head -1 | sed -E 's/^"'"$1"'"[[:space:]]*:[[:space:]]*"?//; s/"?$//'
}
BUNDLE_SURUM="$(manifest_feld surum)"
BUNDLE_DURAK="$(manifest_feld durak)"

log "  Bundle-Version: ${BUNDLE_SURUM:-unbekannt} (durak=${BUNDLE_DURAK:-false})"

# ── Kendi kendini güncelleme — EN ERKEN, her şeyden önce (J5 sonu) ──────────
# ⚠️ Bu kontrol bilinçli olarak dosya yazma döngüsünden (Schritt 7) ÖNCE
# duruyor, sonra değil: update.sh KENDİSİ o döngüde yazılsaydı, o an çalışan
# bash süreci kendi betiğinin diskteki baytlarını ayaklarının altından
# değiştirmiş olurdu — gerçek kutuya karşı test edilirken tam olarak bu oldu
# ("kendi_sha: unbound variable", betiğin geri kalanı bozuk okundu). Çözüm:
# update.sh'ı HER ŞEYDEN ÖNCE, tek başına yaz ve hemen `exec` et; geri kalan
# adımlar (diff, .env birleştirme, dosya yazma) TAMAMEN yeni süreçte, dosya
# hiç değişmemiş gibi baştan çalışır.
if [ -z "${PRAXURA_UPDATE_REEXEC:-}" ] && [ -f "$BUNDLE_TMP/bundle/update.sh" ]; then
  yeni_sha="$(sha256sum "$BUNDLE_TMP/bundle/update.sh" | awk '{print $1}')"
  kendi_sha="$(sha256sum "$SCRIPT_DIR/update.sh" | awk '{print $1}')"
  if [ "$yeni_sha" != "$kendi_sha" ]; then
    log "  update.sh kendisi değişti — yazılıp yeniden başlatılıyor (tek seferlik)."
    cp "$BUNDLE_TMP/bundle/update.sh" "$SCRIPT_DIR/update.sh"
    chmod +x "$SCRIPT_DIR/update.sh"
    export PRAXURA_UPDATE_REEXEC=1
    # `exec` mevcut süreci DEĞİŞTİRİR — EXIT trap'i (yukarıda) bu yüzden hiç
    # tetiklenmez, geçici dizini burada elle temizliyoruz.
    rm -rf "$BUNDLE_TMP"
    docker rm -f praxura-bundle-tmp >/dev/null 2>&1 || true
    exec bash "$SCRIPT_DIR/update.sh" "$@"
  fi
fi

# ── Durum-dosyası yardımcıları ───────────────────────────────────────────────
# İki AYRI dosya, bilinçli olarak: DATEIEN_SHA_FILE sapma-tespitinin tabanıdır
# ve YALNIZ gerçek bir başarıda (sonuc=ok) yeniden yazılır. STAND_FILE ise
# panel/insan için bir durum anlık görüntüsüdür ve her koşuda yazılır — ama
# "dateien" alanını STAND_FILE'ın KENDİSİNDEN değil DATEIEN_SHA_FILE'dan
# okuyarak gömer. Ayrım bilinçli: durak/konflikt/geri_alindi çıkışlarında
# dosyalar ya hiç değişmedi ya da eskiye döndü — o yüzden sapma tabanı da
# DEĞİŞMEMELİ. Tek dosya kullanıp her çıkışta küçük bir "dateien" yazsaydık
# (ilk sürümde tam olarak bu oldu), taban bir konfliktte silinir, bir sonraki
# koşu sapma kontrolünü atlar ve müşterinin elle düzenlediği dosyayı sessizce
# ezerdi (onprem-Gegenlesen 12.09.2026 — J3'ün asıl amacını bozan bir hata).
DATEIEN_SHA_FILE="$STAND_DIR/dateien-sha.json"

dateien_sha_icerik() {
  [ -f "$DATEIEN_SHA_FILE" ] && cat "$DATEIEN_SHA_FILE" || echo '{}'
}
onceki_sha() {
  # $1 = yol. DATEIEN_SHA_FILE'dan okur (praxura-stand.json'dan DEĞİL).
  [ -f "$DATEIEN_SHA_FILE" ] || return 1
  grep -oE "\"$1\"[[:space:]]*:[[:space:]]*\"[0-9a-f]{64}\"" "$DATEIEN_SHA_FILE" 2>/dev/null | sed -E 's/^.*"([0-9a-f]{64})"$/\1/' || return 1
}
# O-249 (01.12.2026): Docker Engine / Compose Versionserfassung + Mindestversion.
MIN_DOCKER_VERSION="24.0.0"
MIN_COMPOSE_VERSION="2.20.0"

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

docker_engine_version() {
  local v
  v="$(docker version --format '{{.Server.Version}}' 2>/dev/null || docker version --format '{{.Client.Version}}' 2>/dev/null || true)"
  v="$(printf '%s' "$v" | tr -d '\r\n')"
  printf '%s' "$v" | grep -qE '^[0-9A-Za-z.+-]{1,32}$' && printf '%s' "$v" || printf ''
}

docker_compose_version() {
  local v
  v="$(docker compose version --short 2>/dev/null | sed 's/^v//' | tr -d '\r\n' || true)"
  printf '%s' "$v" | grep -qE '^[0-9A-Za-z.+-]{1,32}$' && printf '%s' "$v" || printf ''
}

# O-222 (01.12.2026): OCI-Revision eines lokal gezogenen Images auslesen.
image_revision() {
  local rev
  rev="$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "${1:-}" 2>/dev/null | tr -d '\r\n' || true)"
  [ "$rev" = "<no value>" ] && rev=""
  printf '%s' "$rev" | grep -qE '^[0-9a-fA-F]{7,64}$' && printf '%s' "$rev" || printf ''
}

DOCKER_VERSION_IST="$(docker_engine_version)"
COMPOSE_VERSION_IST="$(docker_compose_version)"

# $1=sonuc  $2=opsiyonel ekstra alanlar, "\"anahtar\": \"deger\"," biçiminde, sonunda virgülle
durumu_yaz() {
  local sonuc="$1" ekstra="${2:-}"
  cat > "$STAND_FILE.tmp" <<EOF
{
  "surum": "${BUNDLE_SURUM:-}",
  "sonuc": "$sonuc",
  "zaman": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "docker_version": "${DOCKER_VERSION_IST:-}",
  "compose_version": "${COMPOSE_VERSION_IST:-}",
  ${ekstra}
  "dateien": $(dateien_sha_icerik)
}
EOF
  mv "$STAND_FILE.tmp" "$STAND_FILE"
  # O-82: Faz 2.4'ün paneli gelene kadar update.log tek görünürlük kanalıydı —
  # kimse okumazsa "dur" dalları sessizce sürer. `|| true`: bildirim hiçbir
  # zaman güncelleme sonucunu etkilemesin, en kötü ihtimalle mail gitmez.
  bildirim_degerlendir "$sonuc" || true
}

# O-82 — Bildirim önbelleği ve gönderim mantığı (onprem-Review, 13.09.2026) ──
#
# owner_bilgisini_guncelle(): İKİ yerden çağrılır — her koşunun BAŞINDA
# (Schritt 3'ten önce, önbelleği taze tutmak için — ilk koşu başarısız olursa
# bile alarm kurulabilsin diye, bkz. o çağrının yanındaki not) ve Schritt 11'de
# sonuc=ok sonrasında (DB o an kanıtlanmış şekilde erişilebilir). E-posta +
# işletme adını psql ile okuyup önbelleğe yazar. Mail script'i (setup/
# update-alarm-mail.mjs) kendisi DB'ye HİÇ bağlanmaz — bakim_modu tam olarak
# "DB de dahil konteynerler sağlıksız" demek, o an yeni bir sorgu da başarısız
# olurdu. Önbellek olmadan "DB çökmüş kutu" = "alarmsız kutu" olurdu.
owner_bilgisini_guncelle() {
  local satir eposta isim
  satir="$(docker compose exec -T db psql -U postgres -d "$(env_wert POSTGRES_DB)" -tAc \
    "SELECT p.email || '|' || COALESCE(p.business_name,'') FROM praxura_setup s JOIN profiles p ON p.id = s.owner_user_id WHERE s.id = 1;" \
    2>>"$LOG_FILE" | tr -d '\r' || true)"
  [ -n "$satir" ] || return 0
  eposta="${satir%%|*}"
  isim="${satir#*|}"
  [ -n "$eposta" ] || return 0
  cat > "$OWNER_MAIL_CACHE.tmp" <<EOF
{ "email": "$(printf '%s' "$eposta" | sed 's/"/\\"/g')", "business_name": "$(printf '%s' "$isim" | sed 's/"/\\"/g')" }
EOF
  mv "$OWNER_MAIL_CACHE.tmp" "$OWNER_MAIL_CACHE"
}

# $1 = "son_sonuc" | "son_basarili_gonderim_epoch"
bildirim_alani_oku() {
  [ -f "$NOTIFY_FILE" ] || { echo ''; return 0; }
  case "$1" in
    son_sonuc)
      grep -oE '"son_sonuc"[[:space:]]*:[[:space:]]*"[^"]*"' "$NOTIFY_FILE" 2>/dev/null \
        | sed -E 's/.*"([^"]*)"$/\1/' || echo '' ;;
    son_basarili_gonderim_epoch)
      grep -oE '"son_basarili_gonderim_epoch"[[:space:]]*:[[:space:]]*[0-9]+' "$NOTIFY_FILE" 2>/dev/null \
        | grep -oE '[0-9]+$' || echo '' ;;
  esac
}

bildirim_kaydet() {
  cat > "$NOTIFY_FILE.tmp" <<EOF
{
  "son_sonuc": "$1",
  "son_basarili_gonderim_epoch": ${2:-0}
}
EOF
  mv "$NOTIFY_FILE.tmp" "$NOTIFY_FILE"
}

# mail_gonder_container(): oben vor Schritt 1 definiert (O-172 — die Zertifikatsprüfung braucht sie früh).

# Ne zaman gönderilir: (a) durum bir öncekinden FARKLIysa, (b) hâlâ aynı
# "dur" dalındaysa ve son BAŞARILI gönderimden bu yana 7 gün geçtiyse (owner
# tatildeyse tek mailin unutulmaması için — O-81'in dersi), (c) "ok"'a
# dönüldüyse VE önceki durum "ok" değildiyse (Entwarnung). Başarısız gönderim
# denemesi epoch'u İLERLETMEZ — bir sonraki koşuda hemen tekrar dener.
bildirim_degerlendir() {
  local yeni="$1" eski_sonuc eski_epoch simdi gonder=0 yeni_epoch

  eski_sonuc="$(bildirim_alani_oku son_sonuc)"
  eski_epoch="$(bildirim_alani_oku son_basarili_gonderim_epoch)"
  [ -n "$eski_epoch" ] || eski_epoch=0
  simdi="$(date -u +%s)"

  if [ "$yeni" = "ok" ]; then
    if [ -n "$eski_sonuc" ] && [ "$eski_sonuc" != "ok" ]; then gonder=1; fi
  else
    if [ "$eski_sonuc" != "$yeni" ]; then
      gonder=1
      eski_epoch=0  # yeni duruma geçildi — önceki (farklı) durumun zaman damgası bu duruma ait değil
    elif [ "$eski_epoch" -eq 0 ] || [ $(( simdi - eski_epoch )) -ge "$BILDIRIM_ARALIK_SANIYE" ]; then
      gonder=1
    fi
  fi

  yeni_epoch="$eski_epoch"
  if [ "$gonder" -eq 1 ]; then
    local mrc=0
    mail_gonder_container "$yeni" || mrc=$?
    if [ "$mrc" -eq 0 ]; then
      ok "  Bildirim maili gönderildi (sonuc=$yeni)"
      yeni_epoch="$simdi"
    elif [ "$mrc" -eq 3 ]; then
      : # O-185: SMTP yok — mail_gonder_container logladı; epoch ilerlemez, son_sonuc yine yazılır
    else
      warn "  Bildirim maili gönderilemedi — güncelleme sonucu bundan ETKİLENMEDİ, bir sonraki koşuda tekrar denenecek"
    fi
  fi
  bildirim_kaydet "$yeni" "$yeni_epoch"
}

# O-82 (onprem-Gegenlesen, 13.09.2026): önbelleği burada da tazele, yalnız
# Schritt 11'de DEĞİL. Önbellek yalnız sonuc=ok'ta doldurulsaydı, kutunun İLK
# gecelik koşusu başarısız olursa (konflikt/yedek_basarisiz) owner-bilgi.json
# hiç yaratılmamış olurdu — alarm hiç kuramaz, kutu takılı kaldığı sürece
# hiçbir "ok" da gelmez, kısır döngü (tam O-82'nin önlemeye çalıştığı sınıf).
# Burada db henüz hiç dokunulmamış durumda, normalde erişilebilir; erişilemezse
# fonksiyon zaten `return 0` yapıp eski önbelleği korur, kayıp yok.
owner_bilgisini_guncelle || true


# ── Schritt 2b — Docker/Compose Mindestversion (O-249) ───────────────────────
if [ -n "$DOCKER_VERSION_IST" ] && ! version_mindestens "$DOCKER_VERSION_IST" "$MIN_DOCKER_VERSION"; then
  fehler "Docker Engine zu alt (O-249) — Update angehalten" "$DOCKER_VERSION_IST" ">= ${MIN_DOCKER_VERSION}" \
    "Docker Engine auf dem Host aktualisieren (apt-get update && apt-get install --only-upgrade docker-ce docker-ce-cli containerd.io docker-compose-plugin)."
  durumu_yaz "durak" "\"grund\": \"docker_version_zu_alt\","
  exit 1
fi
if [ -n "$COMPOSE_VERSION_IST" ] && ! version_mindestens "$COMPOSE_VERSION_IST" "$MIN_COMPOSE_VERSION"; then
  fehler "Docker-Compose-Plugin zu alt (O-249) — Update angehalten" "$COMPOSE_VERSION_IST" ">= ${MIN_COMPOSE_VERSION}" \
    "Docker Compose Plugin aktualisieren (apt-get update && apt-get install --only-upgrade docker-compose-plugin)."
  durumu_yaz "durak" "\"grund\": \"compose_version_zu_alt\","
  exit 1
fi

# ── Schritt 3 — Durak-Tor ────────────────────────────────────────────────────
if [ "$BUNDLE_DURAK" = "true" ]; then
  log "[3/11] durak=true — dieses Update erfordert einen manuellen Schritt. Nichts wird angefasst."
  grep -A20 '"elle_adim"' "$MANIFEST" | tee -a "$LOG_FILE" >&2 || true
  durumu_yaz "durak"
  exit 0
fi

# ── Schritt 4/5 — Diskteki hâlle karşılaştır + sapma kontrolü (J3) ──────────
# "Bizim" dosyalar: .env HARİÇ hepsi. DATEIEN_SHA_FILE bir taban (bizim
# yazdığımız sha256) tutuyorsa, disk o tabandan sapmışsa müşteri elle
# değiştirmiştir → dokunma, .neu bırak, güncellemeyi tümden durdur.
ilk_kosu=1
[ -f "$DATEIEN_SHA_FILE" ] && ilk_kosu=0

sapma_bulundu=""
degisen_dosyalar=""
while IFS=$'\t' read -r yol yeni_sha; do
  [ -z "$yol" ] && continue
  hedef="$SCRIPT_DIR/$yol"
  if [ "$yol" = ".env.template" ]; then
    continue # ayrı ele alınır (J4)
  fi
  if [ "$yol" = "update.sh" ]; then
    # ⚠️ onprem-Gegenlesen (12.09.2026, O-77 turunun disk/pg_restore eklerini
    # test ederken bulundu): update.sh KENDİSİ zaten yukarıdaki "Kendi kendini
    # güncelleme" bloğunda KOŞULSUZ yazılıp re-exec edildi — bu satıra
    # geldiğimizde disk her zaman bundle'ın update.sh'ıyla birebir aynıdır.
    # Onu burada da genel sapma-kontrolüne sokmak SAHTE pozitif üretiyordu:
    # `mevcut_sha` (kendi kendini güncellemeden SONRAKİ, yeni değer) her
    # zaman `taban_sha`'dan (bir önceki BAŞARILI koşudan kalma, eski değer)
    # farklı çıkıyor — update.sh'ın kendi içeriği iki sürüm arasında
    # değiştiği HER gece (ki bu hafta üç kez oldu) "müşteri elle değiştirmiş"
    # sanılıp güncelleme tümden durduruluyordu, oysa kimse dokunmamıştı.
    # Gerçek kutuda doğrulandı: e8160dc → 40ffa3b geçişinde bu tam olarak
    # tetiklendi. Çözüm: update.sh'ı — tıpkı .env.template gibi — bu genel
    # döngünün dışında tut; onu koruyan/güncelleyen mekanizma zaten yukarıda.
    continue
  fi
  if [ -f "$hedef" ]; then
    mevcut_sha="$(sha256sum "$hedef" | awk '{print $1}')"
  else
    mevcut_sha=""
  fi
  if [ "$ilk_kosu" -eq 0 ]; then
    taban_sha="$(onceki_sha "$yol" || echo '')"
    # Beta-Test 22.10.2026: Ein von Hand eingespielter Hotfix, der schon BYTEGLEICH
    # mit der neuen Bundle-Fassung ist, ist keine Abweichung — es gibt nichts zu
    # überschreiben und nichts zu verlieren. Vorher stoppte so ein Fall jede Box.
    if [ -n "$taban_sha" ] && [ -n "$mevcut_sha" ] && [ "$taban_sha" != "$mevcut_sha" ] && [ "$mevcut_sha" != "$yeni_sha" ]; then
      warn "Sapma: $yol kutuda elden geçirilmiş — üzerine yazılmıyor"
      sapma_bulundu="$sapma_bulundu $yol"
      continue
    fi
  fi
  if [ "$mevcut_sha" != "$yeni_sha" ]; then
    degisen_dosyalar="$degisen_dosyalar $yol"
  fi
done < <(grep -oE '"yol"[[:space:]]*:[[:space:]]*"[^"]+"[[:space:]]*,[[:space:]]*"sha256"[[:space:]]*:[[:space:]]*"[0-9a-f]{64}"' "$MANIFEST" \
  | sed -E 's/"yol"[[:space:]]*:[[:space:]]*"([^"]+)".*"sha256"[[:space:]]*:[[:space:]]*"([0-9a-f]{64})"/\1\t\2/')

if [ -n "$sapma_bulundu" ]; then
  fehler "Kutuda elle değiştirilmiş dosya(lar) bulundu — güncelleme durduruldu" "$sapma_bulundu" "byte-özdeş 'bizim' dosyalar" \
    "Değişiklikleri gözden geçir, gerekiyorsa .neu dosyalarıyla elle birleştir (destek: install.log/update.log'u gönder, K10 gereği içeri giremiyoruz)."
  for yol in $sapma_bulundu; do
    hedef="$SCRIPT_DIR/$yol"
    # Die NEUE Fassung aufheben (onprem O-218 b): vorher wurde die Datei von der
    # Disk kopiert — die neue lag nur in BUNDLE_TMP und verschwand mit dem
    # EXIT-Trap, zum „mit .neu zusammenführen" gab es nichts.
    [ -f "$BUNDLE_TMP/bundle/$yol" ] && cp "$BUNDLE_TMP/bundle/$yol" "$hedef.neu.bekliyor" 2>/dev/null || true
  done
  durumu_yaz "konflikt" "\"catisma_dosyalari\": \"$sapma_bulundu\","
  exit 1
fi

if [ "$ilk_kosu" -eq 1 ]; then
  log "  İlk çalıştırma — önceki bir sapma tabanı yok, sapma kontrolü bu turda atlandı."
fi

if [ -z "$degisen_dosyalar" ]; then
  log "[4-7/11] Bundle dosyaları zaten güncel — yalnız image'ı yeniden başlatılıyor."
else
  log "[4-7/11] Değişen dosyalar:$degisen_dosyalar"
fi

# ── Schritt 6 — Anlık görüntü (ÖNCE .env birleştirmesinden!) ────────────────
# ⚠️ Sıra kritik: anlık görüntü .env'in birleştirme ÖNCESİ hâlini yakalamalı.
# İlk sürümde bu tersti (önce birleştir, sonra anlık görüntü al) — bir geri
# alma o zaman zaten YÜKSELTİLMİŞ .env'i "eski" diye geri yazıyordu, `up -d`
# aynı bozuk VERSION_*'ı tekrar çekiyordu ve ikinci sağlık kontrolü de düşüyordu
# (onprem-Gegenlesen 12.09.2026 — J5'in kendi sırası hatalıydı, betik tasarıma
# sadıktı, tasarım yanlıştı; düzeltme burada, sırayla).
SNAPSHOT_DIR="$STAND_DIR/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$SNAPSHOT_DIR"
chmod 700 "$SNAPSHOT_DIR"   # O-100 — enthält gleich eine .env-Kopie, siehe unten
for yol in $degisen_dosyalar; do
  hedef="$SCRIPT_DIR/$yol"
  if [ -f "$hedef" ]; then
    mkdir -p "$SNAPSHOT_DIR/$(dirname "$yol")"
    cp "$hedef" "$SNAPSHOT_DIR/$yol"
  fi
done
cp "$ENV_FILE" "$SNAPSHOT_DIR/.env" 2>/dev/null || true
chmod 600 "$SNAPSHOT_DIR/.env" 2>/dev/null || true   # O-100 — Secrets im Klartext
# Rotasyon: yalnız son 3 anlık görüntü.
ls -1dt "$STAND_DIR"/2*/ 2>/dev/null | tail -n +4 | xargs -r rm -rf

# Snapshot'tan (dizin yapısını KORUYARAK) geri yükler — düz `basename` glob'u
# DEĞİL: ilk sürüm `for f in "$SNAPSHOT_DIR"/*` + `[ -f "$f" ]` kullanıyordu,
# bu alt dizinleri (volumes/api/kong.yml, volumes/db/*.sql) sessizce ATLIYORDU
# — bir geri alma compose'u eskiye döndürüp init SQL'lerini YENİ bırakırdı,
# tam olarak J3'ün yasakladığı "yarım uygulanmış paket" hâli (onprem-Gegenlesen
# 12.09.2026). Bu turda hiç değişmemiş (henüz oluşmamış) bir dosya varsa siler
# — o dosya update'ten ÖNCE yoktu, "geri" hâli budur.
geri_yukle() {
  cp "$SNAPSHOT_DIR/.env" "$ENV_FILE" 2>/dev/null || true
  for yol in $degisen_dosyalar; do
    kaynak="$SNAPSHOT_DIR/$yol"
    hedef="$SCRIPT_DIR/$yol"
    if [ -f "$kaynak" ]; then
      mkdir -p "$SCRIPT_DIR/$(dirname "$yol")"
      cp "$kaynak" "$hedef"
    else
      rm -f "$hedef"
    fi
  done
}

# O-213 (b) (23.11.2026): Image-Referenzen VOR dem .env-Abgleich merken, damit
# Schritt 11 nach grünem Ergebnis (sonuc=ok) nur ersetzte alte Referenzen entfernt.
aktuelle_images_sammeln() {
  local v
  v="$(env_wert VERSION_POSTGRES)";       [ -n "$v" ] && printf 'supabase/postgres:%s\n' "$v"
  v="$(env_wert VERSION_GOTRUE)";         [ -n "$v" ] && printf 'supabase/gotrue:%s\n' "$v"
  v="$(env_wert VERSION_POSTGREST)";      [ -n "$v" ] && printf 'postgrest/postgrest:%s\n' "$v"
  v="$(env_wert VERSION_REALTIME)";       [ -n "$v" ] && printf 'supabase/realtime:%s\n' "$v"
  v="$(env_wert VERSION_STORAGE)";        [ -n "$v" ] && printf 'supabase/storage-api:%s\n' "$v"
  v="$(env_wert VERSION_KONG)";           [ -n "$v" ] && printf 'kong/kong:%s\n' "$v"
  v="$(env_wert PRAXURA_API_IMAGE)";      [ -n "$v" ] && printf '%s\n' "$v"
  v="$(env_wert PRAXURA_FRONTEND_IMAGE)"; [ -n "$v" ] && printf '%s\n' "$v"
  # Nur wenn eingeschaltet — sonst liegt das Image gar nicht auf der Box.
  v="$(env_wert PRAXURA_DIKTAT_IMAGE)";   [ -n "$v" ] && [ "$(env_wert DIKTAT_LOKAL)" = "1" ] && printf '%s\n' "$v"
  return 0
}
VORHER_IMAGES="$(aktuelle_images_sammeln || true)"
VORHER_PG_VERSION="$(env_wert VERSION_POSTGRES)"

# ── .env birleştirme (J4) — anahtar bazında, metin merge DEĞİL ─────────────
TABAN_ENV="$STAND_DIR/env.taban.template"
BIZIM_ENV="$BUNDLE_TMP/bundle/.env.template"
catisan_anahtarlar=""

anahtarlari_oku() {
  # $1 = dosya. "KEY=value" satırlarını KEY'e göre çıkarır (yorumları/boşları atlar).
  grep -E '^[A-Za-z_][A-Za-z0-9_]*=' "$1" 2>/dev/null | cut -d= -f1
}
deger_oku() {
  # $1 = dosya, $2 = anahtar. Anahtar yoksa boru hattı `grep` (1) döner ve
  # çağıran `|| echo '__yok__'` ile yakalar — bu ANCAK dosyanın başındaki
  # `set -euo pipefail` sayesinde doğru çalışır (onprem-Gegenlesen 12.09.2026):
  # pipefail olmadan boru hattının SON komutu (`cut`, hep 0) sonucu belirler,
  # eksik anahtar sessizce boş dizgi döner ve J4'ün "yeni anahtar" dalı hiç
  # tetiklenmezdi.
  grep -E "^$2=" "$1" 2>/dev/null | head -1 | cut -d= -f2-
}

if [ -f "$TABAN_ENV" ]; then
  for anahtar in $(anahtarlari_oku "$BIZIM_ENV"); do
    bizim_deger="$(deger_oku "$BIZIM_ENV" "$anahtar")"
    taban_deger="$(deger_oku "$TABAN_ENV" "$anahtar" || echo '__yok__')"
    onun_deger="$(deger_oku "$ENV_FILE" "$anahtar" || echo '__yok__')"

    if [ "$onun_deger" = "__yok__" ]; then
      # Yeni anahtar — sona eklenir.
      printf '\n# neu in %s\n%s=%s\n' "${BUNDLE_SURUM:-?}" "$anahtar" "$bizim_deger" >> "$ENV_FILE"
      continue
    fi
    if [ "$bizim_deger" = "$taban_deger" ]; then
      continue # biz değiştirmedik — müşterinin değeri (sır dahil) dokunulmaz kalır
    fi
    if [ "$onun_deger" = "$taban_deger" ]; then
      # Bizim yükseltmemiz uygulanır (ör. VERSION_*).
      tmp_env="$ENV_FILE.tmp"
      sed -E "s|^$anahtar=.*|$anahtar=$bizim_deger|" "$ENV_FILE" > "$tmp_env" && mv "$tmp_env" "$ENV_FILE"
      chmod 600 "$ENV_FILE"
    else
      # İkisi de değiştirdi — müşterininki kalır, çakışma kaydedilir.
      catisan_anahtarlar="$catisan_anahtarlar $anahtar"
    fi
  done
  if [ -n "$catisan_anahtarlar" ]; then
    warn ".env çakışması (müşterinin değeri korundu, güncelleme devam ediyor):$catisan_anahtarlar"
  fi
else
  log "  İlk çalıştırma — .env için taban şablonu henüz yok, bu turda .env birleştirmesi atlandı."
fi

# O-172 (08.10.2026): klassisch + eigene E-Mail schrieb install.sh früher HSTS 2 Jahre
# (63072000) — ohne Ablaufüberwachung ein Sperrrisiko. Der Wert kommt aus install.sh,
# nicht aus der Vorlage, darum greift J4 nicht: gezielt nur den exakten Altwert senken.
# Snapshot (Schritt 6) liegt davor, ein Rollback stellt .env konsistent zurück.
if [ "$(env_wert CADDY_TLS_MODUS)" != "acmedns" ] && [ "$(env_wert HSTS_MAX_AGE)" = "63072000" ]; then
  tmp_env="$ENV_FILE.tmp"
  sed -E "s|^HSTS_MAX_AGE=.*|HSTS_MAX_AGE=86400|" "$ENV_FILE" > "$tmp_env" && mv "$tmp_env" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  log "  HSTS_MAX_AGE 63072000 → 86400 (O-172)"
fi

# ── Schritt 7 — Yeni dosyaları yaz ──────────────────────────────────────────
# ⚠️ TABAN_ENV (bir sonraki koşunun .env karşılaştırma tabanı) burada
# YAZILMIYOR — yalnız gerçek bir başarıda (aşağıda, sonuc=ok). İlk sürümde
# burada yazılıyordu: bir geri alma sonrası taban "bunu uyguladık" derdi,
# oysa uygulanmamıştı; ertesi gece bizim==taban eşleşir, yükseltme bir daha
# HİÇ denenmezdi — kutu sessizce eski sürümde kalırdı (onprem-Gegenlesen
# 12.09.2026).
# Kein Konflikt (mehr): .neu.bekliyor-Reste eines früheren Laufs wegräumen.
while IFS= read -r yol; do
  [ -n "$yol" ] && rm -f "$SCRIPT_DIR/$yol.neu.bekliyor"
done < <(grep -oE '"yol"[[:space:]]*:[[:space:]]*"[^"]+"' "$MANIFEST" | sed -E 's/.*"([^"]+)"$/\1/')
for yol in $degisen_dosyalar; do
  kaynak="$BUNDLE_TMP/bundle/$yol"
  hedef="$SCRIPT_DIR/$yol"
  if [ -f "$kaynak" ]; then
    mkdir -p "$(dirname "$hedef")"
    cp "$kaynak" "$hedef"
  fi
done

# ── İki kapı (Schritt 7b) — konteynerlere dokunmadan, bedava ───────────────
if ! docker compose config -q 2>>"$LOG_FILE"; then
  fehler "Yeni compose dosyası geçersiz" "'docker compose config -q' başarısız" "geçerli bir YAML" \
    "Değişiklikler geri alınıyor, kutu eski hâliyle çalışmaya devam ediyor."
  geri_yukle
  durumu_yaz "geri_alindi" "\"sebep\": \"compose_config_gecersiz\","
  exit 1
fi

eksik_mount=""
# Yalnız bir uzantısı olan kaynaklar (.sql/.yml/.sh) — uzantısız iki mount
# (volumes/db/data, volumes/storage) CANLI VERİ dizinleridir, dosya değil;
# aynı ayrım tools/check-onprem.sh'ın O-72 sayacında da var (12.09.2026,
# ilk sürümde unutulmuştu, gerçek kutuya karşı test edilirken bulundu —
# testte kendi veri dizinlerini "eksik dosya" diye işaretleyip geri
# alma yapmıştı).
for kaynak in $(grep -oE '\./volumes/[^:[:space:]"'"'"']+\.[A-Za-z0-9]+' docker-compose.yml | sort -u); do
  if [ ! -f "$SCRIPT_DIR/${kaynak#./}" ]; then
    eksik_mount="$eksik_mount $kaynak"
  fi
done
if [ -n "$eksik_mount" ]; then
  fehler "Bind-mount kaynağı diskte dosya olarak yok (O-72)" "$eksik_mount" "her kaynak bir dosya olarak var" \
    "Docker aksi halde sessizce boş bir DİZİN yaratırdı — O-49'un webhooks.sql dersinin aynısı. Değişiklikler geri alınıyor."
  geri_yukle
  durumu_yaz "geri_alindi" "\"sebep\": \"eksik_mount_kaynagi\","
  exit 1
fi
ok "İki kapı da geçti (compose geçerli, bind-mount kaynakları yerinde)"

# O-248 (01.12.2026) — Zweite Verteidigungslinie auf der Box: PostgreSQL-Major-Sprung
# blockieren, bevor Container gestartet werden (Datenverzeichnis braucht pg_upgrade).
pg_ist_major=""
pg_daten_ver="$(docker compose exec -T db cat /var/lib/postgresql/data/PG_VERSION </dev/null 2>/dev/null | tr -d '\r\n' || true)"
if printf '%s' "$pg_daten_ver" | grep -qE '^[0-9]+$'; then
  pg_ist_major="$pg_daten_ver"
elif printf '%s' "${VORHER_PG_VERSION:-}" | grep -qE '^[0-9]+'; then
  pg_ist_major="${VORHER_PG_VERSION%%.*}"
fi
pg_ziel_ver="$(env_wert VERSION_POSTGRES)"
pg_ziel_major=""
if printf '%s' "${pg_ziel_ver:-}" | grep -qE '^[0-9]+'; then
  pg_ziel_major="${pg_ziel_ver%%.*}"
fi
if [ -n "$pg_ist_major" ] && [ -n "$pg_ziel_major" ] && [ "$pg_ist_major" != "$pg_ziel_major" ]; then
  fehler "PostgreSQL-Major-Versionssprung blockiert (O-248) — Update angehalten, Dateien zurückgerollt" \
    "ist=PG${pg_ist_major}, ziel=PG${pg_ziel_major} (${pg_ziel_ver})" \
    "gleiche PostgreSQL-Major-Version (${pg_ist_major})" \
    "Ein Major-Upgrade benötigt ein geplantes pg_upgrade-Verfahren mit geprüfter Sicherung. Die Box bleibt auf PG${pg_ist_major}."
  geri_yukle
  durumu_yaz "durak" "\"grund\": \"postgres_major_sprung\","
  exit 1
fi

# ── Schritt 7c — IP-Abgleich der Box (K2b.6, O-161 L10) ────────────────────
# Frische lib-ip.sh erst hier sourcen (wurde in Schritt 7 geschrieben).
# onprem-Bedingung 6: Wird das Update danach zurückgerollt, bleiben die systemd-Units
# und volumes/ip/modus bestehen — harmlos, die Unit ruft nur ip-melden.sh auf,
# und der Snapshot stellt die alten Skripte wieder her.
log "[7c] IP-Abgleich der Box (K2b.6, L10)"
# shellcheck source=./lib-ip.sh
source "$SCRIPT_DIR/lib-ip.sh"

# O-191: Statusverzeichnis VOR pull+up anlegen — sonst legt Docker die
# Bind-Mount-Quelle selbst an (root, aber mit seinen Rechten, nicht unseren).
mkdir -p "$SCRIPT_DIR/volumes/status" 2>/dev/null && chmod 0755 "$SCRIPT_DIR/volumes/status" 2>/dev/null || true
# Zertifikat für Einstellungen → System (gemerkt in zertifikat_pruefen, O-172 ii).
[ -z "$ZERT_JSON" ] || status_datei_yaz "$SCRIPT_DIR/volumes/status" zertifikat.json "$ZERT_JSON" || true

# Zweistufiges Tor (onprem-Bedingung 5 — Reihenfolge so beibehalten):
# 1. MERKEZ_URL in .env gesetzt?
merkez_url="$(env_wert MERKEZ_URL)"
if [ -z "$merkez_url" ]; then
  log "  MERKEZ_URL leer — Namensdienst nicht aktiv, Schritt 7c übersprungen."
else
  # 2. Box bei Merkez registriert? (onprem-Bedingung 4: altes Image ohne kayit gilt als nicht registriert)
  durum_json="$(docker compose --profile kurulum run --rm --no-deps --pull never kayit --durum --json 2>>"$LOG_FILE" || true)"
  if ! printf '%s' "$durum_json" | grep -qE '"registriert"[[:space:]]*:[[:space:]]*true'; then
    log "  Box nicht registriert — IP-Abgleich übersprungen."
  else
    # 3. Registriert: wenn volumes/ip/modus fehlt -> anlegen (existierende Datei nie anfassen)
    if [ ! -f "$SCRIPT_DIR/volumes/ip/modus" ]; then
      u_rc=0
      u_modus="$(ip_modus_yaz "$SCRIPT_DIR/volumes/ip" "$(lan_ip_ermitteln)")" || u_rc=$?
      if [ "$u_rc" -eq 1 ]; then
        warn "Keine Netzwerkadresse — IP-Modus wird beim nächsten Update festgelegt"
      elif [ "$u_rc" -ne 0 ]; then
        warn "IP-Modus konnte nicht festgelegt werden (Fehlercode $u_rc) — Schreibrechte auf volumes/ip prüfen"
      fi
    fi

    # 4. Timer idempotent einrichten (0 ok, 1/3/4 warn, 2 still)
    u_timer_rc=0
    ip_timer_kur "$SCRIPT_DIR" || u_timer_rc=$?
    case "$u_timer_rc" in
      0) ok "praxura-ip.timer aktiv (alle 2 Min, Start 1 Min nach Boot)" ;;
      1) warn "systemctl nicht gefunden — praxura-ip.timer NICHT eingerichtet. IP-Meldung per Cron einrichten." ;;
      2) : ;; # kein Namensdienst — still
      3) warn "nicht als root ausgeführt — praxura-ip.timer nicht eingerichtet" ;;
      4) warn "praxura-ip.timer konnte nicht eingerichtet werden (systemd) — Einzelheiten: systemctl status praxura-ip.timer" ;;
      *) warn "praxura-ip.timer konnte nicht eingerichtet werden (Fehlercode $u_timer_rc)" ;;
    esac
  fi
fi

# ── Schritt 8 — Migration-öncesi yedek (O-26, backup.sh çağrısı) ───────────
# "Migration çalışmadan önce kutu yedeği alır; yedek alınamıyorsa migration
# ÇALIŞMAZ." Migration'lar `api` konteyneri başlarken (server.js app.listen()'
# den ÖNCE, satır ~4536) koşuyor — yani güvenli durak burasıdır: konteyneri
# yeniden başlatan `up -d`'den (aşağıda) hemen önce, en son burada.
#
# O-77'nin ilk sürümü burada gömülü bir pg_dump bloğuydu (yalnız DB, künyesiz,
# koşulsuz). onprem'in O-26 tasarım turu bunu YENİDEN YAZDIRDI — §4.3
# "Faz 2.3'ün gecelik yedeğiyle aynı kod, farklı tetikleyici" kuralına uyarak:
# gerçek iş artık `backup.sh`'ta (storage + DB + künye + rotasyon), burada
# yalnız İKİ şey var: (a) bekleyen migration var mı diye BASİT bir kontrol —
# §4.3'ün "bekleyen yoksa yedek de yok" kuralı — (b) varsa/belirsizse
# backup.sh'ı çağırmak, PRAXURA_LOCK_HELD=1 ile (bu betik zaten Schritt 0'da
# kilidi tutuyor, backup.sh'ın kendi kilidi almaya çalışması kilitlenirdi).
#
# ⚠️ Kasıtlı olarak APTAL bir kontrol (onprem: migrate.js'in planErstellen()'i
# bash'te tekrar yazma — sapma yönü kötü olursa yedeksiz migration çıkar).
# Yalnız DOSYA ADI kümesi ↔ `praxura_migrations` karşılaştırılıyor, checksum
# yok. HER belirsizlikte (db'ye bağlanılamadı, dizin boş geldi, ayrıştırma
# hatası) sonuç "bekleyen VAR" sayılır — tek izinli hata yönü gereksiz yedek,
# asla yedeksiz migration değil. İkinci, kaba bir okuyucu olduğu not edildi:
# api-backend/db/migrations/README.md.
log "[8/11] Bekleyen migration kontrol ediliyor (yedek gerekiyor mu?)"
BEKLEYEN_VAR=1
MIGRATIONS_DIZIN="$BUNDLE_TMP/migrations"
if [ -d "$MIGRATIONS_DIZIN" ]; then
  BUNDLE_DOSYALAR="$(find "$MIGRATIONS_DIZIN" -maxdepth 1 -name '*.sql' -printf '%f\n' 2>/dev/null | sed -E 's/^([0-9]{4}).*/\1/' | sort -u)"
  UYGULANAN_VERSIYONLAR="$(docker compose exec -T db psql -U postgres -d "$(env_wert POSTGRES_DB)" -tAc "SELECT version FROM praxura_migrations;" 2>>"$LOG_FILE" | tr -d '\r' | sort -u)"
  if [ -n "$BUNDLE_DOSYALAR" ] && [ -n "$UYGULANAN_VERSIYONLAR" ]; then
    EKSIK="$(comm -23 <(printf '%s\n' "$BUNDLE_DOSYALAR") <(printf '%s\n' "$UYGULANAN_VERSIYONLAR") 2>/dev/null)"
    if [ -z "$EKSIK" ]; then
      BEKLEYEN_VAR=0
    fi
  fi
  # Kalıcı, kısa bir iz satırı — panel yok (O-82), update.log tek görünürlük
  # kanalı. "Neden yedek alındı/atlandı" sorusuna 6 ay sonra da cevap versin.
  log "  (bundle: $(printf '%s' "$BUNDLE_DOSYALAR" | wc -l) dosya · uygulanan: $(printf '%s' "$UYGULANAN_VERSIYONLAR" | wc -l) satır · eksik: ${EKSIK:-yok})"
fi

# O-193 (onprem 11.10.2026): önceki koşu schema_fehler ile bittiyse migration
# hâlâ "bekliyor" görünür ve her gece yarım göç etmiş durumdan yeni bir
# vor-migration yedeği alınırdı — backup.sh yalnız son 3'ü tuttuğu için üç gece
# sonra son TEMİZ yedek silinirdi. O yüzden bu durumda yedek atlanır.
onceki_sonuc="$(bildirim_alani_oku son_sonuc)"
if [ "$BEKLEYEN_VAR" -eq 0 ]; then
  ok "Bekleyen migration yok — bu gece yedek atlandı (RELEASE-STANDARD.md §4.3)."
elif [ "$onceki_sonuc" = "schema_fehler" ]; then
  warn "Önceki güncelleme schema_fehler ile bitti — yedek ATLANDI, son temiz 'vor-migration' yedeği korunuyor (destek gerekli)."
else
  log "  Bekleyen migration var (ya da belirsiz) — yedek alınıyor."
  # O-175 (K2b.18 d, onprem + guvenlik 07.10.2026): şifrelemeden önce kurulmuş
  # kutuda BACKUP_EMPFAENGER yok → yeni backup.sh fail-closed exit 1 verir,
  # geri_yukle eski install.sh'ı geri koyar ve o `--sicherungsschluessel`
  # bilmez — kutu her gece aynı yerde durur, eski backup.sh düz yedeğe devam
  # eder. Bu ön kontrol backup.sh:89-104'ün AYNISI (age + biçim) ve onun
  # YERİNE geçmez, ikinci katmandır. Anahtarı update.sh ASLA kendisi üretmez.
  # Kurtarma yolu: yeni paketin install.sh'ı kutu kökünde ayrı adla kalır —
  # manifest dışı olduğu için J3 sapma kontrolü görmez, geri_yukle dokunmaz
  # (degisen_dosyalar'da yok); SCRIPT_DIR doğru çıkar. Schritt 11 'ok'da siler.
  yedek_anahtar="$(env_wert BACKUP_EMPFAENGER)"
  if ! command -v age >/dev/null 2>&1 || ! printf '%s' "$yedek_anahtar" | grep -qE '^age1[0-9a-z]{58}$'; then
    KURTARMA_SKRIPT="$SCRIPT_DIR/install-sicherungsschluessel.sh"
    KURTARMA_WEG="Einmal ausführen: sudo bash install-sicherungsschluessel.sh --sicherungsschluessel (im Box-Ordner)."
    if ! { [ -f "$BUNDLE_TMP/bundle/install.sh" ] \
           && cp "$BUNDLE_TMP/bundle/install.sh" "$KURTARMA_SKRIPT" && chmod 700 "$KURTARMA_SKRIPT"; }; then
      warn "Rettungskopie install-sicherungsschluessel.sh konnte nicht angelegt werden"
      KURTARMA_WEG="Aktuelles Paket über den Support anfordern (KURULUM.md §5)."
    fi
    geri_yukle
    fehler "Sicherungsschlüssel fehlt — Update angehalten, Dateien zurückgerollt" \
      "Box vor der Sicherungsverschlüsselung eingerichtet (BACKUP_EMPFAENGER leer/ungültig oder age fehlt)" \
      "eingerichteter Sicherungsschlüssel (age1...)" \
      "$KURTARMA_WEG Bis dahin gibt es KEINE Updates, und die nächtliche Sicherung dieser alten Version läuft UNVERSCHLÜSSELT. Siehe KURULUM.md §5."
    durumu_yaz "yedek_basarisiz" "\"grund\": \"sicherungsschluessel_fehlt\","
    exit 1
  fi
  if ! PRAXURA_LOCK_HELD=1 bash "$SCRIPT_DIR/backup.sh" --sebep vor-migration; then
    # ⚠️ backup.sh kendi geri_yukle()'sine sahip değil (update.sh'ın dahili
    # fonksiyonu) — Schritt 7 bu noktada zaten dosya yazdı ve .env'i
    # birleştirdi, betiğin kendi sözü ("yalnız dosyalar geri alınır") burada
    # da geçerli olmalı (O-77 Gegenlesen'in aynı dersi).
    geri_yukle
    fehler "Migration-öncesi yedek alınamadı — güncelleme durduruldu, dosyalar geri alındı" \
      "backup.sh başarısız (bkz. backup.log)" "başarılı bir yedek" \
      "backup.log'a bak (aynı dizinde). Bu geceki güncelleme atlandı, image'a dokunulmadı."
    durumu_yaz "yedek_basarisiz"
    exit 1
  fi
fi

# ── Schritt 8b — Einrichtungs-Jeton aufräumen (K2b.7a, O-161 K2b.7) ─────────
# Frische lib-setup-jeton.sh sourcen (wurde in Schritt 7 geschrieben).
# Hygiene: Einrichtungs-Jeton aus .env leeren, wenn die Einrichtung abgeschlossen ist.
# Kein eigenes 'up -d' nötig — das folgende up -d übernimmt die geänderte Umgebung.
# Rollback (geri_yukle) stellt den alten Jeton wieder her — harmlos, Tor ist die DB.
if [ -f "$SCRIPT_DIR/lib-setup-jeton.sh" ]; then
  # shellcheck source=./lib-setup-jeton.sh
  source "$SCRIPT_DIR/lib-setup-jeton.sh"
  u_jeton_erg="$(setup_jeton_aufraeumen || true)"
  case "$u_jeton_erg" in
    geleert)
      ok "Einrichtungs-Jeton aus .env entfernt (Einrichtung abgeschlossen)"
      ;;
    unbekannt)
      warn "Einrichtungsstatus nicht lesbar — Jeton bleibt"
      ;;
    *)
      :
      ;;
  esac
else
  warn "lib-setup-jeton.sh fehlt — Jeton-Bereinigung übersprungen"
fi

# TESTBOX-DIKTAT-ANFANG (O-302, 30.12.2026, vorübergehend)
# Kemals eigene Testbox bekommt das lokale Diktat EINMAL über das nächtliche Update eingeschaltet, um den
# Update-Weg zu prüfen. Alle anderen Boxen: unverändert aus. Erst das Image holen, dann .env ändern, sonst
# stünde ein Mikrofon ohne Dienst da. Merker erst nach grünem Ergebnis; danach gilt nur 'diktat.sh an|aus'.
# Der Snapshot (Schritt 6) liegt davor, ein Rollback stellt .env zurück. Das folgende up -d übernimmt den Wert.
testbox_diktat_vorbereiten() {
  [ "$(env_wert SITE_URL)" = "https://tinte-baum-60.box.praxura.de" ] || return 0
  [ ! -f "$STAND_DIR/diktat-testbox" ] || return 0
  [ "$(env_wert DIKTAT_LOKAL)" != "1" ] || return 0
  local ram frei tmp
  ram=$(( $(awk '/^MemTotal:/{print $2}' "${MEMINFO:-/proc/meminfo}") / 1024 / 1024 ))
  frei=$(( $(df -Pk "$SCRIPT_DIR" | awk 'NR==2{print $4}') / 1024 / 1024 ))
  if [ "$ram" -lt 7 ] || [ "$frei" -lt 5 ]; then
    warn "Testbox: Diktat bleibt aus (${ram} GB RAM, ${frei} GB frei; nötig 7 und 5)"; return 0
  fi
  if ! docker compose --profile diktat pull diktat >>"$LOG_FILE" 2>&1; then
    warn "Testbox: Diktat-Image nicht geladen, nächster Versuch beim nächsten Update"; return 0
  fi
  tmp="$ENV_FILE.tmp"
  { grep -v '^DIKTAT_LOKAL=' "$ENV_FILE" || true; printf 'DIKTAT_LOKAL=1\n'; } > "$tmp"
  chmod 600 "$tmp"; chown --reference="$ENV_FILE" "$tmp" 2>/dev/null || true
  mv "$tmp" "$ENV_FILE"
  log "  Lokales Diktat für die Testbox eingeschaltet (O-302)"
}
testbox_diktat_vorbereiten || warn "Testbox: Diktat nicht vorbereitet"
# TESTBOX-DIKTAT-ENDE

# ── Schritt 9 — pull + up ───────────────────────────────────────────────────
# ⚠️ `up -d` burada `set -e`'ye bırakılmaz (`|| true` ile yumuşatılır): image
# geçersizse (ör. bozuk bir :stable etiketi) komut doğrudan başarısız olur ve
# script hiç rollback denemeden çıkardı — Schritt 9'un "başarısızsa geri al"
# mantığı hiç çalışmazdı (onprem-Gegenlesen 12.09.2026). Başarısızlık burada
# da aynı geri-alma+yeniden-dene yoluna düşer, aşağıdaki `if` üzerinden.
log "[9/11] docker compose pull && up -d --remove-orphans"
docker compose pull >>"$LOG_FILE" 2>&1 || true

# O-222 (01.12.2026): API- und Frontend-Image müssen dieselbe OCI-Revision tragen,
# sonst wird kein halbes :beta-Paar auf die Box ausgerollt.
api_img_ziel="$(env_wert PRAXURA_API_IMAGE)"
fe_img_ziel="$(env_wert PRAXURA_FRONTEND_IMAGE)"
if [ -n "$api_img_ziel" ] && [ -n "$fe_img_ziel" ]; then
  api_rev="$(image_revision "$api_img_ziel")"
  fe_rev="$(image_revision "$fe_img_ziel")"
  if [ -n "$api_rev" ] && [ -n "$fe_rev" ] && [ "$api_rev" != "$fe_rev" ]; then
    fehler "Image-Paar hat unterschiedliche Revisionen (O-222) — Update angehalten, Dateien zurückgerollt" \
      "api=${api_rev}, frontend=${fe_rev}" \
      "gleiche org.opencontainers.image.revision für API und Frontend" \
      "Kein halb-aktualisiertes Paar eingespielt. Beim nächsten Lauf wird erneut geprüft, sobald beide Images denselben Stand tragen."
    geri_yukle
    durumu_yaz "revision_abweichung" "\"api_revision\": \"${api_rev}\", \"frontend_revision\": \"${fe_rev}\","
    if declare -F status_stand_yaz >/dev/null 2>&1; then
      status_stand_yaz "$SCRIPT_DIR" "revision_abweichung" || true
    fi
    exit 1
  fi
fi

ilk_up_basarili=1
docker compose up -d --remove-orphans >>"$LOG_FILE" 2>&1 || ilk_up_basarili=0
[ "$ilk_up_basarili" -eq 1 ] || warn "'docker compose up -d' başarısız oldu — sağlık kontrolüne girmeden geri alma denenecek"

# ── Schritt 10 — Sağlık ──────────────────────────────────────────────────────
log "[10/11] Sağlık kontrolü (lib-health.sh)"
# O-193 (0.6.0): sağlıklı ≠ hazır. O-190 (c)'den beri bakım modu (migration
# düştü) healthcheck'te "healthy" sayılır — bu yüzden sağlığın ardından
# /health/ready okunur (lib-health.sh: bereitschaft_pruefen). schema_fehler
# kesindir: geri alma YOK (J6; eski image yeni şemayı `downgrade` diye reddeder,
# uygulanmış migration'lar defterde) → Schritt 8'in vor-migration yedeği + destek.
# "nicht_bereit" (okunamadı / datenbank / verbindung) eski geri-alma yoluna düşer.
# UEBERGANG-LIB-HEALTH-ANFANG
# Frische lib-health.sh erst hier sourcen (wurde in Schritt 7 geschrieben): oben
# lädt dieses Skript die Bibliothek, die VOR dem Update auf der Platte lag. Beim
# Sprung von 0.5.2 kennt die bereitschaft_pruefen noch nicht — unter `set -e`
# stürbe das Skript hier mit 127, ohne Schritt 11 (onprem §7AS). Fehlt die
# Funktion trotzdem, gilt die Box als nicht bereit (Rückroll-Zweig).
# shellcheck source=./lib-health.sh
[ -r "$SCRIPT_DIR/lib-health.sh" ] && source "$SCRIPT_DIR/lib-health.sh"
declare -F bereitschaft_pruefen >/dev/null || bereitschaft_pruefen() { echo "nicht_bereit"; }
# UEBERGANG-LIB-HEALTH-ENDE
sonuc=""
migration_art=""
if [ "$ilk_up_basarili" -eq 1 ] && warte_auf_gesundheit 180; then
  hazir="$(bereitschaft_pruefen 60)"
  case "$hazir" in
    ok) sonuc="ok" ;;
    schema_fehler*)
      sonuc="schema_fehler"
      migration_art="${hazir#schema_fehler }"
      fehler "Güncelleme yüklendi ama veritabanı güncellemesi başarısız" "/health/ready 503, art=$migration_art (bakım modu)" "/health/ready 200" \
        "Geri alma YAPILMAZ (eski sürüm yeni şemayla açılmaz). Destek: Schritt 8'deki 'vor-migration' yedeği + 'docker compose logs api' + $LOG_FILE."
      ;;
    *) warn "Container'lar sağlıklı ama /health/ready hazır değil ($hazir)" ;;
  esac
fi
if [ -z "$sonuc" ]; then
  warn "Sağlıklı/hazır olmadı — dosyalar geri alınıyor ve yeniden deneniyor"
  geri_yukle
  docker compose up -d --remove-orphans >>"$LOG_FILE" 2>&1 || true
  # Geri alındıktan sonra da hazır olmalı: eski image yarım uygulanmış yeni
  # şemayı `downgrade` diye reddederse kutu yine bakımdadır — bu "geri_alindi"
  # değil (lieber Fehlalarm als falsches Grün).
  if warte_auf_gesundheit 120 && [ "$(bereitschaft_pruefen 60)" = "ok" ]; then
    sonuc="geri_alindi"
    warn "Geri alındıktan sonra kutu tekrar sağlıklı"
  else
    sonuc="bakim_modu"
    fehler "Kutu geri alındıktan sonra da sağlıklı değil" "health check başarısız (iki deneme)" "8 container healthy" \
      "Destek bilgisi: 'docker compose ps --all' + 'docker compose logs' + $LOG_FILE. K10 gereği içeri giremiyoruz."
  fi
fi

# ── Schritt 11 — Durum dosyası ───────────────────────────────────────────────
# DATEIEN_SHA_FILE (sapma tabanı) ve TABAN_ENV (.env birleştirme tabanı)
# YALNIZ burada, gerçek bir "ok" sonrasında güncellenir — "geri_alindi" ve
# "bakim_modu" ikisini de OLDUĞU GİBİ bırakır (dosyalar zaten eskiye döndü,
# taban da eski kalmalı).
# O-193 (onprem 11.10.2026): schema_fehler'de de taban tazelenir — dosyalar
# geri ALINMADI, yeni paket yerinde. Taban eski kalsaydı ertesi gece sapma
# kontrolü yeni dosyaları "eigene Änderung" sanıp `konflikt` derdi ve onaran
# sürüm bile kutuya giremezdi. Owner önbelleği ve kurtarma kopyası yalnız `ok`.
if [ "$sonuc" = "ok" ] || [ "$sonuc" = "schema_fehler" ]; then
  {
    printf '{'
    ilk=1
    while IFS=$'\t' read -r yol _; do
      [ -z "$yol" ] && continue
      [ "$yol" = ".env.template" ] && continue
      [ "$yol" = "update.sh" ] && continue # yukarıdaki Schritt 4/5 notuyla aynı gerekçe
      hedef="$SCRIPT_DIR/$yol"
      [ -f "$hedef" ] || continue
      sha="$(sha256sum "$hedef" | awk '{print $1}')"
      [ "$ilk" -eq 1 ] || printf ','
      ilk=0
      printf '\n  "%s": "%s"' "$yol" "$sha"
    done < <(grep -oE '"yol"[[:space:]]*:[[:space:]]*"[^"]+"' "$MANIFEST" | sed -E 's/.*"([^"]+)"$/\1/' | while read -r y; do printf '%s\t\n' "$y"; done)
    printf '\n}\n'
  } > "$DATEIEN_SHA_FILE.tmp"
  mv "$DATEIEN_SHA_FILE.tmp" "$DATEIEN_SHA_FILE"
  cp "$BIZIM_ENV" "$TABAN_ENV"
fi
if [ "$sonuc" = "ok" ]; then
  # Optionales lokales Diktat erst NACH grünem Ergebnis nachziehen: sein Ausfall ändert `sonuc` nie.
  # Vor dem Aufräumen, damit das ersetzte alte Image nicht mehr benutzt wird.
  if declare -F diktat_abgleichen >/dev/null 2>&1; then diktat_abgleichen || true; fi
  # O-302: nur einmal je Testbox; ein späteres 'diktat.sh aus' bleibt gültig.
  if [ "$(env_wert SITE_URL)" = "https://tinte-baum-60.box.praxura.de" ] && [ "$(env_wert DIKTAT_LOKAL)" = "1" ]; then : > "$STAND_DIR/diktat-testbox" || true; fi
  # O-213 (b) (23.11.2026): Ersetzte alte Images + dangling-Schichten aufräumen —
  # ausschließlich nach grüner Gesundheit + Bereitschaft (sonuc=ok). Kein -a,
  # kein --filter until= (schützt fremde Container/Images auf dem Host).
  NACHHER_IMAGES="$(aktuelle_images_sammeln || true)"
  if [ -n "${VORHER_IMAGES:-}" ]; then
    while IFS= read -r alt_img; do
      [ -n "$alt_img" ] || continue
      if ! printf '%s\n' "$NACHHER_IMAGES" | grep -Fxq "$alt_img"; then
        docker rmi "$alt_img" >>"$LOG_FILE" 2>&1 || true
      fi
    done <<< "$VORHER_IMAGES"
  fi
  docker image prune -f >>"$LOG_FILE" 2>&1 || true
  # O-82: owner e-postası önbelleği yalnız burada tazelenir — DB'nin
  # erişilebilir olduğu kanıtlanmış tek an. `|| true`: önbellek tazeleme
  # başarısız olsa bile "ok" sonucu bundan etkilenmemeli.
  owner_bilgisini_guncelle || true
  # O-175: Kurtarma kopyası işini gördü (anahtar artık var, güncelleme geçti).
  rm -f "$SCRIPT_DIR/install-sicherungsschluessel.sh"
fi

ekstra_durum=""
[ -n "$catisan_anahtarlar" ] && ekstra_durum="\"env_catismalari\": \"$catisan_anahtarlar\","
# O-193: yalnız beyaz listedeki `art` (lib-health.sh), hiçbir hata metni yok.
[ -n "$migration_art" ] && ekstra_durum="${ekstra_durum}\"migration_art\": \"$migration_art\","
durumu_yaz "$sonuc" "$ekstra_durum"

# O-191: sırsız durum özeti /api/status için (version + çalışan image digest'i).
# En sonda ve `|| true`: yazılamaması güncelleme sonucunu etkilemez.
if declare -F status_stand_yaz >/dev/null 2>&1; then
  status_stand_yaz "$SCRIPT_DIR" "$sonuc" || true
fi

log "[11/11] Bitti — sonuç: $sonuc"
[ "$sonuc" = "ok" ] || [ "$sonuc" = "geri_alindi" ]
