// E8b: Grund einer Pause über 14 Tage (T, K, F, U) eintragen; danach zählen die Termine wieder. Dazu der Wächter, dass jede
// Abfrage, die über Pausen urteilt, die Gründe mitlädt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pausengrundEintragen, pausengrundEntfernen, pausengrundHtml, PAUSEN_GRUENDE } from './ergo-pausengrund.js';
import { ergoSperre, pausenLage, SPERR_FELDER, terminZielToplam } from './sitzung-abgleich.js';
import { beiblattHtml } from './ergo-beiblatt.js';

const VIER = ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26'];
const vo = (/** @type {string[]} */ tage, /** @type {any} */ mehr = {}) => ({
  id: 'rx', therapie_bereich: 'ergo', status: 'in_therapy', rezeptart: 'kassen', is_blanko: false, hinweise: null, entlassmanagement: false, entlassungsdatum: null, behandlungsbeginn: tage[0],
  ausstellungsdatum: '2026-10-02', anzahl_einheiten: 10, heilmittel_items: null, doppelbehandlung: false, heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', unterbrechungen: [],
  prescription_sessions: Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, session_number: i + 1, status: tage[i] ? 'done' : 'planned', done_at: tage[i] ? `${tage[i]}T09:00:00Z` : null, bookings: null })), ...mehr,
});
const PAUSE = { von: '2026-10-26', bis: '2026-11-10' };
const html = (/** @type {any} */ rx) => pausengrundHtml(rx, (s) => String(s));

test('Pause ohne Grund: vier Gründe wie im Vertrag, nichts vorausgewählt', () => {
  const h = html(vo([...VIER, PAUSE.bis]));
  assert.match(h, /26\.10\.2026 bis 10\.11\.2026: 15 Tage/);
  assert.deepEqual([...h.matchAll(/<option value="(\w?)"/g)].map((m) => m[1]), ['', 'T', 'K', 'F', 'U']);
  assert.doesNotMatch(h, /selected|checked/);
  assert.match(h, new RegExp(`data-pause-eintragen data-von="${PAUSE.von}" data-bis="${PAUSE.bis}"`));
});

test('Grund eingetragen: Termine zählen wieder, die Summe steht da', () => {
  for (const grund of Object.keys(PAUSEN_GRUENDE)) {
    const rx = vo([...VIER, PAUSE.bis], { unterbrechungen: [{ ...PAUSE, grund }] });
    assert.deepEqual([ergoSperre(rx), terminZielToplam(rx)], [null, 10], grund);
    assert.match(html(rx), /Begründet: 15 von höchstens 70 Tagen/);
    assert.doesNotMatch(html(rx), /data-pause-eintragen/);
  }
});

test('Zwei Pausen: 40 und 30 Tage gehen, 40 und 31 sperren trotz Grund', () => {
  const zwei = (/** @type {string} */ letzter) => vo(['2026-08-03', '2026-09-12', letzter], { unterbrechungen: [{ von: '2026-08-03', bis: '2026-09-12', grund: 'F' }, { von: '2026-09-12', bis: letzter, grund: 'K' }] });
  assert.deepEqual([ergoSperre(zwei('2026-10-12')), pausenLage(zwei('2026-10-12'))?.summe], [null, 70]);
  assert.equal(ergoSperre(zwei('2026-10-13'))?.sperre.grund, 'pausensumme');
});

test('Keine Eingabe ohne lange Pause, bei Blanko, privat und anderen Fachbereichen', () => {
  assert.equal(html(vo([...VIER, '2026-11-09'])), '');
  for (const mehr of [{ is_blanko: true }, { rezeptart: 'privat' }, { therapie_bereich: 'physio' }, { therapie_bereich: 'stimme' }, { therapie_bereich: 'podo' }]) {
    assert.equal(html(vo([...VIER, PAUSE.bis], mehr)), '', JSON.stringify(mehr));
  }
});

test('Termin danach geändert: Eintrag bleibt sichtbar, zählt nicht und lässt sich entfernen', () => {
  const h = html(vo([...VIER, '2026-11-12'], { unterbrechungen: [{ ...PAUSE, grund: 'K' }] }));
  assert.match(h, /Zählt nicht mehr/); assert.match(h, /data-pause-weg="2026-10-26"/); assert.match(h, /data-bis="2026-11-12"/);
});

test('Nach der Abrechnung nur noch lesen', () => {
  for (const mehr of [{ belegnummer: '1' }, { abrechnung_id: 'a' }, { extern_abgerechnet_am: '2026-12-01' }, { status: 'billed' }]) {
    assert.doesNotMatch(html(vo([...VIER, PAUSE.bis], mehr)), /<button|<select/);
    assert.doesNotMatch(html(vo([...VIER, PAUSE.bis], { ...mehr, unterbrechungen: [{ ...PAUSE, grund: 'K' }] })), /<button|<select/);
  }
});

/** Merkt sich Aufrufe wie supabase-js. @param {any} [antwort] */
function db(antwort = {}) {
  /** @type {any[]} */ const log = [];
  const kette = (/** @type {string} */ art) => { const q = { eq: (/** @type {any[]} */ ...a) => { log.push([art, 'eq', ...a]); return q; }, neq: (/** @type {any[]} */ ...a) => { log.push([art, 'neq', ...a]); return q; },
    select: () => q, then: (/** @type {any} */ ja) => Promise.resolve({ data: null, error: null, ...antwort[art] }).then(ja) }; return q; };
  return { log, from: (/** @type {string} */ t) => ({ insert: (/** @type {any} */ z) => { log.push(['insert', t, z]); return kette('insert'); }, delete: () => { log.push(['delete', t]); return kette('delete'); } }) };
}

test('Speichern: nur Verordnung, Zeitraum und Grund; Fehler in Klartext', async () => {
  const sb = db();
  assert.deepEqual(await pausengrundEintragen(sb, { prescriptionId: 'rx', ...PAUSE, grund: 'K' }), { ok: true });
  assert.deepEqual(sb.log.find((l) => l[0] === 'insert'), ['insert', 'prescription_unterbrechungen', { prescription_id: 'rx', ...PAUSE, grund: 'K' }]);
  assert.ok(sb.log.some((l) => l[1] === 'neq' && l[2] === 'bis' && l[3] === PAUSE.bis), 'ein passender Eintrag wird nie gelöscht');
  const leer = db();
  for (const grund of ['', 'X', 'toString']) assert.match((await pausengrundEintragen(leer, { prescriptionId: 'rx', ...PAUSE, grund })).fehler || '', /zuerst einen Grund/);
  assert.deepEqual(leer.log, [], 'ohne Grund kein Zugriff');
  assert.match((await pausengrundEintragen(db({ insert: { error: { code: 'PT409', message: 'ABGERECHNET' } } }), { prescriptionId: 'rx', ...PAUSE, grund: 'K' })).fehler || '', /schon abgerechnet/);
  assert.match((await pausengrundEntfernen(db({ delete: { data: [] } }), { prescriptionId: 'rx', von: PAUSE.von })).fehler || '', /nicht gefunden/);
  assert.deepEqual(await pausengrundEntfernen(db({ delete: { data: [{ id: 'u' }] } }), { prescriptionId: 'rx', von: PAUSE.von }), { ok: true });
});

test('Beiblatt nennt Pause und Buchstaben, ohne Grund nichts', () => {
  const blatt = (/** @type {any[]} */ unterbrechungen) => beiblattHtml({ rx: vo([...VIER, PAUSE.bis], { unterbrechungen }), praxis: {}, jetzt: new Date('2026-11-20T10:00:00Z') });
  assert.match(blatt([{ ...PAUSE, grund: 'K' }]), /Grund der Pause über 14 Tage: 26\.10\.2026 bis 10\.11\.2026: K\./);
  assert.doesNotMatch(blatt([]), /Grund der Pause/);
});

test('Wächter: Wer Entlassfelder oder die ganze Zeile mit Sitzungen lädt, lädt auch die Pausengründe', () => {
  const wurzel = fileURLToPath(new URL('..', import.meta.url));
  const JOIN = 'unterbrechungen:prescription_unterbrechungen(von,bis,grund)';
  assert.ok(SPERR_FELDER.includes(JOIN));
  // Diese Abfragen urteilen nicht über Pausen: Maske, Speichern einer Verordnung, Mengenklärung.
  const OHNE = ['module/rezept-entlass.js', 'api-backend/server.js', 'api-backend/lib/mengen-klaerung.js'];
  const dateien = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'dashboard.js', 'module/*.js', 'api-backend/**/*.js'], { cwd: wurzel, encoding: 'utf8' }).split('\n')
    .filter((d) => d && !/\.test\.js$|__tests__|node_modules/.test(d) && !OHNE.includes(d));
  let gefunden = 0;
  for (const d of dateien) {
    const text = readFileSync(wurzel + d, 'utf8').replace(/^\s*(?:\/?\*\*? .*|\/\/.*)$/gm, '');   // ohne Kommentarzeilen
    for (const m of text.matchAll(/is_blanko[^;]{0,400}?entlassmanagement, ?entlassungsdatum|' entlassmanagement, entlassungsdatum|`entlassmanagement, entlassungsdatum|(?:is_lhb_bvb|ergaenzend_position), entlassmanagement, ?entlassungsdatum|is_dringend, ?entlassmanagement, ?entlassungsdatum/g)) {
      const danach = text.slice(m.index + m[0].length, m.index + m[0].length + 80);
      if (!/^[,' ]/.test(danach) || /^\s*[:}=]/.test(danach)) continue;
      gefunden++;
      assert.ok(danach.includes('prescription_unterbrechungen'), `${d}: ${m[0].slice(-60)} ohne Pausengründe`);
    }
    for (const m of text.matchAll(/\*,[^`]{0,600}prescription_sessions \(\s*(?:\$\{SOLL_SITZUNGSFELDER\}|id, session_number, status, done_at)/g)) {
      gefunden++;
      assert.ok(m[0].includes(JOIN), `${d}: ganze Zeile ohne Pausengründe`);
    }
  }
  assert.ok(gefunden >= 14, `nur ${gefunden} Stellen erkannt`);
});

test('Schiene 15 Tage nach dem letzten Termin: Grund lässt sich eintragen, bei 14 Tagen nicht nötig', () => {
  const h = html(vo(VIER, { schienen: [{ abgegeben_am: '2026-11-10' }] }));
  assert.match(h, /data-pause-eintragen data-von="2026-10-26" data-bis="2026-11-10"/);
  assert.match(html(vo(VIER, { schienen: [{ abgegeben_am: '2026-11-10' }], unterbrechungen: [{ ...PAUSE, grund: 'K' }] })), /Begründet: 15/);
  assert.equal(html(vo(VIER, { schienen: [{ abgegeben_am: '2026-11-09' }] })), '');
});
