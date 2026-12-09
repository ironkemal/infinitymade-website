-- Podologie heilmittel_katalog an die Codedatei angleichen (Nagelspangen-System, d943d7ae).
-- SaaS: angewandt 09.12.2026 (Management-API, Melih-GO; Ledger 20261209184807). Verifiziert: Podologie-Diff Code↔Live danach leer; search_heilmittel('Spange', podologie, 2026-12-09) liefert nur 78520/78610.
--
-- d943d7ae (02.12.2026, „Nagelspangen-System nach Verordnungsdatum und Preis nach
-- Behandlungsdatum trennen") hat api-backend/billing/codes/podologie_positions.js
-- geändert, aber keine Seed-Migration mitgebracht (O-79). Live und Box stehen seitdem
-- auf dem Stand von 0012/0015: alte Nagelspangen-Codes 78210–78400 mit gueltig_bis
-- 2025-09-30, ungueltig_ab 2025-10-01, ersetzt_durch 78610; Notiz 78610 alt.
-- Codedatei heute: Zulässigkeit nach VERORDNUNGSdatum (vo_gueltig_bis 2025-09-30,
-- istPodologiePositionZulaessigFuerVerordnung), Preis nach Behandlungsdatum
-- (Fenster bis 2026-06-30 und ab 2026-07-01), kein ungueltig_ab/ersetzt_durch.
--
-- Wirkung (vorher gegen Live gediffed, 09.12.2026): 5× gueltig_bis 2025-09-30 →
-- 2026-06-30, 10× ungueltig_ab → NULL, 5× ersetzt_durch → NULL, 1× notiz (78610).
-- search_heilmittel() blendet die alten Codes weiter aus (deprecated = true).
-- Keine Runtime-Stelle liest ersetzt_durch/ungueltig_ab. Abrechnung liest die Codedatei.
-- Erzeugt mit `node sync_heilmittel_katalog.js --sql`, auf Podologie gefiltert (36 Zeilen).

INSERT INTO public.heilmittel_katalog (code, bereich, label, kuerzel, kategorie, diagnosegruppen, preis_eur, zuzahlung_eur, dauer, gueltig_ab, gueltig_bis, deprecated, ungueltig_ab, ersetzt_durch, max_pro_tag, max_pro_termin, notiz, gruppe, telemed, sort) VALUES
  ('78010','podologie','Podologische Behandlung (klein)',NULL,'Podologische Komplexbehandlung','{DF,NF,QF}','35.16','3.52','35','2025-07-01','2026-06-30','f',NULL,NULL,NULL,NULL,NULL,'f','f','0'),
  ('78020','podologie','Podologische Behandlung (groß)',NULL,'Podologische Komplexbehandlung','{DF,NF,QF}','50.55','5.06','50','2025-07-01','2026-06-30','f',NULL,NULL,NULL,NULL,NULL,'f','f','1'),
  ('78030','podologie','Podologische Befundung',NULL,NULL,'{DF,NF,QF}','3.47','0.35',NULL,'2025-07-01','2026-06-30','f',NULL,NULL,NULL,NULL,NULL,'f','f','2'),
  ('78040','podologie','Eingangsbefundung',NULL,NULL,'{DF,NF,QF}','22.48','2.25','20','2025-07-01','2026-06-30','f',NULL,NULL,NULL,NULL,'Einmalig bei Erstinanspruchnahme ab 01.11.2023 (Anlage 1a i.d.F. 17.06.2024, Teil 1 Nr. 2 u. Teil 2 Ziff. 4.1) — nicht je Verordnung. Nicht am selben Tag wie 78030; mit 78010/78020 am selben Tag erlaubt. Keine Behandlungseinheit i.S.d. HeilM-RL.','f','f','3'),
  ('78210','podologie','Anpassung Ross-Fraser-Spange (einteilig)',NULL,NULL,'{UI1,UI2}','99.04','9.9','90','2025-07-01','2026-06-30','t',NULL,NULL,NULL,NULL,NULL,'f','f','4'),
  ('78220','podologie','Fertigung Ross-Fraser-Spange (einteilig)',NULL,NULL,'{UI1,UI2}','54.24',NULL,'45','2025-07-01','2026-06-30','t',NULL,NULL,NULL,NULL,NULL,'f','f','5'),
  ('78230','podologie','Nachregulierung Ross-Fraser-Spange',NULL,NULL,'{UI1,UI2}','49.64','4.96','45','2025-07-01','2026-06-30','t',NULL,NULL,NULL,NULL,NULL,'f','f','6'),
  ('78300','podologie','Mehrteilige bilaterale Nagelkorrekturspange',NULL,NULL,'{UI1,UI2}','97.64','9.76','75','2025-07-01','2026-06-30','t',NULL,NULL,NULL,NULL,NULL,'f','f','7'),
  ('78400','podologie','Einteilige Kunststoff-/Metall-Nagelkorrekturspange',NULL,NULL,'{UI1,UI2}','53.89','5.39','45','2025-07-01','2026-06-30','t',NULL,NULL,NULL,NULL,NULL,'f','f','8'),
  ('78610','podologie','Nagelspangenbehandlung',NULL,NULL,'{UI1,UI2}','55.9','5.59','45','2025-10-01','2026-06-30','f',NULL,NULL,'2',NULL,'Gilt für Verordnungen ab 01.10.2025 (Vertrag § 3b). Darf 2x je Tag abgegeben werden.','f','f','9'),
  ('78620','podologie','Aufschlag für besonderen Aufwand',NULL,NULL,'{UI1,UI2}','16.86','1.69','+15','2025-10-01','2026-06-30','f',NULL,NULL,NULL,'2','Bei Kinder <14 J. oder Nagel Schweregrad UI2/UI3. Max 2x je Behandlungstermin.','f','f','10'),
  ('78100','podologie','Erstbefundung groß',NULL,NULL,'{UI1,UI2}','56','5.6','45','2025-07-01','2026-06-30','f',NULL,NULL,NULL,NULL,'1x pro Kalenderjahr. Gilt auch bei Wiedervorstellung. Nachtestung nach Heilung möglich.','f','f','11'),
  ('78110','podologie','Erstbefundung klein',NULL,NULL,'{UI1,UI2}','27.9','2.79','20','2025-07-01','2026-06-30','f',NULL,NULL,NULL,NULL,NULL,'f','f','12'),
  ('78510','podologie','Kontrolle Sitz- und Passgenauigkeit',NULL,NULL,'{UI1,UI2}','17.21','1.72','15','2025-07-01','2026-06-30','f',NULL,NULL,NULL,NULL,NULL,'f','f','13'),
  ('78520','podologie','Behandlungsabschluss / Entfernung Nagelkorrekturspange',NULL,NULL,'{UI1,UI2}','25.91','2.59','25','2025-07-01','2026-06-30','f',NULL,NULL,NULL,NULL,NULL,'f','f','14'),
  ('78530','podologie','Therapiebericht UI 2',NULL,NULL,'{UI2}','16.86',NULL,'15','2025-07-01','2026-06-30','f',NULL,NULL,NULL,NULL,NULL,'f','f','15'),
  ('79933','podologie','Hausbesuch (ärztl. verordnet), inkl. Wegegeld',NULL,NULL,'{DF,NF,QF,UI1,UI2}','23.61','2.36',NULL,'2025-07-01','2026-06-30','f',NULL,NULL,NULL,NULL,'Nur abrechenbar wenn Feld "Hausbesuch = Ja" auf Muster 13 angekreuzt.','f','f','16'),
  ('79934','podologie','Hausbesuch in soz. Einrichtung, inkl. Wegegeld',NULL,NULL,'{DF,NF,QF,UI1,UI2}','13.6','1.36',NULL,'2025-07-01','2026-06-30','f',NULL,NULL,NULL,NULL,'Nur abrechenbar wenn Feld "Hausbesuch = Ja" auf Muster 13 angekreuzt.','f','f','17'),
  ('78010','podologie','Podologische Behandlung (klein)',NULL,'Podologische Komplexbehandlung','{DF,NF,QF}','36.1','3.61','35','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','18'),
  ('78020','podologie','Podologische Behandlung (groß)',NULL,'Podologische Komplexbehandlung','{DF,NF,QF}','51.92','5.19','50','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','19'),
  ('78030','podologie','Podologische Befundung',NULL,NULL,'{DF,NF,QF}','3.57','0.36',NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','20'),
  ('78040','podologie','Eingangsbefundung',NULL,NULL,'{DF,NF,QF}','23.11','2.31','20','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,'Einmalig bei Erstinanspruchnahme ab 01.11.2023 (Anlage 1a i.d.F. 17.06.2024, Teil 1 Nr. 2 u. Teil 2 Ziff. 4.1) — nicht je Verordnung. Nicht am selben Tag wie 78030; mit 78010/78020 am selben Tag erlaubt. Keine Behandlungseinheit i.S.d. HeilM-RL.','f','f','21'),
  ('78210','podologie','Anpassung Ross-Fraser-Spange (einteilig)',NULL,NULL,'{UI1,UI2}','101.65','10.17','90','2026-07-01','9999-12-31','t',NULL,NULL,NULL,NULL,NULL,'f','f','22'),
  ('78220','podologie','Fertigung Ross-Fraser-Spange (einteilig)',NULL,NULL,'{UI1,UI2}','55.66',NULL,'45','2026-07-01','9999-12-31','t',NULL,NULL,NULL,NULL,NULL,'f','f','23'),
  ('78230','podologie','Nachregulierung Ross-Fraser-Spange',NULL,NULL,'{UI1,UI2}','50.95','5.1','45','2026-07-01','9999-12-31','t',NULL,NULL,NULL,NULL,NULL,'f','f','24'),
  ('78300','podologie','Mehrteilige bilaterale Nagelkorrekturspange',NULL,NULL,'{UI1,UI2}','99.9','9.99','75','2026-07-01','9999-12-31','t',NULL,NULL,NULL,NULL,NULL,'f','f','25'),
  ('78400','podologie','Einteilige Kunststoff-/Metall-Nagelkorrekturspange',NULL,NULL,'{UI1,UI2}','55.2','5.52','45','2026-07-01','9999-12-31','t',NULL,NULL,NULL,NULL,NULL,'f','f','26'),
  ('78610','podologie','Nagelspangenbehandlung',NULL,NULL,'{UI1,UI2}','57.2','5.72','45','2026-07-01','9999-12-31','f',NULL,NULL,'2',NULL,NULL,'f','f','27'),
  ('78620','podologie','Aufschlag für besonderen Aufwand',NULL,NULL,'{UI1,UI2}','17.33','1.73','+15','2026-07-01','9999-12-31','f',NULL,NULL,NULL,'2',NULL,'f','f','28'),
  ('78100','podologie','Erstbefundung groß',NULL,NULL,'{UI1,UI2}','57.52','5.75','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','29'),
  ('78110','podologie','Erstbefundung klein',NULL,NULL,'{UI1,UI2}','28.63','2.86','20','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','30'),
  ('78510','podologie','Kontrolle Sitz- und Passgenauigkeit',NULL,NULL,'{UI1,UI2}','17.64','1.76','15','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','31'),
  ('78520','podologie','Behandlungsabschluss / Entfernung Nagelkorrekturspange',NULL,NULL,'{UI1,UI2}','26.59','2.66','25','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','32'),
  ('78530','podologie','Therapiebericht UI 2',NULL,NULL,'{UI2}','17.33',NULL,'15','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','33'),
  ('79933','podologie','Hausbesuch (ärztl. verordnet), inkl. Wegegeld',NULL,NULL,'{DF,NF,QF,UI1,UI2}','25.54','2.55',NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','34'),
  ('79934','podologie','Hausbesuch in soz. Einrichtung, inkl. Wegegeld',NULL,NULL,'{DF,NF,QF,UI1,UI2}','16.66','1.67',NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','35')
ON CONFLICT (bereich, code, gueltig_ab) DO UPDATE SET
  label=EXCLUDED.label, kuerzel=EXCLUDED.kuerzel, kategorie=EXCLUDED.kategorie, diagnosegruppen=EXCLUDED.diagnosegruppen, preis_eur=EXCLUDED.preis_eur, zuzahlung_eur=EXCLUDED.zuzahlung_eur, dauer=EXCLUDED.dauer, gueltig_bis=EXCLUDED.gueltig_bis, deprecated=EXCLUDED.deprecated, ungueltig_ab=EXCLUDED.ungueltig_ab, ersetzt_durch=EXCLUDED.ersetzt_durch, max_pro_tag=EXCLUDED.max_pro_tag, max_pro_termin=EXCLUDED.max_pro_termin, notiz=EXCLUDED.notiz, gruppe=EXCLUDED.gruppe, telemed=EXCLUDED.telemed, sort=EXCLUDED.sort;
