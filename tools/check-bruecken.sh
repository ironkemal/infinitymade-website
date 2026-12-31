#!/bin/sh
# Köprü kapısı: yazılmış ama hiçbir yerden ulaşılamayan dosya, fonksiyon ve sunucu ucu (Kemal, 31.12.2026)
# Bilinçli istisna gerekçesiyle tools/.bruecken-bekannt.json'a yazılır.
# Devre dışı (bilinçli istisna): SKIP_BRUECKEN_GATE=1 git commit ...

[ "$SKIP_BRUECKEN_GATE" = "1" ] && exit 0
command -v node >/dev/null 2>&1 || exit 0

repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root" || exit 0

git diff --cached --name-only --diff-filter=ACMRD | grep -qE '^(module/|api-backend/|dashboard\.(js|html)$)' || exit 0

node tools/check-bruecken.mjs
