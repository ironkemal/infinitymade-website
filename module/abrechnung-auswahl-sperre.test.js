// SK0 Korrektur 1 (B1, B3): gesperrte Absetzungen halten die übrigen Verordnungen nicht auf, und die Rückfrage zum
// Absetzungsbetrag ist aus der Auswahl beantwortbar. Der ganze Weg: laden, zeichnen, klicken, senden.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** @type {any} */ const els = {};
/** @type {any} */ const zuhoerer = {};
const mk = (/** @type {string} */ id) => (els[id] ||= { id, dataset: {}, style: {}, innerHTML: '', textContent: '', hidden: false, disabled: false,
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, setAttribute() {}, insertAdjacentHTML() {} });
/** @type {any} */ (globalThis).document = { getElementById: mk, querySelector: () => null, querySelectorAll: () => [], body: mk('body'),
  addEventListener: (/** @type {string} */ t, /** @type {any} */ f) => { (zuhoerer[t] ||= []).push(f); }, dispatchEvent() {} };
/** @type {any} */ (globalThis).window = Object.assign(globalThis.window || {}, { addEventListener() {}, dispatchEvent() {}, open() {} });
/** @type {any} */ (globalThis).CSS = { escape: (/** @type {string} */ s) => s };

/** @type {any} */ let db; /** @type {any[]} */ let anfragen; /** @type {any} */ let antworten; /** @type {any[]} */ let fragen; let jaNein = true;
/** @type {string[]} */ let toasts;
const echt = globalThis.fetch;
/** @type {any} */ (globalThis).fetch = async (/** @type {string} */ url, /** @type {any} */ o = {}) => {
  if (url === '/api/config') return echt(url, o);
  const pfad = String(url).split('/billing')[1] || String(url); const body = o.body ? JSON.parse(o.body) : null;
  anfragen.push({ pfad, body });
  const a = antworten[pfad]; const [status, json] = typeof a === 'function' ? a(body) : a || [200, {}];
  return { ok: status < 400, status, json: async () => json };
};
/** Kette wie supabase-js: Filter zählen hier nicht, die Tabelle liefert, was `db` hält. @param {string} t */
const from = (t) => {
  let daten = db[t] || [];
  /** @type {any} */ const k = new Proxy({}, { get: (_, n) => {
    if (n === 'then') return (/** @type {any} */ f) => Promise.resolve({ data: daten, error: null }).then(f);
    return (/** @type {any[]} */ ...a) => {
      if (n === 'eq' && a[0] === 'therapie_bereich' && a[1] === 'podo') daten = daten.filter((/** @type {any} */ z) => z.therapie_bereich === 'podo');
      if (n === 'or' && String(a[0]).includes('neq.podo')) daten = daten.filter((/** @type {any} */ z) => z.therapie_bereich !== 'podo');
      return k;
    };
  } });
  return k;
};
const m = await import('./abrechnung-auswahl.js');
const { on } = await import('./signal.js?v=20260813');
/** @type {any} */ const deps = { supabase: { from, rpc: async () => ({ data: null, error: null }), auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } },
  apiBase: 'http://x', getOwnerId: () => 'inhaber', positionOptionsHtml: () => '', escapeHtml: (/** @type {any} */ t) => !t ? '' : t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), sektor: () => 'physio', ladePositionen: async () => {},
  positionen: () => [{ position_code: '20501', bezeichnung: 'KG', price_eur: 30, preis_eur: 30, sektor: 'physio' }],
  kassenName: (/** @type {string} */ ik) => `Kasse ${ik}`, showToast: (/** @type {string} */ t) => toasts.push(t), nachErstellung: async () => {},
  showConfirmModal: async (/** @type {any} */ f) => { fragen.push(f); return jaNein; } };
m.initAbrechnungAuswahl(deps);

const podo = (/** @type {string} */ id) => ({ id, owner_id: 'inhaber', therapie_bereich: 'podo', abrechnung_status: 'bereit', status: 'confirmed', rezeptart: 'kassen',
  kostentraeger_ik: '108310400', krankenkasse_ik: '108310400', diagnosegruppe: 'DF', behandlungseinheiten: 1, anzahl_einheiten: 1, ausstellungsdatum: '2026-08-25', patient_id: `p-${id}`,
  patient_name: `Test ${id}`, versichertennummer: 'A123456780', doctor_lanr: '123456789', doctor_bsnr: '123456789', arzt_id: 'a', zuzahlung_befreit: true,
  leads: { first_name: 'Mia', last_name: `Test ${id}`, versichertennummer: 'A123456780' } });
const physio = (/** @type {string} */ id, bereich = 'physio') => ({ id, owner_id: 'inhaber', therapie_bereich: bereich, abrechnung_status: 'bereit', status: 'confirmed',
  kostentraeger_ik: '108310400', krankenkasse_ik: '108310400', heilmittel: 'KG', heilmittel_position: '20501', anzahl_einheiten: 6, patient_id: `p-${id}`, zuzahlung_befreit: true,
  ausstellungsdatum: '2026-08-25', leads: { first_name: 'Mia', last_name: `Test ${id}` }, prescription_sessions: [{ id: `s-${id}`, status: 'done', done_at: '2026-09-01T09:00:00Z' }] });
const behandlung = (/** @type {string} */ id) => ({ id: `b-${id}`, verordnung_id: id, behandlungsdatum: '2026-09-01', hpnr_codes: ['78010'] });
const SPERRE = { code: 'TEILABSETZUNG_NICHT_UNTERSTUETZT', error: 'Beleg B-v1: Nur ein Teil', hinweis: 'Die Kasse hat nur einen Teil <b> abgesetzt.', abrechnungId: 'ab-alt', belegnummer: 'B-v1' };
const RUECKFRAGE = [428, { code: 'ABSETZUNG_BETRAG_BESTAETIGEN', bestaetigungErforderlich: true, error: 'Bitte den Absetzungsbetrag prüfen: Beleg B-v2.' }];

beforeEach(() => {
  anfragen = []; fragen = []; toasts = []; jaNein = true;
  antworten = { '/abrechnung/absetzung-sperren': [200, { ok: true, sperren: { v1: SPERRE } }] };
  db = { prescriptions: [podo('v1'), podo('v2'), physio('v3')], podologie_behandlungen: [behandlung('v1'), behandlung('v2')] };
});
const st = () => m._auswahlZustand();
const gesendet = (/** @type {string} */ pfad) => anfragen.filter(a => a.pfad === pfad).map(a => a.body);
/** Klick auf ein Element, das nur auf `selektor` hört. */
const klick = async (/** @type {string} */ selektor, /** @type {any} */ el = {}) => {
  const ziel = { disabled: false, dataset: {}, style: {}, textContent: '', ...el };
  const target = { closest: (/** @type {string} */ s) => s === '#abAuswahlContent' ? {} : (s === selektor ? ziel : null) };
  for (const f of zuhoerer.click || []) await f({ target, preventDefault() {}, stopPropagation() {} });
  for (let i = 0; i < 40; i++) await new Promise(r => setTimeout(r, 0));
  return ziel;
};

test('B3 Podologie: eine gesperrte Verordnung hält die übrige derselben Kasse nicht auf', async () => {
  await m.ladeAbrechnungAuswahl();
  assert.deepEqual(gesendet('/abrechnung/absetzung-sperren')[0].verordnungIds.sort(), ['v1', 'v2', 'v3'], 'der Server entscheidet, für alle Bereiche');
  const g = st().gruppen.find((/** @type {any} */ x) => x.bereich === 'podo');
  assert.deepEqual(g.zeilen.map((/** @type {any} */ z) => z.id), ['v2']);
  assert.equal(g.soll, g.zeilen[0].soll, 'die Summe rechnet ohne die gesperrte');
  const html = els.abAuswahlContent.innerHTML;
  assert.match(html, /Die Kasse hat nur einen Teil &lt;b&gt; abgesetzt\./);
  assert.match(html, /class="[^"]*ab-absetzung-klaeren[^"]*"[^>]*data-abrechnung="ab-alt"[^>]*>Absetzung klären/);
  assert.ok(!/class="ab-fehler-btn[^>]*data-id="v1"/.test(html), 'nicht übersteuerbar');

  antworten['/abrechnung/create-podologie'] = [200, { rechnungsnummer: 'R1' }];
  await klick('.ab-erstellen-btn', { dataset: { key: g.key } });
  assert.deepEqual(gesendet('/abrechnung/create-podologie').map(b => b.verordnungIds), [['v2']]);
});

for (const bereich of ['physio', 'ergo', 'logo']) {
  test(`B3 ${bereich}: gesperrt heißt sichtbar mit Grund, aber nicht auswählbar`, async () => {
    db = { prescriptions: [physio('v1', bereich), physio('v2', bereich)] };
    await m.ladeAbrechnungAuswahl();
    assert.deepEqual(st().gruppen.flatMap((/** @type {any} */ g) => g.zeilen.map((/** @type {any} */ z) => z.id)), ['v2']);
    assert.ok(!st().gewaehlt.has('v1'));
    assert.match(els.abAuswahlContent.innerHTML, /Absetzung klären/);
  });
}

test('B3 Prüfung nicht erreichbar: Liste bleibt, der Hinweis sagt es, der Server sperrt weiter beim Einreichen', async () => {
  antworten['/abrechnung/absetzung-sperren'] = [500, { code: 'ABSETZUNG_NICHT_LESBAR', error: 'x' }];
  await m.ladeAbrechnungAuswahl();
  assert.equal(st().gruppen.flatMap((/** @type {any} */ g) => g.zeilen).length, 3);
  assert.match(els.abAuswahlError.textContent, /Absetzungen konnten nicht geprüft werden/);
});

for (const abrechnung_status of ['rejected', 'teilabsetzung']) {
  test(`N-W2 Prüfung nicht erreichbar: „${abrechnung_status}" gilt als gesperrt, der Rest bleibt nutzbar`, async () => {
    antworten['/abrechnung/absetzung-sperren'] = [500, { code: 'ABSETZUNG_NICHT_LESBAR', error: 'x' }];
    db = { prescriptions: [{ ...physio('v1'), abrechnung_status }, physio('v2'), { ...physio('v3'), abrechnung_status, bericht_angefordert: true }] };
    await m.ladeAbrechnungAuswahl();
    assert.deepEqual(st().gruppen.flatMap((/** @type {any} */ g) => g.zeilen.map((/** @type {any} */ z) => z.id)), ['v2']);
    assert.ok(st().gewaehlt.has('v2') && !st().gewaehlt.has('v1'));
    const f = st().fehlerhaft.filter((/** @type {any} */ x) => ['v1', 'v3'].includes(x.zeile.id));
    assert.deepEqual(f.map((/** @type {any} */ x) => [x.uebersteuerbar, x.gruende.at(-1)]), Array(2).fill([false, 'Absetzung nicht prüfbar, bitte neu laden.']));
    const html = els.abAuswahlContent.innerHTML;
    assert.match(html, /Absetzung nicht prüfbar, bitte neu laden\./);
    assert.ok(!html.includes('ab-absetzung-klaeren') && !html.includes('ab-fehler-btn'));
  });
}

test('B1 Auswahl: die Rückfrage zum Betrag ist beantwortbar, zusammen mit offenen Einheiten', async () => {
  antworten['/abrechnung/create-podologie'] = (/** @type {any} */ b) => !b.betragBestaetigt ? RUECKFRAGE
    : !b.offeneEinheitenBestaetigt.length ? [428, { code: 'OFFENE_EINHEITEN', offene: [{ id: 'v2', offen: 2 }] }] : [200, { rechnungsnummer: 'R1' }];
  await m.ladeAbrechnungAuswahl();
  const g = st().gruppen.find((/** @type {any} */ x) => x.bereich === 'podo');
  await klick('.ab-erstellen-btn', { dataset: { key: g.key } });
  assert.match(fragen[0].title, /nichts bezahlt/);
  assert.match(fragen[0].message, /Beleg B-v2/);
  assert.equal(fragen.length, 2);
  assert.equal(gesendet('/abrechnung/create-podologie').at(-1).betragBestaetigt, true);
  assert.match(st().protokollHtml, /1 von 1/);
});

test('B1 Auswahl: Nein auf die Rückfrage, dann wird nichts erstellt', async () => {
  antworten['/abrechnung/create-podologie'] = RUECKFRAGE; jaNein = false;
  await m.ladeAbrechnungAuswahl();
  await klick('.ab-erstellen-btn', { dataset: { key: st().gruppen.find((/** @type {any} */ x) => x.bereich === 'podo').key } });
  assert.equal(gesendet('/abrechnung/create-podologie').length, 1);
  assert.match(st().protokollHtml, /Absetzungsbetrag wurde nicht bestätigt/);
});

test('B1 „Trotzdem übernehmen": auch hier beantwortbar', async () => {
  antworten['/abrechnung/create-podologie'] = (/** @type {any} */ b) => b.betragBestaetigt ? [200, { rechnungsnummer: 'R1' }] : RUECKFRAGE;
  await m.ladeAbrechnungAuswahl();
  await klick('.ab-fehler-btn', { dataset: { id: 'v2', ik: '108310400' }, closest: () => ({ querySelector: () => ({ value: 'Grund' }) }) });
  assert.equal(fragen.length, 1);
  assert.deepEqual(gesendet('/abrechnung/create-podologie').map(b => [b.betragBestaetigt === true, b.sperrenGrund]), [[false, 'Grund'], [true, 'Grund']]);
});

test('Alter Beleg nicht markiert: die Praxis erfährt es', async () => {
  antworten['/abrechnung/create-podologie'] = [200, { rechnungsnummer: 'R1', warnungen: [{ code: 'ALTER_BELEG_NICHT_MARKIERT', text: 'Der alte Beleg zeigt noch abgesetzt.' }] }];
  await m.ladeAbrechnungAuswahl();
  await klick('.ab-erstellen-btn', { dataset: { key: st().gruppen.find((/** @type {any} */ x) => x.bereich === 'podo').key } });
  assert.ok(toasts.includes('Der alte Beleg zeigt noch abgesetzt.'), JSON.stringify(toasts));
});

test('B1 „Trotzdem übernehmen": jede Frage höchstens einmal, auch bei offenen Einheiten', async () => {
  db.prescriptions = [{ ...podo('v2'), behandlungseinheiten: 6, anzahl_einheiten: 6 }];
  db.podologie_behandlungen = [{ ...behandlung('v2'), hpnr_codes: ['78040'] }];   // nur Befundung: übersteuerbar
  antworten['/abrechnung/create-podologie'] = (/** @type {any} */ b) => b.betragBestaetigt ? [200, { rechnungsnummer: 'R1' }] : RUECKFRAGE;
  await m.ladeAbrechnungAuswahl();
  assert.deepEqual(st().fehlerhaft.map((/** @type {any} */ f) => [f.zeile.id, f.uebersteuerbar]), [['v2', true]]);
  await klick('.ab-fehler-btn', { dataset: { id: 'v2', ik: '108310400' }, closest: () => ({ querySelector: () => ({ value: 'Grund' }) }) });
  assert.equal(fragen.length, 2, fragen.map(f => f.title).join(' | '));
  const letzte = gesendet('/abrechnung/create-podologie').at(-1);
  assert.deepEqual([letzte.betragBestaetigt, letzte.offeneEinheitenBestaetigt], [true, ['v2']]);
});

test('B3: eine übersteuerbar fehlerhafte Verordnung verliert mit gesperrter Absetzung den Umweg „Trotzdem übernehmen"', async () => {
  db.podologie_behandlungen = [{ ...behandlung('v1'), hpnr_codes: ['78040'] }, behandlung('v2')];
  await m.ladeAbrechnungAuswahl();
  const f = st().fehlerhaft.filter((/** @type {any} */ x) => x.zeile.id === 'v1');
  assert.deepEqual([f.length, f[0].uebersteuerbar, f[0].gruende.length], [1, false, 2], 'einmal, mit beiden Gründen');
  assert.ok(!els.abAuswahlContent.innerHTML.includes('ab-fehler-btn'));
});

test('B3: „Absetzung klären" öffnet die Abrechnung mit dem abgesetzten Beleg', async () => {
  /** @type {any[]} */ const gewaehlt = [];
  on('abrechnung:gewaehlt', (/** @type {any} */ d) => gewaehlt.push(d.id));
  await m.ladeAbrechnungAuswahl();
  await klick('.ab-absetzung-klaeren', { dataset: { abrechnung: 'ab-alt' } });
  assert.deepEqual(gewaehlt, ['ab-alt']);
});
