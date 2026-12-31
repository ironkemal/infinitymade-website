// DSGVO Klassifikation — EINZIGE Quelle fuer Auskunft (Art. 15),
// Loeschung (Art. 17) und gesetzliche Aufbewahrungssperren (Art. 18).
//
// Rechtliche Grundlage: compliance/LEGAL_DECISIONS.md Abschnitt „2026-10-02"
// KHS K1.4, K1.8 und Nachtrag K1.4.
// Fristen: konservativ gerechnet als Jahresende (YYYY-12-31) ab dem Loeschjahr
// („fruehestens", da Ablaufhemmung nach § 147 Abs. 3 S. 5 AO Sache der Praxis ist).

/**
 * Gesetzliche Aufbewahrungskategorien mit Fristen und Rechtsgrundlagen.
 * @type {Record<string, { jahre: number, grundlage: string, label: string }>}
 */
export const KATEGORIEN = {
  behandlung: {
    jahre: 10,
    grundlage: '§ 630f Abs. 3 BGB',
    label: 'Behandlungsdokumentation, Verordnungen',
  },
  einwilligung: {
    jahre: 10,
    grundlage: '§ 630f Abs. 3 BGB, Art. 7 Abs. 1 DSGVO',
    label: 'Einwilligungen',
  },
  beleg: {
    jahre: 8,
    grundlage: '§ 147 Abs. 1 Nr. 4 AO, § 14b UStG',
    label: 'Rechnungen und Abrechnungsdateien',
  },
  grundaufzeichnung: {
    jahre: 10,
    grundlage: '§ 147 Abs. 1 Nr. 1 AO',
    label: 'Zahlungsaufzeichnungen und Fahrtenbuch',
  },
  geschaeftsbrief: {
    jahre: 6,
    grundlage: '§ 147 Abs. 1 Nr. 3 AO',
    label: 'Mahnungen',
  },
};

/**
 * Vollstaendige Klassifikation aller mandantenbezogenen Tabellen.
 * Jede Tabelle in public mit Personenbezug muss hier aufgefuehrt sein.
 *
 * `mitarbeiterFilter` und `mitarbeiterUmfang` gehoeren zusammen: Der Filter sagt, WELCHE Zeilen zu
 * einer angestellten Person gehoeren, der Umfang, WAS davon in ihre Auskunft kommt. Rechte Dritter
 * begrenzen die Kopie (Art. 15 Abs. 4 DSGVO). Ohne Umfang laesst der Export die Tabelle weg.
 *   inhalt  'alles'    ganze Zeile, nur bei Tabellen ohne Patientenbezug
 *           'spalten'  nur die Liste in `spalten`
 *           'anzahl'   nur Anzahl, erster und letzter Tag nach der Spalte `datum`
 *   bezeichnung  Name in der Aufzaehlung, was wegen Patientenbezug fehlt
 *   hinweis      [Schluessel, Text] fuer Tabellen, bei denen aus anderem Grund etwas fehlt
 *   praxis  'pflicht'     owner_id ist Pflicht: nur die jetzige Praxis
 *           'oder_leer'   owner_id darf leer sein: jetzige Praxis oder leer, nie eine andere
 *           'nur_person'  Tabelle hat keine owner_id
 * `export` gilt nur fuer die Inhabung und das Praxis-ZIP (lib/praxis-export.js): Spaltenlisten fuer
 * Mitarbeitende gehoeren nie dorthin.
 */
export const TABELLEN = [
  // ── Behandlungsdokumentation (§ 630f Abs. 3 BGB: 10 Jahre) ─────────────────
  {
    table: 'podologie_behandlungen',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'employee_id',
    mitarbeiterUmfang: { inhalt: 'anzahl', datum: 'behandlungsdatum', praxis: 'oder_leer', bezeichnung: 'Ihnen zugeordnete Behandlungen' },
    anmerkung: 'Behandlungsdokumentation, Trigger blockt DELETE bedingungslos',
  },
  {
    table: 'podologie_empfangsnachweise',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'geprueft_von',
    mitarbeiterUmfang: { inhalt: 'anzahl', datum: 'behandlungsdatum', praxis: 'pflicht', bezeichnung: 'von Ihnen geprüfte Empfangsnachweise' },
    anmerkung: 'Podologischer Empfangsnachweis (Papierbeleg-Prüfung § 302 SGB V), append-only',
  },
  {
    table: 'anamnese',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    anmerkung: 'Patientenanamnese, append-only',
  },
  {
    table: 'pat_fussbefund',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    anmerkung: 'Podologischer Fussbefund, Versionierung; Client darf weder aendern noch loeschen (0165), Korrektur per Storno mit Grund (0168)',
  },
  {
    table: 'therapieberichte',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'versendet_von',
    mitarbeiterUmfang: { inhalt: 'anzahl', datum: 'versendet_am', praxis: 'pflicht', bezeichnung: 'von Ihnen versendete Therapieberichte' },
    anmerkung: 'Versandter Therapiebericht an den Arzt, festgeschrieben (§ 630f BGB), Passwort nie gespeichert',
  },
  {
    table: 'messreihen',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    anmerkung: 'Verlaufsmessungen Blankoverordnung; Client darf nicht loeschen/aendern, Korrektur per Storno mit Grund (0166)',
  },
  {
    table: 'patient_dokumente',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    anmerkung: 'Hochgeladene Akte-Dokumente und signierte Formulare; kein DELETE, Soft-Delete mit Grund; Dateien im Bucket patient-documents',
  },
  {
    table: 'anamnese_beschwerden',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    anmerkung: 'Physio-Beschwerden einzeln, unveraenderliches Ereignisprotokoll (0138); kein DELETE/TRUNCATE, Berichtigung als neue Zeile',
  },
  {
    table: 'physio_befunde',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'therapeut_id',
    mitarbeiterUmfang: { inhalt: 'anzahl', datum: 'befund_datum', praxis: 'pflicht', bezeichnung: 'Ihnen zugeordnete Befunde' },
    anmerkung: 'Befund (Erst/Zwischen/Abschluss) der Bereiche Physio, Ergo und Logo (Spalte fachbereich; der Tabellenname ist historisch), versioniert und unveraenderlich; Ergo-Befunde enthalten Anliegen, Betaetigungsprobleme, Ziele und ggf. Angaben zur Psyche als Freitext; Physio-Messwerte liegen in messreihen',
  },
  {
    table: 'behandlungsnotizen',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'verfasst_von',
    mitarbeiterUmfang: { inhalt: 'anzahl', datum: 'datum', praxis: 'pflicht', bezeichnung: 'von Ihnen verfasste Behandlungsnotizen' },
    anmerkung: 'Behandlungsdokumentation als Zeitleiste, versioniert, Storno mit Grund, fuer Clients unveraenderlich und unloeschbar (0190)',
  },
  {
    table: 'patient_notes',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    anmerkung: 'Therapeuten- und Arztnotizen zur Akte; Client darf nicht loeschen, jede ueberschriebene Fassung in patient_notes_historie (0165)',
  },
  {
    table: 'patient_notes_historie',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    anmerkung: 'Ueberschriebene Fassungen der Patientennotiz mit Verfasser und Zeitpunkt (§ 630f Abs. 1 S. 2 BGB), nur Trigger schreibt (0165)',
  },
  {
    table: 'ueberweisungen',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    anmerkung: 'Aerztliche Ueberweisungsdokumente',
  },
  {
    table: 'aerzte',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    anmerkung: 'Aerzte-Register; bleibt solange Sperrbestand existiert (leads.arzt_id NO ACTION)',
  },
  {
    table: 'prescriptions',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    anmerkung: 'Behandelte VO -> behandlung (10 J.); unbehandelte VO -> loeschen',
  },
  {
    table: 'einheiten_korrekturen',
    kategorie: 'behandlung',
    export: { filter: 'owner_id' },
    anmerkung: 'GoBD-Protokoll der Einheiten-Reduzierung (0100); folgt der Verordnung, FK RESTRICT -> behandelte VO bleibt gesperrt',
  },
  {
    table: 'prescription_sessions',
    kategorie: 'vo_folgt',
    export: { filter: 'prescriptions.owner_id', select: '*,prescriptions!inner(owner_id)' },
    anmerkung: 'Folgt der Verordnung: erledigte Einheiten bleiben gesperrt',
  },
  {
    table: 'prescription_diagnostik',
    kategorie: 'vo_folgt',
    export: { filter: 'prescriptions.owner_id', select: '*,prescriptions!inner(owner_id)' },
    anmerkung: 'Folgt der Verordnung: erbrachte Diagnostik oder Analyse bleibt gesperrt (0202)',
  },
  {
    table: 'prescription_unterbrechungen',
    kategorie: 'vo_folgt',
    export: { filter: 'prescriptions.owner_id', select: '*,prescriptions!inner(owner_id)' },
    anmerkung: 'Folgt der Verordnung: Begründung einer Behandlungspause (0202)',
  },
  {
    table: 'prescription_documents',
    kategorie: 'vo_folgt',
    export: { filter: 'owner_id' },
    anmerkung: 'Folgt der Verordnung: Dokumente behandelter VO bleiben gesperrt',
  },
  {
    table: 'prescription_validations',
    kategorie: 'vo_folgt',
    export: { filter: 'prescriptions.owner_id', select: '*,prescriptions!inner(owner_id)' },
    anmerkung: 'Audit-Trail der Pruefung; folgt der Verordnung',
  },

  // ── Einwilligungen (Art. 7 Abs. 1 DSGVO, § 630f Abs. 3 BGB: 10 Jahre) ──────
  {
    table: 'patient_consents',
    kategorie: 'einwilligung',
    export: { filter: 'owner_id' },
    anmerkung: 'Nachweiskette der Einwilligung, RESTRICT auf leads und profiles',
  },

  // ── Rechnungen und Buchungsbelege (§ 147 Abs. 1 Nr. 4 AO, § 14b UStG: 8 Jahre) ─
  {
    table: 'invoices',
    kategorie: 'beleg',
    export: { filter: 'owner_id' },
    anmerkung: 'Rechnungen, festgeschrieben nach GoBD',
  },
  {
    table: 'ausfallrechnungen',
    kategorie: 'beleg',
    export: { filter: 'owner_id' },
    anmerkung: 'Rechnungen bei Terminausfall',
  },
  {
    table: 'abrechnung',
    kategorie: 'beleg',
    export: { filter: 'owner_id' },
    anmerkung: 'GKV-Sammelabrechnung Kopfsatz (§ 302 SGB V)',
  },
  {
    table: 'abrechnung_artefakt_version',
    kategorie: 'artefakt_lebenszyklus',
    export: { filter: 'owner_id' },
    anmerkung: '§ 302 DTA-Artefaktversionen (unsigned/signed/encrypted); individueller Lebenszyklus pro Registry-Eintrag, keine pauschale 8-Jahre-Frist, Prüfung/Retention per Version',
  },
  {
    table: 'abrechnung_artefakt_freeze',
    kategorie: 'behalten_ohne_person',
    export: { filter: 'owner_id' },
    anmerkung: 'Freeze-Marker des Loeschlaufs (nur owner_id + Zeitstempel), keine Inhaltsdaten',
  },
  {
    table: 'abrechnung_zeile',
    kategorie: 'beleg',
    export: { filter: 'owner_id' },
    anmerkung: 'GKV-Abrechnung Einzelzeilen, festgeschrieben',
  },
  {
    table: 'prescription_session_abrechnungsanspruch',
    kategorie: 'beleg',
    export: { filter: 'owner_id' },
    anmerkung: 'Physio-Erstabrechnung (0113): Dauerhafter Claim je Sitzung gegen Doppelabrechnung; nur IDs, unveraenderlich, FKs RESTRICT',
  },
  {
    table: 'physio_storage_legacy_allowlist',
    kategorie: 'behalten_ohne_person',
    export: { filter: 'owner_id' },
    anmerkung: 'Physio-Publikation (0113): geprueft freigegebene Altpfade im Bucket abrechnungen (nur Pfad + IDs), derzeit leer',
  },
  {
    table: 'abrechnung_uebermittlung',
    kategorie: 'beleg',
    export: { filter: 'owner_id' },
    anmerkung: 'Transportdokumentation Datenaustausch Anlage 1 TP5 Kap. 3(2)',
  },
  {
    table: 'zuzahlung_befreiung',
    kategorie: 'beleg',
    export: { filter: 'owner_id' },
    anmerkung: 'Befreiungsbescheide/Nachweise der Krankenkasse; Client darf nicht loeschen (Aufheben mit Grund), jede ueberschriebene Fassung in zuzahlung_befreiung_historie (0166)',
  },
  {
    table: 'zuzahlung_befreiung_historie',
    kategorie: 'beleg',
    export: { filter: 'owner_id' },
    anmerkung: 'Ueberschriebene Fassungen der Zuzahlungsbefreiung mit Verfasser und Zeitpunkt, nur Trigger schreibt (0166)',
  },
  {
    table: 'zaa_fehler',
    kategorie: 'beleg',
    export: { filter: 'abrechnung.owner_id', select: '*,abrechnung!inner(owner_id)' },
    anmerkung: 'Kassenrueckmeldungen zu Abrechnungen, keine eigene owner_id',
  },

  // ── Grundaufzeichnungen (§ 147 Abs. 1 Nr. 1 AO: 10 Jahre) ──────────────────
  {
    table: 'rechnung_zahlungen',
    kategorie: 'grundaufzeichnung',
    export: { filter: 'owner_id' },
    anmerkung: 'Zahlungshistorie zu Privatrechnungen (GoBD-Ledger)',
  },
  {
    table: 'abrechnung_zahlung',
    kategorie: 'grundaufzeichnung',
    export: { filter: 'owner_id' },
    anmerkung: 'Geldeingaenge der Kassen auf Sammelabrechnungen',
  },
  {
    table: 'belegliste',
    kategorie: 'grundaufzeichnung',
    export: { filter: 'owner_id' },
    anmerkung: 'Kassen- und Barbelegjournal (GoBD)',
  },
  {
    table: 'zuzahlung_korrekturen',
    kategorie: 'grundaufzeichnung',
    export: { filter: 'owner_id' },
    anmerkung: 'GoBD-Aenderungsprotokoll von Zuzahlungsbetraegen',
  },
  {
    table: 'zuzahlung_guthaben',
    kategorie: 'grundaufzeichnung',
    export: { filter: 'owner_id' },
    anmerkung: 'Guthaben aus Zuzahlungsueberzahlungen',
  },
  {
    table: 'booking_status_korrekturen',
    kategorie: 'grundaufzeichnung',
    export: { filter: 'owner_id' },
    anmerkung: 'Aenderungsprotokoll des Terminstatus (GoBD)',
  },
  {
    table: 'fahrten',
    kategorie: 'grundaufzeichnung',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'user_id',
    mitarbeiterUmfang: {
      inhalt: 'spalten',
      spalten: ['fahrt_started_at', 'fahrt_arrived_at', 'fahrt_ended_at', 'start_km', 'end_km', 'distance_km', 'vehicle_id', 'kennzeichen_snapshot', 'kind_snapshot'],
      praxis: 'pflicht',
      bezeichnung: 'Fahrten (nur Zeiten, Kilometer und Fahrzeug)',
    },
    anmerkung: 'Fahrtenbuch fuer Hausbesuche (§ 147 Abs. 1 Nr. 1 AO)',
  },
  {
    table: 'fahrten_aenderungen',
    kategorie: 'grundaufzeichnung',
    export: { filter: 'owner_id' },
    anmerkung: 'Fahrtenbuch-Aenderungsprotokoll (BMF 18.11.2009)',
  },
  {
    table: 'vehicles',
    kategorie: 'grundaufzeichnung',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'created_by',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'pflicht' },
    anmerkung: 'Fahrzeuge zum Fahrtenbuch',
  },

  // ── Geschaeftsbriefe (§ 147 Abs. 1 Nr. 3 AO: 6 Jahre) ──────────────────────
  {
    table: 'mahnungen',
    kategorie: 'geschaeftsbrief',
    export: { filter: 'owner_id' },
    anmerkung: 'Mahnungen an Patienten/Selbstzahler (K1.4 Nachtrag: 6 Jahre)',
  },

  // ── Patientenstamm minimiert ────────────────────────────────────────────────
  {
    table: 'leads',
    kategorie: 'stamm_minimiert',
    export: { filter: 'owner_id' },
    anmerkung: 'Patientenstamm; ohne Fremdbezug loeschen, sonst auf Minimalsatz reduzieren. rechnung_an_*: Kontaktdaten Dritter (0211), werden dabei geleert',
  },

  // ── Behalten ohne Personenbezug ─────────────────────────────────────────────
  {
    table: 'datenaustausch_zaehler',
    kategorie: 'behalten_ohne_person',
    export: null,
    anmerkung: 'IK-Zaehler, traegt keine Personendaten, darf nie zurueckgesetzt werden',
  },
  {
    table: 'nummernkreise',
    kategorie: 'behalten_ohne_person',
    export: { filter: 'owner_id' },
    anmerkung: 'Lueckenlose Nummernvergabe, bleibt zur Rechnungsnachpruefung',
  },
  {
    table: 'businesses',
    kategorie: 'behalten_ohne_person',
    export: { filter: 'owner_id' },
    anmerkung: 'Standorte; bleibt solange Sperrbestand existiert (CASCADE-Schutz)',
  },

  // ── Sofort loeschen (Art. 17 Abs. 1 DSGVO) ──────────────────────────────────
  {
    table: 'bookings',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'user_id',
    mitarbeiterUmfang: { inhalt: 'spalten', spalten: ['start_time', 'end_time', 'status'], praxis: 'oder_leer', bezeichnung: 'Termine (nur Beginn, Ende und Status)' },
    anmerkung: 'Termine; Sonderregel: fahrten.booking_id=null vor Loeschung, BSK ausnehmen',
  },
  {
    table: 'booking_leistungen',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Leistungszuordnung des Termins, vor bookings loeschen',
  },
  {
    table: 'booking_requests',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'employee_id',
    mitarbeiterUmfang: { inhalt: 'anzahl', datum: 'created_at', praxis: 'pflicht', bezeichnung: 'Ihnen zugeordnete Terminanfragen' },
    anmerkung: 'Terminanfragen aus Online-Buchung; mit Beilage und Behandlung bleiben sie bei der Kontoloeschung gekuerzt im Sperrbestand (§ 630f BGB)',
    // legal-de 09.10.2026 / onprem O-182: nicht angenommene Anfragen nach 6 Monaten weg
    // (dsgvo/fristen.js). approved bleibt — der Termin steht in bookings.
    loeschfrist: {
      monate: 6, feld: 'created_at', status: ['declined', 'cancelled', 'pending'],
      // Beilage `<owner_id>/anfragen/<id>.<endung>` geht vor ihrer Zeile (Art. 5 Abs. 1 lit. e DSGVO, guvenlik S-99).
      datei: { bucket: 'patient-documents', spalte: 'dokument_pfad', ordner: 'anfragen' },
    },
  },
  {
    table: 'patients',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Interessenten-Topf des Terminanfrage-Flows',
    // Nach den Anfragen: nur Zeilen, auf die keine Anfrage mehr zeigt (FK NO ACTION).
    loeschfrist: { monate: 6, feld: 'created_at', nurOhneVerweis: { table: 'booking_requests', spalte: 'patient_id' } },
  },
  {
    table: 'patient_bezugspersonen',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Eltern, Vertretung und Ansprechpersonen eines Patienten (Daten Dritter); kein Nachweis, wer unterschreibt, steht im unterschriebenen Dokument (0197)',
  },
  {
    table: 'warteliste',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Termin-Warteliste',
  },
  {
    table: 'email_logs',
    kategorie: 'loeschen',
    nurSaas: true,
    export: { filter: 'owner_id' },
    anmerkung: 'B2B Akquise-Mails',
  },
  {
    table: 'b2b_contacts',
    kategorie: 'loeschen',
    nurSaas: true,
    export: { filter: 'owner_id' },
    anmerkung: 'B2B Praxiskontakte',
  },
  {
    table: 'scraper_data',
    kategorie: 'loeschen',
    nurSaas: true,
    export: { filter: 'owner_id' },
    anmerkung: 'B2B Akquisedaten',
  },
  {
    table: 'referral_drafts',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Rezept-Entwuerfe aus OCR vor Bestaetigung',
  },
  {
    table: 'praxis_formulare',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Eigene Formular-Vorlagen der Praxis (PDF + Signaturfelder), Geschaeftsdaten ohne Patientenbezug',
  },
  {
    table: 'services',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Leistungskatalog der Praxis',
  },
  {
    table: 'working_hours',
    kategorie: 'loeschen',
    export: { filter: 'user_id' },
    mitarbeiterFilter: 'user_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'oder_leer' },
    anmerkung: 'Arbeitszeiten',
  },
  {
    table: 'breaks',
    kategorie: 'loeschen',
    export: { filter: 'user_id' },
    mitarbeiterFilter: 'user_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'nur_person' },
    anmerkung: 'Pausenzeiten',
  },
  {
    table: 'custom_days',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Sonderoeffnungszeiten/Urlaubstage Praxis',
  },
  {
    table: 'rooms',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Raeume der Praxis, ohne Personenbezug',
  },
  {
    table: 'praxis_aufgaben',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'erstellt_von',
    mitarbeiterUmfang: { inhalt: 'anzahl', datum: 'created_at', praxis: 'pflicht', bezeichnung: 'von Ihnen angelegte Aufgaben' },
    anmerkung: 'Praxisinterne Aufgaben, Freitext kann Patientenbezug haben',
  },
  {
    table: 'time_offs',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'employee_id',
    // Ohne approved_by und gemeldet_von: Kennungen anderer Personen (legal-de 24.12.2026).
    mitarbeiterUmfang: {
      inhalt: 'spalten',
      spalten: ['id', 'employee_id', 'start_date', 'end_date', 'reason', 'created_at', 'business_id', 'type', 'owner_id', 'note', 'approved_at', 'gemeldet_am'],
      praxis: 'oder_leer',
      hinweis: ['abwesenheiten', 'Ist bei einer Abwesenheit „gemeldet_am“ ausgefüllt, wurde sie von einer anderen Person aus dem Team gemeldet. Wer das war, können Sie in der Praxis erfragen, solange es noch gespeichert ist. Die Praxis wägt dabei Ihre Interessen und die der meldenden Person ab.'],
    },
    anmerkung: 'Abwesenheiten/Urlaub Mitarbeiter inkl. kurzfristige Ausfallmeldungen (gemeldet_von wird bei Prüfung oder nach 12 Monaten geleert)',
  },
  {
    table: 'employee_services',
    kategorie: 'loeschen',
    export: { filter: 'employee_id' },
    mitarbeiterFilter: 'employee_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'nur_person' },
    anmerkung: 'Mitarbeiter-Leistungszuordnung',
  },
  // 0101_termin_mitteilungen (M6b/S8, 02.11.2026): Versandprotokoll Terminabsage, keine Adresse, kein lead_id.
  // 0110 (06.11.2026): zweiter Anlass erinnerung_vortag, gleiche Klassifikation.
  // Kategorie 'loeschen' (Nachweis der Mitteilung, keine Abrechnungsrelevanz); faellt mit der Buchung (CASCADE).
  {
    table: 'termin_mitteilungen',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Protokoll versandter Terminabsagen (Sondertag geschlossen) und Terminerinnerungen (erinnerung_vortag, 0110): Buchung, Zeitpunkt, Status, wer freigab (bei Erinnerung NULL = Automatik) — ohne E-Mail-Adresse',
  },
  // 0096_mitarbeiter_anstellung (db-ustasi 01.11.2026, SaaS live 01.11.2026). Kategorie 'loeschen' wie time_offs:
  // Vertragsrahmen fuer Planung und Urlaubsrechnung, kein Lohnkonto, keine eigene gesetzliche Frist in Praxura.
  {
    table: 'mitarbeiter_anstellung',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'employee_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'pflicht' },
    anmerkung: 'Anstellung Mitarbeiter (Vollzeit/Teilzeit, Wochenstunden, Urlaubsanspruch), nur Inhaber und Betroffener lesen',
  },
  // 0097_employee_standort_plan (db-ustasi 01.11.2026, SaaS live 01.11.2026). Kategorie 'loeschen' wie time_offs:
  // Einsatzplan (welcher Standort an welchem Tag), keine gesetzliche Frist.
  // Loeschkette: beide Tabellen stehen in loeschen.js → einfacheLoeschTabellen (Profile werden im Sperrmodell
  // nie geloescht, FK-CASCADE greift bei der Kontoloeschung also nicht).
  {
    table: 'employee_standort_plan',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'employee_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'pflicht' },
    anmerkung: 'Standortplan Mitarbeiter (Wochenmuster/Einzeltag je Standort), nur Inhaber und Betroffener lesen',
  },
  {
    table: 'calendar_integrations',
    kategorie: 'loeschen',
    export: { filter: 'user_id' },
    mitarbeiterFilter: 'user_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'nur_person' },
    anmerkung: 'Google/Apple Kalendersynchronisation',
  },
  {
    table: 'document_vorlagen',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Druckvorlagen und Rechnungstexte',
  },
  {
    table: 'data_sharing_settings',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Standortuebergreifende Freigabeeinstellungen',
  },
  {
    table: 'attendance',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'employee_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'pflicht' },
    anmerkung: 'Anwesenheitserfassung/Check-in',
  },
  {
    table: 'therapist_certificates',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    mitarbeiterFilter: 'profile_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'pflicht' },
    anmerkung: 'Zertifikate (MT, MLD, KGG, KG-ZNS je Methode) von Therapeuten',
  },
  {
    table: 'terapeut_zertifikat',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Signaturzertifikat der Praxis fuer § 302 DTA',
  },
  {
    table: 'betriebsart_empfaenger',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'DTA-Betriebsart je Datenannahmestelle',
  },
  {
    table: 'praxis_mailversand',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Postfach der Praxis fuer Patientenmails (0118/0163); smtp_passwort/oauth_refresh_token maskiert der Export (GEHEIM)',
  },
  {
    table: 'mail_versandprotokoll',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    loeschfrist: { tage: 30, feld: 'created_at' },
    anmerkung: 'Technisches Mail-Versandprotokoll ohne Klartext-Adresse/Betreff/Text (0163, nur HMAC-Pruefwerte); Pruefwerte nach pruefwert_bis (7 Tage) geleert, Zeilen nach 30 Tagen geloescht',
  },
  {
    table: 'user_preferences',
    kategorie: 'loeschen',
    export: { filter: 'user_id' },
    mitarbeiterFilter: 'user_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'nur_person' },
    anmerkung: 'UI-Einstellungen des Nutzers',
  },
  {
    table: 'employee_groups',
    kategorie: 'loeschen',
    export: { filter: 'businesses.owner_id', select: '*,businesses!inner(owner_id)' },
    anmerkung: 'Berechtigungsgruppen des Standorts',
  },
  {
    table: 'group_scopes',
    kategorie: 'loeschen',
    export: null,
    anmerkung: 'Gruppenrechte; faellt per CASCADE mit employee_groups',
  },
  {
    table: 'employee_business_assignments',
    kategorie: 'loeschen',
    export: { filter: 'employee_id' },
    mitarbeiterFilter: 'employee_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'nur_person' },
    anmerkung: 'Standortzuordnung der Mitarbeiter',
  },
  {
    table: 'employee_scope_overrides',
    kategorie: 'loeschen',
    export: null,
    mitarbeiterFilter: 'employee_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'nur_person' },
    anmerkung: 'Individuelle Rechteuebersteuerungen',
  },
  {
    table: 'kiosk_pins',
    kategorie: 'loeschen',
    export: null,
    anmerkung: 'PIN-Hashes fuer Kioskmodus; nicht in Auskunft, aber loeschen',
  },
  {
    table: 'chatbot_usage',
    kategorie: 'loeschen',
    export: { filter: 'owner_id' },
    anmerkung: 'Nutzungsprotokoll des Chatbots',
  },
  {
    table: 'feedbacks',
    kategorie: 'loeschen',
    export: { filter: 'user_id' },
    mitarbeiterFilter: 'user_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'oder_leer' },
    anmerkung: 'Feedback-Einsendungen des Nutzers',
  },
  {
    table: 'ai_audit_log',
    kategorie: 'loeschen',
    export: { filter: 'user_id' },
    mitarbeiterFilter: 'user_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'nur_person' },
    anmerkung: 'KI-Aufrufprotokoll',
  },
  {
    table: 'pending_signups',
    kategorie: 'loeschen',
    nurSaas: true,
    export: null,
    anmerkung: 'Offene Registrierungen; vor Loeschung RPC pending_signup_delete aufrufen',
  },

  // ── Praxura-Eigen (nicht im Art.-17-Lauf, aber in Auskunft) ──────────────────
  {
    table: 'consent_log',
    kategorie: 'praxura_eigen',
    export: { filter: 'user_id' },
    mitarbeiterFilter: 'user_id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'nur_person' },
    anmerkung: 'B2B AVV/AGB-Zustimmungsnachweis',
  },
  {
    table: 'data_access_log',
    kategorie: 'praxura_eigen',
    export: { filter: 'owner_id', select: 'occurred_at,action,resource,method' },
    anmerkung: 'Zugriffs- und Rechteprotokoll Art. 32 inkl. Ausfallmeldungen (Nachweis/Sperre, ohne Gründe/IP/UA; Auskunft auch an Melder und Betroffene)',
    // onprem O-146 + Konsey 29.11.2026: 12 Monate Rotation (dsgvo/fristen.js)
    loeschfrist: { monate: 12, feld: 'occurred_at' },
  },

  // ── Sperrbestand & System ───────────────────────────────────────────────────
  {
    table: 'aufbewahrung_sperre',
    kategorie: 'sperre_selbst',
    export: { filter: 'owner_id' },
    anmerkung: 'Der Sperrvermerk selbst; Auskunft ja (Nachweis)',
  },
  {
    table: 'praxis_ueberschreibung',
    kategorie: 'praxura_eigen',
    export: { filter: 'owner_id' },
    anmerkung: 'Betreiber-Ausnahme je Praxis (Mitarbeitergrenze, Tarifzugang zu weiteren Standorten); Auskunft ja, nicht loeschen, Historie in data_access_log',
  },
  {
    table: 'praxura_setup',
    kategorie: 'praxura_eigen',
    export: { filter: 'owner_user_id' },
    anmerkung: 'Einrichtungsstatus der Box (nur Box relevant, Auskunft ja, nicht loeschen)',
  },
  {
    table: 'profiles',
    kategorie: 'konto',
    export: { filter: 'id' },
    mitarbeiterFilter: 'id',
    mitarbeiterUmfang: { inhalt: 'alles', praxis: 'oder_leer' },
    anmerkung: 'Benutzerprofil; wird anonymisiert und plan_status=deleted gesetzt',
  },
];

/**
 * Tabellen ohne Personenbezug oder Fremdprojekte (nicht mandantengebunden).
 */
export const AUSNAHMEN = [
  'accommodations',
  'admin_users',
  'anfrage_pow_verbrauch',
  'applications',
  'demo_bookings',
  'diagnosegruppen',
  'dta_schluessel',
  'empfaenger_zertifikate',
  'heilmittel_catalog',
  'heilmittel_katalog',
  'heilmittel_position',
  'heilmittel_tarif',
  'icd10_titles',
  'icd_sector_ranges',
  'kostentraeger',
  'kostentraeger_annahmestellen',
  'kostentraeger_anschriften',
  'krankenkassen',
  'module_visibility',
  'praxura_migrations',
  'spatial_ref_sys',
  'standort_ops_konfiguration',
  'trip_history',
  'trip_plans',
  'user_credits',
  'zaa_import',
];

/**
 * Tabellen, die in der Box nicht existieren (0000_baseline.sql Kopf Z. 21-28).
 */
export const NUR_SAAS = [
  'accommodations',
  'applications',
  'trip_plans',
  'trip_history',
  'user_credits',
  'pending_signups',
  'demo_bookings',
  'visibility_reports',
  'scraper_data',
  'b2b_contacts',
  'email_logs',
];

/**
 * Storage-Buckets und die Herkunftsspalten ihrer Dateien.
 */
export const BUCKETS = [
  {
    bucket: 'prescriptions',
    pfadQuellen: [['prescriptions', 'image_storage_path']],
  },
  {
    bucket: 'abrechnungen',
    pfadQuellen: [
      ['abrechnung', 'storage_path'],
      ['abrechnung', 'signed_storage_path'],
      ['abrechnung', 'encrypted_storage_path'],
      ['abrechnung', 'begleitzettel_path'],
      ['abrechnung', 'auftragsdatei_path'],
    ],
  },
  {
    bucket: 'patient-documents',
    pfadQuellen: [
      ['patient_consents', 'signature_path'],
      ['zuzahlung_befreiung', 'beleg_url'],
      // Überschriebene Fassung: Zeile bleibt als Beleg gesperrt, ihre Datei also auch (legal-de 24.12.2026).
      ['zuzahlung_befreiung_historie', 'beleg_url'],
      ['prescription_documents', 'storage_path'],
      ['patient_dokumente', 'storage_path'],
      ['praxis_formulare', 'storage_path'],
      // Beilage zur Online-Terminanfrage: bleibt nur mit ihrer Zeile (loeschen.js Schritt 2b), sonst geht sie mit.
      ['booking_requests', 'dokument_pfad'],
    ],
  },
  {
    bucket: 'avatars',
    pfadQuellen: [],
  },
  {
    bucket: 'referrals',
    pfadQuellen: [],
  },
  {
    // Praxisstempel (KHS M2.4, Migration 0069): Ordner `<owner_id>/`, Daten der Praxis, kein PHI.
    bucket: 'praxis-stempel',
    pfadQuellen: [],
  },
];

/**
 * Alle Fremdschluessel und logischen Bezuege auf leads aus db/SCHEMA.sql.
 * Wird verwendet, um zu pruefen, ob ein Patient noch verknuepft ist oder geloescht werden darf.
 */
export const LEAD_BEZUEGE = [
  ['aufbewahrung_sperre', 'patient_id'],
  ['ausfallrechnungen', 'patient_id'],
  ['belegliste', 'patient_id'],
  ['invoices', 'patient_id'],
  ['invoices', 'lead_id'],
  ['anamnese', 'patient_id'],
  ['pat_fussbefund', 'lead_id'],
  ['therapieberichte', 'lead_id'],
  ['patient_consents', 'patient_id'],
  ['prescriptions', 'patient_id'],
  ['bookings', 'lead_id'],
  ['ueberweisungen', 'lead_id'],
  ['zuzahlung_befreiung', 'patient_id'],
  ['zuzahlung_guthaben', 'patient_id'],
  ['zuzahlung_korrekturen', 'patient_id'],
  ['patient_notes', 'lead_id'],
  ['patient_notes_historie', 'lead_id'],
  ['zuzahlung_befreiung_historie', 'patient_id'],
  ['messreihen', 'lead_id'],
  ['patient_dokumente', 'lead_id'],
  ['physio_befunde', 'lead_id'],
  ['behandlungsnotizen', 'lead_id'],
  ['anamnese_beschwerden', 'lead_id'],
  ['mahnungen', 'patient_id'],
  ['fahrten', 'lead_id'],
  ['warteliste', 'lead_id'],
  ['referral_drafts', 'lead_id'],
  ['prescription_documents', 'patient_id'],
  ['praxis_aufgaben', 'lead_id'],
  ['patient_bezugspersonen', 'lead_id'],
];
