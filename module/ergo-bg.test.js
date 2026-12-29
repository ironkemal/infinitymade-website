import test from 'node:test';
import assert from 'node:assert/strict';
import { bgKostenzusageHinweis } from './bg-angaben.js';
import { beginnFrist, fristHinweise } from './verordnung-gueltigkeit.js';
import { pruefeVerordnung } from './verordnung-pruefung.js';
import { regelnFuerBereich } from './verordnung-regeln.js';
import { fristenAuswerten } from './ueberblick-listen.js';
import { verordnungenLaden } from './rechnung-verordnung.js';
import { rechnungsLeistungPreis } from './rechnung-editor.js';
import { ladePrivatSumme } from './rezeptinfo-geld.js';

const PODO_SATZ = 'Keine Kostenzusage der BG erfasst — für Podologie gibt es keinen DGUV-Vertrag; Vergütung vor der Behandlung mit dem UV-Träger klären (empfohlen)';

test('bgKostenzusageHinweis: Podologie-Satz Zeichen für Zeichen unverändert, Ergo bereichsabhängig', () => {
  assert.equal(bgKostenzusageHinweis({ rezeptart: 'bg' }), PODO_SATZ);
  assert.equal(bgKostenzusageHinweis({ rezeptart: 'bg', therapie_bereich: 'podo' }), PODO_SATZ);
  assert.equal(bgKostenzusageHinweis({ rezeptart: 'bg', therapie_bereich: 'podologie' }), PODO_SATZ);
  assert.equal(bgKostenzusageHinweis({ rezeptart: 'bg', therapie_bereich: 'podo', bg_kostenzusage_datum: '2026-10-01' }), null);

  const ergoNormal = bgKostenzusageHinweis({ rezeptart: 'bg', therapie_bereich: 'ergo' });
  assert.ok(ergoNormal);
  assert.doesNotMatch(ergoNormal, /Podologie/);
  assert.match(ergoNormal, /Langzeitverordnung|Kostenzusage/);

  const ergoLangzeit = bgKostenzusageHinweis({ rezeptart: 'bg', therapie_bereich: 'ergo', is_lhb_bvb: true });
  assert.ok(ergoLangzeit);
  assert.match(ergoLangzeit, /Langzeitverordnung/);
  assert.match(ergoLangzeit, /schriftliche Kostenzusage/);
  assert.equal(bgKostenzusageHinweis({ rezeptart: 'bg', therapie_bereich: 'ergo', is_lhb_bvb: true, bg_kostenzusage_datum: '2026-10-01' }), null);
});

test('beginnFrist + fristHinweise: Ergo BG nutzt 14/7 Tage, 2 Monate Gültigkeit, Langzeit-Pause > 4 Wochen; andere unverändert', () => {
  const rxBg = { therapie_bereich: 'ergo', rezeptart: 'bg', ausstellungsdatum: '2026-10-01', is_dringend: false };
  assert.equal(beginnFrist(rxBg).frist, '2026-10-15');
  assert.equal(beginnFrist(rxBg).tage, 14);
  assert.equal(beginnFrist({ ...rxBg, is_dringend: true }).frist, '2026-10-08');
  assert.equal(beginnFrist({ ...rxBg, is_dringend: true }).tage, 7);

  // Kassen-Ergo, Physio, Podo, Logo bleiben bei 28/14
  assert.equal(beginnFrist({ therapie_bereich: 'ergo', rezeptart: 'kassen', ausstellungsdatum: '2026-10-01', is_dringend: false }).frist, '2026-10-29');
  assert.equal(beginnFrist({ therapie_bereich: 'physio', rezeptart: 'bg', ausstellungsdatum: '2026-10-01', is_dringend: false }).frist, '2026-10-29');
  assert.equal(beginnFrist({ therapie_bereich: 'podo', rezeptart: 'bg', ausstellungsdatum: '2026-10-01', is_dringend: false }).frist, '2026-10-29');
  assert.equal(beginnFrist({ therapie_bereich: 'logo', rezeptart: 'bg', ausstellungsdatum: '2026-10-01', is_dringend: false }).frist, '2026-10-29');

  // fristHinweise: Beginn verpasst Tag 15, Gültigkeit abgelaufen nach 2 Monaten, Langzeit-Pause > 28 Tage
  const alertsBeginn = fristHinweise({ ...rxBg, status: 'confirmed' }, new Date('2026-10-16T10:00:00+02:00'));
  assert.ok(alertsBeginn.some((a) => /14 Tage|Behandlungsbeginn/.test(a.msg) && /Feld 8|Ausstellung/.test(a.msg)));

  const alerts2m = fristHinweise({ ...rxBg, status: 'in_therapy', behandlungsbeginn: '2026-10-05' }, new Date('2026-12-02T10:00:00+01:00'));
  assert.ok(alerts2m.some((a) => /2 Monate/.test(a.msg) && /01\.12\.2026/.test(a.msg)));

  const alertsLz = fristHinweise({
    ...rxBg, status: 'in_therapy', behandlungsbeginn: '2026-10-05', is_lhb_bvb: true, bg_kostenzusage_datum: null,
    prescription_sessions: [
      { status: 'done', done_at: '2026-10-05T09:00:00Z' },
      { status: 'done', done_at: '2026-11-03T09:00:00Z' },
    ],
  }, new Date('2026-11-10T10:00:00+01:00'));
  assert.ok(alertsLz.some((a) => /Kostenzusage/.test(a.msg)));
  assert.ok(alertsLz.some((a) => /4 Wochen/.test(a.msg) && /29 Tage/.test(a.msg)));
});

test('pruefeVerordnung: Ergo BG warnt ab Tag 15 / Tag 8 dringend und nach 2 Monaten, blockiert nicht', () => {
  const regeln = regelnFuerBereich('ergotherapie');
  const basis = {
    bereich: 'ergotherapie', rezeptart: 'bg', ausstellungsdatum: '2026-10-01',
    heilmittel: 'Motorisch-funktionelle Behandlung', anzahl: 10, frequenz: '2x wöchentlich',
  };

  const ok14 = pruefeVerordnung({ ...basis, behandlungsbeginn: '2026-10-15' }, regeln, { heute: '2026-10-15' });
  assert.equal(ok14.ok, true);
  assert.equal(ok14.befunde.some((b) => b.code === 'FRIST_VERSAEUMT' || b.code === 'BG_BEGINN_VERSAEUMT'), false);

  const warn15 = pruefeVerordnung({ ...basis, behandlungsbeginn: '2026-10-16' }, regeln, { heute: '2026-10-16' });
  assert.equal(warn15.ok, true);
  const b15 = warn15.befunde.find((b) => b.code === 'FRIST_VERSAEUMT');
  assert.ok(b15 && b15.schwere === 'warnung');
  assert.match(b15.text, /14 Kalendertage|14 Tage/);
  assert.match(b15.text, /Feld 8|Ausstellung/);

  const warnDringend8 = pruefeVerordnung({ ...basis, dringend: true, behandlungsbeginn: '2026-10-09' }, regeln, { heute: '2026-10-09' });
  assert.equal(warnDringend8.ok, true);
  const b8 = warnDringend8.befunde.find((b) => b.code === 'FRIST_VERSAEUMT');
  assert.ok(b8 && b8.schwere === 'warnung');
  assert.match(b8.text, /7 Kalendertage|7 Tage/);

  const warn2m = pruefeVerordnung({ ...basis, behandlungsbeginn: '2026-10-05' }, regeln, { heute: '2026-12-02' });
  assert.equal(warn2m.ok, true);
  assert.ok(warn2m.befunde.some((b) => b.code === 'BG_GUELTIGKEIT_ABGELAUFEN' && b.schwere === 'warnung'));
});

test('fristenAuswerten: Ergo BG dringend meldet 7-Tage-Beginnfrist statt 14-Tage-Beginnfrist', () => {
  const liste = fristenAuswerten([{
    id: 'rx-1', patient_id: 'p-1', therapie_bereich: 'ergo', rezeptart: 'bg',
    ausstellungsdatum: '2026-10-01', is_dringend: true, status: 'confirmed',
    leads: { id: 'p-1', first_name: 'Erika', last_name: 'Muster' },
  }], '2026-10-09');
  assert.equal(liste.length, 1);
  assert.equal(liste[0].stichtagIso, '2026-10-08');
  assert.match(liste[0].artLabel, /7-Tage/);
});

test('verordnungenLaden: Ergo BG übernimmt keinen § 125 GKV-Preis, erlaubt aber eigene Preise', async () => {
  const mockSb = {
    from(table) {
      if (table === 'prescriptions') {
        return {
          select() { return this; },
          eq() { return this; },
          order: async () => ({
            data: [{
              id: 'rx-bg-1', therapie_bereich: 'ergo', rezeptart: 'bg',
              ausstellungsdatum: '2026-10-01', heilmittel: 'MFB Einzel', anzahl_einheiten: 10, status: 'in_therapy',
              prescription_sessions: [
                { id: 's-gkv', booking_id: 'b-gkv', status: 'done', done_at: '2026-10-05T09:00:00Z', heilmittel_index: 0 },
                { id: 's-eigen', booking_id: 'b-eigen', status: 'done', done_at: '2026-10-08T09:00:00Z', heilmittel_index: 0 },
              ],
            }],
            error: null,
          }),
        };
      }
      if (table === 'bookings') {
        return {
          select() { return this; },
          in: async () => ({
            data: [
              { id: 'b-gkv', services: { title: 'MFB Einzel', price: 59.27, is_gkv: true, gkv_position_nr: 'X4102' }, booking_leistungen: [] },
              { id: 'b-eigen', services: { title: 'BG Einzelbehandlung (eigen)', price: 65, is_gkv: false, gkv_position_nr: null }, booking_leistungen: [] },
            ],
            error: null,
          }),
        };
      }
      throw new Error(`Unerwartete Tabelle: ${table}`);
    },
  };
  const vords = await verordnungenLaden(mockSb, { ownerId: 'o-1', leadId: 'p-1', sector: 'ergotherapie', katalogPodo: [], services: [] });
  assert.equal(vords.length, 1);
  const [gkvBeh, eigenBeh] = vords[0].behandlungen;
  assert.equal(gkvBeh.betrag, 0);
  assert.equal(gkvBeh.zeilen[0].unit_price, 0);
  assert.match(gkvBeh.hinweis || '', /DGUV/);
  assert.equal(eigenBeh.betrag, 65);
  assert.equal(eigenBeh.zeilen[0].unit_price, 65);
  assert.equal(eigenBeh.hinweis, null);
});

test('rechnungsLeistungPreis: Ergo BG nimmt bei GKV-Leistung 0 statt § 125 Preis, eigene Leistung bleibt', () => {
  const gkvDienst = { title: 'MFB Einzel', price: 59.27, is_gkv: true, gkv_position_nr: 'X4102' };
  const eigenDienst = { title: 'BG Einzel', price: 65, is_gkv: false, gkv_position_nr: null };
  assert.equal(rechnungsLeistungPreis(gkvDienst, { typ: 'bg', bereich: 'ergotherapie', gkvPreise: { X4102: 59.27 } }), 0);
  assert.equal(rechnungsLeistungPreis(eigenDienst, { typ: 'bg', bereich: 'ergotherapie', gkvPreise: { X4102: 59.27 } }), 65);
  assert.equal(rechnungsLeistungPreis(gkvDienst, { typ: 'gkv', bereich: 'ergotherapie', gkvPreise: { X4102: 59.27 } }), 59.27);
  assert.equal(rechnungsLeistungPreis(gkvDienst, { typ: 'privat', bereich: 'ergotherapie', gkvPreise: { X4102: 59.27 } }), 59.27);
});

test('ladePrivatSumme: Ergo BG zählt GKV-Leistung als offenen Preis statt § 125 Preis', async () => {
  const mockSb = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        then(resolve) {
          resolve({
            data: [
              { id: 's1', bookings: { id: 'b1', services: { price: 59.27, is_gkv: true, gkv_position_nr: 'X4102' } } },
              { id: 's2', bookings: { id: 'b2', services: { price: 65, is_gkv: false, gkv_position_nr: null } } },
            ],
            error: null,
          });
        },
      };
    },
  };
  const ergBg = await ladePrivatSumme(mockSb, 'rx-1', { therapie_bereich: 'ergo', rezeptart: 'bg' });
  assert.equal(ergBg.summe, 65);
  assert.equal(ergBg.offenePreise, 1);

  const ergPrivat = await ladePrivatSumme(mockSb, 'rx-1', { therapie_bereich: 'ergo', rezeptart: 'privat' });
  assert.equal(Math.round(ergPrivat.summe * 100) / 100, 124.27);
  assert.equal(ergPrivat.offenePreise, 0);
});

test('BG mit dem Wort Blankoverordnung: keine 16-Wochen-Meldung aus § 125a, es bleiben die DGUV-Fristen', () => {
  const befunde = pruefeVerordnung({ bereich: 'ergotherapie', rezeptart: 'bg', blanko: true, diagnosegruppe: 'SB1', ausstellungsdatum: '2026-10-01' }, regelnFuerBereich('ergotherapie'), { heute: '2026-10-05' }).befunde;
  assert.equal(befunde.some((b) => /^BLANKO_(GUELTIG_BIS|ABGELAUFEN)$/.test(b.code)), false);
});
