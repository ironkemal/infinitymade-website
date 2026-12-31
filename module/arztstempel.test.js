import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arztKontaktFuer, merkeArztKontakt, stempelAus } from './arztstempel.js';
import { scanVersionAus } from './scan-version.js';

const orte = async (plz) => (plz === '53721' ? 'Siegburg' : '');
const s = (...t) => stempelAus(t.map((text) => ({ text, sicher: 0.95 })), orte);

test('Stempel: Nummern, Telefon und Anschrift', async () => {
  assert.deepEqual(await s('271234500', 'Dr. med. Eva Beispiel', 'Fachärztin für Orthopädie', 'Musterweg 1a', '53721 Siegburg', 'Tel.: 02241 / 123-45', 'Fax 02241/12346', 'LANR:123456601'),
    { lanr: '123456601', telefon: '02241/123-45', fax: '02241/12346', bsnr: '271234500', adresse: 'Musterweg 1a, 53721 Siegburg' });
  assert.equal((await s('Muster Str. 12, 53721 Siegburg')).adresse, 'Muster Str. 12, 53721 Siegburg');
  assert.equal((await s('BSNR:271234500')).bsnr, '271234500');
});

test('Stempel: Unsicheres bleibt weg', async () => {
  assert.deepEqual(await s('LANR:123456701', '53721 Siegburg', 'Tel. 12'), {}, 'falsche Prüfziffer, Ort ohne Straße, zu kurze Nummer');
  assert.deepEqual(await s('271234500', '271234511'), {}, 'zwei Nummern ohne Beschriftung');
  assert.equal((await s('Musterweg 1', '99999 Nirgendwo')).adresse, undefined);
  assert.equal((await s('Telefax: 02241/12346')).telefon, undefined);
  assert.deepEqual(await stempelAus([{ text: 'Tel. 02241/12345', sicher: 0.6 }], orte), {});
});

test('Scan-Version kommt aus der geladenen Datei', () => {
  assert.equal(scanVersionAus('https://x/module/scan-version.js?v=20261231f'), '31.12.2026-f');
  assert.equal(scanVersionAus('https://x/module/scan-version.js'), 'lokal');
});

test('Kontakt vom Stempel ergänzt nur Leeres und nur beim selben Arzt', () => {
  const vorher = globalThis.document; globalThis.document = /** @type {any} */ ({ getElementById: () => null });
  try {
    const L = '123456601', stempel = { telefon: '02241/12345', adresse: 'Musterweg 1, 53721 Siegburg' };
    merkeArztKontakt({ lanr: L, stempel });
    assert.deepEqual(arztKontaktFuer(L, []), stempel, 'neuer Arzt');
    assert.deepEqual(arztKontaktFuer(L, [{ lanr: L, telefon: '0228 999999' }]), { adresse: stempel.adresse }, 'gepflegte Nummer bleibt');
    assert.deepEqual(arztKontaktFuer('999999999', []), {}, 'andere LANR eingetippt');
    assert.deepEqual(arztKontaktFuer(L, null), {}, 'Register nicht geladen');
    merkeArztKontakt(null); assert.deepEqual(arztKontaktFuer(L, []), {}, 'nächste Verordnung');
  } finally { globalThis.document = vorher; }
  assert.match(readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8'), /resolveArzt\(\{ \.\.\.arztKontaktFuer\(arztLanrRaw/);
});
