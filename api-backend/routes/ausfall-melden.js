// Express-Route für „Ausfall melden“ (Konsey 29.11.2026: konsey/tutanak/2026-11-29-ausfall-melden.md).
//
// Sicherheitsgrenzen (verbindlich):
//   - Akteur und Mandant stammen ausschließlich aus req.auth (JWT), niemals aus Request-Body/Query.
//   - Schreiben erfolgt AUSSCHLIESSLICH über die atomare DB-Funktion public.ausfall_melden_speichern.
//     Kein Direktschreiben in time_offs als Rückfall!
//   - Bis zur RLS-Schließungs-Migration ist EXECUTE auch für service_role entzogen → 503.
//   - Korrektur, Prüfbestätigung („geprüft“, gemeldet_von leeren) und Aufhebung der
//     Wiederholungssperre sind ausschließlich dem Inhaber vorbehalten.
import express from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../ai/auth.js';
import {
  istUuid,
  istIsoDatum,
  berechneAusfallTage,
  filtereAnruflisteAbJetzt,
  uebersetzeDbFehler,
  berlinDatumUndMinuten,
  FEHLER_UNKLAR,
} from '../lib/ausfall-melden.js';

/**
 * Lädt Mandantendaten für Berechtigungs- und Tagesprüfung frisch aus der DB.
 * @param {any} supabase
 * @param {string} tenantId
 * @param {string} userId
 * @param {string} heute
 */
async function ladeKontext(supabase, tenantId, userId, heute) {
  const [profRes, bizRes, ebaRes, ovRes, anstRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, role, owner_id, is_active, business_name, owner_first_name, owner_last_name, email')
      .or(`id.eq.${tenantId},owner_id.eq.${tenantId}`),
    supabase
      .from('businesses')
      .select('id, business_name, closed_days, owner_id')
      .eq('owner_id', tenantId),
    supabase
      .from('employee_business_assignments')
      .select('employee_id, business_id'),
    supabase
      .from('employee_scope_overrides')
      .select('employee_id, business_id, module, has_access')
      .eq('employee_id', userId)
      .eq('module', 'ausfall_melden')
      .eq('has_access', true),
    supabase
      .from('mitarbeiter_anstellung')
      .select('employee_id, austritt_am')
      .eq('owner_id', tenantId),
  ]);

  for (const r of [profRes, bizRes, ebaRes, ovRes]) {
    if (r.error) throw r.error;
  }

  const profile = Array.isArray(profRes.data) ? profRes.data : [];
  const businesses = Array.isArray(bizRes.data) ? bizRes.data : [];
  const bizById = new Map(businesses.map((/** @type {any} */ b) => [String(b.id), b]));
  const ausgetreten = new Set(
    (Array.isArray(anstRes?.data) ? anstRes.data : [])
      .filter((/** @type {any} */ a) => a?.austritt_am && String(a.austritt_am).slice(0, 10) < heute)
      .map((/** @type {any} */ a) => String(a.employee_id))
  );

  /** @type {Map<string, string[]>} */
  const standorteJePerson = new Map();
  for (const row of Array.isArray(ebaRes.data) ? ebaRes.data : []) {
    if (!row?.employee_id || !row?.business_id || !bizById.has(String(row.business_id))) continue;
    const key = String(row.employee_id);
    const arr = standorteJePerson.get(key) || [];
    const bid = String(row.business_id);
    if (!arr.includes(bid)) arr.push(bid);
    standorteJePerson.set(key, arr);
  }

  const melderRechtStandorte = new Set(
    (Array.isArray(ovRes.data) ? ovRes.data : [])
      .filter((/** @type {any} */ o) => o?.has_access === true && bizById.has(String(o.business_id)))
      .map((/** @type {any} */ o) => String(o.business_id))
  );

  return { profile, businesses, bizById, ausgetreten, standorteJePerson, melderRechtStandorte };
}

/** @param {any} p */
function personenName(p) {
  const voll = [p?.owner_first_name, p?.owner_last_name].filter(Boolean).join(' ').trim();
  return voll || String(p?.business_name || p?.email || 'Mitarbeiter:in').trim();
}

/**
 * Erstellt den Express-Router für `/api/ausfall-melden/*`.
 * @param {{
 *   supabase: any,
 *   jetzt?: () => Date,
 *   authMiddleware?: any,
 *   rateLimitDisabled?: boolean,
 * }} deps
 */
export function createAusfallMeldenRouter({
  supabase,
  jetzt = () => new Date(),
  authMiddleware = requireAuth,
  rateLimitDisabled = false,
}) {
  const router = express.Router();
  const limiter = rateLimitDisabled
    ? /** @type {any} */ ((/** @type {any} */ _req, /** @type {any} */ _res, /** @type {any} */ next) => next())
    : rateLimit({
        windowMs: 60 * 1000,
        max: 20,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: 'Zu viele Anfragen. Bitte kurz warten oder Praxisleitung anrufen.' },
      });

  // ── 1. Berechtigung & wählbare Zielpersonen ───────────────────────────────────────────────
  router.get('/ausfall-melden/berechtigung', authMiddleware, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
    try {
      const userId = String(req.auth?.userId || '');
      const tenantId = String(req.auth?.tenantId || '');
      const role = String(req.auth?.role || '');
      const jetztBerlin = berlinDatumUndMinuten(jetzt());
      if (!userId || !tenantId || !jetztBerlin) return res.status(401).json({ error: 'Anmeldung erforderlich.' });

      const k = await ladeKontext(supabase, tenantId, userId, jetztBerlin.datum);
      const melder = k.profile.find((/** @type {any} */ p) => String(p.id) === userId);
      if (!melder || melder.is_active !== true || k.ausgetreten.has(userId)) {
        return res.json({ erlaubt: false, ziele: [] });
      }

      const istInhaber = role === 'owner' || userId === tenantId;
      const ziele = k.profile
        .filter((/** @type {any} */ p) => {
          const pid = String(p.id);
          if (pid === userId || pid === tenantId || p.role === 'owner') return false;
          if (p.is_active !== true || k.ausgetreten.has(pid)) return false;
          const standorte = k.standorteJePerson.get(pid) || [];
          if (!standorte.length) return false;
          if (istInhaber) return true;
          return standorte.every((bid) => k.melderRechtStandorte.has(bid));
        })
        .map((/** @type {any} */ p) => {
          const standorte = (k.standorteJePerson.get(String(p.id)) || []).map((bid) => ({
            id: bid,
            name: String(k.bizById.get(bid)?.business_name || 'Standort'),
          }));
          return { id: p.id, name: personenName(p), standorte };
        })
        .sort((/** @type {any} */ a, /** @type {any} */ b) => a.name.localeCompare(b.name, 'de-DE'));

      return res.json({ erlaubt: ziele.length > 0, ziele });
    } catch (err) {
      console.error('[ausfall-melden/berechtigung]', /** @type {Error} */ (err)?.message || err);
      return res.status(500).json({ error: FEHLER_UNKLAR });
    }
  });

  // ── 2. Erlaubte Tage für eine Zielperson (höchstens heute + nächster Arbeitstag) ──────────
  router.get('/ausfall-melden/tage', authMiddleware, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
    try {
      const userId = String(req.auth?.userId || '');
      const tenantId = String(req.auth?.tenantId || '');
      const role = String(req.auth?.role || '');
      const zielId = String(req.query?.zielId || '').trim();
      const jetztDate = jetzt();
      const jetztBerlin = berlinDatumUndMinuten(jetztDate);

      if (!userId || !tenantId || !jetztBerlin) return res.status(401).json({ error: 'Anmeldung erforderlich.' });
      if (!istUuid(zielId) || zielId === userId) return res.status(400).json({ error: FEHLER_UNKLAR });

      const k = await ladeKontext(supabase, tenantId, userId, jetztBerlin.datum);
      const melder = k.profile.find((/** @type {any} */ p) => String(p.id) === userId);
      const ziel = k.profile.find((/** @type {any} */ p) => String(p.id) === zielId);
      if (!melder || melder.is_active !== true || k.ausgetreten.has(userId)) {
        return res.status(403).json({ error: 'Keine Berechtigung.' });
      }
      if (!ziel || ziel.is_active !== true || k.ausgetreten.has(zielId) || ziel.role === 'owner' || String(ziel.id) === tenantId) {
        return res.status(400).json({ error: FEHLER_UNKLAR });
      }

      const standortIds = k.standorteJePerson.get(zielId) || [];
      if (!standortIds.length) return res.status(400).json({ error: FEHLER_UNKLAR });

      const istInhaber = role === 'owner' || userId === tenantId;
      if (!istInhaber && !standortIds.every((bid) => k.melderRechtStandorte.has(bid))) {
        return res.status(403).json({ error: 'Keine Berechtigung für alle Standorte dieser Person.' });
      }

      const [whRes, planRes, cdRes] = await Promise.all([
        supabase.from('working_hours').select('user_id, day_of_week, start_time, end_time, is_active').eq('user_id', zielId),
        supabase.from('employee_standort_plan').select('employee_id, business_id, weekday, datum, gueltig_ab, von, bis').eq('employee_id', zielId),
        supabase.from('custom_days').select('date, type, start_time, end_time, business_id').eq('owner_id', tenantId).gte('date', jetztBerlin.datum),
      ]);
      for (const r of [whRes, planRes, cdRes]) if (r.error) throw r.error;

      const closedMap = new Map(
        k.businesses.map((/** @type {any} */ b) => [String(b.id), Array.isArray(b.closed_days) ? b.closed_days : []])
      );
      const erg = berechneAusfallTage({
        jetzt: jetztDate,
        zielId,
        workingHours: whRes.data || [],
        standortPlan: planRes.data || [],
        standortIds,
        closedDaysByBusiness: closedMap,
        customDays: cdRes.data || [],
      });

      if (!erg.ok) {
        return res.status(422).json({ error: erg.meldung, code: erg.grund });
      }

      return res.json({
        ziel: { id: ziel.id, name: personenName(ziel) },
        standorte: standortIds.map((bid) => ({ id: bid, name: String(k.bizById.get(bid)?.business_name || 'Standort') })),
        heute: erg.heute,
        naechsterTag: erg.naechsterTag,
        tage: erg.tage,
      });
    } catch (err) {
      console.error('[ausfall-melden/tage]', /** @type {Error} */ (err)?.message || err);
      return res.status(500).json({ error: FEHLER_UNKLAR });
    }
  });

  // ── 3. Ausfall melden (atomar über DB-Funktion, KEIN Direktschreiben als Rückfall) ────────
  router.post('/ausfall-melden', authMiddleware, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
    try {
      const userId = String(req.auth?.userId || '');
      const tenantId = String(req.auth?.tenantId || '');
      const role = String(req.auth?.role || '');
      const zielId = String(req.body?.zielId || '').trim();
      const datum = String(req.body?.datum || '').trim();
      const jetztDate = jetzt();
      const jetztBerlin = berlinDatumUndMinuten(jetztDate);

      if (!userId || !tenantId || !jetztBerlin) return res.status(401).json({ error: 'Anmeldung erforderlich.' });
      if (!istUuid(zielId) || !istIsoDatum(datum) || zielId === userId) {
        return res.status(400).json({ error: FEHLER_UNKLAR });
      }

      const k = await ladeKontext(supabase, tenantId, userId, jetztBerlin.datum);
      const melder = k.profile.find((/** @type {any} */ p) => String(p.id) === userId);
      const ziel = k.profile.find((/** @type {any} */ p) => String(p.id) === zielId);
      if (!melder || melder.is_active !== true || k.ausgetreten.has(userId)) {
        return res.status(403).json({ error: 'Keine Berechtigung.' });
      }
      if (!ziel || ziel.is_active !== true || k.ausgetreten.has(zielId) || ziel.role === 'owner' || String(ziel.id) === tenantId) {
        return res.status(400).json({ error: FEHLER_UNKLAR });
      }

      const standortIds = k.standorteJePerson.get(zielId) || [];
      if (!standortIds.length) return res.status(400).json({ error: FEHLER_UNKLAR });

      const istInhaber = role === 'owner' || userId === tenantId;
      if (!istInhaber && !standortIds.every((bid) => k.melderRechtStandorte.has(bid))) {
        return res.status(403).json({ error: 'Keine Berechtigung für alle Standorte dieser Person.' });
      }

      const [whRes, planRes, cdRes] = await Promise.all([
        supabase.from('working_hours').select('user_id, day_of_week, start_time, end_time, is_active').eq('user_id', zielId),
        supabase.from('employee_standort_plan').select('employee_id, business_id, weekday, datum, gueltig_ab, von, bis').eq('employee_id', zielId),
        supabase.from('custom_days').select('date, type, start_time, end_time, business_id').eq('owner_id', tenantId).gte('date', jetztBerlin.datum),
      ]);
      for (const r of [whRes, planRes, cdRes]) if (r.error) throw r.error;

      const closedMap = new Map(
        k.businesses.map((/** @type {any} */ b) => [String(b.id), Array.isArray(b.closed_days) ? b.closed_days : []])
      );
      const erg = berechneAusfallTage({
        jetzt: jetztDate,
        zielId,
        workingHours: whRes.data || [],
        standortPlan: planRes.data || [],
        standortIds,
        closedDaysByBusiness: closedMap,
        customDays: cdRes.data || [],
      });
      if (!erg.ok || !erg.tage?.some((t) => t.datum === datum)) {
        return res.status(400).json({ error: FEHLER_UNKLAR, code: 'AUSFALL_TAG_UNGUELTIG' });
      }

      // Ausschließlich atomare DB-Funktion — niemals direkter INSERT in time_offs als Rückfall!
      const { data: rpcData, error: rpcErr } = await supabase.rpc('ausfall_melden_speichern', {
        p_melder_id: userId,
        p_ziel_id: zielId,
        p_tag: datum,
        p_heute: erg.heute,
        p_naechster_tag: erg.naechsterTag,
      });

      if (rpcErr) {
        const ueb = uebersetzeDbFehler(rpcErr);
        return res.status(ueb.status).json({ error: ueb.error, code: ueb.code });
      }

      // Anrufliste für den gemeldeten Tag: nur Termine ab jetzt, laufende markiert (Konsey §6).
      const tagStart = new Date(`${datum}T00:00:00Z`);
      tagStart.setUTCHours(tagStart.getUTCHours() - 3);
      const tagEnde = new Date(`${datum}T23:59:59Z`);
      tagEnde.setUTCHours(tagEnde.getUTCHours() + 3);
      const { data: termineRoh } = await supabase
        .from('bookings')
        .select('id, start_time, end_time, status, customer_name, customer_phone, leads!lead_id(first_name, last_name, phone, handy), services(title)')
        .eq('owner_id', tenantId)
        .eq('user_id', zielId)
        .in('status', ['confirmed', 'pending'])
        .is('group_parent_id', null)
        .gte('start_time', tagStart.toISOString())
        .lte('start_time', tagEnde.toISOString())
        .order('start_time', { ascending: true })
        .limit(100);

      const anrufliste = filtereAnruflisteAbJetzt(
        (termineRoh || []).filter((/** @type {any} */ b) => berlinDatumUndMinuten(b.start_time)?.datum === datum),
        jetztDate
      );

      return res.status(201).json({
        ok: true,
        meldung: rpcData,
        zielName: personenName(ziel),
        datum,
        hinweis: 'Für Termine gesperrt. Ersetzt keine Krankmeldung.',
        anrufliste,
      });
    } catch (err) {
      console.error('[ausfall-melden/post]', /** @type {Error} */ (err)?.message || err);
      return res.status(500).json({ error: FEHLER_UNKLAR });
    }
  });

  // ── 4. Inhaber: offene Prüfhinweise („Abwesenheit prüfen“) ────────────────────────────────
  router.get('/ausfall-melden/offen', authMiddleware, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
    try {
      const userId = String(req.auth?.userId || '');
      const tenantId = String(req.auth?.tenantId || '');
      const role = String(req.auth?.role || '');
      if (!userId || !tenantId) return res.status(401).json({ error: 'Anmeldung erforderlich.' });
      if (role !== 'owner' && userId !== tenantId) return res.status(403).json({ error: 'Nur für die Praxisleitung.' });

      const { data: rows, error } = await supabase
        .from('time_offs')
        .select('id, employee_id, start_date, end_date, type, created_at, approved_at')
        .eq('owner_id', tenantId)
        .eq('type', 'abwesend')
        .is('approved_at', null)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;
      const offeneIds = (rows || []).map((/** @type {any} */ r) => String(r.id)).filter(Boolean);
      if (!offeneIds.length) return res.json({ eintraege: [] });

      // Melder und Meldungszeitpunkt aus dem atomaren Protokoll (nur echte Ausfallmeldungen,
      // nicht manuelle Inhaber-Eintraege mit type='abwesend'; nutzt bestehende Spalten aus SCHEMA.sql).
      const { data: logs, error: logErr } = await supabase
        .from('data_access_log')
        .select('resource_id, user_id, occurred_at')
        .eq('owner_id', tenantId)
        .eq('resource', 'ausfall_melden')
        .eq('action', 'INSERT')
        .in('resource_id', offeneIds);
      if (logErr) throw logErr;

      const logByTimeOff = new Map(
        (logs || []).map((/** @type {any} */ l) => [String(l.resource_id), l])
      );
      const gemeldete = (rows || []).filter((/** @type {any} */ r) => logByTimeOff.has(String(r.id)));
      if (!gemeldete.length) return res.json({ eintraege: [] });

      const ids = [...new Set(gemeldete.flatMap((/** @type {any} */ r) => {
        const log = logByTimeOff.get(String(r.id));
        return [r.employee_id, log?.user_id];
      }).filter(Boolean))];
      const { data: profs } = ids.length
        ? await supabase.from('profiles').select('id, business_name, owner_first_name, owner_last_name, email').in('id', ids)
        : { data: [] };
      const nameById = new Map((profs || []).map((/** @type {any} */ p) => [String(p.id), personenName(p)]));

      const eintraege = gemeldete.map((/** @type {any} */ r) => {
        const log = logByTimeOff.get(String(r.id));
        return {
          id: r.id,
          employee_id: r.employee_id,
          personName: nameById.get(String(r.employee_id)) || 'Mitarbeiter:in',
          melderName: log?.user_id ? (nameById.get(String(log.user_id)) || 'Mitarbeiter:in') : '—',
          datum: berlinDatumUndMinuten(r.start_date)?.datum || String(r.start_date || '').slice(0, 10),
          gemeldet_am: log?.occurred_at || r.created_at,
        };
      });

      return res.json({ eintraege });
    } catch (err) {
      console.error('[ausfall-melden/offen]', /** @type {Error} */ (err)?.message || err);
      return res.status(500).json({ error: 'Prüfhinweise konnten nicht geladen werden.' });
    }
  });

  // ── 5. Inhaber: Meldung als „geprüft“ markieren (approved_at setzen + gemeldet_von leeren) ─
  router.post('/ausfall-melden/:id/pruefen', authMiddleware, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
    try {
      const userId = String(req.auth?.userId || '');
      const tenantId = String(req.auth?.tenantId || '');
      const role = String(req.auth?.role || '');
      const id = String(req.params?.id || '').trim();
      if (!userId || !tenantId) return res.status(401).json({ error: 'Anmeldung erforderlich.' });
      if (role !== 'owner' && userId !== tenantId) return res.status(403).json({ error: 'Nur für die Praxisleitung.' });
      if (!istUuid(id)) return res.status(400).json({ error: 'Ungültige Eintrags-ID.' });

      const { data, error } = await supabase
        .from('time_offs')
        .update({
          approved_by: userId,
          approved_at: jetzt().toISOString(),
          gemeldet_von: null,
        })
        .eq('id', id)
        .eq('owner_id', tenantId)
        .is('approved_at', null)
        .select('id, approved_at');

      if (error) throw error;
      if (!data?.length) return res.status(404).json({ error: 'Eintrag nicht gefunden oder bereits geprüft.' });
      return res.json({ ok: true, id, approved_at: data[0].approved_at });
    } catch (err) {
      console.error('[ausfall-melden/pruefen]', /** @type {Error} */ (err)?.message || err);
      return res.status(500).json({ error: 'Prüfung konnte nicht gespeichert werden.' });
    }
  });

  // ── 6. Inhaber: Wiederholungssperre aufheben (Konsey §4) ──────────────────────────────────
  router.post('/ausfall-melden/sperre-aufheben', authMiddleware, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
    try {
      const userId = String(req.auth?.userId || '');
      const tenantId = String(req.auth?.tenantId || '');
      const role = String(req.auth?.role || '');
      const zielId = String(req.body?.zielId || '').trim();
      const datum = String(req.body?.datum || '').trim();
      if (!userId || !tenantId) return res.status(401).json({ error: 'Anmeldung erforderlich.' });
      if (role !== 'owner' && userId !== tenantId) return res.status(403).json({ error: 'Nur für die Praxisleitung.' });
      if (!istUuid(zielId) || !istIsoDatum(datum)) return res.status(400).json({ error: 'Ungültige Angaben.' });

      const { error } = await supabase.from('data_access_log').insert({
        user_id: userId,
        owner_id: tenantId,
        method: 'API',
        path: '/api/ausfall-melden/sperre-aufheben',
        resource: 'ausfall_melden',
        action: 'SPERRE_AUFGEHOBEN',
        metadata: { betroffener_id: zielId, zieltag: datum },
      });
      if (error) throw error;
      return res.json({ ok: true });
    } catch (err) {
      console.error('[ausfall-melden/sperre-aufheben]', /** @type {Error} */ (err)?.message || err);
      return res.status(500).json({ error: 'Sperre konnte nicht aufgehoben werden.' });
    }
  });

  return router;
}
