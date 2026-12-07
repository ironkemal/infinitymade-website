// lib/mail.js — EIN Selektor fuer Patientenmails (AUFTRAG-MAILVERSAND, 09.11.2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';

process.env.DATA_ENCRYPTION_KEY ||= 'b'.repeat(64);
const mailMod = await import('./mail.js');
const {
  speichereGmailMailversand, mailKanal, verschluesselePasswort, fehlerHinweis, SMTP_PRESETS, transportFabrikFuer, envSmtpAnzeige, meldeVerbindungsfehler,
} = mailMod;

/** @param {Record<string, unknown>} [extra] */
const zeile = (extra = {}) => ({
  owner_id: 'o1', modus: 'smtp', preset: 'ionos', smtp_host: 'smtp.ionos.de', smtp_port: 465, smtp_sicherheit: 'ssl',
  smtp_benutzer: 'praxis@example.invalid', smtp_passwort: verschluesselePasswort('s3cret!'),
  absender_email: 'praxis@example.invalid', absender_name: 'Praxis Test', ...extra,
});

/** @param {Awaited<ReturnType<typeof mailKanal>>} k */
const smtpVon = k => /** @type {Awaited<ReturnType<typeof mailKanal>> & { smtp?: { host?: string, secure?: boolean, pass?: string } | null }} */ (k).smtp;

test('Reihenfolge: Einstellung der Praxis > SMTP_* > kein', async () => {
  const db = await mailKanal({ zeile: zeile(), env: { SMTP_HOST: 'smtp.env.invalid' }, kutu: true });
  assert.equal(db.weg, 'smtp'); assert.equal(db.quelle, 'db');
  const dbSmtp = smtpVon(db);
  assert.ok(dbSmtp);
  assert.equal(dbSmtp.host, 'smtp.ionos.de'); assert.equal(dbSmtp.secure, true); assert.equal(dbSmtp.pass, 's3cret!');
  assert.ok(db.from);
  assert.equal(db.from('Ignoriert'), '"Praxis Test" <praxis@example.invalid>');

  const env = await mailKanal({ zeile: null, env: { SMTP_HOST: 'smtp.env.invalid' }, kutu: true });
  assert.equal(env.weg, 'smtp'); assert.equal(env.quelle, 'env'); assert.equal(smtpVon(env), null);

  const kein = await mailKanal({ zeile: null, env: {}, kutu: true });
  assert.equal(kein.weg, 'kein');
  const aus = await mailKanal({ zeile: zeile({ modus: 'aus' }), env: {}, kutu: true });
  assert.equal(aus.weg, 'kein', 'getrenntes Postfach faellt auf SMTP_* bzw. kein zurueck');
});

test('SaaS ohne Einstellung: Verhalten wie vorher (Booking via SMTP_*, Dokument via Gmail, Erinnerung nie)', async () => {
  const env = { SMTP_HOST: 'smtp.praxura.invalid' };
  assert.equal((await mailKanal({ zeile: null, env, kutu: false, zweck: 'booking' })).weg, 'smtp');
  assert.equal((await mailKanal({ zeile: null, env: {}, kutu: false, zweck: 'booking' })).weg, 'kein');
  const dok = await mailKanal({ zeile: null, env, kutu: false, zweck: 'dokument' });
  assert.equal(dok.weg, 'gmail'); assert.equal(dok.quelle, 'saas_gmail');
  assert.equal((await mailKanal({ zeile: null, env, kutu: false, zweck: 'erinnerung' })).weg, 'kein');
  // Mit eigenem Postfach auch im SaaS das Postfach der Praxis — nie der Praxura-Server
  const eigen = await mailKanal({ zeile: zeile(), env, kutu: false, zweck: 'dokument' });
  assert.equal(eigen.weg, 'smtp'); assert.equal(eigen.quelle, 'db');
  assert.equal((await mailKanal({ zeile: { modus: 'gmail_oauth' }, env, kutu: false })).weg, 'gmail');
  assert.equal((await mailKanal({ zeile: { modus: 'gmail_oauth' }, env: {}, kutu: true })).weg, 'kein', 'Google-OAuth nie in der Box (O-08)');
});

test('Passwort: nie im JSON des Kanals, unlesbar -> kein Versand mit Code', async () => {
  const k = await mailKanal({ zeile: zeile(), env: {}, kutu: true });
  const json = JSON.stringify(k);
  assert.ok(!json.includes('s3cret'), 'Passwort darf nicht serialisiert werden');
  assert.ok(!json.includes('smtp.ionos.de'), 'Zugangsdaten nicht aufzaehlbar');
  const kaputt = await mailKanal({ zeile: zeile({ smtp_passwort: '\\x00ff' }), env: {}, kutu: true });
  assert.equal(kaputt.weg, 'kein'); assert.equal(kaputt.fehler, 'PASSWORT_NICHT_LESBAR');
  assert.match(verschluesselePasswort('x'), /^\\x[0-9a-f]+$/);
});

test('Tabelle fehlt / DB-Fehler: wie keine Einstellung', async () => {
  const supabase = /** @type {NonNullable<Parameters<typeof mailKanal>[0]>['supabase']} */ (/** @type {unknown} */ ({ from() { return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: null, error: { code: '42P01' } }) }; } }));
  const k = await mailKanal({ supabase, ownerId: 'o1', env: { SMTP_HOST: 'h' }, kutu: true });
  assert.equal(k.quelle, 'env');
  const wirft = /** @type {NonNullable<Parameters<typeof mailKanal>[0]>['supabase']} */ (/** @type {unknown} */ ({ from() { throw new Error('netz'); } }));
  assert.equal((await mailKanal({ supabase: wirft, ownerId: 'o1', env: {}, kutu: true })).weg, 'kein');
});

test('transportFabrikFuer setzt Zugangsdaten + requireTLS ein', async () => {
  const k = await mailKanal({ zeile: zeile(), env: {}, kutu: true });
  /** @type {unknown} */
  let o;
  transportFabrikFuer(/** @type {Parameters<typeof transportFabrikFuer>[0]} */ (/** @type {unknown} */ (k)), (x) => { o = x; return /** @type {ReturnType<typeof import('nodemailer').createTransport>} */ ({}); })({ requireTLS: true });
  assert.deepEqual(o, { host: 'smtp.ionos.de', port: 465, secure: true, user: 'praxis@example.invalid', pass: 's3cret!', requireTLS: true });
  transportFabrikFuer(/** @type {Parameters<typeof transportFabrikFuer>[0]} */ (/** @type {unknown} */ (await mailKanal({ zeile: null, env: { SMTP_HOST: 'h' }, kutu: true }))), (x) => { o = x; return /** @type {ReturnType<typeof import('nodemailer').createTransport>} */ ({}); })({ requireTLS: true });
  assert.deepEqual(o, { requireTLS: true });
});

test('fehlerHinweis: anbieterspezifisch nur bei Anmeldefehlern, nie Rohmeldung', () => {
  assert.match(fehlerHinweis('EAUTH', 'telekom').hinweis ?? '', /E-Mail-Passwort/);
  // Live 10.11.2026: T-Online beendet bei falschen Zugangsdaten mit EPROTOCOL statt EAUTH
  assert.match(fehlerHinweis('EPROTOCOL', 'telekom').meldung, /unerwartet beendet/);
  assert.match(fehlerHinweis('EPROTOCOL', 'telekom').hinweis ?? '', /E-Mail-Passwort/);
  assert.match(fehlerHinweis('EAUTH', 'gmx').hinweis ?? '', /POP3\/IMAP/);
  assert.match(fehlerHinweis('EAUTH', 'webde').hinweis ?? '', /POP3\/IMAP/);
  assert.match(fehlerHinweis('EAUTH', 'gmail').hinweis ?? '', /App-Passwort/);
  assert.equal(fehlerHinweis('EDNS', 'gmx').hinweis, null);
  assert.match(fehlerHinweis('EAUTH', 'ionos').meldung, /abgelehnt/);
  assert.equal(fehlerHinweis('QUATSCH', undefined).meldung, 'Unbekannter Fehler beim Mailversand.');
});

test('Vorlagen: feste Hosts, keine Praxura-Adresse; Env-Anzeige ohne Zugangsdaten', () => {
  for (const [k, v] of Object.entries(SMTP_PRESETS)) {
    if (k === 'andere') continue;
    assert.ok(v.host !== null);
    assert.match(v.host, /^[a-z0-9.-]+$/);
    // Live 10.11.2026: ausgehend 465 auf dem SaaS-VPS gesperrt → alle Vorlagen 587/STARTTLS
    assert.equal(v.port, 587, `${k}: Port 587`); assert.equal(v.sicherheit, 'starttls', `${k}: STARTTLS`);
    assert.ok(!/praxura/.test(v.host));
  }
  assert.deepEqual(envSmtpAnzeige({ SMTP_HOST: 'h', SMTP_PORT: '465', SMTP_USER: 'u', SMTP_PASS: 'p' }), { host: 'h', port: 465, absender: null });
  assert.equal(envSmtpAnzeige({}), null);
});

test('meldeVerbindungsfehler: nur Praxis-Postfach + Verbindungscode', async () => {
  /** @type {Array<Record<string, unknown>>} */
  const updates = [];
  const supabase = /** @type {Parameters<typeof meldeVerbindungsfehler>[0]} */ (/** @type {unknown} */ ({
    from() { return { update(/** @type {Record<string, unknown>} */ w) { updates.push(w); return { eq: async () => ({}) }; } }; },
  }));
  await meldeVerbindungsfehler(supabase, 'o1', { quelle: 'db' }, { code: 'EAUTH' });
  await meldeVerbindungsfehler(supabase, 'o1', { quelle: 'env' }, { code: 'EAUTH' });
  await meldeVerbindungsfehler(supabase, 'o1', { quelle: 'db' }, { code: 'EENVELOPE' });
  assert.equal(updates.length, 1); assert.equal(updates[0].status, 'unterbrochen'); assert.equal(updates[0].letzter_fehler_code, 'EAUTH');
});

test('Review 09.11.: unlesbares Passwort faellt auf SMTP_* zurueck (Fehler bleibt sichtbar); Gmail der Praxis nur fuer Dokumente', async () => {
  const k = await mailKanal({ zeile: zeile({ smtp_passwort: '\\x00ff' }), env: { SMTP_HOST: 'smtp.env.invalid' }, kutu: true });
  assert.equal(k.weg, 'smtp'); assert.equal(k.quelle, 'env'); assert.equal(k.fehler, 'PASSWORT_NICHT_LESBAR');
  const env = { SMTP_HOST: 'smtp.praxura.invalid' };
  assert.equal((await mailKanal({ zeile: { modus: 'gmail_oauth' }, env, kutu: false, zweck: 'booking' })).quelle, 'env');
  assert.equal((await mailKanal({ zeile: { modus: 'gmail_oauth' }, env, kutu: false, zweck: 'dokument' })).weg, 'gmail');
});


test('Gmail-Auswahl: Vault zuerst, SMTP-Geheimnisse löschen, Fehler verhindern Erfolg', async () => {
  /** @type {Array<{ name?: string, args?: unknown, table?: string, werte?: Record<string, unknown>, opts?: unknown }>} */
  const schritte = [];
  /** @type {{ code: string } | null} */
  let rpcFehler = null;
  /** @type {{ code: string } | null} */
  let dbFehler = null;
  /** @type {string | null} */
  let vorhanden = 'alter-synthetischer-token';
  const db = /** @type {Parameters<typeof speichereGmailMailversand>[0]['supabase']} */ (/** @type {unknown} */ ({
    /** @param {string} name @param {unknown} args */
    async rpc(name, args) { schritte.push({ name, args }); return { data: vorhanden, error: rpcFehler }; },
    /** @param {string} table */
    from(table) { return { async upsert(/** @type {Record<string, unknown>} */ werte, /** @type {unknown} */ opts) { schritte.push({ table, werte, opts }); return { error: dbFehler }; } }; },
  }));
  const args = { supabase: db, ownerId: 'o1', email: 'praxis@example.invalid' };
  await speichereGmailMailversand({ ...args, refreshToken: 'neuer-synthetischer-token' }); // secret-scan: ignore — synthetic test fixture
  assert.equal(schritte[0].name, 'set_gmail_token');
  assert.equal(schritte[1].table, 'praxis_mailversand');
  assert.ok(schritte[1].werte);
  assert.equal(schritte[1].werte.modus, 'gmail_oauth');
  assert.equal(schritte[1].werte.status, 'verbunden');
  assert.equal(schritte[1].werte.owner_id, 'o1');
  assert.equal(schritte[1].werte.smtp_passwort, null);
  assert.equal(schritte[1].werte.oauth_refresh_token, null);
  assert.ok(!JSON.stringify(schritte[1]).includes('synthetischer-token'));
  schritte.length = 0;
  await speichereGmailMailversand(args);
  assert.equal(schritte[0].name, 'get_gmail_token');
  schritte.length = 0; vorhanden = null;
  await assert.rejects(speichereGmailMailversand(args), (/** @param {unknown} e */ e) => (/** @type {{ code?: string }} */ (e))?.code === 'GMAIL_TOKEN_FEHLT');
  assert.equal(schritte.length, 1, 'kein Moduswechsel ohne nutzbaren Token');
  rpcFehler = { code: 'VAULT_FEHLER' }; schritte.length = 0;
  await assert.rejects(speichereGmailMailversand({ ...args, refreshToken: 'x' }), (/** @param {unknown} e */ e) => (/** @type {{ code?: string }} */ (e))?.code === 'VAULT_FEHLER');
  assert.equal(schritte.length, 1);
  rpcFehler = null; dbFehler = { code: 'DB_FEHLER' };
  await assert.rejects(speichereGmailMailversand({ ...args, refreshToken: 'x' }), (/** @param {unknown} e */ e) => (/** @type {{ code?: string }} */ (e))?.code === 'DB_FEHLER');
});


/** Mini-SMTP-Testserver auf 127.0.0.1:0 für echte Nodemailer-Tests ohne Außenverbindung.
 * @param {'ok' | 'reject_auth' | 'reject_rcpt' | 'hang_data' | 'drop_after_data'} modus
 */
async function startSmtpMock(modus) {
  /** @type {import('node:net').Socket[]} */
  const sockets = [];
  const server = net.createServer((sock) => {
    sockets.push(sock);
    let inData = false;
    let buf = '';
    sock.write('220 test.invalid ESMTP\r\n');
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      if (inData) {
        if (buf.includes('\r\n.\r\n')) {
          buf = '';
          inData = false;
          if (modus === 'hang_data') return; // Antwort bleibt aus → Versand unklar (ETIMEDOUT)
          if (modus === 'drop_after_data') { sock.destroy(); return; } // Abbruch nach DATA → Versand unklar
          sock.write('250 2.0.0 OK queued\r\n');
        }
        return;
      }
      while (buf.includes('\r\n')) {
        const i = buf.indexOf('\r\n');
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const cmd = line.split(' ')[0].toUpperCase();
        if (cmd === 'EHLO' || cmd === 'HELO') sock.write('250-test.invalid\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (cmd === 'AUTH') sock.write(modus === 'reject_auth' ? '535 5.7.8 Authentication failed\r\n' : '235 2.7.0 OK\r\n');
        else if (cmd === 'MAIL') sock.write('250 OK\r\n');
        else if (cmd === 'RCPT') sock.write(modus === 'reject_rcpt' ? '550 5.1.1 User unknown\r\n' : '250 OK\r\n');
        else if (cmd === 'DATA') { inData = true; sock.write('354 Start mail input\r\n'); break; }
        else if (cmd === 'QUIT') { sock.write('221 Bye\r\n'); sock.end(); }
        else sock.write('250 OK\r\n');
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    port: addr.port,
    close: async () => {
      for (const s of sockets) s.destroy();
      await new Promise((r) => server.close(r));
    },
  };
}

test('A2 createSMTPTransport: reicht Zeitgrenzen auch im Env-SMTP-Zweig weiter', () => {
  const altHost = process.env.SMTP_HOST;
  process.env.SMTP_HOST = '127.0.0.1';
  try {
    const tr = mailMod.createSMTPTransport({ connectionTimeout: 3210, greetingTimeout: 2345, socketTimeout: 4567 });
    const opts = /** @type {any} */ (tr).options;
    assert.equal(opts.connectionTimeout, 3210);
    assert.equal(opts.greetingTimeout, 2345);
    assert.equal(opts.socketTimeout, 4567);
  } finally {
    if (altHost === undefined) delete process.env.SMTP_HOST; else process.env.SMTP_HOST = altHost;
  }
});

test('A2 mitTimeout: loest puenktlich auf und bricht mit ETIMEDOUT ab', async () => {
  assert.equal(typeof /** @type {any} */ (mailMod).mitTimeout, 'function');
  assert.equal(await /** @type {any} */ (mailMod).mitTimeout(Promise.resolve('ok'), 200), 'ok');
  await assert.rejects(
    /** @type {any} */ (mailMod).mitTimeout(new Promise(() => {}), 30),
    (/** @type {any} */ e) => e?.code === 'ETIMEDOUT',
  );
});

test('A2 sendeMailEhrlich: alle 5 Zustaende inkl. echtem lokalem SMTP-Testserver', async () => {
  const sendeMailEhrlich = /** @type {any} */ (mailMod).sendeMailEhrlich;
  assert.equal(typeof sendeMailEhrlich, 'function');
  const entwurf = { to: 'pat@example.invalid', subject: 'Termin', text: 'Hallo' };

  // 1. keine_adresse
  const r0 = await sendeMailEhrlich({ empfaenger: '', kanal: null, entwurf });
  assert.equal(r0.mail_status, 'keine_adresse');
  assert.equal(r0.mailEntwurf, undefined);

  // 2. nicht_eingerichtet (kein Kanal oder Box-Entwurf)
  const r1 = await sendeMailEhrlich({ empfaenger: 'pat@example.invalid', kanal: { weg: 'kein', fehler: null }, entwurf });
  assert.equal(r1.mail_status, 'nicht_eingerichtet');
  assert.deepEqual(r1.mailEntwurf, entwurf);

  // 3. echter lokaler SMTP-Server: 250 OK -> angenommen
  const okSrv = await startSmtpMock('ok');
  try {
    const k = await mailKanal({ zeile: zeile({ smtp_host: '127.0.0.1', smtp_port: okSrv.port, smtp_sicherheit: 'starttls' }), env: {}, kutu: true });
    const r = await sendeMailEhrlich({
      empfaenger: 'pat@example.invalid', kanal: k, entwurf, zeitlimitMs: 3000,
      optionen: { from: 'praxis@example.invalid', to: 'pat@example.invalid', subject: 'Termin', text: 'Hallo' },
      transportOpts: { tls: { rejectUnauthorized: false } },
    });
    assert.equal(r.mail_status, 'angenommen');
    assert.equal(r.mail_fehler_code, null);
    assert.equal(r.mailEntwurf, undefined);
  } finally { await okSrv.close(); }

  // 4. echter lokaler SMTP-Server: 535 Auth-Fehler -> nicht_gesendet + Kopiertext + Verbindungsfehler gemeldet
  const authSrv = await startSmtpMock('reject_auth');
  try {
    const updates = [];
    const sb = { from() { return { update(/** @type {any} */ w) { updates.push(w); return { eq: async () => ({}) }; } }; } };
    const k = await mailKanal({ zeile: zeile({ smtp_host: '127.0.0.1', smtp_port: authSrv.port, smtp_sicherheit: 'starttls' }), env: {}, kutu: true });
    const r = await sendeMailEhrlich({
      supabase: sb, ownerId: 'o1', empfaenger: 'pat@example.invalid', kanal: k, entwurf, zeitlimitMs: 3000,
      optionen: { from: 'praxis@example.invalid', to: 'pat@example.invalid', subject: 'Termin', text: 'Hallo' },
      transportOpts: { tls: { rejectUnauthorized: false } },
    });
    assert.equal(r.mail_status, 'nicht_gesendet');
    assert.equal(r.mail_fehler_code, 'EAUTH');
    assert.ok(r.mail_hinweis);
    assert.deepEqual(r.mailEntwurf, entwurf);
    assert.equal(updates.length, 1);
  } finally { await authSrv.close(); }

  // 5. echter lokaler SMTP-Server: 550 Empfaenger abgelehnt -> nicht_gesendet, KEIN Verbindungsfehler am Postfach
  const rcptSrv = await startSmtpMock('reject_rcpt');
  try {
    const updates = [];
    const sb = { from() { return { update(/** @type {any} */ w) { updates.push(w); return { eq: async () => ({}) }; } }; } };
    const k = await mailKanal({ zeile: zeile({ smtp_host: '127.0.0.1', smtp_port: rcptSrv.port, smtp_sicherheit: 'starttls' }), env: {}, kutu: true });
    const r = await sendeMailEhrlich({
      supabase: sb, ownerId: 'o1', empfaenger: 'pat@example.invalid', kanal: k, entwurf, zeitlimitMs: 3000,
      optionen: { from: 'praxis@example.invalid', to: 'pat@example.invalid', subject: 'Termin', text: 'Hallo' },
      transportOpts: { tls: { rejectUnauthorized: false } },
    });
    assert.equal(r.mail_status, 'nicht_gesendet');
    assert.equal(r.mail_fehler_code, 'EENVELOPE');
    assert.deepEqual(r.mailEntwurf, entwurf);
    assert.equal(updates.length, 0);
  } finally { await rcptSrv.close(); }

  // 6. echter lokaler SMTP-Server: Haenger nach DATA -> unklar (Timeout) + Kopiertext
  const hangSrv = await startSmtpMock('hang_data');
  try {
    const k = await mailKanal({ zeile: zeile({ smtp_host: '127.0.0.1', smtp_port: hangSrv.port, smtp_sicherheit: 'starttls' }), env: {}, kutu: true });
    const r = await sendeMailEhrlich({
      empfaenger: 'pat@example.invalid', kanal: k, entwurf, zeitlimitMs: 250,
      optionen: { from: 'praxis@example.invalid', to: 'pat@example.invalid', subject: 'Termin', text: 'Hallo' },
      transportOpts: { tls: { rejectUnauthorized: false } },
    });
    assert.equal(r.mail_status, 'unklar');
    assert.equal(r.mail_fehler_code, 'ETIMEDOUT');
    assert.match(r.mail_hinweis || '', /Postausgang|unklar/i);
    assert.deepEqual(r.mailEntwurf, entwurf);
  } finally { await hangSrv.close(); }

  // 7. echter lokaler SMTP-Server: Abbruch nach DATA -> unklar + Kopiertext
  const dropSrv = await startSmtpMock('drop_after_data');
  try {
    const k = await mailKanal({ zeile: zeile({ smtp_host: '127.0.0.1', smtp_port: dropSrv.port, smtp_sicherheit: 'starttls' }), env: {}, kutu: true });
    const r = await sendeMailEhrlich({
      empfaenger: 'pat@example.invalid', kanal: k, entwurf, zeitlimitMs: 2000,
      optionen: { from: 'praxis@example.invalid', to: 'pat@example.invalid', subject: 'Termin', text: 'Hallo' },
      transportOpts: { tls: { rejectUnauthorized: false } },
    });
    assert.equal(r.mail_status, 'unklar');
    assert.deepEqual(r.mailEntwurf, entwurf);
  } finally { await dropSrv.close(); }

  // 8. geschlossener Port (ECONNREFUSED): eindeutig nicht_gesendet, NICHT unklar
  const tmpSrv = net.createServer();
  await new Promise((r) => tmpSrv.listen(0, '127.0.0.1', () => r(undefined)));
  const deadPort = /** @type {import('node:net').AddressInfo} */ (tmpSrv.address()).port;
  await new Promise((r) => tmpSrv.close(r));
  const kDead = await mailKanal({ zeile: zeile({ smtp_host: '127.0.0.1', smtp_port: deadPort, smtp_sicherheit: 'starttls' }), env: {}, kutu: true });
  const rDead = await sendeMailEhrlich({
    empfaenger: 'pat@example.invalid', kanal: kDead, entwurf, zeitlimitMs: 2000,
    optionen: { from: 'praxis@example.invalid', to: 'pat@example.invalid', subject: 'Termin', text: 'Hallo' },
  });
  assert.equal(rDead.mail_status, 'nicht_gesendet');
  assert.deepEqual(rDead.mailEntwurf, entwurf);
});

test('A2 Review-Haertung: DOMException AbortError (code=20) -> unklar, transport.close() in allen Pfaden, sync-throw sicher', async () => {
  const { istUnklarerMailFehler, normalisiereMailFehlerCode, sendeMailEhrlich } = mailMod;
  const abortErr = new DOMException('The operation was aborted', 'AbortError');
  assert.equal(abortErr.code, 20);
  assert.equal(normalisiereMailFehlerCode(abortErr), 'AbortError');
  assert.equal(istUnklarerMailFehler(abortErr), true);

  const entwurf = { to: 'pat@example.invalid', subject: 's', text: 't' };
  const fakeKanal = /** @type {any} */ ({ weg: 'smtp', quelle: 'env', fehler: null, preset: null });

  // transport.close() bei Erfolg, Fehler und Timeout
  let closed = 0;
  const mkFabrik = (/** @type {any} */ fn) => () => /** @type {any} */ ({ sendMail: fn, close: () => { closed++; } });
  const rOk = await sendeMailEhrlich({ empfaenger: 'pat@example.invalid', kanal: fakeKanal, entwurf, optionen: {}, transportFabrik: mkFabrik(async () => ({})) });
  assert.equal(rOk.mail_status, 'angenommen');
  assert.equal(closed, 1);

  const rErr = await sendeMailEhrlich({ empfaenger: 'pat@example.invalid', kanal: fakeKanal, entwurf, optionen: {}, transportFabrik: mkFabrik(async () => { throw Object.assign(new Error('auth'), { code: 'EAUTH' }); }), logger: { error() {} } });
  assert.equal(rErr.mail_status, 'nicht_gesendet');
  assert.equal(closed, 2);

  const rTo = await sendeMailEhrlich({ empfaenger: 'pat@example.invalid', kanal: fakeKanal, entwurf, optionen: {}, zeitlimitMs: 25, transportFabrik: mkFabrik(() => new Promise(() => {})), logger: { error() {} } });
  assert.equal(rTo.mail_status, 'unklar');
  assert.equal(closed, 3);

  // Synchroner Fehler in transportFabrik darf niemals werfen
  const rSync = await sendeMailEhrlich({ empfaenger: 'pat@example.invalid', kanal: fakeKanal, entwurf, optionen: {}, transportFabrik: () => { throw new Error('transport init failed'); }, logger: { error() {} } });
  assert.equal(rSync.mail_status, 'nicht_gesendet');
  assert.deepEqual(rSync.mailEntwurf, entwurf);
});
