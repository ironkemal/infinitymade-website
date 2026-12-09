# Auftrag: Export der §302-Abrechnungsdateien (Storage) — Entwurf 09.12.2026

Status: **gebaut und lokal getestet (09.12.2026), Live-Probe offen.** Route `GET /api/billing/abrechnungsdateien/export` (statt `/abrechnung/dateien-export`), Modul `api-backend/billing/api/artefakt-export.js`, `zip-store.js`, Knopf im Nur-Lesen-Banner. guvenlik: kein Veto; Fixes eingebaut (Client-Abbruch, Zeitlimit 3 min, Protokoll auch bei Fehler/Limit). Ratenlimit zählt je Worker (5/h, bei 2 Workern effektiv bis 10/h), in-memory. Offen: Live-Probe, `AVV.md:203` bereinigen. Anlass: Befund beim Nur-Lesen-Modus (0170, `55e9b3b9`).

## Problem
Der DSGVO-Sammelexport (`GET /api/dsgvo/export`, `api-backend/dsgvo/export.js`) liefert nur Tabellenzeilen (`abrechnung`, `abrechnung_zeile`, `abrechnung_artefakt_version` usw.: Köpfe, Pfade, Hashes). Die DTA-Dateien selbst liegen im Storage-Bucket `abrechnungen` und fehlen. Gekündigte Praxen (Nur-Lesen) können sie nur einzeln in der Abrechnung laden; die Löschung der Praxis ist 30 Tage nach Kündigung geplant. Für die 9-Monats-Frist (Korrektur/Nachforderung, § 18 Abs. 5) braucht die Praxis die Dateien.

## Ziel
Ein Download (ZIP) aller Abrechnungsdateien des eigenen Mandanten, vor allem für gekündigte Praxen, ohne Mandantengrenze zu lockern.

## Vorschlag
- Route `GET /api/billing/abrechnung/dateien-export` (Hauptzweck) oder Erweiterung des DSGVO-Exports; Entscheidung mit `guvenlik`/`onprem`. Neue Route nur in `api-backend/server.js` (G8), kein Vercel, kein CDN.
- Nur Inhaber:in (`nurInhaber`), Mandant aus `pruefeKontoZugang().tenantId`, nie aus Body/Query.
- Dateiliste aus der DB, nicht aus Storage-Listing: `abrechnung.storage_path`, `auftragsdatei_path`, `signed_storage_path`, `encrypted_storage_path` plus `abrechnung_artefakt_version.storage_path` je `owner_id`. Pfade gegen `owner_id/`-Präfix prüfen (Constraint `artefakt_pfad_owner` existiert).
- Streaming-ZIP (Abhängigkeit prüfen: aktuell keine ZIP-Bibliothek in `package.json`; Lizenz und Box-Paket beachten, K8), Größen-/Zeitlimit, Ratenlimit wie DSGVO-Export, `logAccess`.
- Im Nur-Lesen-Modus erlaubt (GET). Fehlende/fehlerhafte Datei: Eintrag in `FEHLER.txt` im ZIP, nie stillschweigend weglassen.
- Oberfläche: Button im Nur-Lesen-Banner (`module/nur-lesen.js`) und in der Abrechnungsübersicht; Text „Abrechnungsdateien herunterladen". Hinweis im Banner (Einzeldownload) danach anpassen.

## Pflichtprüfungen
`guvenlik` (Mandantengrenze, Pfad-Traversal, Ratenlimit), `legal-de` (Aufbewahrung/Löschfrist § 302, Art. 15 vs. Vertragsende, 30-Tage-Löschung), `gkv-302` (welche Artefakte für Nachforderung nötig: unsigniert/signiert/verschlüsselt, Auftragsdatei paarweise), `onprem` (Box: Route verhält sich gleich, ZIP-Bibliothek im Paket).

## Tests
Route-Test mit Fake-Storage: fremder Mandant → 403/leer, Pfad mit `..` abgelehnt, Mitarbeiter abgelehnt, gekündigte Praxis erlaubt, fehlende Datei → `FEHLER.txt`, Limit greift. Live-Probe mit QA-Konto.

## Entscheidung 09.12.2026 (Melih: „selber überlegen“)
Eigene Route (Abrechnungsroute), **nicht** im DSGVO-Sammelexport. Gründe: Der Sammelexport ist ein JSON mit Ratenlimit (3/h) und ohne Streaming; DTA-Dateien sind groß und binär. Zweck und Rechtsgrundlage unterscheiden sich (Art. 15 Auskunft vs. Nachforderung/Aufbewahrung § 302). Der Sammelexport verweist weiter auf die Pfade/Hashes; der Banner nennt den Dateidownload.

## Ergebnis legal-de 09.12.2026 (kein Veto, bedingt)
- Download an die Praxis ist Rückgabe nach Art. 28 Abs. 3 lit. g DSGVO, kein Drittempfang; `compliance/AVV.md:195,208` verspricht „vollständige Kopie vor Sperrung“, heute fehlt die DTA-Seite (Vertragslücke).
- Keine Verlängerung der 30 Tage nötig: Abrechnungsdateien sind Sperrbestand (8 J., § 147 AO); die Löschkette lässt den Bucket `abrechnungen` aus (`api-backend/dsgvo/loeschen.js:855`, „retained“). Bedingung: signierte `.p7m` bleiben ausgenommen — `guvenlik`/`db-ustasi` bestätigen.
- Korrektur: Podologie-Rahmenvertrag § 18 Abs. 5 = Ausschlussfrist für Forderungen der Praxis; Beanstandungen/Widerspruch mit „vollständigen rechnungsbegründenden Unterlagen“ = Abs. 11/12. Physio § 18 Abs. 10 (Fassung 04.04.2022, Aktualität nicht geprüft); Ergo/Logo nicht geprüft.
- Sicherung (Art. 32, § 203 StGB, abgeleitet): nur Inhaber:in, Mandant aus Sitzung, Pfadpräfix, `logAccess`, Ratenlimit, `Cache-Control: no-store`, keine dauerhaften Links, kein Mailversand, Zwischendateien sofort löschen; ZIP-Verschlüsselung nicht nötig (TLS). **`.enc.p7m` nicht ins ZIP** (nicht entschlüsselbar, nach Quittung gelöscht).
- Bedingungen: Banner weist auf den Download innerhalb der 30 Tage hin; spätere Herausgabe nur über Support; `AVV.md:203` („EDIFACT-Rohdateien 90 Tage nach DMRZ-Bestätigung") widerspricht S-31 und ist zu bereinigen.

## Ergebnis gkv-302 09.12.2026 (Anlage 1 TP5 V21 §7.2–7.4, Korrekturverfahren Nr. 4)
- **Pflicht:** `.dta` unsigniert (`abrechnung.storage_path`) + Zeilen `abrechnung_zeile` (daraus entstehen die URI-Ursprungswerte für VKZ 02/03/04/10).
- **Kann:** `.p7m` signiert (Nachweis des Gesendeten), Auftragsdatei (`.AUF`, **nur zusammen mit** der `.dta`), `abrechnung_artefakt_version`-Versionen, `zaa_fehler` als CSV. `begleitzettel_path`: im Auftrag bisher nicht erfasst, prüfen.
- **Nicht:** `.enc.p7m`.
- Rohe ZAA-Dateien liegen nicht im Bucket (nur `zaa_fehler`, Hash in `zaa_import`).
- **Dateinamen:** `ESOL0nnn` wiederholt sich (Transfernummer bis 999 je Empfänger-IK) → je Abrechnung ein Unterordner, darin `ab.dateiname` mit `.AUF` daneben.
- Nicht geprüft: 9-Monats-Frist § 18 Abs. 5 und Pflicht zur Aufbewahrung beider Fassungen in den Quellen.

## Design-Entscheidung (Claude, 09.12.2026): keine neue ZIP-Bibliothek
Ein kleiner Streaming-ZIP-Schreiber ohne Kompression („stored", ZIP32; CRC32 über `node:zlib` `crc32`) statt Abhängigkeit: keine Lizenz-/Box-Paketfrage, kein Supply-Chain-Risiko, DTA-Dateien sind klein. Grenzen: ≤ 4 GiB und ≤ 65 535 Einträge, darüber Abbruch mit klarer Meldung. Node-Version im Image vor dem Bau prüfen.

## Offen
Melih: Ops-Eintrag nicht gewünscht. Noch zu klären: `guvenlik` (Route-Design), `onprem` (Box-Verhalten). Danach Bau + Test + Live-Probe.
