import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  fristenGruppieren,
  aktuelleAbwesenheiten,
  datumMitJahr,
  abwesenheitTyp,
  wochenAuslastungAufbereiten,
  fristenAuswerten,
  rezKpiAuswerten,
  therapieberichteAufbereiten,
  rezeptPruefbedarfAufbereiten,
  umsatzRetterAufbereiten,
  anfragenAufbereiten,
  anfrageLeistungText,
  wartelisteAufbereiten,
  aufgabenAufbereiten,
  offenePostenAufbereiten,
  geburtstageAufbereiten,
  abwesenheitenAufbereiten,
  abwesenheitKachelAuswerten,
  nichtErscheinerAufbereiten,
  telefonLink,
  initialen,
  suchePasst,
} from './ueberblick-listen.js';

test('Fund 8: gleiche Fristmeldungen werden mit Anzahl zusammengefasst', () => {
  const t = 'TEST-Anna — Behandlungsbeginn in 14 Tagen fällig (bis 01.12.2026)';
  const r = fristenGruppieren([
    { type: 'warning', text: t },
    { type: 'warning', text: t },
    { type: 'warning', text: t },
    { type: 'danger', text: 'Bernd — ABGELAUFEN' },
  ]);
  assert.equal(r.length, 2);
  assert.equal(r[0].text, `${t} · 3 Verordnungen`);
  assert.equal(r[1].text, 'Bernd — ABGELAUFEN');
});

test('Fund 8: Abwesenheiten nur laufend oder in 14 Tagen, Datum mit Jahr', () => {
  const zeilen = [
    { id: 'a', start_date: '2026-12-07T00:00:00+00:00', end_date: '2026-12-13T00:00:00+00:00' },
    { id: 'b', start_date: '2027-07-01T00:00:00+00:00', end_date: '2027-07-01T00:00:00+00:00' },
    { id: 'c', start_date: '2026-11-10T00:00:00+00:00', end_date: '2026-11-20T00:00:00+00:00' },
    { id: 'e', start_date: '2026-12-01T00:00:00+00:00', end_date: '2026-12-01T00:00:00+00:00' },
    { id: 'f', start_date: '2026-12-02T00:00:00+00:00', end_date: '2026-12-02T00:00:00+00:00' },
    { id: 'd', start_date: '2026-11-01T00:00:00+00:00', end_date: '2026-11-05T00:00:00+00:00' },
  ];
  assert.deepEqual(aktuelleAbwesenheiten(zeilen, '2026-11-17').map(z => z.id), ['c', 'e']);
  assert.equal(datumMitJahr('2026-12-31T00:00:00+00:00'), '31.12.2026');
  assert.equal(abwesenheitTyp('urlaub'), 'Urlaub');
  assert.equal(abwesenheitTyp('abwesend'), 'Abwesend');
  assert.equal(abwesenheitTyp(null), 'Abwesend');
  assert.equal(abwesenheitTyp(''), 'Abwesend');
  assert.equal(abwesenheitTyp(undefined), 'Abwesend');
});

test('wochenAuslastungAufbereiten: zählt 7 Tage inkl. Hausbesuche, ignoriert stornierte', () => {
  const jetzt = new Date('2026-11-19T09:00:00Z');
  const w = wochenAuslastungAufbereiten([
    { start_time: '2026-11-19T08:00:00Z', status: 'completed', hausbesuch: false },
    { start_time: '2026-11-19T12:00:00Z', status: 'confirmed', hausbesuch: true },
    { start_time: '2026-11-19T14:00:00Z', status: 'cancelled', hausbesuch: false },
    { start_time: '2026-11-20T10:00:00Z', status: 'confirmed', hausbesuch: false },
    { start_time: '2026-11-20T11:00:00Z', status: 'confirmed', hausbesuch: false },
  ], '2026-11-19', jetzt);
  assert.equal(w.tage.length, 7);
  assert.equal(w.heuteGesamt, 2);
  assert.equal(w.heuteOffen, 1);
  assert.equal(w.heuteHausbesuche, 1);
  assert.equal(w.gesamt7, 4);
  assert.equal(w.hausbesuche7, 1);
  assert.equal(w.tage[0].prozent, 33); // Untergrenze 6: 2 Termine sind kein voller Balken
  assert.equal(w.tage[2].prozent, 0);
});

test('fristenAuswerten & therapieberichteAufbereiten', () => {
  const heute = '2026-11-19';
  const rezepte = [
    {
      id: 'rx-1', patient_id: 'p-anna', ausstellungsdatum: '2026-11-03', behandlungsbeginn: null,
      is_dringend: false, heilmittel: 'KG', diagnosegruppe: 'WS2', therapie_bereich: 'physio',
      bericht_angefordert: false, bericht_status: 'offen',
      leads: { id: 'p-anna', first_name: 'Anna', last_name: 'Beispiel' },
    },
    {
      id: 'rx-2', patient_id: 'p-anna', ausstellungsdatum: '2026-11-03', behandlungsbeginn: null,
      is_dringend: false, heilmittel: 'KG', diagnosegruppe: 'WS2', therapie_bereich: 'physio',
      bericht_angefordert: true, bericht_status: 'offen',
      leads: { id: 'p-anna', first_name: 'Anna', last_name: 'Beispiel' },
    },
    {
      id: 'rx-3', patient_id: 'p-joerg', ausstellungsdatum: '2026-11-01', behandlungsbeginn: null,
      is_dringend: true, heilmittel: 'MT', diagnosegruppe: 'EX2', therapie_bereich: 'physio',
      bericht_angefordert: true, bericht_status: 'erledigt',
      leads: { id: 'p-joerg', first_name: 'Jörg', last_name: 'Müller' },
    },
    {
      id: 'rx-4', patient_id: 'p-clara', ausstellungsdatum: '2026-10-28', behandlungsbeginn: null,
      is_dringend: false, heilmittel: 'Podologische Komplexbehandlung', diagnosegruppe: 'DF', therapie_bereich: 'podo',
      leads: { id: 'p-clara', first_name: 'Clara', last_name: 'Weber' },
    },
    {
      id: 'rx-5', patient_id: 'p-bernd', ausstellungsdatum: '2026-03-01', behandlungsbeginn: '2026-03-10',
      is_dringend: false, heilmittel: 'MLD', diagnosegruppe: 'LY', therapie_bereich: 'physio',
      leads: { id: 'p-bernd', first_name: 'Bernd', last_name: 'Schmidt' },
    },
  ];

  const erg = fristenAuswerten(rezepte, heute);
  assert.equal(erg.length, 4);
  assert.equal(erg[0].kategorie, 'ueberfaellig');
  assert.equal(erg[0].tageDiff, -4);
  assert.equal(erg[1].kategorie, 'bald');
  assert.equal(erg[1].quelle, 'podologie');
  assert.equal(erg[2].kategorie, 'geplant');
  assert.equal(erg[2].anzahl, 2);
  assert.equal(erg[3].kategorie, 'abrechnung');

  const berichte = therapieberichteAufbereiten(rezepte);
  assert.equal(berichte.length, 1);
  assert.equal(berichte[0].rxId, 'rx-2');
});

test('F-01 rezKpiAuswerten: Dashboard und Überblick liefern identische Zahlen inkl. Entwurf und ohne geschlossene VOs', () => {
  const heute = '2026-11-21';
  // 28 Tage ab 2026-10-28 = 2026-11-25 (in 4 Tagen <= 7 Tage)
  const rezepte = [
    {
      id: 'rx-entwurf', patient_id: 'p-1', status: 'parsed', gueltig_bis: null,
      ausstellungsdatum: '2026-10-28', behandlungsbeginn: null, is_dringend: false,
      heilmittel: 'KG', diagnosegruppe: 'WS2', therapie_bereich: 'physio',
      leads: { id: 'p-1', first_name: 'Änne', last_name: 'TEST-Größer' },
    },
    {
      id: 'rx-bestaetigt', patient_id: 'p-2', status: 'confirmed', gueltig_bis: null,
      ausstellungsdatum: '2026-10-28', behandlungsbeginn: null, is_dringend: false,
      heilmittel: 'MT', diagnosegruppe: 'EX2', therapie_bereich: 'physio',
      leads: { id: 'p-2', first_name: 'Jörg', last_name: 'TEST-Müller' },
    },
    {
      id: 'rx-therapie-1', patient_id: 'p-3', status: 'in_therapy', gueltig_bis: null,
      ausstellungsdatum: '2026-10-20', behandlungsbeginn: '2026-11-01', is_dringend: false,
      therapie_bereich: 'physio',
    },
    {
      id: 'rx-therapie-2', patient_id: 'p-4', status: 'in_therapy', gueltig_bis: null,
      ausstellungsdatum: '2026-10-22', behandlungsbeginn: '2026-11-05', is_dringend: false,
      therapie_bereich: 'physio',
    },
    // Stornierte VO darf NICHT zählen (auch wenn fristnah)
    {
      id: 'rx-storno', patient_id: 'p-5', status: 'cancelled', gueltig_bis: null,
      ausstellungsdatum: '2026-10-20', behandlungsbeginn: null, is_dringend: false,
      therapie_bereich: 'physio',
    },
    // Bereits bezahlte Podologie-VO (status='confirmed', abrechnung_status='paid') darf NICHT zählen
    {
      id: 'rx-podo-paid', patient_id: 'p-6', status: 'confirmed', abrechnung_status: 'paid',
      ausstellungsdatum: '2026-10-20', behandlungsbeginn: null, is_dringend: false,
      therapie_bereich: 'podo',
    },
  ];

  const kpi = rezKpiAuswerten(rezepte, heute);
  const ublFristen = fristenAuswerten(rezepte, heute);
  assert.equal(kpi.overdue.length, 0);
  assert.equal(kpi.soon.length, 2);
  assert.equal(kpi.active.length, 2);
  assert.equal(kpi.soon.length, ublFristen.filter(f => f.kategorie === 'bald').length);
  assert.equal(kpi.overdue.length, ublFristen.filter(f => f.kategorie === 'ueberfaellig').length);
  assert.deepEqual(kpi.soon.map(x => x.patient_id).sort(), ['p-1', 'p-2']);

  // Leere Praxis
  const leer = rezKpiAuswerten([], heute);
  assert.equal(leer.overdue.length, 0);
  assert.equal(leer.soon.length, 0);
  assert.equal(leer.active.length, 0);
});

test('anfragenAufbereiten, wartelisteAufbereiten, aufgabenAufbereiten, offenePostenAufbereiten', () => {
  const heute = '2026-11-19';
  const anf = anfragenAufbereiten([
    { id: 'a1', preferred_date: '2026-11-24', preferred_time: '10:00:00', payment_type: 'gkv', behandlungsart: 'KG', created_at: '2026-11-18T10:00:00Z', patients: { vorname: 'Lea', nachname: 'Koch' } },
  ], heute);
  assert.equal(anf[0].name, 'Lea Koch');
  assert.equal(anf[0].art, 'GKV');
  assert.equal(anf[0].alterLabel, 'Gestern');

  const wl = wartelisteAufbereiten([
    { id: 'w1', lead_id: 'l1', priority: 1, created_at: '2026-11-15T10:00:00Z', leads: { first_name: 'Berta', last_name: 'Neu' }, services: { title: 'MT' } },
    { id: 'w2', lead_id: 'l2', priority: 3, created_at: '2026-11-19T08:00:00Z', leads: { first_name: 'Anton', last_name: 'Eilig' }, services: { title: 'KG' } },
  ], heute);
  assert.equal(wl[0].name, 'Anton Eilig');
  assert.equal(wl[0].prioLabel, 'Dringend');

  const aufg = aufgabenAufbereiten([
    { id: 't1', text: 'Kasse anrufen', faellig_am: '2026-11-25', leads: null },
    { id: 't2', text: 'Rezept nachfordern', faellig_am: '2026-11-17', lead_id: 'l1', leads: { first_name: 'Karin', last_name: 'Hoffmann' } },
  ], heute);
  assert.equal(aufg[0].id, 't2');
  assert.equal(aufg[0].ueberfaellig, true);
  assert.equal(aufg[0].faelligLabel, '2 T. überfällig');

  const rech = offenePostenAufbereiten({
    posten: [
      { art: 'rechnung', id: 'r1', bezeichnung: 'Privatrechnung', nummer: 'RE-2026-0142', patient: 'Muster, Max', patient_id: 'l1', datum: '2026-11-01', tage: 18, betrag: 310.5 },
      { art: 'zuzahlung', id: 'rx1', bezeichnung: 'Zuzahlung', nummer: null, patient: 'Klein, Lisa', patient_id: 'l2', datum: '2026-11-15', tage: 4, betrag: 89.5 },
    ],
    summen: { gesamt: { anzahl: 2, summe: 400 } },
  });
  assert.equal(rech.summeEur, 400);
  assert.deepEqual(rech.liste.map(r => [r.id, r.nummer, r.leadId]), [['r1', 'Privatrechnung RE-2026-0142', 'l1'], [null, 'Zuzahlung', 'l2']]);
  assert.deepEqual(offenePostenAufbereiten({}), { liste: [], summeEur: 0, ueberfaelligAnzahl: 0 });
  assert.equal(rech.ueberfaelligAnzahl, 1);
  assert.equal(rech.liste[0].ueberfaellig, true);
});

test('geburtstageAufbereiten, abwesenheitenAufbereiten, nichtErscheinerAufbereiten', () => {
  const leads = [
    { id: '1', first_name: 'Sabine', last_name: 'Kurz', geburtsdatum: '1980-12-28' },
    { id: '2', first_name: 'Max', last_name: 'Winter', geburtsdatum: '1990-01-03' },
    { id: '3', first_name: 'Lena', last_name: 'Spät', geburtsdatum: '1975-01-20' },
  ];
  const r7 = geburtstageAufbereiten(leads, '2026-12-28', 7);
  assert.equal(r7.length, 2);
  assert.equal(r7[0].istHeute, true);
  assert.equal(r7[0].alterWird, 46);
  assert.equal(r7[1].tageBis, 6);
  assert.equal(geburtstageAufbereiten(leads, '2026-12-28', 30).length, 3);

  const abw = abwesenheitenAufbereiten([
    { id: '1', start_date: '2026-12-10T00:00:00Z', end_date: '2026-12-12T00:00:00Z', type: 'urlaub', profiles: { business_name: 'Anna Berg' } },
    { id: '2', start_date: '2026-11-18T00:00:00Z', end_date: '2026-11-22T00:00:00Z', type: 'krank', profiles: { business_name: 'Tom Klein' } },
  ], '2026-11-19', 30);
  assert.equal(abw[0].name, 'Tom Klein');
  assert.equal(abw[0].istAktiv, true);

  // F-07 / 9.6: Kachel rechnet fest auf 14 Tage mit Untertitel „heute aktiv: X“
  const abw14 = abwesenheitenAufbereiten([
    { id: '1', start_date: '2026-12-07T00:00:00Z', end_date: '2026-12-13T00:00:00Z', type: 'urlaub', profiles: { business_name: 'QA Testtherapeut' } },
  ], '2026-11-21', 14);
  const kachel0 = abwesenheitKachelAuswerten(abw14);
  assert.equal(kachel0.anzahl, 0);
  assert.equal(kachel0.heuteAktiv, 0);
  assert.equal(kachel0.untertitel, 'heute aktiv: 0');

  const kachelAktiv = abwesenheitKachelAuswerten(abw.slice(0, 1), { aufgabenAnzahl: 2, ueberfAufgaben: 1 });
  assert.equal(kachelAktiv.anzahl, 1);
  assert.equal(kachelAktiv.heuteAktiv, 1);
  assert.equal(kachelAktiv.untertitel, 'heute aktiv: 1 · 2 Aufgaben (1 fällig)');

  const kachelZukunft = abwesenheitKachelAuswerten([{ istAktiv: false }]);
  assert.equal(kachelZukunft.anzahl, 1);
  assert.equal(kachelZukunft.untertitel, 'heute aktiv: 0');

  const ns = nichtErscheinerAufbereiten([
    { id: 'b1', lead_id: 'l1', customer_name: 'Paul Muster', start_time: '2026-11-18T13:30:00Z', services: { title: 'Krankengymnastik' } },
  ], '2026-11-19');
  assert.equal(ns[0].vorText, 'Gestern');
  assert.equal(initialen('Jörg TEST-Müller'), 'JT');
  assert.equal(suchePasst('müller', ['Jörg Müller', 'KG']), true);
});

test('telefonLink & rezeptPruefbedarfAufbereiten (Absetzungen vor Scans)', () => {
  assert.deepEqual(telefonLink('+49 171 / 123-4567'), { anzeige: '+49 171 / 123-4567', href: 'tel:+491711234567' });
  assert.equal(telefonLink('123'), null);
  assert.equal(telefonLink('javascript:alert(1)'), null);

  const p = rezeptPruefbedarfAufbereiten([
    { id: 'r1', status: 'parsed', abrechnung_status: null, ausstellungsdatum: '2026-11-18', heilmittel: 'KG', leads: { first_name: 'Anna', last_name: 'Scan' } },
    { id: 'r2', status: 'confirmed', abrechnung_status: 'rejected', ausstellungsdatum: '2026-10-10', heilmittel: 'MT', leads: { first_name: 'Bernd', last_name: 'Kasse' } },
    { id: 'r2b', status: 'confirmed', abrechnung_status: 'teilabsetzung', ausstellungsdatum: '2026-10-12', heilmittel: 'KG', leads: { first_name: 'Clara', last_name: 'Teil' } },
    { id: 'r3', status: 'confirmed', abrechnung_status: 'bereit', ausstellungsdatum: '2026-11-01', heilmittel: 'MLD', leads: { first_name: 'Ok', last_name: 'Fall' } },
    // Nicht existierender Altstring 'absetzung' darf nicht als Absetzung matchen
    { id: 'r4', status: 'confirmed', abrechnung_status: 'absetzung', ausstellungsdatum: '2026-10-11', heilmittel: 'KG', leads: { first_name: 'Alt', last_name: 'String' } },
    // Geschlossene stornierte VO darf nicht in Prüfbedarf landen
    { id: 'r5', status: 'cancelled', abrechnung_status: 'rejected', ausstellungsdatum: '2026-10-11', heilmittel: 'KG', leads: { first_name: 'Storno', last_name: 'Fall' } },
  ]);
  assert.equal(p.length, 3);
  assert.equal(p[0].art, 'absetzung');
  assert.equal(p[0].etikett, 'Absetzung');
  assert.equal(p[0].schwere, 'danger');
  assert.equal(p[1].art, 'absetzung');
  assert.equal(p[1].etikett, 'Teilabsetzung');
  assert.equal(p[1].schwere, 'danger');
  assert.equal(p[2].art, 'scan');
  assert.equal(p[2].schwere, 'warning');
});

test('Überblick-Ansicht und Panel-Markup enthalten keine Emojis', () => {
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u;
  const html = fs.readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
  const start = html.indexOf('id="panel-overview"');
  const end = html.indexOf('</section>', start);
  assert.ok(start > 0 && end > start, 'panel-overview im HTML vorhanden');
  assert.ok(html.slice(start, end).includes('id="ublSteuerungWrap"'), 'Praxis-Steuerung im panel-overview integriert');
  assert.equal(emojiRe.test(html.slice(start, end)), false, 'panel-overview ohne Emojis');

  const ansicht = fs.readFileSync(new URL('./ueberblick-ansicht.js', import.meta.url), 'utf8');
  assert.equal(emojiRe.test(ansicht), false, 'ueberblick-ansicht.js ohne Emojis');
});

test('N-2 & N-3: Wochenleiste zählt Gruppentermin-Kinder nicht doppelt, Singular/Plural und Standort wie Dashboard', () => {
  const jetzt = new Date('2026-11-21T10:00:00Z');
  const w = wochenAuslastungAufbereiten([
    { id: 'b1', user_id: 'u1', start_time: '2026-11-24T09:00:00Z', status: 'confirmed', hausbesuch: false, group_parent_id: null },
    { id: 'b2', user_id: 'u2', start_time: '2026-11-24T11:30:00Z', status: 'confirmed', hausbesuch: true, group_parent_id: null },
    { id: 'b3-child', user_id: 'u2', start_time: '2026-11-24T11:30:00Z', status: 'confirmed', hausbesuch: false, group_parent_id: 'b2' },
  ], '2026-11-21', jetzt);
  const di = w.tage.find(t => t.tagIso === '2026-11-24');
  assert.equal(di?.anzahl, 2, 'Beide Haupttermine (zwei Mitarbeiter) werden gezählt, Gruppenkind nicht');
  assert.equal(di?.hausbesuche, 1);

  const ansicht = fs.readFileSync(new URL('./ueberblick-ansicht.js', import.meta.url), 'utf8');
  assert.match(ansicht, /t\.anzahl === 1 \? 'Termin' : 'Termine'/, 'Singular/Plural für Termine im Wochen-aria-label');
  assert.match(ansicht, /t\.hausbesuche === 1 \? 'Hausbesuch' : 'Hausbesuche'/, 'Singular/Plural für Hausbesuche');
  assert.match(ansicht, /aria-label="\$\{escStandard\(titel\)\}"/, 'Explizites aria-label an den Wochen-Buttons');
  // Phase I (09.12.2026): N-3 überholt — Kalender filtert nach Standort, „Heutige Termine“ auch; die Woche folgt.
  assert.match(ansicht, /const wochePromise = scope\(/, 'wochePromise lädt mit bizScope wie „Heutige Termine“/Kalender');
  assert.match(ansicht, /\.neq\('status', 'cancelled'\), 'activities'\)/, 'Termine unter Kategorie activities');
});

test('umsatzRetterAufbereiten: erkennt 14-Tage-Unterbrechung (nicht Podologie), fehlende Folgetermine und Folgerezepte', () => {
  const heute = '2026-11-23';
  const rezepte = [
    // 1) Physio: letzter Termin vor 15 Tagen, noch offen, kein Folgetermin -> danger Unterbrechung >14 T.
    {
      id: 'rx-u15', patient_id: 'p1', behandlungsbeginn: '2026-11-01', status: 'in_therapy',
      therapie_bereich: 'physio', anzahl_einheiten: 6, heilmittel: 'KG', diagnosegruppe: 'WS2',
      leads: { id: 'p1', first_name: 'Anna', last_name: 'Alt', phone: '030111' },
    },
    // 2) Physio: letzter Termin vor 11 Tagen, kein Folgetermin -> warning Unterbrechung droht (noch 3 T.)
    {
      id: 'rx-u11', patient_id: 'p2', behandlungsbeginn: '2026-11-01', status: 'in_therapy',
      therapie_bereich: 'physio', anzahl_einheiten: 10, heilmittel: 'MT', diagnosegruppe: 'EX2',
      leads: { id: 'p2', first_name: 'Bernd', last_name: 'Bald' },
    },
    // 3) Podologie: letzter Termin vor 20 Tagen, noch offen, kein Folgetermin -> KEINE 14-Tage-Unterbrechung, sondern Ohne Folgetermin!
    {
      id: 'rx-podo', patient_id: 'p3', behandlungsbeginn: '2026-11-03', status: 'in_therapy',
      therapie_bereich: 'podo', anzahl_einheiten: 6, heilmittel: 'Podologische Behandlung',
      leads: { id: 'p3', first_name: 'Clara', last_name: 'Podo' },
    },
    // 4) Physio: 5/6 absolviert + letzter Termin geplant -> Folgerezept anfordern (neutral)
    {
      id: 'rx-folge', patient_id: 'p4', behandlungsbeginn: '2026-10-20', status: 'in_therapy',
      therapie_bereich: 'physio', anzahl_einheiten: 6, heilmittel: 'MLD',
      leads: { id: 'p4', first_name: 'Dora', last_name: 'Folge' },
    },
    // 5) Noch nicht gestartet / OCR-Entwurf / geschlossen -> ignorieren
    {
      id: 'rx-neu', patient_id: 'p5', behandlungsbeginn: null, status: 'confirmed',
      therapie_bereich: 'physio', anzahl_einheiten: 6, leads: { id: 'p5', first_name: 'Neu', last_name: 'X' },
    },
    {
      id: 'rx-zu', patient_id: 'p6', behandlungsbeginn: '2026-10-01', status: 'completed',
      therapie_bereich: 'physio', anzahl_einheiten: 6, leads: { id: 'p6', first_name: 'Zu', last_name: 'X' },
    },
  ];

  const termine = [
    { verordnung_id: 'rx-u15', start_time: '2026-11-08T09:00:00+01:00', status: 'completed' },
    { verordnung_id: 'rx-u11', start_time: '2026-11-12T09:00:00+01:00', status: 'completed' },
    { verordnung_id: 'rx-podo', start_time: '2026-11-03T09:00:00+01:00', status: 'completed' },
    { verordnung_id: 'rx-folge', start_time: '2026-11-26T09:00:00+01:00', status: 'confirmed' },
  ];
  const sitzungen = [
    { prescription_id: 'rx-folge', status: 'done', done_at: '2026-11-18T10:00:00+01:00' },
    { prescription_id: 'rx-folge', status: 'done', done_at: '2026-11-15T10:00:00+01:00' },
    { prescription_id: 'rx-folge', status: 'done', done_at: '2026-11-12T10:00:00+01:00' },
    { prescription_id: 'rx-folge', status: 'done', done_at: '2026-11-08T10:00:00+01:00' },
    { prescription_id: 'rx-folge', status: 'done', done_at: '2026-11-04T10:00:00+01:00' },
  ];

  const erg = umsatzRetterAufbereiten(rezepte, termine, sitzungen, heute);
  assert.deepEqual(erg.map(e => [e.rxId, e.art, e.schwere]), [
    ['rx-u15', 'unterbrechung', 'danger'],
    ['rx-u11', 'unterbrechung', 'warning'],
    ['rx-podo', 'ohne_folgetermin', 'warning'],
    ['rx-folge', 'folgeverordnung', 'neutral'],
  ]);
  assert.match(erg[0].hinweis, /Seit 15 T\./);
  assert.match(erg[1].hinweis, /Noch 3 Tage/);
  assert.match(erg[2].hinweis, /Noch 5 von 6 Einheiten offen/);
  assert.match(erg[3].hinweis, /5\/6 — Folgerezept beim Arzt anfordern/);

  // Regressionstest: Physio-Zukunftstermine hängen über prescription_sessions.booking_id (nicht nur bookings.verordnung_id)
  const ansicht = fs.readFileSync(new URL('./ueberblick-ansicht.js', import.meta.url), 'utf8');
  assert.match(ansicht, /select\('prescription_id, booking_id, done_at, status'\)/, 'Physio-Sitzungen müssen booking_id mitladen');
  assert.match(ansicht, /verordnung_id: rxId/, 'Geladene Physio-Termine werden auf ihre prescription_id abgebildet');

  // Regressionstest: status='completed', heilmittel_items[0].einheiten und Blanko (keine feste Einheitengrenze)
  const sonder = umsatzRetterAufbereiten(
    [
      {
        id: 'rx-items', patient_id: 'p7', behandlungsbeginn: '2026-11-18', status: 'in_therapy',
        therapie_bereich: 'physio', anzahl_einheiten: null, heilmittel_items: [{ einheiten: 6 }],
        leads: { id: 'p7', first_name: 'Erika', last_name: 'Items' },
      },
      {
        id: 'rx-blanko', patient_id: 'p8', behandlungsbeginn: '2026-11-18', status: 'in_therapy',
        therapie_bereich: 'physio', is_blanko: true, anzahl_einheiten: null,
        leads: { id: 'p8', first_name: 'Fritz', last_name: 'Blanko' },
      },
    ],
    [{ verordnung_id: 'rx-blanko', start_time: '2026-11-26T09:00:00+01:00', status: 'confirmed' }],
    [
      { prescription_id: 'rx-items', status: 'completed', done_at: '2026-11-18T10:00:00+01:00' },
      { prescription_id: 'rx-items', status: 'completed', done_at: '2026-11-20T10:00:00+01:00' },
    ],
    heute
  );
  assert.equal(sonder.length, 1, 'Blanko mit Folgetermin löst keinen Falschalarm aus');
  assert.equal(sonder[0].rxId, 'rx-items');
  assert.match(sonder[0].hinweis, /Noch 4 von 6 Einheiten offen/);
});

test("ueberblick-ansicht: ladeAbwesenheitenUndTeam erhält state.istOwner statt undefiniertem istOwner (Live-P1 24.11.)", () => {
  const ansicht = fs.readFileSync(new URL("./ueberblick-ansicht.js", import.meta.url), "utf8");
  assert.match(ansicht, /ladeAbwesenheitenUndTeam\(supabase,\s*ownerId,\s*heuteIso,\s*state\.istOwner\)/);
});

// Befund A2 (01.12.2026): Begonnene Verordnungen standen weiter unter „Behandlungsbeginn“, wenn
// `behandlungsbeginn` leer blieb (z. B. nach Korrektur „nicht erschienen“ -> erledigt). Fachlich zählt
// nur eine erbrachte Einheit (gkv-302: § 15 HeilM-RL, Verträge § 125), nicht geplant/abgesagt/verpasst.
test('A2 fristenAuswerten: erbrachte Einheit zählt als Beginn, je Verordnung, Zähler stimmt', () => {
  const heute = '2026-11-25';
  const rx = (id, extra = {}) => ({ id, patient_id: 'P-Bernd', ausstellungsdatum: '2026-11-03', status: 'in_therapy', therapie_bereich: 'physio', leads: { first_name: 'TEST', last_name: 'Bernd' }, ...extra });
  const rezepte = [rx('VO-2-4'), rx('VO-2-5', { status: 'confirmed' }), rx('VO-2-6', { status: 'confirmed' })];
  // Ohne Nachweis: alle drei offen, eine Gruppe „3×“
  const ohne = fristenAuswerten(rezepte, heute).filter((f) => f.art === 'beginn');
  assert.equal(ohne.length, 1);
  assert.equal(ohne[0].anzahl, 3);
  // Erbrachte Einheit nur bei 2-4: Gruppe zählt 2, und der Klick führt auf eine NICHT begonnene VO
  const erbracht = new Map([['VO-2-4', '2026-11-06']]);
  const mit = fristenAuswerten(rezepte, heute, { erbracht }).filter((f) => f.art === 'beginn');
  assert.equal(mit.length, 1);
  assert.equal(mit[0].anzahl, 2);
  assert.notEqual(mit[0].rxId, 'VO-2-4');
  assert.equal(mit[0].stichtagIso, '2026-12-01');
  // Alle erbracht: keine Beginn-Frist mehr
  const alle = new Map(rezepte.map((r) => [r.id, '2026-11-06']));
  assert.equal(fristenAuswerten(rezepte, heute, { erbracht: alle }).filter((f) => f.art === 'beginn').length, 0);
  // Status „in_therapy“ allein ist KEIN Nachweis (sitzungsfortschritt.js setzt ihn ohne erbrachte Einheit)
  assert.equal(fristenAuswerten([rx('VO-x')], heute).filter((f) => f.art === 'beginn').length, 1);
});

// Befund A3 (01.12.2026): Überblick zeigte „Thermotherapie“ (Freitext behandlungsart), das Panel
// „Manuelle Lymphdrainage 45 min · 3 Sitzungen“ (gewählte Leistung). Eine Quelle für beide.
test('A3 anfrageLeistungText: gewählte Leistung zuerst, Abweichung zur Verordnung sichtbar, Sitzungen', () => {
  const beide = { services: { title: 'Manuelle Lymphdrainage 45 min' }, behandlungsart: 'Thermotherapie', session_count: 3 };
  assert.equal(anfrageLeistungText(beide), 'Manuelle Lymphdrainage 45 min · 3 Sitzungen · laut Verordnung: Thermotherapie');
  assert.equal(anfrageLeistungText({ services: { title: 'KG' }, behandlungsart: ' kg ', session_count: 1 }), 'KG · 1 Sitzung');
  assert.equal(anfrageLeistungText({ services: null, behandlungsart: 'Thermotherapie', session_count: null }), 'Thermotherapie');
  assert.equal(anfrageLeistungText({}), '—');
  const anf = anfragenAufbereiten([{ id: 'a', preferred_date: '2026-12-08', preferred_time: '15:00:00', payment_type: 'gkv', created_at: '2026-12-01T10:00:00Z', patients: { vorname: 'TEST', nachname: 'Anfrage' }, ...beide }], '2026-12-01');
  assert.equal(anf[0].leistung, anfrageLeistungText(beide));
});

test('fristenAuswerten: GKV-Beginnfrist nur für Kasse (und Ergo-BG), Entlassmanagement 7 Tage', () => {
  const heute = '2026-12-28';
  const basis = { status: 'confirmed', ausstellungsdatum: '2026-12-10', leads: { id: 'p1', first_name: 'TEST', last_name: 'A' } };
  const ohneArt = fristenAuswerten([{ ...basis, id: 'r-leer', therapie_bereich: 'physio', rezeptart: null }], heute);
  assert.equal(ohneArt.filter((f) => f.art === 'beginn').length, 1, 'leere Rezeptart bleibt Kasse');
  for (const [art, bereich] of [['privat', 'physio'], ['selbstzahler', 'physio'], ['bg', 'physio'], ['kassen', 'ernaehrung']]) {
    const r = fristenAuswerten([{ ...basis, id: `r-${art}-${bereich}`, rezeptart: art, therapie_bereich: bereich }], heute);
    assert.equal(r.filter((f) => f.art === 'beginn').length, 0, `${art}/${bereich} ohne GKV-Beginnfrist`);
  }
  const ergoBg = fristenAuswerten([{ ...basis, id: 'r-ergo-bg', rezeptart: 'bg', therapie_bereich: 'ergo' }], heute);
  assert.equal(ergoBg.filter((f) => f.art === 'beginn').length, 1, 'Ergo-BG behält BG-Beginnfrist');
  const entlass = fristenAuswerten([{
    ...basis, id: 'r-entlass', rezeptart: 'kassen', therapie_bereich: 'physio',
    ausstellungsdatum: '2026-12-20', entlassmanagement: true, entlassungsdatum: '2026-12-22',
  }], heute);
  const eintrag = entlass.find((f) => f.art === 'beginn');
  assert.equal(eintrag?.stichtagIso, '2026-12-29');
  assert.equal(eintrag?.artLabel, '7 Tage nach Entlassung');
  const entlassOhneDatum = fristenAuswerten([{
    ...basis, id: 'r-entlass-leer', rezeptart: 'kassen', therapie_bereich: 'podo',
    ausstellungsdatum: '2026-12-20', entlassmanagement: true, entlassungsdatum: null,
  }], heute);
  assert.equal(entlassOhneDatum.filter((f) => f.art === 'beginn').length, 0, 'ohne Entlassungsdatum kein 28-Tage-Ersatz');
});
