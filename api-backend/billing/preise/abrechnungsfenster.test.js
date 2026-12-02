import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePreis } from './resolver.js';

test('Abrechnung taxiert KG aus gültigem Vertrag: 29,63 / 2,96 EUR', () => {
  const r = resolvePreis({ bereich: 'physiotherapie', code: '20501', datum: '2026-08-10', abrechnung: true });
  assert.equal(r.preis_eur, 29.63);
  assert.equal(r.zuzahlung_eur, 2.96);
});

test('Abrechnung sperrt fehlenden/unmöglichen Leistungstag und unbekannte Position', () => {
  for (const datum of [null, '', '2026-02-30']) {
    assert.throws(() => resolvePreis({ code: '20501', datum, abrechnung: true }), { code: 'PREIS_LEISTUNGSDATUM_UNGUELTIG', status: 422 });
  }
  assert.throws(() => resolvePreis({ code: '99999', datum: '2026-08-10', abrechnung: true }), { code: 'PREIS_POSITION_UNBEKANNT', status: 422 });
});

test('Preisvorschau darf historisches Ersatzfenster zeigen, Abrechnung sperrt es', () => {
  const opts = { bereich: 'physiotherapie', code: '20501', datum: '2020-01-01' };
  assert.equal(resolvePreis(opts).ausserhalb_preisfenster, true);
  assert.throws(() => resolvePreis({ ...opts, abrechnung: true }), { code: 'PREIS_FENSTER_FEHLT', status: 422 });
});

test('Numerische Position einer anderen Leistungserbringergruppe wird nicht umtaxiert', () => {
  assert.throws(() => resolvePreis({ code: '10501', abrechnungscode: '22', datum: '2026-08-10', abrechnung: true }),
    { code: 'PREIS_POSITION_FALSCHE_LE_GRUPPE', status: 422 });
});

test('Podologie Nagelspange: Positionssystem nach Verordnungsdatum, Preis nach Behandlungsdatum (§ 3a/§ 3b)', () => {
  // Alte Verordnung (15.09.2025), Behandlung im Nov. 2025 (2025er Preis) und Aug. 2026 (2026er Preis)
  const alt2025 = resolvePreis({
    bereich: 'podologie', code: '78210', datum: '2025-11-15', verordnungsdatum: '2025-09-15', abrechnung: true,
  });
  assert.equal(alt2025.preis_eur, 99.04);
  assert.equal(alt2025.zuzahlung_eur, 9.90);
  assert.equal(alt2025.verordnungssystem_passt, true);

  const alt2026 = resolvePreis({
    bereich: 'podologie', code: '78210', datum: '2026-08-10', verordnungsdatum: '2025-09-30', abrechnung: true,
  });
  assert.equal(alt2026.preis_eur, 101.65);
  assert.equal(alt2026.verordnungssystem_passt, true);

  // Neue Position 78610 auf alter Verordnung (<= 30.09.2025) -> in Abrechnung 422 gesperrt
  assert.throws(
    () => resolvePreis({ bereich: 'podologie', code: '78610', datum: '2026-08-10', verordnungsdatum: '2025-09-30', abrechnung: true }),
    { code: 'PREIS_POSITION_VERORDNUNGSDATUM', status: 422 }
  );

  // Alte Position 78210 auf neuer Verordnung (>= 01.10.2025) -> in Abrechnung 422 gesperrt, Vorschau markiert Konflikt
  const vorschau = resolvePreis({ bereich: 'podologie', code: '78210', datum: '2026-08-10', verordnungsdatum: '2025-10-01' });
  assert.equal(vorschau.verordnungssystem_passt, false);
  assert.throws(
    () => resolvePreis({ bereich: 'podologie', code: '78210', datum: '2026-08-10', verordnungsdatum: '2025-10-01', abrechnung: true }),
    { code: 'PREIS_POSITION_VERORDNUNGSDATUM', status: 422 }
  );
});
