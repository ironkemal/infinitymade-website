# Auftrag: Export der §302-Abrechnungsdateien (Storage) — Entwurf 09.12.2026

Status: **geplant**, nichts gebaut. Anlass: Befund beim Nur-Lesen-Modus (0170, `55e9b3b9`).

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

## Offen
Ob die 30-Tage-Löschung bei vorhandenen §302-Abrechnungen verlängert werden muss (Rechtsfrage, `legal-de`). Melih: Ops-Eintrag nicht gewünscht.
