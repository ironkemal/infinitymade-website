# Wiederherstellungsprotokoll (Backup-Drill-Log)

**Zweck:** Nachweis nach Art. 32 Abs. 1 lit. c und d DSGVO, dass Sicherungen tatsächlich zurückgespielt werden
können (TOM 3.2, DSFA R6). Quelle: DSGVO-Gesamtaudit B-12. Jeder Lauf bekommt eine Zeile, auch ein
fehlgeschlagener. Keine Patientendaten, keine Hosts, Pfade oder Schlüssel eintragen (Repo ist öffentlich).

**Vorgabe:** mindestens 1× pro Jahr je Betriebsart; zusätzlich nach jeder Änderung an `onprem/backup.sh` oder
`onprem/restore.sh` sowie vor dem ersten zahlenden Kunden. Zielwerte TOM 3.2: RTO ≤ 24 h, RPO ≤ 24 h.

## Protokoll

| Datum | Betriebsart | Umgebung | Sicherung von | Verfahren | Dauer | Ergebnis | Geprüft von | Beleg |
|---|---|---|---|---|---|---|---|---|
| 12.09.2026 | Box | echte Box (laut O-26) | nicht erfasst | `onprem/restore.sh`: Punkt-Wiederherstellung (geänderte Zeile kam zurück), Abbruchpfad, falscher Datenschlüssel (DEK) → harter Stopp ohne Eingriff in Dienste | nicht erfasst | ✅ bestanden | nicht erfasst | `onprem/REGISTER.md` O-26 (Abschlussnotiz 12.09.2026) |
| — | SaaS | Supabase-Produktprojekt | — | noch kein Drill | — | ⚠️ **offen** | — | TOM 3.2 |

## Offene Punkte
- **SaaS-Drill:** Wiederherstellung aus dem Supabase-Backup bzw. PITR in ein **separates** Projekt, nie in das
  Produktivprojekt. Braucht GO (Kosten für ein Zusatzprojekt) — Ops-Karte zum Audit B-12.
- **Box:** Dauer beim nächsten Lauf messen; der Lauf vom 12.09.2026 hat sie nicht festgehalten.
- **Box:** Sicherungsziel per SSH/rsync ist noch nicht gebaut (nur Verzeichnis/Mount), siehe O-26.

## Vorlage für einen Lauf
1. Sicherung wählen (Datum notieren), Zielumgebung **ohne** Produktivdaten-Überschreibung festlegen.
2. Zeit starten, Wiederherstellung nach Anleitung (`onprem/KURULUM.md` bzw. Supabase-Doku).
3. Stichprobe: Anzahl Zeilen in `leads`, `bookings`, `prescriptions`, `patient_notes` gegen den Stand der
   Sicherung; eine Datei aus der Dateiablage öffnen; Anmeldung eines Testkontos.
4. Zeit stoppen, Zeile oben eintragen, Abweichungen als Ops-Karte.
