# Bauplan: Vertretung und Azubi (O-33 Punkt 4, onprem O-280)

Stand 09.12.2026: **geplant, nicht gebaut.** Entscheidung Kemal 07.12.2026, Prüfung `onprem` 09.12.2026.

## Regeln
- Vertretung: Praxis schaltet unter „Paket & Abo“ selbst frei, +1 Behandler:in für 14 Tage, höchstens 2-mal je Kalenderjahr, ohne Merkez. Nur Box.
- Azubi/Praktikant:in: eigenes Merkmal, zählt höchstens 90 Tage je Konto nicht, nur ein Konto gleichzeitig, danach zählt es normal. Darf Termine tragen.
- Gesperrt wird nur Hinzufügen. Daten, Lesen, Export nie.

## Entwurf (Migration 0176, nur Spalten hinzufügen)
1. `box_lizenz_status.uhr_stand`: `lizenz.js` schreibt stündlich den Hochwasserstand aus `zeit.json`. Trigger rechnen nur mit `GREATEST(now(), uhr_stand)`.
2. Vertretung ist ein **Platz**, kein Konto: `vertretung_bis` an der Lizenzzeile, Grenze = `max_behandler + 1` solange gültig.
3. Das in dieser Zeit angelegte Konto wird markiert. Nach Ablauf bekommt es keine **neuen** Termine, solange die Praxis über der Grenze ist (Trigger aus 0148). Bestehende Termine bleiben.
4. Zähler (Vertretungen je Jahr, Azubi-Beginn je Konto) in der DB **und** neben `zeit.json`; es gilt der höhere Wert.
5. **Eine** Zählfunktion in der DB für Trigger, `mitarbeiter_zuordnen` und `lib/praxis-nutzung.js`.
6. Neue Spalten an `profiles` gegen direktes Schreiben durch Nutzer sperren (wie bei `ist_behandler`, 0145). Mit Test.
7. Vorläufige Grenze (`merkez-istemci/lizenz.js`) zählt Azubis nicht mit.
8. SaaS: keine Lizenzzeile, Trigger greifen nicht; Knöpfe dort ausblenden.

## Mitzuziehen
- `api-backend/merkez-istemci/LIZENZ-VERTRAG.md` (Abschnitt „Fairness-Fälle“ sagt noch „kein Box-Code“ und „Azubi = keine Behandlung“).
- `:stable` kennt die Ausnahme nicht: Anzeige kann dort „über der Grenze“ zeigen, obwohl die DB zulässt.
- `db/SCHEMA*.sql`, `db/REGISTER.md`, `erwartete-zaehler.json`; Commit erst nach Live-Anwendung (GO).
