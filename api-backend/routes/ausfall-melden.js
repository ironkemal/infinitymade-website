// Express-Route für „Ausfall melden“ (Konsey 29.11.2026: konsey/tutanak/2026-11-29-ausfall-melden.md).
//
// Sicherheitsgrenzen (verbindlich):
//   - Akteur und Mandant stammen ausschließlich aus req.auth (JWT), niemals aus Request-Body/Query.
//   - Schreiben erfolgt AUSSCHLIESSLICH über die atomare DB-Funktion public.ausfall_melden_speichern.
//     Kein Direktschreiben in time_offs als Rückfall!
//   - Bis zur RLS-Schließungs-Migration ist EXECUTE auch für service_role entzogen → 503.
//   - Korrektur, Prüfbestätigung („geprüft“, gemeldet_von leeren) und Aufhebung der
//     Wiederholungssperre sind ausschließlich dem Inhaber vorbehalten.
//   - Zentrale Aus-Sperre (istAktiv): Solange die DB-Funktion nicht ausführbar ist, lesen
//     Berechtigung/Tage/Melden/Sperre-aufheben KEINE Tabelle (Probeaufruf ohne Wirkung, ab 0188).
//   - Alle Listen werden vollständig gelesen (alleSeiten/inBloecken): nie still gekappt, Fehler werfen.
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
import { alleSeiten, inBloecken } from '../lib/praxis-nutzung.js';
import { istInternerBlocker } from '../lib/kalender-blocker.js';
import { berlinTagesgrenzen } from '../lib/berlin-tag.js';

/** So lange gilt das Ergebnis der Freischaltungs-Probe (ms). */
const AKTIV_MS = 60 * 1000;
const TERMIN_FELDER = 'id, lead_id, start_time, end_time, status, is_group, customer_name, customer_phone, leads!lead_id(owner_id, first_name, last_name, phone, handy), services(title, code)';

/**
 * Lädt Mandantendaten für Berechtigungs- und Tagesprüfung frisch aus der DB.
 * @param {any} supabase
 * @param {string} tenantId
 * @param {string} userId
 * @param {string} heute
 */
async function ladeKontext(supabase, tenantId, userId, heute) {
  // Alle Abfragen mandantengebunden; die Standortzuordnungen nur für Standorte DIESER Praxis.
  const [profile, businesses, overrides, anstellungen] = await Promise.all([
    alleSeiten((/** @type {number} */ von, /** @type {number} */ bis) => supabase
      .from('profiles')
      .select('id, role, owner_id, is_active, business_name, owner_first_name, owner_last_name, email')
      .or(`id.eq.${tenantId},owner_id.eq.${tenantId}`)
      .order('id')
      .range(von, bis)),
    alleSeiten((/** @type {number} */ von, /** @type {number} */ bis) => supabase
      .from('businesses')
      .select('id, business_name, closed_days, owner_id')
      .eq('owner_id', tenantId)
      .order('id')
      .range(von, bis)),
    alleSeiten((/** @type {number} */ von, /** @type {number} */ bis) => supabase
      .from('employee_scope_overrides')
      .select('employee_id, business_id, module, has_access')
      .eq('employee_id', userId)
      .eq('module', 'ausfall_melden')
      .eq('has_access', true)
      .order('business_id')
      .range(von, bis)),
    alleSeiten((/** @type {number} */ von, /** @type {number} */ bis) => supabase
      .from('mitarbeiter_anstellung')
      .select('employee_id, austritt_am')
      .eq('owner_id', tenantId)
      .order('employee_id')
      .range(von, bis)),
  ]);
  const zuordnungen = await inBloecken(
    businesses.map((/** @type {any} */ b) => String(b.id)),
    (/** @type {string[]} */ teil, /** @type {number} */ von, /** @type {number} */ bis) => supabase
      .from('employee_business_assignments')
      .select('employee_id, business_id')
      .in('business_id', teil)
      .order('employee_id')
      .order('business_id')
      .range(von, bis)
  );

  const bizById = new Map(businesses.map((/** @type {any} */ b) => [String(b.id), b]));
  const ausgetreten = new Set(
    anstellungen
      .filter((/** @type {any} */ a) => a?.austritt_am && String(a.austritt_am).slice(0, 10) < heute)
      .map((/** @type {any} */ a) => String(a.employee_id))
  );

  /** @type {Map<string, string[]>} */
  const standorteJePerson = new Map();
  for (const row of zuordnungen) {
    if (!row?.employee_id || !row?.business_id || !bizById.has(String(row.business_id))) continue;
    const key = String(row.employee_id);
    const arr = standorteJePerson.get(key) || [];
    const bid = String(row.business_id);
    if (!arr.includes(bid)) arr.push(bid);
    standorteJePerson.set(key, arr);
  }

  const melderRechtStandorte = new Set(
    overrides
      .filter((/** @type {any} */ o) => o?.has_access === true && bizById.has(String(o.business_id)))
      .map((/** @type {any} */ o) => String(o.business_id))
  );

  return { profile, businesses, bizById, ausgetreten, standorteJePerson, melderRechtStandorte };
}

/**
 * Arbeitszeiten, Standortplan und Sondertage vollständig lesen (nie still gekappt) und die meldbaren Tage berechnen.
 * @param {any} supabase
 * @param {{ tenantId: string, zielId: string, jetztDate: Date, heute: string, standortIds: string[], businesses: any[] }} p
 */
async function berechneTage(supabase, { tenantId, zielId, jetztDate, heute, standortIds, businesses }) {
  const [workingHours, standortPlan, customDays] = await Promise.all([
    alleSeiten((/** @type {number} */ von, /** @type {number} */ bis) => supabase
      .from('working_hours').select('id, user_id, day_of_week, start_time, end_time, is_active')
      .eq('user_id', zielId).order('id').range(von, bis)),
    alleSeiten((/** @type {number} */ von, /** @type {number} */ bis) => supabase
      .from('employee_standort_plan').select('id, employee_id, business_id, weekday, datum, gueltig_ab, von, bis')
      .eq('employee_id', zielId).order('id').range(von, bis)),
    alleSeiten((/** @type {number} */ von, /** @type {number} */ bis) => supabase
      .from('custom_days').select('id, date, type, start_time, end_time, business_id')
      .eq('owner_id', tenantId).gte('date', heute).order('date').order('id').range(von, bis)),
  ]);
  return berechneAusfallTage({
    jetzt: jetztDate,
    zielId,
    workingHours,
    standortPlan,
    standortIds,
    closedDaysByBusiness: new Map(businesses.map((/** @type {any} */ b) => [String(b.id), Array.isArray(b.closed_days) ? b.closed_days : []])),
    customDays,
  });
}

/** @param {any} p */
function personenName(p) {
  const voll = [p?.owner_first_name, p?.owner_last_name].filter(Boolean).join(' ').trim();
  return voll || String(p?.business_name || p?.email || 'Mitarbeiter:in').trim();
}

/**
 * Anrufliste für den gemeldeten Berliner Tag (Konsey §6): nur Termine ab jetzt. Ein Gruppenkopf ist kein
 * Patient; seine Teilnehmenden werden über group_parent_id geladen. Leads nur aus der eigenen Praxis.
 * Wirft bei jedem Lesefehler — der Aufrufer zeigt dann „Liste nicht ladbar“ statt einer leeren Liste.
 * @param {any} supabase
 * @param {{ tenantId: string, zielId: string, datum: string, jetzt: Date }} p
 */
async function ladeAnrufliste(supabase, { tenantId, zielId, datum, jetzt }) {
  const grenzen = berlinTagesgrenzen(datum);
  if (!grenzen) throw new Error('AUSFALL_TAG');
  const termine = await alleSeiten((/** @type {number} */ von, /** @type {number} */ bis) => supabase
    .from('bookings')
    .select(TERMIN_FELDER)
    .eq('owner_id', tenantId)
    .eq('user_id', zielId)
    .in('status', ['confirmed', 'pending'])
    .is('group_parent_id', null)
    .gte('start_time', grenzen.von)
    .lt('start_time', grenzen.bisExklusiv)
    .order('start_time', { ascending: true })
    .order('id')
    .range(von, bis));
  const koepfe = termine.filter((/** @type {any} */ t) => t?.is_group === true).map((/** @type {any} */ t) => String(t.id));
  const teilnehmer = await inBloecken(koepfe, (/** @type {string[]} */ teil, /** @type {number} */ von, /** @type {number} */ bis) => supabase
    .from('bookings')
    .select(TERMIN_FELDER)
    .eq('owner_id', tenantId)
    .in('status', ['confirmed', 'pending'])
    .in('group_parent_id', teil)
    .order('start_time', { ascending: true })
    .order('id')
    .range(von, bis));
  return filtereAnruflisteAbJetzt(
    [...termine.filter((/** @type {any} */ t) => t?.is_group !== true && !istInternerBlocker(t)), ...teilnehmer]
      .map((/** @type {any} */ t) => ({ ...t, leads: t?.leads && String(t.leads.owner_id) === tenantId ? t.leads : null })),
    jetzt
  );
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
        // Je angemeldeter Person, nicht je IP: Eine Praxis sitzt meist hinter EINER Adresse, und jedes
        // Dashboard-Laden fragt /berechtigung (Inhaber zusätzlich /offen) ab — je IP sperrte schon ein
        // volles Team den Knopf still (Live-Test 19.12.2026). Läuft nach authMiddleware, req.auth ist gesetzt.
        keyGenerator: (/** @type {any} */ req) => `ausfall|${req.auth?.userId || req.ip}`,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: 'Zu viele Anfragen. Bitte kurz warten oder Praxisleitung anrufen.' },
      });

  // Probeaufruf ohne Wirkung: Nur mit EXECUTE antwortet die DB-Funktion (ab 0188) auf lauter NULL mit
  // { bereit: true }. Gesperrt (permission denied), fehlend (PGRST202) oder alter Rumpf (0143 wirft) → aus.
  let aktivBis = 0;
  let aktivWert = false;
  async function istAktiv() {
    if (Date.now() < aktivBis) return aktivWert;
    let wert = false;
    try {
      const { data, error } = await supabase.rpc('ausfall_melden_speichern', {
        p_melder_id: null, p_ziel_id: null, p_tag: null, p_heute: null, p_naechster_tag: null,
      });
      wert = !error && data?.bereit === true;
    } catch {
      wert = false;
    }
    aktivWert = wert;
    aktivBis = Date.now() + AKTIV_MS;
    return wert;
  }
  /** @param {any} res */
  const ausgeschaltet = (res) => {
    const { status, code, error } = uebersetzeDbFehler({ code: 'PGRST202' });
    return res.status(status).json({ error, code });
  };

  // ── 1. Berechtigung & wählbare Zielpersonen ───────────────────────────────────────────────
  router.get('/ausfall-melden/berechtigung', authMiddleware, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
    try {
      const userId = String(req.auth?.userId || '');
      const tenantId = String(req.auth?.tenantId || '');
      const role = String(req.auth?.role || '');
      const jetztBerlin = berlinDatumUndMinuten(jetzt());
      if (!userId || !istUuid(tenantId) || !jetztBerlin) return res.status(401).json({ error: 'Anmeldung erforderlich.' });
      if (!(await istAktiv())) return res.json({ erlaubt: false, ziele: [], aktiv: false });

      const k = await ladeKontext(supabase, tenantId, userId, jetztBerlin.datum);
      const melder = k.profile.find((/** @type {any} */ p) => String(p.id) === userId);
      if (!melder || melder.is_active !== true || k.ausgetreten.has(userId)) {
        return res.json({ erlaubt: false, ziele: [], aktiv: true });
      }

      const istInhaber = role === 'owner' && userId === tenantId;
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

      return res.json({ erlaubt: ziele.length > 0, ziele, aktiv: true });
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
      const zielId = String(req.query?.zielId || '').trim().toLowerCase();
      const jetztDate = jetzt();
      const jetztBerlin = berlinDatumUndMinuten(jetztDate);

      if (!userId || !istUuid(tenantId) || !jetztBerlin) return res.status(401).json({ error: 'Anmeldung erforderlich.' });
      if (!istUuid(zielId) || zielId === userId) return res.status(400).json({ error: FEHLER_UNKLAR });
      if (!(await istAktiv())) return ausgeschaltet(res);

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

      const istInhaber = role === 'owner' && userId === tenantId;
      if (!istInhaber && !standortIds.every((bid) => k.melderRechtStandorte.has(bid))) {
        return res.status(403).json({ error: 'Keine Berechtigung für alle Standorte dieser Person.' });
      }

      const erg = await berechneTage(supabase, { tenantId, zielId, jetztDate, heute: jetztBerlin.datum, standortIds, businesses: k.businesses });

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
      const zielId = String(req.body?.zielId || '').trim().toLowerCase();
      const datum = String(req.body?.datum || '').trim();
      const jetztDate = jetzt();
      const jetztBerlin = berlinDatumUndMinuten(jetztDate);

      if (!userId || !istUuid(tenantId) || !jetztBerlin) return res.status(401).json({ error: 'Anmeldung erforderlich.' });
      if (!istUuid(zielId) || !istIsoDatum(datum) || zielId === userId) {
        return res.status(400).json({ error: FEHLER_UNKLAR });
      }
      if (!(await istAktiv())) return ausgeschaltet(res);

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

      const istInhaber = role === 'owner' && userId === tenantId;
      if (!istInhaber && !standortIds.every((bid) => k.melderRechtStandorte.has(bid))) {
        return res.status(403).json({ error: 'Keine Berechtigung für alle Standorte dieser Person.' });
      }

      const erg = await berechneTage(supabase, { tenantId, zielId, jetztDate, heute: jetztBerlin.datum, standortIds, businesses: k.businesses });
      if (!erg.ok || !erg.tage?.some((/** @type {any} */ t) => t.datum === datum)) {
        // Meist: Dialog stand über Mitternacht/Arbeitsende offen — sagen, was zu tun ist.
        return res.status(400).json({ error: 'Dieser Tag ist nicht mehr wählbar. Bitte den Dialog neu öffnen.', code: 'AUSFALL_TAG_UNGUELTIG' });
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

      // Anrufliste: Lesefehler → null (Oberfläche sagt „nicht ladbar“), nie eine scheinbar leere Liste.
      const anrufliste = await ladeAnrufliste(supabase, { tenantId, zielId, datum, jetzt: jetztDate }).catch((err) => {
        console.error('[ausfall-melden/anrufliste]', /** @type {any} */ (err)?.code || 'Fehler');
        return null;
      });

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
      if (!userId || !istUuid(tenantId)) return res.status(401).json({ error: 'Anmeldung erforderlich.' });
      if (role !== 'owner' || userId !== tenantId) return res.status(403).json({ error: 'Nur für die Praxisleitung.' });

      // Nur echte Meldungen (gemeldet_am, wird nie geleert) und vollständig: Früher kappten die 50
      // neuesten ungeprüften „abwesend“-Einträge — manuelle Einträge davor ließen Meldungen verschwinden.
      const rows = await alleSeiten((/** @type {number} */ von, /** @type {number} */ bis) => supabase
        .from('time_offs')
        .select('id, employee_id, start_date, end_date, type, created_at, approved_at')
        .eq('owner_id', tenantId)
        .eq('type', 'abwesend')
        .not('gemeldet_am', 'is', null)
        .is('approved_at', null)
        .order('created_at', { ascending: false })
        .order('id')
        .range(von, bis));
      const offeneIds = rows.map((/** @type {any} */ r) => String(r.id)).filter(Boolean);
      if (!offeneIds.length) return res.json({ eintraege: [] });

      // Melder und Meldungszeitpunkt aus dem atomaren Protokoll (nur echte Ausfallmeldungen,
      // nicht manuelle Inhaber-Eintraege mit type='abwesend'; nutzt bestehende Spalten aus SCHEMA.sql).
      const logs = await inBloecken(offeneIds, (/** @type {string[]} */ teil, /** @type {number} */ von, /** @type {number} */ bis) => supabase
        .from('data_access_log')
        .select('resource_id, user_id, occurred_at')
        .eq('owner_id', tenantId)
        .eq('resource', 'ausfall_melden')
        .eq('action', 'INSERT')
        .in('resource_id', teil)
        .order('resource_id')
        .order('occurred_at')
        .range(von, bis));

      const logByTimeOff = new Map(
        logs.map((/** @type {any} */ l) => [String(l.resource_id), l])
      );
      const gemeldete = rows.filter((/** @type {any} */ r) => logByTimeOff.has(String(r.id)));
      if (!gemeldete.length) return res.json({ eintraege: [] });

      const ids = [...new Set(gemeldete.flatMap((/** @type {any} */ r) => {
        const log = logByTimeOff.get(String(r.id));
        return [r.employee_id, log?.user_id];
      }).filter(Boolean))];
      const profs = await inBloecken(ids.map(String), (/** @type {string[]} */ teil, /** @type {number} */ von, /** @type {number} */ bis) => supabase
        .from('profiles')
        .select('id, business_name, owner_first_name, owner_last_name, email')
        .in('id', teil)
        .or(`id.eq.${tenantId},owner_id.eq.${tenantId}`)
        .order('id')
        .range(von, bis));
      const nameById = new Map(profs.map((/** @type {any} */ p) => [String(p.id), personenName(p)]));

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
      const id = String(req.params?.id || '').trim().toLowerCase();
      if (!userId || !istUuid(tenantId)) return res.status(401).json({ error: 'Anmeldung erforderlich.' });
      if (role !== 'owner' || userId !== tenantId) return res.status(403).json({ error: 'Nur für die Praxisleitung.' });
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
        .eq('type', 'abwesend')
        .not('gemeldet_am', 'is', null) // nur Ausfallmeldungen, keine Urlaubs-/Krank-Einträge „mitbestätigen“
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
      const zielId = String(req.body?.zielId || '').trim().toLowerCase();
      const datum = String(req.body?.datum || '').trim();
      if (!userId || !istUuid(tenantId)) return res.status(401).json({ error: 'Anmeldung erforderlich.' });
      if (role !== 'owner' || userId !== tenantId) return res.status(403).json({ error: 'Nur für die Praxisleitung.' });
      if (!istUuid(zielId) || !istIsoDatum(datum)) return res.status(400).json({ error: 'Ungültige Angaben.' });
      if (!(await istAktiv())) return ausgeschaltet(res);

      // Nur Personen DIESER Praxis; die ID kommt kanonisch aus der DB (die DB-Funktion vergleicht als Text).
      const person = await alleSeiten((/** @type {number} */ von, /** @type {number} */ bis) => supabase
        .from('profiles')
        .select('id')
        .eq('id', zielId)
        .eq('owner_id', tenantId)
        .order('id')
        .range(von, bis));
      if (person.length !== 1) return res.status(404).json({ error: 'Person nicht gefunden.' });

      const { error } = await supabase.from('data_access_log').insert({
        user_id: userId,
        owner_id: tenantId,
        method: 'API',
        path: '/api/ausfall-melden/sperre-aufheben',
        resource: 'ausfall_melden',
        action: 'SPERRE_AUFGEHOBEN',
        metadata: { betroffener_id: String(person[0].id), zieltag: datum },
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
