// A4 Einheitlicher Sendeweg POST /api/mail/senden (RED -> GREEN):
// - Adressen als Objekte, CRLF/Steuerzeichen-Ablehnung, requireTLS: true, SSRF-DNS-Pinning im SaaS
// - Freie Mails nie ueber zentrales Praxura-Env-SMTP, Praxis-SMTP owner-only (S-60)
// - Doppelklick-Idempotenz, Inhaltskonflikt 409, 2-Worker-Sperre 409, Timeout/AbortError -> unklar
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { absenderDomain } from '../lib/mail-vorlage.js';

process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';

const DEK = 'c'.repeat(64);
const OWNER_ID = '33333333-4444-4555-8666-777777777777';
const EMP_ID = '44444444-5555-4666-8777-888888888888';

test('A4 absenderDomain: unterstuetzt Adressobjekt { name, address } fuer Message-ID', () => {
  assert.equal(absenderDomain({ name: 'Praxis Test', address: 'info@praxis-beispiel.de' }), 'praxis-beispiel.de');
});

/** @param {Record<string, any>} [opts] */
async function createFixture(opts = {}) {
  const { createMailSendenRouter } = await import('./mail-senden.js');
  const {
    kutu = true,
    env = { DATA_ENCRYPTION_KEY: DEK },
    praxisZeile = null,
    sendMailImpl = async () => ({ messageId: 'm1' }),
    gmailImpl = null,
    lookupImpl = async () => [{ address: '93.184.216.34' }],
    profilesImpl = async () => ({ id: OWNER_ID, business_name: 'Testpraxis', email: 'praxis@example.invalid', b2b_from_email: 'praxis@example.invalid' }),
  } = opts;

  /** @type {Map<string, any>} */
  const protokoll = new Map();
  /** @type {any[]} */
  const sentOpts = [];
  /** @type {any[]} */
  const trOptsLog = [];
  let closed = 0;

  const supabase = {
    from(/** @type {string} */ t) {
      /** @type {Record<string, any>} */ const eqs = {};
      /** @type {any} */ let patch = null;
      /** @type {any} */
      const b = {
        select: () => b,
        eq: (/** @type {string} */ k, /** @type {any} */ v) => { eqs[k] = v; return b; },
        insert: (/** @type {any} */ row) => ({
          select: () => ({
            single: async () => {
              if (t !== 'mail_versandprotokoll') return { data: row, error: null };
              const key = `${row.owner_id}:${row.idempotenz_schluessel}`;
              if (protokoll.has(key)) return { data: null, error: { code: '23505' } };
              const saved = { id: `prot-${protokoll.size + 1}`, ...row };
              protokoll.set(key, saved);
              return { data: saved, error: null };
            },
          }),
        }),
        update: (/** @type {any} */ p) => { patch = p; return b; },
        single: async () => ({
          data: t === 'profiles' ? { id: OWNER_ID, business_name: 'Testpraxis', email: 'praxis@example.invalid', b2b_from_email: 'praxis@example.invalid' } : null,
          error: null,
        }),
        maybeSingle: async () => {
          if (t === 'praxis_mailversand') return { data: praxisZeile, error: null };
          if (t === 'profiles') return { data: await profilesImpl(), error: null };
          if (t === 'mail_versandprotokoll') {
            const hit = [...protokoll.values()].find((r) => Object.entries(eqs).every(([k, v]) => r[k] === v));
            return { data: hit ? { ...hit } : null, error: null };
          }
          return { data: null, error: null };
        },
        then: (/** @type {any} */ res, /** @type {any} */ rej) => {
          if (patch && t === 'mail_versandprotokoll') {
            for (const r of protokoll.values()) {
              if (Object.entries(eqs).every(([k, v]) => r[k] === v)) Object.assign(r, patch);
            }
          }
          return Promise.resolve({ data: null, error: null }).then(res, rej);
        },
      };
      return b;
    },
    rpc: async (/** @type {string} */ name) => (name === 'get_gmail_token' ? { data: 'synthetic-tok', error: null } : { data: null, error: null }),
  };

  const router = createMailSendenRouter({
    supabase,
    env: { DATA_ENCRYPTION_KEY: DEK, MAIL_SEND_TIMEOUT_MS: '80', ...env },
    kutu: () => kutu,
    lookup: lookupImpl,
    transportFabrik: (/** @type {any} */ o) => {
      trOptsLog.push(o);
      return {
        sendMail: async (/** @type {any} */ m) => { sentOpts.push(m); return sendMailImpl(m); },
        close: () => { closed++; },
      };
    },
    gmail: gmailImpl ? {
      newOAuthClient: () => ({ setCredentials() {}, refreshAccessToken: async () => ({ credentials: { access_token: 'tok' } }) }),
      fetchWithTimeout: gmailImpl,
    } : null,
  });

  const post = async (/** @type {any} */ body, /** @type {any} */ auth = { userId: OWNER_ID, tenantId: OWNER_ID, role: 'owner' }) => {
    const layer = (/** @type {any} */ (router)).stack.find((/** @type {any} */ l) => l.route?.path === '/mail/senden' && l.route?.methods?.post);
    assert.ok(layer, 'Route POST /mail/senden fehlt');
    const handler = layer.route.stack.at(-1).handle;
    const res = { code: 200, body: /** @type {any} */ (null), status(/** @type {number} */ c) { this.code = c; return this; }, json(/** @type {any} */ b) { this.body = b; return this; } };
    await handler({ auth, body }, res);
    return res;
  };
  return { post, protokoll, sentOpts, trOptsLog, getClosed: () => closed };
}

test('A4 /api/mail/senden: CRLF/Steuerzeichen abgelehnt, Adressen als Objekte, requireTLS, Idempotenz + 409', async () => {
  const { verschluesselePasswort } = await import('../lib/mail.js');
  process.env.DATA_ENCRYPTION_KEY = DEK;
  const zeile = {
    owner_id: OWNER_ID, modus: 'smtp', preset: 'ionos', smtp_host: 'smtp.ionos.de', smtp_port: 587, smtp_sicherheit: 'starttls',
    smtp_benutzer: 'praxis@example.invalid', smtp_passwort: verschluesselePasswort('s3cret!'),
    absender_email: 'praxis@example.invalid', absender_name: 'Testpraxis',
  };
  const f = await createFixture({ kutu: true, praxisZeile: zeile });

  // CRLF & Mehrfach-Empfaenger -> 400
  const rBad1 = await f.post({ to_email: 'a@b.de\r\nBcc: evil@x.de', subject: 'Hi', body: 'Text', idempotenz_schluessel: 'key-12345678' });
  assert.equal(rBad1.code, 400);
  const rBad2 = await f.post({ to_email: 'a@b.de, c@d.de', subject: 'Hi', body: 'Text', idempotenz_schluessel: 'key-12345678' });
  assert.equal(rBad2.code, 400);
  const rBad3 = await f.post({ to_email: 'pat@example.invalid', subject: 'Hi\nInjected', body: 'Text', idempotenz_schluessel: 'key-12345678' });
  assert.equal(rBad3.code, 400);

  // Mitarbeiter darf Praxis-SMTP nicht nutzen -> 403
  const rEmp = await f.post(
    { to_email: 'pat@example.invalid', subject: 'Hi', body: 'Text', idempotenz_schluessel: 'key-emp-0001' },
    { userId: EMP_ID, tenantId: OWNER_ID, role: 'employee' },
  );
  assert.equal(rEmp.code, 403);

  // Erfolgreicher Versand: Objekt-Adresse + requireTLS + transport.close() + Protokoll ohne Klartext
  const rOk = await f.post({ to_email: 'pat@example.invalid', to_name: 'Erika Muster', subject: 'Termin', body: 'Hallo Erika', idempotenz_schluessel: 'key-ok-00001' });
  assert.equal(rOk.code, 200);
  assert.equal(rOk.body.mail_status, 'angenommen');
  assert.equal(f.trOptsLog[0].requireTLS, true);
  assert.deepEqual(f.sentOpts[0].to, { name: 'Erika Muster', address: 'pat@example.invalid' });
  assert.equal(f.getClosed(), 1);
  const protJson = JSON.stringify([...f.protokoll.values()]);
  assert.ok(!protJson.includes('pat@example.invalid') && !protJson.includes('Hallo Erika'));

  // Doppelklick gleicher Schluessel + gleicher Inhalt -> gespeicherter Status, KEIN Zweitversand
  const rDup = await f.post({ to_email: 'pat@example.invalid', to_name: 'Erika Muster', subject: 'Termin', body: 'Hallo Erika', idempotenz_schluessel: 'key-ok-00001' });
  assert.equal(rDup.code, 200);
  assert.equal(rDup.body.mail_status, 'angenommen');
  assert.equal(rDup.body.duplikat, true);
  assert.equal(f.sentOpts.length, 1, 'Doppelklick darf nicht zweimal senden');

  // Gleicher Schluessel + geaenderter Inhalt -> 409 IDEMPOTENZ_KONFLIKT
  const rDiff = await f.post({ to_email: 'pat@example.invalid', to_name: 'Erika Muster', subject: 'Termin', body: 'Geaendert', idempotenz_schluessel: 'key-ok-00001' });
  assert.equal(rDiff.code, 409);
  assert.equal(rDiff.body.code, 'IDEMPOTENZ_KONFLIKT');
});

test('A4 /api/mail/senden: SaaS nie Praxura-Env-SMTP, SSRF fail-closed, Timeout/AbortError -> unklar', async () => {
  const { verschluesselePasswort } = await import('../lib/mail.js');
  process.env.DATA_ENCRYPTION_KEY = DEK;

  // SaaS ohne Praxis-Postfach und ohne Gmail, aber MIT SMTP_HOST in Env -> NIEMALS Env-SMTP!
  const fEnv = await createFixture({ kutu: false, env: { SMTP_HOST: 'smtp.praxura.invalid' }, praxisZeile: null, gmailImpl: null });
  const rEnv = await fEnv.post({ to_email: 'pat@example.invalid', subject: 'Hi', body: 'Text', idempotenz_schluessel: 'key-env-0001' });
  assert.equal(rEnv.code, 503);
  assert.equal(rEnv.body.code, 'VERSAND_NICHT_EINGERICHTET');
  assert.equal(fEnv.sentOpts.length, 0);

  // SaaS SSRF: preset='andere' mit privater IP oder DNS-Fehler -> blockiert (fail-closed)
  const customZeile = {
    owner_id: OWNER_ID, modus: 'smtp', preset: 'andere', smtp_host: 'intern.example.invalid', smtp_port: 587, smtp_sicherheit: 'starttls',
    smtp_benutzer: 'u@example.invalid', smtp_passwort: verschluesselePasswort('s3cret!'),
    absender_email: 'u@example.invalid', absender_name: 'Praxis',
  };
  const fSsrf = await createFixture({ kutu: false, praxisZeile: customZeile, lookupImpl: async () => [{ address: '127.0.0.1' }] });
  const rSsrf = await fSsrf.post({ to_email: 'pat@example.invalid', subject: 'Hi', body: 'Text', idempotenz_schluessel: 'key-ssrf-001' });
  assert.equal(rSsrf.code, 502);
  assert.equal(fSsrf.sentOpts.length, 0);

  const fDns = await createFixture({ kutu: false, praxisZeile: customZeile, lookupImpl: async () => { throw new Error('ENOTFOUND'); } });
  const rDns = await fDns.post({ to_email: 'pat@example.invalid', subject: 'Hi', body: 'Text', idempotenz_schluessel: 'key-dns-0001' });
  assert.equal(rDns.code, 502);
  assert.equal(fDns.sentOpts.length, 0);

  // SaaS Gmail AbortError (code=20) -> 502 VERSAND_UNKLAR + Protokoll status='unklar'
  const fGm = await createFixture({
    kutu: false, praxisZeile: null,
    gmailImpl: async () => { throw new DOMException('aborted', 'AbortError'); },
  });
  const rGm = await fGm.post({ to_email: 'pat@example.invalid', subject: 'Hi', body: 'Text', idempotenz_schluessel: 'key-gm-00001' });
  assert.equal(rGm.code, 502);
  assert.equal(rGm.body.code, 'VERSAND_UNKLAR');
  assert.equal(rGm.body.mail_status, 'unklar');
  assert.equal([...fGm.protokoll.values()][0].status, 'unklar');
});

test('A4 Review-Haertung: PASSWORT_NICHT_LESBAR kein stiller Gmail-Fallback, in_arbeit wird bei Vorab-Fehler geschlossen', async () => {
  process.env.DATA_ENCRYPTION_KEY = DEK;

  // Defektes SMTP-Passwort im SaaS (auch wenn Gmail-Client vorhanden) -> 503 PASSWORT_NICHT_LESBAR
  const defektZeile = {
    owner_id: OWNER_ID, modus: 'smtp', preset: 'ionos', smtp_host: 'smtp.ionos.de', smtp_port: 587, smtp_sicherheit: 'starttls',
    smtp_benutzer: 'praxis@example.invalid', smtp_passwort: 'kaputt:nicht:entschluesselbar',
    absender_email: 'praxis@example.invalid', absender_name: 'Praxis',
  };
  let gmailAufrufe = 0;
  const fPw = await createFixture({
    kutu: false,
    praxisZeile: defektZeile,
    gmailImpl: async () => { gmailAufrufe += 1; return { ok: true, json: async () => ({ id: 'm1' }) }; },
  });
  const rPw = await fPw.post({ to_email: 'pat@example.invalid', subject: 'Hi', body: 'Text', idempotenz_schluessel: 'key-pw-00001' });
  assert.equal(rPw.code, 503);
  assert.equal(rPw.body.code, 'PASSWORT_NICHT_LESBAR');
  assert.equal(gmailAufrufe, 0, 'Defektes SMTP-Passwort darf nicht still auf Gmail fallen');

  // Vorab-Fehler nach Reservierung (profiles-Abfrage wirft) -> 500, aber Protokoll-Zeile darf NICHT auf in_arbeit haengen
  const { verschluesselePasswort } = await import('../lib/mail.js');
  const okZeile = {
    owner_id: OWNER_ID, modus: 'smtp', preset: 'ionos', smtp_host: 'smtp.ionos.de', smtp_port: 587, smtp_sicherheit: 'starttls',
    smtp_benutzer: 'praxis@example.invalid', smtp_passwort: verschluesselePasswort('s3cret!'),
    absender_email: 'praxis@example.invalid', absender_name: 'Praxis',
  };
  const fThrow = await createFixture({
    kutu: true,
    praxisZeile: okZeile,
    profilesImpl: async () => { throw new Error('DB_UNAVAILABLE'); },
  });
  const rFail = await fThrow.post({ to_email: 'pat@example.invalid', subject: 'Hi', body: 'Text', idempotenz_schluessel: 'key-fail-001' });
  assert.equal(rFail.code, 500);
  assert.equal([...fThrow.protokoll.values()][0].status, 'abgelehnt', 'Protokoll darf nach Vorab-Fehler nicht auf in_arbeit stehen bleiben');

  // Steuerzeichen in profiles.business_name werden bereinigt (Review #5)
  const fSan = await createFixture({
    kutu: true,
    praxisZeile: okZeile,
    profilesImpl: async () => ({ id: OWNER_ID, business_name: 'Praxis\r\n<Evil>', email: 'praxis@example.invalid' }),
  });
  const rSan = await fSan.post({ to_email: 'pat@example.invalid', subject: 'Hi', body: 'Text', idempotenz_schluessel: 'key-san-0001' });
  assert.equal(rSan.code, 200);
  assert.equal(fSan.sentOpts[0].from.name, 'PraxisEvil');
});
