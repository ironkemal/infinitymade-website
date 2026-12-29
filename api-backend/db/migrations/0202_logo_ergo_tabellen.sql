-- 0202_logo_ergo_tabellen.sql — Schemarunde SRa: Ablagen für Logopädie und Ergotherapie
-- SaaS: angewandt 29.12.2026 (Ledger 20261229201656)
--
-- WAS: zwei Tabellen (Diagnostik ohne Einheit, Unterbrechungsgründe) und neue, leere Spalten.
-- NOTIZEN: stehen nur in behandlungsnotizen (0190), auch die zur Diagnostik (über booking_id). Hier keine zweite Ablage.
-- WIRKUNG: keine. Clients dürfen die neuen Tabellen nur lesen; zwei Prüfregeln halten die neuen Spalten leer.
--   Beides öffnet erst sitzungsfunktionen, zusammen mit den Schutz-Triggern. So gibt es kein Zeitfenster ohne Schutz.
-- Alte Programmstände laufen weiter: nur neue Tabellen und Spalten, keine Pflichtspalte, kein Vorgabewert.
-- Im selben Commit: db/REGISTER.md, api-backend/dsgvo/klassifikation.js, KATEGORIE_TABELLEN in loeschen.js, Dump.
-- ZAEHLER: +2 Tabellen, +2 Policies, +2 Trigger, +7 Indizes (gemessen)

-- ── 1. Diagnostik ohne Verbrauch einer Einheit ──
CREATE TABLE public.prescription_diagnostik (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  prescription_id uuid NOT NULL,
  booking_id uuid,
  art text NOT NULL,
  status text DEFAULT 'planned'::text NOT NULL,
  done_at timestamp with time zone,
  created_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT prescription_diagnostik_pkey PRIMARY KEY (id),
  CONSTRAINT prescription_diagnostik_prescription_id_fkey FOREIGN KEY (prescription_id) REFERENCES public.prescriptions(id) ON DELETE CASCADE,
  CONSTRAINT prescription_diagnostik_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL,
  CONSTRAINT prescription_diagnostik_art_check CHECK (art IN ('erst', 'bedarf', 'analyse')),
  CONSTRAINT prescription_diagnostik_status_check CHECK (status IN ('planned', 'done', 'cancelled')),
  CONSTRAINT prescription_diagnostik_done_at_check CHECK ((status = 'done') = (done_at IS NOT NULL))
);
ALTER TABLE public.prescription_diagnostik OWNER TO postgres;
COMMENT ON TABLE public.prescription_diagnostik IS
  'Diagnostik/Analyse zu einer Verordnung, die KEINE verordnete Einheit verbraucht (Logo 33010/33011, Ergo 54002/54003). Eigene Tabelle, weil jede done-Zeile in prescription_sessions als Einheit zählt. Der Befundtext steht in behandlungsnotizen (booking_id).';
COMMENT ON COLUMN public.prescription_diagnostik.art IS 'erst | bedarf (nur therapie_bereich stimme) | analyse (nur ergo). Die Positionsnummer leitet das Backend ab, sie steht nicht hier.';
COMMENT ON COLUMN public.prescription_diagnostik.done_at IS 'Leistungsdatum = Terminbeginn. Zählt als Behandlungsbeginn der Verordnung, nicht als Einheit.';
CREATE INDEX prescription_diagnostik_prescription_idx ON public.prescription_diagnostik USING btree (prescription_id);
CREATE UNIQUE INDEX uniq_prescription_diagnostik_einmal ON public.prescription_diagnostik USING btree (prescription_id, art)
  WHERE art IN ('erst', 'analyse') AND status <> 'cancelled';
CREATE UNIQUE INDEX uniq_prescription_diagnostik_termin ON public.prescription_diagnostik USING btree (booking_id)
  WHERE booking_id IS NOT NULL AND status <> 'cancelled';

ALTER TABLE public.prescription_diagnostik ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.prescription_diagnostik FROM anon, authenticated;
GRANT SELECT ON TABLE public.prescription_diagnostik TO authenticated;   -- Schreiben erst ab sitzungsfunktionen
GRANT ALL ON TABLE public.prescription_diagnostik TO service_role;
-- Gleicher Kreis wie prescription_sessions_via_prescription: Inhaber und Team derselben Praxis.
CREATE POLICY prescription_diagnostik_via_prescription ON public.prescription_diagnostik
  AS PERMISSIVE FOR ALL TO authenticated
  USING (prescription_id IN (SELECT rx.id FROM public.prescriptions rx
    WHERE rx.owner_id = auth.uid() OR auth.uid() IN (SELECT p.id FROM public.profiles p WHERE p.owner_id = rx.owner_id)))
  WITH CHECK (prescription_id IN (SELECT rx.id FROM public.prescriptions rx
    WHERE rx.owner_id = auth.uid() OR auth.uid() IN (SELECT p.id FROM public.profiles p WHERE p.owner_id = rx.owner_id)));
CREATE TRIGGER nur_lesen_sperre BEFORE INSERT OR DELETE OR UPDATE ON public.prescription_diagnostik
  FOR EACH STATEMENT EXECUTE FUNCTION public.nur_lesen_sperre();

-- ── 2. Unterbrechungsgründe ──
CREATE TABLE public.prescription_unterbrechungen (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  prescription_id uuid NOT NULL,
  von date NOT NULL,
  bis date NOT NULL,
  grund text NOT NULL,
  dokumentiert_von uuid,
  dokumentiert_am timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT prescription_unterbrechungen_pkey PRIMARY KEY (id),
  CONSTRAINT prescription_unterbrechungen_prescription_id_fkey FOREIGN KEY (prescription_id) REFERENCES public.prescriptions(id) ON DELETE CASCADE,
  CONSTRAINT prescription_unterbrechungen_von_key UNIQUE (prescription_id, von),
  CONSTRAINT prescription_unterbrechungen_zeitraum_check CHECK (bis > von),
  CONSTRAINT prescription_unterbrechungen_grund_check CHECK (grund IN ('T', 'K', 'F', 'U'))
);
ALTER TABLE public.prescription_unterbrechungen OWNER TO postgres;
COMMENT ON TABLE public.prescription_unterbrechungen IS
  'Dokumentierter Grund einer Behandlungspause über 14 Tage, wie auf der Rückseite der Verordnung.';
COMMENT ON COLUMN public.prescription_unterbrechungen.von IS 'Letzter Behandlungstag VOR der Pause.';
COMMENT ON COLUMN public.prescription_unterbrechungen.bis IS 'Erster Behandlungstag NACH der Pause.';
COMMENT ON COLUMN public.prescription_unterbrechungen.grund IS 'T | K | F | U. U nur Ergotherapie (Trigger). Summengrenze 70 Tage (Ergo) prüft das Backend.';
ALTER TABLE public.prescription_unterbrechungen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.prescription_unterbrechungen FROM anon, authenticated;
GRANT SELECT ON TABLE public.prescription_unterbrechungen TO authenticated;   -- Schreiben erst ab sitzungsfunktionen
GRANT ALL ON TABLE public.prescription_unterbrechungen TO service_role;
CREATE POLICY prescription_unterbrechungen_via_prescription ON public.prescription_unterbrechungen
  AS PERMISSIVE FOR ALL TO authenticated
  USING (prescription_id IN (SELECT rx.id FROM public.prescriptions rx
    WHERE rx.owner_id = auth.uid() OR auth.uid() IN (SELECT p.id FROM public.profiles p WHERE p.owner_id = rx.owner_id)))
  WITH CHECK (prescription_id IN (SELECT rx.id FROM public.prescriptions rx
    WHERE rx.owner_id = auth.uid() OR auth.uid() IN (SELECT p.id FROM public.profiles p WHERE p.owner_id = rx.owner_id)));
CREATE TRIGGER nur_lesen_sperre BEFORE INSERT OR DELETE OR UPDATE ON public.prescription_unterbrechungen
  FOR EACH STATEMENT EXECUTE FUNCTION public.nur_lesen_sperre();

-- ── 3. Neue Spalten an der Einheit ──
ALTER TABLE public.prescription_sessions
  ADD COLUMN gruppe_teilnehmer smallint,
  ADD COLUMN leistungen jsonb,
  ADD CONSTRAINT prescription_sessions_gruppe_teilnehmer_check CHECK (gruppe_teilnehmer IS NULL OR gruppe_teilnehmer >= 1),
  -- Entfällt in sitzungsfunktionen, sobald die Schutz-Trigger stehen.
  ADD CONSTRAINT prescription_sessions_leer_bis_schutz CHECK (num_nonnulls(gruppe_teilnehmer, leistungen) = 0);
COMMENT ON COLUMN public.prescription_sessions.gruppe_teilnehmer IS
  'Zahl der Anwesenden, beim Gruppenabschluss von der Datenbank gezählt und festgeschrieben. Änderung nur über gruppe_zuruecknehmen(). NULL = Einzeltermin oder Gruppe nicht über gruppe_abschliessen() geschlossen. Zulässige Größen (Logo 3-5, Ergo 2 bzw. 3-6) prüft das Backend.';
COMMENT ON COLUMN public.prescription_sessions.leistungen IS
  'Nur Blankoverordnung Ergo: [{heilmittel_index, intervalle, vor_nachbereitung}] dieses Termins. Nie Betrag oder Position. Geprüft vom Trigger, fest ab Abschluss, bei Rücknahme NULL.';
-- Leistungen höchstens einmal je Termin, auch bei gleichzeitigem Schreiben.
CREATE UNIQUE INDEX uniq_prescription_sessions_leistungen_termin ON public.prescription_sessions USING btree (booking_id) WHERE leistungen IS NOT NULL;

-- ── 4. Geänderte Therapiefrequenz (gkv-302 14.2) ──
ALTER TABLE public.prescriptions
  ADD COLUMN frequenz_geaendert text,
  ADD COLUMN frequenz_geaendert_am date,
  ADD CONSTRAINT prescriptions_frequenz_geaendert_check CHECK ((frequenz_geaendert IS NULL) = (frequenz_geaendert_am IS NULL)
    AND (frequenz_geaendert IS NULL OR (btrim(frequenz_geaendert) <> '' AND length(frequenz_geaendert) <= 100))),
  ADD CONSTRAINT prescriptions_frequenz_geaendert_leer_bis_schutz CHECK (frequenz_geaendert IS NULL);
COMMENT ON COLUMN public.prescriptions.frequenz_geaendert IS
  'Nach Absprache mit dem Arzt geänderte Frequenz. Geht in ZHE statt frequenz (TA1 V21 Z. 3419-3431). frequenz bleibt wie verordnet, der Mengendeckel rechnet mit ihr. Schreibt nur das Backend.';
COMMENT ON COLUMN public.prescriptions.frequenz_geaendert_am IS 'Datum der Absprache zur geänderten Frequenz.';

NOTIFY pgrst, 'reload schema';
