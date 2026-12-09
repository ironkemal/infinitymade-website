import express from 'express';
import { behandlerZahl } from '../lib/praxis-nutzung.js';
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { createClient } from '@supabase/supabase-js';
import { requireAuth } from '../ai/auth.js';
import { logAccess } from '../_lib/access-log.js';
import { appBaseUrl as kutuAppBaseUrl, istKutu } from '../lib/dagitim.js';
import {
  generateSetupCode,
  formatSetupCode,
  hashCode,
  verifyCode,
  isCodeExpired,
  calculateExpiryDate,
} from './mitarbeiter-zugang-code.js';
import { pruefePasswort } from '../lib/passwort-regel.js';
import { entitlementsFuer, mitarbeiterLimitFuerRpc, neuerBehandlerBlockiert, vertretungStand } from '../lib/entitlements.js';
import { ladeUeberschreibung } from '../lib/praxis-ueberschreibung.js';

const router = express.Router();

const supabase = createClient(
  /** @type {string} */ (process.env.SUPABASE_URL),
  /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
  { auth: { persistSession: false } }
);

/** @param {any} str */
function cleanSlug(str) {
  return (str || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

// ── Rate Limiter ─────────────────────────────────────────────────────────────

// a) Mitarbeiter anlegen: 10 pro Stunde pro Inhaber-UserId
const createEmployeeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (/** @type {any} */ req) => /** @type {string} */ (req.auth?.userId || req.ip),
  message: { error: 'Zu viele Mitarbeiter-Neuanlagen. Bitte warten Sie eine Stunde.' },
});

// b) Neuen Einrichtungscode erzeugen: 20 pro Stunde pro Inhaber-UserId
const resetCodeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (/** @type {any} */ req) => /** @type {string} */ (req.auth?.userId || req.ip),
  message: { error: 'Zu viele Anfragen für Einrichtungscodes. Bitte warten Sie eine Stunde.' },
});

// c) Erstanmeldung (öffentlich): 5 Versuche pro 15 Minuten pro IP
const erstanmeldungLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zu viele Versuche. Bitte warten Sie 15 Minuten.' },
});

// ── a) POST /team/mitarbeiter ────────────────────────────────────────────────
router.post('/team/mitarbeiter', requireAuth, createEmployeeLimiter, async (req, res) => {
  const ownerId = req.auth.userId;

  try {
    // 1. Rolle des Aufrufers prüfen (muss 'owner' sein)
    const { data: callerProfile, error: callerErr } = await supabase
      .from('profiles')
      .select('id, role, plan, plan_status, sector, business_name, company_code')
      .eq('id', ownerId)
      .maybeSingle();

    if (callerErr || !callerProfile) {
      return res.status(403).json({ error: 'Profil des Aufrufers nicht gefunden.' });
    }
    if (callerProfile.role !== 'owner') {
      return res.status(403).json({ error: 'Nur Praxisinhaber können Mitarbeiter anlegen.' });
    }

    // 2. Body-Validierung
    const rawVorname = req.body?.vorname || req.body?.firstName || '';
    const rawNachname = req.body?.nachname || req.body?.lastName || '';
    const rawEmail = req.body?.email || '';
    const rawAnrede = req.body?.anrede || null;

    const vorname = typeof rawVorname === 'string' ? rawVorname.trim() : '';
    const nachname = typeof rawNachname === 'string' ? rawNachname.trim() : '';
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    const anrede = typeof rawAnrede === 'string' && rawAnrede.trim().length ? rawAnrede.trim() : null;
    const telefon = typeof req.body?.telefon === 'string' && req.body.telefon.trim() ? req.body.telefon.trim().slice(0, 40) : null;

    if (!vorname || vorname.length > 100) {
      return res.status(400).json({ error: 'Vorname ist erforderlich (maximal 100 Zeichen).' });
    }
    if (!nachname || nachname.length > 100) {
      return res.status(400).json({ error: 'Nachname ist erforderlich (maximal 100 Zeichen).' });
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email) || email.length > 255) {
      return res.status(400).json({ error: 'Ungültige E-Mail-Adresse.' });
    }

    // Behandler-Merkmal (O-33): fehlt die Angabe (aelterer Client), zaehlt das Konto vorsichtshalber als Behandler:in.
    const rawBehandler = req.body?.ist_behandler;
    if (rawBehandler !== undefined && typeof rawBehandler !== 'boolean') {
      return res.status(400).json({ error: 'ist_behandler muss true oder false sein.' });
    }
    const istBehandler = rawBehandler !== false;

    // 3. Plan-Limit serverseitig prüfen
    // Eine Stelle fuer Paket/Grenzen: lib/entitlements.js (Box ohne Lizenz: keine Grenze, Lizenz folgt in Schritt 4).
    const ent = entitlementsFuer({ istKutu: istKutu(), plan: callerProfile.plan, planStatus: callerProfile.plan_status, ueberschreibung: istKutu() ? null : await ladeUeberschreibung(supabase, ownerId) });
    const lim = ent.max_mitarbeiter ?? Infinity;

    const { count, error: countErr } = await supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', ownerId)
      .eq('role', 'employee')
      .not('is_active', 'is', false);

    if (countErr) {
      return res.status(500).json({ error: 'Mitarbeiteranzahl konnte nicht ermittelt werden.' });
    }

    if (Number.isFinite(lim) && (count ?? 0) >= lim) {
      return res.status(409).json({
        error: `Plan-Limit erreicht: max. ${lim} Mitarbeiter im ${(callerProfile.plan || 'starter')}-Paket. Für mehr Mitarbeitende bitte „Plan erweitern anfragen“.`
      });
    }

    // 3b. Behandler-Grenze der Box-Lizenz (frueh und mit Klartext; die DB-Sperre 0147 bleibt das Netz).
    // Fehlt die Tabelle oder die Zeile (SaaS, Box ohne Lizenz), gibt es keine Grenze.
    if (istBehandler) {
      const { data: lizenzZeile, error: lizenzErr } = await supabase
        .from('box_lizenz_status').select('max_behandler, modus, paket, uhr_stand, vertretung_bis').maybeSingle();
      if (!lizenzErr && lizenzZeile) {
        const { count: behandlerAnzahl, error: bErr } = await behandlerZahl(supabase, ownerId);
        if (bErr) {
          return res.status(500).json({ error: 'Behandleranzahl konnte nicht ermittelt werden.' });
        }
        const sperre = neuerBehandlerBlockiert({ zeile: lizenzZeile, anzahl: behandlerAnzahl ?? 0 });
        if (sperre) return res.status(409).json({ error: sperre.text, code: sperre.code });
      }
    }

    // 4. Einrichtungscode + Zufallspasswort generieren
    const rawCode = generateSetupCode();
    const formattedCode = formatSetupCode(rawCode);
    const codeHash = hashCode(rawCode);
    const gueltigBis = calculateExpiryDate(7);
    const tempPassword = crypto.randomBytes(32).toString('base64');
    const fullName = `${vorname} ${nachname}`.trim();

    // 5. Auth-Konto bestätigt anlegen (email_confirm: true)
    const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
      email,
      password: tempPassword,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        first_name: vorname,
        last_name: nachname,
      },
      app_metadata: {
        einrichtung_hash: codeHash,
        einrichtung_bis: gueltigBis,
      }
    });

    if (authErr) {
      const msg = (authErr.message || '').toLowerCase();
      if (msg.includes('already registered') || msg.includes('already exists') || authErr.status === 422) {
        return res.status(409).json({ error: 'Für diese E-Mail-Adresse besteht bereits ein Konto.' });
      }
      return res.status(500).json({ error: 'Konto konnte nicht angelegt werden', detail: authErr.message });
    }

    const newUserId = authData.user.id;

    // 6. Profil & Zuordnungen vervollständigen (bei Fehlschlag wird das Auth-Konto bereinigt)
    try {
      const { error: zErr } = await supabase.rpc('mitarbeiter_zuordnen', {
        p_owner: ownerId,
        p_mitarbeiter: newUserId,
        p_limit: Number.isFinite(lim) ? lim : null,
        p_ist_behandler: istBehandler,
      });

      if (zErr) {
        if (String(zErr.message).includes('LIZENZ_GESPERRT')) {
          try {
            await supabase.auth.admin.deleteUser(newUserId);
          } catch (delErr) {
            console.error('[mitarbeiter-zugang] deleteUser Rollback fehlgeschlagen:', (/** @type {any} */ (delErr)).message);
          }
          return res.status(409).json({ error: 'Die Lizenz erlaubt derzeit keine neuen Behandler:innen. Bitte Lizenz prüfen.', code: 'LIZENZ_GESPERRT' });
        }
        if (String(zErr.message).includes('PLAN_LIMIT')) {
          try {
            await supabase.auth.admin.deleteUser(newUserId);
          } catch (delErr) {
            console.error('[mitarbeiter-zugang] deleteUser Rollback fehlgeschlagen:', (/** @type {any} */ (delErr)).message);
          }
          if (!Number.isFinite(lim)) {
            // Keine Mitarbeitergrenze, aber die DB-Sperre (0147) hat die Behandlergrenze der Lizenz durchgesetzt.
            return res.status(409).json({ error: 'Behandler-Limit erreicht: Das Lizenzpaket erlaubt keine weiteren Behandler:innen. Mitarbeitende ohne Behandlung (z. B. Empfang) sind unbegrenzt möglich.', code: 'PLAN_LIMIT' });
          }
          return res.status(409).json({
            error: `Plan-Limit erreicht: max. ${lim} Mitarbeiter im ${(callerProfile.plan || 'starter')}-Paket. Für mehr Mitarbeitende bitte „Plan erweitern anfragen“.`
          });
        }
        throw zErr;
      }

      const appBaseUrl = kutuAppBaseUrl(); // SITE_URL (Box) → APP_BASE_URL → SaaS-Adresse — O-150
      const ownerSlug = cleanSlug(callerProfile.business_name) || callerProfile.company_code?.toLowerCase() || cleanSlug(ownerId);
      const empSlug = cleanSlug(fullName);
      const bookingSlug = `${appBaseUrl}/booking.html?u=${ownerSlug}-${empSlug}`;

      // Trigger handle_new_user hat bereits (id, email) angelegt -> hier UPDATE
      const { error: pErr } = await supabase
        .from('profiles')
        .update({
          business_name: fullName,
          anrede: anrede,
          phone: telefon,
          plan: 'mitarbeiter',
          billing: null,
          plan_status: 'active',
          is_active: true,
          sector: callerProfile.sector || 'default',
          booking_slug: bookingSlug,
        })
        .eq('id', newUserId);

      if (pErr) throw pErr;

      // Arbeitszeiten vom Inhaber kopieren oder Standard Mo-Fr 08:00-17:00
      const { data: ownerWh } = await supabase
        .from('working_hours')
        .select('day_of_week, start_time, end_time, is_active')
        .eq('user_id', ownerId);

      /** @type {any[]} */
      let whRows = [];
      if (ownerWh && ownerWh.length > 0) {
        whRows = ownerWh.map(h => ({
          user_id: newUserId,
          day_of_week: h.day_of_week,
          start_time: h.start_time,
          end_time: h.end_time,
          is_active: h.is_active,
        }));
      } else {
        for (let d = 0; d < 7; d++) {
          whRows.push({
            user_id: newUserId,
            day_of_week: d,
            start_time: '08:00:00',
            end_time: '17:00:00',
            is_active: d >= 1 && d <= 5,
          });
        }
      }

      if (whRows.length > 0) {
        const { error: whErr } = await supabase.from('working_hours').insert(whRows);
        if (whErr) console.warn('[mitarbeiter-zugang] working_hours Fehler (nicht blockierend):', whErr.message);
      }

      // Zuordnung zum Standard-Standort und Mitarbeiter-Gruppe. Ohne Standort bleibt der
      // Mitarbeiter unzugeordnet und kann sich nicht anmelden (O-251) — das wird jetzt
      // gemeldet statt still übersprungen; die Box-Einrichtung legt den Standort seit
      // 22.11.2026 selbst an (setup/standard-standort.js).
      let standortFehlt = false;
      try {
        const { data: defaultBiz } = await supabase
          .from('businesses')
          .select('id')
          .eq('owner_id', ownerId)
          .eq('is_default', true)
          .maybeSingle();

        if (defaultBiz?.id) {
          const { data: mitGroup } = await supabase
            .from('employee_groups')
            .select('id')
            .eq('business_id', defaultBiz.id)
            .eq('name', 'Mitarbeiter')
            .maybeSingle();

          const { error: zuordnungErr } = await supabase.from('employee_business_assignments').upsert({
            employee_id: newUserId,
            business_id: defaultBiz.id,
            group_id: mitGroup?.id || null,
          }, { onConflict: 'employee_id,business_id' });
          if (zuordnungErr) { standortFehlt = true; console.warn('[mitarbeiter-zugang] Standort-Zuordnung fehlgeschlagen (nicht blockierend):', zuordnungErr.message); }
        } else {
          standortFehlt = true;
        }
      } catch (bizErr) {
        console.warn('[mitarbeiter-zugang] business-assignment Fehler (nicht blockierend):', (/** @type {any} */ (bizErr)).message);
      }

      // Audit-Log
      logAccess(supabase, {
        userId: ownerId,
        ownerId,
        method: 'POST',
        path: req.path,
        resource: 'mitarbeiter',
        resourceId: newUserId,
        action: 'angelegt',
        statusCode: 200,
        ip: req.ip,
      });

      return res.status(200).json({
        id: newUserId,
        email,
        einrichtungscode: formattedCode,
        gueltig_bis: gueltigBis,
        ...(standortFehlt ? { standort_fehlt: true } : {}),
      });

    } catch (setupErr) {
      // Rollback: Auth-Konto wieder löschen, kein verwaistes Konto hinterlassen
      console.error('[mitarbeiter-zugang] Fehler nach createUser, lösche Konto:', (/** @type {any} */ (setupErr)).message);
      try {
        await supabase.auth.admin.deleteUser(newUserId);
      } catch (delErr) {
        console.error('[mitarbeiter-zugang] deleteUser Rollback fehlgeschlagen:', (/** @type {any} */ (delErr)).message);
      }
      return res.status(500).json({
        error: 'Mitarbeiterprofil konnte nicht eingerichtet werden',
        detail: (/** @type {any} */ (setupErr)).message
      });
    }

  } catch (err) {
    console.error('[mitarbeiter-zugang] Unerwarteter Fehler bei Mitarbeiter-Anlage:', err);
    return res.status(500).json({ error: 'Interner Serverfehler' });
  }
});

/**
 * Nach dem Entfernen: Einsatzplan (employee_standort_plan, 0097) des Mitarbeiters loeschen — er hat nach dem
 * Austritt keinen Zweck mehr (db-ustasi 01.11.2026). mitarbeiter_anstellung bleibt bewusst stehen: Resturlaub-
 * Abgeltung (§ 7 Abs. 4 BUrlG) braucht Anspruch + time_offs; beide spaeter gemeinsam per Frist (legal-de).
 * Idempotent; ein Fehler hebt die Sperre nicht auf, er wird nur gemeldet.
 * @param {any} db
 * @param {{ ownerId: string, employeeId: string }} p
 * @returns {Promise<boolean>} true = geloescht oder nichts zu tun
 */
export async function standortplanAufraeumen(db, { ownerId, employeeId }) {
  try {
    const { error } = await db.from('employee_standort_plan').delete()
      .eq('owner_id', ownerId).eq('employee_id', employeeId);
    if (error) {
      console.error('[mitarbeiter-zugang] Standortplan nicht geloescht:', error.code || error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error('[mitarbeiter-zugang] Standortplan nicht geloescht:', (/** @type {any} */ (e))?.message);
    return false;
  }
}

/**
 * Austrittsdatum in mitarbeiter_anstellung vermerken (0098) — Basis der Loeschfrist fuer Anstellung und
 * time_offs (31.12. des dritten Jahres nach Austritt, legal-de; Ansicht module/ehemalige-mitarbeiter.js).
 * Ein vorhandenes Datum wird nie verschoben (wiederholtes Entfernen darf die Frist nicht verlaengern).
 * Ohne Anstellungszeile wird eine angelegt (Standardwerte), damit auch reine time_offs eine Frist haben.
 * @param {any} db
 * @param {{ ownerId: string, employeeId: string, heute?: string }} p
 * @returns {Promise<boolean>}
 */
export async function austrittVermerken(db, { ownerId, employeeId, heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }) }) {
  try {
    const { data, error } = await db.from('mitarbeiter_anstellung').select('austritt_am')
      .eq('owner_id', ownerId).eq('employee_id', employeeId).maybeSingle();
    if (error) throw error;
    if (data?.austritt_am) return true;
    const { error: e2 } = await db.from('mitarbeiter_anstellung')
      .upsert({ employee_id: employeeId, owner_id: ownerId, austritt_am: heute }, { onConflict: 'employee_id' });
    if (e2) throw e2;
    return true;
  } catch (e) {
    console.error('[mitarbeiter-zugang] Austritt nicht vermerkt:', (/** @type {any} */ (e))?.code || (/** @type {any} */ (e))?.message);
    return false;
  }
}

/**
 * Beim Reaktivieren: Austrittsdatum in mitarbeiter_anstellung zuruecknehmen, damit die Loeschfrist
 * (31.12. des dritten Jahres nach Austritt) nicht fuer eine aktive Person laeuft. Ein erneutes Entfernen
 * vermerkt dann ein neues Datum. Fehler hebt die Reaktivierung nicht auf, er wird nur gemeldet.
 * @param {any} db
 * @param {{ ownerId: string, employeeId: string }} p
 * @returns {Promise<boolean>}
 */
export async function austrittAufheben(db, { ownerId, employeeId }) {
  try {
    const { error } = await db.from('mitarbeiter_anstellung').update({ austritt_am: null })
      .eq('owner_id', ownerId).eq('employee_id', employeeId);
    if (error) throw error;
    return true;
  } catch (e) {
    console.error('[mitarbeiter-zugang] Austritt nicht aufgehoben:', (/** @type {any} */ (e))?.code || (/** @type {any} */ (e))?.message);
    return false;
  }
}

// ── POST /team/mitarbeiter/:id/entfernen ──────────────────────────────────────
// Mitarbeiter entfernen: Das Auth-Konto wird für 100 Jahre gesperrt (ban_duration)
// und aktive Sitzungen werden beendet, aber der Datensatz bleibt in profiles erhalten.
// So bleiben historische Behandlungs- und Abrechnungsdaten (GoBD) dem Mitarbeiter
// zugeordnet. is_active = false gibt den Platz im Kontingent frei.
router.post('/team/mitarbeiter/:id/entfernen', requireAuth, resetCodeLimiter, async (req, res) => {
  const ownerId = req.auth.userId;
  const targetId = req.params.id;

  try {
    // 1. Aufrufer muss owner sein
    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('id, role')
      .eq('id', ownerId)
      .maybeSingle();

    if (!callerProfile || callerProfile.role !== 'owner') {
      return res.status(403).json({ error: 'Nur Praxisinhaber dürfen Mitarbeiter entfernen.' });
    }

    // 2. Ziel-Mitarbeiter prüfen (owner_id muss = caller AND role = 'employee', sonst 404)
    const { data: targetProfile, error: tErr } = await supabase
      .from('profiles')
      .select('id, owner_id, role, is_active')
      .eq('id', targetId)
      .eq('owner_id', ownerId)
      .eq('role', 'employee')
      .maybeSingle();

    if (tErr || !targetProfile) {
      logAccess(supabase, {
        userId: ownerId,
        ownerId,
        method: 'POST',
        path: req.path,
        resource: 'mitarbeiter',
        resourceId: targetId,
        action: 'entfernt',
        statusCode: 404,
        ip: req.ip,
        metadata: { grund: 'nicht_gefunden' },
      });
      return res.status(404).json({ error: 'Mitarbeiter nicht gefunden.' });
    }

    if (targetProfile.is_active === false) {
      // Nachholen, falls das Aufraeumen beim ersten Entfernen scheiterte (idempotent).
      const planGeloescht = await standortplanAufraeumen(supabase, { ownerId, employeeId: targetId });
      const austritt = await austrittVermerken(supabase, { ownerId, employeeId: targetId });
      return res.status(200).json({ ok: true, bereits_entfernt: true, ...(planGeloescht && austritt ? {} : { aufraeumen_offen: true }) });
    }

    // 3. Auth-Konto sperren und Einrichtungscode entwerten
    const { error: banErr } = await supabase.auth.admin.updateUserById(targetId, {
      ban_duration: '876000h',
      app_metadata: {
        einrichtung_hash: null,
        einrichtung_bis: null,
      },
    });

    if (banErr) {
      console.error('[mitarbeiter-zugang] Mitarbeiter sperren fehlgeschlagen:', banErr.message);
      return res.status(500).json({ error: 'Mitarbeiter konnte nicht gesperrt werden' });
    }

    // 4. Aktive Sitzungen beenden (Fehler nur loggen)
    const { error: sErr } = await supabase.rpc('auth_sitzungen_beenden', { p_user: targetId });
    if (sErr) {
      console.error('[mitarbeiter-zugang] Sitzungen nicht beendet:', sErr.message);
    }

    // 5. Profil deaktivieren (owner_id und role bleiben wegen GoBD unverändert)
    const { error: upErr } = await supabase
      .from('profiles')
      .update({ is_active: false })
      .eq('id', targetId);

    if (upErr) {
      console.error('[mitarbeiter-zugang] Deaktivierung in profiles fehlgeschlagen:', upErr.message);
      return res.status(500).json({ error: 'Mitarbeiter konnte nicht deaktiviert werden' });
    }

    // 6. Einsatzplan aufraeumen (nach der Sperre: die Sperre ist die Schutzmassnahme, das hier nur Ordnung)
    const planGeloescht = await standortplanAufraeumen(supabase, { ownerId, employeeId: targetId });
    const austritt = await austrittVermerken(supabase, { ownerId, employeeId: targetId });

    // 7. Audit-Log & Antwort
    logAccess(supabase, {
      userId: ownerId,
      ownerId,
      method: 'POST',
      path: req.path,
      resource: 'mitarbeiter',
      resourceId: targetId,
      action: 'entfernt',
      statusCode: 200,
      ip: req.ip,
    });

    return res.status(200).json({ ok: true, ...(planGeloescht && austritt ? {} : { aufraeumen_offen: true }) });

  } catch (err) {
    console.error('[mitarbeiter-zugang] Unerwarteter Fehler beim Entfernen des Mitarbeiters:', err);
    return res.status(500).json({ error: 'Interner Serverfehler' });
  }
});

// ── b) POST /team/mitarbeiter/:id/einrichtungscode ───────────────────────────
router.post('/team/mitarbeiter/:id/einrichtungscode', requireAuth, resetCodeLimiter, async (req, res) => {
  const ownerId = req.auth.userId;
  const targetId = req.params.id;

  try {
    // 1. Aufrufer muss owner sein
    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('id, role')
      .eq('id', ownerId)
      .maybeSingle();

    if (!callerProfile || callerProfile.role !== 'owner') {
      return res.status(403).json({ error: 'Nur Praxisinhaber dürfen Einrichtungscodes neu erzeugen.' });
    }

    // 2. Ziel-Mitarbeiter prüfen (owner_id muss = caller AND role = 'employee', sonst 404)
    const { data: targetProfile, error: tErr } = await supabase
      .from('profiles')
      .select('id, owner_id, role')
      .eq('id', targetId)
      .eq('owner_id', ownerId)
      .eq('role', 'employee')
      .not('is_active', 'is', false)
      .maybeSingle();

    if (tErr || !targetProfile) {
      logAccess(supabase, {
        userId: ownerId,
        ownerId,
        method: 'POST',
        path: req.path,
        resource: 'mitarbeiter',
        resourceId: targetId,
        action: 'einrichtungscode_neu',
        statusCode: 404,
        ip: req.ip,
        metadata: { grund: 'nicht_gefunden' },
      });
      return res.status(404).json({ error: 'Mitarbeiter nicht gefunden.' });
    }

    // 3. Neuen Code erzeugen + temporäres Passwort rotieren
    const rawCode = generateSetupCode();
    const formattedCode = formatSetupCode(rawCode);
    const codeHash = hashCode(rawCode);
    const gueltigBis = calculateExpiryDate(7);
    const newTempPassword = crypto.randomBytes(32).toString('base64');

    // 4. In app_metadata speichern + Passwort ungültig machen
    const { error: updErr } = await supabase.auth.admin.updateUserById(targetId, {
      password: newTempPassword,
      app_metadata: {
        einrichtung_hash: codeHash,
        einrichtung_bis: gueltigBis,
      }
    });

    if (updErr) {
      return res.status(500).json({
        error: 'Einrichtungscode konnte nicht aktualisiert werden',
        detail: updErr.message
      });
    }

    const { error: sErr } = await supabase.rpc('auth_sitzungen_beenden', { p_user: targetId });
    if (sErr) {
      console.error('[mitarbeiter-zugang] Sitzungen nicht beendet:', sErr.message);
    }

    // Audit-Log
    logAccess(supabase, {
      userId: ownerId,
      ownerId,
      method: 'POST',
      path: req.path,
      resource: 'mitarbeiter',
      resourceId: targetId,
      action: 'einrichtungscode_neu',
      statusCode: 200,
      ip: req.ip,
    });

    return res.status(200).json({
      einrichtungscode: formattedCode,
      gueltig_bis: gueltigBis,
    });

  } catch (err) {
    console.error('[mitarbeiter-zugang] Unerwarteter Fehler bei Einrichtungscode-Erneuerung:', err);
    return res.status(500).json({ error: 'Interner Serverfehler' });
  }
});

// ── c) POST /team/erstanmeldung ──────────────────────────────────────────────
router.post('/team/erstanmeldung', erstanmeldungLimiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
  const genericFail = () => {
    logAccess(supabase, {
      userId: null,
      ownerId: null,
      method: 'POST',
      path: req.path,
      resource: 'mitarbeiter',
      resourceId: null,
      action: 'erstanmeldung_fehlschlag',
      statusCode: 400,
      ip: req.ip,
    });
    return res.status(400).json({
      error: 'E-Mail-Adresse oder Einrichtungscode ungültig oder abgelaufen.'
    });
  };

  try {
    const rawEmail = req.body?.email || '';
    const rawCode = req.body?.code || '';
    const passwort = req.body?.passwort || '';

    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    const code = typeof rawCode === 'string' ? rawCode.trim() : '';

    if (!email || !code) {
      return genericFail();
    }

    // Passwort-Validierung (Vorprüfung Untergrenze MIN_MITARBEITER verhindert DB-Hit und Mail-Orakel)
    const untergrenzeFehler = pruefePasswort('employee', passwort);
    if (untergrenzeFehler) {
      return res.status(400).json({
        error: untergrenzeFehler
      });
    }

    // 1. Mitarbeiter über profiles (email, role='employee') mit service role suchen
    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select('id, email, role, owner_id')
      .eq('email', email)
      .eq('role', 'employee')
      .maybeSingle();

    if (pErr || !profile) {
      return genericFail();
    }

    // Verbindliche Prüfung mit der Rolle aus der DB (profiles.role)
    const pwFehler = pruefePasswort(profile.role, passwort);
    if (pwFehler) {
      return res.status(400).json({
        error: pwFehler
      });
    }

    // 2. Nutzer-Daten aus auth.admin laden
    const { data: authData, error: aErr } = await supabase.auth.admin.getUserById(profile.id);
    if (aErr || !authData?.user) {
      return genericFail();
    }

    const appMeta = authData.user.app_metadata || {};
    const storedHash = appMeta.einrichtung_hash;
    const storedBis = appMeta.einrichtung_bis;

    if (!storedHash || !storedBis) {
      return genericFail();
    }

    // 3. Ablaufdatum prüfen
    if (isCodeExpired(storedBis)) {
      return genericFail();
    }

    // 4. Hash timing-sicher vergleichen
    const matches = verifyCode(code, storedHash);
    if (!matches) {
      return genericFail();
    }

    // 5. Neues Passwort setzen und Einrichtungscode in app_metadata entwerten
    const { error: pwErr } = await supabase.auth.admin.updateUserById(profile.id, {
      password: passwort,
      app_metadata: {
        ...appMeta,
        einrichtung_hash: null,
        einrichtung_bis: null,
      }
    });

    if (pwErr) {
      console.error('[mitarbeiter-zugang] Passwort-Update fehlgeschlagen:', pwErr.message);
      return res.status(500).json({ error: 'Passwort konnte nicht gesetzt werden' });
    }

    // Audit-Log
    logAccess(supabase, {
      userId: profile.id,
      ownerId: profile.owner_id,
      method: 'POST',
      path: req.path,
      resource: 'mitarbeiter',
      resourceId: profile.id,
      action: 'erstanmeldung',
      statusCode: 200,
      ip: req.ip,
    });

    return res.status(200).json({ ok: true });

  } catch (err) {
    console.error('[mitarbeiter-zugang] Unerwarteter Fehler bei Erstanmeldung:', err);
    return res.status(500).json({ error: 'Interner Serverfehler' });
  }
});

/**
 * Hat die Person mindestens zwei zugeordnete Standorte? Nur dann hat ein Einsatzplan (Tag -> Standort) eine Wirkung.
 * Lesefehler -> false (der Hinweis ist nur eine Hilfe, er blockiert nie).
 * @param {any} db
 * @param {string} employeeId
 * @returns {Promise<boolean>}
 */
export async function mehrereStandorte(db, employeeId) {
  try {
    const { data, error } = await db.from('employee_business_assignments').select('business_id').eq('employee_id', employeeId);
    if (error) return false;
    return new Set((data || []).map((/** @type {any} */ z) => z.business_id)).size >= 2;
  } catch {
    return false;
  }
}

// ── POST /team/mitarbeiter/:id/reaktivieren ───────────────────────────────────
// Gegenstueck zu /entfernen (O-33): Sperre aufheben, neuer Einrichtungscode. Das Konto zaehlt wieder gegen die
// Behandlergrenze der Lizenz; die DB-Sperre (0147, Trigger bei is_active false -> true) setzt sie durch.
router.post('/team/mitarbeiter/:id/reaktivieren', requireAuth, resetCodeLimiter, async (req, res) => {
  const ownerId = req.auth.userId;
  const targetId = req.params.id;

  try {
    const { data: callerProfile } = await supabase
      .from('profiles').select('id, role, plan, plan_status').eq('id', ownerId).maybeSingle();
    if (!callerProfile || callerProfile.role !== 'owner') {
      return res.status(403).json({ error: 'Nur Praxisinhaber dürfen Mitarbeiter reaktivieren.' });
    }

    const { data: target } = await supabase
      .from('profiles').select('id, owner_id, role, is_active, ist_behandler')
      .eq('id', targetId).eq('owner_id', ownerId).eq('role', 'employee').maybeSingle();
    if (!target) return res.status(404).json({ error: 'Mitarbeiter nicht gefunden.' });
    if (target.is_active !== false) return res.status(409).json({ error: 'Dieses Konto ist bereits aktiv.' });

    // SaaS-Mitarbeitergrenze wie beim Anlegen (Box: keine). Geprüft wird sie atomar in der RPC unten (0164).
    const ent = entitlementsFuer({ istKutu: istKutu(), plan: callerProfile.plan, planStatus: callerProfile.plan_status, ueberschreibung: istKutu() ? null : await ladeUeberschreibung(supabase, ownerId) });
    const lim = mitarbeiterLimitFuerRpc(ent);

    // Behandlergrenze: frueh mit Klartext, die DB-Sperre bleibt das Netz.
    if (target.ist_behandler !== false) {
      const { data: lizenzZeile, error: lizenzErr } = await supabase
        .from('box_lizenz_status').select('max_behandler, modus, paket, uhr_stand, vertretung_bis').maybeSingle();
      if (!lizenzErr && lizenzZeile) {
        const { count: anzahl, error: bErr } = await behandlerZahl(supabase, ownerId);
        if (bErr) return res.status(500).json({ error: 'Behandleranzahl konnte nicht ermittelt werden.' });
        const sperre = neuerBehandlerBlockiert({ zeile: lizenzZeile, anzahl: anzahl ?? 0 });
        if (sperre) return res.status(409).json({ error: sperre.text, code: sperre.code });
      }
    }

    // 1. Profil aktivieren: RPC 0164 prueft die Mitarbeitergrenze unter demselben Lock wie mitarbeiter_zuordnen,
    //    der Behandler-Trigger (0147) die Lizenzgrenze — beides atomar, Race-sicher.
    const { error: upErr } = await supabase.rpc('mitarbeiter_reaktivieren', { p_owner: ownerId, p_mitarbeiter: targetId, p_limit: lim });
    if (upErr) {
      const m = String(upErr.message);
      if (m.includes('AZUBI_BELEGT')) {
        return res.status(409).json({ error: 'Es gibt bereits ein aktives Azubi-Konto. Bitte dort zuerst das Merkmal beenden.', code: 'AZUBI_BELEGT' });
      }
      if (m.includes('MITARBEITER_LIMIT')) {
        return res.status(409).json({ error: `Plan-Limit erreicht: max. ${lim} Mitarbeiter im ${(callerProfile.plan || 'starter')}-Paket. Für mehr Mitarbeitende bitte „Plan erweitern anfragen“.`, code: 'MITARBEITER_LIMIT' });
      }
      if (m.includes('MITARBEITER_NICHT_REAKTIVIERBAR')) return res.status(409).json({ error: 'Dieses Konto ist bereits aktiv.' });
      if (m.includes('PLAN_LIMIT')) return res.status(409).json({ error: BEHANDLER_FEHLER.PLAN_LIMIT[1], code: 'PLAN_LIMIT' });
      if (m.includes('LIZENZ_GESPERRT')) return res.status(409).json({ error: BEHANDLER_FEHLER.LIZENZ_GESPERRT[1], code: 'LIZENZ_GESPERRT' });
      console.error('[mitarbeiter-zugang] Reaktivierung in profiles fehlgeschlagen:', m);
      return res.status(500).json({ error: 'Mitarbeiter konnte nicht reaktiviert werden.' });
    }

    // 2. Sperre aufheben + neuen Einrichtungscode (das alte Passwort bleibt ungueltig)
    const rawCode = generateSetupCode();
    const formattedCode = formatSetupCode(rawCode);
    const gueltigBis = calculateExpiryDate(7);
    const { error: banErr } = await supabase.auth.admin.updateUserById(targetId, {
      ban_duration: 'none',
      password: crypto.randomBytes(32).toString('base64'),
      app_metadata: { einrichtung_hash: hashCode(rawCode), einrichtung_bis: gueltigBis },
    });
    if (banErr) {
      // Zurueck in den gesperrten Zustand: kein halb reaktiviertes Konto.
      await supabase.from('profiles').update({ is_active: false }).eq('id', targetId);
      console.error('[mitarbeiter-zugang] Entsperren fehlgeschlagen:', banErr.message);
      return res.status(500).json({ error: 'Mitarbeiter konnte nicht entsperrt werden.' });
    }
    const { error: sErr } = await supabase.rpc('auth_sitzungen_beenden', { p_user: targetId });
    if (sErr) console.error('[mitarbeiter-zugang] Sitzungen nicht beendet:', sErr.message);

    const austrittOk = await austrittAufheben(supabase, { ownerId, employeeId: targetId });

    // Einsatzplan wurde beim Entfernen geloescht (standortplanAufraeumen). Ohne Plan gilt "alle zugeordneten Standorte,
    // jeden Tag": bei mehreren Standorten muss der Inhaber ihn neu pflegen (Konsey 07.12.2026, Option 1: Hinweis).
    const einsatzplanPruefen = await mehrereStandorte(supabase, targetId);

    logAccess(supabase, {
      userId: ownerId, ownerId, method: 'POST', path: req.path,
      resource: 'mitarbeiter', resourceId: targetId, action: 'reaktiviert', statusCode: 200, ip: req.ip,
    });

    return res.status(200).json({
      ok: true,
      einrichtungscode: formattedCode,
      gueltig_bis: gueltigBis,
      ...(austrittOk ? {} : { aufraeumen_offen: true }),
      ...(einsatzplanPruefen ? { einsatzplan_pruefen: true } : {}),
    });
  } catch (err) {
    console.error('[mitarbeiter-zugang] Unerwarteter Fehler bei Reaktivierung:', err);
    return res.status(500).json({ error: 'Interner Serverfehler' });
  }
});

// ── POST /team/mitarbeiter/:id/behandler ──────────────────────────────────────
// Behandler-Merkmal umstellen (O-33). Einzige Schreibstelle: RPC behandler_merkmal_setzen
// (Limit, 30-Tage-Cooldown, offene Termine, Audit). Die Grenze kommt aus der Lizenzzeile, nie vom Client.
const BEHANDLER_FEHLER = {
  KONTO_NICHT_ZUORDENBAR: [404, 'Mitarbeiter nicht gefunden.'],
  OWNER_IMMER_BEHANDLER: [400, 'Die Praxisinhaber:in zählt immer als Behandler:in.'],
  PLAN_LIMIT: [409, 'Behandler-Limit erreicht: Das Lizenzpaket erlaubt keine weiteren Behandler:innen.'],
  LIZENZ_GESPERRT: [409, 'Die Lizenz erlaubt derzeit keine neuen Behandler:innen. Bitte Lizenz prüfen.'],
  BEHANDLER_COOLDOWN: [409, 'Diese Person hat in den letzten 30 Tagen behandelt. Die Umstellung auf „keine Behandlung“ ist erst nach 30 Tagen ohne Behandlungen oder nach dem Austritt möglich.'],
  LETZTE_BEHANDLER: [409, 'Die Praxis braucht mindestens eine aktive Behandler:in. Bitte zuerst eine andere Person als Behandler:in führen.'],
  BEHANDLER_TERMINE_OFFEN: [409, 'Es liegen noch künftige Termine auf diesem Konto. Bitte zuerst auf eine:n Behandler:in umhängen oder absagen.'],
};

router.post('/team/mitarbeiter/:id/behandler', requireAuth, resetCodeLimiter, async (req, res) => {
  const ownerId = req.auth.userId;
  const targetId = req.params.id;
  const wert = req.body?.ist_behandler;
  if (typeof wert !== 'boolean') {
    return res.status(400).json({ error: 'ist_behandler muss true oder false sein.' });
  }

  try {
    const { data: callerProfile } = await supabase
      .from('profiles').select('id, role').eq('id', ownerId).maybeSingle();
    if (!callerProfile || callerProfile.role !== 'owner') {
      return res.status(403).json({ error: 'Nur Praxisinhaber dürfen das Behandler-Merkmal ändern.' });
    }

    // Keine Lizenzzeile (SaaS, Box ohne Lizenz) = keine Grenze.
    const { data: lizenzZeile } = await supabase.from('box_lizenz_status')
      .select('max_behandler, paket, modus, uhr_stand, vertretung_bis').maybeSingle();

    const { error } = await supabase.rpc('behandler_merkmal_setzen', {
      p_owner: ownerId,
      p_konto: targetId,
      p_wert: wert,
      p_limit: lizenzZeile ? lizenzZeile.max_behandler + (vertretungStand(lizenzZeile).aktiv ? 1 : 0) : null,
    });

    if (error) {
      const code = Object.keys(BEHANDLER_FEHLER).find((k) => String(error.message).includes(k));
      if (code) {
        const [status, text] = BEHANDLER_FEHLER[/** @type {keyof typeof BEHANDLER_FEHLER} */ (code)];
        return res.status(status).json({ error: text, code });
      }
      console.error('[mitarbeiter-zugang] behandler_merkmal_setzen:', error.message);
      return res.status(500).json({ error: 'Behandler-Merkmal konnte nicht geändert werden.' });
    }

    return res.status(200).json({ ok: true, ist_behandler: wert });
  } catch (err) {
    console.error('[mitarbeiter-zugang] Unerwarteter Fehler bei Behandler-Merkmal:', err);
    return res.status(500).json({ error: 'Interner Serverfehler' });
  }
});

export default router;
