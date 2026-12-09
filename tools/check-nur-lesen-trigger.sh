#!/bin/sh
# Nur-Lesen gekündigter Praxen (0170, onprem O-279): jede von Clients beschreibbare public-Tabelle
# braucht den Trigger nur_lesen_sperre. Details: tools/check-nur-lesen-trigger.mjs
repo_root=$(git rev-parse --show-toplevel)
node "$repo_root/tools/check-nur-lesen-trigger.mjs"
