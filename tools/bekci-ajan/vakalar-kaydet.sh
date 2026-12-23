#!/usr/bin/env bash
# tools/bekci-ajan/vakalar-kaydet.sh <commit mesajı>
# Ne: ./vakalar klasöründeki bekci-vakalar dalını commit'leyip iter (değişiklik yoksa hiçbir şey yapmaz).
set -euo pipefail
cd vakalar
git add -A
git diff --cached --quiet && exit 0
git -c user.name="praxura-bekci" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" commit --quiet -m "$1"
for _ in 1 2 3; do git push --quiet origin HEAD:bekci-vakalar && exit 0; git pull --quiet --rebase origin bekci-vakalar || true; done
exit 1
