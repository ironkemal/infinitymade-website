---
titel: Anamnese — Patient, Datum, Übersicht, Bogen
typ: sitzung
angelegt: 2026-11-30
tags: [sitzung, anamnese, kiosk, qa]
---

# Anamnese: Patient → Datum → Übersicht → Bogen

Ablauf, Prüfergebnisse und offene Punkte stehen in `fortschritte/2026-11-30.md`. Hier stehen nur die Entscheidungen, die man dem Code nicht ansieht.

- **Keine Nachträge vor dem gültigen Stand:** `anamnese_versionieren()` macht jeden INSERT gültig. Eine Datumslogik im Trigger wurde vorerst verworfen, weil sich dann ein zu spätes Datum nicht mehr berichtigen ließe. Eine Korrektur darf zurückdatieren, aber nicht vor die vorherige Aufnahme.
- **Vorlage:** Wünsche und Notizen werden übernommen (Abweichung von der Physio-Empfehlung), sonst verschwänden Schutzangaben aus dem gültigen Stand. Aktuelle Beschwerden bleiben leer.
- **Infektion:** in Übersicht und Vergleich nur neutral als „Hygiene"; Klartext erst unter „Alle Angaben".
- **Startansicht ohne Patientenliste** wegen des Blickschutzes am Empfang (legal-de).
- **Kiosk:** Praxiswerte kommen nur aus der gespeicherten Fassung, nie aus dem Entwurf. Abweichende interne Angaben verhindern deshalb die Übergabe.
- **Keine Browserwarnung beim Schließen:** Sie könnte nach Sitzungsende Patientendaten sichtbar halten.
