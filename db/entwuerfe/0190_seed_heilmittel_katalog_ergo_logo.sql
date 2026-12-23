-- Ergotherapie und Logopädie in heilmittel_katalog: search_heilmittel() fand für beide Bereiche nichts.
-- SaaS: ausstehend (Freigabe erforderlich, Stand 23.12.2026).
-- Übernahme nach dem GO, in einem Commit: live anwenden · diese Zeile auf „SaaS: angewandt TT.MM.JJJJ (Ledger …)“
-- ändern · Datei nach api-backend/db/migrations/ verschieben · in api-backend/db/erwartete-zaehler.json
-- bis_version auf "0190" setzen und _hinweis_0190 ergänzen (Zähler unverändert). Vorher hier lassen: der Test
-- O-129 in api-backend/db/migrate.test.js lässt dort nur angewandte oder box-only Migrationen zu.
-- ZAEHLER: unveraendert (reine Daten-UPSERT, public — migrations/README.md Kural 6)
--
-- Bis hierher schrieb sync_heilmittel_katalog.js nur Physio und Podologie. Die Heilmittelsuche einer
-- Ergo- oder Logo-Praxis blieb deshalb leer (onprem/REGISTER.md O-265).
--
-- Quelle: Vergütungsvereinbarungen nach § 125 Abs. 1 SGB V, Anlage 2, gültig ab 01.07.2026, über
-- api-backend/billing/codes/ergo_positions.js (40 Positionen) und logo_positions.js (19 Positionen).
-- Erzeugt von: node sync_heilmittel_katalog.js --sql --bereich=ergotherapie,logopaedie
--
-- X4405/X4406 (temporäre Schienen) stehen ohne Preis: der Vertrag nennt keinen Festpreis. Die Abrechnung
-- hält dort mit PREIS_NICHT_FESTGELEGT an. Berichte tragen zuzahlung_eur NULL = zuzahlungsfrei.
-- Physio- und Podologie-Zeilen werden nicht berührt.

INSERT INTO public.heilmittel_katalog (code, bereich, label, kuerzel, kategorie, diagnosegruppen, preis_eur, zuzahlung_eur, dauer, gueltig_ab, gueltig_bis, deprecated, ungueltig_ab, ersetzt_durch, max_pro_tag, max_pro_termin, notiz, gruppe, telemed, sort) VALUES
  ('X4002','ergotherapie','Analyse des ergotherapeutischen Bedarfs',NULL,'Diagnostik',NULL,'43.16','4.32',NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','0'),
  ('X4102','ergotherapie','Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)',NULL,'Einzeltherapie',NULL,'59.27','5.93','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','1'),
  ('X4122','ergotherapie','Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min, telemedizinisch)',NULL,'Einzeltherapie',NULL,'59.27','5.93','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','t','2'),
  ('X4103','ergotherapie','Sensomotorisch-perzeptive Behandlung: Einzelbehandlung (60 Min)',NULL,'Einzeltherapie',NULL,'79.03','7.9','60','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','3'),
  ('X4123','ergotherapie','Sensomotorisch-perzeptive Behandlung: Einzelbehandlung (60 Min, telemedizinisch)',NULL,'Einzeltherapie',NULL,'79.03','7.9','60','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','t','4'),
  ('X4104','ergotherapie','Ergoth. Hirnleistungstraining: Einzelbehandlung (45 Min)',NULL,'Einzeltherapie',NULL,'59.27','5.93','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','5'),
  ('X4124','ergotherapie','Ergoth. Hirnleistungstraining: Einzelbehandlung (45 Min, telemedizinisch)',NULL,'Einzeltherapie',NULL,'59.27','5.93','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','t','6'),
  ('X4105','ergotherapie','Psychisch-funktionelle Behandlung: Einzelbehandlung (75 Min)',NULL,'Einzeltherapie',NULL,'98.79','9.88','75','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','7'),
  ('X4125','ergotherapie','Psychisch-funktionelle Behandlung: Einzelbehandlung (75 Min, telemedizinisch)',NULL,'Einzeltherapie',NULL,'98.79','9.88','75','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','t','8'),
  ('X4107','ergotherapie','Motorisch-funktionelle Behandlung: Einzelbehandlung Integration (120 Min)',NULL,'Einzeltherapie',NULL,'158.05','15.81','120','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','9'),
  ('X4127','ergotherapie','Motorisch-funktionelle Behandlung: Einzelbehandlung Integration (120 Min, telemedizinisch)',NULL,'Einzeltherapie',NULL,'158.05','15.81','120','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','t','10'),
  ('X4108','ergotherapie','Sensomotorisch-perzeptive Behandlung: Einzelbehandlung Integration (120 Min)',NULL,'Einzeltherapie',NULL,'182.51','18.25','120','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','11'),
  ('X4128','ergotherapie','Sensomotorisch-perzeptive Behandlung: Einzelbehandlung Integration (120 Min, telemedizinisch)',NULL,'Einzeltherapie',NULL,'182.51','18.25','120','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','t','12'),
  ('X4109','ergotherapie','Psychisch-funktionelle Behandlung: Einzelbehandlung Integration (120 Min)',NULL,'Einzeltherapie',NULL,'158.05','15.81','120','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','13'),
  ('X4129','ergotherapie','Psychisch-funktionelle Behandlung: Einzelbehandlung Integration (120 Min, telemedizinisch)',NULL,'Einzeltherapie',NULL,'158.05','15.81','120','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','t','14'),
  ('X4112','ergotherapie','Ergoth. Hirnleistungstraining: Einzelbehandlung Integration (120 Min)',NULL,'Einzeltherapie',NULL,'158.05','15.81','120','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','15'),
  ('X4132','ergotherapie','Ergoth. Hirnleistungstraining: Einzelbehandlung Integration (120 Min, telemedizinisch)',NULL,'Einzeltherapie',NULL,'158.05','15.81','120','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','t','16'),
  ('X4205','ergotherapie','Motorisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) 45 Min',NULL,'Parallelbehandlung',NULL,'47.42','4.74','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','17'),
  ('X4225','ergotherapie','Motorisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) 45 Min (telemedizinisch)',NULL,'Parallelbehandlung',NULL,'47.42','4.74','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','18'),
  ('X4206','ergotherapie','Sensomotorisch-perzeptive Behandlung: Parallelbehandlung (2 Patienten) 60 Min',NULL,'Parallelbehandlung',NULL,'63.23','6.32','60','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','19'),
  ('X4226','ergotherapie','Sensomotorisch-perzeptive Behandlung: Parallelbehandlung (2 Patienten) 60 Min (telemedizinisch)',NULL,'Parallelbehandlung',NULL,'63.23','6.32','60','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','20'),
  ('X4207','ergotherapie','Ergoth. Hirnleistungstraining: Parallelbehandlung (2 Patienten) 45 Min',NULL,'Parallelbehandlung',NULL,'47.42','4.74','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','21'),
  ('X4227','ergotherapie','Ergoth. Hirnleistungstraining: Parallelbehandlung (2 Patienten) 45 Min (telemedizinisch)',NULL,'Parallelbehandlung',NULL,'47.42','4.74','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','22'),
  ('X4208','ergotherapie','Psychisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) 75 Min',NULL,'Parallelbehandlung',NULL,'79.03','7.9','75','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','23'),
  ('X4228','ergotherapie','Psychisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) 75 Min (telemedizinisch)',NULL,'Parallelbehandlung',NULL,'79.03','7.9','75','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','24'),
  ('X4209','ergotherapie','Motorisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 45 Min',NULL,'Gruppentherapie',NULL,'20.75','2.08','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','25'),
  ('X4229','ergotherapie','Motorisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 45 Min (telemedizinisch)',NULL,'Gruppentherapie',NULL,'20.75','2.08','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','26'),
  ('X4210','ergotherapie','Sensomotorisch-perzeptive Behandlung: Gruppenbehandlung (3-6 Patienten) 60 Min',NULL,'Gruppentherapie',NULL,'27.66','2.77','60','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','27'),
  ('X4230','ergotherapie','Sensomotorisch-perzeptive Behandlung: Gruppenbehandlung (3-6 Patienten) 60 Min (telemedizinisch)',NULL,'Gruppentherapie',NULL,'27.66','2.77','60','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','28'),
  ('X4211','ergotherapie','Ergoth. Hirnleistungstraining: Gruppenbehandlung (3-6 Patienten) 60 Min',NULL,'Gruppentherapie',NULL,'27.66','2.77','60','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','29'),
  ('X4231','ergotherapie','Ergoth. Hirnleistungstraining: Gruppenbehandlung (3-6 Patienten) 60 Min (telemedizinisch)',NULL,'Gruppentherapie',NULL,'27.66','2.77','60','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','30'),
  ('X4212','ergotherapie','Psychisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 105 Min',NULL,'Gruppentherapie',NULL,'48.41','4.84','105','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','31'),
  ('X4232','ergotherapie','Psychisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 105 Min (telemedizinisch)',NULL,'Gruppentherapie',NULL,'48.41','4.84','105','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','32'),
  ('X4301','ergotherapie','Thermische Anwendung (Wärme oder Kälte)',NULL,'Thermische Anwendung',NULL,'8.86','0.89',NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','33'),
  ('X4405','ergotherapie','Ergotherapeutische temporäre Schiene (ohne Kostenvoranschlag bis 400,00 €)',NULL,'Schiene',NULL,NULL,NULL,NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','34'),
  ('X4406','ergotherapie','Ergotherapeutische temporäre Schiene (nach Kostenvoranschlag ab 400,01 €)',NULL,'Schiene',NULL,NULL,NULL,NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','35'),
  ('X9702','ergotherapie','Übermittlungsgebühr für Mitteilung/Bericht an Verordnende',NULL,'Bericht',NULL,'1.25',NULL,NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','36'),
  ('X9932','ergotherapie','Mehraufwand Beratung zur Integration in das häusliche/soziale Umfeld',NULL,'Hausbesuch',NULL,'28.69','2.87',NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','37'),
  ('X9952','ergotherapie','Hausbesuch inkl. Wegegeld (Einsatzpauschale)',NULL,'Hausbesuch',NULL,'28.69','2.87',NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','38'),
  ('X9953','ergotherapie','Hausbesuch in sozialer Einrichtung/Gemeinschaft inkl. Wegegeld (Einsatzpauschale)',NULL,'Hausbesuch',NULL,'18.71','1.87',NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','39'),
  ('X3010','logopaedie','Erstdiagnostik (60 Min)',NULL,'Diagnostik',NULL,'120.86','12.09','60','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','0'),
  ('X3011','logopaedie','Bedarfsdiagnostik (30 Min)',NULL,'Diagnostik',NULL,'60.43','6.04','30','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','1'),
  ('X3102','logopaedie','Einzeltherapie 30 Min',NULL,'Einzeltherapie',NULL,'57.06','5.71','30','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','2'),
  ('X3122','logopaedie','Einzeltherapie 30 Min (telemedizinisch)',NULL,'Einzeltherapie',NULL,'57.06','5.71','30','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','t','3'),
  ('X3103','logopaedie','Einzeltherapie 45 Min',NULL,'Einzeltherapie',NULL,'76.06','7.61','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','4'),
  ('X3123','logopaedie','Einzeltherapie 45 Min (telemedizinisch)',NULL,'Einzeltherapie',NULL,'76.06','7.61','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','t','5'),
  ('X3104','logopaedie','Einzeltherapie 60 Min',NULL,'Einzeltherapie',NULL,'95.1','9.51','60','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','6'),
  ('X3124','logopaedie','Einzeltherapie 60 Min (telemedizinisch)',NULL,'Einzeltherapie',NULL,'95.1','9.51','60','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','t','7'),
  ('X3220','logopaedie','Gruppentherapie (2 Patienten) 45 Min',NULL,'Gruppentherapie',NULL,'68.45','6.85','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','8'),
  ('X3240','logopaedie','Gruppentherapie (2 Patienten) 45 Min (telemedizinisch)',NULL,'Gruppentherapie',NULL,'68.45','6.85','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','9'),
  ('X3223','logopaedie','Gruppentherapie (2 Patienten) 90 Min',NULL,'Gruppentherapie',NULL,'119.83','11.98','90','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','10'),
  ('X3243','logopaedie','Gruppentherapie (2 Patienten) 90 Min (telemedizinisch)',NULL,'Gruppentherapie',NULL,'119.83','11.98','90','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','11'),
  ('X3222','logopaedie','Gruppentherapie (3-5 Patienten) 45 Min',NULL,'Gruppentherapie',NULL,'34.24','3.42','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','12'),
  ('X3242','logopaedie','Gruppentherapie (3-5 Patienten) 45 Min (telemedizinisch)',NULL,'Gruppentherapie',NULL,'34.24','3.42','45','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','13'),
  ('X3224','logopaedie','Gruppentherapie (3-5 Patienten) 90 Min',NULL,'Gruppentherapie',NULL,'59.91','5.99','90','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','f','14'),
  ('X3244','logopaedie','Gruppentherapie (3-5 Patienten) 90 Min (telemedizinisch)',NULL,'Gruppentherapie',NULL,'59.91','5.99','90','2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'t','t','15'),
  ('X9901','logopaedie','Hausbesuch (Einsatzpauschale inkl. Wegegeld)',NULL,'Hausbesuch',NULL,'23.06','2.31',NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','16'),
  ('X3302','logopaedie','Bericht an verordnende Ärztin/Arzt (Anhang A)',NULL,'Bericht',NULL,'6.72',NULL,NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','17'),
  ('X3303','logopaedie','Bericht auf besondere Anforderung (Anhang C)',NULL,'Bericht',NULL,'120.86',NULL,NULL,'2026-07-01','9999-12-31','f',NULL,NULL,NULL,NULL,NULL,'f','f','18')
ON CONFLICT (bereich, code, gueltig_ab) DO UPDATE SET
  label=EXCLUDED.label, kuerzel=EXCLUDED.kuerzel, kategorie=EXCLUDED.kategorie, diagnosegruppen=EXCLUDED.diagnosegruppen, preis_eur=EXCLUDED.preis_eur, zuzahlung_eur=EXCLUDED.zuzahlung_eur, dauer=EXCLUDED.dauer, gueltig_bis=EXCLUDED.gueltig_bis, deprecated=EXCLUDED.deprecated, ungueltig_ab=EXCLUDED.ungueltig_ab, ersetzt_durch=EXCLUDED.ersetzt_durch, max_pro_tag=EXCLUDED.max_pro_tag, max_pro_termin=EXCLUDED.max_pro_termin, notiz=EXCLUDED.notiz, gruppe=EXCLUDED.gruppe, telemed=EXCLUDED.telemed, sort=EXCLUDED.sort;

DO $$ DECLARE e int; l int; BEGIN
  SELECT count(*) FILTER (WHERE bereich = 'ergotherapie'), count(*) FILTER (WHERE bereich = 'logopaedie')
    INTO e, l FROM public.heilmittel_katalog;
  IF e < 40 OR l < 19 THEN
    RAISE EXCEPTION 'seed heilmittel_katalog: Ergo % (erwartet >= 40), Logo % (erwartet >= 19)', e, l;
  END IF;
END $$;
