#!/bin/sh
# Tip kapısı — Ops #421 (12.12.2026)
#
# Neden: 09.12. commit'leri jsconfig ratchet'indeki dosyalara 14 tip hatası soktu. `npm run typecheck`
# hiçbir kapıda koşmadığı için günlerce fark edilmedi; hatalardan biri gerçek bir açıktı
# (uebernimmSlot → /api/warteliste/undefined).
#
# Ne yapar: commit'e girecek STAGED durumu (çalışma ağacını değil) geçici bir klasöre kopyalar
# (git checkout-index), node_modules'u bağlar ve `tsc -p jsconfig.json` çalıştırır. Böylece paralel
# oturumların commit'lenmemiş yarım işi sonucu etkilemez; `git commit -- yol` (GIT_INDEX_FILE) de doğru
# çalışır. Yalnız .js/.mjs/.cjs/.d.ts/jsconfig.json/package.json değişikliği (silme ve yeniden adlandırma
# dahil) staged ise koşar. node_modules eksikse (ör. node_modules'suz worktree) uyarıp atlar.
# git stash KULLANILMAZ: çalışma ağacı paralel oturumlarla ortak.
#
# Devre dışı (bilinçli istisna): SKIP_TYPECHECK_GATE=1 git commit ...

[ "$SKIP_TYPECHECK_GATE" = "1" ] && exit 0
command -v node >/dev/null 2>&1 || exit 0

repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root" || exit 0

list=$(git diff --cached --name-only --diff-filter=ACMRD \
       | grep -E '\.(js|mjs|cjs)$|\.d\.ts$|(^|/)jsconfig\.json$|(^|/)package\.json$')
[ -z "$list" ] && exit 0

tsc_bin="$repo_root/node_modules/.bin/tsc"
if [ ! -x "$tsc_bin" ] || [ ! -d "$repo_root/api-backend/node_modules" ]; then
  echo "TIP-KAPISI: node_modules eksik (kök veya api-backend) — tip denetimi atlandı. 'npm run typecheck' elle çalıştır." >&2
  exit 0
fi

tmpdir=$(mktemp -d 2>/dev/null) || exit 0
trap 'rm -rf "$tmpdir"' EXIT

# Index'teki (staged) hâli kopyala — silinmiş/eklenmemiş dosya kopyada da yoktur.
git ls-files -z -- '*.js' '*.mjs' '*.cjs' '*.d.ts' 'jsconfig.json' '*package.json' \
  | xargs -0 git checkout-index --prefix="$tmpdir/" -- || exit 0
ln -s "$repo_root/node_modules" "$tmpdir/node_modules"
[ -d "$tmpdir/api-backend" ] && ln -s "$repo_root/api-backend/node_modules" "$tmpdir/api-backend/node_modules"

out=$(cd "$tmpdir" && "$tsc_bin" -p jsconfig.json --pretty false 2>&1)
[ $? -eq 0 ] && exit 0

n=$(printf '%s\n' "$out" | grep -c 'error TS')
echo "TIP-KAPISI: commit'e girecek durumda tip hatası var ($n, 'npm run typecheck'):" >&2
if [ "$n" -eq 0 ]; then
  printf '%s\n' "$out" | head -30 >&2
else
  printf '%s\n' "$out" | grep 'error TS' | head -30 | while IFS= read -r line; do
    f=${line%%(*}
    if printf '%s\n' "$list" | grep -qxF "$f"; then echo "  [bu commit] $line"; else echo "  $line"; fi
  done >&2
  [ "$n" -gt 30 ] && echo "  … toplam $n hata" >&2
fi
echo "Commit reddedildi. Hata bu commit'in dosyalarından gelmiyorsa: SKIP_TYPECHECK_GATE=1 git commit ... ve Ops kartı aç." >&2
exit 1
