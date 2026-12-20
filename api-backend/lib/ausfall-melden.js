// Reine Tagesberechnung, Anruflisten-Filter und Fehlerübersetzung für „Ausfall melden“
// (Konsey 29.11.2026: konsey/tutanak/2026-11-29-ausfall-melden.md — Option B klein).
//
// Regeln (verbindlich):
//   - Zeitzone ausschließlich Europe/Berlin (inkl. Sommer-/Winterzeit & Mitternacht).
//   - Höchstens zwei Tage: HEUTE (solange das eigene Arbeitsfenster noch läuft oder bevorsteht)
//     und der NÄCHSTE Arbeitstag (an offenen Praxistagen, begrenzte Suche max. 14 Tage).
//   - Arbeitszeiten des Inhabers gelten NICHT als Öffnungszeiten — es zählen nur die eigenen
//     aktiven working_hours der Zielperson.
//   - Unklare/fehlende Daten → fail closed („Nicht gespeichert, Leitung anrufen.“).
//   - Anrufliste nach Meldung: nur Termine AB JETZT, laufende markiert.
import { standorteFuerTag, zeitInMinuten } from './standort-plan.js';

export const BERLIN_TZ = 'Europe/Berlin';
export const MAX_SUCHTAGE = 14;
export const FEHLER_UNKLAR = 'Nicht gespeichert, Leitung anrufen.';

const ISO_DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @param {unknown} v */
export function istUuid(v) {
  return typeof v === 'string' && UUID_RE.test(v.trim());
}

/** @param {unknown} v */
export function istIsoDatum(v) {
  if (typeof v !== 'string' || !ISO_DATUM_RE.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/**
 * Liefert Berliner Kalendertag ('YYYY-MM-DD') und Minuten seit Berliner Mitternacht (0..1439).
 * @param {Date | number | string} jetzt
 * @returns {{ datum: string, minuten: number } | null}
 */
export function berlinDatumUndMinuten(jetzt) {
  const d = jetzt instanceof Date ? jetzt : new Date(jetzt);
  if (Number.isNaN(d.getTime())) return null;
  const teile = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: BERLIN_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value])
  );
  const datum = `${teile.year}-${teile.month}-${teile.day}`;
  const stunde = Number(teile.hour);
  const minute = Number(teile.minute);
  if (!istIsoDatum(datum) || Number.isNaN(stunde) || Number.isNaN(minute)) return null;
  return { datum, minuten: (stunde % 24) * 60 + minute };
}

/**
 * Addiert Kalendertage (DST-sicher über UTC-Mittag).
 * @param {string} isoDatum
 * @param {number} tage
 * @returns {string}
 */
export function addiereKalendertage(isoDatum, tage) {
  const d = new Date(`${isoDatum}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

/**
 * Wochentag (0=Sonntag .. 6=Samstag) für ein ISO-Datum.
 * @param {string} isoDatum
 * @returns {number}
 */
export function wochentagIso(isoDatum) {
  return new Date(`${isoDatum}T12:00:00Z`).getUTCDay();
}

/**
 * @typedef {object} ArbeitszeitZeile
 * @property {string} user_id
 * @property {number} day_of_week
 * @property {string} start_time
 * @property {string} end_time
 * @property {boolean | null} [is_active]
 */

/**
 * @typedef {object} SondertagZeile
 * @property {string} date
 * @property {string} type
 * @property {string | null} [start_time]
 * @property {string | null} [end_time]
 * @property {string | null} [business_id]
 */

/**
 * Prüft für einen einzelnen Berliner Kalendertag, ob die Zielperson an mindestens einem
 * zugeordneten, offenen Standort ein gültiges Arbeitsfenster hat.
 * Arbeitszeiten des Inhabers werden bewusst NICHT als Rückfall genutzt (Konsey §2).
 *
 * @param {object} p
 * @param {string} p.datum
 * @param {string} p.zielId
 * @param {ArbeitszeitZeile[]} p.workingHours
 * @param {Array<import('./standort-plan.js').StandortPlanZeile>} [p.standortPlan]
 * @param {string[]} p.standortIds
 * @param {Map<string, number[]> | Record<string, number[]>} [p.closedDaysByBusiness]
 * @param {SondertagZeile[]} [p.customDays]
 * @returns {{ offen: boolean, endeMin: number, offeneStandortIds: string[] }}
 */
export function pruefeArbeitstag(p) {
  const {
    datum,
    zielId,
    workingHours = [],
    standortPlan = [],
    standortIds = [],
    closedDaysByBusiness = new Map(),
    customDays = [],
  } = p;

  const dow = wochentagIso(datum);
  const eigeneWh = (workingHours || []).filter(
    (w) => w && String(w.user_id) === String(zielId) && w.is_active !== false && Number(w.day_of_week) === dow
  );
  if (!eigeneWh.length) return { offen: false, endeMin: -1, offeneStandortIds: [] };

  const basisFenster = eigeneWh
    .map((w) => ({ von: zeitInMinuten(w.start_time), bis: zeitInMinuten(w.end_time) }))
    .filter((f) => f.von !== null && f.bis !== null && /** @type {number} */ (f.bis) > /** @type {number} */ (f.von));
  if (!basisFenster.length) return { offen: false, endeMin: -1, offeneStandortIds: [] };

  const erlaubteStandorte = new Set(standortIds.map(String));
  const planStandorte = standorteFuerTag(standortPlan, zielId, datum, standortIds)
    .map(String)
    .filter((id) => erlaubteStandorte.has(id));
  if (!planStandorte.length) return { offen: false, endeMin: -1, offeneStandortIds: [] };

  /** @param {string} bizId */
  const geschlosseneWochentage = (bizId) => {
    if (closedDaysByBusiness instanceof Map) return closedDaysByBusiness.get(bizId) || [];
    return (closedDaysByBusiness && closedDaysByBusiness[bizId]) || [];
  };

  /** @param {string} bizId */
  const sondertagFuer = (bizId) => {
    const amTag = (customDays || []).filter((c) => c && String(c.date).slice(0, 10) === datum);
    return amTag.find((c) => c.business_id && String(c.business_id) === bizId)
      || amTag.find((c) => !c.business_id)
      || null;
  };

  let maxEnde = -1;
  /** @type {string[]} */
  const offeneStandortIds = [];

  for (const bizId of planStandorte) {
    const cd = sondertagFuer(bizId);
    const istSonderGeschlossen = !!(cd && (cd.type === 'closed' || cd.type === 'holiday') && !cd.start_time && !cd.end_time);
    if (istSonderGeschlossen) continue;

    const istSonderOffen = !!(cd && cd.type === 'special' && cd.start_time && cd.end_time);
    const closedList = geschlosseneWochentage(bizId);
    if (!istSonderOffen && Array.isArray(closedList) && closedList.includes(dow)) continue;

    const sVon = istSonderOffen ? zeitInMinuten(cd.start_time) : null;
    const sBis = istSonderOffen ? zeitInMinuten(cd.end_time) : null;
    const tagesFenster = (istSonderOffen && sVon !== null && sBis !== null && sBis > sVon)
      ? [{ von: sVon, bis: sBis }]
      : basisFenster;

    // Optionale Zeitfenster aus employee_standort_plan für diesen Standort/Tag
    const relevantePlanZeilen = (standortPlan || []).filter((z) => {
      if (!z || String(z.employee_id) !== String(zielId) || String(z.business_id) !== bizId) return false;
      if (z.datum) return String(z.datum).slice(0, 10) === datum;
      return z.weekday !== null && z.weekday !== undefined && Number(z.weekday) === dow;
    });
    const planZeitFenster = relevantePlanZeilen
      .map((z) => ({ von: zeitInMinuten(z.von), bis: zeitInMinuten(z.bis) }))
      .filter((f) => f.von !== null && f.bis !== null && /** @type {number} */ (f.bis) > /** @type {number} */ (f.von));

    let standortMaxEnde = -1;
    for (const tf of tagesFenster) {
      const tfVon = /** @type {number} */ (tf.von);
      const tfBis = /** @type {number} */ (tf.bis);
      if (!planZeitFenster.length) {
        if (tfBis > standortMaxEnde) standortMaxEnde = tfBis;
      } else {
        for (const pf of planZeitFenster) {
          const schnittVon = Math.max(tfVon, /** @type {number} */ (pf.von));
          const schnittBis = Math.min(tfBis, /** @type {number} */ (pf.bis));
          if (schnittBis > schnittVon && schnittBis > standortMaxEnde) {
            standortMaxEnde = schnittBis;
          }
        }
      }
    }

    if (standortMaxEnde > 0) {
      offeneStandortIds.push(bizId);
      if (standortMaxEnde > maxEnde) maxEnde = standortMaxEnde;
    }
  }

  return { offen: offeneStandortIds.length > 0, endeMin: maxEnde, offeneStandortIds };
}

/**
 * Berechnet serverseitig die höchstens zwei erlaubten Meldetage (heute / nächster Arbeitstag).
 * Fail closed bei fehlenden Standorten, fehlenden eigenen Arbeitszeiten oder unklaren Daten.
 *
 * @param {object} p
 * @param {Date | number | string} p.jetzt
 * @param {string} p.zielId
 * @param {ArbeitszeitZeile[]} p.workingHours
 * @param {Array<import('./standort-plan.js').StandortPlanZeile>} [p.standortPlan]
 * @param {string[]} p.standortIds
 * @param {Map<string, number[]> | Record<string, number[]>} [p.closedDaysByBusiness]
 * @param {SondertagZeile[]} [p.customDays]
 * @param {number} [p.maxSuchTage]
 */
export function berechneAusfallTage({
  jetzt,
  zielId,
  workingHours = [],
  standortPlan = [],
  standortIds = [],
  closedDaysByBusiness = new Map(),
  customDays = [],
  maxSuchTage = MAX_SUCHTAGE,
}) {
  const jetztBerlin = berlinDatumUndMinuten(jetzt);
  if (!jetztBerlin || !zielId || !Array.isArray(standortIds) || standortIds.length === 0) {
    return { ok: false, grund: 'UNKLAR', meldung: FEHLER_UNKLAR };
  }

  const hatEigeneArbeitszeiten = (workingHours || []).some(
    (w) => w && String(w.user_id) === String(zielId) && w.is_active !== false
  );
  if (!hatEigeneArbeitszeiten) {
    return { ok: false, grund: 'KEINE_ARBEITSZEIT', meldung: FEHLER_UNKLAR };
  }

  const { datum: heute, minuten: jetztMin } = jetztBerlin;
  /** @type {Array<{ datum: string, istHeute: boolean, label: string, offeneStandortIds: string[] }>} */
  const tage = [];

  const heutePruef = pruefeArbeitstag({
    datum: heute,
    zielId,
    workingHours,
    standortPlan,
    standortIds,
    closedDaysByBusiness,
    customDays,
  });
  if (heutePruef.offen && jetztMin < heutePruef.endeMin) {
    tage.push({
      datum: heute,
      istHeute: true,
      label: 'Heute',
      offeneStandortIds: heutePruef.offeneStandortIds,
    });
  }

  /** @type {string | null} */
  let naechsterTag = null;
  const suchLimit = Math.max(1, Math.min(Number(maxSuchTage) || MAX_SUCHTAGE, MAX_SUCHTAGE));
  for (let offset = 1; offset <= suchLimit; offset += 1) {
    const kandidat = addiereKalendertage(heute, offset);
    const pruef = pruefeArbeitstag({
      datum: kandidat,
      zielId,
      workingHours,
      standortPlan,
      standortIds,
      closedDaysByBusiness,
      customDays,
    });
    if (pruef.offen) {
      naechsterTag = kandidat;
      tage.push({
        datum: kandidat,
        istHeute: false,
        label: 'Nächster Arbeitstag',
        offeneStandortIds: pruef.offeneStandortIds,
      });
      break;
    }
  }

  if (!tage.length) {
    return { ok: false, grund: 'KEIN_ARBEITSTAG', meldung: FEHLER_UNKLAR };
  }

  return {
    ok: true,
    heute,
    naechsterTag,
    tage,
    standortIds: standortIds.map(String),
  };
}

/**
 * Filtert Termine des gemeldeten Tages für die Anrufliste: ausschließlich Termine ab jetzt,
 * bereits laufende Termine ausdrücklich mit `laufend: true` markiert (Konsey §6).
 *
 * @param {Array<{ id: string, start_time: string, end_time?: string | null, status?: string | null, customer_name?: string | null, customer_phone?: string | null, leads?: { first_name?: string | null, last_name?: string | null, phone?: string | null, handy?: string | null } | null, services?: { title?: string | null } | null }>} termine
 * @param {Date | number | string} jetzt
 */
export function filtereAnruflisteAbJetzt(termine, jetzt) {
  const jetztMs = (jetzt instanceof Date ? jetzt : new Date(jetzt)).getTime();
  if (Number.isNaN(jetztMs)) return [];
  return (termine || [])
    .filter((b) => {
      if (!b || b.status === 'cancelled' || b.status === 'no_show') return false;
      const startMs = Date.parse(b.start_time);
      const endMs = b.end_time ? Date.parse(b.end_time) : startMs + 30 * 60000;
      return !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > jetztMs;
    })
    .sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time))
    .map((b) => {
      const startMs = Date.parse(b.start_time);
      const endMs = b.end_time ? Date.parse(b.end_time) : startMs + 30 * 60000;
      const l = b.leads || null;
      const patientName = [l?.first_name, l?.last_name].filter(Boolean).join(' ').trim() || b.customer_name || 'Ohne Name';
      const telefon = String(l?.handy || l?.phone || b.customer_phone || '').trim();
      return {
        id: b.id,
        start_time: b.start_time,
        end_time: b.end_time || new Date(endMs).toISOString(),
        patientName,
        telefon,
        leistung: b.services?.title || 'Termin',
        laufend: startMs <= jetztMs && endMs > jetztMs,
      };
    });
}

/**
 * Übersetzt DB-Fehler der atomaren RPC in datensparsame HTTP-Status + deutsche Meldungen.
 * @param {{ code?: string, message?: string } | null | undefined} err
 * @returns {{ status: number, code: string, error: string }}
 */
export function uebersetzeDbFehler(err) {
  const msg = String(err?.message || '');
  const code = String(err?.code || '');

  // PGRST202: PostgREST kennt die Funktion nicht (Migration fehlt / Schema-Cache). 42501 allein reicht nicht:
  // den Code nutzt auch die Rechteprüfung IN der Funktion (AUSFALL_RECHT_FEHLT usw.).
  if (code === 'PGRST202' || code === '42883' || /permission denied for function ausfall_melden_speichern/i.test(msg)) {
    return {
      status: 503,
      code: 'AUSFALL_NICHT_FREIGESCHALTET',
      error: 'Funktion noch nicht freigeschaltet. Bitte Praxisleitung telefonisch informieren.',
    };
  }
  // Härtung: Person hat an dem Tag schon Urlaub/Krank/Abwesenheit — Normalfall, kein Serverfehler.
  if (msg.includes('AUSFALL_SCHON_ABWESEND')) {
    return {
      status: 409,
      code: 'AUSFALL_SCHON_ABWESEND',
      error: 'Für diese Person ist an diesem Tag bereits eine Abwesenheit eingetragen.',
    };
  }
  if (msg.includes('AUSFALL_WIEDERHOLUNG_GESPERRT') || code === '23505') {
    return {
      status: 409,
      code: 'AUSFALL_WIEDERHOLUNG_GESPERRT',
      error: 'Für diese Person und diesen Tag liegt bereits eine Meldung vor. Änderungen nimmt nur die Praxisleitung vor.',
    };
  }
  if (msg.includes('AUSFALL_LIMIT_MELDER') || msg.includes('AUSFALL_LIMIT_MANDANT')) {
    return {
      status: 429,
      code: 'AUSFALL_LIMIT_ERREICHT',
      error: 'Tageslimit für Meldungen erreicht. Bitte Praxisleitung telefonisch informieren.',
    };
  }
  if (
    msg.includes('AUSFALL_RECHT_FEHLT')
    || msg.includes('AUSFALL_FREMDE_PRAXIS')
    || msg.includes('AUSFALL_MELDER_INAKTIV')
    || msg.includes('AUSFALL_MELDER_AUSGETRETEN')
    || code === '42501'
  ) {
    return {
      status: 403,
      code: 'AUSFALL_RECHT_FEHLT',
      error: 'Keine Berechtigung für alle Standorte dieser Person. Bitte Praxisleitung informieren.',
    };
  }
  if (
    msg.includes('AUSFALL_SELBSTMELDUNG')
    || msg.includes('AUSFALL_INHABER_KEIN_ZIEL')
    || msg.includes('AUSFALL_OHNE_STANDORT')
    || msg.includes('AUSFALL_TAG_UNGUELTIG')
    || msg.includes('AUSFALL_ZIEL_INAKTIV')
    || msg.includes('AUSFALL_ZIEL_AUSGETRETEN')
    || code === '22023'
  ) {
    return {
      status: 400,
      code: 'AUSFALL_UNGUELTIG',
      error: FEHLER_UNKLAR,
    };
  }
  return {
    status: 500,
    code: 'AUSFALL_FEHLER',
    error: FEHLER_UNKLAR,
  };
}
