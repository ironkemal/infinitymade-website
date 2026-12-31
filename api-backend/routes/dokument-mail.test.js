// Therapiebericht-Versand: Eingabeprüfung und die Regel „echter Versand nur Box + SMTP".
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';
const { pruefeEingabe, versandMoeglich, entscheideFaxVersand, abrechnungRechtFuerRechnung, createDokumentMailRouter } = await import('./dokument-mail.js');

const RX = '11111111-2222-3333-4444-555555555555';

test('versandMoeglich: nur Box mit SMTP — nie SaaS (Gesundheitsdaten nicht über unseren Absender)', () => {
  assert.equal(versandMoeglich({ SMTP_HOST: 'smtp.praxis.de' }, true), true);
  assert.equal(versandMoeglich({}, true), false);
  assert.equal(versandMoeglich({ SMTP_HOST: 'smtp.praxura.de' }, false), false);
});

test('pruefeEingabe: Aktion und Verordnung Pflicht', () => {
  assert.ok(pruefeEingabe({}).fehler);
  assert.ok(pruefeEingabe({ aktion: 'senden', prescription_id: RX }).fehler);
  assert.ok(pruefeEingabe({ aktion: 'mail', prescription_id: 'x' }).fehler);
  assert.equal(pruefeEingabe({ aktion: 'fax', prescription_id: RX }).werte.aktion, 'fax');
});

test('pruefeEingabe: unbekannte Codes fallen weg, Text wird gekürzt, Mailadresse geprüft', () => {
  const w = pruefeEingabe({ aktion: 'druck', prescription_id: RX, art: 'quatsch', empfehlung_code: 'x', verlauf: 'a'.repeat(5000) }).werte;
  assert.equal(w.art, 'zwischenbericht');
  assert.equal(w.empfehlung_code, null);
  assert.equal(w.verlauf.length, 4000);
  assert.ok(pruefeEingabe({ aktion: 'mail', prescription_id: RX, an_email: 'a@b' }).fehler);
  assert.ok(pruefeEingabe({ aktion: 'mail', prescription_id: RX, an_email: 'x@y.de\nBcc: z@q.de' }).fehler);
  assert.equal(pruefeEingabe({ aktion: 'mail', prescription_id: RX, an_email: ' arzt@praxis.de ' }).werte.an_email, 'arzt@praxis.de');
});

test('entscheideFaxVersand: SaaS, kein SMTP, kein Muster, keine Faxnummer, erfolgreicher Versand', () => {
  const muster = '{nummer}@fax.provider.de';
  const nummer = '0221 123456';
  const smtp = 'smtp.praxis.de';

  // 1. SaaS (kutu = false) -> immer SAAS, egal ob SMTP vorhanden
  assert.deepEqual(entscheideFaxVersand({ kutu: false, smtp, muster, nummer }), { senden: false, code: 'SAAS' });

  // 2. Box ohne SMTP -> KEIN_SMTP
  assert.deepEqual(entscheideFaxVersand({ kutu: true, smtp: null, muster, nummer }), { senden: false, code: 'KEIN_SMTP' });
  assert.deepEqual(entscheideFaxVersand({ kutu: true, smtp: '', muster, nummer }), { senden: false, code: 'KEIN_SMTP' });

  // 3. Box mit SMTP, aber kein Muster -> KEIN_MUSTER
  assert.deepEqual(entscheideFaxVersand({ kutu: true, smtp, muster: null, nummer }), { senden: false, code: 'KEIN_MUSTER' });
  assert.deepEqual(entscheideFaxVersand({ kutu: true, smtp, muster: '', nummer }), { senden: false, code: 'KEIN_MUSTER' });
  assert.deepEqual(entscheideFaxVersand({ kutu: true, smtp, muster: 'ungueltiges-muster', nummer }), { senden: false, code: 'KEIN_MUSTER' });

  // 4. Box mit SMTP, Muster gültig, aber keine Faxnummer / ungültige Faxnummer -> KEINE_FAXNUMMER
  assert.deepEqual(entscheideFaxVersand({ kutu: true, smtp, muster, nummer: null }), { senden: false, code: 'KEINE_FAXNUMMER' });
  assert.deepEqual(entscheideFaxVersand({ kutu: true, smtp, muster, nummer: '' }), { senden: false, code: 'KEINE_FAXNUMMER' });
  assert.deepEqual(entscheideFaxVersand({ kutu: true, smtp, muster, nummer: '123' }), { senden: false, code: 'KEINE_FAXNUMMER' }); // zu kurz (<6)

  // 5. Box mit SMTP, Muster und Nummer gültig -> senden: true mit berechneter Adresse
  assert.deepEqual(entscheideFaxVersand({ kutu: true, smtp, muster, nummer }), {
    senden: true,
    adresse: '0221123456@fax.provider.de',
  });

  // 6. Führendes + wird zu 00 normalisiert
  assert.deepEqual(entscheideFaxVersand({ kutu: true, smtp, muster, nummer: '+49 221 123456' }), {
    senden: true,
    adresse: '0049221123456@fax.provider.de',
  });

  // 7. Injektion in Faxnummer wird unschädlich gemacht (nur Ziffern bleiben)
  assert.deepEqual(entscheideFaxVersand({ kutu: true, smtp, muster, nummer: '0221 123\r\nBcc: evil@test.de' }), {
    senden: true,
    adresse: '0221123@fax.provider.de',
  });
});

test('Rechnung per Mail: Inhaber ja; Mitarbeiter nur mit Modulrecht abrechnung der Praxis (fail closed)', async () => {
  const inv = { owner_id: 'o1', business_id: 'b1' };
  const owner = { userId: 'o1', role: 'owner' }; const emp = { userId: 'e1', role: 'employee' };
  const mit = (/** @type {string} */ module, has_access = true) => async () => ({ data: [{ module, has_access }, { module: 'calendar', has_access: true }], error: null });
  let aufrufe = 0; const zaehle = (/** @type {any} */ f) => async (/** @type {any[]} */ ...a) => { aufrufe += 1; return f(...a); };
  assert.equal(await abrechnungRechtFuerRechnung(owner, inv, null, zaehle(mit('abrechnung'))), true, 'Inhaber ohne Rechteabfrage');
  assert.equal(aufrufe, 0, 'Inhaber braucht keine Abfrage');
  assert.equal(await abrechnungRechtFuerRechnung(emp, inv, 'tok', mit('abrechnung')), true, 'Mitarbeiter mit Recht');
  assert.equal(await abrechnungRechtFuerRechnung(emp, inv, 'tok', mit('abrechnung', false)), false, 'Recht ausdrücklich verweigert');
  assert.equal(await abrechnungRechtFuerRechnung(emp, inv, 'tok', mit('calendar')), false, 'anderes Modul zählt nicht');
  assert.equal(await abrechnungRechtFuerRechnung(emp, inv, null, mit('abrechnung')), false, 'ohne Token');
  assert.equal(await abrechnungRechtFuerRechnung(emp, { owner_id: 'o1', business_id: null }, 'tok', mit('abrechnung')), false, 'Rechnung ohne Praxis');
  assert.equal(await abrechnungRechtFuerRechnung(emp, inv, 'tok', async () => ({ data: null, error: { code: 'x' } })), false, 'Abfragefehler');
  assert.equal(await abrechnungRechtFuerRechnung(emp, inv, 'tok', async () => { throw new Error('netz'); }), false, 'Ausnahme');
  assert.equal(await abrechnungRechtFuerRechnung({ userId: 'o2', role: 'owner' }, inv, 'tok', mit('abrechnung')), false, 'fremder Inhaber ohne Mitarbeiter-Rolle');
  assert.equal(await abrechnungRechtFuerRechnung(undefined, inv, 'tok', mit('abrechnung')), false, 'ohne Auth');
});


/** @param {{ befundFehler?: boolean, env?: any, kutu?: boolean, sendMailImpl?: (...a: any[]) => Promise<any>, gmailImpl?: (...a: any[]) => Promise<any>, inv?: any, rpc?: (name: string, a: any) => any }} [opts] */
function berichtFixture(opts = {}) {
  const { befundFehler = false, env = {}, kutu = false, sendMailImpl = async () => ({}), gmailImpl } = opts;
  /** @type {any[]} */ const berichteInserts = [];
  /** @type {any[]} */ const rxUpdates = [];
  let closed = 0;
  const supabase = {
    from(/** @type {string} */ t) {
      /** @type {any} */ let upd = null;
      /** @type {any} */ let ins = null;
      /** @type {any} */
      const b = {
        select: () => b, eq: () => b, is: () => b, order: () => b,
        insert: (/** @type {any} */ row) => { ins = row; berichteInserts.push({ table: t, row }); return b; },
        update: (/** @type {any} */ patch) => { upd = patch; if (t === 'prescriptions') rxUpdates.push(patch); return b; },
        single: async () => {
          if (ins) return { data: { id: 'tb-1' }, error: null };
          if (t === 'profiles') return { data: { id: 'owner-1', b2b_from_email: 'praxis@example.invalid' }, error: null };
          return { data: null, error: null };
        },
        maybeSingle: async () => {
          if (t === 'prescriptions') return { data: { id: RX, owner_id: 'owner-1', business_id: null, patient_id: 'lead-1', arzt_id: 'arzt-1', patient_name: 'Erika Muster', therapie_bereich: 'podo', ausstellungsdatum: '2026-11-01', diagnosegruppe: 'DFa', icd10: 'E11.74', heilmittel: '78010', anzahl_einheiten: 6 }, error: null };
          if (t === 'profiles') return { data: { id: 'owner-1', business_name: 'Testpraxis', email: 'praxis@example.invalid', phone: '030 123', fax_mail_muster: null }, error: null };
          if (t === 'leads') return { data: { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1980-01-01', email: 'pat@example.invalid' }, error: null };
          if (t === 'aerzte') return { data: { arzt_name: 'Dr. Test', email: 'arzt@example.invalid', fax: '030 999999', telefon: '030 888888' }, error: null };
          if (t === 'invoices') return { data: { id: RX, owner_id: 'owner-1', patient_id: 'lead-1', status: 'issued', invoice_number: 'RE-1', total_amount: 45, ...opts.inv }, error: null };
          if (t === 'praxis_mailversand') return { data: null, error: null };
          return { data: null, error: null };
        },
        then: (/** @type {any} */ res, /** @type {any} */ rej) => Promise.resolve(befundFehler && t === 'pat_fussbefund' ? { data: null, error: { code: '57014' } } : { data: upd ? [] : [], error: null }).then(res, rej),
      };
      return b;
    },
    rpc: async (/** @type {string} */ name, /** @type {any} */ a) => opts.rpc?.(name, a) || (name === 'get_gmail_token' ? { data: 'synthetic-token', error: null } : { data: null, error: null }),
  };
  const router = createDokumentMailRouter({
    supabase,
    env: { MAIL_SEND_TIMEOUT_MS: '80', ...env },
    kutu: () => kutu,
    transportFabrik: () => ({
      sendMail: (/** @type {any} */ m) => sendMailImpl(m),
      close: () => { closed++; },
    }),
    gmail: gmailImpl ? {
      newOAuthClient: () => ({ setCredentials() {}, refreshAccessToken: async () => ({ credentials: { access_token: 'tok' } }) }),
      fetchWithTimeout: gmailImpl,
    } : null,
  });
  /** @param {string} pfad @param {any} body */
  const post = async (pfad, body) => {
    const layer = (/** @type {any} */ (router)).stack.find((/** @type {any} */ l) => l.route?.path === pfad && l.route?.methods?.post);
    assert.ok(layer, `Route ${pfad} nicht gefunden`);
    const handler = layer.route.stack.at(-1).handle;
    const res = { code: 200, body: /** @type {any} */ (null), status(/** @type {number} */ c) { this.code = c; return this; }, json(/** @type {any} */ b) { this.body = b; return this; } };
    await handler({ auth: { tenantId: 'owner-1', userId: 'owner-1', role: 'owner' }, headers: {}, body }, res);
    return res;
  };
  return { post, berichteInserts, rxUpdates, getClosed: () => closed };
}

test('A2 Therapiebericht: ohne Versand (SaaS/Box ohne SMTP) KEINE unveraenderliche DB-Zeile und kein erledigt', async () => {
  const f = berichtFixture({ env: {}, kutu: false });
  const r = await f.post('/dokument/therapiebericht', { aktion: 'mail', prescription_id: RX, verlauf: 'gut' });
  assert.equal(r.code, 200);
  assert.equal(r.body.gesendet, false);
  assert.equal(r.body.mail_status, 'nicht_eingerichtet');
  assert.equal(r.body.bericht_id, null);
  assert.ok(r.body.passwort && r.body.pdf_base64);
  assert.equal(f.berichteInserts.length, 0, 'ohne Versand darf keine therapieberichte-Zeile entstehen');
  assert.equal(f.rxUpdates.length, 0, 'ohne Versand darf bericht_status nicht auf erledigt gehen');

  // Fax ohne Versand genauso
  const fx = berichtFixture({ env: {}, kutu: false });
  const rFx = await fx.post('/dokument/therapiebericht', { aktion: 'fax', prescription_id: RX, verlauf: 'gut' });
  assert.equal(rFx.code, 200);
  assert.equal(rFx.body.gesendet, false);
  assert.equal(rFx.body.mail_status, 'nicht_eingerichtet');
  assert.equal(rFx.body.bericht_id, null);
  assert.equal(fx.berichteInserts.length, 0);
  assert.equal(fx.rxUpdates.length, 0);
});

test('A2 Therapiebericht: explizites manuell_vermerken schreibt Zeile mit verschluesselt=true bei mail', async () => {
  const f = berichtFixture({ env: {}, kutu: false });
  const r = await f.post('/dokument/therapiebericht', { aktion: 'mail', prescription_id: RX, verlauf: 'gut', manuell_vermerken: true });
  assert.equal(r.code, 200);
  assert.equal(r.body.bericht_id, 'tb-1');
  assert.equal(r.body.vermerkt, true);
  assert.equal(f.berichteInserts.length, 1);
  assert.equal(f.berichteInserts[0].row.verschluesselt, true, 'Passwort-Checkbox im Archiv bleibt erhalten');
  assert.equal(f.berichteInserts[0].row.versand_weg, 'mail');
  assert.equal(f.rxUpdates.length, 1);
});

test('A2 Therapiebericht: Drucken legt Zeile weiter direkt an; SMTP-Erfolg liefert mail_status="angenommen"; Timeout liefert 502 unklar ohne DB-Zeile', async () => {
  const d = berichtFixture({ env: {}, kutu: false });
  const rD = await d.post('/dokument/therapiebericht', { aktion: 'druck', prescription_id: RX, verlauf: 'gut' });
  assert.equal(rD.code, 200);
  assert.equal(rD.body.bericht_id, 'tb-1');
  assert.equal(d.berichteInserts.length, 1);
  assert.equal(d.berichteInserts[0].row.verschluesselt, false);

  const ok = berichtFixture({ env: { SMTP_HOST: '127.0.0.1' }, kutu: true });
  const rOk = await ok.post('/dokument/therapiebericht', { aktion: 'mail', prescription_id: RX, verlauf: 'gut' });
  assert.equal(rOk.code, 200);
  assert.equal(rOk.body.gesendet, true);
  assert.equal(rOk.body.mail_status, 'angenommen');
  assert.equal(ok.berichteInserts.length, 1);
  assert.equal(ok.getClosed(), 1);

  const hang = berichtFixture({ env: { SMTP_HOST: '127.0.0.1' }, kutu: true, sendMailImpl: () => new Promise(() => {}) });
  const rHang = await hang.post('/dokument/therapiebericht', { aktion: 'mail', prescription_id: RX, verlauf: 'gut' });
  assert.equal(rHang.code, 502);
  assert.equal(rHang.body.code, 'VERSAND_UNKLAR');
  assert.equal(rHang.body.mail_status, 'unklar');
  assert.ok(rHang.body.passwort && rHang.body.pdf_base64, 'Einmal-Passwort darf bei unklarem Versand nicht verloren gehen');
  assert.equal(hang.berichteInserts.length, 0, 'bei unklarem Versand keine festgeschriebene Zeile');
  assert.equal(hang.rxUpdates.length, 0);
  assert.equal(hang.getClosed(), 1);
});

test('A2 Rechnung-Mail: mail_status gesetzt, SMTP-Timeout und Gmail AbortError (code=20) liefern 502 VERSAND_UNKLAR mit PDF + Passwort', async () => {
  const ok = berichtFixture({ env: { SMTP_HOST: '127.0.0.1' }, kutu: true });
  const rOk = await ok.post('/dokument/rechnung', { aktion: 'mail', invoice_id: RX });
  assert.equal(rOk.code, 200);
  assert.equal(rOk.body.gesendet, true);
  assert.equal(rOk.body.mail_status, 'angenommen');
  assert.equal(ok.getClosed(), 1);

  const hang = berichtFixture({ env: { SMTP_HOST: '127.0.0.1' }, kutu: true, sendMailImpl: () => new Promise(() => {}) });
  const rHang = await hang.post('/dokument/rechnung', { aktion: 'mail', invoice_id: RX });
  assert.equal(rHang.code, 502);
  assert.equal(rHang.body.code, 'VERSAND_UNKLAR');
  assert.equal(rHang.body.mail_status, 'unklar');
  assert.ok(rHang.body.passwort && rHang.body.pdf_base64);
  assert.equal(hang.getClosed(), 1);

  // Gmail AbortError (DOMException mit code === 20) muss als VERSAND_UNKLAR / 'unklar' klassifiziert werden!
  const gmailAbort = berichtFixture({
    env: {}, kutu: false,
    gmailImpl: async () => { throw new DOMException('The operation was aborted', 'AbortError'); },
  });
  const rGm = await gmailAbort.post('/dokument/rechnung', { aktion: 'mail', invoice_id: RX });
  assert.equal(rGm.code, 502);
  assert.equal(rGm.body.code, 'VERSAND_UNKLAR');
  assert.equal(rGm.body.mail_status, 'unklar');
  assert.equal(rGm.body.mail_fehler_code, 'AbortError');
  assert.ok(rGm.body.passwort && rGm.body.pdf_base64);
});

test('Rechnung an Dritte (0211): nur mit Freigabe der Datenbank, an die eigene Adresse, Abweichung bestätigt', async () => {
  const snap = { v: 1, art: 'dritter', typ: 'firma', name: 'Muster GmbH', strasse: 'Werkstr. 1', plzOrt: '53721 Siegburg', behandelt: 'Erika Muster', leistung: 'Podologische Behandlung', email: 'buchhaltung@example.invalid', bezug: [] };
  /** @type {any} */ let antwort = { data: null, error: null };
  /** @type {any[]} */ const gesendet = [];
  /** @type {any[]} */ const geprueft = [];
  const bau = (/** @type {any} */ mehr = {}) => berichtFixture({ env: { SMTP_HOST: '127.0.0.1' }, kutu: true, sendMailImpl: async (m) => { gesendet.push(m); return {}; },
    inv: { invoice_type: 'privat', empfaenger_snapshot: { ...snap, ...mehr } }, rpc: (name, a) => (name === 'rechnung_dritter_fehler' ? (geprueft.push(a), antwort) : null) });
  const mail = (/** @type {any} */ x = {}, /** @type {any} */ mehr = {}) => bau(mehr).post('/dokument/rechnung', { aktion: 'mail', invoice_id: RX, ...x });

  assert.equal((await mail()).code, 200);
  assert.equal(gesendet[0].to, 'buchhaltung@example.invalid');
  assert.doesNotMatch(gesendet[0].subject + gesendet[0].text + gesendet[0].attachments[0].filename, /Erika|Muster|Podolog/);
  assert.deepEqual([geprueft[0].p_lead_id, geprueft[0].p_entwurf, geprueft[0].p_snap.name], ['lead-1', false, 'Muster GmbH']);

  assert.equal((await mail({ an_email: 'andere@example.invalid' })).body.code, 'ADRESSE_BESTAETIGEN');
  assert.equal((await mail({ an_email: 'andere@example.invalid', an_bestaetigt: true })).body.empfaenger, 'andere@example.invalid');
  // Ohne eigene Adresse nie an den Patienten ausweichen
  assert.equal((await mail({}, { email: null })).body.code, 'KEINE_EMAIL');

  const vorher = gesendet.length;
  antwort = { data: 'EINWILLIGUNG_FEHLT', error: null };
  for (const aktion of ['mail', 'vorschau']) {
    const r = await mail({ aktion });
    assert.equal(r.code, 409); assert.equal(r.body.code, 'EMPFAENGER_GESPERRT'); assert.equal(r.body.pdf_base64, undefined);
  }
  antwort = { data: null, error: { code: '57014' } };
  assert.equal((await mail()).code, 500, 'Prüfung nicht möglich heißt nein');
  assert.equal(gesendet.length, vorher);
});

test('Therapiebericht: Befund nicht ladbar → 503 mit klarer Meldung, kein Vermerk', async () => {
  const f = berichtFixture({ befundFehler: true });
  const r = await f.post('/dokument/therapiebericht', { aktion: 'vorschau', prescription_id: RX });
  assert.equal(r.code, 503);
  assert.match(r.body.error, /Befund konnte nicht geladen werden/);
  assert.equal(r.body.code, 'BEFUND_LADEFEHLER');
  assert.equal(f.berichteInserts.length, 0);
});
