-- 0184_invoice_client_grenzen.sql — Browser legt keine Gegenbelege an und aendert den Gegenbeleg-Bezug nicht.
-- SaaS: angewandt 14.12.2026 (Management-API, Melih-GO; Ledger 20261214144310). Verifiziert: Funktion md5 = Datei, Trigger aktiv,
--      kein EXECUTE fuer anon/authenticated, Probe als authenticated (INSERT mit storno_von) → 42501 in zurueckgerollter Transaktion.
--
-- WAS: neue Triggerfunktion public.invoice_client_grenzen() + Trigger trg_invoice_client_grenzen (BEFORE INSERT OR UPDATE).
--      Nur Browser-Rollen (current_user authenticated/anon), sonst sofort RETURN:
--        INSERT mit storno_von            → 42501
--        UPDATE, das storno_von aendert    → 42501 (auch an Entwuerfen; invoice_festschreibung prueft das erst ab 'sent')
-- WARUM (Ops #419, Abschlussreview 0180 vom 13.12.2026, wissensbank/sitzungen/2026-12-13_ops419-b08-b10-phase1-abschluss-e6.md):
--      F1: Ein Browser-INSERT eines Entwurfs mit storno_von bekam in set_invoice_nummer eine INV-Nummer (Gegenbeleg-Zweig),
--          laesst sich aber nie festschreiben (rechnung_abschliessen/rechnung_zahlung_buchen lehnen Gegenbelege ab) →
--          verbrauchte Nummer fuer einen ewigen Entwurf. Seit 0179.
--      F3: Ein Browser-UPDATE setzte storno_von an einem Entwurf (gleicher Effekt wie F1, Entwurf nie abschliessbar).
--      Review-Befund „Entwurf → zuzahlung“ ist KEIN Fehler: invoice_festschreibung (0078/0179) lehnt jeden Wechsel zu
--      'zuzahlung' mit 23514 ab, fuer jede Rolle; im Test als Regression F2 belegt, hier bewusst nicht doppelt geregelt.
--      Gegenbelege entstehen nur ueber rechnung_stornieren (service_role-RPC, SECURITY DEFINER) und ZU-Belege nur ueber
--      api-backend/billing/zuzahlung/zu-beleg.js (service_role). Kein Browser-Code schreibt storno_von oder legt ZU an
--      (git grep origin/main 14.12.2026). Live-Bestand 14.12.: 0 Entwuerfe mit storno_von, 0 ZU ohne Nummer (db-ustasi).
--      current_user statt current_setting('role'): wie 0119 invoices_mandant_fest / invoice_festschreibung; in
--      SECURITY-DEFINER-RPCs ist current_user der Eigentuemer, die Server-Wege bleiben dadurch frei.
-- Expand-only (K4): keine Spalte, keine Policy, keine Signatur; :stable-Frontend nutzt keinen der gesperrten Wege.
-- Trigger-Reihenfolge (BEFORE, alphabetisch): trg_a_invoices_mandant_fest, trg_invoice_client_grenzen, trg_invoice_festschreibung,
--      trg_invoice_nummer — die Grenze sieht die Client-Werte, bevor set_invoice_nummer Nummern zieht.
-- ZAEHLER: fonksiyon +1, trigger +1, sonst +0.
-- Test: api-backend/db/tests/0184_invoice_client_grenzen.test.sql (bis 0183 rot, danach gruen).

CREATE OR REPLACE FUNCTION public.invoice_client_grenzen()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.storno_von IS NOT NULL THEN
      RAISE EXCEPTION 'invoices: Storno-Belege entstehen nur ueber „Stornieren“' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.storno_von IS DISTINCT FROM OLD.storno_von THEN
    RAISE EXCEPTION 'invoices: Storno-Bezug kann nicht geaendert werden' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
COMMENT ON FUNCTION public.invoice_client_grenzen() IS
  $$0184: Browser-Rollen legen keine Gegenbelege an und aendern storno_von nicht. Test: db/tests/0184_invoice_client_grenzen.test.sql.$$;
REVOKE ALL ON FUNCTION public.invoice_client_grenzen() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.invoice_client_grenzen() FROM anon;
REVOKE ALL ON FUNCTION public.invoice_client_grenzen() FROM authenticated;

CREATE TRIGGER trg_invoice_client_grenzen BEFORE INSERT OR UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoice_client_grenzen();
