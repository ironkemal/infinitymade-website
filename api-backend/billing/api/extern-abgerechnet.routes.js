// Verordnungen als „extern abgerechnet“ markieren (Parallelbetrieb mit THEORG, Ops #419 Schritt 4, Migration 0181).
//
//   GET  /api/billing/extern-abgerechnet   offene Kassenverordnungen mit erbrachter Behandlung + zuletzt markierte
//   POST /api/billing/extern-abgerechnet   { ids, datum, abbruchBestaetigt } markieren · { ids, zuruecknehmen: true }
//
// Nur Inhaber. Alles oder nichts: passt eine Verordnung nicht, ändert sich keine. Regeln gkv-302 14.12.2026:
// nur Kassenverordnungen ohne Abrechnung/Belegnummer, mindestens eine Behandlung erbracht; sind noch Einheiten
// offen, muss der Abbruch bestätigt werden. Datum nicht in der Zukunft, nicht vor Ausstellung/letzter Behandlung.
// Das Protokoll (wer, wann, altes/neues Datum) steht in data_access_log — ohne Patientendaten.

import express from 'express';
import { requireAuth, requireOwner } from '../../ai/auth.js';
import { berlinHeute } from '../../lib/berlin-tag.js';
import { alleSeiten } from '../../lib/praxis-nutzung.js';
import { abrechenbareBehandlungstage } from '../utils/behandlungstage.js';
import { DIAGNOSTIK_FELDER } from '../../lib/ergo-analyse.js';
import { SOLL_SITZUNGSFELDER, mitAusstehendenSitzungen } from '../zuzahlung/verordnung-soll.js';
import { altsystemHindernis, mitAltsystemSitzungen } from '../zuzahlung/altsystem-sitzungen.js';
import { leseImportVermerk } from '../../lib/altsystem-vermerk.js';
import { logAccess } from '../../_lib/access-log.js';
import { hatGesetzlicheZuzahlung } from '../../lib/rezept-felder.js';
import { mengenDeckel } from '../../lib/mengendeckel.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const MAX_IDS = 100;
const FELDER = 'id, owner_id, patient_id, therapie_bereich, rezeptart, status, abrechnung_status, abrechnung_id, belegnummer, '
  + 'extern_abgerechnet_am, ausstellungsdatum, behandlungsbeginn, hinweise, diagnosegruppe, icd10, icd10_2, frequenz, is_lhb_bvb, entlassmanagement, entlassungsdatum, unterbrechungen:prescription_unterbrechungen(von,bis,grund), is_blanko, heilmittel, heilmittel_items, anzahl_einheiten, vorrangig_einheiten, doppelbehandlung, '
  + `verordnungsnummer, leads:patient_id (first_name, last_name, geburtsdatum, patientennummer), ${DIAGNOSTIK_FELDER}, prescription_sessions (${SOLL_SITZUNGSFELDER})`;

/**
 * @typedef {{ erbracht: number, verordnet: number, letzte: string | null, offen: boolean }} Leistungsstand
 */

/** @param {any} rx @param {any[]} behandlungen podologische Behandlungen dieser Verordnung, ohne Stornos @param {string} heute @returns {Leistungsstand} */
export function leistungsstand(rx, behandlungen, heute) {
  if (rx.therapie_bereich === 'podo') {
    const erbracht = abrechenbareBehandlungstage(behandlungen);
    const verordnet = Number(rx.anzahl_einheiten) || 0;
    const tage = behandlungen.map((b) => String(b.behandlungsdatum || '').slice(0, 10)).filter(Boolean).sort();
    return { erbracht, verordnet, letzte: tage.at(-1) || null, offen: erbracht < verordnet };
  }
  // Übernommene Ergo-Verordnung: die Einheiten aus dem alten System sind erbracht, ihr letzter Tag steht im Vermerk.
  // Kann der Vermerk nicht stimmen, zählen hier nur die Sitzungen aus Praxura: Die Liste bleibt lesbar, markieren verhindert `hindernis`.
  const mitAlten = altsystemHindernis(rx, heute) ? rx : mitAltsystemSitzungen(rx, heute);
  const plan = mitAusstehendenSitzungen(mitAlten, heute);
  // Logopädie und Ergotherapie: Sind alle zulässigen Einheiten erbracht, ist die Behandlung fertig und kein Abbruch.
  const zuErbringen = rx.therapie_bereich === 'ergo' ? plan.erreichbareEinheiten : mengenDeckel(rx, rx.therapie_bereich)?.max ?? plan.verordneteEinheiten;
  const tage = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done' && s.done_at)
    .map((/** @type {any} */ s) => berlinHeute(new Date(s.done_at))).sort();
  return { erbracht: plan.erbrachteEinheiten, verordnet: plan.verordneteEinheiten, letzte: tage.at(-1) || (mitAlten !== rx && (leseImportVermerk(rx.hinweise)?.letzterTag || rx.behandlungsbeginn)) || null, offen: plan.abrechenbareEinheiten < zuErbringen };
}

/**
 * Grundsätzlich markierbar (unabhängig von Datum und Leistungsstand)?
 * @param {any} rx @param {string} [heute] nur beim Markieren: prüft auch den Vermerk über das alte System; in der Liste bleibt die Verordnung sichtbar
 * @returns {string | null} Hinderungsgrund
 */
export function hindernis(rx, heute) {
  if (!hatGesetzlicheZuzahlung(rx)) return 'keine Kassenverordnung';
  if (rx.status === 'parsed') return 'noch ein Entwurf';
  if (rx.status === 'cancelled') return 'storniert';
  if (rx.abrechnung_id || rx.belegnummer || (rx.abrechnung_status && rx.abrechnung_status !== 'bereit')) return 'schon in einer Praxura-Abrechnung';
  const vermerk = heute ? altsystemHindernis(rx, heute) : null;
  if (vermerk) return `Vermerk über das alte System stimmt nicht (${vermerk})`;
  return null;
}

/** @param {any} rx @param {Leistungsstand} stand */
function zeile(rx, stand) {
  const p = rx.leads || {};
  return {
    id: rx.id,
    patient: [p.last_name, p.first_name].filter(Boolean).join(', ') || '—',
    nummer: p.patientennummer && rx.verordnungsnummer ? `${p.patientennummer}-${rx.verordnungsnummer}` : null,
    heilmittel: rx.heilmittel || null,
    ausstellungsdatum: rx.ausstellungsdatum || null,
    erbracht: stand.erbracht, verordnet: stand.verordnet, letzte_behandlung: stand.letzte,
    // „bereit“ heißt: automatisch oder von Hand abgeschlossen — kein Abbruch mehr zu bestätigen.
    abbruch: stand.offen && rx.abrechnung_status !== 'bereit',
    extern_abgerechnet_am: rx.extern_abgerechnet_am || null,
  };
}

/** @param {{ supabase: any, log?: typeof logAccess, heute?: () => string, pauseMs?: number }} deps */
export function createExternAbgerechnetRouter({ supabase, log = logAccess, heute = () => berlinHeute(), pauseMs = 80 }) {
  const router = express.Router();

  /** @param {string} tenantId @param {any[]} rows @returns {Promise<Map<string, any[]>>} */
  async function podoBehandlungen(tenantId, rows) {
    /** @type {Map<string, any[]>} */
    const map = new Map();
    const ids = rows.filter((r) => r.therapie_bereich === 'podo').map((r) => r.id);
    for (let i = 0; i < ids.length; i += 100) {
      const teil = ids.slice(i, i + 100);
      const daten = await alleSeiten((von, bis) => supabase.from('podologie_behandlungen')
        .select('id, verordnung_id, behandlungsdatum, hpnr_codes').eq('owner_id', tenantId).is('storniert_am', null)
        .in('verordnung_id', teil).order('id', { ascending: true }).range(von, bis));
      for (const b of daten) map.set(b.verordnung_id, [...(map.get(b.verordnung_id) || []), b]);
    }
    return map;
  }

  // Kurze Sperrkonflikte der Physio-Publikation (PHYSIO_SOURCE_OWNER_BUSY) wiederholen, wie booking/cancel-request.js.
  /** @param {() => any} schreibe */
  async function mitWiederholung(schreibe) {
    for (let versuch = 1; ; versuch++) {
      const r = await schreibe();
      const belegt = r.error?.code === '40001' || (r.error?.code === 'PT409' && String(r.error.message || '').includes('PHYSIO_SOURCE_OWNER_BUSY'));
      if (!belegt || versuch >= 3) return r;
      await new Promise((ok) => setTimeout(ok, pauseMs * versuch));
    }
  }

  router.get('/extern-abgerechnet', requireAuth, requireOwner, async (/** @type {any} */ req, /** @type {any} */ res) => {
    const tenantId = req.auth.tenantId;
    try {
      const tag = heute();
      const offenRoh = (await alleSeiten((von, bis) => supabase.from('prescriptions').select(FELDER)
        .eq('owner_id', tenantId).is('extern_abgerechnet_am', null).is('abrechnung_id', null).is('belegnummer', null)
        .or('rezeptart.is.null,rezeptart.eq.kassen').or('abrechnung_status.is.null,abrechnung_status.eq.bereit')
        .order('id', { ascending: true }).range(von, bis))).filter((r) => !hindernis(r));
      const { data: markiertRoh, error } = await supabase.from('prescriptions').select(FELDER)
        .eq('owner_id', tenantId).not('extern_abgerechnet_am', 'is', null)
        .order('extern_abgerechnet_am', { ascending: false }).order('id', { ascending: true }).limit(200);
      if (error) throw error;
      const podo = await podoBehandlungen(tenantId, [...offenRoh, ...(markiertRoh || [])]);
      const baue = (/** @type {any} */ r) => zeile(r, leistungsstand(r, podo.get(r.id) || [], tag));
      const offen = offenRoh.map(baue).filter((z) => z.erbracht > 0)
        .sort((a, b) => Number(a.abbruch) - Number(b.abbruch) || String(a.letzte_behandlung).localeCompare(String(b.letzte_behandlung)));
      return res.json({ offen, markiert: (markiertRoh || []).map(baue) });
    } catch (e) {
      console.error('[extern-abgerechnet/liste]', /** @type {any} */ (e)?.code || 'Fehler');
      return res.status(500).json({ error: 'Die Verordnungen konnten nicht geladen werden.' });
    }
  });

  router.post('/extern-abgerechnet', requireAuth, requireOwner, async (/** @type {any} */ req, /** @type {any} */ res) => {
    const { tenantId, userId } = req.auth;
    const { ids, datum, zuruecknehmen = false, abbruchBestaetigt = false } = req.body || {};
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_IDS || ids.some((i) => typeof i !== 'string' || !UUID.test(i))
      || new Set(ids.map((i) => i.toLowerCase())).size !== ids.length) {
      return res.status(400).json({ error: `Bitte 1 bis ${MAX_IDS} verschiedene Verordnungen auswählen.` });
    }
    if (typeof zuruecknehmen !== 'boolean' || typeof abbruchBestaetigt !== 'boolean') return res.status(400).json({ error: 'Ungültige Angabe.' });
    const tag = heute();
    if (!zuruecknehmen && (typeof datum !== 'string' || !TAG.test(datum) || Number.isNaN(Date.parse(`${datum}T12:00:00Z`))
      || new Date(`${datum}T12:00:00Z`).toISOString().slice(0, 10) !== datum)) {
      return res.status(400).json({ error: 'Bitte das Datum der externen Abrechnung angeben.' });
    }
    if (!zuruecknehmen && datum > tag) return res.status(422).json({ error: 'Das Datum darf nicht in der Zukunft liegen.' });

    try {
      const { data, error } = await supabase.from('prescriptions').select(FELDER).eq('owner_id', tenantId).in('id', ids);
      if (error) throw error;
      const rows = data || [];
      if (rows.length !== ids.length) return res.status(404).json({ error: 'Mindestens eine Verordnung wurde nicht gefunden. Es wurde nichts geändert.' });

      if (!zuruecknehmen) {
        const podo = await podoBehandlungen(tenantId, rows);
        /** @type {Array<{ id: string, grund: string }>} */
        const fehler = [];
        /** @type {string[]} */
        const abbruch = [];
        for (const rx of rows) {
          const stand = leistungsstand(rx, podo.get(rx.id) || [], tag);
          const grund = hindernis(rx, tag)
            || (rx.extern_abgerechnet_am ? 'schon als extern abgerechnet markiert' : null)
            || (stand.erbracht < 1 ? 'noch keine Behandlung erbracht' : null)
            || (rx.ausstellungsdatum && datum < rx.ausstellungsdatum ? 'Datum liegt vor der Ausstellung' : null)
            || (stand.letzte && datum < stand.letzte ? 'Datum liegt vor der letzten Behandlung' : null);
          if (grund) fehler.push({ id: rx.id, grund });
          else if (stand.offen && rx.abrechnung_status !== 'bereit') abbruch.push(rx.id);
        }
        if (fehler.length) {
          return res.status(422).json({ code: 'NICHT_MARKIERBAR', fehler,
            error: `Es wurde nichts geändert. ${[...new Set(fehler.map((f) => f.grund))].join(' · ')}.` });
        }
        if (abbruch.length && !abbruchBestaetigt) {
          return res.status(428).json({ code: 'ABBRUCH_BESTAETIGEN', verordnungen: abbruch,
            error: 'Bei mindestens einer Verordnung sind noch Einheiten offen. Extern abgerechnet heißt: Die Behandlung ist beendet.' });
        }
      }

      const { data: geaendert, error: updErr } = await mitWiederholung(() => {
        let q = supabase.from('prescriptions')
          .update(zuruecknehmen ? { extern_abgerechnet_am: null, extern_abgerechnet_von: null } : { extern_abgerechnet_am: datum, extern_abgerechnet_von: userId })
          .eq('owner_id', tenantId).in('id', ids);
        q = zuruecknehmen
          ? q.not('extern_abgerechnet_am', 'is', null)
          : q.is('extern_abgerechnet_am', null).is('abrechnung_id', null).is('belegnummer', null)
            .or('abrechnung_status.is.null,abrechnung_status.eq.bereit');
        return q.select('id');
      });
      if (updErr) {
        if (['23514', 'PT409', '40001'].includes(updErr.code)) return res.status(409).json({ error: 'Die Verordnungen werden gerade bearbeitet. Es wurde nichts geändert, bitte neu laden.' });
        throw updErr;
      }
      const getroffen = new Set((geaendert || []).map((/** @type {any} */ r) => r.id));
      const alt = new Map(rows.map((/** @type {any} */ r) => [r.id, r.extern_abgerechnet_am || null]));
      for (const id of getroffen) {
        log(supabase, { userId, ownerId: tenantId, ip: req.ip, userAgent: req.headers['user-agent'], method: 'POST', path: req.path,
          resource: 'prescription', resourceId: id, action: zuruecknehmen ? 'extern-abgerechnet-zurueck' : 'extern-abgerechnet', statusCode: 200,
          metadata: { alt: alt.get(id) ?? null, neu: zuruecknehmen ? null : datum } });
      }
      // Wettlauf: zwischen Prüfung und Schreiben geändert. Teilmengen sagen wir ehrlich an, statt „ok“ zu melden.
      if (getroffen.size !== ids.length) {
        return res.status(409).json({ geaendert: [...getroffen], error: `Nur ${getroffen.size} von ${ids.length} Verordnungen wurden geändert, der Rest war inzwischen anders. Bitte Liste neu laden.` });
      }
      return res.json({ ok: true, anzahl: getroffen.size });
    } catch (e) {
      console.error('[extern-abgerechnet]', /** @type {any} */ (e)?.code || 'Fehler');
      return res.status(500).json({ error: 'Die Markierung konnte nicht gespeichert werden.' });
    }
  });

  return router;
}
