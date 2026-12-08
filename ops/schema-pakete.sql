-- Ops-Dashboard (Projekt farkaejociddtgqkusvm), NICHT das Produktprojekt.
-- Paket je Kunde als geprueftes Feld statt Freitext (Plan: onprem/PLAN-OPS-PAKETE.md, Baustein B).
-- Additiv und idempotent: plan_label (Freitext) bleibt unveraendert, vorhandene Zeilen bekommen paket = NULL.
-- Rueckweg: alter table ops_customer_billing drop column if exists paket;
-- Anwenden nur mit ausdruecklichem GO: node ops/tools/exec-ops-sql.mjs ops/schema-pakete.sql
alter table ops_customer_billing
  add column if not exists paket text
    check (paket is null or paket in ('pilot','solo','praxis','team','individuell'));

comment on column ops_customer_billing.paket is
  'Verkauftes Paket (solo/praxis/team, individuell, pilot). Die Lizenz selbst haelt der Merkez; dieses Feld ist nur die Vertragssicht.';
