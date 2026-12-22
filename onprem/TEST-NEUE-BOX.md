# Testlauf: neue Box mit dem englischen Linux-Installer

Stand 22.12.2026. Erster vollständiger Lauf nach der Umstellung (Commit `386c5c34`):
Ausgabe Englisch, Antworten y/n, im Terminal nur noch die nötigen Fragen.
Bis heute nur bis Schritt 4 geprüft (WSL-Kopie) — dieser Lauf ist der erste ganze.

## Vorher (ca. 10 Minuten)

- [ ] **Server:** Hetzner x86 (CX/CPX, **nicht CAX/ARM**), Ubuntu 24.04, mind. 2 vCPU,
      4 GB RAM, 40 GB Platte. Ports 80/443 frei, sonst nichts darauf.
- [ ] Optional **Sicherungsvolume** einhängen (z. B. `/mnt/sicherung`), wenn das Ziel
      mitgetestet werden soll.
- [ ] **Einrichtungscode** auf Merkez erzeugen: `sudo merkez-admin kod-neu`
      (einmalig, 14 Tage gültig; Zugang zu Merkez: `INFRASTRUCTURE.md`).
- [ ] KeePassXC offen — die zwei Notfall-Schlüssel kommen am Ende.

## Lauf

Ohne Sicherungsziel:

```bash
curl --proto '=https' --tlsv1.2 -fsSL https://praxura.de/install.sh | sudo bash
```

Mit Sicherungsziel:

```bash
curl --proto '=https' --tlsv1.2 -fsSL https://praxura.de/install.sh | sudo bash -s -- --sicherungsziel=/mnt/sicherung
```

Erwartet — es kommen **nur zwei Fragen**:

1. `Setup code:` → Code eintippen.
2. Am Ende, nach den zwei Schlüsseln: `BOTH keys saved? [y/N]` → erst in KeePassXC
   speichern, dann `y`.

Alles andere läuft ohne Rückfrage durch: Docker-Installation, Kanal
(`stable` fehlt → `beta`), Box-Name (Vorschlag wird übernommen), Sicherungsziel.

## Prüfen

- [ ] Ganze Ausgabe Englisch, kein Deutsch/Türkisch, Schritte `[0/17]` … `[17/17] Done`.
- [ ] Am Schluss der Setup-Link `https://<name>.box.praxura.de/setup.html#…` →
      Inhaber-Konto anlegen, Login klappt.
- [ ] `systemctl list-timers 'praxura-*'` → update, backup, ip aktiv.
- [ ] `grep BACKUP_ZIEL /opt/praxura/onprem/.env` → leer bzw. der mitgegebene Pfad.
- [ ] `install.log` enthält keine Schlüssel und keinen Code:
      `grep -cE 'AGE-SECRET|DATA_ENCRYPTION_KEY=' /opt/praxura/onprem/install.log` → 0.
- [ ] Optional Kantenfälle: falscher Code 3× → klare Fehlermeldung;
      Enter ohne Code → Adresse + `Set up a real certificate? [y/N]`.

Fehler: ganze Ausgabe + `install.log` an Claude, im Tageslog `fortschritte/` festhalten.

## Danach (Testbox wieder weg)

- [ ] **Nur** `sudo bash /opt/praxura/onprem/deinstallieren.sh` — nie `docker compose down -v`
      von Hand (O-217).
- [ ] Auf Merkez den Namen schließen: `sudo merkez-admin iptal <name>` und
      `sudo merkez-admin adresse-loeschen <name>`.
- [ ] Server bei Hetzner löschen, wenn er nur für den Test da war.
