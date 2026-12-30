/**
 * Scheibe E7 — Temporäre Schienen in der Ergotherapie (Betrag, Kostenvoranschlag, Abrechnung).
 *
 * Handrechnung (Anlage 2 § 125 SGB V ab 01.07.2026, Z. 351–360, 438–461, 479–481):
 *   1) 10 × 54102 (59,27 €; Zuzahlung 5,93 €) = Brutto 592,70 €, proz. Zuzahlung 59,30 €
 *      + 1 Schiene 54405 = 180,00 € (Zuzahlung 0,00 €, zuzahlungsfrei)
 *      + Blattgebühr 2026 = 10,00 € (ab 2027 = 15,00 €)
 *      => Gesamtbrutto = 772,70 €, Gesamtzuzahlung = 69,30 € (2026), Netto Kasse = 703,40 €
 *   2) Zwei Schienen zu je 300,00 € (<= 400,00 € je Schiene):
 *      => 2 × 54405 à 300,00 € = 600,00 € ohne Kostenvoranschlag, Zuzahlung 0,00 €
 *   3) Grenzwerte je Schiene: 400,00 € (40000 Cent) => 54405 ohne KVA; 400,01 € (40001 Cent) => 54406 mit KVA + Vollsperre
 *   4) KVA 500,00 € (50000 Cent): Endbetrag 550,00 € (+10 %) => zulässig; 550,01 € (+10,002 %) => gesperrt (neuer KVA)
 *   5) Abbruch nach 2 × 54102 (118,54 €; ZU 11,86 €) + Schiene 180,00 € (ZU 0,00 €):
 *      => Gesamtbrutto = 298,54 €, Gesamtzuzahlung = 21,86 € (10,00 € Blatt + 11,86 € proz.), Netto = 276,68 €
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ERGO_SCHIENE_KVA_GRENZE_CENT,
  ERGO_SCHIENE_54406_ABRECHENBAR,
  ERGO_SCHIENE_HINWEIS_G30,
  berechneKvaIntervalle,
  pruefeKvaAbweichung,
  pruefeSchienenEingabe,
  pruefeSchienenAbrechnung,
  schienePositionFuer,
  einreichungsfristNachAbschluss,
} from './ergo-schiene.js';
import { pruefeHeilmittelItems } from './heilmittel-items-pruefen.js';
import { resolvePreis } from '../billing/preise/resolver.js';
import { physioLeistungszeilen, teileLeistungen } from '../billing/codes/physio-leistungszeilen.js';
import { rechneLeistungszeilen, betraegeDerKassendatei, ladeVerordnungFuerSoll } from '../billing/zuzahlung/verordnung-soll.js';
import { erbrachteAusSitzungen } from '../billing/zuzahlung/erbrachte-sitzungen.js';
import { ohneSchienen, schienenZeilen } from '../billing/codes/ergo-schienen-zeilen.js';
import { calcAbrechnungsfallTotals } from '../billing/dta/builder.js';
import { buildDtaFile } from '../billing/dta/builder.js';
import { preflight } from '../billing/dta/preflight.js';
import { renderBegleitzettelBundle } from '../billing/pdf/begleitzettel.template.js';
import { fixture } from './rezept-erfassung.harness.mjs';

process.env.SUPABASE_URL ||= 'https://synthetic.supabase.local';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-service-role-key';
const { betragFuerEinheiten } = await import('../billing/api/zuzahlung.routes.js');
const { mapPrescriptionToDtaShape } = await import('../billing/api/abrechnung.routes.js');

const HEUTE = '2026-10-20';

/** @param {number} n @param {string} [start] */
function macheSitzungen(n, start = '2026-10-01') {
  const base = new Date(`${start}T09:00:00Z`).getTime();
  return Array.from({ length: n }, (_, i) => ({
    id: `sess-${i + 1}`,
    session_number: i + 1,
    status: 'done',
    done_at: new Date(base + i * 2 * 86400_000).toISOString(),
    heilmittel_index: 0,
    ergaenzend_erbracht: false,
    bookings: { hausbesuch: false },
  }));
}

/** @param {any} [override] */
function basisErgoRx(override = {}) {
  return {
    id: '50000000-0000-4000-8000-000000000701',
    owner_id: 'owner-1',
    patient_id: 'pat-1',
    therapie_bereich: 'ergo',
    rezeptart: 'kassen',
    is_blanko: false,
    is_lhb_bvb: false,
    zuzahlung_befreit: false,
    ausstellungsdatum: '2026-09-28',
    behandlungsbeginn: '2026-10-01',
    diagnosegruppe: 'SB1',
    leitsymptomatik: 'a',
    icd10: 'M18.1',
    frequenz: '2x wöchentlich',
    heilmittel: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)',
    heilmittel_position: '54102',
    heilmittel_items: null,
    anzahl_einheiten: 10,
    vorrangig_einheiten: 10,
    doppelbehandlung: false,
    hausbesuch: false,
    hausbesuch_ort: null,
    entlassmanagement: false,
    entlassungsdatum: null,
    krankenkasse_ik: '104212505',
    kostentraeger_ik: '104212505',
    doctor_lanr: '123456601',
    doctor_bsnr: '123456700',
    befreiungen: [],
    leads: {
      first_name: 'Erika',
      last_name: 'Muster',
      geburtsdatum: '1960-05-10',
      versichertennummer: 'A123456780',
      versichertenstatus: '10000',
      street: 'Musterweg 1',
      plz: '53721',
      city: 'Siegburg',
      patientennummer: 101,
    },
    aerzte: { arzt_name: 'Dr. Test', lanr: '123456601', bsnr: '123456700' },
    prescription_sessions: macheSitzungen(10),
    schienen: [],
    ...override,
  };
}

// ── Punkt 1: Schiene nicht in heilmittel_items; 3 Heilmittel + Schiene; nur mit MFB/SPB ──

test('Punkt 1: Schiene (54405/54406/54445/54446) wird in heilmittel_items abgelehnt', () => {
  for (const code of ['54405', '54406', 'X4405', 'X4406', '54445', '54446']) {
    const r = pruefeHeilmittelItems([{ code, einheiten: 1 }], { therapie_bereich: 'ergo' });
    assert.equal(r.ok, false, `${code} muss abgelehnt werden`);
    assert.equal(r.status, 422);
    assert.match(r.error, /Schiene/i);
  }
});

test('Punkt 1: 3 vorrangige Heilmittel + Schienen in prescriptions.schienen erlaubt; ohne MFB/SPB gesperrt', () => {
  const dreiItems = [
    { code: '54102', einheiten: 4 },
    { code: '54103', einheiten: 3 },
    { code: '54104', einheiten: 3 },
  ];
  assert.equal(pruefeHeilmittelItems(dreiItems, { therapie_bereich: 'ergo' }).ok, true);

  const okMitMfb = pruefeSchienenEingabe(
    [{ art: 'lagerung', koerperteil: 'Handgelenk', seite: 'rechts', material: 'Thermoplast', minuten: 30, betrag_cent: 18000, abgegeben_am: '2026-10-05', vorgang: 'neu' }],
    { therapie_bereich: 'ergo', heilmittel_items: dreiItems },
  );
  assert.equal(okMitMfb.ok, true);

  const okMitSpb = pruefeSchienenEingabe(
    [{ art: 'funktion', koerperteil: 'Daumen', seite: 'links', material: 'Orfit', minuten: 45, betrag_cent: 22000, abgegeben_am: '2026-10-05', vorgang: 'neu' }],
    { therapie_bereich: 'ergo', heilmittel_position: '54103' },
  );
  assert.equal(okMitSpb.ok, true);

  const ohneMfbSpb = pruefeSchienenEingabe(
    [{ art: 'lagerung', koerperteil: 'Hand', seite: 'links', material: 'Thermoplast', minuten: 20, betrag_cent: 15000, abgegeben_am: '2026-10-05', vorgang: 'neu' }],
    { therapie_bereich: 'ergo', heilmittel_position: '54104', heilmittel: 'Hirnleistungstraining' },
  );
  assert.equal(ohneMfbSpb.ok, false);
  assert.match(ohneMfbSpb.error, /motorisch-funktionell|sensomotorisch-perzeptiv/i);
});

// ── Punkt 2 & 4: Aufwand je angefangene 15 Min, Grenzwerte 400,00 / 400,01, 10 %-Abweichung ──

test('Punkt 4: KVA-Aufwand (31 Min = 3), Grenzwerte 400,00 / 400,01 und ±10 %-Grenze', () => {
  assert.equal(ERGO_SCHIENE_KVA_GRENZE_CENT, 40000);
  assert.match(ERGO_SCHIENE_HINWEIS_G30, /Kostenvoranschlag/i);

  assert.equal(berechneKvaIntervalle(0), 0);
  assert.equal(berechneKvaIntervalle(1), 1);
  assert.equal(berechneKvaIntervalle(15), 1);
  assert.equal(berechneKvaIntervalle(30), 2);
  assert.equal(berechneKvaIntervalle(31), 3);
  assert.equal(berechneKvaIntervalle(45), 3);

  assert.equal(schienePositionFuer({ betrag_cent: 40000 }, false), '54405');
  assert.equal(schienePositionFuer({ betrag_cent: 40001 }, false), '54406');
  assert.equal(schienePositionFuer({ betrag_cent: 40000 }, true), '54445');
  assert.equal(schienePositionFuer({ betrag_cent: 40001 }, true), '54446');

  assert.equal(pruefeKvaAbweichung(50000, 55000).ok, true, '500,00 -> 550,00 (+10 %) zulässig');
  assert.equal(pruefeKvaAbweichung(50000, 55001).ok, false, '500,00 -> 550,01 (+10,002 %) gesperrt');
  assert.equal(pruefeKvaAbweichung(50000, 45000).ok, true, '500,00 -> 450,00 (-10 %) zulässig');
  assert.equal(pruefeKvaAbweichung(50000, 44999).ok, false, '500,00 -> 449,99 (-10,002 %) gesperrt');
});

// ── Punkt 3: Handrechnung 10 × 54102 + Schiene 180,00 €; 2 × 300,00 €; Kind; befreit; Abbruch ──

test('Punkt 3: 10 × 54102 + Schiene 180,00 € über Soll, Quittung, Kassendatei V21 und V22', () => {
  const rx = basisErgoRx({
    schienen: [{ art: 'lagerung', koerperteil: 'Handgelenk', seite: 'rechts', material: 'Thermoplast', minuten: 30, betrag_cent: 18000, abgegeben_am: '2026-10-05', vorgang: 'neu' }],
  });

  // 1. Leistungszeilen
  const zeilen = physioLeistungszeilen(rx, rx.prescription_sessions, 'ergo');
  assert.equal(zeilen.length, 10, 'die Schiene ist kein Behandlungstermin');
  const [schieneZeile] = schienenZeilen(rx);
  assert.equal(schieneZeile.code, '54405');
  assert.equal(schieneZeile.betrag_eur, 180);

  // 2. Soll ohne Schiene: 10 × 59,27 = 592,70 €, Zuzahlung 59,30 + 10,00 = 69,30 €
  const soll = rechneLeistungszeilen({ rx, erbracht: erbrachteAusSitzungen(rx, 'ergotherapie'), sector: 'ergotherapie', heute: HEUTE });
  assert.equal(soll.live.brutto, 592.70);
  assert.equal(soll.live.gesZuzahlung, 69.30);
  assert.equal(soll.live.pauschZuzahlung, 10.00);
  assert.equal(soll.live.prozZuzahlung, 59.30);

  // 3. Quittung / betragFuerEinheiten
  const q = betragFuerEinheiten({ rx, lead: rx.leads, sector: 'ergotherapie', einheiten: 10, heute: HEUTE });
  assert.equal(q.betrag, 69.30);

  // 4. Kassendatei-Beträge
  const kasse = betraegeDerKassendatei({ rx, sector: 'ergotherapie', heute: HEUTE });
  assert.equal(kasse.datei?.brutto, 772.70);
  assert.equal(kasse.datei?.zuzahlung, 69.30);

  // 5. Echter DTA-Mapper + buildDtaFile V21 und V22
  const dtaRx = mapPrescriptionToDtaShape(rx, rx.leads, rx.aerzte, null, 'ergotherapie');
  const dtaSchiene = dtaRx.sessions.find((s) => s.positionsnummer === '54405');
  assert.ok(dtaSchiene, '54405 in DTA-Sitzungen');
  assert.equal(dtaSchiene.einzelbetrag, 180);
  assert.equal(dtaSchiene.zuzahlungProPos, 0);
  assert.equal(dtaSchiene.datumLeistung, '2026-10-05');

  const dtaInput = {
    absender: { ik: '801234561', name: 'Praxis Ergo Test' },
    empfaenger: { ik: '104212505', name: 'AOK Test' },
    rechnung: { sammelRechnungsnummer: 'ERGO-2026-001', datum: '2026-10-25', datennummer: 1, rechnungsart: '1' },
    vkz: '01',
    prescriptions: [dtaRx],
  };

  for (const tp5Version of ['21', '22']) {
    const pre = preflight({ ...dtaInput, tp5Version });
    assert.equal(pre.ok, true, `Preflight V${tp5Version} muss ok sein: ${JSON.stringify(pre.errors)}`);
    const built = buildDtaFile({ ...dtaInput, tp5Version, transfernummer: 1 });
    assert.match(built.content, /EHE\+26:00501\+54405\+1,00\+180,00\+20261005/, `EHE 54405 in V${tp5Version}`);
    assert.equal(built.totals.brutto, 772.70, `Brutto V${tp5Version}`);
    assert.equal(built.totals.gesZuzahlung, 69.30, `Zuzahlung V${tp5Version}`);
    assert.equal(built.totals.netto, 703.40, `Netto V${tp5Version}`);
  }
});

test('Punkt 3: Zwei Schienen je 300,00 € ergeben zweimal 54405 ohne KVA-Sperre', () => {
  const rx = basisErgoRx({
    schienen: [
      { art: 'lagerung', koerperteil: 'Hand links', seite: 'links', material: 'Thermoplast', minuten: 30, betrag_cent: 30000, abgegeben_am: '2026-10-05', vorgang: 'neu' },
      { art: 'lagerung', koerperteil: 'Hand rechts', seite: 'rechts', material: 'Thermoplast', minuten: 30, betrag_cent: 30000, abgegeben_am: '2026-10-07', vorgang: 'neu' },
    ],
  });
  const dtaRx = mapPrescriptionToDtaShape(rx, rx.leads, rx.aerzte, null, 'ergotherapie');
  const schienenPos = dtaRx.sessions.filter((s) => s.positionsnummer === '54405');
  assert.equal(schienenPos.length, 2);
  assert.deepEqual(schienenPos.map((s) => s.einzelbetrag), [300, 300]);
  assert.deepEqual(schienenPos.map((s) => s.zuzahlungProPos), [0, 0]);
});

test('Punkt 3: Kind, befreit, und Abbruch nach Abgabe der Schiene', () => {
  const schiene = { art: 'funktion', koerperteil: 'Hand', seite: 'rechts', material: 'Orfit', minuten: 30, betrag_cent: 18000, abgegeben_am: '2026-10-03', vorgang: 'neu' };

  // Kind (unter 18)
  const kindRx = basisErgoRx({
    leads: { ...basisErgoRx().leads, geburtsdatum: '2015-03-01' },
    schienen: [schiene],
  });
  const kindSoll = rechneLeistungszeilen({ rx: kindRx, erbracht: erbrachteAusSitzungen(kindRx, 'ergotherapie'), sector: 'ergotherapie', heute: HEUTE });
  assert.equal(kindSoll.live.gesZuzahlung, 0);
  assert.equal(kindSoll.live.brutto, 592.70);

  // Befreit
  const befreitRx = basisErgoRx({ zuzahlung_befreit: true, schienen: [schiene] });
  const befreitSoll = rechneLeistungszeilen({ rx: befreitRx, erbracht: erbrachteAusSitzungen(befreitRx, 'ergotherapie'), sector: 'ergotherapie', heute: HEUTE });
  assert.equal(befreitSoll.live.gesZuzahlung, 0);
  assert.equal(befreitSoll.live.brutto, 592.70);

  // Abbruch nach 2 Sitzungen + Schiene 180,00 €
  const abbruchRx = basisErgoRx({
    status: 'cancelled',
    prescription_sessions: macheSitzungen(2),
    schienen: [schiene],
  });
  const abbruchSoll = rechneLeistungszeilen({ rx: abbruchRx, erbracht: erbrachteAusSitzungen(abbruchRx, 'ergotherapie'), sector: 'ergotherapie', heute: HEUTE });
  assert.equal(abbruchSoll.live.brutto, 118.54);
  assert.equal(abbruchSoll.live.gesZuzahlung, 21.86);
  const abbruchDta = mapPrescriptionToDtaShape(abbruchRx, abbruchRx.leads, abbruchRx.aerzte, null, 'ergotherapie');
  assert.equal(abbruchDta.sessions.filter((s) => s.positionsnummer === '54405').length, 1);
});

// ── Punkt 5: 54406 sperrt die GANZE Verordnung (einzelner Schalter + 9-Monats-Frist) ──

test('Punkt 5: 54406 sperrt die ganze Verordnung mit Klartext und 9-Monats-Frist', () => {
  assert.equal(ERGO_SCHIENE_54406_ABRECHENBAR, false, 'Einzelner Schalter standardmäßig zu');
  // Abschluss 19.10.2026 -> Ende Oktober 2026 + 9 Kalendermonate = 31.07.2027
  assert.equal(einreichungsfristNachAbschluss('2026-10-19'), '31.07.2027');

  const rx40001 = basisErgoRx({
    schienen: [{
      art: 'funktion', koerperteil: 'Unterarm', seite: 'links', material: 'Thermoplast', minuten: 60,
      betrag_cent: 40001, abgegeben_am: '2026-10-19', vorgang: 'neu',
      kva: { art_lokalisation: 'Funktionsschiene Unterarm links', material: 'Thermoplast', minuten: 60, betrag_cent: 42000, status: 'genehmigt', genehmigt_am: '2026-10-10', genehmigung_nummer: 'GEN-42' },
    }],
  });

  // Echter Aufrufer: mapPrescriptionToDtaShape (Vorprüfung, Kassendatei, Korrektur)
  assert.throws(
    () => mapPrescriptionToDtaShape(rx40001, rx40001.leads, rx40001.aerzte, null, 'ergotherapie'),
    (e) => e.status === 422
      && e.code === 'ERGO_SCHIENE_54406_GESPERRT'
      && /bestätigter Schlüssel/.test(e.message)
      && /31\.07\.2027/.test(e.message),
  );

  // Wenn Schalter geöffnet (Test-Override): ohne Genehmigung weiter gesperrt, mit >10 % Abweichung gesperrt, mit gültiger Genehmigung frei
  const ohneGen = pruefeSchienenAbrechnung(rx40001.schienen.map((s) => ({ ...s, kva: { ...s.kva, status: 'eingereicht' } })), {
    abschlusstag: '2026-10-19', schalter54406: true,
  });
  assert.equal(ohneGen.ok, false);
  const zuHoch = pruefeSchienenAbrechnung(rx40001.schienen.map((s) => ({ ...s, betrag_cent: 55001, kva: { ...s.kva, betrag_cent: 50000 } })), {
    abschlusstag: '2026-10-19', schalter54406: true,
  });
  assert.equal(zuHoch.ok, false);
  assert.match(zuHoch.message, /10\s*%/);
  const mitGenOk = pruefeSchienenAbrechnung(rx40001.schienen, { abschlusstag: '2026-10-19', schalter54406: true });
  assert.equal(mitGenOk.ok, true);
});

test('Punkt 5 (G-33): Begleitzettel nennt KVA/Genehmigung im Original als Anlage bei 54406', () => {
  const html = renderBegleitzettelBundle({
    dateiname: 'ESOL001',
    blaetter: [{
      praxis: { name: 'Praxis Ergo', ik: '440000001' },
      abrechnung: { rechnungsnummer: 'R-1', dateiname: 'ESOL001', total_brutto: 500, total_zuzahlung: 0, total_netto: 500 },
      belege: [{ belegnummer: '101-1', patient_name: 'Muster, Erika', brutto: 500, hat_kva: true }],
      bereich: 'ergotherapie',
    }],
  });
  assert.match(html, /Kostenvoranschlag|Leistungszusage/i);
});

// ── Punkt 6: Betrag fehlt oder 0 -> Klartext-Halt im Resolver auf ALLEN Geldwegen ──

test('Punkt 6: Fehlender oder 0-Betrag sperrt Resolver und Kassendatei, nicht die Zuzahlung', () => {
  assert.throws(
    () => resolvePreis({ bereich: 'ergo', code: '54405', datum: '2026-10-05' }),
    (e) => e.status === 422 && e.code === 'PREIS_NICHT_FESTGELEGT',
  );
  assert.throws(
    () => resolvePreis({ bereich: 'ergo', code: '54405', datum: '2026-10-05', betrag_eur: 0 }),
    (e) => e.status === 422 && e.code === 'PREIS_NICHT_FESTGELEGT',
  );
  const okPreis = resolvePreis({ bereich: 'ergo', code: '54405', datum: '2026-10-05', betrag_eur: 180 });
  assert.equal(okPreis.preis_eur, 180);
  assert.equal(okPreis.zuzahlung_eur, 0);
  assert.equal(okPreis.position_frei, true);

  for (const schieneOhneBetrag of [
    { art: 'lagerung', koerperteil: 'Hand', seite: 'links', material: 'Thermoplast', minuten: 20, abgegeben_am: '2026-10-05', vorgang: 'neu' },
    { art: 'lagerung', koerperteil: 'Hand', seite: 'links', material: 'Thermoplast', minuten: 20, betrag_cent: 0, abgegeben_am: '2026-10-05', vorgang: 'neu' },
  ]) {
    const rx = basisErgoRx({ schienen: [schieneOhneBetrag] });
    // Soll und Quittung: fällig am ersten Tag, die Schiene ist zuzahlungsfrei (Vertrag § 8, Anlage 2 B Abs. 4)
    assert.equal(rechneLeistungszeilen({ rx, erbracht: erbrachteAusSitzungen(rx, 'ergotherapie'), sector: 'ergotherapie', heute: HEUTE }).live.gesZuzahlung, 69.30);
    assert.equal(betragFuerEinheiten({ rx, lead: rx.leads, sector: 'ergotherapie', einheiten: 10, heute: HEUTE }).betrag, 69.30);
    const kasse = betraegeDerKassendatei({ rx, sector: 'ergotherapie', heute: HEUTE });
    assert.equal(kasse.datei, null); assert.match(String(kasse.dateiGrund), /Betrag/);
    // Kassendatei / Vorprüfung
    assert.throws(
      () => mapPrescriptionToDtaShape(rx, rx.leads, rx.aerzte, null, 'ergotherapie'),
      (e) => e.status === 422 && e.code === 'PREIS_NICHT_FESTGELEGT',
    );
  }
});

// ── Punkt 8 & Rechte: PATCH ohne schienen leert nichts; Festschreibung; Empfang ja, fremde Praxis nein ──

test('Punkt 8 & Rechte: PATCH ohne schienen behält Feld; Empfang darf Betrag erfassen; fremde Praxis nicht; nach Abrechnung gesperrt; alte Box ohne Spalte läuft weiter', async () => {
  const baseParsed = {
    patient: { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1960-05-10', versichertennummer: 'A123456780', krankenkasse_ik: '104212505' },
    arzt: { name: 'Dr. Test', lanr: '123456601', bsnr: '123456700', ausstellungsdatum: '2026-10-15' },
    rezept: {
      therapiebereich: 'ergo', diagnosegruppe: 'SB1', icd10: 'M18.1', leitsymptomatik: 'a',
      heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', anzahl_einheiten: 10, frequenz: '1x wöchentlich',
      entlassmanagement: false, entlassungsdatum: null, unterschrift_vorhanden: true,
    },
  };

  const existing = { id: 'synthetic-rx', owner_id: 'synthetic-tenant', therapie_bereich: 'ergo', rezeptart: 'kassen', status: 'confirmed', updated_at: '2026-10-15T10:00:00Z' };

  // PATCH ohne schienen: `patch` darf keinen Schlüssel `schienen` enthalten
  const srv = fixture({ existing });
  const resOhne = await srv.invoke('patch', { patient_id: 'synthetic-patient', parsed: baseParsed });
  assert.equal(resOhne.statusCode, 200, JSON.stringify(resOhne.body));
  const updOhne = srv.writes.find((w) => w.table === 'prescriptions')?.value;
  assert.equal(Object.hasOwn(updOhne, 'schienen'), false, 'PATCH ohne schienen darf Spalte nicht leeren');

  // Empfang (employee) darf Schienenbetrag erfassen
  const srvMit = fixture({ existing });
  const resMit = await srvMit.invoke('patch', {
    patient_id: 'synthetic-patient',
    parsed: {
      ...baseParsed,
      rezept: {
        ...baseParsed.rezept,
        schienen: [{ art: 'lagerung', koerperteil: 'Handgelenk', seite: 'rechts', material: 'Thermoplast', minuten: 30, betrag_cent: 18000, abgegeben_am: '2026-10-20', vorgang: 'neu' }],
      },
    },
  });
  assert.equal(resMit.statusCode, 200, JSON.stringify(resMit.body));
  const updMit = srvMit.writes.find((w) => w.table === 'prescriptions')?.value;
  assert.equal(updMit.schienen[0].betrag_cent, 18000);

  // Fremde Praxis (owner_id != tenantId) wird abgewiesen (403)
  const srvFremd = fixture({ existing: { ...existing, owner_id: 'fremde-praxis' } });
  const resFremd = await srvFremd.invoke('patch', {
    patient_id: 'synthetic-patient',
    parsed: {
      ...baseParsed,
      rezept: {
        ...baseParsed.rezept,
        schienen: [{ art: 'lagerung', koerperteil: 'Handgelenk', seite: 'rechts', material: 'Thermoplast', minuten: 30, betrag_cent: 18000, abgegeben_am: '2026-10-20', vorgang: 'neu' }],
      },
    },
  });
  assert.equal(resFremd.statusCode, 403);

  // Nach Abrechnung: DB-Trigger (0196) sperrt Änderung -> 409 Klartext
  const srvFest = fixture({ existing, prescriptionError: { message: 'Abgerechnete Verordnung ist festgeschrieben (GoBD, § 302 SGB V).' } });
  const resFest = await srvFest.invoke('patch', {
    patient_id: 'synthetic-patient',
    parsed: {
      ...baseParsed,
      rezept: {
        ...baseParsed.rezept,
        schienen: [{ art: 'lagerung', koerperteil: 'Handgelenk', seite: 'rechts', material: 'Thermoplast', minuten: 30, betrag_cent: 19000, abgegeben_am: '2026-10-20', vorgang: 'neu' }],
      },
    },
  });
  assert.equal(resFest.statusCode, 409);
  assert.equal(resFest.body.code, 'VERORDNUNG_FESTGESCHRIEBEN');
  assert.match(resFest.body.error, /abgerechnet|GoBD/i);

  // Alte Box ohne Spalte schienen: ladeVerordnungFuerSoll fällt zurück und lädt ohne Fehler
  let aufrufe = 0;
  const fakeSb = {
    from() {
      return {
        select(cols) {
          aufrufe++;
          const fehlt = cols.includes('schienen');
          return {
            eq() { return this; },
            maybeSingle: async () => fehlt
              ? { data: null, error: { code: '42703', message: 'column prescriptions.schienen does not exist' } }
              : { data: { id: 'rx-alt', therapie_bereich: 'ergo' }, error: null },
          };
        },
      };
    },
  };
  const geladen = await ladeVerordnungFuerSoll(/** @type {any} */ (fakeSb), 'rx-alt', 'owner-1');
  assert.equal(aufrufe, 2);
  assert.equal(geladen.id, 'rx-alt');
});

// ── Punkt 9: Blanko-Schienen 54445/54446 bleiben hinter Blanko-Sperre zu ──

test('Punkt 9: Blanko-Schiene geht als 54445 in die Kassendatei, zuzahlungsfrei', () => {
  const blankoRx = basisErgoRx({
    is_blanko: true,
    rezept_typ: 'blanko',
    status: 'completed', heilmittel_position: null, heilmittel_items: [{ code: '54142' }],
    prescription_sessions: macheSitzungen(1).map((/** @type {any} */ x) => ({ ...x, leistungen: [{ heilmittel_index: 0, intervalle: 2, vor_nachbereitung: true }] })),
    schienen: [{ art: 'lagerung', koerperteil: 'Hand', seite: 'rechts', material: 'Thermoplast', minuten: 30, betrag_cent: 18000, abgegeben_am: '2026-10-05', vorgang: 'neu' }],
  });
  const { sessions } = mapPrescriptionToDtaShape(blankoRx, blankoRx.leads, blankoRx.aerzte, null, 'ergotherapie');
  assert.deepEqual(sessions.map((/** @type {any} */ s) => [s.positionsnummer, s.anzahl, s.einzelbetrag, s.zuzahlungProPos]), [['54142', 3, 19.76, 1.98], ['54445', 1, 180, 0]]);
});

test('Kassendatei hält an, wenn die Verordnung keine motorische oder sensomotorische Behandlung trägt, auch wenn die Schiene schon gespeichert ist', () => {
  const rx = basisErgoRx({ heilmittel: 'Hirnleistungstraining', heilmittel_feld_text: null, heilmittel_position: 'X4104', heilmittel_items: [{ code: 'X4104', bezeichnung: 'Hirnleistungstraining' }], prescription_sessions: macheSitzungen(1),
    schienen: [{ art: 'lagerung', koerperteil: 'Hand', seite: 'rechts', material: 'Thermoplast', minuten: 30, betrag_cent: 18000, abgegeben_am: '2026-10-05', vorgang: 'neu' }] });
  assert.throws(() => mapPrescriptionToDtaShape(rx, rx.leads, rx.aerzte, null, 'ergotherapie'), { status: 422, code: 'SCHIENE_OHNE_HAUPTLEISTUNG' });
});

// ── Unverändert: Physio, Podologie und Logopädie ──

test('Physio, Podologie und Logopädie bleiben von Schienen-Logik unberührt', () => {
  const physioRx = basisErgoRx({ therapie_bereich: 'physio', heilmittel_position: 'X0501', schienen: [{ betrag_cent: 18000, abgegeben_am: '2026-10-05' }] });
  const pZeilen = physioLeistungszeilen(physioRx, macheSitzungen(2), 'physio');
  assert.equal(pZeilen.length, 2);
  assert.equal(pZeilen.some((z) => z.art === 'schiene'), false);

  const logoRx = basisErgoRx({ therapie_bereich: 'stimme', heilmittel_position: 'X3101', schienen: [{ betrag_cent: 18000, abgegeben_am: '2026-10-05' }] });
  const lZeilen = physioLeistungszeilen(logoRx, macheSitzungen(2), 'logo');
  assert.equal(lZeilen.length, 2);
  assert.equal(lZeilen.some((z) => z.art === 'schiene'), false);
});

test('Schiene ohne Abgabe oder ohne erbrachten Termin hält die Verordnung an', () => {
  const sc = { betrag_cent: 18000, abgegeben_am: '2026-11-02' };
  const o = { termine: 3, heute: '2026-11-10' };
  assert.deepEqual(pruefeSchienenAbrechnung([sc], o), { ok: true });
  assert.deepEqual(pruefeSchienenAbrechnung([{ ...sc, abgegeben_am: '2026-11-10' }], o), { ok: true });
  assert.equal(pruefeSchienenAbrechnung([sc, { ...sc, abgegeben_am: '' }], o).code, 'ERGO_SCHIENE_NICHT_ABGEGEBEN');
  assert.equal(pruefeSchienenAbrechnung([{ ...sc, abgegeben_am: '2026-11-11' }], o).code, 'ERGO_SCHIENE_NICHT_ABGEGEBEN');
  assert.equal(pruefeSchienenAbrechnung([sc], { ...o, termine: 0 }).code, 'ERGO_SCHIENE_OHNE_TERMIN');
  assert.deepEqual(pruefeSchienenAbrechnung([], { ...o, termine: 0 }), { ok: true });
});

// ── Prüfung gkv-302 vom 30.12.2026 ──
const sc = (/** @type {any} */ x = {}) => ({ art: 'lagerung', koerperteil: 'Hand', seite: 'links', material: 'Thermoplast', minuten: 30, betrag_cent: 18000, abgegeben_am: '2026-10-05', vorgang: 'neu', ...x });
const mappe = (/** @type {any} */ rx) => mapPrescriptionToDtaShape(rx, rx.leads, rx.aerzte, null, 'ergotherapie');

test('Blattgebühr: Schiene am 29.12.2026 vor der ersten Behandlung am 04.01.2027 ergibt 15 €, nicht 10 €', () => {
  const sessions = [
    { positionsnummer: '54405', datumLeistung: '2026-12-29', anzahl: 1, einzelbetrag: 180, zuzahlungProPos: 0 },
    { positionsnummer: '54102', datumLeistung: '2027-01-04', anzahl: 1, einzelbetrag: 59.27, zuzahlungProPos: 5.93 },
  ];
  assert.equal(calcAbrechnungsfallTotals({ sessions, verordnung: { zuzahlungskennzeichen: '3' } }).pauschZuzahlung, 15);
  assert.deepEqual(ohneSchienen(sessions).map((s) => s.positionsnummer), ['54102']);
});

test('Zwei gleiche Schienen am selben Tag: eine Zeile mit Anzahl 2; verschiedene Beträge halten an', () => {
  const gleich = basisErgoRx({ schienen: [sc(), sc({ seite: 'rechts' })] });
  const zeilen = mappe(gleich).sessions.filter((/** @type {any} */ s) => s.positionsnummer === '54405');
  assert.deepEqual(zeilen.map((/** @type {any} */ z) => [z.anzahl, z.einzelbetrag]), [[2, 180]]);
  // 592,70 + 2 × 180,00 = 952,70
  assert.equal(betraegeDerKassendatei({ rx: gleich, sector: 'ergotherapie', heute: HEUTE }).datei?.brutto, 952.70);
  const verschieden = basisErgoRx({ schienen: [sc(), sc({ betrag_cent: 20000 })] });
  assert.throws(() => mappe(verschieden), (/** @type {any} */ e) => e.status === 422 && e.code === 'ERGO_SCHIENE_GLEICHER_TAG');
  assert.match(String(betraegeDerKassendatei({ rx: verschieden, sector: 'ergotherapie', heute: HEUTE }).dateiGrund), /Annahmestelle/);
});

test('Entlassmanagement: Schiene nach dem 12. Tag hält an, bis zum 12. Tag nicht', () => {
  const rx = (/** @type {string} */ abgegeben_am) => basisErgoRx({ entlassmanagement: true, entlassungsdatum: '2026-09-30', ausstellungsdatum: '2026-09-30',
    prescription_sessions: macheSitzungen(2), schienen: [sc({ abgegeben_am })] });
  const code = (/** @type {any} */ r) => { try { mappe(r); return null; } catch (e) { return /** @type {any} */ (e).code; } };
  assert.equal(code(rx('2026-10-12')), null);
  assert.equal(code(rx('2026-10-13')), 'ERGO_SCHIENE_NACH_ABLAUF');
});

test('Blanko: höchstens zwei Schienen', () => {
  const rx = { therapie_bereich: 'ergo', is_blanko: true, diagnosegruppe: 'SB1' };
  assert.equal(pruefeSchienenEingabe([sc(), sc()], rx).ok, true);
  assert.equal(pruefeSchienenEingabe([sc(), sc(), sc()], rx).code, 'SCHIENEN_MAX');
});

test('Pausen: Eine Schiene zwischen zwei Behandlungen verändert die Pausenprüfung nicht', () => {
  const tage = ['2026-10-01', '2026-10-30'];
  const basis = basisErgoRx({ prescription_sessions: macheSitzungen(2).map((/** @type {any} */ x, /** @type {number} */ i) => ({ ...x, done_at: `${tage[i]}T09:00:00.000Z` })),
    unterbrechungen: [{ von: tage[0], bis: tage[1], grund: 'K' }] });
  const befunde = (/** @type {any} */ rx) => {
    const p = preflight({ absender: { ik: '801234561', name: 'Praxis Ergo Test' }, empfaenger: { ik: '104212505', name: 'AOK Test' },
      rechnung: { sammelRechnungsnummer: 'ERGO-2026-001', datum: '2026-10-31', datennummer: 1, rechnungsart: '1' }, vkz: '01', tp5Version: '21', prescriptions: [mappe(rx)] });
    return [...p.errors, ...(p.warnings || [])].map((/** @type {any} */ e) => e.code || e.rule).sort();
  };
  assert.deepEqual(befunde({ ...basis, schienen: [sc({ abgegeben_am: '2026-10-12' })] }), befunde(basis));
});

test('Schiene und Pause: Abgabe in begründeter Pause geht durch, nach langer Pause hilft nur ein Grund', () => {
  const an = (/** @type {string[]} */ tage) => macheSitzungen(tage.length).map((/** @type {any} */ x, /** @type {number} */ i) => ({ ...x, done_at: `${tage[i]}T09:00:00.000Z` }));
  const code = (/** @type {any} */ r) => { try { mappe(r); return null; } catch (e) { return /** @type {any} */ (e).code; } };
  const zwischen = basisErgoRx({ prescription_sessions: an(['2026-10-01', '2026-10-30']), schienen: [sc({ abgegeben_am: '2026-10-20' })],
    unterbrechungen: [{ von: '2026-10-01', bis: '2026-10-30', grund: 'K' }] });
  assert.equal(code(zwischen), null);
  const nach = (/** @type {string} */ abgegeben_am, unterbrechungen = /** @type {any[]} */ ([])) => basisErgoRx({ prescription_sessions: an(['2026-10-01']), schienen: [sc({ abgegeben_am })], unterbrechungen });
  assert.equal(code(nach('2026-10-15')), null, '14 Tage');
  assert.equal(code(nach('2026-10-16')), 'ERGO_SCHIENE_NACH_PAUSE', '15 Tage ohne Grund');
  assert.equal(code(nach('2026-10-16', [{ von: '2026-10-01', bis: '2026-10-16', grund: 'K' }])), null, '15 Tage mit Grund');
});

test('Zwei Schienen nach dem letzten Termin: Der Grund bis zur zweiten deckt auch die erste', () => {
  const rx = (/** @type {any[]} */ unterbrechungen) => basisErgoRx({ behandlungsbeginn: '2026-10-05', prescription_sessions: macheSitzungen(1).map((/** @type {any} */ x) => ({ ...x, done_at: '2026-10-05T09:00:00Z' })), unterbrechungen,
    schienen: [sc({ abgegeben_am: '2026-10-21' }), sc({ abgegeben_am: '2026-10-25', seite: 'rechts' })] });
  assert.throws(() => mappe(rx([])), (/** @type {any} */ e) => e.code === 'ERGO_SCHIENE_NACH_PAUSE');
  assert.equal(mappe(rx([{ von: '2026-10-05', bis: '2026-10-25', grund: 'K' }])).sessions.length, 3);
});
