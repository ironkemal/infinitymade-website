-- 0181_kassenabrechnung_extern.sql — Ops #419, Restplan Schritt 4: Parallelbetrieb mit THEORG (oder anderem System)
-- SaaS: angewandt 14.12.2026 (MCP, Melih-GO; Ledger 20261214090550). Verifiziert: 4 Spalten, 2 CHECKs, 1 FK; alle drei Funktionen byte-gleich mit dieser Datei (md5), EXECUTE unveraendert nur service_role; Bestand auf Vorgabewerten. Die vier Rechtezeilen unter 5 kamen danach dazu (auf SaaS wirkungslos, dort nicht ausgefuehrt).
--
-- Melih 13.12.2026 (E3): Bei „Kassenabrechnung extern“ sind auch Testabrechnungen gesperrt.
-- Beraten 14.12.2026: gkv-302, guvenlik, onprem, fonksiyon-ustasi — kein Veto.
--
-- WAS:
--   1. profiles.kassenabrechnung_extern / profiles.zuzahlung_kasse: zwei Praxiseinstellungen beim INHABER.
--      Das Backend liest immer die Zeile des Inhabers und sperrt bei Lesefehler. Kein anon-Grant.
--   2. prescriptions.extern_abgerechnet_am/_von: „im anderen System abgerechnet“, nur ohne abrechnung_id und
--      Belegnummer (CHECK). Der CHECK laesst auch die §302-Verknuepfung einer markierten Verordnung scheitern.
--   3. pruefe_prescriptions_clientrechte() (Vollersatz): beide Extern-Spalten nur ueber das Backend, markierte
--      Verordnungen sind nicht loeschbar, kein neuer Kassiert-Vermerk bei externer Zuzahlungskasse.
--   4. prescriptions_festschreibung() (Vollersatz): markierte Verordnungen sind festgeschrieben.
--   5. pruefe_rechnung_zahlung_owner() (Vollersatz): keine Zahlung auf Zuzahlungsrechnungen bei externer Kasse
--      (der Browser darf rechnung_zahlungen direkt einfuegen).
-- Alte Programmstaende laufen weiter: Vorgaben = heutiges Verhalten.
-- ZAEHLER: keine neue Funktion, kein Trigger, kein Index -> neutral.

ALTER TABLE public.profiles
  ADD COLUMN kassenabrechnung_extern boolean NOT NULL DEFAULT false,
  ADD COLUMN zuzahlung_kasse text NOT NULL DEFAULT 'praxura'
    CONSTRAINT profiles_zuzahlung_kasse_check CHECK (zuzahlung_kasse IN ('praxura', 'extern'));
COMMENT ON COLUMN public.profiles.kassenabrechnung_extern IS 'Praxiseinstellung (nur Inhaberzeile zaehlt): Kassenabrechnung laeuft in einem anderen System (z. B. THEORG); Praxura erzeugt keine §302-Dateien, auch keine Testdateien.';
COMMENT ON COLUMN public.profiles.zuzahlung_kasse IS 'Praxiseinstellung (nur Inhaberzeile zaehlt): wo Zuzahlungen kassiert werden — praxura oder extern.';

ALTER TABLE public.prescriptions
  ADD COLUMN extern_abgerechnet_am date,
  ADD COLUMN extern_abgerechnet_von uuid
    CONSTRAINT prescriptions_extern_abgerechnet_von_fkey REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD CONSTRAINT prescriptions_extern_abgerechnet_check CHECK (
    (extern_abgerechnet_am IS NULL AND extern_abgerechnet_von IS NULL)
    OR (extern_abgerechnet_am IS NOT NULL AND abrechnung_id IS NULL AND belegnummer IS NULL));
COMMENT ON COLUMN public.prescriptions.extern_abgerechnet_am IS 'In einem anderen System (z. B. THEORG) mit der Kasse abgerechnet am. Setzt nur POST /api/billing/extern-abgerechnet (Inhaber); umkehrbar.';
COMMENT ON COLUMN public.prescriptions.extern_abgerechnet_von IS 'Wer die externe Abrechnung markiert hat.';

-- ── 3. Browserrechte ──
CREATE OR REPLACE FUNCTION public.pruefe_prescriptions_clientrechte()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_browser boolean := current_user IN ('authenticated', 'anon');
  v_alt_gesperrt boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.abrechnung_id IS NOT NULL OR OLD.belegnummer IS NOT NULL OR OLD.extern_abgerechnet_am IS NOT NULL
       OR (OLD.abrechnung_status IS NOT NULL AND OLD.abrechnung_status <> 'bereit') THEN
      RAISE EXCEPTION 'prescriptions: abgerechnete Verordnungen koennen nicht geloescht werden (GoBD)' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;
  IF NOT v_browser THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.abrechnung_id IS NOT NULL OR NEW.belegnummer IS NOT NULL OR NEW.absetzung_betrag IS NOT NULL
       OR NEW.absetzung_grund IS NOT NULL OR NEW.absetzung_am IS NOT NULL OR NEW.storno_grund IS NOT NULL
       OR NEW.storno_am IS NOT NULL OR NEW.zuzahlung_kassiert_eur IS NOT NULL
       OR NEW.extern_abgerechnet_am IS NOT NULL OR NEW.extern_abgerechnet_von IS NOT NULL
       OR NEW.status = 'billed'
       OR (NEW.abrechnung_status IS NOT NULL AND NEW.abrechnung_status <> 'bereit')
       OR NEW.bg_traeger_name IS NOT NULL OR NEW.bg_traeger_anschrift IS NOT NULL OR NEW.bg_unfalltag IS NOT NULL
       OR NEW.bg_aktenzeichen IS NOT NULL OR NEW.bg_kostenzusage_datum IS NOT NULL OR NEW.bg_kostenzusage_zeichen IS NOT NULL
       OR NEW.bg_einverstaendnis_am IS NOT NULL OR NEW.bg_einverstaendnis_version IS NOT NULL THEN
      RAISE EXCEPTION 'prescriptions: Abrechnungs- und BG-Felder nur ueber das Backend' USING ERRCODE = '42501';
    END IF;
    -- 0181: wie beim UPDATE unten, sonst kaeme der Kassiert-Vermerk ueber eine neue Verordnung herein (guvenlik 14.12.2026).
    IF NEW.zuzahlung_kassiert_am IS NOT NULL AND COALESCE(NEW.rezeptart, 'kassen') = 'kassen'
       AND COALESCE((SELECT p.zuzahlung_kasse FROM public.profiles p WHERE p.id = NEW.owner_id), 'extern') <> 'praxura' THEN
      RAISE EXCEPTION 'prescriptions: Zuzahlungen werden laut Praxiseinstellung im anderen System kassiert' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE durch den Browser
  IF NEW.abrechnung_id IS DISTINCT FROM OLD.abrechnung_id
     OR NEW.belegnummer IS DISTINCT FROM OLD.belegnummer
     OR NEW.absetzung_betrag IS DISTINCT FROM OLD.absetzung_betrag
     OR NEW.absetzung_grund IS DISTINCT FROM OLD.absetzung_grund
     OR NEW.absetzung_am IS DISTINCT FROM OLD.absetzung_am
     OR NEW.storno_grund IS DISTINCT FROM OLD.storno_grund
     OR NEW.storno_am IS DISTINCT FROM OLD.storno_am
     OR NEW.zuzahlung_kassiert_eur IS DISTINCT FROM OLD.zuzahlung_kassiert_eur
     OR NEW.extern_abgerechnet_am IS DISTINCT FROM OLD.extern_abgerechnet_am
     OR NEW.extern_abgerechnet_von IS DISTINCT FROM OLD.extern_abgerechnet_von
     OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
     OR NEW.business_id IS DISTINCT FROM OLD.business_id THEN
    RAISE EXCEPTION 'prescriptions: Abrechnungs-, Storno- und Mandantenfelder nur ueber das Backend' USING ERRCODE = '42501';
  END IF;
  -- 0181: Zuzahlung extern kassiert -> der Browser setzt keinen neuen Kassiert-Vermerk (Zuruecksetzen bleibt frei).
  -- Nicht lesbare Praxiseinstellung zaehlt als gesperrt.
  IF NEW.zuzahlung_kassiert_am IS NOT NULL AND NEW.zuzahlung_kassiert_am IS DISTINCT FROM OLD.zuzahlung_kassiert_am
     AND COALESCE(NEW.rezeptart, 'kassen') = 'kassen'
     AND COALESCE((SELECT p.zuzahlung_kasse FROM public.profiles p WHERE p.id = OLD.owner_id), 'extern') <> 'praxura' THEN
    RAISE EXCEPTION 'prescriptions: Zuzahlungen werden laut Praxiseinstellung im anderen System kassiert' USING ERRCODE = '42501';
  END IF;
  -- KHS M2: Verordnungsart und BG-Angaben (Rechnungsempfaenger) nur ueber das Backend, das die Sperre bei festgeschriebener Rechnung kennt.
  IF NEW.rezeptart IS DISTINCT FROM OLD.rezeptart
     OR NEW.bg_traeger_name IS DISTINCT FROM OLD.bg_traeger_name
     OR NEW.bg_traeger_anschrift IS DISTINCT FROM OLD.bg_traeger_anschrift
     OR NEW.bg_unfalltag IS DISTINCT FROM OLD.bg_unfalltag
     OR NEW.bg_aktenzeichen IS DISTINCT FROM OLD.bg_aktenzeichen
     OR NEW.bg_kostenzusage_datum IS DISTINCT FROM OLD.bg_kostenzusage_datum
     OR NEW.bg_kostenzusage_zeichen IS DISTINCT FROM OLD.bg_kostenzusage_zeichen
     OR NEW.bg_einverstaendnis_am IS DISTINCT FROM OLD.bg_einverstaendnis_am
     OR NEW.bg_einverstaendnis_version IS DISTINCT FROM OLD.bg_einverstaendnis_version THEN
    RAISE EXCEPTION 'prescriptions: Verordnungsart und BG-Angaben nur ueber das Backend' USING ERRCODE = '42501';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND (NEW.status = 'billed' OR OLD.status = 'billed') THEN
    RAISE EXCEPTION 'prescriptions: Status billed nur ueber das Backend' USING ERRCODE = '42501';
  END IF;
  IF NEW.abrechnung_status IS DISTINCT FROM OLD.abrechnung_status THEN
    v_alt_gesperrt := OLD.abrechnung_id IS NOT NULL OR OLD.belegnummer IS NOT NULL
      OR (OLD.abrechnung_status IS NOT NULL AND OLD.abrechnung_status <> 'bereit');
    IF v_alt_gesperrt
       OR (NEW.abrechnung_status IS NOT NULL AND NEW.abrechnung_status <> 'bereit') THEN
      RAISE EXCEPTION 'prescriptions: Abrechnungsstatus % -> % nur ueber das Backend', OLD.abrechnung_status, NEW.abrechnung_status USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $function$;

-- ── 4. Festschreibung ──
CREATE OR REPLACE FUNCTION public.prescriptions_festschreibung()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  -- 0181: auch im anderen System abgerechnete Verordnungen sind festgeschrieben, bis der Inhaber die Markierung zuruecknimmt.
  if old.belegnummer is null and old.extern_abgerechnet_am is null then
    return new;
  end if;

  if new.owner_id             is distinct from old.owner_id
  or new.business_id          is distinct from old.business_id
  or new.created_at           is distinct from old.created_at
  or new.belegnummer          is distinct from old.belegnummer
  or new.ausstellungsdatum    is distinct from old.ausstellungsdatum
  or new.diagnosegruppe       is distinct from old.diagnosegruppe
  or new.icd10                is distinct from old.icd10
  or new.icd10_2              is distinct from old.icd10_2
  or new.leitsymptomatik      is distinct from old.leitsymptomatik
  or new.pat_leitsymptomatik  is distinct from old.pat_leitsymptomatik
  or new.is_dringend          is distinct from old.is_dringend
  or new.hausbesuch           is distinct from old.hausbesuch
  or new.frequenz             is distinct from old.frequenz
  or new.rezeptart            is distinct from old.rezeptart
  or new.zuzahlung_befreit    is distinct from old.zuzahlung_befreit
  or new.zuzahlung_eur        is distinct from old.zuzahlung_eur
  or new.kostentraeger_ik     is distinct from old.kostentraeger_ik
  or new.arzt_id              is distinct from old.arzt_id
  or new.wagner_grad          is distinct from old.wagner_grad
  or new.nagel                is distinct from old.nagel
  or new.krankenkasse_ik      is distinct from old.krankenkasse_ik
  or new.behandlungsanlass    is distinct from old.behandlungsanlass
  or new.heilmittel           is distinct from old.heilmittel
  or new.heilmittel_position  is distinct from old.heilmittel_position
  or new.anzahl_einheiten     is distinct from old.anzahl_einheiten
  or new.doctor_lanr          is distinct from old.doctor_lanr
  or new.doctor_bsnr          is distinct from old.doctor_bsnr
  or new.rezept_typ           is distinct from old.rezept_typ
  or new.is_blanko            is distinct from old.is_blanko
  or new.is_lhb_bvb           is distinct from old.is_lhb_bvb
  or new.behandlungsbeginn    is distinct from old.behandlungsbeginn
  or new.gueltig_bis          is distinct from old.gueltig_bis
  -- 0089 (gkv-302, 27.10.2026): ergänzendes Heilmittel, Hausbesuch-Ort, Doppelbehandlung
  or new.ergaenzendes_heilmittel is distinct from old.ergaenzendes_heilmittel
  or new.ergaenzend_einheiten is distinct from old.ergaenzend_einheiten
  or new.vorrangig_einheiten  is distinct from old.vorrangig_einheiten
  or new.ergaenzend_position  is distinct from old.ergaenzend_position
  or new.hausbesuch_ort       is distinct from old.hausbesuch_ort
  or new.doppelbehandlung     is distinct from old.doppelbehandlung
  -- 0099 (Ops #202): mehrere Heilmittel je Verordnung
  or new.heilmittel_items     is distinct from old.heilmittel_items
  -- 0112: bestaetigte Entlassmanagement-Angaben
  or new.entlassmanagement    is distinct from old.entlassmanagement
  or new.entlassungsdatum     is distinct from old.entlassungsdatum
  then
    if old.belegnummer is null then
      raise exception 'Diese Verordnung ist als extern abgerechnet markiert. Zum Aendern zuerst die Markierung zuruecknehmen.';
    end if;
    raise exception 'Eingereichte Verordnung ist festgeschrieben (GoBD, §302 SGB V). Offen bleiben nur status/absetzung_*/storno_*/zuzahlung_kassiert_* und die Anonymisierung.';
  end if;

  if new.patient_name is not null and new.patient_name is distinct from old.patient_name then
    raise exception 'patient_name darf nur auf NULL gesetzt werden (Anonymisierung).';
  end if;
  if new.versichertennummer is not null and new.versichertennummer is distinct from old.versichertennummer then
    raise exception 'versichertennummer darf nur auf NULL gesetzt werden (Anonymisierung).';
  end if;
  if new.patient_id is not null and new.patient_id is distinct from old.patient_id then
    raise exception 'patient_id darf nur auf NULL gesetzt werden (Anonymisierung).';
  end if;

  new.updated_at := timezone('utc', now());
  return new;
end $function$;

-- ── 5. Zahlungen auf Zuzahlungsrechnungen ──
CREATE OR REPLACE FUNCTION public.pruefe_rechnung_zahlung_owner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_owner uuid;
  v_typ   text;
  v_rx    uuid;
BEGIN
  SELECT owner_id, invoice_type, COALESCE(prescription_id, verordnung_id) INTO v_owner, v_typ, v_rx
    FROM public.invoices WHERE id = NEW.invoice_id;
  IF v_owner IS NOT NULL AND v_owner <> NEW.owner_id THEN
    RAISE EXCEPTION 'Die Rechnung gehoert einem anderen Inhaber.'
      USING ERRCODE = '42501';
  END IF;
  -- 0181: Zuzahlungen kassiert laut Praxiseinstellung das andere System. Storno (Betrag < 0) bleibt moeglich,
  -- Privat-, Selbstzahler- und BG-Rechnungen sind nicht betroffen.
  IF NEW.art = 'zahlung' AND NEW.betrag_eur > 0
     AND COALESCE(v_typ, 'gkv') NOT IN ('privat', 'selbstzahler', 'bg')
     AND (v_typ = 'zuzahlung' OR v_rx IS NOT NULL)
     AND COALESCE((SELECT p.zuzahlung_kasse FROM public.profiles p WHERE p.id = NEW.owner_id), 'extern') <> 'praxura' THEN
    RAISE EXCEPTION 'Zuzahlungen werden laut Praxiseinstellung im anderen System kassiert. Es wurde nichts gebucht.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$function$;

-- Trigger-Funktion, nicht direkt aufrufbar. Die Baseline entzieht nur PUBLIC; auf einer Box koennen anon/authenticated
-- ueber die Vorgaberechte EXECUTE haben. Auf SaaS ohne Wirkung (Rechte dort schon entzogen, 14.12.2026 geprueft).
REVOKE EXECUTE ON FUNCTION public.pruefe_rechnung_zahlung_owner() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.pruefe_rechnung_zahlung_owner() FROM anon;
REVOKE EXECUTE ON FUNCTION public.pruefe_rechnung_zahlung_owner() FROM authenticated;
GRANT  EXECUTE ON FUNCTION public.pruefe_rechnung_zahlung_owner() TO service_role;

NOTIFY pgrst, 'reload schema';
