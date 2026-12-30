// Testdateien für den TA-Validator / AZE — Ergotherapie (§ 125 und Blankoverordnung § 125a).
// Gegenstück zu `ta-validator-satz.mjs` (Podologie) und `ta-validator-satz-physio.mjs` (Physiotherapie).
//
//   node api-backend/billing/dta/ta-validator-satz-ergo.mjs [ausgabe-ordner] [--aze]
//
// Weg je Fall = derselbe wie `mapPrescriptionToDtaShape` (abrechnung.routes.js):
//   haltBeiErgo → haltBeiLaufenderBlanko → zuzahlungFuerKassendatei → teileLeistungen
//   → haltBeiSchienen → schienenZeilen → resolvePreis → buildDtaFile → pruefeDatenstrom.
//
// ⛔ Nur SYNTHETISCHE Daten. Namen, KVNR, Arzt-Nummern sind erfunden.
// Testindikator 0 (kind 'test'). Versand an AZE/Validator nur mit ausdrücklichem GO (rote Linie „Senden").
//
// AZE-Versand (inbox@tp5.arz-emmendingen.de): je Mail genau EIN Paar TSOL02nn + TSOL02nn.AUF,
// und der Betreff ist NUR die Absender-IK („590537440").

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildDtaFile } from './builder.js';
import { pruefeDatenstrom } from './preflight.js';
import { haltBeiErgo } from './ergo-pruefung.js';
import {
  heilmittelBereichFuer,
  therapiefrequenzFuer,
  verordnungsartFuer,
  verordnungsbesonderheitFuer,
} from './zhe-kennzeichen.js';
import { legsFuer, abrechnungscodeAusLegs, tarifkennzeichenAusLegs } from '../codes/legs.js';
import { positionsnummerFuer } from '../codes/fachbereich.js';
import { abrechenbareTage, teileLeistungen } from '../codes/physio-leistungszeilen.js';
import { haltBeiLaufenderBlanko } from '../codes/ergo-blanko-zeilen.js';
import { haltBeiSchienen, schienenZeilen } from '../codes/ergo-schienen-zeilen.js';
import { resolvePreis } from '../preise/resolver.js';
import { zuzahlungFuerKassendatei } from '../zuzahlung/tagesstatus.js';
import { berlinHeute } from '../../lib/berlin-tag.js';

const SECTOR = 'ergotherapie';
const BEREICH = 'ergo';
const AZE_MODUS = process.argv.includes('--aze');
const argOrdner = process.argv.slice(2).find((a) => !a.startsWith('--'));
const ausgabe = resolve(argOrdner || (AZE_MODUS ? 'aze-testsatz-ergo' : 'ta-validator-satz-ergo'));
const RECHNUNGSDATUM = '2026-10-30';

// Gleiche Absender/Empfänger-Logik wie der Podologie- und Physio-Satz.
const ABSENDER = AZE_MODUS
  ? { ik: '590537440', name: 'Yavuz Kemal Demir Softwaretest' }
  : { ik: '801234561', name: 'Ergotherapie Teststadt' };
const DAS = {
  iqvia: { ik: '661430035', name: 'IQVIA HSS' },
  aze: { ik: '107436557', name: 'Abrechnungszentrum Emmendingen' },
};
const KASSE = { tk: '101575519', mhplus: '108035612' };

let belegnr = 0;
/**
 * @param {string} nachname
 * @param {string} vorname
 * @param {string} geburtsdatum
 * @param {string} kvnr
 * @param {string} [versichertenstatus]
 */
function patient(nachname, vorname, geburtsdatum, kvnr, versichertenstatus = '10000') {
  belegnr += 1;
  return {
    kvnr,
    versichertenstatus,
    nachname,
    vorname,
    geburtsdatum,
    strasse: 'Teststraße 1',
    plz: '53721',
    ort: 'Siegburg',
    belegnummer: String(belegnr).padStart(7, '0'),
  };
}

/**
 * Ein Ergotherapie-Fall (§ 125 oder § 125a Blanko) in der Form einer `prescriptions`-Zeile
 * samt erbrachter Sitzungen, dann derselbe Weg wie im produktiven Mapper.
 *
 * @param {{
 *   pat: ReturnType<typeof patient>,
 *   icd10: string,
 *   diagnosegruppe: string,
 *   position?: string | null,
 *   anzahl?: number | null,
 *   tage: string[],
 *   hausbesuch?: boolean,
 *   hausbesuchOrt?: 'haeuslich' | 'soziale_einrichtung' | null,
 *   befreit?: boolean,
 *   ausstellungsdatum?: string,
 *   frequenz?: string,
 *   blanko?: boolean,
 *   heilmittelItems?: Array<{ code: string, bezeichnung: string }> | null,
 *   leistungenJeTermin?: Array<Array<{ heilmittel_index: number, intervalle: number, vor_nachbereitung: boolean }>>,
 *   gruppeTeilnehmer?: number | null,
 *   analyseAmErsten?: boolean,
 *   schienen?: Array<Record<string, any>> | null,
 * }} f
 */
function fall({
  pat,
  icd10,
  diagnosegruppe,
  position = null,
  anzahl = null,
  tage,
  hausbesuch = false,
  hausbesuchOrt = null,
  befreit = false,
  ausstellungsdatum = '2026-09-28',
  frequenz = '2',
  blanko = false,
  heilmittelItems = null,
  leistungenJeTermin = undefined,
  gruppeTeilnehmer = null,
  analyseAmErsten = false,
  schienen = null,
}) {
  const kasse = AZE_MODUS ? KASSE.mhplus : KASSE.tk;
  const legs = legsFuer(SECTOR, { blanko });
  const AC = abrechnungscodeAusLegs(legs);
  const tarif = { abrechnungscode: AC, tarifkennzeichen: tarifkennzeichenAusLegs(legs) };

  const rx = {
    id: `ergo-test-${pat.belegnummer}`,
    therapie_bereich: BEREICH,
    rezept_typ: blanko ? 'blanko' : 'normal',
    rezeptart: 'gkv',
    is_blanko: blanko,
    status: 'completed',
    heilmittel_position: position,
    anzahl_einheiten: anzahl,
    vorrangig_einheiten: anzahl,
    hausbesuch,
    hausbesuch_ort: hausbesuch ? (hausbesuchOrt || 'haeuslich') : null,
    ausstellungsdatum,
    diagnosegruppe,
    icd10,
    zuzahlung_befreit: befreit,
    befreiungen: befreit ? [{ jahr: 2026, befreit_ab: '2026-01-01', befreit_bis: '2026-12-31' }] : [],
    is_dringend: false,
    doctor_lanr: '999999999',
    doctor_bsnr: '999999999',
    arzt_stempel: true,
    kostentraeger_ik: kasse,
    krankenkasse_ik: kasse,
    heilmittel_items: heilmittelItems,
    diagnostik: analyseAmErsten
      ? [{ id: `analyse-${pat.belegnummer}`, art: 'analyse', status: 'done', done_at: `${tage[0]}T08:00:00Z` }]
      : [],
    schienen: schienen || [],
    unterbrechungen: [],
  };

  const doneSessions = tage.map((d, i) => ({
    id: `s${pat.belegnummer}-${i + 1}`,
    session_number: i + 1,
    status: 'done',
    done_at: `${d}T08:00:00Z`,
    heilmittel_index: 0,
    gruppe_teilnehmer: gruppeTeilnehmer,
    leistungen: leistungenJeTermin ? leistungenJeTermin[i] : null,
    bookings: { hausbesuch },
  }));

  if (blanko) haltBeiLaufenderBlanko(rx);
  haltBeiErgo({ rx, lead: { geburtsdatum: pat.geburtsdatum } });

  const mitLead = { ...rx, leads: { geburtsdatum: pat.geburtsdatum } };
  const zuz = zuzahlungFuerKassendatei({
    rx,
    geburtsdatum: pat.geburtsdatum,
    tage: abrechenbareTage(mitLead, doneSessions, BEREICH),
  });
  const { zeilen: leistungszeilen } = teileLeistungen(mitLead, doneSessions, BEREICH);
  haltBeiSchienen({ rx: mitLead, fertig: doneSessions, heute: RECHNUNGSDATUM });

  const zeilen = [...leistungszeilen, ...schienenZeilen(rx)].map((z) => {
    const s = z.session;
    const datum = z.art === 'schiene' && z.done_at && /^\d{4}-\d{2}-\d{2}$/.test(z.done_at)
      ? z.done_at
      : (s.done_at && !Number.isNaN(new Date(s.done_at).getTime()) ? berlinHeute(new Date(s.done_at)) : null);
    const { preis_eur, zuzahlung_eur } = resolvePreis({
      bereich: BEREICH,
      code: z.code,
      datum,
      verordnungsdatum: rx.ausstellungsdatum,
      abrechnungscode: AC,
      abrechnung: true,
      blanko,
      rezeptart: rx.rezeptart,
      betrag_eur: z.betrag_eur ?? null,
    });
    return {
      positionsnummer: positionsnummerFuer(BEREICH, z.code, AC),
      datumLeistung: datum,
      anzahl: z.anzahl,
      einzelbetrag: preis_eur,
      zuzahlungProPos: (z.art === 'schiene' || zuz.freiAm(datum)) ? 0 : zuzahlung_eur,
    };
  });

  return {
    patient: pat,
    doctor: { lanr: '999999999', bsnr: '999999999' },
    verordnung: {
      ausstellungsdatum,
      icd10,
      icd10Liste: [icd10],
      diagnosegruppe,
      verordnungsart: verordnungsartFuer(rx),
      verordnungsbesonderheiten: verordnungsbesonderheitFuer(rx),
      leitsymptomatik: '1000',
      dringend: false,
      hausbesuch,
      heilmittelBereich: heilmittelBereichFuer(SECTOR),
      therapiefrequenz: blanko ? '0' : therapiefrequenzFuer(SECTOR, frequenz),
      zuzahlungskennzeichen: zuz.kennzeichen,
      pauschaleFrei: zuz.pauschaleFrei,
      kostentraegerIk: kasse,
      krankenkasseIk: kasse,
    },
    tarif,
    sessions: zeilen,
  };
}

const faelle = [
  {
    name: '01_sb1_mfb_zuzahlungspflichtig',
    hinweis: '§ 125 (LEGS 2600501): SB1, 6× Motorisch-funktionell (54102), zuzahlungspflichtig',
    prescriptions: [fall({
      pat: patient('Probe', 'Anna', '1962-03-14', 'T100000015'),
      icd10: 'M17.1', diagnosegruppe: 'SB1', position: 'X4102', anzahl: 6,
      tage: ['2026-10-05', '2026-10-08', '2026-10-12', '2026-10-15', '2026-10-19', '2026-10-22'],
    })],
  },
  {
    name: '02_ps3_pfb_befreit',
    hinweis: '§ 125 (LEGS 2600501): PS3, 6× Psychisch-funktionell (54105), befreit (Kennzeichen 1)',
    prescriptions: [fall({
      pat: patient('Muster', 'Bernd', '1948-11-02', 'T200000016', '50000'),
      icd10: 'F32.1', diagnosegruppe: 'PS3', position: 'X4105', anzahl: 6, befreit: true,
      tage: ['2026-10-06', '2026-10-09', '2026-10-13', '2026-10-16', '2026-10-20', '2026-10-23'],
    })],
  },
  {
    name: '03_en1_spb_kind_hausbesuch',
    hinweis: '§ 125 (LEGS 2600501): EN1, Kind (zuzahlungsfrei), 6× Sensomotorisch-perzeptiv (54103) + Hausbesuch häuslich (59952)',
    prescriptions: [fall({
      pat: patient('Beispiel', 'Clara', '2020-06-01', 'T300000017'),
      icd10: 'F82.1', diagnosegruppe: 'EN1', position: 'X4103', anzahl: 6,
      hausbesuch: true, hausbesuchOrt: 'haeuslich',
      tage: ['2026-10-05', '2026-10-07', '2026-10-12', '2026-10-14', '2026-10-19', '2026-10-21'],
    })],
  },
  {
    name: '04_sb1_gruppe_analyse',
    hinweis: '§ 125 (LEGS 2600501): SB1, 4× Gruppe MFB (54212, 4 Anwesende) + Analyse (54002) am ersten Termin',
    prescriptions: [fall({
      pat: patient('Versuch', 'Dieter', '1970-05-12', 'T400000018'),
      icd10: 'M17.1', diagnosegruppe: 'SB1', position: 'X4212', anzahl: 4,
      gruppeTeilnehmer: 4, analyseAmErsten: true,
      tage: ['2026-10-06', '2026-10-13', '2026-10-20', '2026-10-27'],
    })],
  },
  {
    name: '05_blanko_sb1_mfb_thermo_analyse',
    hinweis: '§ 125a Blanko (LEGS 2600502, Art 05): SB1, 4 Termine à 3 ZI MFB (54142) + 1 ZI Vor-/Nachbereitung + Thermo (54341) + Analyse (54003)',
    prescriptions: [fall({
      pat: patient('Blanko', 'Erika', '1966-04-12', 'T600000010'),
      icd10: 'M17.1', diagnosegruppe: 'SB1', blanko: true, analyseAmErsten: true,
      heilmittelItems: [
        { code: '54142', bezeichnung: 'Motorisch-funktionelle Behandlung: Einzelbehandlung (15 Min)' },
        { code: '54341', bezeichnung: 'Thermische Anwendung (Wärme oder Kälte)' },
      ],
      tage: ['2026-10-05', '2026-10-08', '2026-10-12', '2026-10-15'],
      leistungenJeTermin: [
        [{ heilmittel_index: 0, intervalle: 3, vor_nachbereitung: true }, { heilmittel_index: 1, intervalle: 0, vor_nachbereitung: false }],
        [{ heilmittel_index: 0, intervalle: 3, vor_nachbereitung: true }, { heilmittel_index: 1, intervalle: 0, vor_nachbereitung: false }],
        [{ heilmittel_index: 0, intervalle: 3, vor_nachbereitung: true }, { heilmittel_index: 1, intervalle: 0, vor_nachbereitung: false }],
        [{ heilmittel_index: 0, intervalle: 3, vor_nachbereitung: true }, { heilmittel_index: 1, intervalle: 0, vor_nachbereitung: false }],
      ],
    })],
  },
  {
    name: '06_blanko_ps3_pfb_befreit_hausbesuch',
    hinweis: '§ 125a Blanko (LEGS 2600502, Art 05): PS3, befreit, 4 Termine PFB (54145) + Hausbesuch häuslich (59973)',
    prescriptions: [fall({
      pat: patient('Blanko', 'Fritz', '1944-09-09', 'T720000015', '50000'),
      icd10: 'F32.1', diagnosegruppe: 'PS3', blanko: true, befreit: true,
      hausbesuch: true, hausbesuchOrt: 'haeuslich',
      heilmittelItems: [
        { code: '54145', bezeichnung: 'Psychisch-funktionelle Behandlung: Einzelbehandlung (15 Min)' },
      ],
      tage: ['2026-10-06', '2026-10-09', '2026-10-13', '2026-10-16'],
      leistungenJeTermin: [
        [{ heilmittel_index: 0, intervalle: 3, vor_nachbereitung: true }],
        [{ heilmittel_index: 0, intervalle: 3, vor_nachbereitung: true }],
        [{ heilmittel_index: 0, intervalle: 3, vor_nachbereitung: true }],
        [{ heilmittel_index: 0, intervalle: 3, vor_nachbereitung: true }],
      ],
    })],
  },
  {
    name: '07_blanko_sb1_schiene_ohne_kv',
    hinweis: '§ 125a Blanko (LEGS 2600502, Art 05): SB1, 3 Termine MFB (54142) + temporäre Schiene ohne KV (54445, 120,00 €, zuzahlungsfrei)',
    prescriptions: [fall({
      pat: patient('Schiene', 'Greta', '1975-02-02', 'T700000011'),
      icd10: 'M17.1', diagnosegruppe: 'SB1', blanko: true,
      heilmittelItems: [
        { code: '54142', bezeichnung: 'Motorisch-funktionelle Behandlung: Einzelbehandlung (15 Min)' },
      ],
      tage: ['2026-10-05', '2026-10-12', '2026-10-19'],
      leistungenJeTermin: [
        [{ heilmittel_index: 0, intervalle: 3, vor_nachbereitung: true }],
        [{ heilmittel_index: 0, intervalle: 3, vor_nachbereitung: true }],
        [{ heilmittel_index: 0, intervalle: 3, vor_nachbereitung: true }],
      ],
      schienen: [{ bezeichnung: 'Handgelenkschiene Muster', abgegeben_am: '2026-10-19', betrag_cent: 12000, kva: null, vorgang: 'neu' }],
    })],
  },
];

// ── Erzeugen ────────────────────────────────────────────────────────────────
// Ergo ab Transfer-/Dateinummer 201 (TSOL0201 …), damit sich die Dateinamen
// beim selben Absender nie mit Podologie (TSOL0001 …) oder Physio (TSOL0101 …) überschneiden.
const NUMMER_AB = 200;
mkdirSync(ausgabe, { recursive: true });
let fehler = 0;
faelle.forEach((f, i) => {
  const das = AZE_MODUS ? DAS.aze : DAS.iqvia;
  try {
    const r = buildDtaFile({
      absender: ABSENDER,
      empfaenger: das,
      davIk: das.ik,
      kassenart: AZE_MODUS ? 'BK' : 'EK',
      rechnung: {
        sammelRechnungsnummer: `E2026-10-${String(i + 1).padStart(3, '0')}`,
        einzelRechnungsnummer: '0',
        datum: RECHNUNGSDATUM,
        datennummer: NUMMER_AB + i + 1,
        rechnungsart: '1',
      },
      kind: 'test',
      transfernummer: NUMMER_AB + i + 1,
      vkz: '01',
      prescriptions: f.prescriptions,
    });
    const check = /** @type {{ ok?: boolean, errors?: unknown } | null | undefined} */ (pruefeDatenstrom(r.content));
    if (AZE_MODUS) {
      const ordner = join(ausgabe, `${r.filename}_${f.name}`);
      mkdirSync(ordner, { recursive: true });
      writeFileSync(join(ordner, r.filename), r.content, { encoding: 'latin1' });
      writeFileSync(join(ordner, `${r.filename}.AUF`), r.auftragsdatei, { encoding: 'latin1' });
      if (Buffer.byteLength(r.auftragsdatei, 'latin1') !== 348) throw new Error('Auftragssatz ≠ 348 Byte');
    } else {
      writeFileSync(join(ausgabe, `${f.name}.edi`), r.content, { encoding: 'latin1' });
    }
    const ok = check?.ok !== false;
    if (!ok) fehler += 1;
    console.log(
      `${ok ? 'OK ' : 'ERR'} ${AZE_MODUS ? r.filename + ' ' : ''}${f.name}  ${r.byteLength} B, ${r.segmentCount} Seg., brutto ${r.totals.brutto} €, Zuzahlung ${r.totals.gesZuzahlung} €`
      + (r.preflightWarnings?.length ? `  [Warnungen: ${r.preflightWarnings.map((w) => w.code).join(', ')}]` : '')
      + (ok ? '' : `  Selbstprüfung: ${JSON.stringify(check?.errors || check).slice(0, 300)}`),
    );
  } catch (e) {
    fehler += 1;
    console.log(`ERR ${f.name}: ${e instanceof Error ? e.message : String(e)}`);
  }
});
writeFileSync(
  join(ausgabe, 'LIESMICH.txt'),
  'TA-Validator-Satz Ergotherapie (§ 125 & Blanko § 125a) ' + RECHNUNGSDATUM + ' — synthetische Daten, Testindikator 0.\n\n'
  + faelle.map((f) => `${f.name}\n  ${f.hinweis}`).join('\n') + '\n',
  'utf8',
);
console.log(`\n${faelle.length - fehler}/${faelle.length} Dateien → ${ausgabe}`);
process.exitCode = fehler ? 1 : 0;
