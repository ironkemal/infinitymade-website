#!/bin/sh
# Nimmt eine Adresse erst auf, wenn ihr DNS hierher zeigt (sonst scheitert Let's Encrypt).
# Nimmt nie eine weg: ein DNS-Aussetzer darf die Website nicht abschalten.
set -eu
cd "$(dirname "$0")"
EIGENE_IP=46.62.229.114
DATEI=${1:-.env}
regel=$(sed -n 's/^WEB_REGEL=//p' "$DATEI")
neu=$regel
for d in praxura.de www.praxura.de app.praxura.de admin.praxura.de ops.infinitymade.de; do
  case "$neu" in *"Host(\`$d\`)"*) continue ;; esac
  antwort=$(curl -fsS -m 8 -H 'accept: application/dns-json' "https://cloudflare-dns.com/dns-query?name=$d&type=A" || true)
  case "$antwort" in
    *"\"data\":\"$EIGENE_IP\""*) neu="$neu || Host(\`$d\`)"; echo "neu: $d" ;;
  esac
done
[ "$neu" = "$regel" ] && exit 0
{ printf 'WEB_REGEL=%s\n' "$neu"; grep -v '^WEB_REGEL=' "$DATEI" || true; } > "$DATEI.neu"
mv "$DATEI.neu" "$DATEI"
