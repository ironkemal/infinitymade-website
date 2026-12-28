// Berichte der Logopädie (v:2) über die Route: Rechte, Mandant, Ladefehler, Doppelklick, Empfänger. Alles mit Attrappen, kein Versand.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';
const { createDokumentMailRouter } = await import('./dokument-mail.js');

const RX = '11111111-2222-3333-4444-555555555555';
const K = '99999999-2222-4333-8444-555555555555';
const OWNER = { tenantId: 'owner-1', userId: 'owner-1', role: 'owner' };
const EMP = { tenantId: 'owner-1', userId: 'emp-1', role: 'employee' };
const mitRecht = (/** @type {string} */ modul) => async () => ({ data: [{ module: modul, has_access: true }], error: null });

/** @param {{ sitzungen?: any[], rx?: any, auth?: any, rechte?: any, fehler?: string, kutu?: boolean, sendMail?: any, bericht?: any }} [o] */
function aufbau({ sitzungen = [{ status: 'done', done_at: '2026-11-05T09:00:00Z', heilmittel_index: 0 }], rx = {}, auth = OWNER, rechte = mitRecht('notes'), fehler, kutu = false, sendMail = async () => ({}), bericht } = {}) {
  /** @type {string[]} */ const gelesen = [];
  /** @type {any[]} */ const zeilen = [];
  /** @type {any[]} */ const rxPatches = [];
  /** @type {any[]} */ const mails = [];
  const tabellen = /** @type {Record<string, any>} */ ({
    prescriptions: { id: RX, owner_id: 'owner-1', business_id: 'b1', patient_id: 'p1', arzt_id: 'a1', therapie_bereich: 'stimme', ausstellungsdatum: '2026-11-02', diagnosegruppe: 'SP1', heilmittel: 'Sprachtherapie 45 Min', heilmittel_position: '33103', anzahl_einheiten: 10, ...rx },
    profiles: { id: 'owner-1', business_name: 'Praxis Erfunden', email: 'praxis@example.invalid' },
    leads: { first_name: 'Mia', last_name: 'Muster', geburtsdatum: '2021-03-04', krankenkasse: 'Testkasse' },
    aerzte: { arzt_name: 'Dr. Erfunden', email: 'arzt@example.invalid', fax: '030 999999' },
  });
  const supabase = {
    from(/** @type {string} */ t) {
      gelesen.push(t);
      /** @type {any} */ let neu = null; /** @type {string} */ let id = ''; /** @type {Record<string, any>} */ const filter = {};
      const kaputt = () => (t === fehler ? { code: 'XX', message: 'synthetisch' } : null);
      // Wie die Datenbank: Eine nicht abgefragte Spalte kommt nicht an.
      /** @type {string[] | null} */ let spalten = null;
      const nur = (/** @type {any} */ z) => (z && spalten ? Object.fromEntries(Object.entries(z).filter(([k]) => spalten?.includes(k))) : z);
      /** @type {any} */ const b = {
        select: (/** @type {string} */ f = '*') => { spalten = /[*(]/.test(f) ? null : f.split(',').map((x) => x.trim()); return b; }, is: () => b, not: () => b, order: () => b, in: () => b,
        eq: (/** @type {string} */ s, /** @type {string} */ w) => { if (s === 'id') id = w; filter[s] = w; return b; },
        insert: (/** @type {any} */ z) => { neu = z; return b; },
        update: (/** @type {any} */ p) => { if (t === 'prescriptions') rxPatches.push(p); return b; },
        single: async () => {
          if (zeilen.some((z) => z.id && z.id === neu.id)) return { data: null, error: { code: '23505' } };
          zeilen.push(neu); return { data: { id: neu.id || 'neu' }, error: null };
        },
        maybeSingle: async () => {
          if (kaputt()) return { data: null, error: kaputt() };
          if (t === 'therapieberichte') return { data: (bericht && Object.entries(filter).every(([s, w]) => bericht[s] === w) ? bericht : null) || zeilen.find((z) => z.id === id) || null, error: null };
          return { data: nur(tabellen[t]) || null, error: null };
        },
        then: (/** @type {any} */ ja, /** @type {any} */ nein) => Promise.resolve({ data: kaputt() ? null : t === 'prescription_sessions' ? sitzungen.map(nur) : [], error: kaputt() }).then(ja, nein),
      };
      return b;
    },
    rpc: async () => ({ data: null, error: null }),
  };
  const router = /** @type {any} */ (createDokumentMailRouter({
    supabase, rechte, kutu: () => kutu, env: kutu ? { SMTP_HOST: '127.0.0.1', MAIL_SEND_TIMEOUT_MS: '500' } : {},
    transportFabrik: () => ({ sendMail: (/** @type {any} */ m) => { mails.push(m); return sendMail(m); }, close() {} }),
  }));
  const rufe = async (/** @type {string} */ methode, /** @type {string} */ pfad, /** @type {any} */ req) => {
    const layer = router.stack.find((/** @type {any} */ l) => l.route?.path === pfad && l.route.methods[methode]);
    const res = { code: 200, body: /** @type {any} */ (null), status(/** @type {number} */ c) { this.code = c; return this; }, json(/** @type {any} */ x) { this.body = x; return this; }, setHeader() {}, set() { return this; } };
    await layer.route.stack.at(-1).handle({ auth, headers: { authorization: 'Bearer tok' }, ...req }, res);
    return res;
  };
  const post = (/** @type {any} */ body) => rufe('post', '/dokument/therapiebericht', { body: { aktion: 'druck', vorlage: 'anhang_a', prescription_id: RX, bericht_id: K, ...body } });
  return { post, pdf: () => rufe('get', '/dokument/therapiebericht/:id/pdf', { params: { id: K } }), gelesen, zeilen, rxPatches, mails };
}
const PATIENTENDATEN = ['leads', 'aerzte', 'prescription_sessions'];

test('Speichern: v:2 mit Vorlage, eine Zeile, Verordnung erledigt', async () => {
  const f = aufbau(); const r = await f.post({ verlauf: 'gut', angaben: { empfehlungen: ['fortfuehrung'] } });
  assert.equal(r.code, 200); assert.equal(r.body.bericht_id, K);
  const [z] = f.zeilen;
  assert.deepEqual([z.id, z.inhalt_snapshot.v, z.inhalt_snapshot.vorlage, z.art, z.empfehlung_code, z.verlauf, z.owner_id], [K, 2, 'anhang_a', 'abschlussbericht', 'fortsetzung', 'gut', 'owner-1']);
  assert.deepEqual(f.rxPatches, [{ bericht_status: 'erledigt' }]);
});

test('Anhang C: erledigt den angekreuzten Verordnungsbericht nicht', async () => {
  const f = aufbau(); assert.equal((await f.post({ vorlage: 'anhang_c', angaben: { anforderer: 'md' } })).code, 200);
  assert.deepEqual(f.rxPatches, []); assert.equal(f.zeilen[0].arzt_id, null);
  assert.equal(f.zeilen[0].inhalt_snapshot.arzt, null);
});

test('Rechte: Mitarbeitende brauchen „Notizen“, sonst werden keine Patientendaten gelesen', async () => {
  for (const [rechte, rx] of /** @type {Array<[any, any]>} */ ([[mitRecht('abrechnung'), {}], [async () => ({ data: null, error: { code: 'x' } }), {}], [async () => { throw new Error('netz'); }, {}], [mitRecht('notes'), { business_id: null }],
    [async () => ({ data: [{ module: 'notes', has_access: false }], error: null }), {}]])) {
    for (const aktion of ['vorgaben', 'vorschau', 'druck', 'fax', 'mail']) {
      const f = aufbau({ auth: EMP, rechte, rx }); const r = await f.post({ aktion });
      assert.equal(r.code, 403, aktion); assert.equal(r.body.code, 'KEINE_BERECHTIGUNG');
      for (const t of PATIENTENDATEN) assert.ok(!f.gelesen.includes(t), `${aktion} liest ${t}`);
      assert.equal(f.zeilen.length + f.mails.length, 0);
    }
  }
  assert.equal((await aufbau({ auth: EMP }).post({ aktion: 'vorschau' })).code, 200, 'mit Recht geht es');
});

test('Mandant: fremde Verordnung wird wie eine fehlende behandelt', async () => {
  const f = aufbau({ rx: { owner_id: 'owner-2' } });
  for (const aktion of ['vorgaben', 'vorschau', 'druck']) assert.equal((await f.post({ aktion })).code, 404);
  for (const t of PATIENTENDATEN) assert.ok(!f.gelesen.includes(t));
});

test('Archiv: v:2 nur mit Recht „Notizen“, v:1 wie bisher', async () => {
  const bericht = (/** @type {number} */ v) => ({ id: K, owner_id: 'owner-1', business_id: 'b1', art: 'abschlussbericht', verlauf: 'x', versendet_am: '2026-12-01T10:00:00Z',
    inhalt_snapshot: v === 2 ? { v: 2, vorlage: 'anhang_a', praxis: { name: 'P' }, patient: { nachname: 'Muster' }, verordnung: {}, angaben: {} } : { v: 1, praxis: { name: 'P' }, patient: { name: 'Muster' }, verordnung: {}, behandlungen: {} } });
  const ohne = mitRecht('calendar');
  const zu = await aufbau({ auth: EMP, rechte: ohne, bericht: bericht(2) }).pdf();
  assert.equal(zu.code, 403); assert.ok(!zu.body.pdf_base64);
  assert.equal((await aufbau({ auth: EMP, bericht: bericht(2) }).pdf()).code, 200);
  assert.equal((await aufbau({ bericht: bericht(2) }).pdf()).code, 200);
  assert.equal((await aufbau({ auth: EMP, rechte: ohne, bericht: bericht(1) }).pdf()).code, 200, 'G92 bleibt in dieser Scheibe offen');
});

test('Archiv: Bericht einer fremden Praxis gibt es nicht', async () => {
  const r = await aufbau({ bericht: { id: K, owner_id: 'owner-2', business_id: 'b9', art: 'abschlussbericht', versendet_am: '2026-12-01T10:00:00Z', inhalt_snapshot: { v: 2, vorlage: 'anhang_a' } } }).pdf();
  assert.equal(r.code, 404); assert.ok(!r.body.pdf_base64);
});

test('Physio-Befund und Messreihen werden nie gelesen', async () => {
  for (const vorlage of ['anhang_a', 'anhang_c']) {
    const f = aufbau(); await f.post({ vorlage, aktion: 'vorschau' });
    assert.deepEqual([...new Set(f.gelesen)].sort(), ['aerzte', 'leads', 'prescription_sessions', 'prescriptions', 'profiles']);
  }
});

test('Ladefehler bricht ab, nichts wird gespeichert', async () => {
  for (const fehler of ['prescriptions', 'profiles', 'leads', 'aerzte', 'prescription_sessions', 'therapieberichte']) {
    const f = aufbau({ fehler }); const r = await f.post({});
    assert.equal(r.code, 500, fehler); assert.match(r.body.error, /konnte nicht erstellt werden/); assert.equal(f.zeilen.length, 0);
  }
});

test('Doppelklick: genau eine Zeile, der zweite Aufruf bekommt eine Meldung', async () => {
  const f = aufbau(); const codes = (await Promise.all([f.post({}), f.post({})])).map((r) => r.code).sort();
  assert.deepEqual(codes, [200, 409]); assert.equal(f.zeilen.length, 1);
  const r = await f.post({}); assert.equal(r.code, 409); assert.equal(r.body.code, 'BERICHT_SCHON_GESPEICHERT'); assert.equal(f.zeilen.length, 1);
});

test('Doppelklick beim Senden: eine Mail; nach einem Fehler geht es mit derselben Kennung weiter', async () => {
  let kaputt = false;
  const f = aufbau({ kutu: true, sendMail: async () => { if (kaputt) throw Object.assign(new Error('nein'), { code: 'EAUTH' }); await new Promise((r) => { setTimeout(r, 20); }); return {}; } });
  assert.deepEqual((await Promise.all([f.post({ aktion: 'mail' }), f.post({ aktion: 'mail' })])).map((r) => r.code).sort(), [200, 409]);
  assert.equal(f.mails.length, 1); assert.equal(f.zeilen.length, 1); assert.equal(f.mails[0].to, 'arzt@example.invalid');
  const g = aufbau({ kutu: true, sendMail: async () => { if (kaputt) throw Object.assign(new Error('nein'), { code: 'EAUTH' }); return {}; } });
  kaputt = true; assert.equal((await g.post({ aktion: 'mail' })).code, 502); assert.equal(g.zeilen.length, 0);
  kaputt = false; assert.equal((await g.post({ aktion: 'mail' })).code, 200); assert.equal(g.zeilen.length, 1);
});

test('Anhang C an den Medizinischen Dienst: Mail nur an die eingetragene Adresse', async () => {
  const f = aufbau({ kutu: true }); const c = { vorlage: 'anhang_c', aktion: 'mail', angaben: { anforderer: 'md' } };
  assert.equal((await f.post(c)).code, 400); assert.equal(f.mails.length, 0);
  assert.equal((await f.post({ ...c, an_email: 'md@example.invalid' })).code, 200);
  assert.deepEqual(f.mails.map((m) => m.to), ['md@example.invalid']);
});

test('Vorgaben: Werte zum Vorbelegen, keine Zeile', async () => {
  const f = aufbau(); const r = await f.post({ aktion: 'vorgaben', vorlage: 'anhang_c' });
  assert.deepEqual([r.body.verordnung.einzel_minuten, r.body.verordnung.diagnosegruppe, r.body.arzt.email, r.body.erbracht.anzahl], ['45', 'SP1', 'arzt@example.invalid', 1]);
  assert.equal(f.zeilen.length, 0);
});

test('Vorgaben: abgegebene Einheiten je Zeile, alle nötigen Spalten werden gelesen', async () => {
  const s = (/** @type {number} */ i, status = 'done') => ({ status, done_at: '2026-11-05T09:00:00Z', heilmittel_index: i });
  const menge = async (/** @type {any} */ rx, /** @type {any[]} */ sitzungen) => { const { verordnung: v, erbracht: e } = (await aufbau({ rx, sitzungen }).post({ aktion: 'vorgaben', vorlage: 'anhang_c' })).body; return [v.einheiten_verordnet, e.anzahl]; };
  assert.deepEqual(await menge({ heilmittel_items: [{ code: '33103', einheiten: 6, doppelbehandlung: true }, { code: '33102', einheiten: 4 }] }, [s(0), s(1), s(1), s(1), s(0, 'cancelled')]), [10, 5]);
  assert.deepEqual(await menge({ doppelbehandlung: true, vorrangig_einheiten: 8 }, [s(0), s(0)]), [8, 4]);
});

test('Anhang C ohne Anforderer: gedruckt und gespeichert ohne Arztpraxis', async () => {
  const f = aufbau(); assert.equal((await f.post({ vorlage: 'anhang_c' })).code, 200);
  assert.equal(f.zeilen[0].inhalt_snapshot.arzt, null); assert.equal(f.zeilen[0].arzt_id, null);
});

test('Vorlagen nur für die Logopädie; alte Seite ohne Vorlage bekommt keinen Physio-Bericht', async () => {
  assert.equal((await aufbau({ rx: { therapie_bereich: 'physio' } }).post({})).code, 400);
  const alt = await aufbau().post({ vorlage: undefined }); assert.equal(alt.code, 409); assert.equal(alt.body.code, 'VORLAGE_FEHLT');
  const physio = aufbau({ rx: { therapie_bereich: 'physio' } }); assert.equal((await physio.post({ vorlage: undefined })).code, 200);
  assert.equal(physio.zeilen[0].inhalt_snapshot.v, 1); assert.ok(!('id' in physio.zeilen[0]));
});
