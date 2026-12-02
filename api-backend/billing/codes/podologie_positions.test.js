import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PODOLOGIE_NAGELSPANGE_STICHTAG,
  findPodologiePosition,
  getPodologiePositionenFuerDiagnosegruppe,
  istPodologiePositionZulaessigFuerVerordnung,
} from './podologie_positions.js';

const ALTE_NAGELSPANGE = ['78210', '78220', '78230', '78300', '78400'];
const NEUE_NAGELSPANGE = ['78610', '78620'];
const UNABHAENGIG_UI1 = ['78100', '78110', '78510', '78520'];

test('Alt-Nagelspangen (78210–78400) haben lückenlose 2025er- und 2026er-Preisfenster nach Behandlungsdatum', () => {
  assert.equal(PODOLOGIE_NAGELSPANGE_STICHTAG, '2025-10-01');

  // Vorher bestand hier eine Lücke (2025-10-01 bis 2026-06-30 -> null)
  for (const code of ALTE_NAGELSPANGE) {
    const p25Nov = findPodologiePosition(code, '2025-11-15', { verordnungsdatum: '2025-09-15' });
    const p26Jun = findPodologiePosition(code, '2026-06-30', { verordnungsdatum: '2025-09-30' });
    const p26Jul = findPodologiePosition(code, '2026-07-01', { verordnungsdatum: '2025-09-15' });
    assert.ok(p25Nov, `${code} am 2025-11-15 muss im 2025er Preisfenster liegen`);
    assert.ok(p26Jun, `${code} am 2026-06-30 muss im 2025er Preisfenster liegen`);
    assert.ok(p26Jul, `${code} am 2026-07-01 muss im 2026er Preisfenster liegen`);
    assert.ok(p26Jul.preis > p25Nov.preis, `${code}: 2026er Vertragspreis muss über 2025 liegen`);
  }

  // Konkrete Stichprobe gegen Podologie Anlage 2 (§ 2 Abs. 2 lit. b vs. § 3 Abs. 2 lit. b)
  assert.equal(findPodologiePosition('78210', '2025-11-15', { verordnungsdatum: '2025-09-30' })?.preis, 99.04);
  assert.equal(findPodologiePosition('78210', '2026-08-10', { verordnungsdatum: '2025-09-30' })?.preis, 101.65);
  assert.equal(findPodologiePosition('78220', '2026-08-10', { verordnungsdatum: '2025-09-30' })?.zuzahlung, null);
});

test('Systemwechsel Nagelspange richtet sich am Stichtag 01.10.2025 nach dem Verordnungsdatum (Vertrag § 3a/§ 3b)', () => {
  // Alte Verordnung (<= 2025-09-30) behandelt im August 2026: nur Alt-Codes + unabhängige Codes
  for (const code of ALTE_NAGELSPANGE) {
    const pos = findPodologiePosition(code, '2026-08-10');
    assert.equal(istPodologiePositionZulaessigFuerVerordnung(pos, '2025-09-30'), true);
    assert.equal(istPodologiePositionZulaessigFuerVerordnung(pos, '2025-10-01'), false);
    assert.equal(findPodologiePosition(code, '2026-08-10', { verordnungsdatum: '2025-10-01' }), null);
  }

  for (const code of NEUE_NAGELSPANGE) {
    const pos = findPodologiePosition(code, '2026-08-10');
    assert.equal(istPodologiePositionZulaessigFuerVerordnung(pos, '2025-09-30'), false);
    assert.equal(istPodologiePositionZulaessigFuerVerordnung(pos, '2025-10-01'), true);
    assert.equal(findPodologiePosition(code, '2026-08-10', { verordnungsdatum: '2025-09-30' }), null);
    assert.equal(findPodologiePosition(code, '2026-08-10', { verordnungsdatum: '2025-10-01' })?.hpnr, code);
  }

  // Unabhängig vom Verordnungsdatum (Anlage 2 lit. d)
  for (const code of [...UNABHAENGIG_UI1, '78530']) {
    const pos = findPodologiePosition(code, '2026-08-10');
    assert.equal(istPodologiePositionZulaessigFuerVerordnung(pos, '2025-09-15'), true);
    assert.equal(istPodologiePositionZulaessigFuerVerordnung(pos, '2026-08-01'), true);
  }
});

test('getPodologiePositionenFuerDiagnosegruppe trennt Behandlungsdatum (Preisfenster) und Verordnungsdatum (Positionssystem)', () => {
  // Alte Verordnung vom 15.09.2025, Behandlung am 10.08.2026 -> 2026er Preise, aber Alt-System 78210–78400
  const alt2026 = getPodologiePositionenFuerDiagnosegruppe('UI1', '2026-08-10', { verordnungsdatum: '2025-09-15' });
  const altCodes = new Set(alt2026.map(p => p.hpnr));
  for (const c of [...ALTE_NAGELSPANGE, ...UNABHAENGIG_UI1]) assert.ok(altCodes.has(c), `erwartet ${c}`);
  for (const c of NEUE_NAGELSPANGE) assert.ok(!altCodes.has(c), `darf ${c} nicht enthalten`);
  assert.equal(alt2026.find(p => p.hpnr === '78210')?.preis, 101.65);

  // Neue Verordnung vom 01.10.2025, Behandlung am 15.11.2025 -> 2025er Preise, Neu-System 78610/78620
  const neu2025 = getPodologiePositionenFuerDiagnosegruppe('UI1', '2025-11-15', { verordnungsdatum: '2025-10-01' });
  const neuCodes = new Set(neu2025.map(p => p.hpnr));
  for (const c of [...NEUE_NAGELSPANGE, ...UNABHAENGIG_UI1]) assert.ok(neuCodes.has(c), `erwartet ${c}`);
  for (const c of ALTE_NAGELSPANGE) assert.ok(!neuCodes.has(c), `darf ${c} nicht enthalten`);
  assert.equal(neu2025.find(p => p.hpnr === '78610')?.preis, 55.90);

  // Abwärtskompatibilität ohne opts.verordnungsdatum -> Referenzdatum = Behandlungsdatum
  const standard2026 = getPodologiePositionenFuerDiagnosegruppe('UI1', '2026-08-10');
  const stdCodes = new Set(standard2026.map(p => p.hpnr));
  assert.ok(stdCodes.has('78610'));
  assert.ok(!stdCodes.has('78210'));
});
