// Zuzahlung nachtraeglich korrigieren und Guthaben verrechnen.
//
//   POST /api/billing/zuzahlung/korrektur
//   GET  /api/billing/zuzahlung/guthaben?patient_id=…
//   POST /api/billing/zuzahlung/guthaben/:id/verrechnen
//
// Warum eigene Datei: das ist ein Schreibweg auf bares Geld mit GoBD-Protokoll.
// In abrechnung.routes.js (2400 Zeilen) waere er nicht wiederzufinden, und die
// drei Regeln, die hier zaehlen, gingen zwischen Druckvorlagen unter.
//
// Die drei Regeln:
//   1. Gerechnet wird NICHT hier. Der Betrag kommt aus
//      `calcAbrechnungsfallZuzahlung()` — es gibt genau eine Zuzahlungsrechnung
//      im Backend, und ein zweiter Rechenweg waere genau der Fehler, den diese
//      Karte beheben soll.
//   2. Jede Aenderung hinterlaesst eine Zeile in `zuzahlung_korrekturen`:
//      wer, wann, alter Wert, neuer Wert, Grund. Ohne Begruendung kein Schreiben.
//   3. Eine eingereichte Verordnung wird nicht angefasst (`korrekturErlaubt`).
//
// Reihenfolge beim Schreiben ist Absicht: erst das Protokoll, dann der Betrag.
// Bricht es dazwischen ab, steht eine Korrektur im Buch, die nicht ausgefuehrt
// wurde — unangenehm, aber pruefbar. Andersherum aenderte sich stillschweigend
// Geld ohne Beleg, und das ist der Zustand, den es abzuschaffen gilt.

import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { kontoZugangSelect, leseBearerToken, pruefeKontoZugang } from '../../lib/konto-zugang.js';
import { calcAbrechnungsfallZuzahlung } from '../zuzahlung/calculator.js';
import { befreiungsgrundJeTag, ersterBehandlungstagDerVerordnung, haengeBefreiungenAn } from '../zuzahlung/tagesstatus.js';
import { saldoJeRezept } from '../zuzahlung/bezahlt.js';
import {
  korrekturErlaubt,
  pruefeEingabe,
  folgenDerKorrektur,
  verrechnungsBetrag,
} from '../zuzahlung/korrektur.js';
import { DIAGNOSTIK_FELDER } from '../../lib/ergo-analyse.js';
import { SOLL_SITZUNGSFELDER, betraegeDerKassendatei, ermittleZuzahlungSoll, ladeVerordnungFuerSoll, mitAusstehendenSitzungen, rechneLeistungszeilen, staendeDerAltenZeilen } from '../zuzahlung/verordnung-soll.js';
import { mitAltsystemSitzungen, pruefeAltsystemStand } from '../zuzahlung/altsystem-sitzungen.js';
import { resolvePreis } from '../preise/resolver.js';
import { berlinHeute } from '../../lib/berlin-tag.js';
import { abrechnungscodeFuerBereich, fachbereichDerVerordnung } from '../codes/fachbereich.js';
import { istErgoBlankoVerordnung } from '../../lib/ergo-blanko-behandlung.js';
import { physioLeistungszeilen, teileLeistungen } from '../codes/physio-leistungszeilen.js';
import { mengenDeckel } from '../../lib/mengendeckel.js';
import { sperrSatz } from '../../lib/ergo-gueltigkeit.js';
import { ergoGeldsperre, hatGesetzlicheZuzahlung, KEINE_GESETZLICHE_ZUZAHLUNG } from '../../lib/rezept-felder.js';
import { wortFuer } from '../../lib/fachbereich-wort.js';

const router = express.Router();
/** @type {import('@supabase/supabase-js').SupabaseClient<any>} */
const supabase = createClient(
  /** @type {string} */ (process.env.SUPABASE_URL),
  /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
  { auth: { persistSession: false } }
);

/** @param {number | string} v */
const r2 = (v) => Math.round((+v + Number.EPSILON) * 100) / 100;

/**
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
async function resolveAuth(req, res) {
  const token = leseBearerToken(req);
  if (!token) { res.status(401).json({ error: 'Missing bearer token' }); return null; }

  const { data: u, error: uErr } = await supabase.auth.getUser(token);
  if (uErr || !u?.user) { res.status(401).json({ error: 'Invalid token' }); return null; }

  const { data: profile, error: pErr } = await supabase
    .from('profiles').select(kontoZugangSelect('sector')).eq('id', u.user.id).maybeSingle();
  if (pErr || !profile) { res.status(403).json({ error: 'Profile not found' }); return null; }

  const zugang = pruefeKontoZugang(profile, u.user.id);
  if (!zugang.ok) { res.status(zugang.status).json({ error: zugang.error }); return null; }

  return { user: u.user, profile, tenantId: zugang.tenantId };
}

/**
 * Fachbereich des Mandanten — beim Inhaber steht er, beim Angestellten nicht.
 * @param {string} tenantId
 * @param {string | null | undefined} eigenerSector
 */
async function sectorFuer(tenantId, eigenerSector) {
  if (eigenerSector) return eigenerSector;
  const { data } = await supabase.from('profiles').select('sector').eq('id', tenantId).maybeSingle();
  return data?.sector || 'physiotherapy';
}

/**
 * Kassenbuch-Saldo eines Rezepts: was ist tatsaechlich gebucht?
 * @param {string} tenantId
 * @param {string} rxId
 */
async function saldoFuerRezept(tenantId, rxId) {
  const { data, error } = await supabase
    .from('belegliste')
    .select('prescription_id, amount_eur')
    .eq('owner_id', tenantId)
    .eq('prescription_id', rxId);
  if (error) throw new Error('belegliste: ' + error.message);
  return saldoJeRezept(data || []).get(rxId) || 0;
}

/**
 * Ergotherapie und Logopädie: die ersten `einheiten` Einheiten der Verordnung mit denselben Leistungszeilen wie Soll
 * und Kassendatei, also samt Hausbesuch, ergänzendem Heilmittel, Doppelbehandlung und Mengendeckel. Erbrachtes zuerst,
 * bei einer übernommenen Ergo-Verordnung samt den Einheiten aus dem alten System.
 * @param {{ rx: any, bereich: 'ergo' | 'logo', sector: string, einheiten: number, heute: string }} p
 */
function betragAusLeistungszeilen({ rx, bereich, sector, einheiten, heute }) {
  const sperre = ergoGeldsperre(rx, sector);
  if (sperre) throw Object.assign(new Error(sperre.message), { status: 422, code: sperre.code });
  if (istErgoBlankoVerordnung(rx)) {
    throw Object.assign(new Error('Eine Blankoverordnung hat keine verordneten Einheiten. Bitte die Leistungen am Termin oder den Therapieplan ändern, dann rechnet Praxura neu.'),
      { status: 422, code: 'ERGO_BLANKO_OHNE_EINHEITEN' });
  }
  rx = mitAltsystemSitzungen(rx);
  const plan = mitAusstehendenSitzungen(rx, heute, bereich);
  if (einheiten > plan.verordneteEinheiten) {
    throw Object.assign(new Error(`Verordnet sind ${plan.verordneteEinheiten} Einheiten. Mehr kann nicht berechnet werden.`),
      { status: 422, code: 'MEHR_ALS_VERORDNET' });
  }
  // Nach Ablauf der Verordnung kommt keine Einheit mehr hinzu: dann zählt nur Erbrachtes.
  const gueltigBis = mengenDeckel(rx, bereich)?.gueltigBis;
  const moeglich = gueltigBis && heute > gueltigBis ? plan.sitzungen.filter((s) => !s.geplant) : plan.sitzungen;
  let rest = einheiten;
  let gehoertDazu = false;
  /** @type {any[]} */
  const sitzungen = [];
  for (const z of physioLeistungszeilen(rx, moeglich, bereich)) {
    let anzahl = z.anzahl;
    if (z.art === 'vorrangig') {
      anzahl = Math.min(z.anzahl, rest);
      rest -= anzahl;
      gehoertDazu = anzahl > 0;
    }
    // Die Analyse hängt nicht an der Zahl der Einheiten.
    if (!gehoertDazu && z.art !== 'analyse') continue;
    const { geplant = false, altsystem = false } = /** @type {any} */ (z.session);
    for (let i = 0; i < anzahl; i++) sitzungen.push({ id: `${z.id}:${i}`, done_at: z.done_at, code: z.code, art: z.art, geplant, altsystem });
  }
  if (rest > 0) {
    throw Object.assign(new Error(`Mit der Kasse abrechenbar sind höchstens ${einheiten - rest} Einheiten. Mehr kann nicht berechnet werden.${plan.sperre ? ` ${sperrSatz(plan.sperre)}` : ''}`),
      { status: 422, code: 'MEHR_ALS_ZULAESSIG' });
  }
  const { zeilen, live } = rechneLeistungszeilen({ rx, erbracht: { podo: false, sitzungen }, sector, heute });
  if (zeilen.some((/** @type {any} */ z) => !z.gefunden)) {
    throw Object.assign(new Error('Für diese Verordnung fehlt ein Vertragspreis. Bitte das Heilmittel in der Verordnung prüfen.'),
      { status: 422, code: 'PREIS_POSITION_UNBEKANNT' });
  }
  if (!live.befreiungsgrund) pruefeAltsystemStand(rx, staendeDerAltenZeilen(rx, { podo: false, sitzungen }, sector));
  return { betrag: r2(live.gesZuzahlung ?? 0), preisProEinheit: zeilen[0]?.preis_eur ?? 0 };
}

/**
 * Betrag fuer eine gegebene Einheitenzahl — ueber den zentralen Calculator.
 * Dieselben Argumente, die auch die gedruckte Rechnung und die DTA-Datei
 * benutzen; deshalb kommt hier zwangslaeufig derselbe Betrag heraus.
 *
 * Jede Einheit wird an IHREM EIGENEN Leistungsdatum aufgeloest (rx.prescription_
 * sessions, sofern mitgeladen), nicht am Ausstellungsdatum der Verordnung —
 * sonst widerspricht eine Korrektur ueber einen Fensterwechsel hinweg der DTA,
 * die schon immer pro Sitzung aufloest (gkv-302, O-97, 13.09.2026). `einheiten`
 * kann kleiner als die Zahl erbrachter Sitzungen sein (abgebrochene Serie) —
 * die ersten `einheiten` erbrachten Sitzungen (nach Datum sortiert) tragen ihr
 * eigenes Datum; fehlen Sitzungsdaten ganz (kein Join oder aeltere Verordnung),
 * faellt jede Einheit auf das SPAETERE von Ausstellungsdatum und heute zurueck:
 * eine noch nicht erbrachte Einheit wird fruehestens heute erbracht, und Preis
 * und Blattgebuehr haengen am Leistungsdatum (#415). So rechnet auch das
 * Frontend (GKV_PHYSIO_PREISE_HEUTE, blattgebuehrFuer ohne Datum = heute) —
 * vorher zeigte die Korrektur-Vorschau bei VO aus Dezember, Behandlung im
 * Januar, Vorjahrespreise und 10 € statt 15 €.
 * Befreiung und Alter gelten je Leistungstag (tagesstatus.js); `rx.befreiungen` muss geladen sein.
 * @param {{ rx: any, lead: any, sector: string, einheiten: number, heute?: string }} p
 */
export function betragFuerEinheiten({ rx, lead, sector, einheiten, heute = berlinHeute() }) {
  const bereich = fachbereichDerVerordnung(rx, sector);
  if (bereich === 'ergo' || bereich === 'logo') return betragAusLeistungszeilen({ rx: { ...rx, leads: lead }, bereich, sector, einheiten, heute });
  const abrechnungscode = abrechnungscodeFuerBereich(bereich);

  const hasItems = Array.isArray(rx.heilmittel_items) &&
    rx.heilmittel_items.length > 0 &&
    rx.heilmittel_items.some((/** @type {any} */ it) => it && typeof it === 'object' && it.einheiten != null);

  const doneSessions = (rx.prescription_sessions || [])
    .filter((/** @type {any} */ s) => s.status === 'done' && s.done_at)
    .sort((/** @type {any} */ a, /** @type {any} */ b) => (a.done_at || '').localeCompare(b.done_at || ''));

  const ausst = String(rx.ausstellungsdatum || '').slice(0, 10);
  const ohneSitzung = ausst && ausst > heute ? ausst : heute;
  const grundAm = befreiungsgrundJeTag(rx, lead?.geburtsdatum);
  const sessions = Array.from({ length: Math.max(0, einheiten) }, (_, i) => {
    let dateStr = ohneSitzung;
    let code = rx.heilmittel_position || '';

    if (hasItems) {
      if (doneSessions[i]) {
        dateStr = berlinHeute(new Date(doneSessions[i].done_at));
        const idx = doneSessions[i].heilmittel_index || 0;
        const it = rx.heilmittel_items[idx];
        if (it) code = it.code || it.position || code;
      } else {
        let offset = 0;
        for (const it of rx.heilmittel_items) {
          const u = Number(it?.einheiten) || 0;
          if (i < offset + u) {
            code = it.code || it.position || code;
            break;
          }
          offset += u;
        }
      }
    } else {
      if (doneSessions[i]) dateStr = berlinHeute(new Date(doneSessions[i].done_at));
    }

    const { preis_eur, zuzahlung_eur, position_frei } = resolvePreis({
      bereich,
      code,
      datum: dateStr,
      verordnungsdatum: rx.ausstellungsdatum || null,
      abrechnungscode,
      blanko: rx.is_blanko,
    });
    const tagFrei = grundAm(dateStr) !== null;
    const zuzahlungsfrei = tagFrei || position_frei;
    return {
      preis_eur,
      zuzahlung_eur_position: zuzahlungsfrei ? 0 : zuzahlung_eur,
      position_frei: zuzahlungsfrei,
      tagFrei,
    };
  });
  const geleistet = ersterBehandlungstagDerVerordnung(rx, doneSessions.map((/** @type {any} */ s) => s.done_at), heute);

  const totals = /** @type {{ gesZuzahlung?: number }} */ (/** @type {unknown} */ (calcAbrechnungsfallZuzahlung({
    sessions,
    // Blattgebühr 10/15 € nach erstem ERBRACHTEN Behandlungstag; nichts erbracht → wie oben (#415)
    ersterBehandlungstag: geleistet || ohneSitzung,
    // Wie in abrechnung.routes.js: die Verordnungspauschale haengt an der Verordnung,
    // nicht an der einzelnen Position.
    pauschaleFrei: grundAm(geleistet || ohneSitzung) !== null,
    verordnung_zuzahlungsfrei: sessions.length > 0 && sessions.every(s => s.tagFrei),
  })));

  return { betrag: r2(totals.gesZuzahlung ?? 0), preisProEinheit: sessions[0]?.preis_eur ?? 0 };
}

/**
 * Erbrachtes, das die Kasse nicht bezahlt (Logopädie und Ergotherapie: über der zulässigen Menge, Logopädie auch nach Ablauf,
 * Ergotherapie auch nach einer Pause oder dem Ende im Entlassmanagement; dann trägt der Eintrag `sperre`).
 * Zuerst benutzt: GET /zuzahlung/soll/:id, angezeigt in der Verordnungsansicht.
 * @param {any} rx @param {string | null} sector
 */
function nichtAbrechenbareSitzungen(rx, sector) {
  const bereich = fachbereichDerVerordnung(rx, sector);
  // Privat und BG kennen weder Höchstmenge noch Pausensperre: Dort darf die Anzeige nicht an zu vielen Terminen scheitern.
  if (!mengenDeckel(rx, bereich) && !(bereich === 'ergo' && hatGesetzlicheZuzahlung(rx))) return [];
  rx = mitAltsystemSitzungen(rx);   // Einheiten aus dem alten System verbrauchen die zulässige Menge zuerst
  const erbracht = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done')
    .sort((/** @type {any} */ a, /** @type {any} */ b) => (a.done_at || '').localeCompare(b.done_at || ''));
  return teileLeistungen(rx, erbracht, bereich).nicht;
}

// ---------------------------------------------------------------------------
// GET /zuzahlung/soll/:id — was diese Verordnung an Zuzahlung schuldet (Ops #419)
// ---------------------------------------------------------------------------
// Dieselbe Funktion, gegen die POST /belegliste die Buchung prüft und aus der der Beleg entsteht. Das
// Terminpanel fragt sie ab, statt Hausbesuch, ergänzendes Heilmittel und Korrekturen nachzurechnen.
router.get('/zuzahlung/soll/:id', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const id = String(req.params.id || '');
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({ error: 'Ungültige Verordnung.' });

    const rx = await ladeVerordnungFuerSoll(supabase, id, auth.tenantId);
    if (!rx) return res.status(404).json({ error: 'Verordnung nicht gefunden.' });
    const sector = auth.profile.role === 'employee' ? await sectorFuer(auth.tenantId, null) : await sectorFuer(auth.tenantId, auth.profile.sector);
    const s = await ermittleZuzahlungSoll({ supabase, rx, tenantId: auth.tenantId, sector });
    return res.json({
      quelle: s.quelle, einheiten: s.einheiten, unbekannt: s.unbekannt,
      soll: s.soll, abzug: s.abzug, forderung: s.forderung, guthaben: s.guthaben,
      brutto: s.totals.brutto, prozent: s.totals.prozZuzahlung, pauschale: s.totals.pauschZuzahlung,
      befreit: !!s.totals.befreiungsgrund,
      nicht_abrechenbar: nichtAbrechenbareSitzungen(rx, sector),
      sperre_hinweis: s.sperreHinweis ?? null,
      // Vorschau „Neue Abrechnung“: `datei` = was die Kassendatei abrechnet (nur Erbrachtes, ohne Korrektur von Hand),
      // `dateiGrund` = warum es keinen Betrag gibt.
      ...(s.quelle === 'keine_gesetzliche' || rx.therapie_bereich === 'podo' ? { datei: null, dateiGrund: null } : betraegeDerKassendatei({ rx, sector })),
    });
  } catch (e) {
    const fachlich = /** @type {{ status?: number, code?: string, message?: string }} */ (e);
    if (fachlich?.status === 422) return res.status(422).json({ error: fachlich.message, code: fachlich.code });
    console.error('[zuzahlung/soll]', e instanceof Error ? e.name : 'Fehler');
    return res.status(500).json({ error: 'Die Zuzahlung konnte nicht ermittelt werden.' });
  }
});

/** @param {number} n */
const euro = (n) => `${n.toFixed(2).replace('.', ',')} €`;

/**
 * Guthaben, das nach einer weiteren Korrektur noch fehlt, wenn aus derselben Verordnung schon welches entstanden ist.
 * @param {number} zusteht  zu viel gezahlt nach der neuen Rechnung @param {number} vorhanden  schon angelegt
 */
function guthabenNurDifferenz(zusteht, vorhanden) {
  const zuviel = r2(Math.max(0, vorhanden - zusteht));
  return {
    guthaben: r2(Math.max(0, zusteht - vorhanden)), guthaben_vorhanden_eur: vorhanden, guthaben_zuviel_eur: zuviel,
    hinweis: zuviel > 0
      ? `Aus dieser Verordnung gibt es schon ${euro(vorhanden)} Guthaben, das sind ${euro(zuviel)} mehr, als jetzt zusteht. Es wurde nichts gelöscht, bitte prüfen.`
      : `Aus dieser Verordnung gibt es schon ${euro(vorhanden)} Guthaben. Neu angelegt wird nur, was noch fehlt.`,
  };
}

// ---------------------------------------------------------------------------
// POST /zuzahlung/korrektur
// ---------------------------------------------------------------------------
router.post('/zuzahlung/korrektur', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;

    const {
      prescription_id,
      neue_einheiten = null,
      neuer_betrag_eur = null,
      grund,
      grund_code = 'abbruch',
      guthaben_anlegen = true,
      // Vorschau: dieselbe Rechnung, nur ohne zu schreiben. Der Dialog fragt
      // damit „was kaeme dabei heraus?" und bekommt garantiert die Zahl, die
      // beim Speichern auch entsteht — statt sie im Browser nachzubauen.
      vorschau = false,
    } = req.body || {};

    if (!prescription_id) return res.status(400).json({ error: 'prescription_id fehlt.' });

    const einheiten = neue_einheiten == null ? null : Number(neue_einheiten);
    const betragVorgabe = neuer_betrag_eur == null ? null : Number(neuer_betrag_eur);

    // Fuer die Vorschau wird die Begruendung noch nicht verlangt — sie tippt der
    // Anwender erst, wenn er den Betrag gesehen hat.
    const eingabe = vorschau
      ? pruefeEingabe({ einheiten, betrag: betragVorgabe, grund: 'vorschau', grundCode: 'sonstiges' })
      : pruefeEingabe({ einheiten, betrag: betragVorgabe, grund, grundCode: grund_code });
    if (!eingabe.ok) return res.status(400).json({ error: eingabe.fehler });

    const { data: rxRaw, error: rxErr } = await supabase
      .from('prescriptions')
      .select('id, owner_id, patient_id, business_id, therapie_bereich, heilmittel_position, ergaenzend_position, heilmittel_items, ausstellungsdatum, behandlungsbeginn, '
        + 'anzahl_einheiten, vorrangig_einheiten, doppelbehandlung, ergaenzend_einheiten, hausbesuch, hausbesuch_ort, '
        + 'zuzahlung_eur, zuzahlung_altsystem_eur, hinweise, zuzahlung_befreit, abrechnung_status, belegnummer, rezeptart, is_blanko, '
        + 'diagnosegruppe, icd10, icd10_2, frequenz, is_lhb_bvb, entlassmanagement, entlassungsdatum, unterbrechungen:prescription_unterbrechungen(von,bis,grund), '
        + 'leads:patient_id (geburtsdatum), '
        + `${DIAGNOSTIK_FELDER}, prescription_sessions (${SOLL_SITZUNGSFELDER})`)
      .eq('id', prescription_id)
      .maybeSingle();
    if (rxErr) return res.status(500).json({ error: rxErr.message });
    if (!rxRaw) return res.status(404).json({ error: wortFuer(auth.profile.sector, 'Rezept nicht gefunden.', 'Verordnung nicht gefunden.') });
    /** @type {any} */
    const rx = rxRaw;
    if (rx.owner_id !== auth.tenantId) return res.status(403).json({ error: 'Kein Zugriff.' });

    const riegel = korrekturErlaubt(rx);
    if (!riegel.erlaubt) return res.status(riegel.status ?? 409).json({ error: riegel.grund });
    // Privat, Selbstzahler, BG: kein Zuzahlungs-Soll, also nichts zu korrigieren — Altbelege per Storno/Erstattung (gkv-302 16.12.2026).
    if (!hatGesetzlicheZuzahlung(rx)) return res.status(422).json({ error: KEINE_GESETZLICHE_ZUZAHLUNG });

    const sector = await sectorFuer(auth.tenantId, auth.profile.sector);

    // Gesperrte Ergo-Verordnung: nichts berechnen und nichts erhöhen, auch nicht in der Vorschau. Senken von
    // Hand bleibt offen, damit versehentlich Kassiertes zurückgegeben werden kann.
    const sperre = ergoGeldsperre(rx, sector);
    if (sperre && (einheiten != null || r2(Number(betragVorgabe)) > r2(Number(rx.zuzahlung_eur) || 0))) {
      return res.status(422).json({ error: sperre.message, code: sperre.code });
    }

    // Faehigkeit 2 schlaegt Faehigkeit 1: hat ein Mensch einen Betrag
    // hingeschrieben, gilt der. Sonst folgt der Betrag der Einheitenzahl.
    let neuBetrag;
    let gerechnet = null;
    if (einheiten != null) {
      await haengeBefreiungenAn(supabase, auth.tenantId, [rx]);
      gerechnet = betragFuerEinheiten({ rx, lead: rx.leads, sector, einheiten });
    }
    if (betragVorgabe != null) {
      neuBetrag = r2(betragVorgabe);
    } else {
      neuBetrag = /** @type {{ betrag: number, preisProEinheit: number }} */ (gerechnet).betrag;
    }

    // Ergo: was schon das alte System kassiert hat, zählt mit. Sonst sähe niemand, was dem Patienten zusteht.
    const saldo = await saldoFuerRezept(auth.tenantId, rx.id)
      + (rx.therapie_bereich === 'ergo' ? Number(rx.zuzahlung_altsystem_eur) || 0 : 0);
    const folgen = folgenDerKorrektur({
      altBetrag: rx.zuzahlung_eur, neuBetrag, saldo,
    });

    // Eine frühere Korrektur hat vielleicht schon Guthaben angelegt. Neu entsteht nur der Unterschied, sonst bekäme der
    // Patient denselben Betrag bei jeder Wiederholung noch einmal. Gelöscht wird nie, zu viel Guthaben wird genannt.
    const { data: schonDa, error: schonFehler } = await supabase.from('zuzahlung_guthaben').select('betrag_eur')
      .eq('owner_id', auth.tenantId).eq('quelle_prescription_id', rx.id);
    if (schonFehler) return res.status(500).json({ error: 'Das vorhandene Guthaben konnte nicht gelesen werden. Es wurde nichts geändert, bitte noch einmal versuchen.' });
    const vorhanden = r2((schonDa || []).reduce((/** @type {number} */ a, /** @type {any} */ g) => a + (Number(g.betrag_eur) || 0), 0));
    if (vorhanden > 0) Object.assign(folgen, guthabenNurDifferenz(folgen.guthaben, vorhanden));

    if (vorschau) {
      return res.status(200).json({
        vorschau: true,
        ...folgen,
        saldo_eur: r2(saldo),
        berechnet_mit_einheiten: einheiten,
        ueberschrieben: betragVorgabe != null,
      });
    }

    if (!folgen.aenderung && einheiten == null) {
      return res.status(200).json({ unveraendert: true, ...folgen });
    }

    // 1. Guthaben zuerst — die Korrekturzeile soll darauf zeigen koennen.
    let guthabenId = null;
    if (folgen.guthaben > 0 && guthaben_anlegen) {
      const { data: gh, error: ghErr } = await supabase
        .from('zuzahlung_guthaben')
        .insert({
          owner_id: auth.tenantId,
          business_id: rx.business_id || null,
          patient_id: rx.patient_id,
          quelle_prescription_id: rx.id,
          betrag_eur: folgen.guthaben,
          rest_eur: folgen.guthaben,
          notiz: `Aus Zuzahlungskorrektur: ${String(grund).trim()}`,
          created_by: auth.user.id,
        })
        .select('id')
        .single();
      if (ghErr) return res.status(500).json({ error: 'Guthaben: ' + ghErr.message });
      guthabenId = gh.id;
    }

    // 2. Protokoll. Ohne diese Zeile wird der Betrag nicht angefasst.
    const { data: korr, error: kErr } = await supabase
      .from('zuzahlung_korrekturen')
      .insert({
        owner_id: auth.tenantId,
        business_id: rx.business_id || null,
        patient_id: rx.patient_id,
        prescription_id: rx.id,
        alt_betrag_eur: rx.zuzahlung_eur,
        neu_betrag_eur: folgen.neuBetrag,
        alt_einheiten: rx.anzahl_einheiten ?? null,
        neu_einheiten: einheiten,
        grund_code,
        grund: String(grund).trim(),
        guthaben_id: guthabenId,
        erfasst_von: auth.user.id,
      })
      .select('id, erfasst_am')
      .single();
    if (kErr) return res.status(500).json({ error: 'Protokoll: ' + kErr.message });

    // 3. Erst jetzt der geltende Betrag. Der Riegel steht ein zweites Mal in der
    //    WHERE-Bedingung: zwischen Pruefung und Schreiben kann die Verordnung in
    //    eine Abrechnung gelaufen sein.
    const { data: upd, error: uErr } = await supabase
      .from('prescriptions')
      .update({ zuzahlung_eur: folgen.neuBetrag })
      .eq('id', rx.id)
      .eq('owner_id', auth.tenantId)
      .is('belegnummer', null)
      .select('id');
    if (uErr) return res.status(500).json({ error: uErr.message });
    if (!upd || upd.length === 0) {
      return res.status(409).json({
        error: 'Die Verordnung wurde zwischenzeitlich abgerechnet. Die Korrektur wurde '
          + 'protokolliert, der Betrag aber nicht geaendert.',
      });
    }

    return res.status(201).json({
      korrektur_id: korr.id,
      erfasst_am: korr.erfasst_am,
      guthaben_id: guthabenId,
      ...folgen,
      berechnet_mit_einheiten: einheiten,
      ueberschrieben: betragVorgabe != null,
    });
  } catch (e) {
    const fachlich = /** @type {{ status?: number, code?: string, message?: string }} */ (e);
    if (fachlich?.status === 422) return res.status(422).json({ error: fachlich.message, code: fachlich.code });
    console.error('[zuzahlung/korrektur]', e);
    return res.status(500).json({ error: 'Server-Fehler: ' + (e instanceof Error ? e.message : String(e)) });
  }
});

// ---------------------------------------------------------------------------
// GET /zuzahlung/guthaben?patient_id=…
// ---------------------------------------------------------------------------
router.get('/zuzahlung/guthaben', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;

    let q = supabase
      .from('zuzahlung_guthaben')
      .select('id, patient_id, quelle_prescription_id, betrag_eur, rest_eur, status, notiz, created_at')
      .eq('owner_id', auth.tenantId)
      .in('status', ['offen', 'teilweise_verrechnet'])
      .order('created_at', { ascending: true });

    if (req.query.patient_id) q = q.eq('patient_id', req.query.patient_id);

    const { data, error } = await q;
    if (error) return res.status(500).json({ error: error.message });

    const summe = r2((data || []).reduce((/** @type {number} */ s, /** @type {any} */ g) => s + Number(g.rest_eur || 0), 0));
    return res.json({ guthaben: data || [], summe_eur: summe });
  } catch (e) {
    console.error('[zuzahlung/guthaben]', e);
    return res.status(500).json({ error: 'Server-Fehler: ' + (e instanceof Error ? e.message : String(e)) });
  }
});

// ---------------------------------------------------------------------------
// POST /zuzahlung/guthaben/:id/verrechnen
// ---------------------------------------------------------------------------
router.post('/zuzahlung/guthaben/:id/verrechnen', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;

    const { prescription_id } = req.body || {};
    if (!prescription_id) return res.status(400).json({ error: 'prescription_id fehlt.' });

    const { data: gh, error: ghErr } = await supabase
      .from('zuzahlung_guthaben')
      .select('id, owner_id, patient_id, betrag_eur, rest_eur, status')
      .eq('id', req.params.id)
      .maybeSingle();
    if (ghErr) return res.status(500).json({ error: ghErr.message });
    if (!gh) return res.status(404).json({ error: 'Guthaben nicht gefunden.' });
    if (gh.owner_id !== auth.tenantId) return res.status(403).json({ error: 'Kein Zugriff.' });
    if (!(Number(gh.rest_eur) > 0)) {
      return res.status(409).json({ error: 'Dieses Guthaben ist bereits aufgebraucht.' });
    }

    const { data: zielRaw, error: zErr } = await supabase
      .from('prescriptions')
      .select('id, owner_id, patient_id, business_id, anzahl_einheiten, zuzahlung_eur, '
        + 'zuzahlung_befreit, abrechnung_status, belegnummer, rezeptart, '
        + 'therapie_bereich, is_blanko, heilmittel_position, ergaenzend_position, heilmittel_items')
      .eq('id', prescription_id)
      .maybeSingle();
    if (zErr) return res.status(500).json({ error: zErr.message });
    if (!zielRaw) return res.status(404).json({ error: 'Zielverordnung nicht gefunden.' });
    /** @type {any} */
    const ziel = zielRaw;
    if (ziel.owner_id !== auth.tenantId) return res.status(403).json({ error: 'Kein Zugriff.' });

    // Das Guthaben gehoert dem Patienten. Es auf einen anderen zu buchen waere
    // eine stille Umverteilung zwischen zwei Menschen.
    if (ziel.patient_id !== gh.patient_id) {
      return res.status(409).json({
        error: 'Das Guthaben gehoert zu einem anderen Patienten und kann hier nicht '
          + 'angerechnet werden.',
      });
    }

    const riegel = korrekturErlaubt(ziel);
    if (!riegel.erlaubt) return res.status(riegel.status ?? 409).json({ error: riegel.grund });
    // Ziel ohne gesetzliche Zuzahlung (Privat, Selbstzahler, BG): nichts, worauf das Guthaben angerechnet werden kann (gkv-302 16.12.2026).
    if (!hatGesetzlicheZuzahlung(ziel)) return res.status(422).json({ error: KEINE_GESETZLICHE_ZUZAHLUNG });

    const sperre = ergoGeldsperre(ziel, await sectorFuer(auth.tenantId, auth.profile.sector));
    if (sperre) return res.status(422).json({ error: sperre.message, code: sperre.code });

    const plan = verrechnungsBetrag({ rest: gh.rest_eur, zielSoll: ziel.zuzahlung_eur });
    if (plan.betrag <= 0) {
      return res.status(409).json({
        error: 'Diese Verordnung fordert keine Zuzahlung — es gibt nichts anzurechnen.',
      });
    }

    const { data: korr, error: kErr } = await supabase
      .from('zuzahlung_korrekturen')
      .insert({
        owner_id: auth.tenantId,
        business_id: ziel.business_id || null,
        patient_id: ziel.patient_id,
        prescription_id: ziel.id,
        alt_betrag_eur: ziel.zuzahlung_eur,
        neu_betrag_eur: plan.neuesZielSoll,
        alt_einheiten: ziel.anzahl_einheiten ?? null,
        neu_einheiten: null,
        grund_code: 'guthaben_verrechnung',
        grund: `Guthaben aus frueherer Verordnung angerechnet (${plan.betrag.toFixed(2)} EUR).`,
        guthaben_id: gh.id,
        erfasst_von: auth.user.id,
      })
      .select('id')
      .single();
    if (kErr) return res.status(500).json({ error: 'Protokoll: ' + kErr.message });

    const { data: upd, error: uErr } = await supabase
      .from('prescriptions')
      .update({ zuzahlung_eur: plan.neuesZielSoll })
      .eq('id', ziel.id)
      .eq('owner_id', auth.tenantId)
      .is('belegnummer', null)
      .select('id');
    if (uErr) return res.status(500).json({ error: uErr.message });
    if (!upd || upd.length === 0) {
      return res.status(409).json({
        error: 'Die Zielverordnung wurde zwischenzeitlich abgerechnet. Es wurde nichts angerechnet.',
      });
    }

    // Zuletzt das Guthaben abschreiben. Der Trigger setzt den Status selbst.
    const { error: ghUpdErr } = await supabase
      .from('zuzahlung_guthaben')
      .update({ rest_eur: plan.neuerRest })
      .eq('id', gh.id)
      .eq('rest_eur', gh.rest_eur);   // niemand darf dazwischen dasselbe verrechnet haben
    if (ghUpdErr) return res.status(500).json({ error: 'Guthaben: ' + ghUpdErr.message });

    return res.status(200).json({
      korrektur_id: korr.id,
      verrechnet_eur: plan.betrag,
      neues_soll_eur: plan.neuesZielSoll,
      guthaben_rest_eur: plan.neuerRest,
    });
  } catch (e) {
    console.error('[zuzahlung/guthaben/verrechnen]', e);
    return res.status(500).json({ error: 'Server-Fehler: ' + (e instanceof Error ? e.message : String(e)) });
  }
});

export default router;
