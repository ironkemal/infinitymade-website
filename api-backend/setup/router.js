// Faz 2.2 — Einrichtungsassistent, dilim 1 + 2.
//
// GET  /api/setup/status     — darf man den Assistenten ueberhaupt oeffnen/fortsetzen?
// POST /api/setup/verify     — Jeton pruefen, OHNE ihn zu verbrauchen.
//                              { pruefungen:true } (nur vom letzten Bildschirm, NACH
//                              der Owner-Anlage) laesst zusaetzlich §5.4/1/5/8 laufen
//                              (Faz 2.2 dilim 2b) — kein neuer Endpunkt, ein Feld mehr.
// POST /api/setup/owner      — der EINE Schreibvorgang: legt den ersten Owner an
// POST /api/setup/abschluss  — markiert die Einrichtung als fertig (kurulum modu endet)
//
// Dieser Router wird in server.js NUR registriert, wenn SETUP_TOKEN gesetzt
// ist — auf SaaS ist die Variable nie gesetzt (CLAUDE.md, ⛔ SET ETME), die
// Routen existieren dort also gar nicht. Das ist das eigentliche Tor, nicht
// die Tabelle praxura_setup (onprem/REGISTER.md O-62, db/REGISTER.md).
//
// Owner-Erstellung laeuft NIE im Browser: das braeuchte den service_role-
// Schluessel im Client (G2-Verstoss, keine Ausnahme). Sie laeuft hier, im
// Container, mit dem Schluessel, den server.js ohnehin schon haelt.
//
// Mail gehoert NICHT zur Einrichtung (AUFTRAG-MAILVERSAND, Kemal 09.11.2026): die
// Praxis verbindet ihr Postfach spaeter, optional, unter Einstellungen → E-Mail-Versand
// (routes/mailversand.js, owner-Anmeldung statt Jeton). Der fruehere Schritt
// /test-smtp ist entfallen; SMTP_* aus `.env` alter Boxen gilt weiter (lib/mail.js).
//
// Was dieser Router sonst NICHT tut (spätere dilim): Praxis-/Backup-
// Einstellungen einrichten (nur testen/abschliessen ist hier drin).

import express from 'express';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { schemaZaehlerLesen } from './selbstpruefung.js';
import { rlsNegativTest, verschluesselungsTest, betriebsmarkerTest } from './pruefungen.js';
import { KUTU_OWNER_PLAN } from '../lib/dagitim.js';
import { brandingFelderPruefen } from './branding-felder.js';
import { pruefePasswort } from '../lib/passwort-regel.js';
import { setupKapisi, jetonAbgelaufen } from './kapi.js';
import { legeStandardStandortAn } from './standard-standort.js';

/**
 * @typedef {{ body?: Record<string, unknown>, method: string, path: string }} SetupRequest
 * @typedef {{
 *   status: (code: number) => { json: (body: unknown) => unknown },
 *   json: (body: unknown) => unknown
 * }} SetupResponse
 */

const router = express.Router();
const supabase = createClient(
  /** @type {string} */ (process.env.SUPABASE_URL),
  /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
  { auth: { persistSession: false } }
);

// Nur diese vier — die Heilmittel-Fachbereiche. Die uebrigen Werte in
// profiles_sector_check (barber/beauty/nails/…) sind ein Rest aus der
// InfinityMade-Zeit vor der Praxis-Spezialisierung (CLAUDE.md) und werden
// hier bewusst nicht angeboten.
const FACHBEREICHE = new Set(['podologie', 'physiotherapy', 'ergotherapie', 'logopaedie']);

// Zeitkonstanter Vergleich gegen die Umgebungsvariable — DAS ist die
// eigentliche Pruefung. praxura_setup.token_sha256 ist nur der Nachweis
// danach, keine zweite Pruefung (db/migrations/0005, Kommentar).
/**
 * @param {unknown} eingabe
 * @returns {boolean}
 */
function tokenGueltig(eingabe) {
  const erwartet = process.env.SETUP_TOKEN || '';
  if (!erwartet || typeof eingabe !== 'string' || eingabe.length === 0) return false;
  const a = Buffer.from(eingabe);
  const b = Buffer.from(erwartet);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Zwei getrennte Fragen, zwei getrennte Helfer — das war in dilim 1 EINE
// Frage (nochOffen) und brach die Wiederaufnahme: schliesst der Browser das
// Fenster nach der Owner-Anlage (Schritt 2), bevor der Abschluss (Schritt 4)
// gedrückt wurde, kann derselbe Jeton nicht mehr zurück ins Verfahren — die
// alte /verify wertete "Owner existiert schon" als "für immer zu" (410),
// dabei ist NUR abgeschlossen_am der endgültige Zustand (onprem-Konsultation
// §7H "Dilim 2", 11.09.2026).
async function ownerAngelegt() {
  const { data, error } = await supabase
    .from('praxura_setup')
    .select('verbraucht_am')
    .eq('id', 1)
    .maybeSingle();
  if (error || !data) return false;
  return data.verbraucht_am !== null;
}
async function istAbgeschlossen() {
  const { data, error } = await supabase
    .from('praxura_setup')
    .select('abgeschlossen_am')
    .eq('id', 1)
    .maybeSingle();
  if (error || !data) return false; // DB-Fehler: sicherheitshalber NICHT "für immer zu"
  return data.abgeschlossen_am !== null;
}

// K2b.7a: EIN Tor vor allen Routen (kapi.js) — MUSS die erste Schicht bleiben,
// darunter definierte Routen sind damit automatisch nach Abschluss/Ablauf zu
// (tools/onprem-setup-kapi.test.js prüft das am Router-Stack).
router.use(setupKapisi({ istAbgeschlossen }));

router.get('/status', async (/** @type {SetupRequest} */ req, /** @type {SetupResponse} */ res) => {
  const { data } = await supabase
    .from('praxura_setup')
    .select('verbraucht_am, abgeschlossen_am')
    .eq('id', 1)
    .maybeSingle();
  const abgeschlossen = !!(data && data.abgeschlossen_am !== null);
  res.json({
    verfuegbar: !data || data.verbraucht_am === null,
    abgeschlossen,
    // Nur zur Anzeige (setup.js) — das Tor ist setupKapisi, nicht dieses Feld.
    abgelaufen: !abgeschlossen && jetonAbgelaufen(process.env.SETUP_TOKEN_SEIT),
  });
});

// §5.4/1/5/8 — die drei "billigen Kontrollen" (Faz 2.2 dilim 2b). Uebersetzt
// jedes Ergebnis auf dasselbe Vokabular (gruen/kirmizi/gri), damit setup.js nur
// EINE Anzeige-Logik braucht. "gri" heisst immer "nicht gemessen/gemessen aber
// die Erwartung ist veraltet" — NIE ein Blocker (Dilim-2-Sperre: Kontrollen
// zeigen, sperren aber den Abschluss nicht).
/**
 * @param {import('./selbstpruefung.js').SchemaZaehlerErgebnis | null} z
 */
function schemaZaehlerUebersetzen(z) {
  if (!z) return { status: 'gri', neden: 'Selbstcheck ist beim Start nicht gelaufen (keine DATABASE_URL?).' };
  if (z.status === 'ok') return { status: 'gruen' };
  if (z.status === 'veraltet') {
    return { status: 'gri', neden: `Erwartete Werte sind fuer bis_version ${z.bis_version} hinterlegt, Box ist bei ${z.aktuelleVersion} — Erwartung aktualisieren ("şema güncelle").` };
  }
  const fmt = (/** @type {unknown} */ v) => (Array.isArray(v) ? JSON.stringify(v) : v);
  return { status: 'kirmizi', neden: `Abweichung: ${z.abweichungen.map((a) => `${a.name} soll=${fmt(a.soll)} ist=${fmt(a.ist)}`).join(', ')}` };
}
/**
 * @param {{ status: string, neden?: string, fingerprint?: string | null }} r
 */
function einfachUebersetzen(r) {
  // fingerprint (nur verschluesselungsTest()) bleibt erhalten — §5.4/8 verlangt
  // ihn im Panel, nicht nur ein gruenes Haekchen.
  const { status, neden, ...rest } = r;
  if (status === 'ok') return { status: 'gruen', ...rest };
  if (status === 'atlandi') return { status: 'gri', neden, ...rest };
  return { status: 'kirmizi', neden, ...rest };
}

/**
 * @param {string | null} ownerUserId
 */
async function billigePruefungenLaufen(ownerUserId) {
  const schema = schemaZaehlerUebersetzen(schemaZaehlerLesen());
  const rls = einfachUebersetzen(
    await rlsNegativTest({
      adminClient: supabase,
      supabaseUrl: /** @type {string} */ (process.env.SUPABASE_URL),
      anonKey: process.env.SUPABASE_ANON_KEY,
      ownerUserId,
    })
  );
  const sifreleme = einfachUebersetzen(verschluesselungsTest());
  const marker = einfachUebersetzen(await betriebsmarkerTest({ adminClient: supabase }));

  const ergebnis = { schema, rls, sifreleme, marker, gemessen_am: new Date().toISOString() };

  // Read-modify-write: `schritte` ist EIN jsonb-Feld, PostgREST kennt kein
  // jsonb-Merge im UPDATE selbst — ein blindes .update({schritte:{...}}) wuerde
  // JEDEN anderen Schluessel darin ueberschreiben (spaeter z. B. Dilim 3s
  // SMTP-Ergebnis). Race ist hier kein Problem: nur der Mensch am Schritt-4-
  // Bildschirm loest diesen Aufruf aus, nie parallel.
  const { data: bisherige } = await supabase.from('praxura_setup').select('schritte').eq('id', 1).maybeSingle();
  await supabase
    .from('praxura_setup')
    .update({ schritte: { ...(bisherige?.schritte || {}), billige_pruefungen: ergebnis } })
    .eq('id', 1);

  return ergebnis;
}

// ownerAngelegt im Erfolgsfall mitgeben: das Frontend entscheidet damit, ob
// es das Owner-Formular zeigt (Schritt 2) oder direkt zu SMTP-Test/Abschluss
// springt (Wiederaufnahme nach geschlossenem Browser).
//
// pruefungen:true (nur vom letzten Bildschirm gesendet, NACH der Owner-Anlage):
// laesst zusaetzlich §5.4/1/5/8 laufen — bewusst hier und nicht bei jedem
// /status-Aufruf, sonst koennte jeder Unauthentifizierte durch Wiederholung
// Testkonten in auth.users erzeugen (onprem-Konsultation, 12.09.2026).
router.post('/verify', async (/** @type {SetupRequest} */ req, /** @type {SetupResponse} */ res) => {
  const { token, pruefungen } = req.body || {};
  if (!tokenGueltig(token)) return res.status(401).json({ error: 'Ungültiges Jeton' });

  const ownerAngelegtErgebnis = await ownerAngelegt();
  if (!pruefungen) return res.json({ ok: true, ownerAngelegt: ownerAngelegtErgebnis });

  const { data: setupZeile } = await supabase
    .from('praxura_setup')
    .select('owner_user_id')
    .eq('id', 1)
    .maybeSingle();
  const billigePruefungen = await billigePruefungenLaufen(setupZeile?.owner_user_id || null);
  res.json({ ok: true, ownerAngelegt: ownerAngelegtErgebnis, billigePruefungen });
});

router.post('/owner', async (/** @type {SetupRequest} */ req, /** @type {SetupResponse} */ res) => {
  const { token, email, password, business_name, owner_first_name, owner_last_name, sector } = req.body || {};

  if (!tokenGueltig(token)) return res.status(401).json({ error: 'Ungültiges Jeton' });
  // Owner existiert schon (Wiederaufnahme-Fall) — kein zweites Konto anlegen,
  // das Frontend haette hier gar nicht erst hinschicken sollen.
  if (await ownerAngelegt()) return res.status(409).json({ error: 'Owner-Konto existiert bereits.' });

  if (typeof email !== 'string' || !email.includes('@')) {
    return res.status(400).json({ error: 'Ungültige E-Mail-Adresse' });
  }
  const pwFehler = pruefePasswort('owner', password);
  if (pwFehler) {
    return res.status(400).json({ error: pwFehler });
  }
  if (typeof sector !== 'string' || !FACHBEREICHE.has(sector)) {
    return res.status(400).json({ error: 'Ungültiger Fachbereich' });
  }
  if (typeof business_name !== 'string' || business_name.trim().length === 0) {
    return res.status(400).json({ error: 'Praxisname fehlt' });
  }

  // 1. Auth-Konto anlegen — email_confirm:true, weil die Box beim ersten
  // Owner noch gar kein SMTP haben muss (O-66): kein Bestätigungsmail nötig.
  const { data: newUser, error: authErr } = await supabase.auth.admin.createUser({
    email,
    password: /** @type {string} */ (password),
    email_confirm: true,
  });
  if (authErr) {
    return res.status(400).json({ error: 'Konto konnte nicht angelegt werden', detail: authErr.message });
  }
  const ownerId = newUser.user.id;

  // 2. handle_new_user hat bereits (id, email) geschrieben, role='owner'
  // kommt aus dem Spaltendefault (db/migrations/0000_baseline.sql). plan/
  // plan_status setzen wir hier selbst (KUTU_OWNER_PLAN, O-147) — der Default
  // starter/pending versteckte das §302-Menue. Sonst fehlen nur die Angaben,
  // die NUR der Mensch kennt. company_code entsteht separat und automatisch beim ersten
  // Dashboard-Aufruf (dashboard.js: ensureCompanyCode()) — nicht hier
  // nachbauen, sonst zwei Quellen für dasselbe Format.
  const { error: profileErr } = await supabase
    .from('profiles')
    .update({
      business_name: business_name.trim(),
      owner_first_name: owner_first_name || null,
      owner_last_name: owner_last_name || null,
      sector,
      ...KUTU_OWNER_PLAN, // professional/active statt starter/pending — O-147
    })
    .eq('id', ownerId);
  if (profileErr) {
    return res.status(500).json({ error: 'Konto angelegt, Profil konnte aber nicht vervollständigt werden', detail: profileErr.message });
  }

  // 2b. Ersten Standort anlegen wie das SaaS-Onboarding (O-251/O-250, onprem 22.11.2026):
  // VOR dem Jeton-Verbrauch, nicht blockierend — ein zweiter Versuch von Schritt 2 ist
  // nach createUser ohnehin nicht möglich, der Rest fällt auf den O-250-Knopf zurück.
  const standort = await legeStandardStandortAn(supabase, { ownerId, businessName: business_name.trim(), sector });
  if (standort.status === 'fehler') console.warn('[setup] Standard-Standort nicht angelegt (nicht blockierend):', standort.fehler);

  // 3. Jeton verbrauchen — EIN bedingtes UPDATE, keine Konkurrenz möglich
  // (db/migrations/0005_praxura_setup.sql, Festlegung 2). Läuft NACH der
  // Kontoanlage: geht dieser Schritt schief, existiert zwar ein Auth-Konto,
  // aber der Jeton bleibt gültig und ein zweiter Versuch kann es beheben —
  // umgekehrt (Jeton zuerst verbrauchen, Konto scheitert) wäre die Box for
  // immer ohne Owner und ohne Weg zurück.
  const tokenHash = crypto.createHash('sha256').update(/** @type {string} */ (token)).digest('hex');
  const { data: verbrauchZeile, error: verbrauchErr } = await supabase
    .from('praxura_setup')
    .update({ verbraucht_am: new Date().toISOString(), token_sha256: tokenHash, owner_user_id: ownerId })
    .eq('id', 1)
    .is('verbraucht_am', null)
    .select('id');
  if (verbrauchErr || !verbrauchZeile || verbrauchZeile.length === 0) {
    // Sehr seltener Wettlauf: zwei Anfragen kamen gleichzeitig durch die
    // status/verify-Prüfung. Das Konto oben ist bereits angelegt — nicht
    // rückgängig machen (ein zweites Konto wäre schlimmer), nur melden.
    return res.status(409).json({ error: 'Jeton wurde parallel bereits verbraucht — Konto ist trotzdem angelegt, bitte anmelden.' });
  }

  res.json({ ok: true, email });
});

// Schritt 4 — bewusster Klick, kein automatischer Übergang: §5.4s Kontrollen
// (1/5/8) werden angezeigt, aber KEINE davon sperrt den Abschluss — ein
// mechanisches UND-über-alle-Kontrollen würde die Box bei einer einzigen
// roten Ampel für immer in "kurulum modu" einfrieren, denn NICHTS anderes
// setzt abgeschlossen_am (onprem-Konsultation, §7H "Dilim 2", 11.09.2026).
// Jetongeschützt, nicht über istAbgeschlossen(): der Jeton ist
// zu diesem Zeitpunkt bereits verbraucht (Schritt 2), das ist erwartet.
router.post('/abschluss', async (/** @type {SetupRequest} */ req, /** @type {SetupResponse} */ res) => {
  const { token } = req.body || {};
  if (!tokenGueltig(token)) return res.status(401).json({ error: 'Ungültiges Jeton' });

  const { data: setupZeile } = await supabase
    .from('praxura_setup')
    .select('owner_user_id')
    .eq('id', 1)
    .maybeSingle();
  if (!setupZeile?.owner_user_id) {
    return res.status(409).json({ error: 'Noch kein Owner-Konto — zuerst Schritt 2 abschließen.' });
  }

  const { data: zeile, error } = await supabase
    .from('praxura_setup')
    .update({ abgeschlossen_am: new Date().toISOString() })
    .eq('id', 1)
    .is('abgeschlossen_am', null)
    .select('id');
  if (error) return res.status(500).json({ error: 'Abschluss konnte nicht gespeichert werden.' });
  // Leeres Ergebnis heisst "war schon abgeschlossen" (Wettlauf zweier
  // gleichzeitiger Klicks) — derselbe Endzustand, also 200 statt 409. Ein
  // späterer zweiter Klick endet seit K2b.7a schon am Tor (410); setup.js
  // wertet die Antwort nicht aus und zeigt "Fertig" in beiden Fällen.
  res.json({ ok: true, bereitsAbgeschlossen: !zeile || zeile.length === 0 });
});

// Schritt „Praxisangaben für Rechnungen" (KHS M2.5, überspringbar). Läuft ZWISCHEN Mailprüfung und
// Abschluss: der Jeton ist da schon verbraucht (Schritt 2), gilt aber weiter als Ausweis (wie
// /abschluss). Nach dem Abschluss ist der Weg zu (410) — danach nur noch angemeldet in
// den Einstellungen. Schreibt nur eine Whitelist von Profilspalten des Owners (branding-felder.js).
router.post('/branding', async (/** @type {SetupRequest} */ req, /** @type {SetupResponse} */ res) => {
  const { token } = req.body || {};
  if (!tokenGueltig(token)) return res.status(401).json({ error: 'Ungültiges Jeton' });

  const { data: setupZeile } = await supabase
    .from('praxura_setup').select('owner_user_id').eq('id', 1).maybeSingle();
  if (!setupZeile?.owner_user_id) {
    return res.status(409).json({ error: 'Noch kein Owner-Konto — zuerst Schritt 2 abschließen.' });
  }

  const { felder, fehler } = brandingFelderPruefen(req.body);
  if (fehler.length) return res.status(400).json({ error: fehler.join(' · '), fehler });
  if (!Object.keys(felder).length) return res.json({ ok: true, gespeichert: 0 });

  const { data: zeile, error } = await supabase
    .from('profiles').update(felder).eq('id', setupZeile.owner_user_id).select('id');
  if (error || !zeile || zeile.length === 0) {
    return res.status(500).json({ error: 'Die Angaben konnten nicht gespeichert werden. Sie lassen sich später in den Einstellungen nachtragen.' });
  }
  res.json({ ok: true, gespeichert: Object.keys(felder).length });
});

export default router;
