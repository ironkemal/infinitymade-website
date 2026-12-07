import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const DEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const OWNER_1 = '11111111-1111-4111-8111-111111111111';
const OWNER_2 = '22222222-2222-4222-8222-222222222222';
const REQ_1 = '33333333-3333-4333-8333-333333333333';
const PAT_1 = '44444444-4444-4444-8444-444444444444';

process.env.DATA_ENCRYPTION_KEY = DEK;

const {
  sendePraxisHinweis,
  sendePatientTerminBestaetigung,
  sendeEingangsbestaetigung,
  stornoSchluesselZusatz,
  bereinigeAbsenderName,
  istGueltigeEinzelEmail,
  baueFrom,
} = await import('./system-mails.js');
const { verschluesselePasswort, istInterneAdresse, baueSichereSmtpOptionen } = await import('./mail.js');

function baueSmtpZeile(overrides = {}) {
  return {
    owner_id: OWNER_1,
    modus: 'smtp',
    preset: 'ionos',
    smtp_host: 'smtp.ionos.de',
    smtp_port: 587,
    smtp_sicherheit: 'starttls',
    smtp_benutzer: 'praxis@example.invalid',
    smtp_passwort: verschluesselePasswort('geheim123!'),
    absender_email: 'praxis@example.invalid',
    absender_name: 'Praxis Muster',
    eingangsbestaetigung_aktiv: false,
    ...overrides,
  };
}

/**
 * Erzeugt ein leichtgewichtiges Supabase-Mock mit in-memory `leads`, `praxis_mailversand`,
 * `mail_versandprotokoll` und simulierter `reserviere_eingangsbestaetigung`-RPC.
 * @param {Record<string, any>} [opts]
 */
function baueFixture(opts = {}) {
  const {
    praxisZeilen = new Map([[OWNER_1, baueSmtpZeile()]]),
    leads = [],
    rpcError = null,
    protokollFehlt = false,
    sendMailImpl = async () => ({ messageId: 'm1' }),
    lookupImpl = async () => [{ address: '93.184.216.34' }],
  } = opts;

  /** @type {any[]} */
  const protokoll = [];
  /** @type {any[]} */
  const sent = [];
  /** @type {any[]} */
  const trOpts = [];
  let closed = 0;

  const likeToRegex = (/** @type {string} */ pattern) => {
    let rx = '^';
    for (let i = 0; i < pattern.length; i++) {
      const ch = pattern[i];
      if (ch === '\\' && i + 1 < pattern.length) {
        rx += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      } else if (ch === '%') {
        rx += '.*';
      } else if (ch === '_') {
        rx += '.';
      } else {
        rx += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }
    }
    return new RegExp(`${rx}$`, 'i');
  };

  const supabase = {
    from(/** @type {string} */ t) {
      /** @type {Record<string, any>} */ const eqs = {};
      /** @type {Array<{ col: string, pat: string }>} */ const ilikes = [];
      /** @type {Array<{ col: string, val: string }>} */ const lts = [];
      /** @type {any} */ let patch = null;
      /** @type {any} */
      const b = {
        select: () => b,
        eq: (/** @type {string} */ k, /** @type {any} */ v) => { eqs[k] = v; return b; },
        ilike: (/** @type {string} */ k, /** @type {string} */ v) => { ilikes.push({ col: k, pat: v }); return b; },
        lt: (/** @type {string} */ k, /** @type {string} */ v) => { lts.push({ col: k, val: v }); return b; },
        limit: () => b,
        update: (/** @type {any} */ p) => { patch = p; return b; },
        insert: (/** @type {any} */ row) => ({
          select: () => ({
            single: async () => {
              if (protokollFehlt) return { data: null, error: { code: '42P01' } };
              if (protokoll.some((r) => r.owner_id === row.owner_id && r.idempotenz_schluessel === row.idempotenz_schluessel)) {
                return { data: null, error: { code: '23505' } };
              }
              const saved = { id: `prot-${protokoll.length + 1}`, created_at: new Date().toISOString(), ...row };
              protokoll.push(saved);
              return { data: saved, error: null };
            },
          }),
        }),
        maybeSingle: async () => {
          if (t === 'praxis_mailversand') {
            return { data: praxisZeilen.get(eqs.owner_id) || null, error: null };
          }
          if (t === 'mail_versandprotokoll') {
            const hit = protokoll.find((r) => Object.entries(eqs).every(([k, v]) => r[k] === v));
            return { data: hit ? { ...hit } : null, error: null };
          }
          return { data: null, error: null };
        },
        then: (/** @type {any} */ res, /** @type {any} */ rej) => {
          if (t === 'leads') {
            const hits = leads.filter((l) => {
              if (eqs.owner_id && l.owner_id !== eqs.owner_id) return false;
              for (const il of ilikes) {
                if (!likeToRegex(il.pat).test(String(l[il.col] || ''))) return false;
              }
              for (const lt of lts) {
                if (!(String(l[lt.col] || '') < String(lt.val))) return false;
              }
              return true;
            });
            return Promise.resolve({ data: hits, error: null }).then(res, rej);
          }
          if (patch && t === 'mail_versandprotokoll') {
            for (const r of protokoll) {
              if (Object.entries(eqs).every(([k, v]) => r[k] === v)) Object.assign(r, patch);
            }
          }
          return Promise.resolve({ data: null, error: null }).then(res, rej);
        },
      };
      return b;
    },
    rpc: async (/** @type {string} */ name, /** @type {any} */ args) => {
      if (name !== 'reserviere_eingangsbestaetigung') return { data: null, error: null };
      if (rpcError) return { data: null, error: rpcError };
      const dup = protokoll.find((r) => r.owner_id === args.p_owner_id && r.idempotenz_schluessel === args.p_idempotenz_schluessel);
      if (dup) return { data: [{ ok: false, grund: 'DUPLIKAT', protokoll_id: dup.id }], error: null };
      const seit = Date.now() - 24 * 60 * 60 * 1000;
      const in24h = protokoll.filter((r) => r.art === 'system_eingangsbestaetigung' && Date.parse(r.created_at) >= seit);
      if (in24h.some((r) => r.owner_id === args.p_owner_id && r.empfaenger_hmac === args.p_empfaenger_hmac)) {
        return { data: [{ ok: false, grund: 'LIMIT_EMPFAENGER_PRAXIS', protokoll_id: null }], error: null };
      }
      if (args.p_saas_limit && in24h.filter((r) => r.empfaenger_hmac === args.p_empfaenger_hmac).length >= 3) {
        return { data: [{ ok: false, grund: 'LIMIT_EMPFAENGER_GLOBAL', protokoll_id: null }], error: null };
      }
      if (in24h.filter((r) => r.owner_id === args.p_owner_id).length >= 20) {
        return { data: [{ ok: false, grund: 'LIMIT_PRAXIS_TAG', protokoll_id: null }], error: null };
      }
      const saved = {
        id: `prot-${protokoll.length + 1}`,
        owner_id: args.p_owner_id,
        art: 'system_eingangsbestaetigung',
        bezug_typ: 'booking_request',
        bezug_id: args.p_bezug_id,
        idempotenz_schluessel: args.p_idempotenz_schluessel,
        inhalt_hmac: args.p_inhalt_hmac,
        empfaenger_hmac: args.p_empfaenger_hmac,
        pruefwert_bis: args.p_pruefwert_bis,
        kanal: args.p_kanal,
        status: 'in_arbeit',
        created_at: new Date().toISOString(),
      };
      protokoll.push(saved);
      return { data: [{ ok: true, grund: 'RESERVIERT', protokoll_id: saved.id }], error: null };
    },
  };

  const transportFabrik = (/** @type {any} */ o) => {
    trOpts.push(o);
    return {
      sendMail: async (/** @type {any} */ m) => { sent.push(m); return sendMailImpl(m); },
      close: () => { closed += 1; },
    };
  };

  return { supabase, protokoll, sent, trOpts, lookupImpl, transportFabrik, getClosed: () => closed };
}

test('A5 Praxis-Hinweise: streng patientenfrei, Auto-Submitted + X-Auto-Response-Suppress, requireTLS & transport.close()', async () => {
  const f = baueFixture();
  const ownerProfile = { business_name: 'Praxis\r\n<Fuss>', email: 'info@praxis.invalid' };

  const r1 = await sendePraxisHinweis({
    supabase: f.supabase, ownerId: OWNER_1, ownerProfile,
    ereignis: 'neue_anfrage', requestId: REQ_1,
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false,
    lookup: f.lookupImpl, transportFabrik: f.transportFabrik,
  });
  assert.equal(r1.gesendet, true);
  assert.equal(f.sent.length, 1);
  assert.equal(f.trOpts[0].requireTLS, true);
  assert.equal(f.getClosed(), 1);
  assert.deepEqual(f.sent[0].to, { address: 'info@praxis.invalid' });
  assert.equal(f.sent[0].from.name, 'Praxis Muster', 'absender_name aus praxis_mailversand hat Vorrang');
  assert.match(f.sent[0].html, /PraxisFuss/, 'CRLF/<> aus business_name bereinigt');
  assert.equal(f.sent[0].headers['Auto-Submitted'], 'auto-generated');
  assert.equal(f.sent[0].headers['X-Auto-Response-Suppress'], 'All');
  assert.equal(f.sent[0].headers['Precedence'], undefined);
  assert.doesNotMatch(f.sent[0].html, /Gesendet über Praxura/i);
  assert.doesNotMatch(f.sent[0].html + f.sent[0].subject, new RegExp(REQ_1, 'i'));

  // Teilserien-Storno mit zwei unterschiedlichen Buchungs-Sets -> zwei Hinweise; identisches Set -> Duplikat unterdrueckt
  const z1 = stornoSchluesselZusatz(['b-2', 'b-1']);
  const z2 = stornoSchluesselZusatz(['b-1', 'b-2']);
  const z3 = stornoSchluesselZusatz(['b-3']);
  assert.equal(z1, z2);
  assert.notEqual(z1, z3);

  const rC1 = await sendePraxisHinweis({
    supabase: f.supabase, ownerId: OWNER_1, ownerProfile,
    ereignis: 'termin_abgesagt', requestId: REQ_1, anzahl: 2, schluesselZusatz: z1,
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => true,
    lookup: f.lookupImpl, transportFabrik: f.transportFabrik,
  });
  assert.equal(rC1.gesendet, true);
  assert.match(f.sent[1].text, /2 Termine/);
  assert.doesNotMatch(f.sent[1].html + f.sent[1].text, /app\.praxura\.de|Gesendet über Praxura/i);
  const rCdup = await sendePraxisHinweis({
    supabase: f.supabase, ownerId: OWNER_1, ownerProfile,
    ereignis: 'termin_abgesagt', requestId: REQ_1, anzahl: 2, schluesselZusatz: z2,
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => true,
    lookup: f.lookupImpl, transportFabrik: f.transportFabrik,
  });
  assert.equal(rCdup.gesendet, false);
  const rC2 = await sendePraxisHinweis({
    supabase: f.supabase, ownerId: OWNER_1, ownerProfile,
    ereignis: 'termin_abgesagt', requestId: REQ_1, anzahl: 1, schluesselZusatz: z3,
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => true,
    lookup: f.lookupImpl, transportFabrik: f.transportFabrik,
  });
  assert.equal(rC2.gesendet, true);

  // Angebot angenommen: nur Datum/Uhrzeit, keine Patientendaten
  const rA = await sendePraxisHinweis({
    supabase: f.supabase, ownerId: OWNER_1, ownerProfile,
    ereignis: 'angebot_angenommen', requestId: REQ_1, terminDatum: '2026-12-15', terminUhrzeit: '09:30',
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false,
    lookup: f.lookupImpl, transportFabrik: f.transportFabrik,
  });
  assert.equal(rA.gesendet, true);
  assert.match(f.sent[3].text, /15\.12\.2026/);
  assert.match(f.sent[3].text, /09:30 Uhr/);
});

test('A5 Patienten-Bestätigung: neutrale Anrede, kein Werbefooter, O-155 Box ohne Stornolink, SaaS mit Stornolink', async () => {
  const f = baueFixture();
  const ownerProfile = { business_name: 'Podologie Nord', email: 'praxis@nord.invalid' };

  // Kundenbox (O-155): kein Stornolink, kein app.praxura.de, Telefonhinweis, werbefrei
  const rBox = await sendePatientTerminBestaetigung({
    supabase: f.supabase, ownerId: OWNER_1, ownerProfile,
    patientEmail: 'patient@example.invalid', patientId: PAT_1, requestId: REQ_1,
    datum: '2026-12-18', uhrzeit: '14:15', quelle: 'angebot',
    tokenSecret: 'test-secret', env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => true,
    lookup: f.lookupImpl, transportFabrik: f.transportFabrik,
  });
  assert.equal(rBox.gesendet, true);
  assert.match(f.sent[0].text, /Guten Tag,/);
  assert.match(f.sent[0].text, /18\.12\.2026/);
  assert.match(f.sent[0].text, /14:15 Uhr/);
  assert.match(f.sent[0].text, /rufen Sie bitte die Praxis an/i);
  assert.doesNotMatch(f.sent[0].html + f.sent[0].text, /booking-request\.html\?cancel|app\.praxura\.de|Gesendet über Praxura|praxura\.de/i);
  assert.deepEqual(f.sent[0].replyTo, { address: 'praxis@nord.invalid' });
  assert.equal(f.sent[0].headers['Auto-Submitted'], 'auto-generated');
  assert.equal(f.sent[0].headers['X-Auto-Response-Suppress'], 'All');

  // SaaS: Storno-Link mit HMAC-Token, weiterhin werbefrei & neutrale Anrede
  const rSaas = await sendePatientTerminBestaetigung({
    supabase: f.supabase, ownerId: OWNER_1, ownerProfile,
    patientEmail: 'patient@example.invalid', patientId: PAT_1, requestId: REQ_1,
    datum: '2026-12-18', uhrzeit: '14:15', quelle: 'auto',
    tokenSecret: 'test-secret', env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false,
    lookup: f.lookupImpl, transportFabrik: f.transportFabrik,
  });
  assert.equal(rSaas.gesendet, true);
  assert.match(f.sent[1].html, /booking-request\.html\?cancel=.*&amp;token=[0-9a-f]{32}/);
  assert.doesNotMatch(f.sent[1].html, /Gesendet über Praxura/i);
});

test('A5 Eingangsbestätigung: Default AUS, Kill-Switch, leads.email Bestandsabgleich & Auto-Lead-Sperre, LIKE-Wildcards, Self-Loop', async () => {
  const reqAt = '2026-12-07T12:00:00.000Z';
  const altLead = { owner_id: OWNER_1, email: 'Bestand@Example.Invalid', created_at: '2026-12-01T10:00:00.000Z' };
  const neuLead = { owner_id: OWNER_1, email: 'auto@example.invalid', created_at: '2026-12-07T12:00:05.000Z' };
  const fremdLead = { owner_id: OWNER_2, email: 'fremd@example.invalid', created_at: '2026-12-01T10:00:00.000Z' };

  // 1. Default AUS (eingangsbestaetigung_aktiv = false) -> 0 Mails
  const fAus = baueFixture({ leads: [altLead] });
  const rAus = await sendeEingangsbestaetigung({
    supabase: fAus.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
    requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: 'bestand@example.invalid',
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false, lookup: fAus.lookupImpl, transportFabrik: fAus.transportFabrik,
  });
  assert.equal(rAus.gesendet, false);
  assert.equal(rAus.grund, 'DEAKTIVIERT');
  assert.equal(fAus.sent.length, 0);

  // 2. Aktiviert + Kill-Switch = '1' -> 0 Mails
  const fAn = baueFixture({
    praxisZeilen: new Map([[OWNER_1, baueSmtpZeile({ eingangsbestaetigung_aktiv: true })]]),
    leads: [altLead, neuLead, fremdLead],
  });
  const rKill = await sendeEingangsbestaetigung({
    supabase: fAn.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
    requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: 'bestand@example.invalid',
    env: { DATA_ENCRYPTION_KEY: DEK, MAIL_EINGANGSBESTAETIGUNG_AUS: '1' }, kutu: () => false,
    lookup: fAn.lookupImpl, transportFabrik: fAn.transportFabrik,
  });
  assert.equal(rKill.gesendet, false);
  assert.equal(rKill.grund, 'KILL_SWITCH');

  // 3. Neu angelegter Lead (autoResult.conflict / patients.insert-Luecke: created_at >= requestCreatedAt) -> 0 Mails
  const rNeu = await sendeEingangsbestaetigung({
    supabase: fAn.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
    requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: 'auto@example.invalid',
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false, lookup: fAn.lookupImpl, transportFabrik: fAn.transportFabrik,
  });
  assert.equal(rNeu.gesendet, false);
  assert.equal(rNeu.grund, 'KEIN_BESTANDSPATIENT');

  // 4. Fremder Mandant -> 0 Mails
  const rFremd = await sendeEingangsbestaetigung({
    supabase: fAn.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
    requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: 'fremd@example.invalid',
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false, lookup: fAn.lookupImpl, transportFabrik: fAn.transportFabrik,
  });
  assert.equal(rFremd.gesendet, false);
  assert.equal(rFremd.grund, 'KEIN_BESTANDSPATIENT');

  // 5. LIKE-Wildcards & Mehrfachadressen & CRLF -> 0 Mails
  for (const bad of ['%@example.invalid', '_%@example.invalid', 'bestand@example.invalid, evil@x.de', 'a@b.de\r\nBcc: x@y.de']) {
    const rBad = await sendeEingangsbestaetigung({
      supabase: fAn.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
      requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: bad,
      env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false, lookup: fAn.lookupImpl, transportFabrik: fAn.transportFabrik,
    });
    assert.equal(rBad.gesendet, false, bad);
  }
  assert.equal(fAn.sent.length, 0);

  // 6. Self-Loop-Guard (ownerProfile.email oder kanal.absender) -> 0 Mails
  const fLoop = baueFixture({
    praxisZeilen: new Map([[OWNER_1, baueSmtpZeile({ eingangsbestaetigung_aktiv: true })]]),
    leads: [
      { owner_id: OWNER_1, email: 'info@praxis.invalid', created_at: '2026-12-01T00:00:00Z' },
      { owner_id: OWNER_1, email: 'praxis@example.invalid', created_at: '2026-12-01T00:00:00Z' },
    ],
  });
  for (const eigen of ['info@praxis.invalid', 'praxis@example.invalid']) {
    const rLoop = await sendeEingangsbestaetigung({
      supabase: fLoop.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
      requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: eigen,
      env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false, lookup: fLoop.lookupImpl, transportFabrik: fLoop.transportFabrik,
    });
    assert.equal(rLoop.gesendet, false);
    assert.equal(rLoop.grund, 'EIGENADRESSE');
  }

  // 7. Valider Bestandspatient -> 1 neutrale, werbefreie Mail mit Auto-Submitted: auto-replied, 2. Versuch -> LIMIT_EMPFAENGER_PRAXIS
  const rOk = await sendeEingangsbestaetigung({
    supabase: fAn.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis Nord', email: 'info@praxis.invalid' },
    requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: 'bestand@example.invalid',
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false, lookup: fAn.lookupImpl, transportFabrik: fAn.transportFabrik,
  });
  assert.equal(rOk.gesendet, true);
  assert.equal(fAn.sent.length, 1);
  assert.equal(fAn.sent[0].headers['Auto-Submitted'], 'auto-replied');
  assert.equal(fAn.sent[0].headers['X-Auto-Response-Suppress'], 'All');
  assert.equal(fAn.sent[0].headers['Precedence'], undefined);
  assert.doesNotMatch(fAn.sent[0].html + fAn.sent[0].text, /http:\/\/|https:\/\/|Gesendet über Praxura|praxura\.de/i);
  assert.equal(fAn.protokoll[0].status, 'angenommen');
  assert.ok(!JSON.stringify(fAn.protokoll).includes('bestand@example.invalid'));

  const rCap = await sendeEingangsbestaetigung({
    supabase: fAn.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis Nord', email: 'info@praxis.invalid' },
    requestId: '55555555-5555-4555-8555-555555555555', requestCreatedAt: reqAt, eingereichteEmail: 'bestand@example.invalid',
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false, lookup: fAn.lookupImpl, transportFabrik: fAn.transportFabrik,
  });
  assert.equal(rCap.gesendet, false);
  assert.equal(rCap.grund, 'LIMIT_EMPFAENGER_PRAXIS');
  assert.equal(fAn.sent.length, 1);
});

test('A5 Fail-Closed, SSRF/DNS-Pinning, PASSWORT_NICHT_LESBAR & SaaS-Env-Sperre', async () => {
  const reqAt = '2026-12-07T12:00:00.000Z';
  const altLead = { owner_id: OWNER_1, email: 'pat@example.invalid', created_at: '2026-12-01T00:00:00Z' };

  // 1. Fehlende RPC (PGRST202) -> strikt fail-closed (0 Mails)
  const fRpc = baueFixture({
    praxisZeilen: new Map([[OWNER_1, baueSmtpZeile({ eingangsbestaetigung_aktiv: true })]]),
    leads: [altLead],
    rpcError: { code: 'PGRST202' },
  });
  const rRpc = await sendeEingangsbestaetigung({
    supabase: fRpc.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
    requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: 'pat@example.invalid',
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false, lookup: fRpc.lookupImpl, transportFabrik: fRpc.transportFabrik,
  });
  assert.equal(rRpc.gesendet, false);
  assert.equal(rRpc.grund, 'PROTOKOLL_FEHLT');
  assert.equal(fRpc.sent.length, 0);

  // 2. Defektes SMTP-Passwort -> kein stiller Rueckfall auf zentrales Env-SMTP
  const fPw = baueFixture({
    praxisZeilen: new Map([[OWNER_1, baueSmtpZeile({ eingangsbestaetigung_aktiv: true, smtp_passwort: 'kaputt' })]]),
    leads: [altLead],
  });
  const rPw = await sendeEingangsbestaetigung({
    supabase: fPw.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
    requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: 'pat@example.invalid',
    env: { DATA_ENCRYPTION_KEY: DEK, SMTP_HOST: 'smtp.praxura.invalid' }, kutu: () => false,
    lookup: fPw.lookupImpl, transportFabrik: fPw.transportFabrik,
  });
  assert.equal(rPw.gesendet, false);
  assert.equal(rPw.grund, 'PASSWORT_NICHT_LESBAR');
  assert.equal(fPw.sent.length, 0);

  // 3. SaaS SSRF (127.0.0.1, 169.254.169.254, ::1, ::ffff:7f00:1, 224.0.0.1) + DNS-Fehler -> blockiert (fail-closed)
  for (const ip of ['127.0.0.1', '169.254.169.254', '::1', '::ffff:7f00:1', '224.0.0.1']) {
    assert.equal(istInterneAdresse(ip), true, ip);
    const fSsrf = baueFixture({
      praxisZeilen: new Map([[OWNER_1, baueSmtpZeile({ preset: 'andere', smtp_host: 'mail.custom.invalid', eingangsbestaetigung_aktiv: true })]]),
      leads: [altLead],
      lookupImpl: async () => [{ address: ip }],
    });
    const r = await sendeEingangsbestaetigung({
      supabase: fSsrf.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
      requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: 'pat@example.invalid',
      env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false, lookup: fSsrf.lookupImpl, transportFabrik: fSsrf.transportFabrik,
    });
    assert.equal(r.gesendet, false);
    assert.equal(r.grund, 'ZIEL_GESPERRT');
    assert.equal(fSsrf.sent.length, 0);
    assert.equal(fSsrf.protokoll[0].status, 'abgelehnt', 'in_arbeit muss bei ZIEL_GESPERRT geschlossen werden');
  }

  // DNS-Fehler -> EDNS (kein Fallback auf ungepinnten Host)
  const fDns = baueFixture({
    praxisZeilen: new Map([[OWNER_1, baueSmtpZeile({ preset: 'andere', smtp_host: 'mail.custom.invalid', eingangsbestaetigung_aktiv: true })]]),
    leads: [altLead],
    lookupImpl: async () => { throw new Error('ENOTFOUND'); },
  });
  const rDns = await sendeEingangsbestaetigung({
    supabase: fDns.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
    requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: 'pat@example.invalid',
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => false, lookup: fDns.lookupImpl, transportFabrik: fDns.transportFabrik,
  });
  assert.equal(rDns.gesendet, false);
  assert.equal(rDns.grund, 'EDNS');
  assert.equal(fDns.sent.length, 0);

  // Box erlaubt LAN-Relay mit requireTLS: true
  const fLan = baueFixture({
    praxisZeilen: new Map([[OWNER_1, baueSmtpZeile({ preset: 'andere', smtp_host: 'mail.praxis.local', eingangsbestaetigung_aktiv: true })]]),
    leads: [altLead],
    lookupImpl: async () => [{ address: '192.168.1.50' }],
  });
  const rLan = await sendeEingangsbestaetigung({
    supabase: fLan.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
    requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: 'pat@example.invalid',
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => true, lookup: fLan.lookupImpl, transportFabrik: fLan.transportFabrik,
  });
  assert.equal(rLan.gesendet, true);
  assert.equal(fLan.trOpts[0].requireTLS, true);

  // Helfer-Sanitizer
  assert.equal(bereinigeAbsenderName('Praxis\r\n<A>"B";'), 'PraxisAB');
  assert.equal(istGueltigeEinzelEmail('a@b.de'), true);
  assert.equal(istGueltigeEinzelEmail('a@b.de\n'), false);
});

test('A5 server.js-Verdrahtung: alter PHI-Abfluss in /booking-request/create entfernt & Nachlauf nach res.json entkoppelt', () => {
  const src = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /Neue Terminanfrage von \$\{pName\}/, 'Alter Praxis-Hinweis mit Patientenname im Betreff muss weg sein');
  assert.doesNotMatch(src, /<strong>Patient:<\/strong> \$\{escHtml\(pName\)\}/, 'Alter Praxis-Hinweis mit Patientendaten im HTML muss weg sein');
  assert.match(src, /sendePraxisHinweis/);
  assert.match(src, /sendePatientTerminBestaetigung/);
  assert.match(src, /sendeEingangsbestaetigung/);
  // Review A5 #1: auto-approve darf vor Konfliktpruefung kein neues Lead anlegen
  assert.match(src, /const autoLeadId = await vorhandeneAkte\(/);
});

test('A5 Review-Haertung: DNS-Timeout, IPv6-Multicast/undefined fail-closed, baueFrom, Box-SMTP_FROM-Loop, * Wildcard, 0-Termin-Storno & 24h-Limits', async () => {
  // 1. istInterneAdresse fail-closed + IPv6-Multicast ff00::/8
  assert.equal(istInterneAdresse(undefined), true);
  assert.equal(istInterneAdresse(null), true);
  assert.equal(istInterneAdresse(''), true);
  assert.equal(istInterneAdresse('nicht-eine-ip'), true);
  assert.equal(istInterneAdresse('ff02::1'), true);
  assert.equal(istInterneAdresse('203.0.113.10'), false);
  assert.equal(istInterneAdresse('::ffff:cb00:7107'), false);

  // 2. baueSichereSmtpOptionen bricht bei haengendem DNS nach zeitlimit mit EDNS ab
  const dnsSlow = await baueSichereSmtpOptionen(
    { quelle: 'db', preset: 'andere', smtp: { host: 'slow.example.invalid' } },
    { kutu: false, zeitlimit: 25, lookup: () => new Promise(() => {}) },
  );
  assert.equal(dnsSlow.ok, false);
  if (!dnsSlow.ok) assert.equal(dnsSlow.code, 'EDNS');

  // 3. PostgREST `*`-Wildcard in E-Mail abgelehnt
  assert.equal(istGueltigeEinzelEmail('*@example.invalid'), false);
  assert.equal(istGueltigeEinzelEmail('a*b@example.invalid'), false);

  // 4. baueFrom respektiert MAIL_FROM_NAME (Box-Env) und praxis_mailversand.absender_name (DB)
  const fEnvFrom = baueFrom({ quelle: 'env' }, 'Altname', { SMTP_FROM: 'box@praxis.invalid', MAIL_FROM_NAME: 'Praxis Box Eigener Name' });
  assert.deepEqual(fEnvFrom, { name: 'Praxis Box Eigener Name', address: 'box@praxis.invalid' });
  const fDbFrom = baueFrom(
    { quelle: 'db', absender: 'db@praxis.invalid', from: () => '"Praxis DB Anzeige" <db@praxis.invalid>' },
    'Fallback',
  );
  assert.deepEqual(fDbFrom, { name: 'Praxis DB Anzeige', address: 'db@praxis.invalid' });
  assert.equal(baueFrom({ quelle: 'env' }, 'X', { SMTP_FROM: 'kaputt' }), null);

  // 5. Box-Env Self-Loop-Guard prueft env.SMTP_FROM
  const reqAt = '2026-12-07T12:00:00.000Z';
  const fBoxLoop = baueFixture({
    praxisZeilen: new Map([[OWNER_1, { owner_id: OWNER_1, modus: 'aus', eingangsbestaetigung_aktiv: true }]]),
    leads: [{ owner_id: OWNER_1, email: 'box-from@praxis.invalid', created_at: '2026-12-01T00:00:00Z' }],
  });
  const rBoxLoop = await sendeEingangsbestaetigung({
    supabase: fBoxLoop.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Box Praxis', email: 'other@praxis.invalid' },
    requestId: REQ_1, requestCreatedAt: reqAt, eingereichteEmail: 'box-from@praxis.invalid',
    env: { DATA_ENCRYPTION_KEY: DEK, SMTP_HOST: 'mail.local', SMTP_FROM: 'box-from@praxis.invalid' },
    kutu: () => true, lookup: fBoxLoop.lookupImpl, transportFabrik: fBoxLoop.transportFabrik,
  });
  assert.equal(rBoxLoop.gesendet, false);
  assert.equal(rBoxLoop.grund, 'EIGENADRESSE');

  // 6. Pending-Storno (anzahl: 0) meldet offene Terminanfrage statt "1 abgesagter Termin"
  const fZero = baueFixture();
  const rZero = await sendePraxisHinweis({
    supabase: fZero.supabase, ownerId: OWNER_1, ownerProfile: { business_name: 'Praxis', email: 'info@praxis.invalid' },
    ereignis: 'termin_abgesagt', requestId: REQ_1, anzahl: 0, schluesselZusatz: '0',
    env: { DATA_ENCRYPTION_KEY: DEK }, kutu: () => true, lookup: fZero.lookupImpl, transportFabrik: fZero.transportFabrik,
  });
  assert.equal(rZero.gesendet, true);
  assert.match(fZero.sent[0].text, /offene Terminanfrage/i);
  assert.doesNotMatch(fZero.sent[0].text, /Abgesagte Termine/i);

  // 7. SaaS 3/empf Global-Limit, Box-Ausnahme (saasLimit: false) & 20/owner Praxis-Limit
  const o1 = '11111111-1111-4111-8111-111111111111';
  const o2 = '22222222-2222-4222-8222-222222222222';
  const o3 = '33333333-3333-4333-8333-333333333334';
  const o4 = '44444444-4444-4444-8444-444444444445';
  const fLim = baueFixture({
    praxisZeilen: new Map([o1, o2, o3, o4].map((o) => [o, baueSmtpZeile({ owner_id: o, eingangsbestaetigung_aktiv: true })])),
    leads: [
      ...[o1, o2, o3, o4].map((o) => ({ owner_id: o, email: 'shared@example.invalid', created_at: '2026-12-01T00:00:00Z' })),
      ...Array.from({ length: 21 }, (_, i) => ({ owner_id: o1, email: `u${i}@example.invalid`, created_at: '2026-12-01T00:00:00Z' })),
    ],
  });
  for (const [idx, o] of [o1, o2, o3].entries()) {
    const r = await sendeEingangsbestaetigung({
      supabase: fLim.supabase, ownerId: o, ownerProfile: { business_name: 'P', email: 'info@p.invalid' },
      requestId: `10000000-0000-4000-8000-00000000000${idx + 1}`, requestCreatedAt: reqAt,
      eingereichteEmail: 'shared@example.invalid', env: { DATA_ENCRYPTION_KEY: DEK },
      kutu: () => false, lookup: fLim.lookupImpl, transportFabrik: fLim.transportFabrik,
    });
    assert.equal(r.gesendet, true);
  }
  const rGlob = await sendeEingangsbestaetigung({
    supabase: fLim.supabase, ownerId: o4, ownerProfile: { business_name: 'P', email: 'info@p.invalid' },
    requestId: '10000000-0000-4000-8000-000000000004', requestCreatedAt: reqAt,
    eingereichteEmail: 'shared@example.invalid', env: { DATA_ENCRYPTION_KEY: DEK },
    kutu: () => false, lookup: fLim.lookupImpl, transportFabrik: fLim.transportFabrik,
  });
  assert.equal(rGlob.gesendet, false);
  assert.equal(rGlob.grund, 'LIMIT_EMPFAENGER_GLOBAL');

  // Box-Ausnahme: o4 darf bei kutu() === true senden
  const rBoxOk = await sendeEingangsbestaetigung({
    supabase: fLim.supabase, ownerId: o4, ownerProfile: { business_name: 'P', email: 'info@p.invalid' },
    requestId: '10000000-0000-4000-8000-000000000005', requestCreatedAt: reqAt,
    eingereichteEmail: 'shared@example.invalid', env: { DATA_ENCRYPTION_KEY: DEK },
    kutu: () => true, lookup: fLim.lookupImpl, transportFabrik: fLim.transportFabrik,
  });
  assert.equal(rBoxOk.gesendet, true);

  // Praxis-Tageslimit 20 fuer o1 (hat bereits 1 -> noch 19 erlaubt, 21. -> LIMIT_PRAXIS_TAG)
  for (let i = 0; i < 19; i++) {
    const r = await sendeEingangsbestaetigung({
      supabase: fLim.supabase, ownerId: o1, ownerProfile: { business_name: 'P', email: 'info@p.invalid' },
      requestId: `20000000-0000-4000-8000-${String(i).padStart(12, '0')}`, requestCreatedAt: reqAt,
      eingereichteEmail: `u${i}@example.invalid`, env: { DATA_ENCRYPTION_KEY: DEK },
      kutu: () => false, lookup: fLim.lookupImpl, transportFabrik: fLim.transportFabrik,
    });
    assert.equal(r.gesendet, true);
  }
  const rCap20 = await sendeEingangsbestaetigung({
    supabase: fLim.supabase, ownerId: o1, ownerProfile: { business_name: 'P', email: 'info@p.invalid' },
    requestId: '20000000-0000-4000-8000-000000000099', requestCreatedAt: reqAt,
    eingereichteEmail: 'u19@example.invalid', env: { DATA_ENCRYPTION_KEY: DEK },
    kutu: () => false, lookup: fLim.lookupImpl, transportFabrik: fLim.transportFabrik,
  });
  assert.equal(rCap20.gesendet, false);
  assert.equal(rCap20.grund, 'LIMIT_PRAXIS_TAG');
});
