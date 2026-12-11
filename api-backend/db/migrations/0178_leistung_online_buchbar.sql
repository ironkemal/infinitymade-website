-- 0178 — Leistung „online buchbar“ (Terminanfrage, Melih 10.12.2026, Vorschlag 2)
-- SaaS: angewandt 11.12.2026 (Management-API, Melih-GO; Ledger 20261211212842). Verifiziert: services.online_buchbar boolean NOT NULL DEFAULT true; 14 Abrechnungspositionen false, 257 true.
--
-- Die öffentliche Terminanfrage (/api/services/public, booking-request.html) zeigte jede
-- nicht interne Leistung, auch Abrechnungspositionen wie „Hausbesuchszuschlag“ oder
-- „Therapiebericht“, die niemand als Termin anfragt. `is_internal` passt dafür nicht:
-- es bedeutet „Praxis-intern“ (Kalender-Blocker) und nimmt die Leistung zusätzlich aus der
-- Therapeutenstatistik (api-backend/billing/statistik/therapeuten.js).
--
-- Neu: services.online_buchbar (Standard true). false = erscheint nicht in der öffentlichen
-- Auswahl und wird bei öffentlicher Anfrage/Buchung abgelehnt (public-guards.js
-- validateService). Im Dashboard schaltbar (Leistungsformular, module/leistung-beschreibung.js).
--
-- Einmalige Vorbelegung: vorhandene Leistungen, deren Name eindeutig eine
-- Abrechnungsposition ist (Zuschlag, Aufschlag, Therapiebericht, Wegegeld), starten mit
-- false. Die Praxis sieht das am Schalter und kann es zurückdrehen. Spätere Leistungen
-- bekommen den Standard true.
--
-- Rein additiv (onprem 11.12.2026: OK). Ältere Images kennen die Spalte nicht und
-- ignorieren sie; neue Images vertragen eine fehlende Spalte (42703-Ausweichweg,
-- `=== false`-Prüfung).

alter table public.services
  add column if not exists online_buchbar boolean not null default true;

comment on column public.services.online_buchbar is
  'false = nicht in der öffentlichen Terminanfrage (/api/services/public) und dort nicht anfragbar';

update public.services
   set online_buchbar = false
 where online_buchbar
   and title ~* '(zuschlag|aufschlag|therapiebericht|wegegeld)';
