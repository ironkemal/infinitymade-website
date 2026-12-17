#!/bin/bash
# Prüft den Entwurf db/entwuerfe/ausfall_melden_haertung.sql gegen die volle Kette (PG 17.11, Wegwerf-Container,
# --network none, nur synthetische Daten): Kette 0000..NNNN wie vollkette-pg17.sh, dann Entwurf, dann
# ausfall_melden_haertung.test.sql. Mit RLS=1 zusätzlich db/entwuerfe/0133_time_offs_rls_schliessen.sql
# und ausfall-melden-und-rls.test.sql (Stand für das spätere Einschalten).
# Aufruf aus dem Repo: bash tools/db-vollkette/ausfall-melden-entwurf.sh   (ENV: RLS=1)
set -euo pipefail
P="$(cd "$(dirname "$0")" && pwd)"
LOG="$(mktemp)"
KEEP=1 bash "$P/vollkette-pg17.sh" > "$LOG" 2>&1 || { tail -30 "$LOG"; echo "ERGEBNIS: KETTE FEHLGESCHLAGEN"; exit 1; }
N="$(grep -o 'kept praxura-proof-a-[0-9-]*' "$LOG" | cut -d' ' -f2)"
trap 'docker rm -f "$N" >/dev/null 2>&1 || true' EXIT
echo "Kette: $(grep -A1 '=== ledger' "$LOG" | tail -1) · Container $N"
if grep -E 'exit=[1-9]' "$LOG"; then echo "ERGEBNIS: KETTENTEST ROT"; exit 1; fi
echo "Kettentests: $(grep -c 'exit=0' "$LOG") grün"
q(){ docker exec "$N" psql -U postgres -d praxura -v ON_ERROR_STOP=1 "$@"; }
q -q -f /probe/db/entwuerfe/ausfall_melden_haertung.sql
echo "Entwurf angewandt"
ok=1
out="$(q -f /probe/api-backend/db/tests/ausfall_melden_haertung.test.sql 2>&1)" || ok=0
echo "$out" | grep -oE 'PASS [0-9]+:.*|FAIL.*|ERROR:.*' || true
if [ -n "${RLS:-}" ]; then
  q -q -f /probe/db/entwuerfe/0133_time_offs_rls_schliessen.sql
  out2="$(q -f /probe/api-backend/db/tests/ausfall-melden-und-rls.test.sql 2>&1)" || ok=0
  echo "$out2" | grep -oE 'PASS [0-9]+:.*|FAIL.*|ERROR:.*' || true
fi
[ "$ok" = 1 ] && echo "ERGEBNIS: OK" || { echo "ERGEBNIS: FEHLER"; exit 1; }
