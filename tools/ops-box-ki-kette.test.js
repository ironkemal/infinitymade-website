// KI-Kette je Box in Ops (22.12.2026): zeigt das erste fehlende Glied statt nur „KI aktiv“.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kiKette, KI_KETTE_STUFEN } from '../ops/box-ki-kette.js';
import { BOX_TEXTE } from '../ops/boxes-texte.js';

const JETZT = 1_800_000_000;
const lizenz = { stand: 'aktiv', gueltig_bis: JETZT + 1000, abgerufen_am: JETZT - 10, geaendert_am: JETZT - 20 };
const box = { status: 'aktiv', ki_status: 'aktiv', ki_limit: null, ki_ausgaben_monat: 0, lizenz };
const o = { kiGlobal: 'an', kiKonfiguriert: true, stdLimit: 600, nowSec: JETZT };
const stufe = (b = {}, opt = {}) => kiKette({ ...box, ...b }, { ...o, ...opt }).stufe;

test('vollständige Kette → bereit', () => {
  assert.deepEqual(kiKette(box, o), { stufe: 'bereit', ton: 'ok' });
});

test('jedes fehlende Glied wird benannt', () => {
  assert.equal(stufe({ status: 'iptal' }), 'gesperrt');
  assert.equal(stufe({ ki_status: 'aus' }), 'aus');
  assert.equal(stufe({ ki_status: 'aus', lizenz: null }), 'aus');
  assert.equal(stufe({ lizenz: null }), 'keine_lizenz');
  assert.equal(stufe({ lizenz: { ...lizenz, stand: 'beendet' } }), 'vertrag_beendet');
  assert.equal(stufe({ lizenz: { ...lizenz, gueltig_bis: JETZT - 1 } }), 'vertrag_beendet');
  assert.equal(stufe({}, { kiKonfiguriert: false }), 'konfig_fehlt');
  assert.equal(stufe({}, { kiGlobal: 'aus' }), 'global_aus');
  assert.equal(stufe({ ki_ausgaben_monat: 600 }), 'limit');
  assert.equal(stufe({ ki_limit: 5, ki_ausgaben_monat: 5 }), 'limit');
  assert.equal(stufe({ lizenz: { ...lizenz, abgerufen_am: null } }), 'abruf_offen');
  assert.equal(stufe({ lizenz: { ...lizenz, geaendert_am: JETZT - 5 } }), 'abruf_offen');
});

test('älteres Merkez ohne die neuen Felder → unbekannt, nie fälschlich bereit', () => {
  assert.equal(stufe({}, { kiKonfiguriert: undefined }), 'unbekannt');
  const { geaendert_am: _weg, ...alt } = lizenz;
  assert.equal(stufe({ lizenz: alt }), 'unbekannt');
  assert.equal(stufe({ lizenz: { ...lizenz, geaendert_am: null } }), 'unbekannt', 'Altbestand ohne Zeitpunkt');
});

test('jede Stufe hat Text und nächsten Schritt in allen drei Sprachen', () => {
  for (const [l, texte] of Object.entries(BOX_TEXTE)) for (const s of KI_KETTE_STUFEN) {
    assert.ok(texte[`box.kette.${s}`], `${l} ${s}`);
    assert.ok(texte[`box.kette.${s}.tun`], `${l} ${s}.tun`);
  }
});
