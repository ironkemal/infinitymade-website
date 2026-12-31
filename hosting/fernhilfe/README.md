# Fernhilfe — befristeter Test (bis 14.01.2027)

RustDesk-Vermittlung (hbbs + hbbr) auf dem alten SaaS-VPS, nur eigene Geräte, **keine Patientendaten**.
Kein Kundeneinsatz: dafür gelten die offenen Bedingungen in `onprem/REGISTER.md` O-305.

Start (als root in `/opt/praxura-fernhilfe`): `./tor.sh auf <eigene IPv4>` → `docker compose up -d`.
Ende: `docker compose down` → `./tor.sh weg` → `rm /etc/cron.d/praxura-fernhilfe` → Ordner löschen.

- Der private Schlüssel `data/id_ed25519` bleibt auf dem Server und wird später nicht für Kunden benutzt.
- Client: nur das offizielle, signierte RustDesk ab 1.5.5, portabel, nicht installiert. Bei „Insecure Connection"
  abbrechen; Fingerabdruck auf beiden Seiten vergleichen.
