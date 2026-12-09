-- ============================================================================
--  Praxura Cockpit — Löschfrist für Support-Tickets (DSGVO-Audit B-09, 09.12.2026)
--
--  ⚠️ AUSSCHLIESSLICH im separaten Ops-Supabase-Projekt `farkaejociddtgqkusvm`
--     (`praxura-ops`) ausführen! NIEMALS im Produkt-Projekt ausführen und nie nach
--     `api-backend/db/migrations/` kopieren (onprem O-274: pg_cron nur hier, das Produkt
--     nutzt für Zeitjobs den Prozess-Timer, Muster O-22).
--  Voraussetzung: `ops/schema-tickets.sql` ist aktiv.
--  Idempotent: mehrfaches Ausführen ist sicher.
--
--  Frist (legal-de 09.12.2026, compliance/legal-reviews/2026-12-08-dse-b04.md):
--  Tickets werden drei Jahre nach Ende des Kalenderjahres gelöscht, in dem sie
--  abgeschlossen oder zuletzt bearbeitet wurden (§§ 195, 199 BGB). Stichtag ist
--  die letzte Aktivität: der späteste Wert aus resolved_at, updated_at,
--  created_at und der letzten Nachricht (updated_at läuft bei neuen Nachrichten
--  nicht mit). Das gilt auch für offene, seitdem unbearbeitete Tickets.
--  Nachrichten hängen per ON DELETE CASCADE am Ticket.
--  Laufender Rechtsstreit: das Ticket vorher exportieren (Runbook), keine Sperre.
--  Ein Planwechsel aus einer Anfrage gehört in Buchhaltung/Stripe, nicht ins Ticket.
-- ============================================================================

BEGIN;

create extension if not exists pg_cron;

create or replace function public.ops_tickets_fristloeschung()
  returns integer
  language plpgsql
  security definer
  set search_path to ''
as $function$
declare
  v_anzahl integer;
begin
  with stichtag as (
    select t.id,
           greatest(t.created_at, t.updated_at, coalesce(t.resolved_at, t.created_at),
                    coalesce((select max(m.created_at) from public.ops_ticket_messages m
                               where m.ticket_id = t.id), t.created_at)) as letzte_aktivitaet
      from public.ops_tickets t
  ), weg as (
    delete from public.ops_tickets t
     using stichtag s
     where s.id = t.id
       and date_trunc('year', s.letzte_aktivitaet) + interval '4 years' <= now()
    returning t.id
  )
  select count(*) into v_anzahl from weg;
  return v_anzahl;
end;
$function$;

comment on function public.ops_tickets_fristloeschung() is
  'DSGVO-Audit B-09: loescht Support-Tickets 3 Jahre nach Ende des Kalenderjahres der letzten Aktivitaet (§§ 195, 199 BGB). Taeglich per pg_cron.';

revoke all on function public.ops_tickets_fristloeschung() from public;
revoke all on function public.ops_tickets_fristloeschung() from anon;
revoke all on function public.ops_tickets_fristloeschung() from authenticated;

-- Täglich 03:17 UTC. cron.schedule mit Namen ersetzt einen vorhandenen Job gleichen Namens.
select cron.schedule('ops-tickets-fristloeschung', '17 3 * * *',
                     'select public.ops_tickets_fristloeschung()');

COMMIT;
