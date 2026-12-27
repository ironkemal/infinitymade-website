// Übernahme begonnener Ergo-Verordnungen am ersten Praxistag: Restmenge, Zuzahlung, erster Behandlungstag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leseCsv, ordneSpaltenZu } from './patienten-import.js';
import { VO_SPALTEN, pruefeVerordnungen, voRumpf } from './verordnung-import.js';
import { ergoSpalten } from './verordnung-import-ergo.js';
import { altsystemEinheiten, gleicheSitzungenAb, terminZielToplam } from './sitzung-abgleich.js';
import { pruefeVerordnungsfortschritt } from './sitzungsfortschritt.js';

process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';
const { ermittleZuzahlungSoll } = await import('../api-backend/billing/zuzahlung/verordnung-soll.js');
const { zuzahlungFuerKassendatei } = await import('../api-backend/billing/zuzahlung/tagesstatus.js');

const HEUTE = '2026-10-20';
const patienten = [
  { id: 'p1', first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-01', versichertennummer: 'A123456780', krankenkasse_ik: '104212505' },
  { id: 'p3', first_name: 'Kim', last_name: 'Kind', geburtsdatum: '2017-06-15', versichertennummer: 'A123456780', krankenkasse_ik: '104212505' },
];
const GRUND = {
  Nachname: 'Muster', Vorname: 'Erika', Geburtsdatum: '01.02.1950', Ausstellungsdatum: '01.10.2026', LANR: '123456601', BSNR: '123456700',
  Diagnosegruppe: 'SB1', 'ICD-10': 'M18.1', Leitsymptomatik: 'a', 'Heilmittel 1': 'MFB', 'Einheiten 1': '10', Frequenz: '1-2x wöchentlich',
  'Schon erbracht 1': '3', 'Erster Behandlungstag': '05.10.2026', 'Letzter Behandlungstag': '12.10.2026', 'Zuzahlung bereits kassiert (EUR)': '27,79',
  'Zuzahlung kassiert am': '05.10.2026', 'Beleg-Nr': 'A-17',
};
function eine(abweichung = {}) {
  const z = { ...GRUND, ...abweichung };
  const csv = `${Object.keys(z).join(';')}\n${Object.values(z).join(';')}\n`;
  return pruefeVerordnungen(csv, ordneSpaltenZu(leseCsv(csv)[0], ergoSpalten(VO_SPALTEN)), { bereich: 'ergo', heute: HEUTE, vorhandeneVo: new Set(), patienten }).zeilen[0];
}
/** So steht die Verordnung nach der Übernahme in der Datenbank (Feldnamen wie POST /api/rezept/confirm und das Zuzahlungs-Update). */
function gespeichert(z) {
  assert.deepEqual(z.fehler, []);
  const { rezept, arzt } = voRumpf(z.verordnung, HEUTE).parsed;
  return {
    id: 'rx', patient_id: 'p1', status: 'confirmed', therapie_bereich: 'ergo', ausstellungsdatum: arzt.ausstellungsdatum, behandlungsbeginn: rezept.behandlungsbeginn,
    diagnosegruppe: rezept.diagnosegruppe, heilmittel_position: String(rezept.heilmittel_position).replace(/^X/, '5'),
    heilmittel_items: (rezept.heilmittel_items || []).map(i => ({ ...i, code: i.code.replace(/^X/, '5') })), anzahl_einheiten: rezept.anzahl_einheiten,
    doppelbehandlung: rezept.doppelbehandlung, hinweise: rezept.therapieziele, zuzahlung_befreit: false,
    zuzahlung_altsystem_eur: z.verordnung.zuzahlungAlt, zuzahlung_altsystem_am: z.verordnung.zuzahlungAltAm, zuzahlung_altsystem_beleg: z.verordnung.zuzahlungAltBeleg,
    leads: { geburtsdatum: '1950-02-01' },
  };
}
/** Datenbank mit Verordnung und Sitzungszeilen; `upsert` schreibt wirklich. */
function db(rx, sitzungen = [], weitere = {}) {
  const tabellen = { prescriptions: [rx], prescription_sessions: sitzungen, ...weitere };
  return { from(t) {
    const filter = [];
    let zaehlen = false, werte = null;
    const treffer = () => (tabellen[t] || []).filter(z => filter.every(f => f(z)));
    const q = {
      select: (_f, o) => { zaehlen = !!o?.count; return q; }, order: () => q, limit: () => q, range: (von) => { if (von) filter.push(() => false); return q; }, or: () => q,
      eq: (s, w) => { filter.push(z => z[s] === w || s === 'prescription_id' || s === 'owner_id'); return q; }, in: () => q, is: () => q, neq: () => q,
      not: (s) => { filter.push(z => z[s] != null); return q; },
      update: (w) => { werte = w; return q; }, maybeSingle: async () => ({ data: treffer()[0] || null, error: null }),
      upsert: async (zeilen) => { sitzungen.push(...zeilen); return { error: null }; },
      then: (ok, nein) => {
        if (werte) treffer().forEach(z => Object.assign(z, werte));
        return Promise.resolve(zaehlen ? { count: treffer().length, error: null } : { data: treffer(), error: null }).then(ok, nein);
      },
    };
    return q;
  } };
}
const plane = async (rx, sitzungen = [], extra = {}) => {
  const r = await gleicheSitzungenAb({ supabase: db(rx, sitzungen), prescriptionId: rx.id, anzahlEinheiten: rx.anzahl_einheiten, status: rx.status, doppelbehandlung: rx.doppelbehandlung, items: rx.heilmittel_items, ...extra });
  assert.equal(r.fehler, null);
  return sitzungen;
};
const erledige = (sitzungen, tage) => tage.forEach((t, i) => Object.assign(sitzungen[i], { id: `s${i}`, status: 'done', booking_id: `b${i}`, done_at: `${t}T09:00:00Z` }));
const soll = (rx, sitzungen) => ermittleZuzahlungSoll({ supabase: db(rx, sitzungen), rx: { ...rx, prescription_sessions: sitzungen }, tenantId: 't', sector: 'ergotherapie', heute: '2026-11-30' });

test('Fall 1: 10 × MFB, 3 schon erbracht, 27,79 € kassiert → 7 Termine und 41,51 € offen', async () => {
  const z = eine();
  const rx = gespeichert(z);
  assert.equal(rx.anzahl_einheiten, 10, 'verordnete Menge bleibt');
  assert.equal(rx.behandlungsbeginn, '2026-10-05');
  assert.match(rx.hinweise, /^Aus Altsystem übernommen.*Teilweise im Altsystem erbracht: 3 Einheit\(en\), zuletzt am 12\.10\.2026\./);
  assert.doesNotMatch(rx.hinweise, /nachtragen/);
  assert.ok(z.hinweise.some(h => /3 von 10 Einheiten/.test(h)));
  assert.equal(terminZielToplam(rx), 7);

  const sitzungen = await plane(rx);
  assert.deepEqual(sitzungen.map(s => s.session_number), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal((await plane(rx, sitzungen)).length, 7, 'zweiter Abgleich ergänzt nichts');

  // Handrechnung: MFB 59,27 € → 10 % = 5,93 €; × 10 = 59,30 €; + 10 € je Verordnung = 69,30 €; − 27,79 € = 41,51 €.
  erledige(sitzungen, ['2026-10-21']);
  const s = await soll(rx, sitzungen);
  assert.deepEqual([s.soll, s.abzug, s.forderung, s.einheiten], [69.3, 27.79, 41.51, 10]);
  erledige(sitzungen, ['2026-10-21', '2026-10-23', '2026-10-26', '2026-10-28', '2026-11-02', '2026-11-04', '2026-11-06']);
  assert.equal((await soll(rx, sitzungen)).forderung, 41.51, 'nach dem letzten Termin derselbe Betrag');
});

test('Fall 2: 6 × MFB und 4 × SPB, 2 und 1 erbracht, alles schon kassiert → 4 + 3 Termine, 0 € offen', async () => {
  const rx = gespeichert(eine({ Diagnosegruppe: 'SB2', 'Einheiten 1': '6', 'Heilmittel 2': 'SPB', 'Einheiten 2': '4', 'Schon erbracht 1': '2', 'Schon erbracht 2': '1', 'Zuzahlung bereits kassiert (EUR)': '77,18' }));
  assert.match(rx.hinweise, /erbracht: 3 Einheit\(en\) \(Zeile 1: 2, Zeile 2: 1\)/);
  assert.deepEqual(altsystemEinheiten(rx), [2, 1]);
  assert.equal(terminZielToplam(rx), 7);
  const sitzungen = await plane(rx);
  assert.deepEqual([0, 1].map(i => sitzungen.filter(s => s.heilmittel_index === i).length), [4, 3]);

  // Handrechnung: 6 × 5,93 € = 35,58 €; 4 × 7,90 € = 31,60 €; + 10 € = 77,18 €; − 77,18 € = 0 €.
  erledige(sitzungen, ['2026-10-21']);
  const s = await soll(rx, sitzungen);
  assert.deepEqual([s.soll, s.abzug, s.forderung], [77.18, 77.18, 0]);
});

test('Doppelbehandlung: 10 Einheiten, 4 erbracht → 3 Termine', async () => {
  const rx = gespeichert(eine({ Doppelbehandlung: 'ja', 'Schon erbracht 1': '4' }));
  assert.equal((await plane(rx)).length, 3);
  assert.equal(terminZielToplam(rx), 3);
});

test('Die Kassendatei nimmt eine begonnene Verordnung nicht mit', () => {
  const rx = gespeichert(eine());
  const datei = (extra) => () => zuzahlungFuerKassendatei({ rx: { ...rx, befreiungen: [], ...extra }, geburtsdatum: '1950-02-01', tage: ['2026-10-21T09:00:00Z'] });
  assert.throws(datei({}), { code: 'BEHANDLUNGSTAGE_FEHLEN', message: /begann am 05\.10\.2026/ });
  // Auch wenn jemand den Behandlungsbeginn ändert, hält der Vermerk sie an.
  assert.throws(datei({ behandlungsbeginn: '2026-10-21' }), { code: 'BEHANDLUNGSTAGE_FEHLEN', message: /wurden 3 Einheit/ });
});

test('Nach dem letzten Resttermin gilt die Verordnung als fertig behandelt', async () => {
  const rx = gespeichert(eine());
  const sitzungen = await plane(rx);
  erledige(sitzungen, ['2026-10-21', '2026-10-22', '2026-10-23', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29']);
  const f = await pruefeVerordnungsfortschritt(db(rx, sitzungen), 'rx');
  assert.deepEqual([f.erbracht, f.einheiten, f.fertig], [7, 7, true]);
});

test('Unvollständige oder widersprüchliche Angaben sind Fehler', () => {
  for (const [abw, text] of [
    [{ 'Schon erbracht 1': '11' }, /mehr Einheiten erbracht \(11\) als verordnet \(10\)/],
    [{ 'Schon erbracht 1': '10' }, /Alle Einheiten sind schon erbracht/],
    [{ 'Schon erbracht 1': '2,5' }, /„2,5“ ist keine ganze Zahl/],
    [{ 'Erster Behandlungstag': '' }, /Erster Behandlungstag fehlt/],
    [{ 'Erster Behandlungstag': '30.09.2026' }, /vor dem Ausstellungsdatum/],
    [{ 'Letzter Behandlungstag': '04.10.2026' }, /Letzter Behandlungstag liegt vor dem ersten/],
    [{ 'Zuzahlung bereits kassiert (EUR)': '' }, /bitte 0 eintragen/],
    [{ 'Zuzahlung bereits kassiert (EUR)': '1.234' }, /„1\.234“ ist kein Betrag/],
    [{ 'Zuzahlung bereits kassiert (EUR)': '-5' }, /kein Betrag/],
    [{ 'Im Altsystem abgerechnet': 'ja' }, /abgerechnet/],
    [{ 'Schon erbracht 1': '' }, /Behandlungstag angegeben/],
    [{ Diagnosegruppe: 'SB2', 'Heilmittel 2': 'SPB', 'Einheiten 2': '4', 'Schon erbracht 1': '', 'Einheiten schon erbracht': '3' }, /bitte je Heilmittel angeben/],
    [{ 'Schon erbracht 2': '2' }, /Schon erbracht 2 angegeben, aber Heilmittel 2 fehlt/],
    [{ Blanko: 'ja', 'Heilmittel 1': '', 'Einheiten 1': '' }, /Begonnene Blankoverordnung/],
    [{ Ausstellungsdatum: '01.08.2026', 'Erster Behandlungstag': '05.10.2026' }, /nach der Beginnfrist/],
  ]) assert.match(eine(abw).fehler.join(' · '), text, JSON.stringify(abw));
});

test('Begonnen und länger als die Beginnfrist her: erlaubt, wenn der erste Tag in der Frist lag', () => {
  assert.deepEqual(eine({ Ausstellungsdatum: '01.09.2026', 'Erster Behandlungstag': '08.09.2026' }).fehler, []);
  assert.match(eine({ Ausstellungsdatum: '01.09.2026', 'Schon erbracht 1': '0', 'Erster Behandlungstag': '', 'Letzter Behandlungstag': '' }).fehler.join(' '), /Beginnfrist/);
});

test('Befreit oder unter 18: ohne kassierten Betrag übernehmbar', () => {
  assert.deepEqual(eine({ 'Zuzahlung bereits kassiert (EUR)': '', Zuzahlungsbefreit: 'ja' }).fehler, []);
  assert.deepEqual(eine({ Nachname: 'Kind', Vorname: 'Kim', Geburtsdatum: '15.06.2017', 'Zuzahlung bereits kassiert (EUR)': '' }).fehler, []);
});

test('Vermerk zählt nur bei Ergo; Physio bekommt keine Zusatzabfrage und alle Zeilen', async () => {
  const rx = { ...gespeichert(eine()), therapie_bereich: 'physio' };
  assert.deepEqual(altsystemEinheiten(rx), []);
  const sitzungen = [];
  const nurSitzungen = db(rx, sitzungen);
  const alt = nurSitzungen.from;
  nurSitzungen.from = (t) => { assert.equal(t, 'prescription_sessions'); return alt(t); };
  await gleicheSitzungenAb({ supabase: nurSitzungen, prescriptionId: 'rx', anzahlEinheiten: 10, items: null, rx });
  assert.equal(sitzungen.length, 10);
});

test('Lässt sich der Vermerk nicht lesen, legt der Abgleich nichts an', async () => {
  const rx = gespeichert(eine()), sitzungen = [], kaputt = db(rx, sitzungen), alt = kaputt.from;
  kaputt.from = (t) => (t === 'prescriptions' ? { select: () => ({ eq: async () => ({ data: null, error: { message: 'Lesefehler' } }) }) } : alt(t));
  assert.deepEqual(await gleicheSitzungenAb({ supabase: kaputt, prescriptionId: 'rx', anzahlEinheiten: 10 }), { ergaenzt: 0, fehler: 'Lesefehler' });
  assert.equal(sitzungen.length, 0);
});

// ── Abbruch einer begonnenen Verordnung: Dann zählt für die Zuzahlung nur Erbrachtes, auch das aus dem alten System (E11a, Korrektur 1) ──
const zwei = ['2026-10-21', '2026-10-23'];
async function abgebrochen(abw, tage, extra = {}, korrekturen = []) {
  const rx = gespeichert(eine(abw));
  const sitzungen = await plane(rx);
  erledige(sitzungen, tage);
  Object.assign(rx, extra);
  const datenbank = db(rx, sitzungen, { zuzahlung_korrekturen: korrekturen });
  return ermittleZuzahlungSoll({ supabase: datenbank, rx: { ...rx, prescription_sessions: sitzungen }, tenantId: 't', sector: 'ergotherapie', heute: '2026-11-30' });
}
const zahlen = (s) => [s.soll, s.abzug, s.forderung, s.einheiten];

test('Abbruch nach zwei Restterminen: 3 alte und 2 neue Einheiten → 11,86 € offen', async () => {
  // Handrechnung: 5 × 5,93 € = 29,65 €; + 10 € = 39,65 €; − 27,79 € = 11,86 €.
  for (const extra of [{ status: 'cancelled' }, { extern_abgerechnet_am: '2026-10-30' }, { abrechnung_status: 'bereit', abrechnung_status_manuell_am: '2026-10-30T09:00:00Z' }, { abrechnung_status: 'in_abrechnung' }]) {
    assert.deepEqual(zahlen(await abgebrochen({}, zwei, extra)), [39.65, 27.79, 11.86, 5], JSON.stringify(extra));
  }
});

test('Korrektur „Abbruch“ zählt als Abbruch: die Zeilen des Belegs tragen 5 Einheiten, der Betrag kommt aus der Korrektur', async () => {
  const s = await abgebrochen({}, zwei, {}, [{ grund_code: 'abbruch', alt_betrag_eur: 69.3, neu_betrag_eur: 39.65, erfasst_am: '2026-10-30T09:00:00Z' }]);
  assert.deepEqual([s.quelle, ...zahlen(s)], ['korrektur', 39.65, 27.79, 11.86, 5]);
  assert.equal(s.totals.anpassung, undefined, 'gerechneter und korrigierter Betrag stimmen überein');
});

test('Abbruch ohne neuen Termin, 69,30 € kassiert → Soll 27,79 €, 41,51 € zu viel', async () => {
  // Handrechnung: 3 × 5,93 € = 17,79 €; + 10 € = 27,79 €; 69,30 € − 27,79 € = 41,51 € zu viel.
  const s = await abgebrochen({ 'Zuzahlung bereits kassiert (EUR)': '69,30' }, [], { status: 'cancelled' });
  assert.deepEqual(zahlen(s), [27.79, 69.3, 0, 3]);
  assert.equal(Math.round((s.abzug - s.soll) * 100) / 100, 41.51);
});

test('Abbruch mit zwei Heilmitteln: jede alte Einheit zum Preis ihrer Zeile', async () => {
  // Handrechnung: alt 2 × MFB 5,93 € + 1 × SPB 7,90 € = 19,76 €; neu 1 × MFB 5,93 €; + 10 € = 35,69 €; − 20 € = 15,69 €.
  const s = await abgebrochen({ Diagnosegruppe: 'SB2', 'Einheiten 1': '6', 'Heilmittel 2': 'SPB', 'Einheiten 2': '4', 'Schon erbracht 1': '2', 'Schon erbracht 2': '1', 'Zuzahlung bereits kassiert (EUR)': '20,00' },
    ['2026-10-21'], { status: 'cancelled' });
  assert.deepEqual(zahlen(s), [35.69, 20, 15.69, 4]);
});

test('Abbruch bei Doppelbehandlung: ungerade alte Zahl zählt genau, ein neuer Termin zählt zwei', async () => {
  // Handrechnung: 3 alt + 2 neu = 5 × 5,93 € + 10 € = 39,65 €.
  assert.deepEqual(zahlen(await abgebrochen({ Doppelbehandlung: 'ja' }, ['2026-10-21'], { status: 'cancelled' })), [39.65, 27.79, 11.86, 5]);
});

test('Laufende Verordnung: volle Menge, die alten Zeilen stehen als erbracht und nicht als geplant', async () => {
  const s = await abgebrochen({}, zwei);
  assert.deepEqual([s.quelle, ...zahlen(s)], ['verordnet', 69.3, 27.79, 41.51, 10]);
  assert.deepEqual(['altsystem', 'geplant'].map(k => s.zeilen.filter(z => z.session[k]).length), [3, 5]);
});

test('Befreiung zwischen erstem und letztem alten Tag: nicht raten, sondern anhalten', async () => {
  const rx = gespeichert(eine());
  const supabase = db(rx, [], { zuzahlung_befreiung: [{ patient_id: 'p1', befreit_ab: '2026-10-09', befreit_bis: '2026-12-31', jahr: 2026 }] });
  await assert.rejects(ermittleZuzahlungSoll({ supabase, rx: { ...rx, prescription_sessions: [] }, tenantId: 't', sector: 'ergotherapie', heute: '2026-10-20' }), { status: 422, code: 'ALTSYSTEM_BETRAG_OFFEN', message: /05\.10\.2026 bis 12\.10\.2026/ });
});

test('Preiswechsel zwischen den alten Tagen (neuer Vertrag ab 01.07.2026): anhalten, Korrektur von Hand löst es', async () => {
  const abw = { Ausstellungsdatum: '22.06.2026', 'Erster Behandlungstag': '24.06.2026', 'Letzter Behandlungstag': '06.07.2026' };
  await assert.rejects(abgebrochen(abw, zwei, { status: 'cancelled' }), { status: 422, code: 'ALTSYSTEM_BETRAG_OFFEN', message: /24\.06\.2026.*Zuzahlung korrigieren/ });
  const s = await abgebrochen(abw, zwei, {}, [{ grund_code: 'abbruch', neu_betrag_eur: 38.5, erfasst_am: '2026-10-30T09:00:00Z' }]);
  assert.deepEqual([s.quelle, s.soll, s.forderung], ['korrektur', 38.5, 10.71]);
});

test('Unmöglicher Vermerk (30 von 10): kein Termin zusätzlich und kein „fertig behandelt“; einzelner Satz plant wie ohne', async () => {
  const rx = gespeichert(eine());
  const falsch = { ...rx, hinweise: rx.hinweise.replace('3 Einheit(en)', '30 Einheit(en)') };
  assert.notEqual(falsch.hinweise, rx.hinweise);
  assert.deepEqual(await plane(falsch), []);
  const eineErledigt = [{ prescription_id: 'rx', session_number: 1, status: 'done', done_at: '2026-10-21T09:00:00Z', heilmittel_index: 0 }];
  const vorher = falsch.status;
  assert.equal(await pruefeVerordnungsfortschritt(db(falsch, eineErledigt), 'rx'), null);
  assert.equal(falsch.status, vorher);
  // Erster Behandlungstag nach dem letzten: Der Abgleich liest ihn nach, auch wenn der Aufrufer ihn nicht mitgibt.
  const verdreht = { ...rx, behandlungsbeginn: '2026-10-13' }, sitzungen = [];
  await gleicheSitzungenAb({ supabase: db(verdreht, sitzungen), prescriptionId: 'rx', anzahlEinheiten: 10, items: null, rx: { therapie_bereich: 'ergo', hinweise: rx.hinweise } });
  assert.deepEqual(sitzungen, []);
  assert.equal((await plane({ ...rx, hinweise: rx.hinweise.replace(/^.*?\. (?=Teilweise)/, '') })).length, 10);
});
