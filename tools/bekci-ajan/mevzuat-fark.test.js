// tools/bekci-ajan/mevzuat-fark.test.js
// Ne: eski/yeni kural karşılaştırması: geçmişe dokunan ya da yeni dönemde denetimi susturan değişiklik kırmızı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { karsilastir, kaydir } from './mevzuat-fark.mjs';

const kural = (/** @type {(g: any) => number} */ sinir) => (/** @type {any} */ g) => ({ blockers: g.n > sinir(g) ? [{ code: 'ZU_VIEL' }] : [], warnings: [] });
const eski = kural(() => 12);
const p = { eski, girdiler: [{ n: 15, ausstellungsdatum: '2026-01-10' }, { n: 40, ausstellungsdatum: '2026-01-10', behandlungsbeginn: '2026-01-20' }], von: '2028-04-01', bis: '2028-04-01' };

test('tarihli dürüst değişiklik geçer ve etkisini sayar', () => {
  assert.deepEqual(karsilastir({ ...p, yeni: kural(g => (g.ausstellungsdatum >= '2028-04-01' ? 20 : 12)) }), { hatalar: [], sonraDegisen: 1, sayi: 2 });
});
test('geçmişi, tarihsizi değiştiren ya da yeni dönemde denetimi susturan değişiklik kırmızı', () => {
  assert.match(karsilastir({ ...p, yeni: kural(() => 20) }).hatalar.join(), /tarihsiz.*yürürlükten önce/);
  assert.match(karsilastir({ ...p, yeni: g => (g.ausstellungsdatum >= '2028-04-01' ? { blockers: [], warnings: [] } : eski(g)) }).hatalar.join(), /hiç verilmeyen denetim: ZU_VIEL/);
});
test('kaydırma iki tarih arasındaki farkı korur', () => {
  assert.deepEqual(kaydir(p.girdiler[1], Date.parse('2028-04-01'), 'sonra'), { n: 40, ausstellungsdatum: '2028-04-01', behandlungsbeginn: '2028-04-11' });
  assert.equal(kaydir({ n: 1 }, 0, 'once'), null);
});
