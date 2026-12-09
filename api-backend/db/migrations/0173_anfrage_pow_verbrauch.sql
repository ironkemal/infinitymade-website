-- 0173_anfrage_pow_verbrauch.sql — Rechenaufgabe vor öffentlicher Terminanfrage: verbrauchte Lösungen (Ops #394, S-06, 09.12.2026)
-- SaaS: angewandt 09.12.2026 (Management-API, Melih-GO; Ledger 20261209172225)
--
-- Warum: POST /api/booking-request/create verlangt seit #394 eine gelöste Rechenaufgabe (ALTCHA-Art, eigener Server,
-- Konsey 05.10.2026). Damit eine Lösung nur einmal zählt, merkt sich das Backend jede verbrauchte Aufgabe bis zu
-- ihrem Ablauf — clusterweit, deshalb in der Datenbank (die Box hat kein Redis, mehrere Node-Prozesse).
--
-- Was: eine Tabelle ohne Personenbezug (nur der SHA-256-Wert der Aufgabe und ihr Ablauf, keine IP, keine Praxis).
-- Schreiben und Lesen nur über die Service-Rolle (Route in api-backend/server.js). RLS an, mit Absicht ohne Policy
-- (wie kiosk_pins); dazu ausdrücklich keine Tabellenrechte für anon/authenticated, weil Supabase neuen Tabellen
-- per Default-Privileges Rechte gibt (guvenlik-Auflage 5).
-- Löschkonzept: Die Route löscht abgelaufene Zeilen bei jedem Einfügen mit (Ablauf höchstens 15 Minuten), kein Cron.
--
-- Kein Trigger nur_lesen_sperre: keine schreibende Policy (tools/check-nur-lesen-trigger.mjs).
-- ZAEHLER: public_tablo +1, index +2.

CREATE TABLE IF NOT EXISTS public.anfrage_pow_verbrauch (
  challenge text PRIMARY KEY CHECK (challenge ~ '^[0-9a-f]{64}$'),
  laeuft_ab timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS anfrage_pow_verbrauch_laeuft_ab_idx
  ON public.anfrage_pow_verbrauch (laeuft_ab);

ALTER TABLE public.anfrage_pow_verbrauch ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.anfrage_pow_verbrauch FROM PUBLIC;
REVOKE ALL ON public.anfrage_pow_verbrauch FROM anon;
REVOKE ALL ON public.anfrage_pow_verbrauch FROM authenticated;

COMMENT ON TABLE public.anfrage_pow_verbrauch IS
  'Verbrauchte Rechenaufgaben der öffentlichen Terminanfrage (Ops #394, S-06). Nur Service-Rolle; RLS ohne Policy mit Absicht. Abgelaufene Zeilen löscht die Route beim Einfügen.';
