// Warteliste (waiting list) HTTP routes.
//
// GET    /api/warteliste          — list all 'waiting' entries (with lead name join)
// POST   /api/warteliste          — add a new waiting-list entry
// PATCH  /api/warteliste/:id      — update status (matched | cancelled)
// DELETE /api/warteliste/:id      — remove an entry
// POST   /api/warteliste/match    — find suitable waiting-list candidates for a freed booking slot or a free gap (#395)

import { istGruppenLeistung, istLogoPraxis } from '../../lib/logo-gruppe.js';
import express from 'express';
import { validateLead } from '../../booking/public-guards.js';
import { getCanonicalOwnerId, validateAuthenticatedService } from '../../booking/auth-guards.js';
import { createClient } from '@supabase/supabase-js';
import { KONTO_ZUGANG_FELDER, leseBearerToken, pruefeKontoZugang } from '../../lib/konto-zugang.js';
import { wartelisteZeitfensterGueltig } from '../../booking/warteliste-zeitfenster.js';
import { passendFuerLuecke, passtZumSlot, pruefeLuecke, pruefeZusatzfelder, slotAusTermin, warumNichtPassend } from '../../lib/warteliste-abgleich.js';
import { planungLaden } from '../../booking/termin-planung.js';
import { terminPruefen } from '../../booking/termin-pruefung.js';
import { berlinTagesgrenzen } from '../../lib/berlin-tag.js';

const router = express.Router();
/** @type {import('@supabase/supabase-js').SupabaseClient<any>} */
const supabase = createClient(
  /** @type {string} */ (process.env.SUPABASE_URL),
  /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
  { auth: { persistSession: false } }
);

// ---------- shared auth helper ----------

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
    .from('profiles')
    .select(KONTO_ZUGANG_FELDER)
    .eq('id', u.user.id)
    .single();
  if (pErr || !profile) { res.status(403).json({ error: 'Profile not found' }); return null; }

  const zugang = pruefeKontoZugang(profile, u.user.id);
  if (!zugang.ok) { res.status(zugang.status).json({ error: zugang.error }); return null; }

  return { user: u.user, profile, tenantId: zugang.tenantId };
}

/**
 * Never hydrate service-role joins: historical rows can contain foreign references.
 * @param {any[]} entries
 * @param {string} tenantId
 * @param {boolean} [includeServices=false]
 */
async function hydrateTenantLinks(entries, tenantId, includeServices = false) {
  const leadIds = [...new Set(entries.map(entry => entry.lead_id).filter(Boolean))];
  const serviceIds = includeServices
    ? [...new Set(entries.map(entry => entry.service_id).filter(Boolean))] : [];
  const leads = new Map();
  const services = new Map();
  // Begrenzte IN-Listen halten auch große Wartelisten unter HTTP-URL-Limits.
  for (let offset = 0; offset < leadIds.length; offset += 100) {
    const { data, error } = await supabase.from('leads')
      .select('id, first_name, last_name, phone, email')
      .eq('owner_id', tenantId).in('id', leadIds.slice(offset, offset + 100));
    if (error) throw error;
    for (const { id, ...contact } of data || []) leads.set(id, contact);
  }
  for (let offset = 0; offset < serviceIds.length; offset += 100) {
    const ids = serviceIds.slice(offset, offset + 100);
    // Canonical ownership is owner_id ?? user_id, including legacy services.
    const owned = await supabase.from('services').select('id, title, duration_minutes, business_id')
      .eq('owner_id', tenantId).in('id', ids);
    if (owned.error) throw owned.error;
    const legacy = await supabase.from('services').select('id, title, duration_minutes, business_id')
      .is('owner_id', null).eq('user_id', tenantId).in('id', ids);
    if (legacy.error) throw legacy.error;
    for (const { id, ...service } of [...(owned.data || []), ...(legacy.data || [])]) {
      services.set(id, service);
    }
  }
  return entries.map(entry => ({
    ...entry,
    leads: leads.get(entry.lead_id) || null,
    ...(includeServices ? { services: services.get(entry.service_id) || null } : {}),
  }));
}

// ============================================================================
// GET /api/warteliste
// Returns all 'waiting' entries for the authenticated tenant, joined with the
// lead's name for display purposes.
// ============================================================================
router.get('/', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { tenantId } = auth;

    const statusFilter = req.query.status || 'waiting';
    // Phase D: ?business_id= zeigt Einträge dieses Standorts und solche ohne Standortwunsch.
    const standort = typeof req.query.business_id === 'string' && /^[0-9a-f-]{36}$/i.test(req.query.business_id) ? req.query.business_id : null;

    const { data, error } = await supabase
      .from('warteliste')
      .select(`
        id, owner_id, lead_id, service_id,
        preferred_days, preferred_time_from, preferred_time_to,
        notes, priority, status, matched_booking_id, notified_at,
        created_at, updated_at, business_id, behandler_id, dauer_min, gueltig_bis, prescription_id
      `)
      .eq('owner_id', tenantId)
      .eq('status', statusFilter)
      .order('priority', { ascending: false })
      .order('created_at', { ascending: true });

    if (error) return res.status(500).json({ error: error.message });
    const zeilen = standort ? (data || []).filter((e) => !e.business_id || e.business_id === standort) : (data || []);
    return res.json(await hydrateTenantLinks(zeilen, tenantId, true));
  } catch (e) {
    console.error('[warteliste/GET]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

// ============================================================================
// POST /api/warteliste
// Body: { lead_id?, service_id?, preferred_days?, preferred_time_from?,
//         preferred_time_to?, notes?, priority? }
// Creates a new waiting-list entry with status 'waiting'.
// ============================================================================
router.post('/', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { tenantId } = auth;

    const {
      lead_id,
      service_id,
      preferred_days,
      preferred_time_from,
      preferred_time_to,
      notes,
      priority,
    } = req.body || {};

    if (!wartelisteZeitfensterGueltig(preferred_time_from, preferred_time_to)) {
      return res.status(400).json({ error: 'Ungültiges Zeitfenster. Die Endzeit muss nach der Startzeit liegen.' });
    }
    const zusatz = pruefeZusatzfelder(req.body);
    if (!zusatz.ok) return res.status(400).json({ error: zusatz.error });

    for (const [field, value] of [['lead_id', lead_id], ['service_id', service_id]]) {
      if (value == null || value === '') continue;
      if (typeof value !== 'string') return res.status(400).json({ error: `Ungültige Referenz: ${field}` });
      const result = field === 'lead_id'
        ? await validateLead(supabase, value, tenantId)
        : await validateAuthenticatedService(supabase, value, tenantId);
      if (!result.ok) return res.status(result.status ?? 400).json({ error: result.error });
    }

    const payload = {
      owner_id: tenantId,
      lead_id: lead_id || null,
      service_id: service_id || null,
      preferred_days: Array.isArray(preferred_days) ? preferred_days : [],
      preferred_time_from: preferred_time_from || null,
      preferred_time_to: preferred_time_to || null,
      notes: notes || null,
      priority: Number(priority) || 1,
      status: 'waiting',
      ...zusatz.felder,
    };

    const { data, error } = await supabase
      .from('warteliste')
      .insert(payload)
      .select()
      .single();

    // 23514 = Referenzprüfung (Trigger 0120/0167) oder CHECK: Eingabefehler, kein Serverfehler.
    if (error) return res.status(error.code === '23514' ? 400 : 500).json({ error: error.message });
    return res.status(201).json(data);
  } catch (e) {
    console.error('[warteliste/POST]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

// ============================================================================
// PATCH /api/warteliste/:id
// Body: { status, matched_booking_id? }
// Allowed status transitions: waiting → matched | cancelled
// ============================================================================
router.patch('/:id', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { tenantId } = auth;

    const { status, matched_booking_id, notes, priority, nur_wenn_wartend, kontaktiert } = req.body || {};
    const zusatz = pruefeZusatzfelder(req.body);
    if (!zusatz.ok) return res.status(400).json({ error: zusatz.error });

    const allowedStatuses = ['waiting', 'matched', 'cancelled'];
    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({ error: `status must be one of: ${allowedStatuses.join(', ')}` });
    }

    // Verify ownership
    const { data: existing, error: fetchErr } = await supabase
      .from('warteliste')
      .select('id, owner_id')
      .eq('id', req.params.id)
      .single();

    if (fetchErr || !existing) return res.status(404).json({ error: 'Warteliste entry not found' });
    if (existing.owner_id !== tenantId) return res.status(403).json({ error: 'Forbidden' });

    if (matched_booking_id != null) {
      if (typeof matched_booking_id !== 'string' || !matched_booking_id) {
        return res.status(400).json({ error: 'Ungültige Buchung' });
      }
      const { data: booking, error: bookingError } = await supabase.from('bookings')
        .select('id, owner_id, user_id').eq('id', matched_booking_id).maybeSingle();
      if (bookingError) return res.status(500).json({ error: 'Interner Serverfehler' });
      if (!booking || getCanonicalOwnerId(booking) !== tenantId) return res.status(400).json({ error: 'Ungültige Buchung' });
    }

    /** @type {Record<string, unknown>} */
    const updates = {};
    if (status !== undefined)              updates.status              = status;
    if (matched_booking_id !== undefined)  updates.matched_booking_id  = matched_booking_id;
    if (notes !== undefined)               updates.notes               = notes;
    if (priority !== undefined)            updates.priority             = Number(priority);
    Object.assign(updates, zusatz.felder);

    // Phase D: Anruf/Mail aus dem Nachrücker-Dialog vermerkt den Kontakt, damit niemand doppelt anruft.
    if (status === 'matched' || kontaktiert === true) {
      updates.notified_at = new Date().toISOString();
    }

    // Phase D: Vermitteln „beansprucht“ den Eintrag atomar — nur aus „wartend“. Zwei gleichzeitige Übernahmen
    // desselben Wunsches: genau eine gewinnt, die andere bekommt 409 und legt keinen Termin an.
    let q = supabase.from('warteliste').update(updates).eq('owner_id', tenantId).eq('id', req.params.id);
    if (nur_wenn_wartend === true) q = q.eq('status', 'waiting');
    const { data, error } = await q.select().maybeSingle();

    if (error) return res.status(error.code === '23514' ? 400 : 500).json({ error: error.message });
    if (!data) return res.status(409).json({ error: 'BEREITS_VERMITTELT', hinweis: 'Dieser Eintrag wurde gerade schon vermittelt.' });
    return res.json(data);
  } catch (e) {
    console.error('[warteliste/PATCH]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

// ============================================================================
// DELETE /api/warteliste/:id
// Removes a waiting-list entry. Only the OWNER may delete — not the team.
//
// 17.09.2026 (Ops-Karte #253): das Team hat auf `warteliste` seit Migration
// 0022 SELECT/INSERT/UPDATE, aber bewusst KEIN DELETE (Art. 5 Abs. 1 lit. d —
// ein fremder Wunsch soll nicht unbemerkt verschwinden; storniert wird über
// `status = 'cancelled'`). Diese Route läuft mit dem service_role-Schlüssel
// und sieht RLS gar nicht: `resolveAuth` löst einen Angestellten auf den
// Mandanten seines Inhabers auf, `tenantId` hätte also gepasst und die Zeile
// wäre gelöscht worden — die RLS-Entscheidung wäre hier durchgefallen.
// Deshalb steht die Rollenprüfung im Code. Siehe compliance/LEGAL_DECISIONS.md,
// Eintrag vom 17.09.2026.
// ============================================================================
router.delete('/:id', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { tenantId, profile } = auth;

    if (profile.role !== 'owner') {
      return res.status(403).json({ error: 'Nur der Inhaber darf Wartelisten-Einträge löschen. Zum Stornieren status=cancelled verwenden.' });
    }

    // Verify ownership before delete
    const { data: existing, error: fetchErr } = await supabase
      .from('warteliste')
      .select('id, owner_id')
      .eq('id', req.params.id)
      .single();

    if (fetchErr || !existing) return res.status(404).json({ error: 'Warteliste entry not found' });
    if (existing.owner_id !== tenantId) return res.status(403).json({ error: 'Forbidden' });

    const { error } = await supabase
      .from('warteliste')
      .delete()
      .eq('owner_id', tenantId)
      .eq('id', req.params.id);

    if (error) return res.status(500).json({ error: error.message });
    return res.json({ ok: true });
  } catch (e) {
    console.error('[warteliste/DELETE]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

// ============================================================================
// POST /api/warteliste/match
// Body: { booking_id } — a newly freed/cancelled booking
//
// Finds all 'waiting' warteliste entries for the same tenant that match:
//   1. service_id matches the cancelled booking's service_id (if provided)
//   2. The cancelled booking's weekday is included in preferred_days (if set)
//   3. The cancelled booking's time falls within preferred_time_from/to (if set)
//
// Returns a ranked list of candidates (ordered by priority DESC, created_at ASC).
// Does NOT automatically update status — caller decides which candidate to notify.
//
// Lücken-Modus (#395): Body { luecke: { start_time, user_id, business_id? } } — eine freie Stelle im Kalender statt
// eines Termins. Passend ist, wer die Wunschkriterien erfüllt UND für die benötigte Dauer (Wunsch → Leistung → 30)
// ab start_time ohne jeden Konflikt der Terminmaske buchbar wäre (Termine, Arbeitszeit, Pause, Abwesenheit,
// Standortplan, Raum, Zertifikat, Vergangenheit). Jeder Kandidat trägt `benoetigt_min`.
// ============================================================================
const KANDIDAT_FELDER = `
        id, lead_id, service_id, preferred_days,
        preferred_time_from, preferred_time_to,
        notes, priority, created_at, business_id, behandler_id, dauer_min, gueltig_bis, prescription_id
      `;

/**
 * @param {import('express').Response} res
 * @param {string} tenantId
 * @param {unknown} eingabe
 */
async function lueckeAbgleichen(res, tenantId, eingabe) {
  const geprueft = pruefeLuecke(eingabe);
  if (!geprueft.ok) return res.status(400).json({ error: geprueft.error });
  const { start, empId, businessId } = geprueft.luecke;
  const startIso = new Date(start).toISOString();
  const slot = slotAusTermin({ start_time: startIso, user_id: empId, business_id: businessId });

  const { data: kandidaten, error } = await supabase.from('warteliste').select(KANDIDAT_FELDER)
    .eq('owner_id', tenantId).eq('status', 'waiting')
    .order('priority', { ascending: false }).order('created_at', { ascending: true });
  if (error) return res.status(500).json({ error: error.message });

  /** @type {any[]} */
  let passend = [];
  // Erst die billigen Wunschkriterien; nur wer sie erfüllt, braucht Planungsdaten (slot.dauer ist hier null).
  const vorab = (kandidaten || []).filter((e) => warumNichtPassend(e, slot) === null);
  if (vorab.length) {
    const mitLeistung = await hydrateTenantLinks(vorab, tenantId, true);
    const tag = berlinTagesgrenzen(slot.datum);
    if (!tag) return res.status(400).json({ error: 'Ungültige Startzeit.' });
    /** @type {Awaited<ReturnType<typeof planungLaden>>} */
    let daten;
    try {
      daten = await planungLaden(supabase, {
        ownerId: tenantId, empId, businessId,
        serviceIds: [...new Set(mitLeistung.filter((e) => e.services).map((e) => e.service_id))],
        von: tag.von, bis: tag.bisExklusiv, tag: slot.datum, folgetag: slot.datum,
      });
    } catch {
      return res.status(503).json({ error: 'Verfügbarkeit konnte nicht geprüft werden. Bitte erneut versuchen.' });
    }
    // SG.1: Wer auf eine Logopädie-Gruppe wartet, bekommt keine freie Stelle angeboten.
    const gruppenWunsch = new Set(daten.leistungen.filter((l) => istGruppenLeistung(l)).map((l) => l.id));
    const ohneGruppen = gruppenWunsch.size && await istLogoPraxis(supabase, tenantId)
      ? mitLeistung.filter((e) => !gruppenWunsch.has(e.service_id)) : mitLeistung;
    passend = passendFuerLuecke(ohneGruppen, slot, (e, dauer) => {
      const leistungen = e.services ? daten.leistungen.filter((l) => l.id === e.service_id) : [];
      return terminPruefen({ ...daten, leistungen, serviceIds: leistungen.map((l) => l.id) }, {
        start, dauer, empId, roomId: null, id: null,
        ohneRaum: leistungen.length > 0 && leistungen.every((l) => /** @type {any} */ (l).is_online_meeting),
      });
    });
  }
  return res.json({
    booking: null,
    luecke: { start_time: startIso, user_id: empId, business_id: businessId, weekday: slot.wochentag, time: slot.zeit },
    candidates: passend,
    total: passend.length,
  });
}

router.post('/match', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { tenantId } = auth;

    const { booking_id, luecke } = req.body || {};
    if (!booking_id && luecke !== undefined) return await lueckeAbgleichen(res, tenantId, luecke);
    if (!booking_id) return res.status(400).json({ error: 'booking_id is required' });

    // 1. Fetch the freed booking
    const { data: booking, error: bErr } = await supabase
      .from('bookings')
      .select('id, owner_id, service_id, start_time, end_time, user_id, business_id, is_group, group_parent_id')
      .eq('id', booking_id)
      .single();

    if (bErr || !booking) return res.status(404).json({ error: 'Booking not found' });
    if (booking.owner_id !== tenantId) return res.status(403).json({ error: 'Forbidden' });

    // SG.1: Ein frei gewordener Platz in einer Logopädie-Gruppe wird niemandem angeboten.
    if ((booking.is_group || booking.group_parent_id) && await istLogoPraxis(supabase, tenantId)) {
      return res.json({ booking: { id: booking.id }, candidates: [], total: 0 });
    }

    // 2. Freier Termin in Berliner Ortszeit (Wochentag, Uhrzeit, Dauer, Standort, Behandler:in)
    const slot = slotAusTermin(booking);

    // 3. Fetch all 'waiting' entries for this tenant
    const { data: candidates, error: cErr } = await supabase
      .from('warteliste')
      .select(KANDIDAT_FELDER)
      .eq('owner_id', tenantId)
      .eq('status', 'waiting')
      .order('priority', { ascending: false })
      .order('created_at', { ascending: true });

    if (cErr) return res.status(500).json({ error: cErr.message });

    // 4. Filter (lib/warteliste-abgleich.js): Leistung, Tag, Uhrzeit, Standort, Behandler:in, Dauer, Ablauf
    const matched = (candidates || []).filter((entry) => passtZumSlot(entry, slot));

    return res.json({
      booking: {
        id: booking.id,
        service_id: booking.service_id,
        start_time: booking.start_time,
        weekday: slot.wochentag,
        time: slot.zeit,
      },
      candidates: await hydrateTenantLinks(matched, tenantId),
      total: matched.length,
    });
  } catch (e) {
    console.error('[warteliste/match]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

export default router;
