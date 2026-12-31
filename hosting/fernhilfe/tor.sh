#!/bin/sh
# Quell-IP-Sperre: Docker umgeht ufw, deshalb in DOCKER-USER.
#   tor.sh zu          alles gesperrt      tor.sh auf <IPv4> [...]   nur diese Adressen
#   tor.sh weg         Regeln entfernen (erst nach „docker compose down")
set -eu
K=FERNHILFE
regel() { # -I | -D | -C
  iptables "$1" DOCKER-USER -i eth0 -p "$2" -m conntrack --ctorigdstport "$3" -j $K
}
an() { regel -C "$@" 2>/dev/null || regel -I "$@"; }
ab() { while regel -C "$@" 2>/dev/null; do regel -D "$@"; done; }
befehl=${1:-}; [ $# -gt 0 ] && shift
case "$befehl" in
  zu|auf)
    [ "$befehl" = zu ] || [ $# -gt 0 ] || { echo "IPv4 fehlt" >&2; exit 1; }
    for ip in "$@"; do
      echo "$ip" | grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}$' || { echo "keine einzelne IPv4: $ip" >&2; exit 1; }
    done
    iptables -N $K 2>/dev/null || true
    iptables -F $K
    iptables -A $K -j DROP
    [ "$befehl" = zu ] || for ip in "$@"; do iptables -I $K -s "$ip" -j RETURN; done
    an tcp 21115:21117
    an udp 21116
    ;;
  weg)
    ab tcp 21115:21117
    ab udp 21116
    iptables -F $K 2>/dev/null || true
    iptables -X $K 2>/dev/null || true
    ;;
  *) echo "tor.sh zu | auf <IPv4> [...] | weg" >&2; exit 1 ;;
esac
