#!/usr/bin/env bash
# tools/bekci-ajan/ajan-cikti-kontrol.sh <erlaubte Dateien unter bekci-out/ …>
# Ne: ajan adımından hemen sonra: yalnız beklenen dosyalar yazılmış mı, içlerinde sır var mı.
# Niye: sonraki adım çıktıyı herkese açık artefakt olarak yükler (S-64). Önce depo değişti mi diye
# bakılır, ancak ondan sonra depodaki kod çalıştırılır.
set -euo pipefail
fremd=$(git -c core.quotePath=false status --porcelain --untracked-files=all --ignored | cut -c4- | grep -vE '^"?bekci-(in|out)/' || true)
if [ -n "$fremd" ]; then echo "::error::Agent hat ausserhalb von bekci-out/ geschrieben:"; echo "$fremd"; exit 1; fi
if [ -n "$(find bekci-out ! -type f ! -type d)" ]; then echo "::error::Verweis statt Datei in bekci-out/"; exit 1; fi
while IFS= read -r -d '' f; do
  ok=0; for e in "$@"; do [ "$f" = "bekci-out/$e" ] && ok=1; done
  [ "$ok" = 1 ] || { echo "verworfen (nicht erwartet)"; rm -f -- "$f"; }
done < <(find bekci-out -type f -print0)
node --input-type=module -e '
  import fs from "node:fs";
  import { sirIceriyor } from "./tools/bekci-ajan/cli.mjs";
  for (const e of process.argv.slice(1)) {
    const f = "bekci-out/" + e;
    if (fs.existsSync(f) && sirIceriyor(fs.readFileSync(f, "utf8"))) { fs.rmSync(f); console.log("verworfen (Geheimnis-Muster):", e); }
  }' "$@"
