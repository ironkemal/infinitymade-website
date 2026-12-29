import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BG_BEGINN_TAGE,
  BG_BEGINN_DRINGEND_TAGE,
  BG_GUELTIG_MONATE,
  BG_LANGZEIT_PAUSE_TAGE,
  BG_TARIF_FEHLT_TEXT,
  istErgoBg,
  istBgLangzeit,
  istGkvLeistung,
  bgBezugsdatum,
  bgBeginnFrist,
  bgGueltigBis,
  bgLangzeitPause,
  bgVerordnungHinweise,
} from './ergo-bg.js';
import { resolvePreis } from '../billing/preise/resolver.js';
import { loeseSitzungenAuf } from '../billing/zuzahlung/verordnung-soll.js';
import { preflight } from '../billing/dta/preflight.js';
import { validateRezept } from '../ai/validators/validate.js';
import { pruefungNachArt } from './rezept-felder.js';

test('Konstanten entsprechen DGUV Handlungsanleitung Teil B (Stand 2026-01)', () => {
  assert.equal(BG_BEGINN_TAGE, 14);
  assert.equal(BG_BEGINN_DRINGEND_TAGE, 7);
  assert.equal(BG_GUELTIG_MONATE, 2);
  assert.equal(BG_LANGZEIT_PAUSE_TAGE, 28);
});

test('istErgoBg greift nur bei Ergotherapie mit rezeptart bg', () => {
  assert.equal(istErgoBg({ therapie_bereich: 'ergo', rezeptart: 'bg' }), true);
  assert.equal(istErgoBg({ therapie_bereich: 'ergotherapie', rezeptart: 'BG' }), true);
  assert.equal(istErgoBg({ bereich: 'ergotherapie', rezeptart: 'bg' }), true);
  assert.equal(istErgoBg({ therapie_bereich: 'ergo', rezeptart: 'kassen' }), false);
  assert.equal(istErgoBg({ therapie_bereich: 'ergo', rezeptart: 'privat' }), false);
  assert.equal(istErgoBg({ therapie_bereich: 'ergo' }), false);
  assert.equal(istErgoBg({ therapie_bereich: 'physio', rezeptart: 'bg' }), false);
  assert.equal(istErgoBg({ therapie_bereich: 'podo', rezeptart: 'bg' }), false);
  assert.equal(istErgoBg({ therapie_bereich: 'logo', rezeptart: 'bg' }), false);
});

test('bgBeginnFrist: 14 Tage normal, 7 Tage dringend, Feld 8 oder ersatzweise Ausstellung', () => {
  const normal = bgBeginnFrist({ ausstellungsdatum: '2026-10-01', is_dringend: false });
  assert.deepEqual(normal, { frist: '2026-10-15', tage: 14, bezugsdatum: '2026-10-01', ersatzweise: true });

  const dringend = bgBeginnFrist({ ausstellungsdatum: '2026-10-01', is_dringend: true });
  assert.deepEqual(dringend, { frist: '2026-10-08', tage: 7, bezugsdatum: '2026-10-01', ersatzweise: true });

  const mitFeld8 = bgBeginnFrist({ ausstellungsdatum: '2026-10-01', angegebener_beginn: '2026-10-05', is_dringend: false });
  assert.deepEqual(mitFeld8, { frist: '2026-10-19', tage: 14, bezugsdatum: '2026-10-05', ersatzweise: false });

  assert.deepEqual(bgBezugsdatum({ ausstellungsdatum: '2026-10-01' }), { datum: '2026-10-01', ersatzweise: true });
});

test('bgGueltigBis: 2 Kalendermonate nach Bezugsdatum, Monatsende nach BGB § 188 Abs. 3', () => {
  assert.deepEqual(bgGueltigBis({ ausstellungsdatum: '2026-10-01' }), {
    bis: '2026-12-01', bezugsdatum: '2026-10-01', ersatzweise: true,
  });
  assert.deepEqual(bgGueltigBis({ ausstellungsdatum: '2026-12-31' }), {
    bis: '2027-02-28', bezugsdatum: '2026-12-31', ersatzweise: true,
  });
  assert.deepEqual(bgGueltigBis({ ausstellungsdatum: '2026-10-01', angegebener_beginn: '2026-10-10' }), {
    bis: '2026-12-10', bezugsdatum: '2026-10-10', ersatzweise: false,
  });
});

test('Langzeitverordnung: Erkennung, Kostenzusage und Pause > 4 Wochen (28 Tage ok, 29 Tage Warnung)', () => {
  assert.equal(istBgLangzeit({ is_lhb_bvb: true }), true);
  assert.equal(istBgLangzeit({ rezept_typ: 'lhb_bvb' }), true);
  assert.equal(istBgLangzeit({ hinweise: 'Langzeitverordnung Feld 9' }), true);
  assert.equal(istBgLangzeit({ hinweise: 'Regelverordnung' }), false);

  assert.equal(bgLangzeitPause(['2026-10-01', '2026-10-29']), null);
  const pause29 = bgLangzeitPause(['2026-10-01', '2026-10-30']);
  assert.deepEqual(pause29, { von: '2026-10-01', bis: '2026-10-30', tage: 29, laufend: false });

  assert.equal(bgLangzeitPause(['2026-10-01'], { heute: '2026-10-29' }), null);
  const laufend29 = bgLangzeitPause(['2026-10-01'], { heute: '2026-10-30' });
  assert.deepEqual(laufend29, { von: '2026-10-01', bis: '2026-10-30', tage: 29, laufend: true });
});

test('bgVerordnungHinweise: sammelt Beginn-, Gültigkeits- und Langzeit-Warnungen mit Hinweis auf fehlendes Feld 8', () => {
  const rxNormal = {
    therapie_bereich: 'ergo', rezeptart: 'bg', ausstellungsdatum: '2026-10-01',
    is_dringend: false, behandlungsbeginn: null,
  };
  const hTag14 = bgVerordnungHinweise(rxNormal, { heute: '2026-10-15' });
  assert.equal(hTag14.some((h) => h.code === 'BG_BEGINN_VERSAEUMT'), false);

  const hTag15 = bgVerordnungHinweise(rxNormal, { heute: '2026-10-16' });
  const w15 = hTag15.find((h) => h.code === 'BG_BEGINN_VERSAEUMT');
  assert.ok(w15);
  assert.match(w15.msg, /14 Tage/);
  assert.match(w15.msg, /Feld 8|Ausstellung/);

  const rxDringend = { ...rxNormal, is_dringend: true };
  assert.equal(bgVerordnungHinweise(rxDringend, { heute: '2026-10-08' }).some((h) => h.code === 'BG_BEGINN_VERSAEUMT'), false);
  const w8 = bgVerordnungHinweise(rxDringend, { heute: '2026-10-09' }).find((h) => h.code === 'BG_BEGINN_VERSAEUMT');
  assert.ok(w8);
  assert.match(w8.msg, /7 Tage/);

  const rxGueltig = { ...rxNormal, behandlungsbeginn: '2026-10-05' };
  assert.equal(bgVerordnungHinweise(rxGueltig, { heute: '2026-12-01' }).some((h) => h.code === 'BG_GUELTIGKEIT_ABGELAUFEN'), false);
  const w2m = bgVerordnungHinweise(rxGueltig, { heute: '2026-12-02' }).find((h) => h.code === 'BG_GUELTIGKEIT_ABGELAUFEN');
  assert.ok(w2m);
  assert.match(w2m.msg, /2 Monate/);
  assert.match(w2m.msg, /01\.12\.2026/);

  const rxLangzeit = {
    ...rxNormal, behandlungsbeginn: '2026-10-05', is_lhb_bvb: true, bg_kostenzusage_datum: null,
  };
  const hLz = bgVerordnungHinweise(rxLangzeit, { heute: '2026-11-10', termine: ['2026-10-05', '2026-11-03'] });
  assert.ok(hLz.some((h) => h.code === 'BG_LANGZEIT_KOSTENZUSAGE'));
  const wPause = hLz.find((h) => h.code === 'BG_LANGZEIT_PAUSE');
  assert.ok(wPause);
  assert.match(wPause.msg, /29 Tage/);
  assert.match(wPause.msg, /4 Wochen/);
  // Langzeitverordnung läuft bis 6 Monate, nicht nach 2 Monaten
  assert.equal(bgVerordnungHinweise({ ...rxLangzeit, bg_kostenzusage_datum: '2026-10-01' }, { heute: '2026-12-05', termine: ['2026-10-05', '2026-11-01', '2026-11-25'] }).some((h) => h.code === 'BG_GUELTIGKEIT_ABGELAUFEN'), false);
});

test('istGkvLeistung trennt GKV-Katalogdienste von selbst eingetragenen Leistungen', () => {
  assert.equal(istGkvLeistung({ is_gkv: true, price: 59.27 }), true);
  assert.equal(istGkvLeistung({ gkv_position_nr: 'X4102', price: 59.27 }), true);
  assert.equal(istGkvLeistung({ is_gkv: false, gkv_position_nr: null, price: 65 }), false);
  assert.equal(istGkvLeistung({ title: 'BG Einzelbehandlung', price: 65 }), false);
});

test('resolvePreis hält bei Ergo BG klar an statt § 125 Kassenpreis zu nehmen; andere Bereiche unverändert', () => {
  assert.throws(
    () => resolvePreis({ bereich: 'ergo', code: '54102', datum: '2026-10-01', rezeptart: 'bg' }),
    (err) => err.status === 422 && err.code === 'PREIS_DGUV_FEHLT' && err.message.includes('DGUV')
  );
  // Kassen-Ergo, Physio, Podo, Logo bleiben unverändert
  assert.ok(resolvePreis({ bereich: 'ergo', code: '54102', datum: '2026-10-01', rezeptart: 'kassen' }).preis_eur > 0);
  assert.ok(resolvePreis({ bereich: 'ergo', code: '54102', datum: '2026-10-01' }).preis_eur > 0);
  assert.ok(resolvePreis({ bereich: 'physio', code: '20501', datum: '2026-10-01', rezeptart: 'bg' }).preis_eur > 0);
  assert.ok(resolvePreis({ bereich: 'podo', code: '78010', datum: '2026-10-01', rezeptart: 'bg' }).preis_eur > 0);
  assert.ok(resolvePreis({ bereich: 'logo', code: '33102', datum: '2026-10-01', rezeptart: 'bg' }).preis_eur > 0);
  assert.ok(BG_TARIF_FEHLT_TEXT.includes('DGUV'));
});

test('GKV-DTA Preflight sperrt Ergo-BG hart mit S:01014', () => {
  const res = preflight({
    absender: { ik: '440123454' },
    empfaenger: { ik: '101575519', kostentraegerIk: '101575519' },
    rechnung: { nummer: 'RE-1', datum: '2026-10-20', vkz: '01' },
    prescriptions: [{
      rezeptart: 'bg',
      patient: { nachname: 'Muster', vorname: 'Max', geburtsdatum: '1980-01-01', kvnr: 'A123456789', versichertenstatus: '10000' },
      verordnung: {
        belegnummer: '1-1', ausstellungsdatum: '2026-10-01', diagnosegruppe: 'SB1', icd10: 'M25.5',
        kostentraegerIk: '101575519', krankenkasseIk: '101575519', lanr: '123456601', bsnr: '987654321',
        rezeptart: 'bg',
      },
      tarif: { abrechnungscode: '26', tarifkennzeichen: '00501' },
      sessions: [{ positionsnummer: '54102', datum: '2026-10-05', anzahl: 1, betrag: 59.27, zuzahlung: 5.93 }],
    }],
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.code === 'S:01014'));
});

test('validateRezept + pruefungNachArt: Ergo BG nutzt 14/7 Tage, 2 Monate Gültigkeit und warnt ohne zu blockieren', () => {
  const eingabe = {
    therapie_bereich: 'ergo',
    rezeptart: 'bg',
    ausstellungsdatum: '2026-10-01',
    behandlungsbeginn: '2026-10-16',
    is_dringend: false,
    anzahl_einheiten: 10,
    heilmittel: 'Motorisch-funktionelle Behandlung',
  };
  const v = pruefungNachArt(validateRezept(eingabe), { rezeptart: 'bg', anzahl: 10 });
  assert.equal(v.ok, true);
  assert.equal(v.computed.latest_start_date, '2026-10-15');
  assert.equal(v.computed.bg_gueltig_bis, '2026-12-01');
  const warn = v.warnings.find((w) => w.code === 'BG_BEGINN_VERSAEUMT');
  assert.ok(warn);
  assert.match(warn.msg, /14 Tage/);

  const dringend = pruefungNachArt(validateRezept({ ...eingabe, is_dringend: true, behandlungsbeginn: '2026-10-09' }), { rezeptart: 'bg', anzahl: 10 });
  assert.equal(dringend.ok, true);
  assert.equal(dringend.computed.latest_start_date, '2026-10-08');
  assert.ok(dringend.warnings.some((w) => w.code === 'BG_BEGINN_VERSAEUMT'));

  // Kassen-Ergo bleibt bei 28 Tagen (Tag 16 ist ok)
  const kasse = validateRezept({
    ...eingabe, rezeptart: 'kassen', diagnosegruppe: 'SB1', icd10: 'M25.5', leitsymptomatik: 'a', frequenz: '1-3x wöchentlich',
  });
  assert.equal(kasse.computed.latest_start_date, '2026-10-29');
  assert.equal(kasse.warnings.some((w) => w.code === 'START_AFTER_DEADLINE' || w.code === 'BG_BEGINN_VERSAEUMT'), false);
});

test('module/ergo-bg.js ist eine bytegleiche Kopie von api-backend/lib/ergo-bg.js', () => {
  const quelle = readFileSync(new URL('./ergo-bg.js', import.meta.url), 'utf8');
  const kopie = readFileSync(new URL('../../module/ergo-bg.js', import.meta.url), 'utf8');
  assert.equal(kopie, quelle);
});

test('Regelverordnung: behandlungsfreie Zeit über 14 Tage warnt, 14 Tage nicht; beendete Verordnungen altern nicht weiter', () => {
  const rx = { rezeptart: 'bg', therapie_bereich: 'ergo', ausstellungsdatum: '2026-10-01', behandlungsbeginn: '2026-10-05', status: 'in_therapy' };
  /** @param {any} r @param {any} o */
  const codes = (r, o) => bgVerordnungHinweise(r, o).map((h) => h.code);
  assert.deepEqual(codes(rx, { heute: '2026-10-19', termine: ['2026-10-05'] }), []);
  assert.deepEqual(codes(rx, { heute: '2026-10-20', termine: ['2026-10-05'] }), ['BG_PAUSE']);
  assert.deepEqual(codes(rx, { heute: '2026-10-21', termine: ['2026-10-05', '2026-10-20'] }), ['BG_PAUSE']);
  assert.deepEqual(codes({ ...rx, status: 'completed' }, { heute: '2027-03-01', termine: ['2026-10-05', '2026-10-12'] }), []);
  assert.deepEqual(codes({ ...rx, status: 'completed' }, { heute: '2027-03-01', termine: ['2026-10-05', '2026-10-20'] }), ['BG_PAUSE']);
  assert.deepEqual(codes({ ...rx, rezeptart: 'kassen' }, { heute: '2027-03-01', termine: ['2026-10-05'] }), []);
});

test('Soll und Kassendatei reichen die Verordnungsart an resolvePreis weiter: kein Kassenpreis für BG-Ergo', () => {
  const sitzungen = [{ id: 's1', done_at: '2026-10-05T10:00:00Z', code: '54102', art: 'vorrangig' }];
  const rx = { therapie_bereich: 'ergo', ausstellungsdatum: '2026-10-01' };
  assert.ok(loeseSitzungenAuf({ ...rx, rezeptart: 'kassen' }, { podo: false, sitzungen }, null)[0].preis_eur > 0);
  assert.throws(() => loeseSitzungenAuf({ ...rx, rezeptart: 'bg' }, { podo: false, sitzungen }, null),
    (/** @type {any} */ e) => e.status === 422 && e.code === 'PREIS_DGUV_FEHLT');
});
