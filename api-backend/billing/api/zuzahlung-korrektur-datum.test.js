// Korrektur-Vorschau: nicht erbrachte Einheiten fruehestens heute (Preisfenster + Blattgebuehr, #415).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'http://zuzahlung-korrektur.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-service-key';
const { betragFuerEinheiten } = await import('./zuzahlung.routes.js');

const RX = { ausstellungsdatum: '2026-12-28', heilmittel_position: 'X0501', heilmittel_items: [], zuzahlung_befreit: false, befreiungen: [], prescription_sessions: [] };
const LEAD = { geburtsdatum: '1970-01-01' };
// 6 × KG: 2026 → 6×2,96 + 10 = 27,76; 2027 → 6×3,05 + 15 = 33,30
const fall = (heute, sessions = []) => betragFuerEinheiten({ rx: { ...RX, prescription_sessions: sessions }, lead: LEAD, sector: 'physiotherapy', einheiten: 6, heute });

test('nichts erbracht, heute vor Ausstellungsdatum → Ausstellungsdatum (2026)', () => {
  assert.equal(fall('2026-12-09').betrag, 27.76);
});

test('nichts erbracht, heute im Januar 2027 → Preise 2027 und 15 € Pauschale', () => {
  const r = fall('2027-01-10');
  assert.equal(r.betrag, 33.3);
  assert.equal(r.preisProEinheit, 30.47);
});

test('erste Sitzung erbracht 2026 → Pauschale 10 €, offene Einheiten zu Preisen von heute', () => {
  const r = fall('2027-01-10', [{ status: 'done', done_at: '2026-12-30T09:00:00Z', heilmittel_index: 0 }]);
  // 1×2,96 + 5×3,05 + 10 = 28,21
  assert.equal(r.betrag, 28.21);
});
