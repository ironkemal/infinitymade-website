# Konsey — S-77: Auth-E-Mail beim Entfernen umschreiben?

Datum: 2026-12-07 · Stand origin/main `affcccf9` · Status: **B beschlossen — Melih akzeptiert das Restrisiko, 07.12.2026** (Register S-77 unter "Akzeptiert", Abnahmepunkt `onprem/RELEASE-STANDARD.md` §5.4a)
Sitzende: muhalif, deger-mi, fonksiyon-ustasi, guvenlik, onprem, db-ustasi (legal-de nicht geladen: kein Patientendatum, kein Drittlandfluss)

## Frage
`/team/mitarbeiter/:id/entfernen` bannt das Auth-Konto. Supabase GoTrue prüft den Bann vor dem Passwort und antwortet `400 user_banned`. Wer die E-Mail kennt, erfährt per direktem `/auth/v1/token`-Aufruf, dass sie zu einer entfernten Praxura-Person gehörte (S-77, Schwere niedrig). Die Oberfläche zeigt seit `affcccf9` dieselbe Meldung wie bei falschem Passwort.

Soll `/entfernen` zusätzlich die Auth-E-Mail auf einen Platzhalter umschreiben (Muster `dsgvo/loeschen.js:714-719`), mit `profiles.email` als Quelle für `/reaktivieren`?
- **A** Platzhalter. **B** Restrisiko akzeptieren. **C** andere Schicht (Access-Token-Hook statt Bann, Proxy, Einstellung).

## Stimmen
| Mitglied | Votum | Kern |
|---|---|---|
| muhalif | **B** (C später, nur gebündelt) | A hebt die Eindeutigkeit der E-Mail in Auth auf, ohne sie in `profiles` zu sichern → zwei Profile, Erstanmeldung scheitert still ("falsches Passwort"). C-Variante: Zufallspasswort + Sitzungen beenden + Access-Token-Hook bei `is_active=false` (läuft nach der Passwortprüfung → Orakel an der Wurzel weg, Duplikatprobleme entfallen) |
| deger-mi | **B jetzt**, A bei Auslöser | A 1,5–3 Tage, Identitätsschicht, Nutzen gering, kein Kundenbedarf belegt. Kleinste lohnende Variante ca. 1 Std. (Register + Box-Abnahme-Prüfpunkt) |
| guvenlik | **B**, kein Veto | Bann bleibt wirksam; A berührt keine Veto-Zone. Veto nur gegen Reaktivierung, die eine fremde Adresse übernimmt. Box praktisch null, SaaS wird nicht verkauft (K1) |
| onprem | **A** + 3 Auflagen, kein Veto | Nur Code (Image-Update), keine Migration/Env/Job; G1/G2/G3/G8 unberührt. Backfill nicht per SQL (Admin-API), stattdessen lazy über `bereits_entfernt`-Zweig |
| db-ustasi | **A+** | `profiles.email` als Quelle reicht, keine Spalte/Migration. Kein UPDATE-Trigger auf `auth.users` (nur INSERT, `SCHEMA-RLS.sql:39`) → `profiles.email` bleibt. Kein Unique auf `profiles.email` (Falle). Bedingungen siehe unten |
| fonksiyon-ustasi | Fakten | Keine Hilfsroutine (inline in `loeschen.js:714-719`), keine Gegenrichtung. Duplikatprüfung `:169-188` hängt nur am Auth-Fehler; `erstanmeldung` `:673-678` `maybeSingle` ohne `is_active`-Filter; `check-email.js:23` fragt `profiles.email`; `login.js:249` Passwort-vergessen über Auth-E-Mail; DSGVO-Export `export.js:201` zeigt dann den Platzhalter. **Kein Test für den Route-Handler `/entfernen`//`/reaktivieren`** (nur Client- und Aufräum-Helfer) |

## Beschlussvorschlag (Chairman)
**B jetzt: Restrisiko akzeptieren, A+ nicht bauen.** 3 : 2, kein Veto auf irgendeiner Seite.

Begründung: Der reale Gewinn ist klein (Austrittsinformation, kein PHI, keine Praxiszuordnung, kein Zugang; Box nur im Praxisnetz, SaaS wird nicht verkauft). A greift in die Identitäts- und Login-Schicht ein, hebt die E-Mail-Eindeutigkeit in Auth auf (zwei Profile, stiller Erstanmeldungsfehler, Übernahme-Falle bei `/reaktivieren`) und es gibt keinen Handler-Test als Sicherheitsnetz. Die Oberflächen-Lücke ist bereits zu (`affcccf9`).

## Ödün verilenler
- Direkter `/auth/v1/token`-Aufruf liefert weiter `user_banned` (Beschäftigungs-/Austrittsinformation zu einer E-Mail, SaaS).
- Bei sehr wenigen Kundenpraxen engt "war Praxura-Mitarbeiter:in" den Arbeitgeber stärker ein als bei vielen (muhalif). Ob das für `legal-de` relevant ist, ist offen.

## Uzlaşma
- Bann bleibt wirksam, keine Mandantengrenze berührt, G1/G2/G3/G8 unberührt.
- Backfill nie per SQL auf `auth.users`; wenn A kommt: lazy über erneutes `/entfernen`.
- `/reaktivieren` darf nie ein fremdes Konto übernehmen oder umbenennen (guvenlik-Veto-Grenze).

## Anlaşmazlık
A (onprem, db-ustasi: kleiner Code-Eingriff, behebbar mit Auflagen) gegen B (muhalif, deger-mi, guvenlik: Identitätsschicht, Nutzen klein, Folgefehler). Entscheidend: fehlende Handler-Tests und stiller Fehlermodus der Neuanlage.

## Kör noktalar
- `erstanmeldung` filtert nicht auf `is_active` (heute folgenlos, weil die E-Mail gesperrt bleibt; wird relevant, sobald die Adresse frei wird).
- `check-email.js` (Owner-Registrierung) hielte die Adresse nach A weiter für vergeben, Login/Passwort-vergessen kennen nur den Platzhalter.
- DSGVO-Export gäbe für die Auth-Adresse den Platzhalter aus.

## Nachtrag 07.12.2026 (Melih): Wechsel zwischen Standorten
Hinweis von Melih: Eine Person kann zwischen Standorten wechseln und sich dort hin und wieder aufhalten. Geprüft im Code (Stand `24b192dd`), Ergebnis: **ändert die Empfehlung B nicht**, liefert aber drei Fakten und einen Backlog-Punkt.

**Fakten**
- Ein Konto, ein Inhaber: `profiles.owner_id` ist je Mitarbeiter:in fest. Standorte hängen daran über `employee_business_assignments` (statisch: wo jemand überhaupt arbeiten darf, Rechtegruppe je Standort) und `employee_standort_plan` (Einsatzplan: an welchem Tag wo, Wochenmuster/Einzeltag, Zeitfenster). Wer "hin und wieder" an einem anderen Standort ist, bekommt dort eine Zuordnung oder Plan-Zeile. Es entsteht kein zweites Konto.
- Standortwechsel berührt `/entfernen` nicht. Einen Standort wegnehmen heißt Häkchen entfernen (`dashboard.js` ca. :9120ff., löscht nur die Zuordnung). `/entfernen` ist dagegen **praxisweit**: bannt das Konto, `is_active=false`, löscht den Einsatzplan **aller** Standorte des Inhabers (`standortplanAufraeumen`, `:361-380`). Zuordnungen bleiben stehen.
- Behandler-Zählung ist standortunabhängig: `(id = eff OR owner_id = eff)` (Migration 0147): wer an zwei Standorten arbeitet, zählt **einmal**. Die Standortgrenze ist getrennt (`max_standorte`).

**Folgen für S-77**
- Innerhalb eines Inhabers (mehrere Standorte derselben Praxis) ist die Frage A/B unverändert, kein Standort-Sonderfall: gebannt wird nur, wer die ganze Praxis verlässt.
- **Der relevante Fall ist ein Wechsel zwischen verschiedenen Inhabern** (zwei Praxen/Mandanten teilen sich eine Person, z. B. Honorarkraft oder Praxisgruppe mit mehreren Inhabern). Heute nicht möglich: ein Konto hat genau einen Inhaber, die E-Mail ist in Auth eindeutig und bleibt nach `/entfernen` gebannt/belegt → die zweite Praxis bekommt 409. Das ist Wiederöffnungs-Auslöser 1 (Praxiswechsel). Mit A+ wäre die Adresse nach dem Entfernen frei, aber als **neues** Konto (neue `user_id`), nicht als Übernahme des alten.
- Risiko im Alltag: Wer eine Person nur an **einem** Standort nicht mehr braucht, darf nicht "Entfernen" nehmen (Bann + Planverlust an allen Standorten), sondern das Standort-Häkchen. Das ist eine UI-Frage, kein Sicherheitsthema.

**Backlog (neu, unabhängig von A/B)**
- `/reaktivieren` stellt den gelöschten Einsatzplan nicht wieder her. Wer entfernt und später reaktiviert wird, verliert sein Wochenmuster (Mo A, Di B) still und fällt auf "alle zugeordneten Standorte, jeden Tag" zurück (`standort-plan.js` Regel). Mögliche Abhilfe: Hinweis in der Erfolgsmeldung oder Plan beim Entfernen nicht löschen (Frage an `db-ustasi`/`legal-de`, der Plan wurde absichtlich nach dem Austritt gelöscht).
- Offene Frage an Melih: Meint "Kunde" hier Mitarbeiter:innen/Inhaber mit mehreren Standorten (oben geprüft) oder Patient:innen, die mehrere Standorte besuchen? Patienten (`leads`) haben kein Auth-Konto und sind von S-77 nicht betroffen.

## Uygulama — B (erledigt 07.12.2026)
- [x] S-77 in `guvenlik/REGISTER.md` unter "Akzeptiert" eingetragen (Melih hat B ausdrücklich akzeptiert), mit Wieder-öffnen-Kriterien — K0
- [x] Prüfpunkt in die Box-Abnahme: `onprem/RELEASE-STANDARD.md` §5.4a + Verweis in Release-Schritt 7 (nicht als 15. Selbstcheck, weil die 14 an `install.sh` gebunden sind) — K1
- [ ] Optional (offen, nicht beauftragt) `legal-de` fragen, ob Austritt aus einer Praxura-Praxis bei wenigen Kunden ein relevantes Datum ist — K0

## Wieder öffnen, wenn (dann A+ oder C)
- Ein:e Mitarbeiter:in wechselt real die Praxis und läuft in den 409.
- SaaS geht an zahlende Kunden.
- Die Box bekommt Fernzugriff / GoTrue ist von außen erreichbar.
- Kunde, Datenschutzbeauftragte:r oder Pentest verlangt es; oder Login-Antworten liefern Praxisbezug.

## Vorbereitet für den Fall A+ (nicht bauen, nur Spezifikation)
Alles in **einem** Commit, kein Schema, kein SQL-Backfill:
1. `/entfernen`: im selben `updateUserById` Bann + `email = entfernt+<uid>@invalid.praxura`; `bereits_entfernt`-Zweig (`:475-480`) holt die Umschreibung für Altkonten nach.
2. `/reaktivieren` (`:815ff.`): `email: profiles.email` im selben `updateUserById` wie das Aufheben des Banns. Ist die Adresse inzwischen vergeben: eigener Code, **409**, Rückrollen auf gesperrt (Muster `:820-825`), nie ein fremdes Konto anfassen.
3. `erstanmeldung` (`:673-678`): zusätzlich `is_active = true`.
4. Platzhalter als gemeinsame Hilfsfunktion (auch `loeschen.js` nutzt sie).
5. Tests: Neuanlage nach Entfernen, Reaktivieren bei vergebener Adresse, Bann nach Umschreibung, Rückweg bei Fehler; erst Handler-Tests, dann Änderung.
6. Release-Hinweis: Rollback auf älteres Image stellt die E-Mail nicht zurück.
Alternative C (muhalif): Access-Token-Hook statt Bann, nur gebündelt mit anderer Auth-Arbeit (Migration + GoTrue-Konfiguration SaaS und Box).

## Backlog (nicht Teil des Beschlusses)
- ~~Handler-Tests für `/entfernen`/`/reaktivieren`~~ — **erledigt 07.12.2026:** `api-backend/routes/mitarbeiter-zugang-routen.test.js` (12 Tests, Supabase per `fetch`-Fake, Negativkontrolle). Damit wäre A+ ohne Blindflug umsetzbar.
- Gemeinsame Hilfsfunktion für Platzhalter-E-Mail statt Inline-Code in `loeschen.js`.
