# Zusatzstandorte über Ops freigeben

Plan vom 7. Dezember 2026. Fachprüfung mit Funktions-, Datenbank-, Sicherheits- und Produktagenten. Der SaaS-Ablauf ist lokal implementiert. Die Freigabe zur Produktion und die Live-Abnahme stehen aus.

## Aktueller Stand

Der Praxisinhaber von TEST-Physio QA konnte in der Live-Anwendung einen dritten Standort anlegen. Nach Bearbeitung und Neuladen zeigten die Standortliste und die Datenbank die geänderten Werte. Der neue Standort hatte keinen Buchungslink, keine Leistungsübernahme und keine Termine, Patientenakten, Verordnungen, Rechnungen, Leistungen oder Mitarbeiterzuordnungen. Der Anlagetrigger erzeugte zwei Standardgruppen. Nach Freigabe wurde der Teststandort endgültig gelöscht. Dashboard und lesende Live-Datenbankabfrage zeigten anschließend beide ursprünglichen Standorte, darunter genau einen Standardstandort. 29 lokale Lizenz-, Berechtigungs- und Cockpit-Tests bestanden.

Die live gelesene Datenbank hat RLS für `businesses` aktiviert. Die Anlage-Policy für angemeldete Benutzer prüft die Eigentümer-ID. Die Lizenzprüfung aus Migration 0149 greift bei vorhandenem Box-Lizenzstatus. Von 44 direkten Fremdschlüsseln auf Standorte nutzen 32 Löschkaskaden. [RLS-Katalog](../../db/SCHEMA-RLS.sql#L740), [Standortgrenze](../../api-backend/db/migrations/0149_standort_grenze.sql#L24)

In Ops gibt es bereits „Kunden 360°“ und die Anlage eines Erststandorts beim Provisionieren eines Testkontos. Die Namenssuche nach dem Physio-Testkonto ergab keinen Treffer. Vor einem Freigabetest braucht der Testmandant einen geprüften Kundenlink. Die derzeit breit bearbeitbare `tenant_id` darf erst nach Absicherung als Autorisierungsgrundlage dienen. [Provisionierung](../../api-backend/routes/cockpit-sales.js#L533), [Ops-Kundenrechte](../../ops/schema-cockpit.sql#L222)

## Freigabeablauf

1. In „Kunden 360°“ zeigt Ops verifizierten Mandanten, bestehende Standorte und gegebenenfalls das Vertragslimit. In der ersten Version darf die Rolle `founder` „Zusatzstandort anlegen“ auslösen. Erfasst werden Standortname, erforderliche Stammdaten, Bestätigung derselben Rechtsperson und ein Freigabegrund. Getrennte Rechtspersonen erhalten getrennte Mandanten.
2. Der Produktserver löst die geschützte Mandantenzuordnung selbst auf. Fehlende, veraltete oder widersprüchliche Zuordnungen stoppen die Anlage. Die Produktdatenbank prüft Mandant und Kapazität unter einer Sperre pro Mandant und speichert Standort und Audit-Eintrag in einer Transaktion. Eine eindeutige Freigabe-ID liefert bei Doppelklick oder Wiederholung denselben Standort. Ops zeigt Erfolg nach Bestätigung aus der Produktdatenbank. Die Auditspur enthält Akteur, Zeitpunkt, Grund und Ergebnis.
3. Beide Anlegeaktionen im Praxisdashboard durch den Hinweis „Zusatzstandorte werden von Praxura freigeschaltet“ ersetzen. Kunden wechseln Standorte und pflegen freigegebene Stammdaten. Die Datenbank schützt Eigentümer, Standardstandort und Freigabeinformationen. Den Erststandort über den bestehenden Onboarding-Ablauf mit einer eigenen, wiederholbaren Anlage absichern. Bei Zusatzstandorten Standardgruppen erzeugen und Mitarbeiter erst nach ausdrücklicher Zuordnung freischalten. [Gruppenzuordnung](../../db/SCHEMA-RLS.sql#L7724)
4. Endgültiges Löschen in der Praxisoberfläche durch Archivieren ersetzen. Vor der Archivierung einen anderen Standardstandort wählen und künftige Termine umplanen oder absagen. Archivierte Standorte aus öffentlicher Buchung und neuer Zuordnung nehmen. Für das Vertragslimit zählen aktive Standorte. Eine Reaktivierung braucht Freigabe und Platz im Kontingent. Bestehende Belege und Historie bleiben zugänglich. Der privilegierte Kontolöschpfad behält seine bestehenden Sperrbestandsprüfungen. [Kontolöschung](../../api-backend/dsgvo/loeschen.js#L678)

Ein Kontingent bleibt eine Vertragsobergrenze. Einzelanlage in Ops erfüllt das Kundeverbot und kostet pro Standort einen manuellen Schritt. Ein Antragsportal kann später anhand des tatsächlichen Aufwands bewertet werden.

## Umsetzung und Abnahme

| Schritt | Abnahme |
|---|---|
| 1. Ops-Zuordnung und Rolle absichern | Unberechtigte Rollen, fehlende Verknüpfungen und falscher Mandant werden abgewiesen. |
| 2. Produktanlage und Datenbankregeln zusammen liefern | Praxisinhaber und Mitarbeiter können keinen Zusatzstandort anlegen. Onboarding ergibt genau einen Erststandort. Wiederholte Freigaben erzeugen genau einen Standort und einen Audit-Eintrag. Ein abgebrochener Schreibvorgang hinterlässt keinen Teilstand. |
| 3. Dashboard und Archivierung | Freigegebener Standort ist im Wechsel sichtbar und bleibt nach Änderung und Neuladen korrekt. Standardstandort bleibt geschützt. Archivierte Standorte nehmen keine neuen Buchungen an. Bestehende Belege und Historie bleiben erreichbar. |
| 4. SaaS live abnehmen | Im Physio-Testkonto einmal von Ops aus anlegen, im Dashboard bearbeiten und umschalten, Archivierung testen und Audit sowie Datenbestand prüfen. Vor Umsetzungsschritt mit einem isolierten Datenbanktest Parallelität und Rollen abdecken. |
| 5. Box separat prüfen | Eine konkrete boxgebundene Einzelfreigabe über die bestehende signierte Lizenzkette prüfen. `max_standorte` bleibt die Obergrenze. Standortstammdaten bleiben auf der Box. Bei Offlinebetrieb bleibt der Bestand nutzbar. |

Bei einer Störung lassen sich neue Ops-Freigaben pausieren. Die Datenbanksperre bleibt wirksam und bestehende Standorte bleiben nutzbar.

Für die SaaS-Freigabe sind grob zwei bis vier Umsetzungstage inklusive lokaler Tests veranschlagt. Bei verfügbarer und verifizierter Mandantenzuordnung sind etwa 30 Minuten für die Live-Abnahme eingeplant. Archivierung, Merkez und Box separat schätzen und abnehmen. [Box-Lizenzvertrag](../../api-backend/merkez-istemci/LIZENZ-VERTRAG.md#L58)

## Lokal umgesetzter Ablauf

- **Ops → Praxen → Praxis öffnen → Standorte.** Die Betreiber-Rolle `founder` legt den Zusatzstandort mit Name, Grund und Bestätigung derselben Rechtsperson an. Grundlage ist die direkt aus der Produktdatenbank geladene Praxis-ID. Das Feld „Mehrere Standorte“ unter „Ausnahme“ erlaubt lediglich die tarifliche Nutzung. Die Einzelanlage erfolgt danach im Standortbereich.
- **Praxisdashboard.** Inhaberinnen und Inhaber pflegen aktive Standorte und wechseln zwischen ihnen. Bei einer neuen Praxis ist die Erststandort-Anlage verfügbar. Archivierte Standorte bleiben für die Historie sichtbar. Der Hauptstandort bleibt aktiv, bis ein eigener Prozess zum Hauptstandort-Wechsel vorliegt.
- **Archivierung.** Ops kann einen Zusatzstandort ohne offene standortgebundene Termine oder Anfragen archivieren und bei gültigem Tarif wieder aktivieren. Der öffentliche Link ist im Archiv ausgeblendet und behält seine Kennung. Leistungen des archivierten Standorts erscheinen nicht in der öffentlichen Auswahl. Bei Konflikten bleibt auch die Patientenerfassung der Terminanfrage ohne Teilstand. Anfragen ohne Standortbezug bleiben bei der Praxis.
- **Produktivsetzung.** Nach ausdrücklicher Freigabe zuerst die additive Migration in SaaS anwenden und die Schema-Dokumente aus dem Live-Katalog erzeugen. Danach Standards und Prüfsummen abgleichen, Commit und Push. Die SaaS-Konfiguration nach Nachweis des Frontend- und Backend-Deployments aktivieren und im Physio-Testkonto Gründerrolle, Erststandort, Kundensperre, Zusatzanlage, Bearbeiten, Wechseln, Archivierung, Wiederaktivierung und Audit prüfen. Den eigens erzeugten Teststandort zum Abschluss archivieren. Der Betriebsnachweis für den Box-Lizenzablauf bleibt separat.

Die lokale PostgreSQL-Vollkette nutzte ausschließlich synthetische Daten. Geprüft wurden insbesondere gleichzeitige Anfragen für dieselbe Freigabe, Archivierung in beiden Reihenfolgen mit einer konkurrierenden Buchung, parallele Erststandort-Anlage und Rollback bei Audit- oder Archivkonflikten. Die Migration `0153_standort_ops_freigabe.sql` und der gleichnamige SQL-Test liegen vor dem Release lokal vor.
