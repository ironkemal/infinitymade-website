---
titel: KI-Vorschau gepusht und offene Punkte (Stand 23.12.2026)
typ: sitzung
datum: 2026-12-23
tags: [sitzung, ki, mail-ki, offene-punkte, redesign]
---

# KI-Vorschau gepusht und offene Punkte (23.12.2026)

## Gepusht (GO Melih, 23.12.2026)

- `c298a827` KI-Vorschau als lesbarer Brief, Animation beim Senden.
- `01097903` Tab-Taste bleibt im KI-Dialog, Status und Knöpfe hängen nicht mehr.
- Einzelheiten: `fortschritte/2026-12-22.md`, Abschnitt „KI-Vorschau übersichtlicher“.

**Geprüft vor dem Push, lokal auf dem Stand von `origin/main`:** Frontend 3.789, Backend 3.096, Werkzeuge 854, Merkez 144 bestanden, 0 fehlgeschlagen; Typprüfung grün; `tools/browser-probe/mail-ki-b3-probe.mjs` grün (3 Breiten, hell und dunkel, erfundene Daten). **Nicht geprüft:** echte KI, angemeldet im Live-Konto, echte Box.

## Offen

1. **Seitenaufbau „Geteilt“, Phase 1–3:** lokal gebaut, nicht gepusht. Vorher entscheidet Melih: Dürfen die Statusfilter bei Verordnungen und Patienten wegfallen? Schrift Inter oder Praxura Sans? Danach Rebase und neuer Testlauf.
2. **„Annahme bestätigt“** (§ 302) soll nach dem Eingangsdatum fragen; der Server kann `eingangAm` schon.
3. **DATEV:** Angaben in der QA-Praxis speichern, Export ziehen, Datei dem Steuerberater zeigen. Zusatzfrage: Belegdatum ist heute der Buchungstag, nicht das Zahlungsdatum.
4. **Neuer Testserver:** Abnahme, Lizenz, Sperrtest, Sicherung und Wiederherstellung.
5. **Rollen Empfang und Therapeut** sowie echtes Handy (390 px) von Hand prüfen.
6. **Echte Testmail** über ein freigegebenes Postfach.
7. **Vorgabegruppe „Sekreter“** braucht einen deutschen Namen (neue Migration).
8. **Mit Kemal:** H4 Deckel der Zuzahlungspauschale (`wissensbank/gemeinsam/302-tp5/STAND-VERGLEICH_20261222.md`, Abschnitt 7); Kassendatei für Ergo und Logo ist noch nicht erzeugbar.

Zurückgestellt: „Ausfall melden“, Mail-Eingang, neue Einstellungsfelder. Die Karten im Ops-Dashboard wurden für diese Liste nicht abgeglichen.
