// GET /api/billing/mahnwesen/offene mit mehr als 1000 Verordnungen, Belegen und Mahnungen.
// Echte Route und Supabase-SDK; der Fake antwortet wie PostgREST: höchstens 1000 Zeilen je
// Antwort, `offset`/`limit` blättern, zu lange URLs scheitern. Nur synthetische Daten.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL = 'http://mahnwesen-viele.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-test-key';
const originalFetch = globalThis.fetch;
const OWNER = 'owner-test';
/** @type {{ tabellen: Record<string, any[]>, fehler?: (tabelle: string, offset: number) => boolean, gelesen: string[] }} */
let scenario;

/** @param {string} v */
const liste = (v) => v.slice(4, -1).split(',');
/** @param {URLSearchParams} p @returns {(r: any) => boolean} */
function filter(p) {
  /** @type {Array<(r: any) => boolean>} */
  const f = [];
  for (const [k, v] of p) {
    if (['select', 'order', 'offset', 'limit', 'or'].includes(k)) continue;
    if (v.startsWith('eq.')) f.push(r => String(r[k]) === v.slice(3));
    else if (v.startsWith('in.(')) { const l = liste(v); f.push(r => l.includes(String(r[k]))); }
    else if (v.startsWith('gt.')) f.push(r => Number(r[k]) > Number(v.slice(3)));
    else if (v === 'not.is.null') f.push(r => r[k] != null);
    else if (v === 'is.null') f.push(r => r[k] == null);
    else if (v.startsWith('lt.')) f.push(r => r[k] != null && String(r[k]) < v.slice(3));
    else throw new Error('Unbekannter Filter ' + k + '=' + v);
  }
  return r => f.every(x => x(r));
}

globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  assert.equal(url.hostname, 'mahnwesen-viele.test', 'Kein echter Backend-Zugriff erlaubt');
  const json = (/** @type {any} */ d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.pathname === '/auth/v1/user') return json({ id: OWNER, email: 'owner@example.test' });
  const tabelle = url.pathname.split('/').at(-1) || '';
  if (tabelle === 'profiles') return json({ id: OWNER, role: 'owner', business_name: 'Testpraxis', kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura' });
  scenario.gelesen.push(tabelle);
  if (url.href.length > 8000) return json({ message: 'URI too long', code: '414' }, 414);
  const offset = Number(url.searchParams.get('offset') || 0);
  if (scenario.fehler?.(tabelle, offset)) return json({ message: 'synthetic read failure', code: 'XX000' }, 500);
  const treffer = (scenario.tabellen[tabelle] || []).filter(filter(url.searchParams));
  const sortierung = (url.searchParams.get('order') || '').split(',').filter(Boolean).map(s => s.split('.'));
  treffer.sort((a, b) => {
    for (const [k, richtung] of sortierung) {
      const c = a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0;
      if (c) return richtung === 'desc' ? -c : c;
    }
    return 0;
  });
  const limit = Math.min(Number(url.searchParams.get('limit') || Infinity), 1000);
  return json(treffer.slice(offset, offset + limit));
};
after(() => { globalThis.fetch = originalFetch; });

const { default: router } = await import('./mahnwesen.routes.js');
const listHandler = (/** @type {any} */ (router)).stack.find((/** @type {any} */ l) => l.route?.path === '/mahnwesen/offene').route.stack[0].handle;

/** @param {typeof scenario.fehler} [fehler] */
async function offene(fehler) {
  scenario = { tabellen: vieleDaten(), fehler, gelesen: [] };
  /** @type {{ status: number, body?: any }} */
  const result = { status: 200 };
  const res = {
    status(/** @type {number} */ c) { result.status = c; return res; },
    json(/** @type {any} */ v) { result.body = v; return res; },
  };
  await listHandler({ headers: { authorization: 'Bearer synthetic-token' } }, res);
  return result;
}

/**
 * 1500 abgerechnete Verordnungen mit 10 € Zuzahlung. Jede dritte ist offen (500), die übrigen sind
 * mit einem Beleg bezahlt (1000 Belege). Zu jeder offenen gibt es zwei Mahnungen (Stufe 1 und 2).
 */
function vieleDaten() {
  const p = (/** @type {number} */ n) => String(n).padStart(5, '0');
  /** @type {Record<string, any[]>} */
  const t = { prescriptions: [], belegliste: [], mahnungen: [], ausfallrechnungen: [] };
  for (let i = 0; i < 1500; i += 1) {
    const id = 'rx' + p(i);
    t.prescriptions.push({ id, owner_id: OWNER, patient_id: 'pat' + p(i), zuzahlung_eur: 10, zuzahlung_befreit: false,
      abrechnung_id: 'ab1', ausstellungsdatum: '2026-01-01', zuzahlung_kassiert_am: null, leads: { first_name: 'Test', last_name: 'Patient' } });
    if (i % 3 === 0) {
      t.mahnungen.push({ id: 'm1-' + p(i), owner_id: OWNER, prescription_id: id, ausfallrechnung_id: null, level: 1, status: 'gesendet', sent_at: '2026-03-01T10:00:00Z' });
      t.mahnungen.push({ id: 'm2-' + p(i), owner_id: OWNER, prescription_id: id, ausfallrechnung_id: null, level: 2, status: 'gesendet', sent_at: '2026-04-01T10:00:00Z' });
    } else {
      t.belegliste.push({ id: 'b' + p(i), owner_id: OWNER, prescription_id: id, amount_eur: 10, type: 'zuzahlung' });
    }
  }
  return t;
}

test('Mahnliste: über 1000 Verordnungen, Belege und Mahnungen; bezahlte fehlen, Mahnstufe stimmt', async () => {
  const { status, body } = await offene();
  assert.equal(status, 200);
  assert.equal(body.length, 500, 'genau die 500 offenen, keine bezahlte');
  assert.ok(body.every((/** @type {any} */ r) => Number(r.id.slice(2)) % 3 === 0), 'keine bezahlte Verordnung in der Mahnliste');
  assert.ok(body.every((/** @type {any} */ r) => r.latest_mahnung?.level === 2), 'letzte Mahnung je Verordnung ist Stufe 2');
  assert.ok(body.every((/** @type {any} */ r) => r.zuzahlung_eur === 10));
});

for (const [tabelle, offset] of /** @type {Array<[string, number]>} */ ([['prescriptions', 1000], ['belegliste', 0], ['mahnungen', 0]])) {
  test(`Mahnliste: Lesefehler (${tabelle}, ab Zeile ${offset}) gibt 500 statt einer falschen Liste`, async () => {
    let getroffen = false;
    const { status } = await offene((t, o) => { const ja = t === tabelle && o === offset; getroffen ||= ja; return ja; });
    assert.ok(getroffen, 'die Fehlerseite wurde wirklich gelesen');
    assert.equal(status, 500);
  });
}
