/**
 * api-backend/lib/ergo-blanko-behandlung.js
 *
 * Fachregeln für die Blanko-Behandlung in der Ergotherapie (§ 125a SGB V, Scheibe E9b Teil 1):
 * - Heilmittelwahl je Diagnosegruppe (SB1, PS3, PS4) — Codes ausschließlich aus ergo-125a.js (B-04, B-29, B-43)
 * - Leistungsintervalle je Termin: 30–180 Min (2–12 ZI à 15 Min), höchstens 1 ZI Vor-/Nachbereitung (B-11, B-12)
 * - Beratung im häuslichen/sozialen Umfeld: höchstens 2 Termine je Blankoverordnung (B-19)
 * - Ampel je Blankoverordnung inkl. Vor-/Nachbereitung, nicht bei LHB/BVB (B-13 bis B-18, G-47, G-48)
 */

import { ERGO_125A_POSITIONS_2026, blankoHeilmittelFuerDg } from '../billing/codes/ergo-125a.js';
import { berlinHeute } from './berlin-tag.js';

/** Ampelgrenzen in Zeitintervallen à 15 Min inkl. Vor-/Nachbereitung (Anlage 1, Abschnitt C 1.4). */
export const AMPEL_GRENZEN = Object.freeze({
  SB1: Object.freeze({ gruenMax: 128, gelbMax: 176, rotAb: 177 }),
  PS3: Object.freeze({ gruenMax: 176, gelbMax: 200, rotAb: 201 }),
  PS4: Object.freeze({ gruenMax: 176, gelbMax: 200, rotAb: 201 }),
});

/** @param {unknown} dg */
const normDg = (dg) => String(dg ?? '').trim().toUpperCase().replace(/\s+/g, '').replace(/-?[A-D]$/, '');

/** @param {unknown} code */
const normCode = (code) => String(code ?? '').trim().toUpperCase();

const POS_BY_CODE = new Map();
for (const p of ERGO_125A_POSITIONS_2026) {
  POS_BY_CODE.set(p.hpnr, p);
  POS_BY_CODE.set(p.x, p);
}

const BERATUNG_CODES = new Set(
  ERGO_125A_POSITIONS_2026
    .filter((p) => /Beratung zur Integration/i.test(p.label))
    .flatMap((p) => [p.hpnr, p.x]),
);

const OHNE_ZI_CODES = new Set(
  ERGO_125A_POSITIONS_2026
    .filter((p) => p.dauer === null)
    .flatMap((p) => [p.hpnr, p.x]),
);

/** Gehört der Code zur Beratung zur Integration in das häusliche/soziale Umfeld (B-19)? @param {unknown} code */
export function istBeratung125a(code) {
  return BERATUNG_CODES.has(normCode(code));
}

/** Zählt diese § 125a-Position keine Zeitintervalle (z. B. Thermische Anwendung 54341, Schiene, B-29)? @param {unknown} code */
export function istOhneZi125a(code) {
  return OHNE_ZI_CODES.has(normCode(code));
}

/**
 * Prüft die gewählten Heilmittel (`prescriptions.heilmittel_items`) einer Ergo-Blankoverordnung.
 * Speichert keine festen Einheiten und schlägt nichts vor.
 *
 * @param {unknown} items
 * @param {{ diagnosegruppe?: unknown }} [opts]
 * @returns {{ ok: true, items: Array<{ code: string, bezeichnung: string }> | null, summeEinheiten: null } | { ok: false, status: 422, error: string }}
 */
export function pruefeBlankoHeilmittelAuswahl(items, { diagnosegruppe } = {}) {
  if (items === null || items === undefined) {
    return { ok: true, items: null, summeEinheiten: null };
  }
  if (!Array.isArray(items)) {
    return { ok: false, status: 422, error: 'Ungültiges Format für Heilmittel-Positionen: Array oder null erwartet.' };
  }
  if (items.length === 0) {
    return { ok: true, items: null, summeEinheiten: null };
  }
  if (items.length > 10) {
    return { ok: false, status: 422, error: 'Maximal 10 Heilmittel je Blankoverordnung zulässig.' };
  }

  const dg = normDg(diagnosegruppe);
  const erlaubt = blankoHeilmittelFuerDg(dg, { mitTelemed: false, mitUebergreifend: false, mitSchiene: false });
  if (!erlaubt.length) {
    return {
      ok: false,
      status: 422,
      error: `Für Diagnosegruppe „${dg || 'unbekannt'}“ ist keine Blankoverordnung nach § 125a zulässig (nur SB1, PS3 und PS4).`,
    };
  }
  const erlaubtByCode = new Map();
  for (const p of erlaubt) {
    erlaubtByCode.set(p.hpnr, p);
    erlaubtByCode.set(p.x, p);
  }

  const gesehen = new Set();
  /** @type {Array<{ code: string, bezeichnung: string }>} */
  const bereinigt = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || typeof it !== 'object' || Array.isArray(it)) {
      return { ok: false, status: 422, error: `Heilmittel an Position ${i + 1} ist kein gültiges Objekt.` };
    }
    const rohCode = normCode(/** @type {any} */ (it).code);
    const pos = erlaubtByCode.get(rohCode);
    if (!pos) {
      return {
        ok: false,
        status: 422,
        error: `Position „${rohCode || 'leer'}“ ist für eine Blankoverordnung in ${dg} nicht zulässig.`,
      };
    }
    if (gesehen.has(pos.hpnr)) {
      return { ok: false, status: 422, error: `Die Position „${pos.hpnr}“ darf nicht mehrfach gewählt werden.` };
    }
    gesehen.add(pos.hpnr);
    bereinigt.push({ code: pos.hpnr, bezeichnung: pos.label });
  }

  return { ok: true, items: bereinigt, summeEinheiten: null };
}

/**
 * Zählt abgeschlossene Beratungstermine im häuslichen/sozialen Umfeld auf dieser Blankoverordnung (B-19).
 *
 * @param {any[]} sitzungen
 * @param {any[]} heilmittelItems
 * @param {{ ohneBookingId?: string | null }} [opts]
 */
export function zaehleBeratungsTermine(sitzungen, heilmittelItems, { ohneBookingId = null } = {}) {
  const items = Array.isArray(heilmittelItems) ? heilmittelItems : [];
  let anzahl = 0;
  for (const s of Array.isArray(sitzungen) ? sitzungen : []) {
    if (!s || (s.status !== 'done' && s.status !== 'completed')) continue;
    if (ohneBookingId && s.booking_id === ohneBookingId) continue;
    if (!Array.isArray(s.leistungen)) continue;
    const hatBeratung = s.leistungen.some((/** @type {any} */ l) => {
      const idx = Number(l?.heilmittel_index);
      const item = Number.isInteger(idx) ? items[idx] : null;
      return item && istBeratung125a(item.code) && Number(l?.intervalle) > 0;
    });
    if (hatBeratung) anzahl++;
  }
  return anzahl;
}

/** Blankoverordnung der Ergotherapie (§ 125a)? @param {any} rx */
export const istErgoBlankoVerordnung = (rx) => !!rx && (rx.is_blanko === true || rx.rezept_typ === 'blanko') && /^ergo/i.test(String(rx.therapie_bereich || ''));

/**
 * Schon erbrachte Therapiezeit an einem Berliner Kalendertag, ohne Vor- und Nachbereitung. Warum: Die 180 Minuten gelten
 * je Tag, auch bei zwei Terminen. Zuerst benutzt: booking/sitzung-abschliessen.js.
 * @param {any[]} sitzungen @param {string} tag  JJJJ-MM-TT @param {{ ohneBookingId?: string | null }} [opts]
 */
export function intervalleAmTag(sitzungen, tag, { ohneBookingId = null } = {}) {
  let summe = 0;
  for (const s of Array.isArray(sitzungen) ? sitzungen : []) {
    if (!['done', 'completed'].includes(s?.status) || !Array.isArray(s.leistungen) || !s.done_at) continue;
    if ((ohneBookingId && s.booking_id === ohneBookingId) || berlinHeute(new Date(s.done_at)) !== tag) continue;
    for (const l of s.leistungen) summe += Number.isInteger(l?.intervalle) && l.intervalle > 0 ? l.intervalle : 0;
  }
  return summe;
}

const ERLAUBTE_SCHLUESSEL = new Set(['heilmittel_index', 'intervalle', 'vor_nachbereitung']);

/**
 * Prüft `leistungen` für den Abschluss eines Blanko-Termins (B-11, B-12, B-19, B-29, Trigger 0204).
 *
 * @param {unknown} leistungen
 * @param {{ heilmittelItems?: any[] | null, diagnosegruppe?: unknown, bisherigeBeratungsTermine?: number, intervalleAmSelbenTag?: number }} [opts]
 * @returns {{ ok: true, leistungen: Array<{ heilmittel_index: number, intervalle: number, vor_nachbereitung: boolean }> } | { ok: false, status: 422, error: string }}
 */
export function pruefeBlankoLeistungen(leistungen, { heilmittelItems = null, diagnosegruppe = null, bisherigeBeratungsTermine = 0, intervalleAmSelbenTag = 0 } = {}) {
  if (!Array.isArray(leistungen) || leistungen.length === 0) {
    return { ok: false, status: 422, error: 'Bitte mindestens eine Leistung mit 30 bis 180 Minuten Therapiezeit angeben.' };
  }
  const items = Array.isArray(heilmittelItems) ? heilmittelItems : null;
  const erlaubtFuerDg = diagnosegruppe
    ? new Set(blankoHeilmittelFuerDg(diagnosegruppe, { mitTelemed: false, mitUebergreifend: false, mitSchiene: false }).flatMap((p) => [p.hpnr, p.x]))
    : null;

  const gesehen = new Set();
  let summeIntervalle = 0;
  let vnAnzahl = 0;
  let hatBeratung = false;
  /** @type {Array<{ heilmittel_index: number, intervalle: number, vor_nachbereitung: boolean }>} */
  const bereinigt = [];

  for (const e of leistungen) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) {
      return { ok: false, status: 422, error: 'Ungültiger Leistungseintrag.' };
    }
    const keys = Object.keys(e);
    if (keys.some((k) => !ERLAUBTE_SCHLUESSEL.has(k))) {
      return { ok: false, status: 422, error: 'Leistungseintrag enthält unzulässige Felder.' };
    }
    const idx = /** @type {any} */ (e).heilmittel_index;
    const intervalle = /** @type {any} */ (e).intervalle;
    const vn = /** @type {any} */ (e).vor_nachbereitung;

    if (!Number.isInteger(idx) || idx < 0 || idx > 9 || gesehen.has(idx)) {
      return { ok: false, status: 422, error: 'Ungültige oder doppelte Heilmittelzuordnung.' };
    }
    if (!Number.isInteger(intervalle) || intervalle < 0 || intervalle > 12) {
      if (typeof intervalle === 'number' && Number.isFinite(intervalle) && intervalle > 12) {
        return { ok: false, status: 422, error: 'Die Therapiezeit pro Termin darf höchstens 180 Minuten betragen.' };
      }
      return { ok: false, status: 422, error: 'Therapiezeit nur in ganzen 15-Minuten-Schritten zwischen 30 und 180 Minuten.' };
    }
    if (typeof vn !== 'boolean') {
      return { ok: false, status: 422, error: 'Ungültige Angabe für Vor- und Nachbereitung.' };
    }
    if (items) {
      if (idx >= items.length) {
        return { ok: false, status: 422, error: 'Das gewählte Heilmittel ist an dieser Blankoverordnung nicht hinterlegt.' };
      }
      const code = normCode(items[idx]?.code);
      if (erlaubtFuerDg && !erlaubtFuerDg.has(code)) {
        return { ok: false, status: 422, error: `Position „${code}“ ist für diese Diagnosegruppe nicht zulässig.` };
      }
      if (istOhneZi125a(code)) {
        if (intervalle !== 0) {
          return { ok: false, status: 422, error: `Position „${code}“ zählt keine Zeitintervalle (0 Intervalle erforderlich).` };
        }
        if (vn) {
          return { ok: false, status: 422, error: 'Vor- und Nachbereitung gehört zu einer Leistung mit Zeitintervallen.' };
        }
      } else if (istBeratung125a(code) && intervalle > 0) {
        hatBeratung = true;
      }
    }
    gesehen.add(idx);
    summeIntervalle += intervalle;
    if (vn) vnAnzahl++;
    bereinigt.push({ heilmittel_index: idx, intervalle, vor_nachbereitung: vn });
  }

  if (summeIntervalle < 2) {
    return { ok: false, status: 422, error: 'Die Therapiezeit pro Termin muss mindestens 30 Minuten betragen.' };
  }
  if (summeIntervalle > 12) {
    return { ok: false, status: 422, error: 'Die Therapiezeit pro Termin darf höchstens 180 Minuten betragen.' };
  }
  if (summeIntervalle + intervalleAmSelbenTag > 12) {
    return { ok: false, status: 422, error: `An einem Tag sind höchstens 180 Minuten Therapiezeit zulässig. Heute sind schon ${intervalleAmSelbenTag * 15} Minuten eingetragen.` };
  }
  if (vnAnzahl > 1) {
    return { ok: false, status: 422, error: 'Vor- und Nachbereitung kann höchstens einmal pro Termin erfasst werden.' };
  }
  if (hatBeratung && Number(bisherigeBeratungsTermine) >= 2) {
    return {
      ok: false,
      status: 422,
      error: 'Die Beratung zur Integration in das häusliche und soziale Umfeld ist höchstens an zwei Terminen je Blankoverordnung zulässig.',
    };
  }

  return { ok: true, leistungen: bereinigt };
}

/**
 * Berechnet den Ampelstand einer Ergo-Blankoverordnung (B-13 bis B-18, G-47, G-48).
 * Gezählt werden alle Zeitintervalle abgeschlossener Termine samt Vor- und Nachbereitung.
 * Bei LHB/BVB gilt die Ampel nicht (Anlage 1, Abschnitt C 1.4).
 *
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
    return {
      gilt: false,
      grund: 'lhb_bvb',
      zi,
      phase: null,
      roteZi: 0,
      grenzen: null,
      hinweis: 'Bei LHB/BVB gilt die Ampel nicht.',
    };
  }

  const grenzen = AMPEL_GRENZEN[/** @type {'SB1' | 'PS3' | 'PS4'} */ (dg)] || null;
  if (!grenzen) {
    return { gilt: false, grund: 'dg_unbekannt', zi, phase: null, roteZi: 0, grenzen: null, hinweis: '' };
  }

  if (zi <= grenzen.gruenMax) {
    return { gilt: true, grund: null, zi, phase: 'gruen', roteZi: 0, grenzen, hinweis: '' };
  }
  if (zi <= grenzen.gelbMax) {
    return {
      gilt: true,
      grund: null,
      zi,
      phase: 'gelb',
      roteZi: 0,
      grenzen,
      hinweis: 'Gelbe Phase: Die Krankenkasse kann die Praxis informieren.',
    };
  }
  const roteZi = zi - grenzen.gelbMax;
  return {
    gilt: true,
    grund: null,
    zi,
    phase: 'rot',
    roteZi,
    grenzen,
    hinweis: `Rote Phase (${roteZi} ZI): Die Krankenkasse zieht 9 % auf die Zeitintervalle der roten Phase ab.`,
  };
}
