#!/bin/sh
# Alle 5 Minuten per cron: beendet den Test bei voller Platte, krankem Backend, fehlender Sperre
# oder nach dem Enddatum. Greift nur die eigenen zwei Container an.
set -eu
cd "$(dirname "$0")"
[ -n "$(docker compose ps -q 2>/dev/null)" ] || exit 0
ENDE=20270114
platte=$(df --output=pcent / | tail -1 | tr -dc 0-9)
api=$(docker inspect -f '{{.State.Health.Status}}' calendar-api 2>/dev/null || echo fehlt)
grund=
[ "$(date +%Y%m%d)" -gt "$ENDE" ] && grund="Enddatum erreicht"
[ "$platte" -ge 80 ] && grund="Platte zu ${platte}% voll"
[ "$api" = unhealthy ] && grund="calendar-api unhealthy"
iptables -C DOCKER-USER -i eth0 -p tcp -m conntrack --ctorigdstport 21115:21117 -j FERNHILFE 2>/dev/null || grund="Quell-IP-Sperre fehlt"
[ -n "$grund" ] || exit 0
logger -t praxura-fernhilfe -p user.warning "Test beendet: $grund"
docker compose down
