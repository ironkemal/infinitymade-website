import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createKundenRouter, COOKIE, kampagneAus, netzMail } from './router.js';
import { stelleAufgabe } from '../lib/anfrage-pow.js';
import { createHash } from 'node:crypto';
import { createKundenBetreiberRouter } from './betreiber.js';
import { hashePasswort } from './krypto.js';
import { berechneEnde, geldZurueckBis, naechstesEnde } from './fristen.js';

const BASIS = 'https://praxura.de';
const GEHEIM = 'x'.repeat(40);
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 65)]).toString('base64');

/** Kleiner Ersatz für supabase-js: Tabellen im Speicher, UPDATE mit Filter ist wie in Postgres unteilbar. */
function fakeOps(uhr = () => new Date()) {
  /** @type {Record<string, any[]>} */ const t = {};
  /** @type {Map<string, Buffer>} */ const dateien = new Map();
  let nr = 1000; const schalter = { logAus: false };
  const from = (/** @type {string} */ name) => {
    const zeilen = (t[name] ||= []);
    /** @type {any} */ const q = { f: [], art: 'select', spalten: null, wert: null, eins: false };
    const lauf = () => {
      const passt = zeilen.filter((z) => q.f.every((/** @type {any} */ f) => f(z)));
      let aus = passt;
      if (q.art === 'insert') {
        if (name === 'ops_kunden_log' && schalter.logAus) return { data: null, error: { code: '57014' } };
        const z = { id: randomUUID(), created_at: new Date().toISOString(), ausgeblendet_am: null, benutzt_at: null, gesperrt_bis: null, fehlversuche: 0, ...(name === 'ops_kunden_zugaenge' ? { status: 'eingeladen' } : {}), ...(name === 'ops_kunden_kuendigungen' ? { status: 'eingegangen' } : {}), ...(name === 'ops_tickets' ? { ticket_no: ++nr } : {}), ...q.wert };
        const doppelt = (name === 'ops_kunden_zugaenge' && zeilen.some((a) => a.email === z.email)) || (name === 'ops_kunden_rechnungen' && zeilen.some((a) => a.rechnungs_nr === z.rechnungs_nr))
          || (name === 'ops_kunden_kuendigungen' && zeilen.some((a) => a.customer_id === z.customer_id && a.art === z.art && a.status === 'eingegangen'));
        if (doppelt) return { data: null, error: { code: '23505', message: 'geheim' } };
        zeilen.push(z); aus = [z];
      } else if (q.art === 'update') passt.forEach((z) => Object.assign(z, q.wert));
      else if (q.art === 'delete') t[name] = zeilen.filter((z) => !passt.includes(z));
      if (q.sort) aus = [...aus].sort((a, b) => (a[q.sort[0]] < b[q.sort[0]] ? -1 : 1) * (q.sort[1] ? 1 : -1));
      if (q.spalten) { assert.notEqual(q.spalten, '*'); aus = aus.map((z) => Object.fromEntries(q.spalten.split(',').map((/** @type {string} */ s) => [s.trim(), z[s.trim()]]))); }
      return { data: q.eins ? aus[0] ?? null : aus, error: null };
    };
    const api = {
      select: (/** @type {string} */ s) => { q.spalten = s; return api; }, insert: (/** @type {any} */ w) => { q.art = 'insert'; q.wert = w; return api; },
      update: (/** @type {any} */ w) => { q.art = 'update'; q.wert = w; return api; }, delete: () => { q.art = 'delete'; return api; },
      eq: (/** @type {string} */ k, /** @type {any} */ v) => { q.f.push((/** @type {any} */ z) => z[k] === v); return api; }, in: (/** @type {string} */ k, /** @type {any[]} */ v) => { q.f.push((/** @type {any} */ z) => v.includes(z[k])); return api; }, neq: (/** @type {string} */ k, /** @type {any} */ v) => { q.f.push((/** @type {any} */ z) => z[k] !== v); return api; },
      is: (/** @type {string} */ k, /** @type {any} */ v) => { q.f.push((/** @type {any} */ z) => (z[k] ?? null) === v); return api; }, gt: (/** @type {string} */ k, /** @type {any} */ v) => { q.f.push((/** @type {any} */ z) => z[k] > v); return api; },
      order: (/** @type {string} */ k, /** @type {any} */ o) => { q.sort = [k, o.ascending]; return api; }, limit: () => api,
      maybeSingle: () => { q.eins = true; return api; }, single: () => { q.eins = true; return api; },
      then: (/** @type {any} */ ok, /** @type {any} */ nein) => Promise.resolve().then(lauf).then(ok, nein),
    };
    return api;
  };
  return { t, dateien, from, schalter,
    rpc: async (/** @type {string} */ _n, /** @type {any} */ { p_zugang }) => { const z = t.ops_kunden_zugaenge.find((a) => a.id === p_zugang); if (++z.fehlversuche >= 5) { z.fehlversuche = 0; z.gesperrt_bis = new Date(uhr().getTime() + 9e5).toISOString(); } return { data: null, error: null }; },
    storage: { from: () => ({ upload: async (/** @type {string} */ p, /** @type {Buffer} */ b) => { dateien.set(p, b); return { error: null }; }, download: async (/** @type {string} */ p) => ({ data: dateien.has(p) ? new Blob([/** @type {any} */ (dateien.get(p))]) : null, error: null }), remove: async (/** @type {string[]} */ p) => { p.forEach((x) => dateien.delete(x)); } }) } };
}

async function aufbau() {
  const stand = { rolle: 'founder', mailFehler: false, mailAn: true, kontoAn: true, jetzt: new Date('2027-03-01T10:00:00Z') };
  const ops = fakeOps(() => stand.jetzt);
  /** @type {any[]} */ const mails = [];
  const A = randomUUID(), B = randomUUID(), hash = await hashePasswort('richtig-langes-passwort');
  ops.t.ops_customers = [A, B].map((id, i) => ({ id, display_name: `Praxis ${'AB'[i]}`, box_name: `box-${i}`, contact_email: `alt${i}@example.invalid`, staff_count: 2, notes: 'GEHEIM', special_notes: 'GEHEIM', lifecycle_stage: 'risiko', vertrag_uebergabe_am: '2027-02-10' }));
  ops.t.ops_customer_billing = [{ customer_id: A, paket: 'praxis', billing_cycle: 'monthly', sepa_mandate_ref: 'M-1', sepa_mandate_signed_at: '2027-02-01', iban_hint: 'DE00 1234 5678', notes: 'GEHEIM' }];
  ops.t.ops_kunden_zugaenge = [A, B].map((id, i) => ({ id: randomUUID(), customer_id: id, email: `${'ab'[i]}@example.invalid`, name: `Person ${'AB'[i]}`, status: 'aktiv', vertrag_frei: true, passwort_hash: hash, fehlversuche: 0, gesperrt_bis: null }));
  const mail = async (/** @type {any} */ m) => { if (stand.mailFehler) throw Object.assign(new Error(`SMTP ${m.an}`), { code: 'EAUTH' }); mails.push(m); return true; };
  const app = express();
  app.use('/api/kunden', createKundenRouter({ ops: () => ops, basisUrl: BASIS, mail, powGeheimnis: () => GEHEIM, mailAn: () => stand.mailAn, kontoAn: () => stand.kontoAn, lizenzLesen: async (n) => (n === 'box-0' ? '2028-02-10' : null), betreiberMail: 'intern@example.invalid', uhr: () => stand.jetzt }));
  app.use('/api/cockpit/kunden', createKundenBetreiberRouter({ ops: () => ops, basisUrl: BASIS, mail, uhr: () => stand.jetzt, rolle: (r) => (/** @type {any} */ q, /** @type {any} */ s, /** @type {any} */ n) => (r.includes(stand.rolle) ? ((q.cockpitUser = { id: 'm1', role: stand.rolle }), n()) : s.status(403).json({ error: 'COCKPIT_ROLE_FORBIDDEN' })) }));
  const server = app.listen(0, '127.0.0.1'); await new Promise((ok) => server.once('listening', ok));
  const port = /** @type {any} */ (server.address()).port;
  const ruf = async (/** @type {string} */ methode, /** @type {string} */ weg, /** @type {any} */ { body, cookie, kopf = {}, roh } = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}${weg}`, { method: methode, headers: { 'Content-Type': 'application/json', Origin: BASIS, 'Sec-Fetch-Site': 'same-origin', 'X-Praxura-Kunden': '1', ...(cookie ? { Cookie: cookie } : {}), ...kopf }, body: roh ?? (body ? JSON.stringify(body) : undefined) });
    const t = await r.text(); let json = null; try { json = JSON.parse(t); } catch { /* PDF */ }
    return { status: r.status, text: t, json, kopf: r.headers };
  };
  const login = async (/** @type {string} */ wer, pw = 'richtig-langes-passwort') => { const r = await ruf('POST', '/api/kunden/login', { body: { email: `${wer}@example.invalid`, passwort: pw } }); return { ...r, cookie: String(r.kopf.get('set-cookie') || '').split(';')[0] }; };
  return { ops, mails, A, B, stand, ruf, login, zu: () => server.close() };
}

test('Fristen: Beispiele von legal-de', () => {
  assert.equal(geldZurueckBis('2027-02-10'), '2027-04-12');
  assert.equal(naechstesEnde('2027-02-10', '2028-01-05'), '2028-02-10');
  assert.equal(naechstesEnde('2027-02-10', '2028-01-20'), '2028-02-29');
  assert.equal(naechstesEnde(null, '2028-01-20'), null);
  assert.deepEqual(berechneEnde({ art: 'geld_zurueck', uebergabe: '2027-02-10', eingang: '2027-04-13' }), { ok: false, code: 'FRIST_ABGELAUFEN' });
  assert.deepEqual(berechneEnde({ art: 'ordentlich_spaeter', uebergabe: '2027-02-10', eingang: '2028-03-01', wunsch: '2028-06-15' }), { ok: true, ende: '2028-06-30' });
});

test('Ablauf: Einladung → Passwort → Rechnung → Support → Kündigung; Fremde sehen nichts', async () => {
  const u = await aufbau();
  try {
    const neu = await u.ruf('POST', `/api/cockpit/kunden/${u.A}/zugaenge`, { body: { email: 'Neu@Example.invalid', name: '<img onerror=1>' } });
    assert.deepEqual([neu.status, neu.json.gesendet], [201, true]);
    const token = u.mails[0].aktion.href.split('#token=')[1];
    const setzen = () => u.ruf('POST', '/api/kunden/passwort-setzen', { body: { token, passwort: 'ganz-neues-passwort' } });
    assert.deepEqual((await Promise.all([setzen(), setzen()])).map((r) => r.status).sort(), [200, 400]);
    const a = (await u.login('neu', 'ganz-neues-passwort')).cookie, b = (await u.login('b')).cookie;

    const hoch = await u.ruf('POST', `/api/cockpit/kunden/${u.A}/rechnungen`, { body: { nummer: 'R-1', datum: '2027-02-10', betragCent: 100, pdf: PDF } });
    assert.equal(hoch.status, 201);
    assert.equal((await u.ruf('POST', `/api/cockpit/kunden/${u.A}/rechnungen`, { body: { nummer: 'R-2', datum: '2027-02-10', betragCent: 1, pdf: Buffer.from('<html>'.repeat(50)).toString('base64') } })).status, 400);
    assert.equal((await u.ruf('GET', '/api/kunden/rechnungen', { cookie: a })).json.rechnungen.length, 1);
    const pdf = await u.ruf('GET', `/api/kunden/rechnungen/${hoch.json.id}/pdf`, { cookie: a });
    assert.equal(pdf.status, 200); assert.match(String(pdf.kopf.get('content-disposition')), /^attachment/);

    const tk = await u.ruf('POST', '/api/kunden/tickets', { cookie: a, body: { betreff: 'Frage', nachricht: 'Hallo', customer_id: u.B } });
    assert.equal(tk.status, 201);
    assert.equal(u.ops.t.ops_tickets[0].customer_id, u.A, 'customer_id aus dem Body bleibt wirkungslos');
    u.ops.t.ops_ticket_messages.push({ id: 'x', ticket_id: tk.json.id, sender_type: 'staff', body: 'INTERN', is_internal_note: true, created_at: '2027' });
    u.ops.t.ops_tickets.push({ id: randomUUID(), customer_id: u.A, source: 'manual', subject: 'INTERN', created_at: '2027' });
    assert.doesNotMatch((await u.ruf('GET', `/api/kunden/tickets/${tk.json.id}`, { cookie: a })).text, /INTERN/);
    assert.doesNotMatch((await u.ruf('GET', '/api/kunden/tickets', { cookie: a })).text, /INTERN/);

    const leer = randomUUID();
    for (const [m, w] of [['GET', '/rechnungen/ID/pdf'], ['GET', '/dokumente/ID/pdf'], ['GET', '/tickets/ID'], ['POST', '/tickets/ID/nachrichten']]) {
      const id = w.includes('tickets') ? tk.json.id : hoch.json.id;
      const fremd = await u.ruf(m, `/api/kunden${w.replace('ID', id)}`, { cookie: b, ...(m === 'POST' ? { body: { nachricht: 'x' } } : {}) });
      const keins = await u.ruf(m, `/api/kunden${w.replace('ID', leer)}`, { cookie: b, ...(m === 'POST' ? { body: { nachricht: 'x' } } : {}) });
      assert.deepEqual([fremd.status, fremd.text], [404, keins.text], w);
    }
    assert.equal((await u.ruf('GET', '/api/kunden/rechnungen', { cookie: b })).json.rechnungen.length, 0);

    const k = await u.ruf('POST', '/api/kunden/kuendigung', { cookie: a, body: { art: 'geld_zurueck' } });
    assert.deepEqual([k.status, k.json.ende, k.json.bestaetigungGesendet], [201, '2027-03-01', true]);
    assert.equal(u.mails.filter((m) => /Kündigung/.test(m.betreff)).length, 2);
    assert.equal((await u.ruf('POST', '/api/kunden/kuendigung', { cookie: a, body: { art: 'geld_zurueck' } })).status, 409);
    assert.equal(u.ops.t.ops_kunden_kuendigungen.length, 1);
    assert.equal((await u.ruf('GET', '/api/kunden/ich', { cookie: b })).json.kuendigung, null);
  } finally { u.zu(); }
});

test('/ich liefert genau die erlaubten Felder, nichts Internes', async () => {
  const u = await aufbau();
  try {
    const r = await u.ruf('GET', '/api/kunden/ich', { cookie: (await u.login('a')).cookie });
    assert.deepEqual(Object.keys(r.json), ['person', 'praxis', 'vertrag', 'sepa', 'kuendigung']);
    assert.doesNotMatch(r.text, /GEHEIM|risiko|box-0/);
    assert.equal(r.json.sepa.ibanEnde, '5678'); assert.equal(r.json.vertrag.lizenzBis, '2028-02-10');
    assert.equal(r.kopf.get('cache-control'), 'no-store');
  } finally { u.zu(); }
});

test('Sitzung: ohne Cookie, abgelaufen, Leerlauf, gesperrt, nach Passwortwechsel → 401', async () => {
  const u = await aufbau();
  try {
    assert.equal((await u.ruf('GET', '/api/kunden/ich')).status, 401);
    const l = await u.login('a');
    assert.match(String(l.kopf.get('set-cookie')), new RegExp(`^${COOKIE}=.{43}; Path=/; Max-Age=43200; Secure; HttpOnly; SameSite=Strict$`));
    assert.ok(!JSON.stringify(u.ops.t.ops_kunden_sitzungen).includes(l.cookie.split('=')[1]), 'nur der Hash steht in der DB');
    const ich = async (/** @type {string} */ c) => (await u.ruf('GET', '/api/kunden/ich', { cookie: c })).status;
    u.stand.jetzt = new Date('2027-03-01T11:01:00Z'); assert.equal(await ich(l.cookie), 401);
    u.stand.jetzt = new Date('2027-03-01T10:00:00Z'); assert.equal(await ich(l.cookie), 200);
    await u.ruf('POST', `/api/cockpit/kunden/${u.A}/zugaenge/${u.ops.t.ops_kunden_zugaenge[0].id}/sperren`); assert.equal(await ich(l.cookie), 401);
    assert.equal((await u.login('a')).status, 401);
    const b = await u.login('b');
    assert.equal((await u.ruf('POST', '/api/kunden/passwort-aendern', { cookie: b.cookie, body: { alt: 'falsch', neu: 'noch-ein-neues-passwort' } })).status, 403);
    assert.equal((await u.ruf('POST', '/api/kunden/passwort-aendern', { cookie: b.cookie, body: { alt: 'richtig-langes-passwort', neu: 'noch-ein-neues-passwort' } })).status, 200);
    assert.equal(await ich(b.cookie), 401);
  } finally { u.zu(); }
});

test('Anmeldung: Sperre nach 5 Versuchen, alle Fehlerantworten gleich', async () => {
  const u = await aufbau();
  try {
    const falsch = await Promise.all(Array.from({ length: 20 }, () => u.login('a', 'falsch')));
    const unbekannt = await u.login('gibtsnicht'), gesperrt = await u.login('a');
    for (const r of [...falsch, unbekannt, gesperrt]) assert.deepEqual([r.status, r.text], [401, '{"error":"ANMELDUNG_FEHLGESCHLAGEN"}']);
  } finally { u.zu(); }
});

test('Herkunft: falscher Origin, fehlender Kopf → 403 ohne Eintrag', async () => {
  const u = await aufbau();
  try {
    const cookie = (await u.login('a')).cookie, body = { betreff: 'x', nachricht: 'y' };
    for (const kopf of [{ Origin: 'https://app.praxura.de' }, { Origin: 'https://praxis.box.praxura.de' }, { 'Sec-Fetch-Site': 'same-site' }, { 'X-Praxura-Kunden': '0' }]) assert.equal((await u.ruf('POST', '/api/kunden/tickets', { cookie, body, kopf })).status, 403);
    assert.equal(u.ops.t.ops_tickets, undefined);
  } finally { u.zu(); }
});

test('Patientendaten werden abgelehnt, auch im Kündigungsgrund', async () => {
  const u = await aufbau();
  try {
    const cookie = (await u.login('a')).cookie;
    for (const n of ['KVNR A123456789', 'geb. 01.02.1960']) assert.equal((await u.ruf('POST', '/api/kunden/tickets', { cookie, body: { betreff: 'x', nachricht: n } })).status, 422);
    assert.equal((await u.ruf('POST', '/api/kunden/kuendigung', { cookie, body: { art: 'ordentlich', grund: 'A123456789' } })).status, 422);
    assert.equal(u.ops.t.ops_tickets, undefined); assert.equal(u.ops.t.ops_kunden_kuendigungen, undefined);
  } finally { u.zu(); }
});

test('Log bleibt frei von Geheimnissen; Kündigung zählt auch bei Mailausfall', async () => {
  const u = await aufbau();
  /** @type {string[]} */ const log = []; const alt = console.error; console.error = (...a) => { log.push(a.join(' ')); };
  try {
    assert.equal((await u.ruf('POST', '/api/kunden/login', { roh: '{"email":"a@example.invalid","passwort":"SUPERGEHEIM' })).status, 400);
    u.stand.mailFehler = true;
    await u.ruf('POST', '/api/kunden/passwort-vergessen', { body: { email: 'a@example.invalid' } });
    const k = await u.ruf('POST', '/api/kunden/kuendigung', { cookie: (await u.login('b')).cookie, body: { art: 'ordentlich' } });
    assert.deepEqual([k.status, k.json.bestaetigungGesendet], [201, false]);
    await new Promise((ok) => setTimeout(ok, 30));
    assert.ok(log.length > 0); assert.doesNotMatch(log.join('\n'), /SUPERGEHEIM|example\.invalid|token/i);
  } finally { console.error = alt; u.zu(); }
});

test('Ops-Seite: andere Rollen kommen nicht hinein, fremde Kombination → 404', async () => {
  const u = await aufbau();
  try {
    u.stand.rolle = 'support'; assert.equal((await u.ruf('GET', `/api/cockpit/kunden/${u.A}`)).status, 403);
    u.stand.rolle = 'sales'; assert.equal((await u.ruf('GET', `/api/cockpit/kunden/${u.A}`)).status, 200);
    assert.equal((await u.ruf('POST', `/api/cockpit/kunden/${u.B}/zugaenge/${u.ops.t.ops_kunden_zugaenge[0].id}/sperren`)).status, 404);
  } finally { u.zu(); }
});

test('Ordner bleibt umziehbar: kein process.env, kein Produkt-Supabase', () => {
  const ordner = new URL('.', import.meta.url);
  for (const d of readdirSync(ordner).filter((n) => n.endsWith('.js') && !n.endsWith('.test.js'))) {
    const code = readFileSync(new URL(d, ordner), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.doesNotMatch(code, /process\.env|supabase-js/, d);
    for (const [, ziel] of code.matchAll(/from '([^']+)'/g)) assert.match(ziel, /^(express|node:crypto|\.\/[a-z]+\.js|\.\.\/lib\/(support-phi-sperre|anfrage-pow)\.js)$/, `${d}: ${ziel}`);
  }
});

test('Link von Hand: nur wenn die Mail nicht ging, nur mit Eintrag, einmal gültig', async () => {
  const u = await aufbau(); const alt = console.error; console.error = () => {};
  try {
    const person = u.ops.t.ops_kunden_zugaenge[0], weg = `/api/cockpit/kunden/${u.A}/zugaenge`;
    const gut = await u.ruf('POST', `${weg}/${person.id}/passwort-link`);
    assert.equal(gut.json.gesendet, true); assert.equal('link' in gut.json, false, 'ging die Mail raus, sieht Ops den Link nie');

    u.stand.mailFehler = true;
    const neu = await u.ruf('POST', weg, { body: { email: 'neu@example.invalid', name: 'Neu' } });
    assert.deepEqual([neu.status, neu.json.gesendet, neu.json.linkFuer, neu.json.linkStunden], [201, false, 'neu@example.invalid', 168]);
    assert.ok(u.ops.t.ops_kunden_log.some((l) => l.aktion === 'ops_link_gezeigt:m1' && l.zugang_id === neu.json.id));

    const vonHand = await u.ruf('POST', `${weg}/${person.id}/passwort-link`);
    assert.equal(vonHand.json.linkStunden, 24);
    assert.equal((await u.login('a')).status, 200, 'das alte Passwort gilt, bis das neue gesetzt ist');
    const token = vonHand.json.link.split('#token=')[1];
    const setzen = () => u.ruf('POST', '/api/kunden/passwort-setzen', { body: { token, passwort: 'ganz-neues-passwort' } });
    assert.deepEqual([(await setzen()).status, (await setzen()).status], [200, 400]);
    assert.equal((await u.login('a')).status, 401);
    assert.ok((await u.ruf('GET', `/api/cockpit/kunden/${u.A}`)).json.zugaenge.find((z) => z.id === person.id).passwort_at !== undefined);

    assert.equal((await u.ruf('POST', `${weg}/${neu.json.id}/passwort-link`)).status, 409, 'nur für aktive Zugänge');
    u.ops.schalter.logAus = true;
    assert.equal('link' in (await u.ruf('POST', `${weg}/${person.id}/passwort-link`)).json, false, 'ohne Eintrag kein Link');
    u.stand.rolle = 'sales';
    assert.equal((await u.ruf('POST', `${weg}/${person.id}/passwort-link`)).status, 403);
  } finally { console.error = alt; u.zu(); }
});

test('Teilstorno lässt die Rechnung offen, erst der volle Betrag storniert sie', async () => {
  const u = await aufbau();
  try {
    const weg = `/api/cockpit/kunden/${u.A}/rechnungen`, r = (/** @type {any} */ b) => u.ruf('POST', weg, { body: { datum: '2027-02-10', pdf: PDF, ...b } });
    const nr = (await r({ nummer: 'R-1', betragCent: 1000 })).json.id, status = () => u.ops.t.ops_kunden_rechnungen.find((x) => x.id === nr).status;
    assert.equal((await r({ nummer: 'S-1', betragCent: 400, art: 'storno', stornoZu: nr })).status, 201); assert.equal(status(), 'offen');
    assert.deepEqual([(await r({ nummer: 'S-2', betragCent: 601, art: 'storno', stornoZu: nr })).json.error, status()], ['STORNO_ZU_HOCH', 'offen']);
    assert.equal((await r({ nummer: 'S-3', betragCent: 600, art: 'storno', stornoZu: nr })).status, 201); assert.equal(status(), 'storniert');
  } finally { u.zu(); }
});

test('Passwort vergessen: ohne Mailversand kein neuer Link; Eingeladene kommen selbst weiter', async () => {
  const u = await aufbau();
  try {
    const bitte = (/** @type {string} */ email) => u.ruf('POST', '/api/kunden/passwort-vergessen', { body: { email } });
    u.stand.mailAn = false;
    assert.deepEqual([(await bitte('a@example.invalid')).text, (await bitte('gibt-es-nicht@example.invalid')).text], Array(2).fill('{"ok":true,"mailAus":true}'));
    await new Promise((ok) => setTimeout(ok, 30));
    assert.equal((u.ops.t.ops_kunden_tokens || []).length, 0, 'ein von Hand gesendeter Link bleibt gültig');
    u.stand.mailAn = true;
    u.ops.t.ops_kunden_zugaenge[0].status = 'eingeladen'; u.ops.t.ops_kunden_zugaenge[1].status = 'gesperrt';
    assert.equal((await bitte('a@example.invalid')).text, (await bitte('b@example.invalid')).text);
    await new Promise((ok) => setTimeout(ok, 30));
    assert.deepEqual(u.mails.map((m) => m.an), ['a@example.invalid']);
  } finally { u.zu(); }
});

test('Anfrage von der Website: Rechenaufgabe, Mailprüfung, Patientendaten nie in die Datenbank', async () => {
  const u = await aufbau();
  /** @type {any[]} */ const rufe = [];
  u.ops.rpc = async (/** @type {string} */ n, /** @type {any} */ a) => { rufe.push([n, a.p]); return /** @type {any} */ ({ data: 'neu', error: null }); };
  const loese = () => { const a = stelleAufgabe({ geheimnis: GEHEIM, max: 200, jetzt: u.stand.jetzt.getTime() }); let n = 0; while (createHash('sha256').update(a.salt + n).digest('hex') !== a.challenge) n++; return Buffer.from(JSON.stringify({ ...a, number: n })).toString('base64'); };
  const sende = async (/** @type {any} */ b, kopf = {}) => { const r = await u.ruf('POST', '/api/kunden/anfrage', { body: { art: 'kontakt', seite: 'kontakt', name: 'Eva Linde', email: 'eva@linde.de', pow: loese(), ...b }, kopf }); await new Promise((ok) => setTimeout(ok, 15)); return r; };
  try {
    assert.equal((await u.ruf('GET', '/api/kunden/aufgabe')).json.algorithm, 'SHA-256');
    assert.deepEqual((await sende({ nachricht: 'Hallo', fachbereich: 'Logopädie', gefunden: 'google', praxis: 'Linde\u202e\n<b>' }, { Referer: `${BASIS}/kontakt.html?utm_source=Google&utm_campaign=Herbst` })).json, { ok: true });
    const [name, p] = rufe[0];
    assert.equal(name, 'ops_anfrage_eingang');
    assert.deepEqual([p.email, p.fachbereich, p.kampagne, p.praxis, p.nachricht, p.gefunden_ueber], ['eva@linde.de', 'logopaedie', 'google / herbst', 'Linde <b>', 'Hallo', 'google']);
    assert.equal((await sende({ pow: '' })).json.error, 'POW_ERFORDERLICH');
    for (const email of ['x1,opfer@linde.de', '"a b"@linde.de', 'ohne-at']) assert.equal((await sende({ email })).status, 400);
    assert.equal((await sende({}, { Origin: 'https://fremd.example' })).status, 403);
    assert.deepEqual((await sende({ webseite: 'spam' })).json, { ok: true });
    assert.equal(rufe.length, 1, 'nichts davon erreicht die Datenbank');
    await sende({ nachricht: 'Frau Muster, geb. 01.02.1950, hat Schmerzen' });
    assert.deepEqual([rufe[1][1].nachricht, rufe[1][1].text_zurueckgehalten], [null, true]);
    await sende({ art: 'termin', termin: '2027-03-02T09:00:00Z' });
    assert.equal(rufe[2][1].termin_am, '2027-03-02T09:00:00.000Z');
  } finally { u.zu(); }
  assert.equal(netzMail('A.B+c@Praxis-Linde.DE'), 'a.b+c@praxis-linde.de');
  assert.equal(kampagneAus('https://fremd.example/?utm_source=x', BASIS), null);
  assert.equal(kampagneAus(`${BASIS}/`, BASIS), null);
});

/** Die Funktionen aus ops/schema-konto.sql im Speicher (gegen die echte Datenbank am 25.12.2026 mit Rollback geprüft). @param {any} u */
function kontoDb(u) {
  /** @type {any[]} */ const reg = (u.ops.t.ops_kunden_registrierungen = []);
  const alt = u.ops.rpc, jetzt = () => u.stand.jetzt.toISOString();
  u.ops.rpc = async (/** @type {string} */ n, /** @type {any} */ a) => {
    const ok = (/** @type {any} */ data) => ({ data, error: null }), z = u.ops.t.ops_kunden_zugaenge;
    if (n === 'ops_konto_beginnen') {
      if (reg.filter((r) => r.email === a.p.email).length >= 2 || z.some((/** @type {any} */ x) => x.email === a.p.email)) return ok(null);
      const r = { id: randomUUID(), versuche: 0, passwort_hash: null, ...a.p }; reg.push(r); return ok(r.id);
    }
    const r = reg.find((x) => x.token_hash === a.p_token_hash && x.gueltig_bis > jetzt() && x.passwort_hash);
    if (n === 'ops_konto_versuch') return ok(r && r.versuche < 5 ? (r.versuche++, r.passwort_hash) : null);
    if (n === 'ops_konto_bestaetigen') {
      if (!r || z.some((/** @type {any} */ x) => x.email === r.email)) return ok(null);
      const neu = { id: randomUUID(), customer_id: u.A, email: r.email, name: r.name, passwort_hash: r.passwort_hash, status: 'aktiv', vertrag_frei: false, selbst_registriert_at: jetzt(), fragen_at: null, fehlversuche: 0, gesperrt_bis: null };
      z.push(neu); r.gueltig_bis = jetzt(); return ok(neu.id);
    }
    if (n === 'ops_konto_fragen') { u.fragen = a.p; z.find((/** @type {any} */ x) => x.id === a.p_zugang).fragen_at = jetzt(); return ok(null); }
    return alt(n, a);
  };
  const loese = () => { const a = stelleAufgabe({ geheimnis: GEHEIM, max: 200, jetzt: u.stand.jetzt.getTime() }); let n = 0; while (createHash('sha256').update(a.salt + n).digest('hex') !== a.challenge) n++; return Buffer.from(JSON.stringify({ ...a, number: n })).toString('base64'); };
  const anlegen = async (/** @type {any} */ b = {}, kopf = {}) => { const r = await u.ruf('POST', '/api/kunden/konto', { kopf, body: { name: 'Eva Linde', praxis: 'Podologie Linde', email: 'eva@linde.de', passwort: 'ein-langes-passwort', unternehmer: true, pow: loese(), ...b } }); await new Promise((ok) => setTimeout(ok, 400)); for (let i = 0; i < 60 && r.status === 200 && !u.mails.length; i++) await new Promise((ok) => setTimeout(ok, 50)); /* Passwort-Hash dauert unter Last länger */ return r; };
  const token = (i = u.mails.length - 1) => u.mails[i].aktion.href.split('#bestaetigen=')[1];
  const bestaetige = (/** @type {string} */ t, passwort = 'ein-langes-passwort') => u.ruf('POST', '/api/kunden/konto-bestaetigen', { body: { token: t, passwort } });
  return { reg, anlegen, token, bestaetige };
}

test('Kostenloses Konto: erst Link UND Passwort öffnen es, danach sieht es keinen Vertrag', async () => {
  const u = await aufbau(), k = kontoDb(u);
  try {
    assert.deepEqual((await k.anlegen({}, { Referer: `${BASIS}/kundenbereich?utm_source=linkedin` })).json, { ok: true });
    assert.equal(k.reg[0].kampagne, 'linkedin');
    assert.deepEqual([u.mails.length, u.mails[0].an, u.mails[0].betreff], [1, 'eva@linde.de', 'Bitte bestätigen Sie Ihre E-Mail-Adresse']);
    assert.doesNotMatch(JSON.stringify(u.mails[0]), /Eva|Podologie/, 'die Adresse kann jemand anderem gehören');
    assert.ok(!JSON.stringify(k.reg).includes(k.token()) && !JSON.stringify(k.reg).includes('ein-langes'), 'nur Hashes in der Datenbank');
    assert.equal(u.ops.t.ops_kunden_zugaenge.length, 2, 'vor der Bestätigung gibt es keinen Zugang');
    assert.equal((await u.ruf('POST', '/api/kunden/login', { body: { email: 'eva@linde.de', passwort: 'ein-langes-passwort' } })).status, 401);

    const falsch = await k.bestaetige(k.token(), 'fremdes-passwort-123');
    assert.deepEqual([falsch.status, falsch.json.error, u.ops.t.ops_kunden_zugaenge.length], [403, 'PASSWORT_FALSCH', 2]);
    const gut = await k.bestaetige(k.token());
    assert.equal(gut.status, 200);
    assert.equal((await k.bestaetige(k.token())).status, 400, 'der Link gilt nur einmal');
    const cookie = String(gut.kopf.get('set-cookie')).split(';')[0];

    u.ops.t.ops_kunden_rechnungen = [{ id: randomUUID(), customer_id: u.A, rechnungs_nr: 'R-9', storage_path: `${u.A}/x.pdf`, ausgeblendet_am: null }];
    const fremdesTicket = { id: randomUUID(), customer_id: u.A, source: 'portal', contact_email: 'a@example.invalid', subject: 'FREMD', status: 'neu', created_at: '2027' };
    u.ops.t.ops_tickets = [fremdesTicket];
    const wege = [['GET', '/ich'], ['PATCH', '/kontakt'], ['GET', '/rechnungen'], ['GET', `/rechnungen/${u.ops.t.ops_kunden_rechnungen[0].id}/pdf`], ['GET', '/dokumente'], ['GET', `/dokumente/${randomUUID()}/pdf`], ['GET', '/tickets'], ['GET', `/tickets/${fremdesTicket.id}`], ['POST', '/tickets'], ['POST', `/tickets/${fremdesTicket.id}/nachrichten`], ['POST', '/kuendigung']];
    for (const [m, w] of wege) assert.deepEqual([(await u.ruf(m, `/api/kunden${w}`, { cookie, ...(m === 'GET' ? {} : { body: { art: 'ordentlich', betreff: 'x', nachricht: 'y', ort: 'Köln' } }) })).text], ['{"error":"KEIN_VERTRAG"}'], w);
    assert.equal(u.ops.t.ops_kunden_kuendigungen, undefined);
    assert.deepEqual((await u.ruf('GET', '/api/kunden/sitzung', { cookie })).json, { person: { name: 'Eva Linde', email: 'eva@linde.de' }, vertragFrei: false, fragenOffen: true });

    assert.deepEqual((await u.ruf('POST', '/api/kunden/fragen', { cookie, body: { fachbereich: 'podologie', personen: '6-10', software: 'Papier', telefon: '0221 / 12 <b>' } })).json, { ok: true });
    assert.deepEqual(u.fragen, { fachbereich: 'podologie', personen: null, software: 'Papier', telefon: '0221 / 12', text: 'Personen: 6 bis 10\nBisheriges Programm: Papier\nTelefon: 0221 / 12' });
    assert.equal((await u.ruf('GET', '/api/kunden/sitzung', { cookie })).json.fragenOffen, false);

    // Freigabe: nur Gründer; fremde Tickets derselben Praxis bleiben auch danach zu.
    const zid = u.ops.t.ops_kunden_zugaenge[2].id, weg = `/api/cockpit/kunden/${u.A}/zugaenge`;
    assert.equal((await u.ruf('POST', weg, { body: { email: 'eva@linde.de', name: 'Eva' } })).json.error, 'SCHON_ZUGANG');
    u.stand.rolle = 'sales'; assert.equal((await u.ruf('POST', `${weg}/${zid}/vertrag-freigeben`)).status, 403);
    assert.equal((await u.ruf('POST', weg, { body: { email: 'vom-vertrieb@linde.de', name: 'V' } })).status, 201);
    assert.equal(u.ops.t.ops_kunden_zugaenge[3].vertrag_frei, false, 'Einladung vom Vertrieb gibt den Vertrag nicht frei');
    u.stand.rolle = 'founder'; assert.equal((await u.ruf('POST', `${weg}/${zid}/vertrag-freigeben`)).status, 200);
    assert.equal((await u.ruf('GET', '/api/kunden/rechnungen', { cookie })).json.rechnungen.length, 1);
    assert.equal((await u.ruf('GET', `/api/kunden/tickets/${fremdesTicket.id}`, { cookie })).status, 404);
    assert.doesNotMatch((await u.ruf('GET', '/api/kunden/tickets', { cookie })).text, /FREMD/);
    await u.ruf('POST', `${weg}/${zid}/vertrag-zuruecknehmen`); assert.equal((await u.ruf('GET', '/api/kunden/ich', { cookie })).status, 403);
  } finally { u.zu(); }
});

test('Kostenloses Konto: gleiche Antwort für bekannte Adressen, höchstens zwei Mails, fünf Versuche, Schalter', async () => {
  const u = await aufbau(), k = kontoDb(u);
  u.ops.t.ops_kunden_zugaenge[0].email = 'da@linde.de';
  try {
    const neu = await k.anlegen(), bekannt = await k.anlegen({ email: 'da@linde.de' });
    assert.deepEqual([neu.status, neu.text], [bekannt.status, bekannt.text]);
    assert.equal(u.mails.length, 1);
    await k.anlegen(); await k.anlegen(); assert.equal(u.mails.length, 2, 'die dritte Mail an dieselbe Adresse geht nicht raus');
    for (const b of [{ email: 'x1,opfer@linde.de' }, { passwort: 'kurz' }, { unternehmer: false }, { praxis: '' }, { pow: '' }]) assert.equal((await k.anlegen(b)).status, 400, JSON.stringify(b));
    assert.equal((await k.anlegen({}, { Origin: 'https://fremd.example' })).status, 403);
    assert.deepEqual([(await k.anlegen({ webseite: 'spam', email: 'spam@linde.de' })).status, k.reg.length, u.mails.length], [200, 2, 2]);
    for (let i = 0; i < 5; i++) assert.equal((await k.bestaetige(k.token(0), 'geraten-geraten')).status, 403);
    assert.equal((await k.bestaetige(k.token(0))).status, 400, 'nach fünf Versuchen hilft auch das richtige Passwort nicht');
    u.stand.jetzt = new Date('2027-03-02T10:00:01Z');
    assert.equal((await k.bestaetige(k.token(1))).status, 400, 'nach 24 Stunden abgelaufen');
    assert.equal((await u.ruf('GET', '/api/kunden/konto')).json.offen, true);
    u.stand.mailAn = false; assert.equal((await u.ruf('GET', '/api/kunden/konto')).json.offen, false, 'ohne Mailversand kein Konto');
    u.stand.mailAn = true; u.stand.kontoAn = false;
    assert.deepEqual([(await u.ruf('GET', '/api/kunden/konto')).json.offen, (await k.anlegen({ email: 'neu@linde.de' })).status], [false, 404]);
  } finally { u.zu(); }
});
