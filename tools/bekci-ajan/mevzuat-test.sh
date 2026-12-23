#!/usr/bin/env bash
# tools/bekci-ajan/mevzuat-test.sh <yama.patch> <von JJJJ-AA-GG> <bis JJJJ-AA-GG>
# Ne: mevzuat yamasını uygular ve bütün testleri çalıştırır.
# Niye: ajanın yazdığı kod yalnız burada çalışır: sır ve yazma yetkisi olmayan işte (SPEC §3.0h).
# Yeni örnekler ESKİ kodla kırmızı olmak zorunda; yoksa test hiçbir şeyi kanıtlamaz.
set -euo pipefail
patch=$1 von=$2 bis=$3
PRUEFSTAND="node --test api-backend/ai/validators/__tests__/pruefstand.test.js"
[ -d node_modules ] || npm ci --no-audit --no-fund --ignore-scripts
[ -d api-backend/node_modules ] || npm --prefix api-backend ci --no-audit --no-fund --ignore-scripts

rm -rf _eski && mkdir _eski && git archive HEAD api-backend | tar -x -C _eski
$PRUEFSTAND >/dev/null || { echo "::error::Prüfstand ist schon ohne die Änderung rot"; exit 1; }
git apply --exclude='*.js' "$patch"
if $PRUEFSTAND >/dev/null 2>&1; then echo "::error::Neue Beispiele bestehen schon mit dem alten Code"; exit 1; fi
git apply --include='*.js' "$patch"
$PRUEFSTAND
node tools/bekci-ajan/mevzuat-fark.mjs --eski=_eski --neu=. --von="$von" --bis="$bis"
rm -rf _eski
npm --prefix api-backend test
npm run typecheck
git add -A api-backend/ai/validators wissensbank/gemeinsam/mevzuat
sh tools/check-namen.sh
sh tools/check-secrets.sh
sh tools/check-syntax.sh
