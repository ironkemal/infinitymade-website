// H1/H2 im Browser (22.12.2026): Befreiung je Leistungstag und Beginn aus dem alten Programm.
//   node --test module/zuzahlung-tage.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { befreitAm, ersterBehandlungstagDerVerordnung, zuzahlungFuerPodoVerordnung, zuzahlungFuerRezept } from './zuzahlung-rechnen.js';
import { euroZustand, ermittleGeldstand } from './rezeptinfo-geld.js';
import { voRumpf } from './verordnung-import.js';
import { leiteBehandlungsbeginnAb } from './behandlungsbeginn.js';
import { befreiungsgrundJeTag, ersterBehandlungstagDerVerordnung as ersterBackend } from '../api-backend/billing/zuzahlung/tagesstatus.js';

const B26 = { jahr: 2026, befreit_ab: '2026-01-01', befreit_bis: '2026-12-31' };
const B27 = { jahr: 2027, befreit_ab: '2027-01-01', befreit_bis: '2027-12-31' };
const TAGE = ['2026-12-15', '2026-12-22', '2027-01-04', '2027-01-11'];
const behs = (tage = TAGE) => tage.map(t => ({ behandlungsdatum: t, hpnr_codes: ['78010'] }));
const finde = () => ({ preis: 40, zuzahlung: 4, label: 'x' });
const vord = (extra) => ({ ausstellungsdatum: '2026-12-10', zuzahlung_befreit: false, befreiungen: [], ...extra });

test('Parität mit dem Backend: Status je Tag und erster Behandlungstag', () => {
  const tage = ['2026-12-09', '2026-12-10', '2026-12-31', '2027-01-01', '2027-06-30', '2028-02-28', '2028-02-29', '2028-03-01', null];
  for (const befreiungen of [[], [B26], [B27], [B26, B27], [{ ...B26, befreit_bis: null }], [{ ...B27, befreit_ab: '2027-03-01' }]]) {
    for (const zuzahlung_befreit of [true, false]) {
      for (const geb of [null, '1970-01-01', '2008-12-20', '2010-02-28', '2010-03-01']) {
        const rx = { ausstellungsdatum: '2026-12-10', zuzahlung_befreit, befreiungen, leads: { geburtsdatum: geb } };
        const vorne = befreitAm(rx), hinten = befreiungsgrundJeTag(rx, geb);
        for (const t of tage) assert.equal(vorne(t), hinten(t) !== null, JSON.stringify([befreiungen, zuzahlung_befreit, geb, t]));
      }
    }
  }
  for (const behandlungsbeginn of [null, '2026-11-01', '2026-12-12', '2027-01-04', '2027-02-01']) {
    for (const liste of [[], TAGE, TAGE.slice(2)]) {
      const rx = { ausstellungsdatum: '2026-12-10', behandlungsbeginn };
      assert.equal(ersterBehandlungstagDerVerordnung(rx, liste, '2027-01-15'), ersterBackend(rx, liste, '2027-01-15'));
    }
  }
});

test('Podologie: Befreiung endet bzw. beginnt am Jahreswechsel', () => {
  const kurz = (r) => [r.prozent, r.pauschale, r.gesamt, r.befreit];
  assert.deepEqual(kurz(zuzahlungFuerPodoVerordnung(vord({ zuzahlung_befreit: true, befreiungen: [B26] }), behs(), finde)), [8, 0, 8, false]);
  assert.deepEqual(kurz(zuzahlungFuerPodoVerordnung(vord({ befreiungen: [B27] }), behs(), finde)), [8, 10, 18, false]);
  assert.deepEqual(kurz(zuzahlungFuerPodoVerordnung(vord({ zuzahlung_befreit: true, befreiungen: [B26] }), behs(TAGE.slice(2)), finde)), [8, 15, 23, false]);
  assert.deepEqual(kurz(zuzahlungFuerPodoVerordnung(vord({ zuzahlung_befreit: true, befreiungen: [B26, B27] }), behs(), finde)), [0, 0, 0, true]);
  // Nachweise nicht geladen → wie bisher nach dem Kennzeichen
  assert.equal(zuzahlungFuerPodoVerordnung(vord({ zuzahlung_befreit: true, befreiungen: undefined }), behs(), finde).befreit, true);
});

test('Physio/Ergo/Logo: erbrachte Sitzungen je Leistungstag', () => {
  const rx = vord({ anzahl_einheiten: 4, zuzahlung_befreit: true, befreiungen: [B26], prescription_sessions: TAGE.map(t => ({ status: 'done', done_at: `${t}T09:00:00Z` })) });
  const r = zuzahlungFuerRezept(rx, { preis: 40, zuzahlung: 4 });
  assert.deepEqual([r.brutto, r.prozent, r.pauschale, r.gesamt, r.befreit, r.einheiten], [160, 8, 0, 8, false, 4]);
});

test('Geldzeile: das Kennzeichen vom Ausstellungstag verdeckt keine fällige Zuzahlung mehr', () => {
  const rx = vord({ id: 'v', therapie_bereich: 'podo', zuzahlung_befreit: true, befreiungen: [B26] });
  const z = (daten) => euroZustand(daten, { ...ermittleGeldstand({ rx: daten, zahler: 'gkv', podo: { ...zuzahlungFuerPodoVerordnung(daten, behs(), finde), behandlungen: 4 } }) }, null);
  assert.equal(z(rx).aktion, 'kassieren');
  assert.equal(z({ ...rx, befreiungen: [B26, B27] }).ton, 'befreit');
  const soll = { quelle: 'verordnet', einheiten: 2, soll: 24, abzug: 0, forderung: 24, befreit: false, unbekannt: false };
  assert.equal(euroZustand({ zuzahlung_befreit: true }, ermittleGeldstand({ rx: { zuzahlung_befreit: true }, zahler: 'gkv', soll }), null).aktion, 'kassieren');
});

test('H2: Beginn aus dem alten Programm → 10 € statt 15 €, ohne Warnung', () => {
  const alt = vord({ hinweise: 'Aus Altsystem übernommen am 02.01.2027. Teilweise im Altsystem erbracht: 2 Einheit(en) — Tage nachtragen.' });
  const ohne = zuzahlungFuerPodoVerordnung(alt, behs(TAGE.slice(2)), finde);
  assert.equal(ohne.pauschale, 15);
  assert.ok(ohne.hinweisBlattgebuehr);
  for (const feld of ['behandlungsbeginn', 'behandlungsstart']) {   // rohe Zeile bzw. ausTopf()
    const mit = zuzahlungFuerPodoVerordnung({ ...alt, [feld]: '2026-12-15' }, behs(TAGE.slice(2)), finde);
    assert.deepEqual([mit.pauschale, mit.hinweisBlattgebuehr], [10, null]);
  }
});

test('H2: Import übergibt den ersten Behandlungstag nur bei begonnener Behandlung', () => {
  const v = { patient: { id: 'p' }, anzahl: 6, ausstellungsdatum: '2026-12-10', ersterTag: '2026-12-15' };
  assert.equal(voRumpf({ ...v, erbracht: 2 }, '2027-01-02').parsed.rezept.behandlungsbeginn, '2026-12-15');
  assert.equal(voRumpf({ ...v, erbracht: 0 }, '2027-01-02').parsed.rezept.behandlungsbeginn, null);
});

/** Behandlungen als Tabelle; merkt sich, was in die Verordnung geschrieben wurde. */
function sbMit(zeilen) {
  const updates = [];
  return { updates, from: (t) => {
    if (t !== 'podologie_behandlungen') return { update: (p) => { updates.push(p); return { eq: async () => ({ error: null }) }; } };
    let liste = zeilen;
    const b = { select: () => b, is: () => b, order: () => b,
      eq: (k, w) => { if (k === 'herkunft') liste = liste.filter(z => z.herkunft === w); return b; },
      limit: async (n) => ({ data: liste.slice(0, n), error: null }),
      then: (ok, nein) => Promise.resolve({ data: liste, error: null }).then(ok, nein) };
    return b;
  } };
}
test('H2: eine spätere Behandlung löscht den Altsystem-Beginn erst, wenn alle alten Tage nachgetragen sind', async () => {
  const hinweise = 'Aus Altsystem übernommen am 02.01.2027. Teilweise im Altsystem erbracht: 2 Einheit(en) — Tage nachtragen.';
  const neu = { behandlungsdatum: '2027-01-04' }, alt = (t) => ({ behandlungsdatum: t, herkunft: 'altsystem' });
  const lauf = async (zeilen, h = hinweise) => {
    const sb = sbMit(zeilen);
    const r = await leiteBehandlungsbeginnAb(sb, 'v', '2026-12-15', 'prescriptions', h);
    return [r.beginn, sb.updates.length];
  };
  assert.deepEqual(await lauf([neu]), ['2026-12-15', 0]);
  assert.deepEqual(await lauf([alt('2026-12-17'), neu]), ['2026-12-15', 0]);
  assert.deepEqual(await lauf([alt('2026-12-17'), alt('2026-12-20'), neu]), ['2026-12-17', 1]);
  assert.deepEqual(await lauf([neu], ''), ['2027-01-04', 1]);   // keine Übernahme: wie bisher der erste erfasste Tag
});
