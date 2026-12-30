/**
 * ergo-blanko-behandlung.js — Blankoverordnung Ergotherapie (§ 125a SGB V, Scheibe E9b Teil 1):
 * - Feste kurze Heilmittel-Liste je Diagnosegruppe (SB1, PS3, PS4), gespiegelt aus api-backend/billing/codes/ergo-125a.js
 * - Ampel (Balken mit Zahl und Wort, Grenzfälle SB1 128/176, PS3/PS4 176/200, LHB/BVB ausgenommen)
 * - Leistungsintervalle beim Terminabschluss (15-Min-Schritte, 30–180 Min, Vor-/Nachbereitung Vorgabe an)
 * - Beratung im häuslichen/sozialen Umfeld: höchstens 2 Termine je Blankoverordnung (B-19)
 * - „Behandlung beenden“; die Arztpraxis ist nur bei einem Abbruch zu informieren (B-40)
 * - Alt-Box-Fallback, falls `prescription_sessions.leistungen` noch fehlt
 */
'use strict';

import { alsBerlinDatum } from './berlin-datum.js';
import { emit } from './signal.js?v=20260813';

/**
 * Spiegel der wählbaren § 125a-Positionen aus `api-backend/billing/codes/ergo-125a.js`
 * (ohne Telemedizin, ohne 54503, ohne Diagnostik/Bericht/Hausbesuch).
 * Exakte Übereinstimmung wird in `module/ergo-blanko-behandlung.test.js` gegen `ergo-125a.js` geprüft.
 */
export const ERGO_125A_BROWSER_POSITIONEN = Object.freeze([
  { hpnr: '54142', x: 'X4142', heilmittel: 'MFB', dauer: '15', kat: 'Einzeltherapie', kurz: 'MFB Einzel', label: 'Motorisch-funktionelle Behandlung: Einzelbehandlung (15 Min)' },
  { hpnr: '54144', x: 'X4144', heilmittel: 'HLT', dauer: '15', kat: 'Einzeltherapie', kurz: 'HLT Einzel', label: 'Ergotherapeutisches Hirnleistungstraining: Einzelbehandlung (15 Min)' },
  { hpnr: '54145', x: 'X4145', heilmittel: 'PFB', dauer: '15', kat: 'Einzeltherapie', kurz: 'PFB Einzel', label: 'Psychisch-funktionelle Behandlung: Einzelbehandlung (15 Min)' },
  { hpnr: '54147', x: 'X4147', heilmittel: 'MFB', dauer: '15', kat: 'Einzeltherapie', kurz: 'MFB Beratung Umfeld', label: 'Motorisch-funktionelle Behandlung: Beratung zur Integration in das häusliche und soziale Umfeld (15 Min)' },
  { hpnr: '54149', x: 'X4149', heilmittel: 'PFB', dauer: '15', kat: 'Einzeltherapie', kurz: 'PFB Beratung Umfeld', label: 'Psychisch-funktionelle Behandlung: Beratung zur Integration in das häusliche und soziale Umfeld (15 Min)' },
  { hpnr: '54152', x: 'X4152', heilmittel: 'HLT', dauer: '15', kat: 'Einzeltherapie', kurz: 'HLT Beratung Umfeld', label: 'Ergotherapeutisches Hirnleistungstraining: Beratung zur Integration in das häusliche und soziale Umfeld (15 Min)' },
  { hpnr: '54245', x: 'X4245', heilmittel: 'MFB', dauer: '15', kat: 'Parallelbehandlung', kurz: 'MFB Parallel (2 Pat.)', label: 'Motorisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) (15 Min)' },
  { hpnr: '54247', x: 'X4247', heilmittel: 'HLT', dauer: '15', kat: 'Parallelbehandlung', kurz: 'HLT Parallel (2 Pat.)', label: 'Ergotherapeutisches Hirnleistungstraining: Parallelbehandlung (2 Patienten) (15 Min)' },
  { hpnr: '54248', x: 'X4248', heilmittel: 'PFB', dauer: '15', kat: 'Parallelbehandlung', kurz: 'PFB Parallel (2 Pat.)', label: 'Psychisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) (15 Min)' },
  { hpnr: '54249', x: 'X4249', heilmittel: 'MFB', dauer: '15', kat: 'Gruppentherapie', kurz: 'MFB Gruppe (3–6 Pat.)', label: 'Motorisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) (15 Min)' },
  { hpnr: '54251', x: 'X4251', heilmittel: 'HLT', dauer: '15', kat: 'Gruppentherapie', kurz: 'HLT Gruppe (3–6 Pat.)', label: 'Ergotherapeutisches Hirnleistungstraining: Gruppenbehandlung (3-6 Patienten) (15 Min)' },
  { hpnr: '54252', x: 'X4252', heilmittel: 'PFB', dauer: '15', kat: 'Gruppentherapie', kurz: 'PFB Gruppe (3–6 Pat.)', label: 'Psychisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) (15 Min)' },
  { hpnr: '54341', x: 'X4341', heilmittel: null, dauer: null, kat: 'Thermische Anwendung', kurz: 'Thermische Anwendung', label: 'Thermische Anwendung (Wärme oder Kälte)' },
  { hpnr: '54445', x: 'X4445', heilmittel: null, dauer: null, kat: 'Schiene', kurz: 'Schiene (bis 400 €)', label: 'Ergotherapeutische temporäre Schiene (ohne Kostenvoranschlag bis 400,00 €)' },
  { hpnr: '54446', x: 'X4446', heilmittel: null, dauer: null, kat: 'Schiene', kurz: 'Schiene (ab 400,01 € nach KV)', label: 'Ergotherapeutische temporäre Schiene (nach Kostenvoranschlag ab 400,01 €)' },
]);

const DG_REGELN = Object.freeze({
  SB1: Object.freeze({ vorrangig: Object.freeze(['MFB']), thermo: true, schiene: true }),
  PS3: Object.freeze({ vorrangig: Object.freeze(['PFB', 'HLT']), thermo: false, schiene: false }),
  PS4: Object.freeze({ vorrangig: Object.freeze(['HLT', 'PFB']), thermo: false, schiene: false }),
});

export const AMPEL_GRENZEN = Object.freeze({
  SB1: Object.freeze({ gruenMax: 128, gelbMax: 176, rotAb: 177 }),
  PS3: Object.freeze({ gruenMax: 176, gelbMax: 200, rotAb: 201 }),
  PS4: Object.freeze({ gruenMax: 176, gelbMax: 200, rotAb: 201 }),
});

export const UPDATE_NOETIG_HINWEIS = 'Für Blanko-Leistungen ist zuerst das Datenbank-Update nötig.';
export const BEENDEN_FRAGE = 'Behandlung beenden? Bei einem Abbruch bitte die verordnende Arztpraxis informieren. Auf der Verordnung muss der Abbruch nicht stehen.';

const MINUTEN_SCHRITTE = Object.freeze([15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180]);

const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const normDg = (/** @type {unknown} */ dg) => String(dg ?? '').trim().toUpperCase().replace(/\s+/g, '').replace(/-?[A-D]$/, '');
const normCode = (/** @type {unknown} */ c) => String(c ?? '').trim().toUpperCase();

const POS_BY_CODE = new Map();
for (const p of ERGO_125A_BROWSER_POSITIONEN) {
  POS_BY_CODE.set(p.hpnr, p);
  POS_BY_CODE.set(p.x, p);
}

const BERATUNG_CODES = new Set(
  ERGO_125A_BROWSER_POSITIONEN
    .filter((p) => /Beratung zur Integration/i.test(p.label))
    .flatMap((p) => [p.hpnr, p.x]),
);

const OHNE_ZI_CODES = new Set(
  ERGO_125A_BROWSER_POSITIONEN
    .filter((p) => p.dauer === null)
    .flatMap((p) => [p.hpnr, p.x]),
);

/** @param {unknown} code */
export const istBeratungCode = (code) => BERATUNG_CODES.has(normCode(code));

/** @param {unknown} code */
export const istOhneZiCode = (code) => OHNE_ZI_CODES.has(normCode(code));

/** @param {any} rx */
export function istErgoBlankoRx(rx) {
  if (!rx || typeof rx !== 'object') return false;
  const blanko = rx.is_blanko === true || rx.rezept_typ === 'blanko';
  if (!blanko) return false;
  return /^ergo/i.test(String(rx.therapie_bereich || ''));
}

/** @param {unknown} dg */
export function blankoPositionenFuerDg(dg) {
  const regel = DG_REGELN[/** @type {'SB1' | 'PS3' | 'PS4'} */ (normDg(dg))];
  if (!regel) return [];
  return ERGO_125A_BROWSER_POSITIONEN.filter((p) => {
    if (p.heilmittel && regel.vorrangig.includes(p.heilmittel)) return true;
    if (regel.thermo && p.kat === 'Thermische Anwendung') return true;
    return false;
  });
}

/** @param {unknown} code */
export function positionKurzname(code, fallback = '') {
  const pos = POS_BY_CODE.get(normCode(code));
  return pos ? `${pos.kurz} (${pos.hpnr})` : (fallback || String(code || ''));
}

/**
 * Zählt abgeschlossene Beratungstermine im häuslichen/sozialen Umfeld (B-19).
 * @param {any[]} sitzungen
 * @param {any[]} heilmittelItems
 * @param {{ ohneBookingId?: string | null }} [opts]
 */
export function zaehleBeratungsTermine(sitzungen, heilmittelItems, { ohneBookingId = null } = {}) {
  const items = Array.isArray(heilmittelItems) ? heilmittelItems : [];
  let n = 0;
  for (const s of Array.isArray(sitzungen) ? sitzungen : []) {
    if (!s || (s.status !== 'done' && s.status !== 'completed')) continue;
    if (ohneBookingId && s.booking_id === ohneBookingId) continue;
    if (!Array.isArray(s.leistungen)) continue;
    const hat = s.leistungen.some((/** @type {any} */ l) => {
      const idx = Number(l?.heilmittel_index);
      const it = Number.isInteger(idx) ? items[idx] : null;
      return it && istBeratungCode(it.code) && Number(l?.intervalle) > 0;
    });
    if (hat) n++;
  }
  return n;
}

/**
 * Welche `heilmittel_index`-Einträge sind bereits in abgeschlossenen Terminen verwendet (0208)?
 * @param {any[]} sitzungen
 * @returns {Set<number>}
 */
export function verwendeteHeilmittelIndizes(sitzungen) {
  /** @type {Set<number>} */
  const used = new Set();
  for (const s of Array.isArray(sitzungen) ? sitzungen : []) {
    if (!s || (s.status !== 'done' && s.status !== 'completed') || !Array.isArray(s.leistungen)) continue;
    for (const l of s.leistungen) {
      const idx = Number(l?.heilmittel_index);
      if (Number.isInteger(idx) && idx >= 0) used.add(idx);
    }
  }
  return used;
}

/**
 * Berechnet die Ampel für eine Ergo-Blankoverordnung (B-13 bis B-18, G-47, G-48).
 * @param {{ diagnosegruppe?: unknown, isLhbBvb?: boolean | null, sitzungen?: any[] | null }} opts
 */
export function berechneBlankoAmpel({ diagnosegruppe, isLhbBvb = false, sitzungen = [] }) {
  const dg = normDg(diagnosegruppe);
  let zi = 0;
  for (const s of Array.isArray(sitzungen) ? sitzungen : []) {
    if (!s || (s.status !== 'done' && s.status !== 'completed')) continue;
    if (!Array.isArray(s.leistungen)) continue;
    for (const l of s.leistungen) {
      const n = Number(l?.intervalle);
      if (Number.isInteger(n) && n > 0) zi += n;
      if (l?.vor_nachbereitung === true) zi += 1;
    }
  }
  if (isLhbBvb) {
    return { gilt: false, grund: 'lhb_bvb', zi, phase: null, wort: '', roteZi: 0, grenzen: null, hinweis: 'LHB/BVB: Ampel gilt nicht.' };
  }
  const grenzen = AMPEL_GRENZEN[/** @type {'SB1' | 'PS3' | 'PS4'} */ (dg)] || null;
  if (!grenzen) {
    return { gilt: false, grund: 'dg_unbekannt', zi, phase: null, wort: '', roteZi: 0, grenzen: null, hinweis: '' };
  }
  if (zi <= grenzen.gruenMax) {
    return { gilt: true, grund: null, zi, phase: 'gruen', wort: 'Grün', roteZi: 0, grenzen, hinweis: '' };
  }
  if (zi <= grenzen.gelbMax) {
    return {
      gilt: true, grund: null, zi, phase: 'gelb', wort: 'Gelb', roteZi: 0, grenzen,
      hinweis: 'Gelbe Phase: Die Krankenkasse kann die Praxis informieren.',
    };
  }
  const roteZi = zi - grenzen.gelbMax;
  return {
    gilt: true, grund: null, zi, phase: 'rot', wort: 'Rot', roteZi, grenzen,
    hinweis: `Rote Phase (${roteZi} ZI): Die Krankenkasse zieht 9 % auf die Zeitintervalle der roten Phase ab.`,
  };
}

/**
 * Reicht das Geladene für den Ampelstand? Ein erbrachter Termin ohne `leistungen` macht den Stand zu niedrig, das wäre
 * ein falsches Grün. @param {any[] | null | undefined} sitzungen
 */
export const ampelErmittelbar = (sitzungen) => Array.isArray(sitzungen)
  && sitzungen.every((s) => !['done', 'completed'].includes(s?.status) || Array.isArray(s.leistungen));

/**
 * Rendert den Ampel-Balken mit Zahl UND Wort (Farben ausschließlich über CSS-Variablen).
 * @param {any} rx
 * @param {any[] | null} [sitzungen]
 */
export function renderBlankoAmpelHtml(rx, sitzungen = null) {
  if (!rx) return '';
  const isLhbBvb = rx.is_lhb_bvb === true || rx.rezept_typ === 'lhb_bvb';
  const ampel = berechneBlankoAmpel({
    diagnosegruppe: rx.diagnosegruppe,
    isLhbBvb,
    sitzungen: sitzungen ?? rx.prescription_sessions ?? [],
  });
  if (ampel.grund === 'lhb_bvb') {
    return `<div class="blanko-ampel-hinweis" data-blanko-ampel-lhb>LHB/BVB: Ampel gilt nicht.${ampel.zi > 0 ? ` Bisher ${ampel.zi} ZI erfasst.` : ''}</div>`;
  }
  if (!ampel.gilt || !ampel.grenzen || !ampel.phase) return '';
  if (!ampelErmittelbar(sitzungen ?? rx.prescription_sessions ?? null)) {
    return '<p class="blanko-ampel-hinweis" data-blanko-ampel data-phase="unbekannt">Ampel nicht ermittelbar: Zu mindestens einem Termin fehlen die Leistungen.</p>';
  }

  const maxSkala = Math.max(ampel.grenzen.rotAb + 24, ampel.zi);
  const prozent = Math.min(100, Math.round((ampel.zi / maxSkala) * 100));
  const markeGelb = Math.round((ampel.grenzen.gruenMax / maxSkala) * 100);
  const markeRot = Math.round((ampel.grenzen.gelbMax / maxSkala) * 100);
  const phasenKlasse = ampel.phase === 'rot' ? 'ist-rot' : ampel.phase === 'gelb' ? 'ist-gelb' : 'ist-gruen';

  return `<div class="blanko-ampel-bar" data-blanko-ampel data-phase="${ampel.phase}">
    <div class="blanko-ampel-kopf">
      <span class="blanko-ampel-badge ${phasenKlasse}">${ampel.wort}</span>
      <span class="blanko-ampel-zahl"><strong>${ampel.zi} ZI</strong> (grün bis ${ampel.grenzen.gruenMax}, gelb bis ${ampel.grenzen.gelbMax}, rot ab ${ampel.grenzen.rotAb})</span>
    </div>
    <div class="blanko-ampel-track" role="meter" aria-label="Blanko-Ampel" aria-valuemin="0" aria-valuemax="${ampel.grenzen.gelbMax}" aria-valuenow="${ampel.zi}">
      <div class="blanko-ampel-fill ${phasenKlasse}" style="width:${prozent}%"></div>
      <span class="blanko-ampel-marker" style="left:${markeGelb}%" title="Gelb ab ${ampel.grenzen.gruenMax + 1} ZI"></span>
      <span class="blanko-ampel-marker" style="left:${markeRot}%" title="Rot ab ${ampel.grenzen.rotAb} ZI"></span>
    </div>
    ${ampel.hinweis ? `<p class="blanko-ampel-hinweis ${phasenKlasse}">${esc(ampel.hinweis)}</p>` : ''}
  </div>`;
}

/**
 * Formatiert die sofort sichtbare Zeitsumme im Abschlussfenster.
 * @param {{ therapieMin: number, vorNachbereitung: boolean }} o
 */
export function formatiereBlankoSumme({ therapieMin, vorNachbereitung }) {
  const min = Number(therapieMin) || 0;
  if (min <= 0) return '0 Minuten';
  return vorNachbereitung
    ? `${min} Minuten + 15 Minuten Vor- und Nachbereitung`
    : `${min} Minuten (ohne Vor- und Nachbereitung)`;
}

/**
 * Prüft die gewählten Termin-Leistungen im Browser vor dem Absenden (B-11, B-12, B-19, B-29).
 * @param {Array<{ heilmittel_index: number, intervalle: number, vor_nachbereitung: boolean }>} leistungen
 * @param {{ heilmittelItems?: any[] | null, bisherigeBeratungsTermine?: number, intervalleAmSelbenTag?: number }} [opts]
 */
export function pruefeBlankoTerminLeistungen(leistungen, { heilmittelItems = [], bisherigeBeratungsTermine = 0, intervalleAmSelbenTag = 0 } = {}) {
  if (!Array.isArray(leistungen) || leistungen.length === 0) {
    return { ok: false, error: 'Bitte Therapiezeit zwischen 30 und 180 Minuten wählen.' };
  }
  const items = Array.isArray(heilmittelItems) ? heilmittelItems : [];
  let summeIntervalle = 0;
  let vnAnzahl = 0;
  let hatBeratung = false;

  for (const e of leistungen) {
    const it = items[e.heilmittel_index];
    if (!it) return { ok: false, error: 'Ungültiges Heilmittel gewählt.' };
    if (istOhneZiCode(it.code)) {
      if (e.intervalle !== 0) return { ok: false, error: 'Thermische Anwendung bzw. Schiene zählt keine Zeitintervalle.' };
      if (e.vor_nachbereitung) return { ok: false, error: 'Vor- und Nachbereitung gehört zu einer Leistung mit Zeitintervallen.' };
    } else {
      if (!Number.isInteger(e.intervalle) || e.intervalle < 0 || e.intervalle > 12) {
        return { ok: false, error: 'Die Therapiezeit pro Termin darf höchstens 180 Minuten betragen.' };
      }
      if (istBeratungCode(it.code) && e.intervalle > 0) hatBeratung = true;
    }
    summeIntervalle += e.intervalle;
    if (e.vor_nachbereitung) vnAnzahl++;
  }

  if (summeIntervalle < 2) {
    return { ok: false, error: 'Die Therapiezeit pro Termin muss mindestens 30 Minuten betragen.' };
  }
  if (summeIntervalle > 12) {
    return { ok: false, error: 'Die Therapiezeit pro Termin darf höchstens 180 Minuten betragen.' };
  }
  if (summeIntervalle + intervalleAmSelbenTag > 12) {
    return { ok: false, error: `An einem Tag sind höchstens 180 Minuten Therapiezeit zulässig. Heute sind schon ${intervalleAmSelbenTag * 15} Minuten eingetragen.` };
  }
  if (vnAnzahl > 1) {
    return { ok: false, error: 'Vor- und Nachbereitung kann höchstens einmal pro Termin erfasst werden.' };
  }
  if (hatBeratung && Number(bisherigeBeratungsTermine) >= 2) {
    return { ok: false, error: 'Die Beratung zur Integration in das häusliche und soziale Umfeld ist höchstens an zwei Terminen je Blankoverordnung zulässig.' };
  }
  return { ok: true, error: '' };
}

/**
 * Lädt `prescription_sessions.leistungen` für eine Blankoverordnung fehlertolerant.
 * Auf einer älteren Praxis-Box ohne Spalte `leistungen` (42703 / PGRST204) bleibt die Maske bedienbar.
 *
 * @param {any} supabase
 * @param {string} prescriptionId
 * @returns {Promise<{ verfuegbar: boolean, spalteFehlt: boolean, sitzungen: any[] | null }>}  sitzungen null = nicht geladen
 */
export async function ladeBlankoLeistungen(supabase, prescriptionId) {
  if (!supabase || !prescriptionId) return { verfuegbar: false, spalteFehlt: false, sitzungen: [] };
  try {
    const { data, error } = await supabase
      .from('prescription_sessions')
      .select('id, booking_id, status, done_at, leistungen')
      .eq('prescription_id', prescriptionId);
    if (error) {
      const fehlt = ['42703', 'PGRST204'].includes(error.code) || /leistungen/i.test(String(error.message || ''));
      return { verfuegbar: !fehlt, spalteFehlt: fehlt, sitzungen: null };
    }
    return { verfuegbar: true, spalteFehlt: false, sitzungen: Array.isArray(data) ? data : [] };
  } catch {
    return { verfuegbar: true, spalteFehlt: false, sitzungen: null };
  }
}

/**
 * Lädt die Leistungen aller Blankoverordnungen einer Liste nach und setzt ihre Ampel. Warum: Die Akte lädt `leistungen` nicht
 * mit, weil die Abfrage auf einer älteren Praxis-Box sonst ganz ausfiele. Zuerst benutzt: Patientenakte (dashboard.js).
 * @param {any} supabase @param {any[]} rxs @param {ParentNode} [wurzel]
 */
export async function ladeBlankoAmpeln(supabase, rxs, wurzel = document) {
  await Promise.all((rxs || []).filter(istErgoBlankoRx).map(async (rx) => {
    const { sitzungen } = await ladeBlankoLeistungen(supabase, rx.id);
    const ziel = [...wurzel.querySelectorAll('[data-blanko-ampel-rx]')].find((el) => /** @type {HTMLElement} */ (el).dataset.blankoAmpelRx === String(rx.id));
    if (ziel) ziel.innerHTML = renderBlankoAmpelHtml(rx, sitzungen ?? []);
    if (ziel && !sitzungen) ziel.innerHTML = '<p class="blanko-ampel-hinweis" data-blanko-ampel data-phase="unbekannt">Ampel nicht ermittelbar.</p>';
  }));
}

/** Beendet, aber noch nirgends abgerechnet? @param {any} rx */
const istBeendetOffen = (rx) => rx.status === 'completed' && !rx.belegnummer && !rx.extern_abgerechnet_am && [null, undefined, 'bereit'].includes(rx.abrechnung_status);

/**
 * Was „Behandlung beenden“ schreibt. Wie beim letzten Termin einer normalen Verordnung wird sie abrechnungsbereit, außer es ist
 * nichts erbracht oder die Praxis hat den Stand schon von Hand gesetzt. Zuerst benutzt: mountBlankoSteuerung().
 * @param {any} rx @param {any[] | null} sitzungen
 */
export function beendenFelder(rx, sitzungen) {
  const erbracht = (sitzungen || []).some((/** @type {any} */ s) => s?.status === 'done');
  const bereit = erbracht && (rx.abrechnung_status ?? null) === null && !rx.abrechnung_status_manuell_am;
  return { status: 'completed', ...(bereit ? { abrechnung_status: 'bereit' } : {}) };
}

/**
 * War die Analyse geplant, steht aber an keinem Termin? Nach der Abrechnung lässt sie sich nicht nachfordern.
 * Zuerst benutzt: „Behandlung beenden“ in mountBlankoSteuerung(). @param {any} supabase @param {string} rxId
 * @returns {Promise<string>}  Satz für die Rückfrage oder ''
 */
export async function analyseErinnerung(supabase, rxId) {
  const satz = 'Im Therapieplan ist die Analyse (54003) geplant, an keinem Termin ist sie eingetragen. Wurde sie erbracht, bitte zuerst den Abschluss des ersten Termins zurücknehmen und mit Analyse neu abschließen. Nach der Abrechnung geht das nicht mehr.';
  const ungeprueft = { error: true, data: null };
  const [plan, analyse] = await Promise.all([
    supabase.from('prescriptions').select('therapieplan').eq('id', rxId).maybeSingle(),
    supabase.from('prescription_diagnostik').select('id').eq('prescription_id', rxId).eq('art', 'analyse').eq('status', 'done').limit(1),
  ]).catch(() => [ungeprueft, ungeprueft]);
  if (plan.error || analyse.error) return 'Ob eine geplante Analyse (54003) fehlt, konnte nicht geprüft werden.';
  return plan.data?.therapieplan?.analyse === true && !analyse.data?.length ? satz : '';
}

/**
 * Baut den Block für Heilmittel-Wahl, Ampel-Aktualisierung und „Behandlung beenden“
 * in der Verordnungs-Detailansicht (`module/verordnung-detail.js`).
 *
 * @param {HTMLElement} host
 * @param {{ supabase: any, apiBase: string, rx: any, sitzungen: any[] | null, spalteFehlt: boolean, frage?: any, toast?: any, neuLaden: () => Promise<any> }} o
 */
export function mountBlankoSteuerung(host, { supabase, apiBase, rx, sitzungen, spalteFehlt, frage, toast, neuLaden }) {
  if (!host || !istErgoBlankoRx(rx)) return;

  // Ampel in der Blanko-Karte mit den frisch geladenen `leistungen` nachziehen
  const karte = host.parentElement?.querySelector('.blanko-budget-card');
  if (!sitzungen && !spalteFehlt) {
    host.innerHTML = '<p class="blanko-hinweis-box" role="alert">Die Leistungen konnten nicht geladen werden. Ampel und Auswahl fehlen deshalb. Bitte neu laden.</p>';
    return;
  }
  if (karte && !spalteFehlt) {
    const altAmpel = karte.querySelector('[data-blanko-ampel], [data-blanko-ampel-lhb]');
    const neuHtml = renderBlankoAmpelHtml(rx, sitzungen);
    if (altAmpel) altAmpel.outerHTML = neuHtml;
    else if (neuHtml) karte.insertAdjacentHTML('beforeend', neuHtml);
  }

  const istEntwurf = rx.status === 'parsed';
  const istAktiv = rx.status === 'confirmed' || rx.status === 'in_therapy';
  const optionen = blankoPositionenFuerDg(rx.diagnosegruppe);
  const vorhanden = Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items : [];
  const gewaehlteCodes = new Set(vorhanden.map((/** @type {any} */ it) => normCode(it?.code)));
  const benutzteIndizes = verwendeteHeilmittelIndizes(sitzungen || []);
  const gesperrteCodes = new Set(
    vorhanden.filter((/** @type {any} */ _, /** @type {number} */ i) => benutzteIndizes.has(i)).map((/** @type {any} */ it) => normCode(it?.code)),
  );
  const beratungAnzahl = zaehleBeratungsTermine(sitzungen || [], vorhanden);

  const updateBanner = spalteFehlt
    ? `<p class="blanko-hinweis-box" role="status" data-blanko-update-hinweis>${esc(UPDATE_NOETIG_HINWEIS)}</p>`
    : '';

  const hmWahlHtml = !istEntwurf && optionen.length ? `
    <div class="blanko-hm-wahl" data-blanko-hm-wahl>
      <div class="blanko-hm-kopf">
        <strong>Heilmittel dieser Blankoverordnung (§ 125a, ${esc(normDg(rx.diagnosegruppe))})</strong>
        <span class="blanko-hm-meta">Beratung im Umfeld: ${beratungAnzahl} von 2 Terminen</span>
      </div>
      <div class="blanko-hm-liste">
        ${optionen.map((p) => {
          const an = gewaehlteCodes.has(p.hpnr);
          const gesperrt = gesperrteCodes.has(p.hpnr);
          return `<label class="blanko-hm-chip${an ? ' ist-aktiv' : ''}${gesperrt ? ' ist-gesperrt' : ''}">
            <input type="checkbox" data-blanko-hm-code="${p.hpnr}"${an ? ' checked' : ''}${gesperrt ? ' disabled' : ''}>
            <span>${esc(p.kurz)} <small>(${p.hpnr})</small>${gesperrt ? ' · verwendet' : ''}</span>
          </label>`;
        }).join('')}
      </div>
      <div class="blanko-hm-aktionen">
        <button type="button" class="btn-primary btn-sm" data-blanko-hm-speichern>Heilmittel speichern</button>
        ${istAktiv ? '<button type="button" class="btn-ghost btn-sm" data-blanko-beenden>Behandlung beenden</button>' : ''}
        ${istBeendetOffen(rx) ? '<button type="button" class="btn-ghost btn-sm" data-blanko-fortsetzen>Behandlung fortsetzen</button>' : ''}
      </div>
      <p class="blanko-hm-fehler" data-blanko-hm-fehler role="alert" hidden></p>
    </div>` : (istAktiv ? `<div class="blanko-hm-aktionen"><button type="button" class="btn-ghost btn-sm" data-blanko-beenden>Behandlung beenden</button></div>` : '');

  host.innerHTML = `${updateBanner}${hmWahlHtml}`;

  const fehlerEl = /** @type {HTMLElement | null} */ (host.querySelector('[data-blanko-hm-fehler]'));
  const zeigeFehler = (/** @type {string} */ text) => {
    if (!fehlerEl) return;
    fehlerEl.textContent = text;
    fehlerEl.hidden = !text;
  };

  // Heilmittel speichern → eigener Endpunkt: ändert nur die Auswahl, der Rest der Verordnung bleibt
  host.querySelector('[data-blanko-hm-speichern]')?.addEventListener('click', async (ev) => {
    const knopf = /** @type {HTMLButtonElement} */ (ev.currentTarget);
    zeigeFehler('');
    const ausgewaehlt = new Set(
      [...host.querySelectorAll('[data-blanko-hm-code]:checked')].map((el) => /** @type {HTMLInputElement} */ (el).dataset.blankoHmCode || ''),
    );
    // Bestehende (insbesondere verwendete) Reihenfolge behalten, neue hinten anhängen (0208).
    const neuItems = [];
    const drin = new Set();
    for (let i = 0; i < vorhanden.length; i++) {
      const code = normCode(vorhanden[i]?.code);
      if (benutzteIndizes.has(i) || ausgewaehlt.has(code)) {
        const pos = POS_BY_CODE.get(code);
        neuItems.push({ code: pos?.hpnr || code, bezeichnung: pos?.label || vorhanden[i]?.bezeichnung || code });
        drin.add(pos?.hpnr || code);
      }
    }
    for (const p of optionen) {
      if (ausgewaehlt.has(p.hpnr) && !drin.has(p.hpnr)) {
        neuItems.push({ code: p.hpnr, bezeichnung: p.label });
        drin.add(p.hpnr);
      }
    }

    knopf.disabled = true;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) { zeigeFehler('Bitte erneut anmelden.'); return; }
      const res = await fetch(`${apiBase}/rezept/${encodeURIComponent(rx.id)}/blanko-heilmittel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ expected_updated_at: rx.updated_at || null, heilmittel_items: neuItems }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        zeigeFehler(json?.error || 'Heilmittel konnten nicht gespeichert werden.');
        return;
      }
      toast?.('Heilmittel gespeichert.');
      emit('verordnungen:changed', { id: rx.id });
      await neuLaden();
    } catch {
      zeigeFehler('Heilmittel konnten nicht gespeichert werden. Bitte erneut versuchen.');
    } finally {
      knopf.disabled = false;
    }
  });

  // Versehentlich beendet: zurück in Behandlung, solange nichts abgerechnet ist.
  host.querySelector('[data-blanko-fortsetzen]')?.addEventListener('click', async () => {
    zeigeFehler('');
    const { data: offen, error } = await supabase
      .from('prescriptions')
      .update({ status: 'in_therapy', ...(rx.abrechnung_status === 'bereit' ? { abrechnung_status: null } : {}) })
      .eq('id', rx.id).eq('status', 'completed').is('belegnummer', null).is('extern_abgerechnet_am', null)
      .or('abrechnung_status.is.null,abrechnung_status.eq.bereit')
      .select('id');
    if (error || !offen?.length) { zeigeFehler('Die Behandlung konnte nicht fortgesetzt werden. Bitte neu laden.'); return; }
    toast?.('Die Verordnung ist wieder in Behandlung.');
    emit('verordnungen:changed', { id: rx.id, status: 'in_therapy' });
    await neuLaden();
  });

  // Behandlung beenden (B-40): Arzt informieren nur bei Abbruch. Erst danach wird abgerechnet (Vertrag § 9 Abs. 2).
  host.querySelector('[data-blanko-beenden]')?.addEventListener('click', async () => {
    zeigeFehler('');
    const erinnerung = await analyseErinnerung(supabase, rx.id);
    const ok = typeof frage === 'function' && await frage({ title: 'Behandlung beenden', message: [erinnerung, BEENDEN_FRAGE].filter(Boolean).join(' '), confirmText: 'Behandlung beenden', cancelText: 'Zurück' });
    if (!ok) return;
    const { data: beendet, error } = await supabase
      .from('prescriptions')
      .update(beendenFelder(rx, sitzungen))
      .eq('id', rx.id)
      .in('status', ['confirmed', 'in_therapy'])
      .select('id, abrechnung_status');
    if (error || !beendet?.length) {
      zeigeFehler('Die Behandlung konnte nicht beendet werden. Bitte erneut versuchen.');
      return;
    }
    toast?.(beendet[0]?.abrechnung_status === 'bereit' ? 'Behandlung beendet. Die Verordnung steht jetzt in der Abrechnung.' : 'Behandlung beendet.');
    emit('verordnungen:changed', { id: rx.id, status: 'completed' });
    await neuLaden();
  });
}

/* ── Abschlussfenster für Blanko-Termine (eingebaut in behandlungsdoku.js) ─── */

/**
 * Findet die verknüpfte Ergo-Blankoverordnung an einem Termin (sonst null).
 * @param {any} booking
 */
export function findeErgoBlankoRx(booking) {
  for (const s of booking?.prescription_sessions || []) {
    if (s?.status === 'cancelled') continue;
    const rx = s?.prescriptions;
    if (istErgoBlankoRx(rx)) return rx;
  }
  return null;
}

/**
 * Baut den HTML-Block für Blanko-Leistungen im vorhandenen Abschlussfenster (`#dokuFenster`).
 * Keine Zahl vorausgefüllt; Vor- und Nachbereitung standardmäßig an und abwählbar.
 *
 * @param {{ rx: any, sitzungen: any[] | null, spalteFehlt: boolean, bookingId: string }} o
 */
export function baueBlankoAbschlussBlock({ rx, sitzungen, spalteFehlt, bookingId }) {
  if (spalteFehlt) {
    return `<section class="blanko-abschluss-block" data-blanko-abschluss>
      <p class="blanko-hinweis-box" role="status" data-blanko-update-hinweis>${esc(UPDATE_NOETIG_HINWEIS)}</p>
    </section>`;
  }
  const items = Array.isArray(rx?.heilmittel_items) ? rx.heilmittel_items : [];
  if (!items.length) {
    return `<section class="blanko-abschluss-block" data-blanko-abschluss>
      <p class="blanko-hinweis-box" role="alert">Bitte zuerst an der Blankoverordnung die zulässigen Heilmittel wählen.</p>
    </section>`;
  }
  const beratungAnzahl = zaehleBeratungsTermine(sitzungen || [], items, { ohneBookingId: bookingId });

  const zeilenHtml = items.map((/** @type {any} */ it, /** @type {number} */ idx) => {
    const code = normCode(it?.code);
    const titel = positionKurzname(code, it?.bezeichnung);
    if (istOhneZiCode(code)) {
      return `<div class="blanko-abschluss-zeile" data-blanko-zeile="${idx}" data-ohne-zi="1">
        <div class="blanko-abschluss-name">${esc(titel)}</div>
        <label class="doku-haken"><input type="checkbox" data-blanko-ohne-zi="${idx}"> Erbracht (zählt keine Zeitintervalle)</label>
      </div>`;
    }
    const istBeratung = istBeratungCode(code);
    const beratungVoll = istBeratung && beratungAnzahl >= 2;
    return `<div class="blanko-abschluss-zeile" data-blanko-zeile="${idx}">
      <div class="blanko-abschluss-name">${esc(titel)}${istBeratung ? ` <span class="blanko-hm-meta">(${beratungAnzahl} von 2 Terminen)</span>` : ''}</div>
      ${beratungVoll ? '<p class="blanko-ampel-hinweis ist-rot" data-blanko-beratung-voll>Beratung im Umfeld: bereits 2 von 2 Terminen erbracht.</p>' : ''}
      <div class="blanko-min-reihe" role="group" aria-label="Minuten für ${esc(titel)}">
        ${MINUTEN_SCHRITTE.map((min) => `<button type="button" class="blanko-min-btn" data-blanko-min="${min}" data-hm-idx="${idx}" aria-pressed="false">${min}</button>`).join('')}
      </div>
    </div>`;
  }).join('');

  return `<section class="blanko-abschluss-block" data-blanko-abschluss>
    <div class="blanko-abschluss-titel">Erbrachte Leistungen (Blankoverordnung, Minuten)</div>
    ${zeilenHtml}
    <label class="doku-haken blanko-vn-zeile">
      <input type="checkbox" data-blanko-vn checked> Vor- und Nachbereitung (+ 15 Minuten)
    </label>
    <div class="blanko-summe" data-blanko-summe aria-live="polite">0 Minuten</div>
  </section>`;
}

/**
 * Verdrahtet die Minutenknöpfe, Vor-/Nachbereitung und Live-Summe im Abschlussfenster.
 * @param {HTMLElement} ov
 * @param {{ rx: any, sitzungen: any[] | null, spalteFehlt: boolean, bookingId: string, startzeit?: string | null }} o
 */
export function verdrahteBlankoAbschluss(ov, { rx, sitzungen, spalteFehlt, bookingId, startzeit = null }) {
  const items = Array.isArray(rx?.heilmittel_items) ? rx.heilmittel_items : [];
  const tag = startzeit ? alsBerlinDatum(startzeit) : null;
  const intervalleAmSelbenTag = (sitzungen || []).filter((s) => tag && ['done', 'completed'].includes(s?.status) && s.done_at
    && s.booking_id !== bookingId && alsBerlinDatum(s.done_at) === tag && Array.isArray(s.leistungen))
    .reduce((n, s) => n + s.leistungen.reduce((/** @type {number} */ m, /** @type {any} */ l) => m + (Number(l?.intervalle) || 0), 0), 0);
  const beratungAnzahl = zaehleBeratungsTermine(sitzungen || [], items, { ohneBookingId: bookingId });
  /** @type {Map<number, number>} index -> intervalle (0..12) */
  const gewaehlt = new Map();
  /** @type {Set<number>} */
  const ohneZiAktiv = new Set();

  const vnCb = /** @type {HTMLInputElement | null} */ (ov.querySelector('[data-blanko-vn]'));
  const summeEl = /** @type {HTMLElement | null} */ (ov.querySelector('[data-blanko-summe]'));

  const therapieMin = () => [...gewaehlt.values()].reduce((s, zi) => s + zi * 15, 0);
  const aktualisiereSumme = () => {
    if (!summeEl) return;
    summeEl.textContent = formatiereBlankoSumme({
      therapieMin: therapieMin(),
      vorNachbereitung: !!vnCb?.checked,
    });
  };

  ov.querySelectorAll('[data-blanko-min]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const el = /** @type {HTMLButtonElement} */ (btn);
      const idx = Number(el.dataset.hmIdx);
      const zi = Number(el.dataset.blankoMin) / 15;
      const aktuell = gewaehlt.get(idx) || 0;
      const neu = aktuell === zi ? 0 : zi;
      if (neu === 0) gewaehlt.delete(idx);
      else gewaehlt.set(idx, neu);
      ov.querySelectorAll(`[data-blanko-min][data-hm-idx="${idx}"]`).forEach((b) => {
        const aktiv = Number(/** @type {HTMLElement} */ (b).dataset.blankoMin) / 15 === neu;
        b.classList.toggle('ist-aktiv', aktiv);
        b.setAttribute('aria-pressed', String(aktiv));
      });
      aktualisiereSumme();
    });
  });

  ov.querySelectorAll('[data-blanko-ohne-zi]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const el = /** @type {HTMLInputElement} */ (cb);
      const idx = Number(el.dataset.blankoOhneZi);
      if (el.checked) ohneZiAktiv.add(idx);
      else ohneZiAktiv.delete(idx);
    });
  });

  // Zweiter Termin am selben Tag: Ob Vor- und Nachbereitung noch einmal zählt, ist nicht geregelt. Die Praxis entscheidet selbst.
  if (intervalleAmSelbenTag > 0 && vnCb) vnCb.checked = false;
  vnCb?.addEventListener('change', aktualisiereSumme);
  aktualisiereSumme();

  const leseLeistungen = () => {
    const vnAn = !!vnCb?.checked;
    let vnVergeben = false;
    /** @type {Array<{ heilmittel_index: number, intervalle: number, vor_nachbereitung: boolean }>} */
    const liste = [];
    for (let idx = 0; idx < items.length; idx++) {
      if (istOhneZiCode(items[idx]?.code)) {
        if (ohneZiAktiv.has(idx)) {
          liste.push({ heilmittel_index: idx, intervalle: 0, vor_nachbereitung: false });
        }
        continue;
      }
      const zi = gewaehlt.get(idx) || 0;
      if (zi > 0) {
        const mitVn = vnAn && !vnVergeben;
        if (mitVn) vnVergeben = true;
        liste.push({ heilmittel_index: idx, intervalle: zi, vor_nachbereitung: mitVn });
      }
    }
    return liste;
  };

  return {
    spalteFehlt,
    hatAenderung: () => gewaehlt.size > 0 || ohneZiAktiv.size > 0,
    leseLeistungen,
    pruefe: () => {
      if (spalteFehlt) return { ok: false, error: UPDATE_NOETIG_HINWEIS };
      if (!items.length) return { ok: false, error: 'Bitte zuerst an der Blankoverordnung die zulässigen Heilmittel wählen.' };
      return pruefeBlankoTerminLeistungen(leseLeistungen(), {
        heilmittelItems: items,
        bisherigeBeratungsTermine: beratungAnzahl,
        intervalleAmSelbenTag,
      });
    },
  };
}
