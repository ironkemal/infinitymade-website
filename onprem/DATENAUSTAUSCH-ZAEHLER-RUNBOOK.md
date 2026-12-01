# Betriebsanleitung — § 302-Datenaustauschzähler übernehmen & vorstellen (O-123)

> **Zweck:** Sichere, einmalige Übernahme bzw. Korrektur von Datenaustauschreferenz
> (UNB-0020) und Transfernummer (`0..999`) beim Wechsel von Altsoftware, beim Umzug
> SaaS → Praxis-Box oder nach einer Rücksicherung (`restore.sh`).
>
> **Grundlagen im Code:**
> - Schema & Funktion: `api-backend/db/migrations/0029_datenaustausch_zaehler.sql`
> - Rechtehärtung (`REVOKE` für `PUBLIC`/`anon`/`authenticated`): `api-backend/db/migrations/0035_datenaustausch_zaehler_rpc_revoke.sql`
> - Restore-Hinweis auf der Box: `onprem/restore.sh` (Schritt 9)
> - Nur-lesende Anzeige für Inhaber: Einstellungen → Abrechnung → „§ 302 Datenstand & Datenaustauschzähler“ (`GET /api/billing/abrechnung/stand`, `module/abrechnung-stand.js`)

---

## 1. Warum dieser Schritt kritisch ist

Für jedes Paar `(absender_ik, empfaenger_ik)` vergibt Praxura zwei fortlaufende Nummern
aus `public.datenaustausch_zaehler`:

1. **Datenaustauschreferenz (`letzte_referenz`)** — 5-stelliger UNB-0020-Wert, streng vorwärts.
2. **Transfernummer (`letzte_transfernummer`)** — `0..999` (Stellen 6–8 des Dateinamens nach GGT Anlage 2, Feld `TRANSFER_NUMMER`; nach `999` folgt `0`).

Schickt eine Praxis eine bereits verwendete Referenznummer erneut an dieselbe
Datenannahmestelle (DAS), lehnt die Annahmestelle die Einreichung als Dublette ab.
Umgekehrt sind **Lücken nach oben** (z. B. durch verworfene Preflight-Läufe) gemäß
Anlage 1 TP5 V21 zulässig („fortlaufend“, nicht „lückenlos“; GoBD-Nachweis über
`abrechnung.status = 'verworfen'`, siehe `onprem/REGISTER.md` O-124).

Ein automatischer Backfill existiert bewusst **nicht**, weil Praxura nicht raten darf,
welche Dateien bereits außerhalb oder nach dem Zeitpunkt eines Backups versendet wurden.
Aus demselben Grund gibt es in der Browser-Oberfläche **keinen Schreib- oder Rücksetzknopf**:
Ein versehentlicher Sprung nach vorne (z. B. auf `99999`) lässt sich fachlich nicht
rückgängig machen.

---

## 2. Wann dieses Runbook angewendet wird

Führen Sie diesen Ablauf **vor** der ersten `erprobung`- oder `echt`-Abrechnung aus, wenn
einer der folgenden Fälle vorliegt:

| # | Fall | Auslöser |
|---|---|---|
| 1 | **Umzug von Altsoftware** (SaaS oder Praxis-Box) | Die Praxis hat bereits § 302-Dateien mit derselben Praxis-IK an eine oder mehrere Datenannahmestellen übermittelt. |
| 2 | **Umzug SaaS → Praxis-Box** (On-Prem-Migration) | Die Datenbank wurde von SaaS auf die Box übertragen und es sollen Abrechnungen nahtlos auf der Box weiterlaufen. |
| 3 | **Nach Rücksicherung (`restore.sh`)** | Zwischen dem Zeitstempel der Sicherung und dem Ausfall wurden noch § 302-Dateien versendet. `restore.sh` gibt am Ende die gespeicherten Zählerzeilen und den Vorstell-Befehl aus. |
| 4 | **Erstmalige Inbetriebnahme auf bestehendem SaaS-Konto** | Vor Einführung von `datenaustausch_zaehler` wurden bereits echte/Erprobungs-Dateien an eine DAS geschickt. |

> **Wann NICHT nötig:** Bei einer komplett neuen Praxis-IK ohne frühere § 302-Einreichungen
> sowie bei reinen lokalen `test`-Läufen ohne Versand an eine DAS.

---

## 3. Voraussetzungen & Werte sauber zusammentragen

**Niemals schätzen.** Notieren Sie vor dem Datenbankaufruf für **jedes** bisher genutzte
Empfänger-IK (jede Datenannahmestelle, z. B. DAVASO, Optica, Bitmarck, Noventi):

| Wert | Bedeutung | Quelle |
|---|---|---|
| `<owner-uuid>` | UUID des Praxis-Inhabers | `praxura_setup.owner_user_id` (Box) bzw. `profiles.id` (`role = 'owner'`) |
| `<absender-ik>` | 9-stellige IK der Praxis (nur Ziffern) | Praxis-Stammdaten / letzter Begleitzettel |
| `<empfaenger-ik>` | 9-stellige IK der Datenannahmestelle (nur Ziffern) | Letzter Begleitzettel / Versandprotokoll / Altsoftware |
| `<letzte_referenz>` | **Zuletzt tatsächlich vergebene** Datenaustauschreferenz (ganze Zahl `>= 0`) | Versandprotokoll / Rückmeldung der DAS / Altsoftware-Export |
| `<letzte_transfernummer>` | **Zuletzt tatsächlich vergebene** Transfernummer (`0..999`) | Dateiname der letzten versendeten Nutzdatendatei / Versandprotokoll |

**Wichtig:** Eingetragen wird die **zuletzt vergebene** Nummer — nicht die nächste!
Beim nächsten Erzeugen vergibt Praxura automatisch `letzte_referenz + 1` und
`(letzte_transfernummer + 1) % 1000`.

---

## 4. Schritt-für-Schritt-Durchführung

### Schritt 1 — Aktuellen Stand prüfen (lesend)

1. **In der Oberfläche (Inhaber):**
   **Einstellungen → Abrechnung → „§ 302 Datenstand & Datenaustauschzähler“** öffnen.
   Dort werden alle vorhandenen Zählerzeilen des Mandanten schreibgeschützt angezeigt.
2. **Auf der Praxis-Box (SSH / WSL im Box-Ordner):**
   ```bash
   cd /opt/praxura/onprem
   DB_NAME="$(awk -F= '/^POSTGRES_DB=/{print $2; exit}' .env)"
   docker compose exec -T db psql -U supabase_admin -d "${DB_NAME:-postgres}" \
     -c "SELECT owner_id, absender_ik, empfaenger_ik, letzte_referenz, letzte_transfernummer, aktualisiert_am FROM public.datenaustausch_zaehler ORDER BY aktualisiert_am DESC;"
   ```
   Optional Inhaber-UUID auf der Box nachschlagen:
   ```bash
   docker compose exec -T db psql -U supabase_admin -d "${DB_NAME:-postgres}" \
     -tAc "SELECT owner_user_id FROM public.praxura_setup WHERE id = 1;"
   ```
3. **Auf SaaS (Supabase SQL-Editor, nur nach ausdrücklichem GO):**
   ```sql
   SELECT owner_id, absender_ik, empfaenger_ik, letzte_referenz, letzte_transfernummer, aktualisiert_am
   FROM public.datenaustausch_zaehler
   WHERE owner_id = '<owner-uuid>'::uuid
   ORDER BY aktualisiert_am DESC;
   ```

### Schritt 2 — Zähler je `(absender_ik, empfaenger_ik)` vorstellen

Die Funktion `public.datenaustausch_zaehler_vorstellen(...)` ist streng monoton:
- Existiert das Paar noch nicht, legt sie die Zeile mit den angegebenen Werten an.
- Existiert das Paar bereits, übernimmt sie `greatest(aktuell, neu)` — ein Zurücksetzen
  ist ausgeschlossen.
- `p_transfernummer` wird automatisch auf `[0, 999]` geklemmt.
- Aufruf ist für `PUBLIC`, `anon` und `authenticated` gesperrt; zulässig sind nur
  `supabase_admin` (Box-`psql`) oder `service_role` (SaaS SQL-Editor).

**Auf der Praxis-Box:**
```bash
cd /opt/praxura/onprem
DB_NAME="$(awk -F= '/^POSTGRES_DB=/{print $2; exit}' .env)"
docker compose exec -T db psql -U supabase_admin -d "${DB_NAME:-postgres}" -c \
  "SELECT public.datenaustausch_zaehler_vorstellen('<owner-uuid>'::uuid, '<absender-ik>', '<empfaenger-ik>', <letzte_referenz>, <letzte_transfernummer>);"
```

**Auf SaaS (Supabase SQL-Editor, nur nach GO):**
```sql
SELECT public.datenaustausch_zaehler_vorstellen(
  '<owner-uuid>'::uuid,
  '<absender-ik>',
  '<empfaenger-ik>',
  <letzte_referenz>,
  <letzte_transfernummer>
);
```

Bei mehreren Datenannahmestellen diesen Aufruf für jedes `(absender_ik, empfaenger_ik)`-Paar
einzeln wiederholen.

### Schritt 3 — Nachkontrolle (Pflicht vor dem ersten Versand)

1. `SELECT` aus Schritt 1 erneut ausführen und prüfen:
   - Stimmen `owner_id`, `absender_ik` (9 Ziffern) und `empfaenger_ik` (9 Ziffern) exakt?
   - Entsprechen `letzte_referenz` und `letzte_transfernummer` der zuletzt versendeten Datei?
2. Inhaber lädt **Einstellungen → Abrechnung** neu und bestätigt die sichtbare Zeile im
   Abschnitt **„§ 302 Datenstand & Datenaustauschzähler“**.
3. Erwarteten nächsten Wert kurz gedanklich gegenprüfen:
   - Nächste Datenaustauschreferenz = `letzte_referenz + 1`
   - Nächste Transfernummer = `(letzte_transfernummer + 1) % 1000`

---

## 5. Sonderfälle & Fehlerbilder

- **Transfernummer stand in der Altsoftware nahe 999 (Überlauf `999 → 0`):**
  Wenn die zuletzt versendete Transfernummer `999` war, `999` eintragen — der nächste
  Versand zählt über `(999 + 1) % 1000` sauber auf `0`. Stand der Zähler in Praxura
  zuvor bereits höher als die nach einem Rollover kleinere Nummer (z. B. Backup vor dem
  Rollover bei `998`, nach dem Rollover bei `002`), greift `greatest(...)` nicht rückwärts
  über `999` hinaus; in diesem seltenen Fall Support hinzuziehen, bevor die nächste Datei
  erzeugt wird.
- **Annahmestelle meldet „bereits eingereicht“ / doppelte Referenznummer:**
  1. Inhaber liest in **Einstellungen → Abrechnung → § 302 Datenstand & Datenaustauschzähler**
     den aktuellen Wert für `(absender_ik, empfaenger_ik)` ab und nennt ihn dem Support.
  2. Mit der letzten bestätigten Nummer der Annahmestelle abgleichen.
  3. Zähler gemäß Schritt 2 auf mindestens die höchste bei der DAS bekannte Nummer vorstellen.
  4. Abrechnungsdatei neu erzeugen (erhält die nächsthöhere Nummer).
- **Keine Patientendaten im Support-Ticket:** Für diesen gesamten Ablauf werden
  ausschließlich technische Werte (`owner_id`, IKs, Zählerstände) benötigt — keine
  Patientennamen, Rezepte oder DTA-Nutzdaten übermitteln.
