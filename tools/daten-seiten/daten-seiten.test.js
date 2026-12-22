// Tests für den statischen GEO-Datenseiten-Generator (node:test, ohne Netzwerk).

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  BEREICH_REIHENFOLGE,
  SCHLUESSEL_KAPITEL,
  baueFristenSeiten,
  baueKorrekturverfahrenSeiten,
  baueLeistungsbeschreibungSeiten,
  erzeugeSeitenModelle,
  formatiereZweitcodes,
  ladeAlleSeiten,
  ladeIcd10TitelSelektiv,
  ladeRohdaten,
  standardQuellenPfade,
  vergleicheStabil,
} from './quellen.mjs';
import * as anlage3Echt from '../../api-backend/billing/codes/anlage3_v22.js';
import * as physioEcht from '../../api-backend/billing/codes/physio_positions.js';
import * as ergoEcht from '../../api-backend/billing/codes/ergo_positions.js';
import * as logoEcht from '../../api-backend/billing/codes/logo_positions.js';
import {
  escapeHtml,
  renderBereichsHub,
  renderGesamtHub,
  renderJsonLd,
  renderSeite,
} from './render.mjs';
import {
  baueSitemapXml,
  escapeXml,
  fuehreLaufAus,
  pruefeQuellenHashes,
  sha256Datei,
  waehleTagesfreigabe,
} from './freigabe.mjs';

const VERBOTENE_WOERTER = [
  /offiziell/i,
  /immer\s+aktuell/i,
  /garantiert/i,
  /rechtssicher/i,
  /abrechnen\s+Sie/i,
  /Mit\s+Praxura\s+abrechnen/i,
  /n8n/i,
  /Regelbehandlungszeit/i,
  /Heilmittelabrechnung\s+mit\s+Praxura/i,
];

function fixtureResolvePositionsnummer(templateOrCode, abrechnungscode = '22') {
  const prefixMap = { '21': '1', '22': '2', '27': '6', '28': '8' };
  const prefix = prefixMap[abrechnungscode];
  if (!prefix) throw new Error(`Unbekannter Abrechnungscode: ${abrechnungscode}`);
  if (/^\d+$/.test(templateOrCode)) return templateOrCode;
  if (/^X\d{4}$/.test(templateOrCode)) return prefix + templateOrCode.slice(1);
  return templateOrCode;
}

/**
 * Prüft alle rechtlichen und technischen Pflichtvorgaben auf einer gerenderten HTML-Seite.
 */
function pruefeHtmlPflichten(html, { erwartetUrl, istPreisseite = false, istIcdSeite = false, ctaTyp = null }) {
  assert.match(html, /<html lang="de">/);
  assert.ok(
    html.includes(`<link rel="canonical" href="https://praxura.de${erwartetUrl}" />`),
    `Canonical fehlt oder weicht ab für ${erwartetUrl}`
  );
  assert.ok(html.includes('<aside class="tldr"'), 'TL;DR-Box fehlt');
  assert.ok(html.includes('Quelle:'), 'Quellenblock fehlt');
  assert.ok(html.includes('Keine amtliche Fassung.'), 'Hinweis „Keine amtliche Fassung." fehlt');
  assert.ok(
    html.includes(
      'Wir stellen die Inhalte mit Sorgfalt zusammen, können jedoch für Vollständigkeit und Aktualität keine Gewähr übernehmen.'
    ),
    'Haftungssatz fehlt'
  );

  // Meta-Beschreibung <= 155 Zeichen (nach HTML-Entity-Dekodierung)
  const descMatch = html.match(/<meta name="description" content="([^"]*)" \/>/);
  assert.ok(descMatch, 'Meta-Description fehlt');
  const descDecoded = descMatch[1]
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>');
  assert.ok(descDecoded.length <= 155, `Meta-Description zu lang (${descDecoded.length}) für ${erwartetUrl}`);

  // Keine externen Skripte, keine Inline-Event-Handler
  assert.doesNotMatch(html, /<script[^>]+src="https?:/i, 'Externes Script verboten');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'Inline-Event-Handler verboten');

  // Verbotene Wörter (inkl. "amtlich" außerhalb von "Keine amtliche Fassung")
  const ohneAusnahme = html.replaceAll('Keine amtliche Fassung', '');
  assert.doesNotMatch(ohneAusnahme, /amtlich/i, `Verbotenes Wort „amtlich" außerhalb der Ausnahme auf ${erwartetUrl}`);
  for (const muster of VERBOTENE_WOERTER) {
    // „Regelbehandlungszeit“ ist auf Positions-/Preisseiten verboten (Preisdatei-Dauer ≠ Vertragsbegriff),
    // auf den Leistungsbeschreibungs-Seiten aber der wörtliche Begriff aus Anlage 1 SSSST.
    if (String(muster) === String(/Regelbehandlungszeit/i) && erwartetUrl.includes('/leistungsbeschreibung')) continue;
    assert.doesNotMatch(html, muster, `Verbotenes Wort gefunden (${muster}) auf ${erwartetUrl}`);
  }

  // Interne Zeilenverweise (quelle_zeilen-Kürzel) dürfen nie im sichtbaren Text landen
  assert.doesNotMatch(
    html,
    /\b(?:EA1|LA1|PA1|PoA1a|PoA1c|EV|LV|PV|PoV|KV):\s?\d/,
    `Interner Zeilenverweis im Seitentext auf ${erwartetUrl}`
  );

  // JSON-LD vollständig parsebar
  const jsonLdMatches = [...html.matchAll(/<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/g)];
  assert.ok(jsonLdMatches.length >= 2, 'Mindestens Dataset + BreadcrumbList JSON-LD erwartet');
  const typen = new Set();
  for (const m of jsonLdMatches) {
    const parsed = JSON.parse(m[1]);
    typen.add(parsed['@type']);
    if (parsed['@type'] === 'Dataset') {
      assert.equal(parsed.inLanguage, 'de');
      assert.equal(parsed.creator?.['@id'], 'https://praxura.de/#organization');
      assert.equal('license' in parsed, false, 'Dataset darf kein license-Feld tragen');
    }
  }
  assert.ok(typen.has('Dataset'), 'Dataset JSON-LD fehlt');
  assert.ok(typen.has('BreadcrumbList'), 'BreadcrumbList JSON-LD fehlt');

  if (istPreisseite) {
    assert.ok(
      html.includes('Maßgeblich ist ausschließlich die Vergütungsvereinbarung (Anlage 2 zum Vertrag nach § 125 SGB V).'),
      'Vergütungsvereinbarungs-Hinweis auf Preisseite fehlt'
    );
    assert.equal(html.includes('Stand 01.07.2026'), false, 'Preisstammdatei-Stand darf nicht erscheinen');
    assert.equal(html.includes('Preisstammdatei'), false, 'Preisstammdatei darf nicht als Quelle erscheinen');
  }

  if (istIcdSeite) {
    assert.ok(
      html.includes(
        'ICD-10-GM Version 2026, Systematisches Verzeichnis, hrsg. vom BfArM im Auftrag des BMG; © WHO 1992 / Commonwealth of Australia 1998'
      ),
      'BfArM/WHO-Quellenangabe fehlt'
    );
    assert.ok(
      html.includes('https://www.bfarm.de/DE/Kodiersysteme/Klassifikationen/ICD/ICD-10-GM/_node.html'),
      'BfArM-Link fehlt'
    );
    const icdBlockMatch = html.match(/<section class="icd-block"[\s\S]*?<\/section>/);
    assert.ok(icdBlockMatch, 'icd-block Abschnitt fehlt');
    assert.equal(icdBlockMatch[0].includes('cta-section'), false, 'Kein CTA im ICD-Block erlaubt');

    // Zwischen ICD-Block und CTA muss mindestens ein anderer Abschnitt liegen
    const icdEnde = html.indexOf('</section>', html.indexOf('<section class="icd-block"')) + '</section>'.length;
    const ctaStart = html.indexOf('<section class="cta-section"');
    assert.ok(ctaStart > icdEnde, 'CTA muss nach ICD-Block folgen');
    const dazwischen = html.slice(icdEnde, ctaStart);
    assert.ok(dazwischen.includes('<section class="quellen-box"'), 'Quellen-Abschnitt muss ICD-Block und CTA trennen');
  }

  if (ctaTyp === 'sanft') {
    const ctaMatch = html.match(/<section class="cta-section"[\s\S]*?<\/section>/);
    assert.ok(ctaMatch, 'CTA-Section fehlt');
    assert.ok(ctaMatch[0].includes('ist in Vorbereitung.'), 'Sanfter CTA-Text fehlt');
    assert.ok(ctaMatch[0].includes('Interesse vormerken'), 'Sanfter CTA-Button fehlt');
    assert.equal(ctaMatch[0].includes('Gespräch buchen'), false, 'Sanfter CTA darf kein Gespräch buchen enthalten');
  } else if (ctaTyp === 'voll') {
    const ctaMatch = html.match(/<section class="cta-section"[\s\S]*?<\/section>/);
    assert.ok(ctaMatch, 'CTA-Section fehlt');
    assert.ok(ctaMatch[0].includes('Gespräch buchen'), 'Voller CTA-Button fehlt');
    assert.ok(ctaMatch[0].includes('Praxura – unser Produkt'), 'Produkt-Label im CTA fehlt');
  }
}

/**
 * Kleine, deterministische Fixture-Rohdaten über alle 4 Bereiche und alle Familien.
 */
function erstelleFixtureRohdaten() {
  return {
    diagnosegruppen: {
      _meta: {
        abgleich_am: '2026-12-01',
        quelle: 'Heilmittel-Richtlinie (HeilM-RL), Zweiter Teil: Heilmittelkatalog',
        stand: '2025-05-15',
        gueltig_ab: '2025-08-05',
        quellen_hashes: {},
      },
      gruppen: [
        {
          bereich: 'podologie',
          code: 'DF',
          bezeichnung: 'Diabetisches Fußsyndrom',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Hyperkeratose' }],
          heilmittel_vorrangig: ['Podologische Komplexbehandlung'],
          heilmittel_ergaenzend: [],
          hoechstmenge_je_vo: 6,
          orientierende_behandlungsmenge: null,
          frequenzempfehlung: 'alle 4 bis 6 Wochen',
          besonderheiten: 'Nur Wagner-Stadium 0.',
          zeilen: '10-40',
        },
        {
          bereich: 'podologie',
          code: 'UI1',
          bezeichnung: 'Unguis incarnatus Stadium 1',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Eingewachsener Zehennagel' }],
          heilmittel_vorrangig: ['Nagelkorrekturspange'],
          heilmittel_ergaenzend: [],
          hoechstmenge_je_vo: 8,
          orientierende_behandlungsmenge: 8,
          frequenzempfehlung: 'alle 4 bis 8 Wochen',
          besonderheiten: null,
          zeilen: '41-45',
        },
        {
          bereich: 'podologie',
          code: 'UI2',
          bezeichnung: 'Unguis incarnatus Stadium 2 oder 3',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Eingewachsener Zehennagel mit Entzündung' }],
          heilmittel_vorrangig: ['Nagelkorrekturspange'],
          heilmittel_ergaenzend: [],
          hoechstmenge_je_vo: 4,
          orientierende_behandlungsmenge: 8,
          frequenzempfehlung: 'alle 4 bis 8 Wochen',
          besonderheiten: null,
          zeilen: '46-49',
        },
        {
          bereich: 'physio',
          code: 'WS',
          bezeichnung: 'Wirbelsäulenerkrankungen',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Gelenkfunktionsstörungen' }],
          heilmittel_vorrangig: ['Krankengymnastik', 'Manuelle Therapie'],
          heilmittel_ergaenzend: ['Wärmetherapie'],
          hoechstmenge_je_vo: 6,
          orientierende_behandlungsmenge: 18,
          frequenzempfehlung: '1-3 x wöchentlich',
          besonderheiten: null,
          zeilen: '50-90',
        },
        {
          bereich: 'physio',
          code: 'EX',
          bezeichnung: 'Erkrankungen der Extremitäten und des Beckens',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Bewegungseinschränkung' }],
          heilmittel_vorrangig: ['Krankengymnastik'],
          heilmittel_ergaenzend: [],
          hoechstmenge_je_vo: 6,
          orientierende_behandlungsmenge:
            'bis zu 18 Einheiten; bis zu 50 Einheiten längstens bis zur Vollendung des 18. Lebensjahres',
          frequenzempfehlung: '1-3 x wöchentlich',
          besonderheiten: null,
          zeilen: '91-120',
        },
        {
          bereich: 'physio',
          code: 'PN',
          bezeichnung: 'Periphere Nervenläsionen Muskelerkrankungen',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Lähmungen' }],
          heilmittel_vorrangig: ['Krankengymnastik'],
          heilmittel_ergaenzend: [],
          hoechstmenge_je_vo: 10,
          orientierende_behandlungsmenge: 30,
          frequenzempfehlung: '1-3 x wöchentlich',
          besonderheiten: null,
          zeilen: '121-129',
        },
        {
          bereich: 'ergo',
          code: 'SB1',
          bezeichnung: 'Erkrankungen der Wirbelsäule, Gelenke und Extremitäten',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Störungen der Motorik' }],
          heilmittel_vorrangig: ['Motorisch-funktionelle Behandlung'],
          heilmittel_ergaenzend: ['Thermische Anwendungen'],
          hoechstmenge_je_vo: 10,
          orientierende_behandlungsmenge: 20,
          frequenzempfehlung: '1-3 x wöchentlich',
          besonderheiten: null,
          zeilen: '130-160',
        },
        {
          bereich: 'logo',
          code: 'ST1',
          bezeichnung: 'Organisch bedingte Erkrankungen der Stimme',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Heiserkeit' }],
          heilmittel_vorrangig: ['Stimmtherapie'],
          heilmittel_ergaenzend: [],
          hoechstmenge_je_vo: 10,
          orientierende_behandlungsmenge: 20,
          frequenzempfehlung: '1-3 x wöchentlich',
          besonderheiten: null,
          zeilen: '170-195',
        },
      ],
    },
    katalog: {
      _meta: {
        edition: 'Stand 1. Januar 2026',
        generated_at_utc: '2026-11-13T21:52:12Z',
      },
      lhb_bvb: {
        'M45.00': {
          icd: 'M45.00',
          diagnosegruppen: ['WS', 'SB1'],
          physio: true,
          ergo: true,
          stimm: false,
          hinweis: null,
          diagnose: 'Spondylitis ankylosans: Mehrere Lokalisationen der Wirbelsäule',
          second_icd: null,
        },
        'M47.9-': {
          icd: 'M47.9-',
          diagnosegruppen: ['WS'],
          physio: true,
          ergo: false,
          stimm: false,
          hinweis: 'längstens 6 Monate nach Akutereignis',
          diagnose: 'Spondylose, nicht näher bezeichnet',
          second_icd: 'G99.2',
          second_icds: ['G99.2', 'G55.2'],
        },
        'B94.1': {
          icd: 'B94.1',
          diagnosegruppen: ['ST1'],
          physio: false,
          ergo: false,
          stimm: true,
          hinweis: 'längstens 1 Jahr nach Akutereignis',
          diagnose: 'Folgezustände der Virusenzephalitis',
          second_icd: 'R49.0',
        },
      },
      blanko_physio_shoulder: {
        'M24.21': {
          diagnosegruppe: 'EX',
          diagnose: 'Sonstige Gelenkknorpelschädigungen: Oberarm [Humerus, Ellenbogengelenk]',
          second_icd: null,
        },
        'M24.41': {
          diagnosegruppe: 'EX',
          diagnose: 'Habituelle Luxation und Subluxation eines Gelenkes: Schulterregion',
          second_icd: null,
          second_icds: [null, 'Z98.88'],
        },
        'T84.10': {
          diagnosegruppe: 'EX',
          diagnose: 'Mechanische Komplikation durch eine interne Osteosynthesevorrichtung an Extremitätenknochen:',
          second_icd: null,
        },
        'M75.1': {
          diagnosegruppe: 'EX',
          diagnose: 'Läsionen der Rotatorenmanschette',
          second_icd: null,
        },
      },
    },
    podologie: {
      PREISSTAND: '01-07-26',
      PODOLOGIE_POSITIONS_2025: [
        {
          hpnr: '78010',
          label: 'Podologische Behandlung (klein)',
          diagnosegruppen: ['DF'],
          preis: 35.16,
          zuzahlung: 3.52,
          dauer: '35',
          gueltig_ab: '2025-07-01',
          gueltig_bis: '2026-06-30',
        },
        {
          hpnr: '78210',
          label: 'Anpassung Ross-Fraser-Spange (einteilig)',
          diagnosegruppen: ['UI1', 'UI2'],
          preis: 99.04,
          zuzahlung: 9.9,
          dauer: '90',
          gueltig_ab: '2025-07-01',
          gueltig_bis: '2025-09-30',
          deprecated: true,
          ersetzt_durch: '78610',
          ungueltig_ab: '2025-10-01',
        },
        {
          hpnr: '78610',
          label: 'Nagelspangenbehandlung',
          diagnosegruppen: ['UI1', 'UI2'],
          preis: 55.9,
          zuzahlung: 5.59,
          dauer: '45',
          gueltig_ab: '2025-10-01',
          gueltig_bis: '2026-06-30',
          notiz: 'Ersetzt alle alten Nagelspange-Codes.',
        },
      ],
      PODOLOGIE_POSITIONS_2026: [
        {
          hpnr: '78010',
          label: 'Podologische Behandlung (klein)',
          diagnosegruppen: ['DF'],
          preis: 36.1,
          zuzahlung: 3.61,
          dauer: '35',
          gueltig_ab: '2026-07-01',
          gueltig_bis: '9999-12-31',
        },
        {
          hpnr: '78210',
          label: 'Anpassung Ross-Fraser-Spange (einteilig)',
          diagnosegruppen: ['UI1', 'UI2'],
          preis: 101.65,
          zuzahlung: 10.17,
          dauer: '90',
          gueltig_ab: '2026-07-01',
          gueltig_bis: '9999-12-31',
          deprecated: true,
          ungueltig_ab: '2025-10-01',
        },
        {
          hpnr: '78510',
          label: 'Kontrolle Sitz- und Passgenauigkeit',
          diagnosegruppen: ['UI1', 'UI2'],
          preis: 17.64,
          zuzahlung: 1.76,
          dauer: '15',
          gueltig_ab: '2026-07-01',
          gueltig_bis: '9999-12-31',
        },
        {
          hpnr: '78530',
          label: 'Therapiebericht UI 2',
          diagnosegruppen: ['UI2'],
          preis: 17.33,
          zuzahlung: null,
          dauer: '15',
          gueltig_ab: '2026-07-01',
          gueltig_bis: '9999-12-31',
        },
        {
          hpnr: '78610',
          label: 'Nagelspangenbehandlung',
          diagnosegruppen: ['UI1', 'UI2'],
          preis: 57.2,
          zuzahlung: 5.72,
          dauer: '45',
          gueltig_ab: '2026-07-01',
          gueltig_bis: '9999-12-31',
        },
        {
          hpnr: '78620',
          label: 'Aufschlag für besonderen Aufwand',
          diagnosegruppen: ['UI1', 'UI2'],
          preis: 17.33,
          zuzahlung: 1.73,
          dauer: '+15',
          gueltig_ab: '2026-07-01',
          gueltig_bis: '9999-12-31',
        },
        {
          hpnr: '79933',
          label: 'Hausbesuch (ärztl. verordnet), inkl. Wegegeld',
          diagnosegruppen: ['DF', 'UI1', 'UI2'],
          preis: 25.54,
          zuzahlung: 2.55,
          dauer: null,
          gueltig_ab: '2026-07-01',
          gueltig_bis: '9999-12-31',
        },
        {
          hpnr: '79934',
          label: 'Hausbesuch in soz. Einrichtung, inkl. Wegegeld',
          diagnosegruppen: ['DF', 'UI1', 'UI2'],
          preis: 16.66,
          zuzahlung: 1.67,
          dauer: null,
          gueltig_ab: '2026-07-01',
          gueltig_bis: '9999-12-31',
        },
      ],
    },
    physio: {
      PREISSTAND: '01-01-26',
      resolvePositionsnummer: fixtureResolvePositionsnummer,
      PHYSIO_PREISFENSTER: [
        {
          gueltig_ab: '2026-01-01',
          gueltig_bis: '9999-12-31',
          positionen: [
            {
              x: 'X0501',
              label: 'Allgemeine Krankengymnastik (KG) Einzel',
              preis: 29.63,
              zuzahlung: 2.96,
              dauer: '15-25',
              kat: 'Krankengymnastik',
            },
            {
              x: 'X0521',
              label: 'KG Einzel telemedizinisch',
              preis: 29.63,
              zuzahlung: 2.96,
              dauer: '15-25',
              kat: 'Krankengymnastik',
              telemed: true,
            },
          ],
        },
      ],
    },
    ergo: {
      ERGO_PREISSTAND: '01-07-26',
      ERGO_PREISFENSTER: [
        {
          gueltig_ab: '2026-07-01',
          gueltig_bis: '9999-12-31',
          positionen: [
            {
              hpnr: '54122',
              x: 'X4122',
              label: 'Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min, telemedizinisch)',
              preis: 59.27,
              zuzahlung: 5.93,
              dauer: '45',
              kat: 'Einzeltherapie',
              telemed: true,
            },
          ],
        },
      ],
    },
    logo: {
      LOGO_PREISSTAND: '01-07-26',
      LOGO_PREISFENSTER: [
        {
          gueltig_ab: '2026-07-01',
          gueltig_bis: '9999-12-31',
          positionen: [
            {
              hpnr: '33102',
              x: 'X3102',
              label: 'Einzeltherapie 30 Min',
              preis: 57.06,
              zuzahlung: 5.71,
              dauer: '30',
              kat: 'Einzeltherapie',
            },
            {
              hpnr: '33122',
              x: 'X3122',
              label: 'Einzeltherapie 30 Min (telemedizinisch)',
              preis: 57.06,
              zuzahlung: 5.71,
              dauer: '30',
              kat: 'Einzeltherapie',
              telemed: true,
            },
          ],
        },
      ],
    },
    anlage3: {
      VERORDNUNGSART_HEILMITTEL: {
        '03': 'orientierende Behandlungsmenge gemäß Heilmittelkatalog (§7 Abs.1-5 HeilM-RL)',
        '04': 'besonderer Verordnungsbedarf / langfristiger Heilmittelbedarf (§7 Abs.6 HeilM-RL)',
        '05': 'Blankoverordnung (§13a HeilM-RL)',
      },
      ABRECHNUNGSCODE: {
        '11': { label: 'Apotheke (§126 SGB V)', leistungsbereich: 'A' },
        '22': { label: 'Krankengymnast / Physiotherapeut', leistungsbereich: 'B' },
        '71': { label: 'Podologe', leistungsbereich: 'B' },
      },
    },
    massnahmen: {
      _meta: {
        abgleich_am: '2026-12-06',
        quelle: 'Heilmittel-Richtlinie (HeilM-RL), Erster Teil: Maßnahmen der Heilmitteltherapie',
        stand: '2025-05-15',
        gueltig_ab: '2025-08-05',
        link: 'https://www.g-ba.de/richtlinien/12/',
      },
      massnahmen: [
        {
          bereich: 'podologie',
          slug: 'podologie/massnahme-podologische-therapie',
          titel: 'Podologische Therapie bei diabetischem Fußsyndrom',
          paragraf: '§ 27a (i. V. m. § 27)',
          kurzfassung:
            'Die Podologische Therapie dient der Wiederherstellung, Besserung und Erhaltung der physiologischen Haut- und Zehennagelfunktion bei diabetischem Fußsyndrom (§ 27 Abs. 1 und 4).',
          inhalte: [
            'Hornhautabtragung (§ 27a Abs. 4 Nr. 1)',
            'Nagelbearbeitung (§ 27a Abs. 4 Nr. 2)',
            'Podologische Komplexbehandlung (§ 27a Abs. 4 Nr. 3)',
          ],
          hinweise: ['Nur bei Schädigungen ohne Hautdefekt entsprechend Wagner-Stadium 0 (§ 27 Abs. 3).'],
          quelle_zeilen: '1076-1145',
        },
        {
          bereich: 'physio',
          slug: 'physiotherapie/massnahme-bewegungstherapie',
          titel: 'Bewegungstherapie (Krankengymnastik, Manuelle Therapie & Übungsbehandlung)',
          paragraf: '§ 19',
          kurzfassung:
            'Die Bewegungstherapie setzt aktive, aktiv-passive und passiv geführte Bewegungen zur Erhaltung und Wiederherstellung der Funktionsfähigkeit ein (§ 19 Abs. 1).',
          inhalte: [
            'Allgemeine Krankengymnastik und Krankengymnastik im Bewegungsbad (§ 19 Abs. 3 Nr. 3)',
            'Manuelle Therapie (§ 19 Abs. 3 Nr. 7)',
          ],
          hinweise: ['Manuelle Therapie wird ausschließlich als Einzeltherapie verordnet (§ 19 Abs. 3 Nr. 7).'],
          quelle_zeilen: '908-999',
        },
      ],
    },
    heilmrlAllgemein: {
      _meta: {
        abgleich_am: '2026-12-06',
        quelle: 'Heilmittel-Richtlinie (HeilM-RL)',
        stand: '2025-05-15',
        gueltig_ab: '2025-08-05',
        link: 'https://www.g-ba.de/richtlinien/12/',
      },
      verordnung_aendern: {
        slug: 'allgemein/verordnung-aendern',
        titel: 'Heilmittelverordnung ändern: Wann Unterschrift oder Rücksprache nötig ist',
        h1: 'Heilmittelverordnung ändern – Regeln nach Anlage 3 HeilM-RL',
        beschreibung:
          'Änderungen an Heilmittelverordnungen nach Anlage 3 HeilM-RL: erneute Unterschrift, Einvernehmen und Information.',
        tldr:
          'Nach § 13 Abs. 1 Satz 3 HeilM-RL bedürfen Änderungen einer erneuten Unterschrift mit Datum, soweit keine Ausnahme nach § 16 und Anlage 3 greift (Kurzfassung).',
        quelle_titel: 'Heilmittel-Richtlinie (HeilM-RL), §§ 13, 16 und Anlage 3',
        tabelle_caption: 'Anforderungen zur Änderung von Heilmittelverordnungen (Anlage 3 HeilM-RL)',
        faelle: [
          {
            aenderungsfall: 'a. Personalienfeld (fehlt, unvollständig oder unplausibel)',
            voraussetzung: 'Änderung nur mit erneuter Unterschrift der Verordnerin oder des Verordners und Datumsangabe (Kurzfassung).',
            unterschrift_ruecksprache: 'Erneute Unterschrift des Verordners und Datumsangabe',
            fundstelle: 'Anlage 3 Buchst. a; § 13 Abs. 1 Satz 3',
            quelle_zeilen: '2346-2347',
          },
        ],
        faq: [
          {
            frage: 'Wann ist eine erneute Unterschrift nötig?',
            antwort: 'Bei Fällen nach Anlage 3 wie dem Personalienfeld (Buchst. a) mit Datumsangabe (Kurzfassung).',
          },
        ],
      },
      nicht_verordnungsfaehig: {
        slug: 'allgemein/nicht-verordnungsfaehige-heilmittel',
        titel: 'Nicht verordnungsfähige Heilmittel (Anlage 1 HeilM-RL)',
        h1: 'Nicht verordnungsfähige Heilmittel – Anlage 1 HeilM-RL',
        beschreibung: 'Nicht verordnungsfähige Heilmittel laut Anlage 1 HeilM-RL im Überblick.',
        tldr: 'Nach § 5 und Anlage 1 HeilM-RL sind bestimmte Maßnahmen in der GKV nicht verordnungsfähig (Kurzfassung).',
        quelle_titel: 'Heilmittel-Richtlinie (HeilM-RL), § 5 und Anlage 1',
        tabelle_caption: 'Nicht verordnungsfähige Heilmittel (Anlage 1 HeilM-RL)',
        eintraege: [
          {
            massnahme: 'Hippotherapie',
            abschnitt: 'a. Maßnahmen, deren therapeutischer Nutzen nach Maßgabe der VerfO nicht nachgewiesen ist',
            fundstelle: 'Anlage 1 Buchst. a Nr. 1',
            quelle_zeilen: '1807-1809',
          },
        ],
        hinweise_listen: [
          {
            titel: 'Unterscheidung der Abschnitte a, b und c (Kurzfassung)',
            eintraege: [
              'Abschnitt a: therapeutischer Nutzen nach VerfO nicht nachgewiesen.',
              'Abschnitt b: Einsatz bei bestimmten Indikationen nicht anerkannt.',
              'Abschnitt c: der persönlichen Lebensführung zuzuordnen.',
            ],
          },
        ],
        faq: [
          {
            frage: 'Was regelt Anlage 1?',
            antwort: 'Sie benennt nicht verordnungsfähige Heilmittel und Indikationen nach § 5 HeilM-RL (Kurzfassung).',
          },
        ],
      },
    },
    telemedizin: {
      _meta: {
        abgleich_am: '2026-12-06',
        quelle: 'Heilmittel-Richtlinie (HeilM-RL)',
        stand: '2025-05-15',
        gueltig_ab: '2025-08-05',
        link: 'https://www.g-ba.de/richtlinien/12/',
      },
      allgemein: {
        slug: 'allgemein/heilmittel-telemedizin',
        titel: 'Heilmittel per Video (Telemedizin): Wann laut HeilM-RL zulässig?',
        h1: 'Wann darf ein Heilmittel laut HeilM-RL als telemedizinische Leistung (Video) erbracht werden?',
        beschreibung: 'Voraussetzungen für telemedizinische Heilmittel laut HeilM-RL (Kurzfassung).',
        tldr: 'Nach § 11 Abs. 3 und § 16b HeilM-RL sind telemedizinische Leistungen nur nach Maßgabe der § 125-Verträge und im Einzelfall zulässig (Kurzfassung).',
        punkte: [
          {
            thema: 'Echtzeit-Video',
            inhalt: 'Synchrone Kommunikation, vorrangig Video in Echtzeit; DiGA oder Videos sind keine Behandlung (Kurzfassung).',
            fundstelle: '§ 16b Abs. 1 HeilM-RL',
            quelle_zeilen: '780-785',
          },
        ],
        faq: [
          { frage: 'Wann darf Telemedizin erfolgen?', antwort: 'Nur im Einzelfall und vorbehaltlich § 6 Abs. 4 nach § 16b HeilM-RL (Kurzfassung).' },
          { frage: 'Muss der erste Termin in Präsenz sein?', antwort: 'Ja, nach § 16b Abs. 3 Satz 3 HeilM-RL (Kurzfassung).' },
          { frage: 'Zählen DiGA dazu?', antwort: 'Nein, § 16b Abs. 1 Satz 2 HeilM-RL (Kurzfassung).' },
        ],
      },
      bereiche: {
        physio: {
          slug: 'physiotherapie/telemedizin',
          titel: 'Telemedizin in der Physiotherapie: Positionen & Vertragsgrundsätze',
          h1: 'Telemedizinische Leistungen (Videotherapie) in der Physiotherapie',
          beschreibung: 'Physiotherapie-Telemedizin laut § 7a Vertrag nach § 125 Abs. 1 SGB V (Kurzfassung).',
          tldr: 'Grundsätze aus § 7a Physio-Vertrag und HeilM-RL (Kurzfassung).',
          punkte: [
            {
              thema: 'Praxisräume',
              inhalt: 'Abgabe nur aus zugelassenen Praxisräumen (Kurzfassung).',
              fundstelle: '§ 7a Abs. 2 Vertrag nach § 125 Abs. 1 SGB V Physiotherapie (Lesefassung Stand 04.04.2022)',
              quelle_zeilen: '551-552',
            },
          ],
          faq: [
            { frage: 'Welche Grundsätze gelten?', antwort: 'Freiwilligkeit und schriftliche Einwilligung nach § 7a Abs. 3 und 6 Vertrag nach § 125 Abs. 1 SGB V Physiotherapie (Lesefassung Stand 04.04.2022) (Kurzfassung).' },
            { frage: 'Wo steht Technisches?', antwort: 'In Anlage 8 gemäß § 1 Abs. 2 Buchst. h Vertrag nach § 125 Abs. 1 SGB V Physiotherapie (Lesefassung Stand 04.04.2022).' },
          ],
        },
        ergo: {
          slug: 'ergotherapie/telemedizin',
          titel: 'Telemedizin in der Ergotherapie: Positionen & HeilM-RL-Rahmen',
          h1: 'Telemedizinische Leistungen (Video) in der Ergotherapie',
          beschreibung: 'Ergotherapie-Telemedizin nach HeilM-RL und Anlage 2 (Kurzfassung).',
          tldr: 'Rahmen nach HeilM-RL; Rahmenvertrag liegt nicht vor (Kurzfassung).',
          punkte: [
            {
              thema: 'HeilM-RL-Rahmen',
              inhalt: 'Vorrang der Präsenz und erste Behandlung im persönlichen Kontakt (Kurzfassung).',
              fundstelle: '§ 16b Abs. 3 HeilM-RL',
              quelle_zeilen: '793-799',
            },
          ],
          faq: [
            { frage: 'Welche Regeln gelten?', antwort: 'Die Vorgaben der HeilM-RL (§ 16b); der Rahmenvertrag liegt hier nicht vor (Kurzfassung).' },
            { frage: 'Wo stehen Preise?', antwort: 'Auf den verlinkten Positionsnummer-Seiten.' },
          ],
        },
        logo: {
          slug: 'logopaedie/telemedizin',
          titel: 'Telemedizin in der Logopädie: Positionen & HeilM-RL-Rahmen',
          h1: 'Telemedizinische Leistungen (Video) in der Logopädie',
          beschreibung: 'Logopädie-Telemedizin nach HeilM-RL und Anlage 2 (Kurzfassung).',
          tldr: 'Rahmen nach HeilM-RL; Rahmenvertrag liegt nicht vor (Kurzfassung).',
          punkte: [
            {
              thema: 'HeilM-RL-Rahmen',
              inhalt: 'Vorrang der Präsenz und erste Behandlung im persönlichen Kontakt (Kurzfassung).',
              fundstelle: '§ 16b Abs. 3 HeilM-RL',
              quelle_zeilen: '793-799',
            },
          ],
          faq: [
            { frage: 'Welche Regeln gelten?', antwort: 'Die Vorgaben der HeilM-RL (§ 16b); der Rahmenvertrag liegt hier nicht vor (Kurzfassung).' },
            { frage: 'Wo stehen Preise?', antwort: 'Auf den verlinkten Positionsnummer-Seiten.' },
          ],
        },
      },
    },
    blankoErgo: {
      _meta: {
        abgleich_am: '2026-12-06',
        quelle: 'Heilmittel-Richtlinie (HeilM-RL)',
        stand: '2025-05-15',
        gueltig_ab: '2025-08-05',
        link: 'https://www.g-ba.de/richtlinien/12/',
      },
      uebersicht: {
        slug: 'ergotherapie/blankoverordnung',
        titel: 'Blankoverordnung Ergotherapie (§ 125a SGB V): Übersicht & Ampelsystem',
        h1: 'Blankoverordnung in der Ergotherapie (§ 125a SGB V)',
        beschreibung: 'Blankoverordnung Ergotherapie (i. d. F. vom 01.04.2024): Diagnosegruppen SB1, PS3, PS4 und Ampelsystem.',
        tldr: 'Blankoverordnung Ergotherapie i. d. F. vom 01.04.2024 (Schiedsspruch 2 HE 27-23 vom 14.12.2023) für SB1, PS3 und PS4. Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie (Kurzfassung).',
        punkte: [
          {
            thema: 'Diagnosegruppen',
            inhalt: 'Gilt nur für SB1, PS3 und PS4 (Kurzfassung).',
            fundstelle: '§ 2 Abs. 1 Vertrag § 125a SGB V Ergotherapie; Anlage 1 Abschnitt B',
            quelle_zeilen: 'A1:54-126',
          },
        ],
        hinweise_listen: [
          {
            titel: 'Hinweise (Kurzfassung)',
            eintraege: ['Laut FAK Nr. 1 (Fassung vom 29.07.2025, nicht normativ) ist keine gesonderte Zusatzqualifikation nötig.'],
          },
        ],
        faq: [
          { frage: 'Für welche Gruppen?', antwort: 'SB1, PS3 und PS4 nach Anlage 1 Abschnitt B (Kurzfassung).' },
          { frage: 'Wie lange gültig?', antwort: 'Maximal 16 Wochen nach § 2 Abs. 2 Vertrag § 125a SGB V (Kurzfassung).' },
          { frage: 'Was regelt die Vergütung?', antwort: 'Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie.' },
        ],
      },
      diagnosegruppen: {
        SB1: {
          code: 'SB1',
          slug: 'ergotherapie/blankoverordnung-sb1',
          titel: 'Blankoverordnung Ergotherapie SB1: Heilmittel & Ampelsystem',
          h1: 'Blankoverordnung Ergotherapie – Diagnosegruppe SB1',
          beschreibung: 'Blankoverordnung Ergotherapie SB1 (Kurzfassung).',
          tldr: 'SB1 laut Vertrag i. d. F. vom 01.04.2024 (Schiedsspruch 2 HE 27-23). Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie (Kurzfassung).',
          eckdaten: [
            {
              merkmal: 'Vergütung',
              angabe: 'Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie.',
              fundstelle: '§ 1 Abs. 4 Buchst. b Vertrag § 125a SGB V Ergotherapie',
            },
          ],
          ampel_phasen: [
            {
              phase: 'Phase grün',
              schwelle: '0 – 128 ZI',
              wirkung: 'Keine Maßnahme (Kurzfassung).',
              fundstelle: 'Anlage 1 Abschnitt C Nr. 1.1 und 1.4',
            },
          ],
          listen: [
            { titel: 'Beispiele (nicht abschließend)', eintraege: ['Degenerative Gelenkerkrankungen (Anlage 1 Abschnitt B)'] },
          ],
          faq: [
            { frage: 'Ampel?', antwort: '0–128 ZI grün nach Anlage 1 Abschnitt C Nr. 1.4 (Kurzfassung).' },
            { frage: 'Heilmittel?', antwort: 'Motorisch-funktionelle Behandlung nach Anlage 1 Abschnitt B (Kurzfassung).' },
            { frage: 'Vergütung?', antwort: 'Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie.' },
          ],
        },
        PS3: {
          code: 'PS3',
          slug: 'ergotherapie/blankoverordnung-ps3',
          titel: 'Blankoverordnung Ergotherapie PS3: Heilmittel & Ampelsystem',
          h1: 'Blankoverordnung Ergotherapie – Diagnosegruppe PS3',
          beschreibung: 'Blankoverordnung Ergotherapie PS3 (Kurzfassung).',
          tldr: 'PS3 laut Vertrag i. d. F. vom 01.04.2024 (Schiedsspruch 2 HE 27-23). Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie (Kurzfassung).',
          eckdaten: [
            {
              merkmal: 'Vergütung',
              angabe: 'Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie.',
              fundstelle: '§ 1 Abs. 4 Buchst. b Vertrag § 125a SGB V Ergotherapie',
            },
          ],
          ampel_phasen: [
            {
              phase: 'Phase grün',
              schwelle: '0 – 176 ZI',
              wirkung: 'Keine Maßnahme (Kurzfassung).',
              fundstelle: 'Anlage 1 Abschnitt C Nr. 1.1 und 1.4',
            },
          ],
          listen: [
            { titel: 'Beispiele (nicht abschließend)', eintraege: ['Depressive Störungen (Anlage 1 Abschnitt B)'] },
          ],
          faq: [
            { frage: 'Ampel?', antwort: '0–176 ZI grün nach Anlage 1 Abschnitt C Nr. 1.4 (Kurzfassung).' },
            { frage: 'Heilmittel?', antwort: 'Psychisch-funktionelle Behandlung nach Anlage 1 Abschnitt B (Kurzfassung).' },
            { frage: 'Vergütung?', antwort: 'Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie.' },
          ],
        },
        PS4: {
          code: 'PS4',
          slug: 'ergotherapie/blankoverordnung-ps4',
          titel: 'Blankoverordnung Ergotherapie PS4: Heilmittel & Ampelsystem',
          h1: 'Blankoverordnung Ergotherapie – Diagnosegruppe PS4',
          beschreibung: 'Blankoverordnung Ergotherapie PS4 (Kurzfassung).',
          tldr: 'PS4 laut Vertrag i. d. F. vom 01.04.2024 (Schiedsspruch 2 HE 27-23). Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie (Kurzfassung).',
          eckdaten: [
            {
              merkmal: 'Vergütung',
              angabe: 'Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie.',
              fundstelle: '§ 1 Abs. 4 Buchst. b Vertrag § 125a SGB V Ergotherapie',
            },
          ],
          ampel_phasen: [
            {
              phase: 'Phase grün',
              schwelle: '0 – 176 ZI',
              wirkung: 'Keine Maßnahme (Kurzfassung).',
              fundstelle: 'Anlage 1 Abschnitt C Nr. 1.1 und 1.4',
            },
          ],
          listen: [
            { titel: 'Beispiele (nicht abschließend)', eintraege: ['Morbus Alzheimer (Anlage 1 Abschnitt B)'] },
          ],
          faq: [
            { frage: 'Ampel?', antwort: '0–176 ZI grün nach Anlage 1 Abschnitt C Nr. 1.4 (Kurzfassung).' },
            { frage: 'Heilmittel?', antwort: 'Hirnleistungstraining nach Anlage 1 Abschnitt B (Kurzfassung).' },
            { frage: 'Vergütung?', antwort: 'Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie.' },
          ],
        },
      },
    },
    fristen: {
      _meta: {
        abgleich_am: '2026-12-16',
        quelle: 'Heilmittel-Richtlinie (HeilM-RL)',
        stand: '2025-05-15',
        gueltig_ab: '2025-08-05',
        link: 'https://www.g-ba.de/richtlinien/12/',
        quelldateien: ['heilmittel-rl.txt'],
      },
      allgemein: {
        slug: 'allgemein/heilmittel-fristen',
        titel: 'Heilmittel-Fristen: Behandlungsbeginn, Unterbrechung & Verordnungsdauer',
        h1: 'Heilmittel-Fristen nach HeilM-RL und § 125-Verträgen',
        beschreibung: 'Fristen für Behandlungsbeginn und Unterbrechung nach HeilM-RL (Kurzfassung).',
        tldr: 'Nach § 15 und § 16 Abs. 3 HeilM-RL gelten einheitliche Rahmenfristen, die durch die § 125-Verträge bereichsspezifisch ergänzt werden (Kurzfassung).',
        tabelle_caption: 'Allgemeine Fristen nach HeilM-RL',
        tabelle_hinweis: 'Abweichende Vertragsfristen der Fachbereiche stehen in den Bereichsübersichten.',
        punkte: [
          {
            thema: 'Behandlungsbeginn',
            inhalt: 'Regelfrist 28 Kalendertage, bei dringlichem Behandlungsbedarf 14 Kalendertage (Kurzfassung).',
            fundstelle: '§ 15 Abs. 1 HeilM-RL',
            quelle_zeilen: 'F-ALLG-10-20',
          },
          {
            thema: 'Unterbrechung',
            inhalt: 'Verordnung verliert grundsätzlich Gültigkeit bei Unterbrechung über die vertragliche Höchstdauer hinaus (Kurzfassung).',
            fundstelle: '§ 16 Abs. 3 HeilM-RL',
            quelle_zeilen: 'F-ALLG-21-30',
          },
        ],
        vergleich_tabelle: {
          caption: 'Fristen im Vergleich über alle vier Fachbereiche',
          kopf: ['Fachbereich', 'Regelbeginn', 'Dringlicher Beginn', 'Max. Unterbrechung', 'Rechtsgrundlage'],
          zeilen: [
            ['Physiotherapie', '28 Kalendertage', '14 Kalendertage', '14 Kalendertage ohne Begründung', '§ 15 HeilM-RL; § 6 Physio-Vertrag'],
            ['Ergotherapie', '28 Kalendertage', '14 Kalendertage', '14 Kalendertage', '§ 15 HeilM-RL; Ergo-Vertrag'],
            ['Logopädie', '28 Kalendertage', '14 Kalendertage', '14 Kalendertage', '§ 15 HeilM-RL; Logo-Vertrag'],
            ['Podologie', '28 Kalendertage', '14 Kalendertage', '56 Kalendertage', '§ 15 HeilM-RL; Podo-Vertrag'],
          ],
          hinweis: 'Kurzfassung ohne Gewähr; maßgeblich sind die jeweiligen Originalverträge.',
          quelle_zeilen: 'F-VERGL-1-12',
        },
        hinweise_listen: [
          {
            titel: 'Hinweise zur Fristenberechnung (Kurzfassung)',
            eintraege: ['Fristbeginn am Tag nach dem Ausstellungsdatum (Kurzfassung).'],
          },
        ],
        faq: [
          { frage: 'Wann muss die Behandlung beginnen?', antwort: 'Innerhalb von 28 Kalendertagen nach Ausstellung (§ 15 Abs. 1 HeilM-RL, Kurzfassung).' },
          { frage: 'Was gilt bei dringlichem Bedarf?', antwort: '14 Kalendertage gemäß § 15 Abs. 1 Satz 2 HeilM-RL (Kurzfassung).' },
          { frage: 'Welche Rolle spielen Verträge?', antwort: 'Sie regeln Unterbrechungsfristen bereichsspezifisch (§ 16 Abs. 3 HeilM-RL, Kurzfassung).' },
        ],
      },
      bereiche: {
        physio: {
          slug: 'physiotherapie/fristen',
          titel: 'Fristen Physiotherapie: Behandlungsbeginn & Unterbrechung',
          h1: 'Fristen in der Physiotherapie',
          beschreibung: 'Fristen in der Physiotherapie nach HeilM-RL und § 125-Vertrag (Kurzfassung).',
          tldr: 'Behandlungsbeginn und Unterbrechungsfristen in der Physiotherapie (Kurzfassung).',
          punkte: [
            {
              thema: 'Unterbrechung',
              inhalt: 'Unterbrechungsregelung laut Physiotherapie-Vertrag (Kurzfassung).',
              fundstelle: '§ 6 Vertrag § 125 Abs. 1 SGB V Physiotherapie',
              quelle_zeilen: 'F-PHYS-1-10',
            },
          ],
          hinweise_listen: [{ titel: 'Praxishinweis (Kurzfassung)', eintraege: ['Begründung auf der Verordnung dokumentieren.'] }],
          faq: [{ frage: 'Wie lang ist die Beginnsfrist?', antwort: '28 Kalendertage nach § 15 HeilM-RL (Kurzfassung).' }],
        },
        ergo: {
          slug: 'ergotherapie/fristen',
          titel: 'Fristen Ergotherapie: Behandlungsbeginn & Unterbrechung',
          h1: 'Fristen in der Ergotherapie',
          beschreibung: 'Fristen in der Ergotherapie nach HeilM-RL und § 125-Vertrag (Kurzfassung).',
          tldr: 'Behandlungsbeginn und Unterbrechungsfristen in der Ergotherapie (Kurzfassung).',
          punkte: [
            {
              thema: 'Unterbrechung',
              inhalt: 'Unterbrechungsregelung laut Ergotherapie-Vertrag (Kurzfassung).',
              fundstelle: '§ 7 Vertrag § 125 Abs. 1 SGB V Ergotherapie',
              quelle_zeilen: 'F-ERGO-1-10',
            },
          ],
          faq: [{ frage: 'Wie lang ist die Beginnsfrist?', antwort: '28 Kalendertage nach § 15 HeilM-RL (Kurzfassung).' }],
        },
        logo: {
          slug: 'logopaedie/fristen',
          titel: 'Fristen Logopädie: Behandlungsbeginn & Unterbrechung',
          h1: 'Fristen in der Logopädie',
          beschreibung: 'Fristen in der Logopädie nach HeilM-RL und § 125-Vertrag (Kurzfassung).',
          tldr: 'Behandlungsbeginn und Unterbrechungsfristen in der Logopädie (Kurzfassung).',
          punkte: [
            {
              thema: 'Unterbrechung',
              inhalt: 'Unterbrechungsregelung laut Logopädie-Vertrag (Kurzfassung).',
              fundstelle: '§ 7 Vertrag § 125 Abs. 1 SGB V Stimm-, Sprech-, Sprach- und Schlucktherapie',
              quelle_zeilen: 'F-LOGO-1-10',
            },
          ],
          faq: [{ frage: 'Wie lang ist die Beginnsfrist?', antwort: '28 Kalendertage nach § 15 HeilM-RL (Kurzfassung).' }],
        },
        podologie: {
          slug: 'podologie/fristen',
          titel: 'Fristen Podologie: Behandlungsbeginn & Unterbrechung',
          h1: 'Fristen in der Podologie',
          beschreibung: 'Fristen in der Podologie nach HeilM-RL und § 125-Vertrag (Kurzfassung).',
          tldr: 'Behandlungsbeginn und Unterbrechungsfristen in der Podologie (Kurzfassung).',
          punkte: [
            {
              thema: 'Unterbrechung',
              inhalt: 'Unterbrechungsregelung laut Podologie-Vertrag (Kurzfassung).',
              fundstelle: '§ 7 Vertrag § 125 Abs. 1 SGB V Podologie',
              quelle_zeilen: 'F-PODO-1-10',
            },
          ],
          faq: [{ frage: 'Wie lang ist die Beginnsfrist?', antwort: '28 Kalendertage nach § 15 HeilM-RL (Kurzfassung).' }],
        },
      },
    },
    leistungsbeschreibung: {
      _meta: {
        abgleich_am: '2026-12-16',
        quelle: 'Anlage 1 Leistungsbeschreibung zum Vertrag nach § 125 Abs. 1 SGB V',
        stand: '2026-07-01',
        gueltig_ab: '2026-07-01',
        quelldateien: ['podo-anlage-1a.txt', 'podo-anlage-1c.txt', 'physio-anlage-1.txt', 'ergo-anlage-1.txt', 'logo-anlage-1.txt'],
      },
      bereiche: {
        podologie: {
          uebersicht: {
            slug: 'podologie/leistungsbeschreibung',
            titel: 'Leistungsbeschreibung Podologie: Anlage 1a & 1c § 125-Vertrag',
            h1: 'Leistungsbeschreibung Podologie (Anlage 1a und 1c § 125-Vertrag)',
            beschreibung: 'Leistungsbeschreibung Podologie nach Anlage 1a und 1c zum Vertrag nach § 125 Abs. 1 SGB V (Kurzfassung).',
            tldr: 'Anlage 1a regelt die podologische Therapie, Anlage 1c die Nagelkorrekturspangenbehandlung (Kurzfassung).',
            tabelle_caption: 'Allgemeine Regeln laut Anlage 1a/1c Podologie',
            tabelle_hinweis: 'Maßgeblich ist ausschließlich das Originaldokument.',
            punkte: [
              {
                thema: 'Anwendungsbereich',
                inhalt: 'Umfasst Podologische Therapie (Anlage 1a) und Nagelkorrekturspangen (Anlage 1c) (Kurzfassung).',
                fundstelle: 'Anlage 1a Teil 1; Anlage 1c',
                quelle_zeilen: 'LB-PODO-UEB-1-10',
              },
            ],
            hinweise_listen: [
              {
                titel: 'Allgemeine Hinweise (Kurzfassung)',
                eintraege: ['Dokumentation erfolgt für jede Behandlungseinheit (Kurzfassung).'],
              },
            ],
            faq: [
              {
                frage: 'Was regeln Anlage 1a und 1c in der Podologie?',
                antwort: 'Sie beschreiben Podologische Therapie und Nagelkorrekturspangenbehandlung (Kurzfassung).',
              },
            ],
          },
          leistungen: [
            {
              schluessel: 'hornhautabtragung',
              slug: 'podologie/leistungsbeschreibung-hornhautabtragung',
              titel: 'Hornhautabtragung: Leistungsbeschreibung & Zeiten (Anlage 1a)',
              h1: 'Hornhautabtragung (Anlage 1a Podologie)',
              beschreibung: 'Leistungsbeschreibung und Zeitvorgaben für Hornhautabtragung nach Anlage 1a (Kurzfassung).',
              tldr: 'Anlage 1a beschreibt Inhalte und Zeitvorgaben der Hornhautabtragung (Kurzfassung).',
              zeiten_caption: 'Zeitvorgaben Hornhautabtragung',
              zeiten: [
                {
                  leistung: 'Podologische Behandlung (klein)',
                  hpnr: '78010',
                  angabe: 'Bis 20 Minuten Richtzeit laut Anlage 1a (Kurzfassung)',
                  fundstelle: 'Anlage 1a Teil 2 Nr. 1',
                  quelle_zeilen: 'LB-PODO-HH-1-8',
                },
              ],
              tabelle_caption: 'Inhalte laut Anlage 1a',
              punkte: [
                {
                  thema: 'Leistungsinhalt',
                  inhalt: 'Abtragung krankhaft verdickter Hornhaut unter Schonung der Keimschicht (Kurzfassung).',
                  fundstelle: 'Anlage 1a Teil 2 Nr. 1',
                  quelle_zeilen: 'LB-PODO-HH-9-14',
                },
              ],
              listen: [
                {
                  titel: 'Bestandteile (Kurzfassung)',
                  eintraege: ['Befunderhebung und Schuhinspektion (Kurzfassung).'],
                },
              ],
              faq: [
                {
                  frage: 'Wie wird die Hornhautabtragung abgerechnet?',
                  antwort: 'Je nach Umfang erfolgt eine Einordnung laut Anlage 1a (Kurzfassung).',
                },
              ],
            },
            {
              schluessel: 'nagelspangenbehandlung',
              slug: 'podologie/leistungsbeschreibung-nagelspangenbehandlung',
              titel: 'Nagelspangenbehandlung: Leistungsbeschreibung & Zeiten (Anlage 1c)',
              h1: 'Nagelspangenbehandlung (Anlage 1c Podologie)',
              beschreibung: 'Leistungsbeschreibung und Zeitvorgaben für Nagelspangenbehandlung nach Anlage 1c (Kurzfassung).',
              tldr: 'Anlage 1c beschreibt die Behandlung mit Nagelkorrekturspangen (Kurzfassung).',
              zeiten_caption: 'Zeitvorgaben Nagelspangenbehandlung',
              zeiten: [
                {
                  leistung: 'Nagelspangenbehandlung',
                  hpnr: 'X8610',
                  angabe: '45 Minuten Richtwert laut Anlage 1c (Kurzfassung)',
                  fundstelle: 'Anlage 1c Nr. 2',
                  quelle_zeilen: 'LB-PODO-NS-1-8',
                },
              ],
              tabelle_caption: 'Inhalte laut Anlage 1c',
              punkte: [
                {
                  thema: 'Leistungsinhalt',
                  inhalt: 'Fertigung, Anpassung und Anlage der Nagelkorrekturspange (Kurzfassung).',
                  fundstelle: 'Anlage 1c Nr. 2',
                  quelle_zeilen: 'LB-PODO-NS-9-14',
                },
              ],
              listen: [
                {
                  titel: 'Bestandteile (Kurzfassung)',
                  eintraege: ['Dokumentation und Fotokontrolle bei UI2 (Kurzfassung).'],
                },
              ],
              faq: [
                {
                  frage: 'Welche Anlage regelt die Nagelspangenbehandlung?',
                  antwort: 'Anlage 1c zum Podologie-Vertrag nach § 125 Abs. 1 SGB V (Kurzfassung).',
                },
              ],
            },
          ],
        },
        physio: {
          uebersicht: {
            slug: 'physiotherapie/leistungsbeschreibung',
            titel: 'Leistungsbeschreibung Physiotherapie: Anlage 1 § 125-Vertrag',
            h1: 'Leistungsbeschreibung Physiotherapie (Anlage 1 § 125-Vertrag)',
            beschreibung: 'Leistungsbeschreibung Physiotherapie nach Anlage 1 zum Vertrag nach § 125 Abs. 1 SGB V (Kurzfassung).',
            tldr: 'Anlage 1 regelt Leistungen und Zeitvorgaben in der Physiotherapie (Kurzfassung).',
            tabelle_caption: 'Allgemeine Regeln laut Anlage 1 Physiotherapie',
            tabelle_hinweis: 'Maßgeblich ist ausschließlich das Originaldokument.',
            punkte: [
              {
                thema: 'Leistungsumfang',
                inhalt: 'Umfasst Therapiezeit, Vor-/Nachbereitung und Verlaufsdokumentation (Kurzfassung).',
                fundstelle: 'Anlage 1 Teil 1 Nr. 1',
                quelle_zeilen: 'LB-PHYS-UEB-1-10',
              },
            ],
            hinweise_listen: [
              {
                titel: 'Allgemeine Hinweise (Kurzfassung)',
                eintraege: ['Richtwerte für Regelbehandlungsdauer laut Anlage 1 (Kurzfassung).'],
              },
            ],
            faq: [
              {
                frage: 'Was regelt Anlage 1 in der Physiotherapie?',
                antwort: 'Sie beschreibt Inhalt und Zeitvorgaben physiotherapeutischer Leistungen (Kurzfassung).',
              },
            ],
          },
          leistungen: [
            {
              schluessel: 'krankengymnastik',
              slug: 'physiotherapie/leistungsbeschreibung-krankengymnastik',
              titel: 'Krankengymnastik: Leistungsbeschreibung & Zeiten (Anlage 1)',
              h1: 'Krankengymnastik (Anlage 1 Physiotherapie)',
              beschreibung: 'Leistungsbeschreibung und Zeitvorgaben für Krankengymnastik nach Anlage 1 (Kurzfassung).',
              tldr: 'Anlage 1 beschreibt Inhalte und Zeitvorgaben der Krankengymnastik (Kurzfassung).',
              zeiten_caption: 'Zeitvorgaben Krankengymnastik',
              zeiten: [
                {
                  leistung: 'Allgemeine Krankengymnastik Einzel',
                  hpnr: 'X0501',
                  angabe: '15–25 Minuten laut Anlage 1 (Kurzfassung)',
                  fundstelle: 'Anlage 1 Teil 2 Nr. 3',
                  quelle_zeilen: 'LB-PHYS-KG-1-8',
                },
              ],
              tabelle_caption: 'Inhalte laut Anlage 1',
              punkte: [
                {
                  thema: 'Therapieziel',
                  inhalt: 'Wiederherstellung und Erhalt der Bewegungs- und Funktionsfähigkeit (Kurzfassung).',
                  fundstelle: 'Anlage 1 Teil 2 Nr. 3',
                  quelle_zeilen: 'LB-PHYS-KG-9-14',
                },
              ],
              listen: [
                {
                  titel: 'Bestandteile (Kurzfassung)',
                  eintraege: ['Aktive und passive Bewegungstechniken (Kurzfassung).'],
                },
              ],
              faq: [
                {
                  frage: 'Wie lang dauert die allgemeine Krankengymnastik?',
                  antwort: 'Der Richtwert laut Anlage 1 beträgt 15 bis 25 Minuten (Kurzfassung).',
                },
              ],
            },
          ],
        },
        ergo: {
          uebersicht: {
            slug: 'ergotherapie/leistungsbeschreibung',
            titel: 'Leistungsbeschreibung Ergotherapie: Anlage 1 § 125-Vertrag',
            h1: 'Leistungsbeschreibung Ergotherapie (Anlage 1 § 125-Vertrag)',
            beschreibung: 'Leistungsbeschreibung Ergotherapie nach Anlage 1 zum Vertrag nach § 125 Abs. 1 SGB V (Kurzfassung).',
            tldr: 'Anlage 1 regelt Leistungen und Zeitvorgaben in der Ergotherapie (Kurzfassung).',
            tabelle_caption: 'Allgemeine Regeln laut Anlage 1 Ergotherapie',
            tabelle_hinweis: 'Maßgeblich ist ausschließlich das Originaldokument.',
            punkte: [
              {
                thema: 'Leistungsumfang',
                inhalt: 'Umfasst Befundung, Therapie und Dokumentation im Rahmen der Zeitvorgabe (Kurzfassung).',
                fundstelle: 'Anlage 1 Abschnitt A Nr. 1',
                quelle_zeilen: 'LB-ERGO-UEB-1-10',
              },
            ],
            hinweise_listen: [
              {
                titel: 'Allgemeine Hinweise (Kurzfassung)',
                eintraege: ['Dokumentation erfolgt innerhalb der vorgegebenen Behandlungszeit (Kurzfassung).'],
              },
            ],
            faq: [
              {
                frage: 'Was regelt Anlage 1 in der Ergotherapie?',
                antwort: 'Sie beschreibt Inhalt und Zeitvorgaben der ergotherapeutischen Leistungen (Kurzfassung).',
              },
            ],
          },
          leistungen: [
            {
              schluessel: 'motorisch-funktionelle-behandlung',
              slug: 'ergotherapie/leistungsbeschreibung-motorisch-funktionelle-behandlung',
              titel: 'Motorisch-funktionelle Behandlung: Leistungsbeschreibung & Zeiten',
              h1: 'Motorisch-funktionelle Behandlung (Anlage 1 Ergotherapie)',
              beschreibung: 'Leistungsbeschreibung und Zeitvorgaben für motorisch-funktionelle Behandlung (Kurzfassung).',
              tldr: 'Anlage 1 beschreibt Inhalte und Zeitvorgaben der motorisch-funktionellen Behandlung (Kurzfassung).',
              zeiten_caption: 'Zeitvorgaben motorisch-funktionelle Behandlung',
              zeiten: [
                {
                  leistung: 'Einzelbehandlung (telemedizinisch)',
                  hpnr: '54122',
                  angabe: '45 Minuten inkl. Vor-/Nachbereitung und Dokumentation (Kurzfassung)',
                  fundstelle: 'Anlage 1 Nr. 2.1',
                  quelle_zeilen: 'LB-ERGO-MF-1-8',
                },
                {
                  leistung: 'Ergänzende Beratung ohne eigene Positionsnummer',
                  angabe: 'Richtwert im Rahmen der Therapieeinheit (Kurzfassung)',
                  fundstelle: 'Anlage 1 Nr. 2.2',
                  quelle_zeilen: 'LB-ERGO-MF-9-12',
                },
              ],
              tabelle_caption: 'Inhalte laut Anlage 1',
              tabelle_hinweis: 'Kurzfassung ohne Gewähr.',
              punkte: [
                {
                  thema: 'Therapieziel',
                  inhalt: 'Wiederherstellung und Erhalt motorischer Funktionen (Kurzfassung).',
                  fundstelle: 'Anlage 1 Nr. 2.1',
                  quelle_zeilen: 'LB-ERGO-MF-13-20',
                },
              ],
              listen: [
                {
                  titel: 'Bestandteile (Kurzfassung)',
                  eintraege: ['Aktivierende und handlungsorientierte Verfahren (Kurzfassung).'],
                },
              ],
              faq: [
                {
                  frage: 'Wie lang dauert die motorisch-funktionelle Einzelbehandlung?',
                  antwort: 'Die Zeitvorgabe laut Anlage 1 beträgt 45 Minuten (Kurzfassung).',
                },
              ],
            },
          ],
        },
        logo: {
          uebersicht: {
            slug: 'logopaedie/leistungsbeschreibung',
            titel: 'Leistungsbeschreibung Logopädie: Anlage 1 § 125-Vertrag',
            h1: 'Leistungsbeschreibung Logopädie (Anlage 1 § 125-Vertrag)',
            beschreibung: 'Leistungsbeschreibung Logopädie nach Anlage 1 zum Vertrag nach § 125 Abs. 1 SGB V (Kurzfassung).',
            tldr: 'Anlage 1 regelt Leistungen und Zeitvorgaben in der Logopädie (Kurzfassung).',
            tabelle_caption: 'Allgemeine Regeln laut Anlage 1 Logopädie',
            tabelle_hinweis: 'Maßgeblich ist ausschließlich das Originaldokument.',
            punkte: [
              {
                thema: 'Leistungsumfang',
                inhalt: 'Umfasst Therapiezeit, Vor-/Nachbereitung und Verlaufsdokumentation (Kurzfassung).',
                fundstelle: 'Anlage 1 Abschnitt 1',
                quelle_zeilen: 'LB-LOGO-UEB-1-10',
              },
            ],
            hinweise_listen: [
              {
                titel: 'Allgemeine Hinweise (Kurzfassung)',
                eintraege: ['Zeitvorgaben gelten je verordneter Therapieeinheit (Kurzfassung).'],
              },
            ],
            faq: [
              {
                frage: 'Was regelt Anlage 1 in der Logopädie?',
                antwort: 'Sie beschreibt Inhalt und Zeitvorgaben der logopädischen Leistungen (Kurzfassung).',
              },
            ],
          },
          leistungen: [
            {
              schluessel: 'stimmtherapie',
              slug: 'logopaedie/leistungsbeschreibung-stimmtherapie',
              titel: 'Stimmtherapie: Leistungsbeschreibung & Zeitvorgaben (Anlage 1)',
              h1: 'Stimmtherapie (Anlage 1 Logopädie)',
              beschreibung: 'Leistungsbeschreibung und Zeitvorgaben für die Stimmtherapie nach Anlage 1 (Kurzfassung).',
              tldr: 'Anlage 1 beschreibt Inhalte und Zeitvorgaben der Stimmtherapie (Kurzfassung).',
              zeiten_caption: 'Zeitvorgaben Stimmtherapie',
              zeiten: [
                {
                  leistung: 'Einzeltherapie 30 Minuten',
                  angabe: '30 Minuten Behandlungszeit laut Anlage 1 (Kurzfassung)',
                  fundstelle: 'Anlage 1 Abschnitt 2.1',
                  quelle_zeilen: 'LB-LOGO-ST-1-6',
                },
              ],
              tabelle_caption: 'Inhalte laut Anlage 1',
              tabelle_hinweis: 'Kurzfassung ohne Gewähr.',
              punkte: [
                {
                  thema: 'Therapieziel',
                  inhalt: 'Wiederherstellung und Besserung der Stimmfunktion (Kurzfassung).',
                  fundstelle: 'Anlage 1 Abschnitt 2.1',
                  quelle_zeilen: 'LB-LOGO-ST-7-14',
                },
              ],
              listen: [
                {
                  titel: 'Bestandteile (Kurzfassung)',
                  eintraege: ['Stimm-, Atem- und Artikulationsübungen (Kurzfassung).'],
                },
              ],
              faq: [
                {
                  frage: 'Welche Zeitvorgaben gelten bei Stimmtherapie?',
                  antwort: 'Verordnungsfähig sind unter anderem 30, 45 oder 60 Minuten Einzeltherapie (Kurzfassung).',
                },
              ],
            },
          ],
        },
      },
    },
    korrekturverfahren: {
      _meta: {
        abgleich_am: '2026-12-16',
        quelle: 'Gemeinsame Umsetzungsempfehlungen zum Korrekturverfahren im Heilmittelbereich',
        stand: '2025-02-13',
        gueltig_ab: '2025-10-01',
        link: 'https://www.gkv-datenaustausch.de/media/dokumente/leistungserbringer_1/sonstige_leistungserbringer/technische_anlagen_aktuell_4/Gemeinsame_Umsetzungsempfehlungen_zum_Korrekturverfahren_Heilmittel_20250213.pdf',
        quelldateien: ['Gemeinsame_Umsetzungsempfehlungen_zum_Korrekturverfahren_Heilmittel_20250213.txt'],
      },
      seiten: [
        {
          slug: 'allgemein/korrekturverfahren-heilmittel',
          titel: 'Korrekturverfahren Heilmittel (§ 302 SGB V): Übersicht & VKZ',
          h1: 'Korrekturverfahren im Heilmittelbereich – Übersicht (VKZ 1, 2, 3, 4, 10)',
          beschreibung: 'Übersicht zum Korrekturverfahren im Heilmittelbereich nach § 302 SGB V (Kurzfassung).',
          tldr: 'Rechnungen im Korrekturverfahren müssen per DTA mit eindeutigem Verarbeitungskennzeichen je Rechnung übermittelt werden (Kurzfassung).',
          tabelle_caption: 'Grundsätze des Korrekturverfahrens im Heilmittelbereich',
          tabelle_hinweis: 'Kurzfassung; maßgeblich sind die Gemeinsamen Umsetzungsempfehlungen.',
          punkte: [
            {
              thema: 'DTA-Pflicht',
              inhalt: 'Rechnungen im Korrekturverfahren sind verbindlich per DTA zu übermitteln (Kurzfassung).',
              fundstelle: 'Allgemeines',
              quelle_zeilen: 'KV: 8-11',
            },
          ],
          zusatz_tabelle: {
            caption: 'Verarbeitungskennzeichen (VKZ) im Überblick',
            kopf: ['VKZ', 'Bedeutung', 'Fundstelle'],
            zeilen: [
              ['01 (VKZ 1)', 'Erstrechnung', 'Allgemeines'],
              ['02 (VKZ 2)', 'Nachforderung', 'Allgemeines; Nr. 1'],
              ['04 (VKZ 4)', 'Korrekturrechnung', 'Allgemeines; Nr. 3'],
            ],
            hinweis: 'Innerhalb einer Rechnung darf nur ein Verarbeitungskennzeichen genutzt werden.',
            quelle_zeilen: 'KV: 13-25',
          },
          hinweise_listen: [
            {
              titel: 'Wichtige Grundsätze (Kurzfassung)',
              eintraege: ['Je Verarbeitungskennzeichen ist eine eigene Rechnung zu übermitteln (Kurzfassung).'],
            },
          ],
          faq: [
            {
              frage: 'Dürfen mehrere VKZ in einer Rechnung gemischt werden?',
              antwort: 'Nein, je Verarbeitungskennzeichen ist eine eigene Rechnung zu übermitteln (Kurzfassung).',
            },
          ],
        },
        {
          slug: 'allgemein/korrekturverfahren-nachforderung',
          titel: 'Nachforderung (VKZ 2) im Korrekturverfahren Heilmittel',
          h1: 'Nachforderung mit VKZ 2 im Korrekturverfahren',
          beschreibung: 'Wann und wie eine Nachforderung (VKZ 2) im Heilmittelbereich gestellt wird (Kurzfassung).',
          tldr: 'Eine Nachforderung mit VKZ 2 greift, wenn bei der Ursprungsrechnung Leistungen oder Beträge nicht berechnet wurden (Kurzfassung).',
          tabelle_caption: 'Regelungen zur Nachforderung (VKZ 2)',
          punkte: [
            {
              thema: 'Voraussetzung VKZ 2',
              inhalt: 'Vergessene Leistungen oder Differenzbeträge werden mit VKZ 2 nachberechnet (Kurzfassung).',
              fundstelle: 'Nr. 1; Nr. 14',
              quelle_zeilen: 'KV: 77-91',
            },
          ],
          hinweise_listen: [
            {
              titel: 'Urbelege bei Nachforderungen (Kurzfassung)',
              eintraege: ['Liegen die Originalverordnungen bereits vor, genügt der Datensatz (Nr. 2, Kurzfassung).'],
            },
          ],
          faq: [
            {
              frage: 'Braucht eine Nachforderung (VKZ 2) erneut die Originalverordnung?',
              antwort: 'Nein, wenn der Urbeleg bereits mit der Ursprungsrechnung übermittelt wurde (Nr. 2, Kurzfassung).',
            },
          ],
        },
      ],
    },
  };
}

test('escapeHtml und escapeXml escapen Sonderzeichen zuverlässig', () => {
  assert.equal(
    escapeHtml(`<script a="1" b='2'>&</script>`),
    '&lt;script a=&quot;1&quot; b=&#39;2&#39;&gt;&amp;&lt;/script&gt;'
  );
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(42), '42');

  assert.equal(
    escapeXml(`<url a="1" b='2'>&</url>`),
    '&lt;url a=&quot;1&quot; b=&apos;2&apos;&gt;&amp;&lt;/url&gt;'
  );
});

test('renderJsonLd escaped < als \\u003c und bleibt valides JSON', () => {
  const html = renderJsonLd({ '@type': 'Dataset', name: 'Test </script><tag>' });
  assert.equal(html.includes('</script><tag>'), false);
  assert.ok(html.includes('\\u003c/script>\\u003ctag>'));
  const inner = html.match(/<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/)[1];
  assert.equal(JSON.parse(inner).name, 'Test </script><tag>');
});

test('Pre-Start-Gate: vor plan.start werden 0 Seiten freigegeben und leere Sitemap bleibt stabil', () => {
  const seiten = erzeugeSeitenModelle(erstelleFixtureRohdaten(), { heute: '2026-12-02' });
  const plan = {
    start: '2026-12-03',
    genel_pro_tag: 10,
    bereich_pro_tag: 10,
    rotation: ['podologie', 'physio', 'ergo', 'logo'],
    auffuellen: true,
  };

  const vorStart = waehleTagesfreigabe({ seiten, plan, freigegeben: {}, heute: '2026-12-02' });
  assert.equal(vorStart.neu.length, 0);
  assert.equal(vorStart.tagesbereich, null);
  assert.equal(vorStart.tagIndex, -1);

  const xmlTagA = baueSitemapXml({
    freigegebeneSeiten: [],
    freigegeben: {},
    heute: '2026-12-01',
    planStart: plan.start,
  });
  const xmlTagB = baueSitemapXml({
    freigegebeneSeiten: [],
    freigegeben: {},
    heute: '2026-12-02',
    planStart: plan.start,
  });
  assert.equal(xmlTagA, xmlTagB, 'Leere Sitemap darf ihr <lastmod> nicht täglich wechseln');
  assert.ok(xmlTagA.includes('<lastmod>2026-12-03</lastmod>'));

  // XML-Escaping in Sitemap prüfen
  const xmlEsc = baueSitemapXml({
    freigegebeneSeiten: [
      {
        slug: 'allgemein/a&b',
        url: '/daten/allgemein/a&b<c>.html',
        kategorie: 'genel',
        familie: 'vergleich',
        abgleich_am: '2026-12-03',
      },
    ],
    freigegeben: { 'allgemein/a&b': '2026-12-03' },
    heute: '2026-12-03',
    planStart: '2026-12-03',
  });
  assert.ok(xmlEsc.includes('a&amp;b&lt;c&gt;.html'));
});

test('Tagesauswahl: Rotation, Auffüllen, Priorität und Idempotenz am selben Tag', () => {
  const dummy = (kategorie, familie, nr) => ({
    slug: `${kategorie}/${familie}-${nr}`,
    url: `/daten/${kategorie}/${familie}-${nr}.html`,
    kategorie,
    familie,
    datenfamilie: 'test',
  });

  const seiten = [
    dummy('podologie', 'diagnosegruppe', 1),
    dummy('podologie', 'hpnr', 1),
    dummy('physio', 'diagnosegruppe', 1),
    dummy('physio', 'diagnosegruppe', 2),
    dummy('physio', 'lhb', 1),
    dummy('ergo', 'diagnosegruppe', 1),
    dummy('logo', 'diagnosegruppe', 1),
    dummy('genel', 'vergleich', 1),
  ];

  const plan = {
    start: '2026-12-03',
    genel_pro_tag: 2,
    bereich_pro_tag: 2,
    rotation: ['podologie', 'physio', 'ergo', 'logo'],
    auffuellen: true,
  };

  const freigegeben = {};
  const tag0 = waehleTagesfreigabe({ seiten, plan, freigegeben, heute: '2026-12-03' });
  assert.equal(tag0.tagesbereich, 'podologie');
  assert.equal(tag0.neu.length, 4);
  assert.deepEqual(
    tag0.neu.map(s => s.slug),
    ['genel/vergleich-1', 'podologie/diagnosegruppe-1', 'podologie/hpnr-1', 'physio/diagnosegruppe-1']
  );

  for (const s of tag0.neu) freigegeben[s.slug] = '2026-12-03';
  assert.equal(waehleTagesfreigabe({ seiten, plan, freigegeben, heute: '2026-12-03' }).neu.length, 0);

  const tag1 = waehleTagesfreigabe({ seiten, plan, freigegeben, heute: '2026-12-04' });
  assert.equal(tag1.tagesbereich, 'physio');
  assert.deepEqual(
    tag1.neu.map(s => s.slug),
    ['physio/diagnosegruppe-2', 'physio/lhb-1', 'ergo/diagnosegruppe-1', 'logo/diagnosegruppe-1']
  );

  assert.equal(waehleTagesfreigabe({ seiten, plan, freigegeben: {}, heute: '2026-12-05' }).tagesbereich, 'ergo');
  assert.equal(waehleTagesfreigabe({ seiten, plan, freigegeben: {}, heute: '2026-12-06' }).tagesbereich, 'logo');
  assert.equal(waehleTagesfreigabe({ seiten, plan, freigegeben: {}, heute: '2026-12-07' }).tagesbereich, 'podologie');

  const ohneAuffuellen = waehleTagesfreigabe({
    seiten,
    plan: { ...plan, auffuellen: false },
    freigegeben: {},
    heute: '2026-12-03',
  });
  assert.deepEqual(
    ohneAuffuellen.neu.map(s => s.slug),
    ['genel/vergleich-1', 'podologie/diagnosegruppe-1', 'podologie/hpnr-1']
  );
});

test('Erster Podologie-Tag: 5 priorisierte Positionen im ersten 10er-Block, 78210–78400 ausgeschlossen, 78510 erhalten, UI1/UI2 nur wenn freigegeben', () => {
  const roh = erstelleFixtureRohdaten();
  // Ergänze NF, QF damit 5 Podologie-Diagnosegruppen vorhanden sind (wie in Echt)
  roh.diagnosegruppen.gruppen.push(
    {
      bereich: 'podologie',
      code: 'NF',
      bezeichnung: 'Neuropathisches Fußsyndrom',
      leitsymptomatik: [{ buchstabe: 'a', text: 'Hyperkeratose' }],
      heilmittel_vorrangig: ['Podologische Komplexbehandlung'],
      heilmittel_ergaenzend: [],
      hoechstmenge_je_vo: 6,
      orientierende_behandlungsmenge: null,
      frequenzempfehlung: 'alle 4 bis 6 Wochen',
      besonderheiten: null,
      zeilen: '1-5',
    },
    {
      bereich: 'podologie',
      code: 'QF',
      bezeichnung: 'Querschnittsyndrom',
      leitsymptomatik: [{ buchstabe: 'a', text: 'Hyperkeratose' }],
      heilmittel_vorrangig: ['Podologische Komplexbehandlung'],
      heilmittel_ergaenzend: [],
      hoechstmenge_je_vo: 6,
      orientierende_behandlungsmenge: null,
      frequenzempfehlung: 'alle 4 bis 6 Wochen',
      besonderheiten: null,
      zeilen: '6-9',
    }
  );

  const seiten = erzeugeSeitenModelle(roh, { heute: '2026-12-03' });
  assert.equal(seiten.some(s => s.slug === 'podologie/positionsnummer-78210'), false, '78210 darf keine Einzelseite sein');
  assert.ok(seiten.some(s => s.slug === 'podologie/positionsnummer-78510'), '78510 muss erhalten bleiben');

  const plan = {
    start: '2026-12-03',
    genel_pro_tag: 0,
    bereich_pro_tag: 10,
    rotation: ['podologie', 'physio', 'ergo', 'logo'],
    auffuellen: false,
  };
  const tag0 = waehleTagesfreigabe({ seiten, plan, freigegeben: {}, heute: '2026-12-03' });
  const slugsTag0 = tag0.neu.map(s => s.slug);
  assert.equal(slugsTag0.length, 10);
  for (const prio of ['78610', '78620', '78530', '79933', '79934']) {
    assert.ok(
      slugsTag0.includes(`podologie/positionsnummer-${prio}`),
      `Priorisierte Position ${prio} muss im ersten 10er-Block Podologie erscheinen`
    );
  }

  // UI2 verweist auf 78610/78620/78530 nur wenn freigegeben
  const ui2 = seiten.find(s => s.slug === 'podologie/diagnosegruppe-ui2');
  const p78610 = seiten.find(s => s.slug === 'podologie/positionsnummer-78610');
  const p78620 = seiten.find(s => s.slug === 'podologie/positionsnummer-78620');
  const p78530 = seiten.find(s => s.slug === 'podologie/positionsnummer-78530');

  const htmlNurUi2 = renderSeite(ui2, { freigegebeneMap: new Map([[ui2.slug, ui2]]) });
  assert.equal(htmlNurUi2.includes(p78610.url), false);
  assert.equal(htmlNurUi2.includes(p78530.url), false);

  const htmlMitFreigabe = renderSeite(ui2, {
    freigegebeneMap: new Map([
      [ui2.slug, ui2],
      [p78610.slug, p78610],
      [p78620.slug, p78620],
      [p78530.slug, p78530],
    ]),
  });
  assert.ok(htmlMitFreigabe.includes(p78610.url));
  assert.ok(htmlMitFreigabe.includes(p78620.url));
  assert.ok(htmlMitFreigabe.includes(p78530.url));
});

test('Lexikalische Preisfenster: Schnittmenge schlägt offenes p.gueltig_bis (preise_autoupdate) und schließt deprecated aus', () => {
  const roh = erstelleFixtureRohdaten();
  roh.podologie = {
    PODOLOGIE_PREISFENSTER: [
      {
        gueltig_ab: '2026-07-01',
        gueltig_bis: '2027-06-30',
        positionen: [
          {
            hpnr: '78010',
            label: 'Podologische Behandlung (klein)',
            diagnosegruppen: ['DF'],
            preis: 36.1,
            zuzahlung: 3.61,
            dauer: '35',
            gueltig_ab: '2026-07-01',
            gueltig_bis: '9999-12-31', // bewusst offen wie nach preise_autoupdate
          },
        ],
      },
      {
        gueltig_ab: '2027-07-01',
        gueltig_bis: '9999-12-31',
        positionen: [
          {
            hpnr: '78010',
            label: 'Podologische Behandlung (klein)',
            diagnosegruppen: ['DF'],
            preis: 39.5,
            zuzahlung: 3.95,
            dauer: '35',
            gueltig_ab: '2027-07-01',
            gueltig_bis: '9999-12-31',
          },
          {
            hpnr: '78999',
            label: 'Abgekündigte Testposition',
            diagnosegruppen: ['DF'],
            preis: 12.0,
            zuzahlung: 1.2,
            dauer: '10',
            gueltig_ab: '2027-07-01',
            gueltig_bis: '9999-12-31',
            deprecated: true,
          },
        ],
      },
    ],
  };

  const seiten2026 = erzeugeSeitenModelle(roh, { heute: '2026-12-03' });
  const h2026 = renderSeite(seiten2026.find(s => s.slug === 'podologie/positionsnummer-78010'));
  assert.ok(h2026.includes('36,10 €'));
  assert.ok(h2026.includes('30.06.2027'));

  const seiten2027 = erzeugeSeitenModelle(roh, { heute: '2027-07-01' });
  const h2027 = renderSeite(seiten2027.find(s => s.slug === 'podologie/positionsnummer-78010'));
  assert.ok(h2027.includes('39,50 €'), 'Neues Preisfenster 2027 muss aktiv sein');
  assert.ok(h2027.includes('36,10 €'), 'Vorheriges Preisfenster 2026 muss als Historie erscheinen');

  const depSeite = seiten2027.find(s => s.slug === 'podologie/positionsnummer-78999');
  const hDep = renderSeite(depSeite);
  assert.ok(hDep.includes('Derzeit keine gültige Preisangabe hinterlegt.'));
  assert.equal(hDep.includes('12,00 €'), false);
  const df2027 = seiten2027.find(s => s.slug === 'podologie/diagnosegruppe-df');
  assert.equal(df2027.verwandt.includes('podologie/positionsnummer-78999'), false);
});

test('Direkte ICD-Alternativen (second_icds) sowie BfArM-ICD-2026-Titel via parseKodes und Fallback', async () => {
  assert.deepEqual(formatiereZweitcodes({ second_icd: 'G99.2', second_icds: ['G99.2', 'G55.2'] }), {
    text: 'G99.2 oder G55.2',
    hatZweitcode: true,
    hatOptional: false,
  });
  assert.deepEqual(formatiereZweitcodes({ second_icd: null, second_icds: [null, 'Z98.88'] }), {
    text: 'ohne Zweitcode oder Z98.88',
    hatZweitcode: true,
    hatOptional: true,
  });

  // 1. Ohne BfArM-Datei: KBV-Texte für M24.21 und T84.10 dürfen NIE als ICD-Titel erscheinen
  const rohOhneIcd = erstelleFixtureRohdaten();
  const seitenOhne = erzeugeSeitenModelle(rohOhneIcd, { heute: '2026-12-03' });
  const blankoOhne = renderSeite(
    seitenOhne.find(s => s.slug === 'allgemein/blankoverordnung-physiotherapie-schulter-icd')
  );
  assert.equal(blankoOhne.includes('Ellenbogen'), false, 'Fehlerhafter KBV-Titel für M24.21 darf nicht erscheinen');
  assert.equal(
    blankoOhne.includes('an Extremitätenknochen:'),
    false,
    'Abgeschnittener KBV-Titel für T84.10 darf nicht erscheinen'
  );
  assert.ok(blankoOhne.includes('M24.21: Der in der KBV-Diagnoseliste abgedruckte Text'));
  assert.ok(blankoOhne.includes('T84.10: Der Text ist in der KBV-Diagnoseliste unvollständig'));
  assert.ok(blankoOhne.includes('ohne Zweitcode oder Z98.88'));

  // 2. Mit BfArM-Fixture-Datei: selektiv über parseKodes geladen
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-icd-'));
  try {
    const icdPfad = join(tmp, 'icd10gm2026syst_kodes.txt');
    const zeilen = [
      '5;T;N;13;M20-M25;M24.21;M24.21;M2421;Krankheiten der Bänder: Schulterregion [Klavikula, Skapula, Akromioklavikular-, Schulter-, Sternoklavikulargelenk];;;;',
      '5;T;N;19;T80-T88;T84.10;T84.10;T8410;Mechanische Komplikation durch eine interne Osteosynthesevorrichtung an Extremitätenknochen: Mehrere Lokalisationen;;;;',
      '5;T;N;13;M70-M79;M75.1;M75.1;M751;Läsionen der Rotatorenmanschette;;;;',
    ].join('\r\n');
    writeFileSync(icdPfad, zeilen, 'utf8');

    const titel = await ladeIcd10TitelSelektiv(icdPfad, ['M24.21', 'T84.10']);
    assert.equal(
      titel['M24.21'],
      'Krankheiten der Bänder: Schulterregion [Klavikula, Skapula, Akromioklavikular-, Schulter-, Sternoklavikulargelenk]'
    );
    assert.equal(
      titel['T84.10'],
      'Mechanische Komplikation durch eine interne Osteosynthesevorrichtung an Extremitätenknochen: Mehrere Lokalisationen'
    );
    assert.equal('M75.1' in titel, false, 'Selektives Laden darf unangeforderte Codes nicht zurückgeben');

    const seitenMit = erzeugeSeitenModelle({ ...rohOhneIcd, icd10Titel: titel }, { heute: '2026-12-03' });
    const blankoMit = renderSeite(
      seitenMit.find(s => s.slug === 'allgemein/blankoverordnung-physiotherapie-schulter-icd')
    );
    assert.ok(blankoMit.includes('Krankheiten der Bänder: Schulterregion'));
    assert.ok(blankoMit.includes('Mehrere Lokalisationen'));
    assert.equal(blankoMit.includes('Ellenbogen'), false);

    // LHB M47.9- zeigt beide Zweitcodes
    const lhbWs = renderSeite(seitenMit.find(s => s.slug === 'physiotherapie/langfristiger-heilmittelbedarf'));
    assert.ok(lhbWs.includes('G99.2 oder G55.2'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Bremse: CRLF-Normalisierung, Manifest-Invariante, abgeleitete JSON-Änderung, Regelwerk-Hash und ICD-Blanko-Hash', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-daten-bremse-'));
  try {
    const quelleTxt = join(tmp, 'heilmittel-rl.txt');
    writeFileSync(quelleTxt, 'Zeile 1\r\nZeile 2\r\n', 'utf8');
    const hashLf = createHash('sha256').update('Zeile 1\nZeile 2\n', 'utf8').digest('hex');
    assert.equal(sha256Datei(quelleTxt), hashLf, 'CRLF und LF müssen denselben SHA-256 ergeben');

    const dgPfad = join(tmp, 'diagnosegruppen-geprueft.json');
    const dgDaten = {
      _meta: {
        abgleich_am: '2026-12-01',
        quellen_hashes: { 'heilmittel-rl.txt': hashLf },
      },
      gruppen: [],
    };
    writeFileSync(dgPfad, JSON.stringify(dgDaten), 'utf8');

    const katPfad = join(tmp, 'katalog.json');
    writeFileSync(katPfad, '{"lhb_bvb":{}}', 'utf8');

    const icdPfad = join(tmp, 'icd10.txt');
    writeFileSync(icdPfad, '5;T;N;13;M20-M25;M24.21;M24.21;M2421;Titel;;;;\n', 'utf8');

    const regelPfad = join(tmp, 'regelwerk-meta.json');
    writeFileSync(regelPfad, '{"zuzahlung":{"satz_prozent":10}}\n', 'utf8');

    const pfade = {
      diagnosegruppen: dgPfad,
      katalog: katPfad,
      icd10: icdPfad,
      regelwerk: regelPfad,
    };

    // Erstlauf setzt Ausgangs-Hashes für Manifest, JSON, Katalog, ICD und Regelwerk
    const lauf1 = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: { diagnosegruppen: dgDaten },
      pfade,
      gespeicherteHashes: {},
    });
    assert.equal(lauf1.gestoppteFamilien.size, 0);
    assert.ok(lauf1.neueHashes.diagnosegruppen);
    assert.equal(lauf1.neueHashes['heilmittel-rl.txt'], hashLf);
    assert.ok(lauf1.neueHashes.icd10);
    assert.ok(lauf1.neueHashes.regelwerk);

    // 1. Direkte Änderung an abgeleiteter JSON -> diagnosegruppen stoppt (auch bei unveränderter Quelle!)
    const dgManipuliert = { ...dgDaten, gruppen: [{ code: 'WS' }] };
    writeFileSync(dgPfad, JSON.stringify(dgManipuliert), 'utf8');
    const stopJson = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: { diagnosegruppen: dgManipuliert },
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopJson.gestoppteFamilien.has('diagnosegruppen'));
    assert.equal(stopJson.gestoppteFamilien.has('katalog'), false);

    // Zurücksetzen
    writeFileSync(dgPfad, JSON.stringify(dgDaten), 'utf8');

    // 2. Änderung an geprüfter Quelle ohne neues pruefen.mjs -> Manifest-Fehler, nicht einfach übergehbar
    writeFileSync(quelleTxt, 'Geänderter Text V2\n', 'utf8');
    const stopManifest = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: { diagnosegruppen: dgDaten },
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopManifest.gestoppteFamilien.has('diagnosegruppen'));
    assert.ok(stopManifest.manifestFehler.has('diagnosegruppen'));
    assert.equal(stopManifest.aktuelleHashes['heilmittel-rl.txt'], hashLf, 'Ungeprüfter Hash darf nicht bestätigt werden');

    // 3. Nach erneutem pruefen.mjs (Manifest passt wieder zur Platte): stoppt noch bis Bestätigung, dann bestätigbar
    const hashV2 = sha256Datei(quelleTxt);
    const dgNeu = { _meta: { abgleich_am: '2026-12-02', quellen_hashes: { 'heilmittel-rl.txt': hashV2 } }, gruppen: [] };
    writeFileSync(dgPfad, JSON.stringify(dgNeu), 'utf8');
    const stopNachPruefen = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: { diagnosegruppen: dgNeu },
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopNachPruefen.gestoppteFamilien.has('diagnosegruppen'));
    assert.equal(stopNachPruefen.manifestFehler.size, 0);
    assert.equal(stopNachPruefen.aktuelleHashes['heilmittel-rl.txt'], hashV2);

    // 4. ICD-Datei ändern -> stoppt NUR blanko, NICHT katalog
    writeFileSync(icdPfad, '5;T;N;13;M20-M25;M24.21;M24.21;M2421;Neuer Titel;;;;\n', 'utf8');
    const stopIcd = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: { diagnosegruppen: dgNeu },
      pfade,
      gespeicherteHashes: stopNachPruefen.aktuelleHashes,
    });
    assert.ok(stopIcd.gestoppteFamilien.has('blanko'));
    assert.equal(stopIcd.gestoppteFamilien.has('katalog'), false);

    // 5. Regelwerk ändern -> stoppt betroffene Familien
    writeFileSync(regelPfad, '{"zuzahlung":{"satz_prozent":12}}\n', 'utf8');
    const stopRegel = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: { diagnosegruppen: dgNeu },
      pfade,
      gespeicherteHashes: stopNachPruefen.aktuelleHashes,
    });
    assert.ok(stopRegel.gestoppteFamilien.has('diagnosegruppen'));
    assert.ok(stopRegel.gestoppteFamilien.has('hpnr_podologie'));
    assert.ok(stopRegel.gestoppteFamilien.has('hpnr_physio'));
    assert.ok(stopRegel.gestoppteFamilien.has('hpnr_logo'));
    assert.ok(stopRegel.gestoppteFamilien.has('schluessel'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Render: alle Seitenfamilien erfüllen rechtliche Pflichten, Preise, Zuzahlung, Dauer, ICD-Trennung und CTA-Regeln', () => {
  const rohdaten = erstelleFixtureRohdaten();
  const seiten = erzeugeSeitenModelle(rohdaten, { heute: '2026-12-03' });
  const alleMap = new Map(seiten.map(s => [s.slug, s]));

  const familien = new Set(seiten.map(s => s.familie));
  assert.deepEqual(
    [...familien].sort(),
    [
      'blanko',
      'blanko_ergo',
      'diagnosegruppe',
      'fristen',
      'hpnr',
      'korrekturverfahren',
      'leistungsbeschreibung',
      'lhb',
      'massnahme',
      'nicht_verordnungsfaehig',
      'schluessel',
      'telemedizin',
      'vergleich',
      'vo_aenderung',
    ]
  );

  for (const s of seiten) {
    const html = renderSeite(s, { freigegebeneMap: alleMap });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: s.familie === 'hpnr',
      istIcdSeite: Boolean(s.icd_block),
      ctaTyp: s.kategorie === 'ergo' || s.kategorie === 'logo' ? 'sanft' : 'voll',
    });
  }

  // DF voller Titel + "bis zu 6"
  const dfHtml = renderSeite(seiten.find(s => s.slug === 'podologie/diagnosegruppe-df'), { freigegebeneMap: alleMap });
  assert.ok(dfHtml.includes('Diabetisches Fußsyndrom – diabetische Neuropathie mit oder ohne Angiopathie – im Stadium Wagner 0'));
  assert.ok(dfHtml.includes('bis zu 6'));

  // EX Freitext orientierende Menge ohne doppeltes "Einheiten"
  const exHtml = renderSeite(seiten.find(s => s.slug === 'physiotherapie/diagnosegruppe-ex'), { freigegebeneMap: alleMap });
  assert.equal(exHtml.includes('Lebensjahres Einheiten'), false);
  assert.equal(exHtml.includes('Lebensjahres Behandlungseinheiten'), false);

  // UI1 / UI2 Hinweise
  const ui1Html = renderSeite(seiten.find(s => s.slug === 'podologie/diagnosegruppe-ui1'), { freigegebeneMap: alleMap });
  assert.ok(ui1Html.includes('Maßgeblich ist der ICD-Schlüssel L60.0'));
  assert.ok(ui1Html.includes('Eine Verordnung gilt für einen Zehennagel (HeilM-RL § 28 Abs. 1)'));
  assert.ok(ui1Html.includes('bis zu 8'));

  // Höchstmengen-Vergleich
  const vergHtml = renderSeite(
    seiten.find(s => s.slug === 'allgemein/hoechstmengen-heilmittel-diagnosegruppen'),
    { freigegebeneMap: alleMap }
  );
  assert.ok(vergHtml.includes('aus vier Heilmittelbereichen'));
  assert.ok(vergHtml.includes('Periphere Nervenläsionen / Muskelerkrankungen'));
  assert.ok(vergHtml.includes('HeilM-RL § 7 Abs. 4, SGB V § 32 Abs. 1b'));
  assert.ok(vergHtml.includes('HeilM-RL § 7 Abs. 6 und 7'));

  // Podologie 78010: Zuzahlungstext, Historie, Quellenzeile
  const p78010Html = renderSeite(seiten.find(s => s.slug === 'podologie/positionsnummer-78010'), { freigegebeneMap: alleMap });
  assert.ok(p78010Html.includes('36,10 €'));
  assert.ok(p78010Html.includes('35,16 €'));
  assert.ok(p78010Html.includes('für Versicherte, die das 18. Lebensjahr vollendet haben'));
  assert.ok(p78010Html.includes('10 % des Preises je Einheit (Anlage 2, nachrichtlich)'));
  assert.ok(p78010Html.includes('Dazu kommt einmal je Verordnung, nicht je Position, die Pauschale: 10 € bei erster Behandlung bis 31.12.2026, 15 € bei erster Behandlung ab 01.01.2027.'));
  assert.ok(p78010Html.includes('Vertrag § 8 Abs. 3'));
  assert.ok(p78010Html.includes('§ 3 Preisvereinbarung ab dem 01.07.2026 (Historie: § 2, ab 01.07.2025)'));

  // 78610: bisherige Positionen Tabelle + exakter Satz, keine verbotenen Formulierungen
  const p78610Html = renderSeite(seiten.find(s => s.slug === 'podologie/positionsnummer-78610'), { freigegebeneMap: alleMap });
  assert.ok(p78610Html.includes('Bisherige Positionen (Verordnungen bis 30.09.2025)'));
  assert.ok(p78610Html.includes('78210'));
  assert.ok(p78610Html.includes('Position der Nagelspangenbehandlung nach bisherigem Recht (§ 3a Vertrag, Anlage 1b).'));
  assert.ok(p78610Html.includes('zweimal je Tag abgegeben'));
  assert.equal(p78610Html.includes('ersetzt durch'), false);
  assert.equal(p78610Html.includes('Ersetzt alle alten'), false);
  assert.equal(p78610Html.includes('ungültig ab 01.10.2025'), false);

  // 78620: Zeitaufschlag +15 Minuten
  const p78620Html = renderSeite(seiten.find(s => s.slug === 'podologie/positionsnummer-78620'), { freigegebeneMap: alleMap });
  assert.ok(p78620Html.includes('Zeitaufschlag'));
  assert.ok(p78620Html.includes('+15 Minuten'));
  assert.ok(p78620Html.includes('Anlage 1c V.1'));

  // 78530: keine Zuzahlung impliziert
  const p78530Html = renderSeite(seiten.find(s => s.slug === 'podologie/positionsnummer-78530'), { freigegebeneMap: alleMap });
  assert.ok(p78530Html.includes('keine Zuzahlung'));
  assert.equal(p78530Html.includes('10 €'), false, '78530 darf keine 10 € Zuzahlung implizieren');
  assert.equal(p78530Html.includes('10 %'), false, '78530 darf keine 10 % Zuzahlung implizieren');

  // 79933 & 79934: Hausbesuch-Hinweis
  for (const hb of ['79933', '79934']) {
    const hbHtml = renderSeite(seiten.find(s => s.slug === `podologie/positionsnummer-${hb}`), { freigegebeneMap: alleMap });
    assert.ok(hbHtml.includes('Hausbesuch: Ja'));
    assert.ok(hbHtml.includes('Anlage 3 lit. c'));
  }

  // Physio-HPNR: dynamische resolvePositionsnummer + exakte Fachquelle
  const physioHtml = renderSeite(seiten.find(s => s.slug === 'physiotherapie/positionsnummer-20501'), { freigegebeneMap: alleMap });
  assert.ok(physioHtml.includes('29,63 €'));
  assert.ok(physioHtml.includes('X0501 (Präfix 2 = Physiotherapeut, 1 = Masseur, 6 = Krankenhaus, 8 = Kurort)'));
  assert.ok(physioHtml.includes('Lesefassung gültig ab 01.01.2026, Abschnitt A (Vergütungsliste für Behandlungen ab 01.01.2026)'));
  assert.ok(physioHtml.includes('Regelleistungszeit'));

  // Logo-HPNR: Preis, Zuzahlung, Fachquelle, sanfter CTA, aber KEIN Physio-Befreiungstext und KEIN Platzhalter-Code
  const logoModell = seiten.find(s => s.slug === 'logopaedie/positionsnummer-33102');
  assert.ok(logoModell, 'Logo-Positionsseite 33102 muss erzeugt werden');
  assert.equal(logoModell.datenfamilie, 'hpnr_logo');
  const logoHtml = renderSeite(logoModell, { freigegebeneMap: alleMap });
  assert.ok(logoHtml.includes('57,06 €'));
  assert.ok(logoHtml.includes('5,71 €'));
  assert.ok(logoHtml.includes('Anlage 2: Vergütungsvereinbarung i. d. F. vom 12.02.2026, Abschnitt 6 (Vergütungsliste ab dem 01.07.2026)'));
  assert.ok(logoHtml.includes('Praxura für Logopädie ist in Vorbereitung.'));
  assert.equal(logoHtml.includes('Status auf der Verordnung'), false, 'Logo-Seite darf keinen Physio-Befreiungstext enthalten');
  assert.equal(logoHtml.includes('Vertrag § 8 Abs. 2'), false, 'Logo-Seite darf keinen Physio-Befreiungsparagraphen enthalten');
  assert.equal(logoHtml.includes('Platzhalter-Code'), false, 'Logo-Seite darf keinen Physio-Platzhalter-Code enthalten');

  // LHB & Blanko dürfen generated_at_utc NICHT als abgleich_am ausgeben
  const lhbWsHtml = renderSeite(seiten.find(s => s.slug === 'physiotherapie/langfristiger-heilmittelbedarf'));
  assert.equal(lhbWsHtml.includes('Zuletzt mit der Quelle abgeglichen am 13.11.2026'), false);
  assert.equal(lhbWsHtml.includes('"dateModified": "2026-11-13"'), false);

  // Preis außerhalb gültigen Zeitfensters -> Standardtext
  const vorGueltigkeit = erzeugeSeitenModelle(rohdaten, { heute: '2024-01-01' });
  const ohnePreisHtml = renderSeite(vorGueltigkeit.find(s => s.slug === 'podologie/positionsnummer-78010'));
  assert.ok(ohnePreisHtml.includes('Derzeit keine gültige Preisangabe hinterlegt.'));
  assert.equal(ohnePreisHtml.includes('36,10 €'), false);

  // Hubs erfüllen alle Pflichten
  const gesamtHubHtml = renderGesamtHub(seiten);
  pruefeHtmlPflichten(gesamtHubHtml, { erwartetUrl: '/daten/index.html', ctaTyp: 'voll' });
  assert.ok(gesamtHubHtml.includes('Praxura für Heilmittelpraxen'));
  const ergoHubHtml = renderBereichsHub('ergo', seiten);
  pruefeHtmlPflichten(ergoHubHtml, { erwartetUrl: '/daten/ergotherapie/index.html', ctaTyp: 'sanft' });
});

test('End-to-End: Manifest-Bremse, --quellen-bestaetigen, fehlende Quelldateien und Bewahrung veröffentlichter Seiten/Sitemap/Links/Hubs', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-daten-e2e-'));
  try {
    const datenDir = join(tmp, 'daten');
    mkdirSync(datenDir, { recursive: true });
    writeFileSync(join(datenDir, 'daten.css'), '/* test css */', 'utf8');

    const rlPfad = join(tmp, 'heilmittel-rl.txt');
    writeFileSync(rlPfad, 'HeilM-RL Originaltext\r\n', 'utf8');
    const rlHash = sha256Datei(rlPfad);

    const roh = erstelleFixtureRohdaten();
    roh.diagnosegruppen._meta.quellen_hashes = { 'heilmittel-rl.txt': rlHash };

    const dgPfad = join(tmp, 'diagnosegruppen-geprueft.json');
    const katPfad = join(tmp, 'heilmittel-catalog.json');
    const podoPfad = join(tmp, 'podologie_positions.mjs');
    const physioPfad = join(tmp, 'physio_positions.mjs');
    const logoPfad = join(tmp, 'logo_positions.mjs');
    const ergoPfad = join(tmp, 'ergo_positions.mjs');
    const anlage3Pfad = join(tmp, 'anlage3_v22.mjs');
    const massnahmenPfad = join(tmp, 'heilmrl-massnahmen.json');
    const heilmrlAllgemeinPfad = join(tmp, 'heilmrl-allgemein.json');
    const telePfad = join(tmp, 'telemedizin.json');
    const blankoErgoPfad = join(tmp, 'blanko-ergo.json');
    const fristenPfad = join(tmp, 'fristen.json');
    const leistungsbeschreibungPfad = join(tmp, 'leistungsbeschreibung.json');
    const korrekturverfahrenPfad = join(tmp, 'korrekturverfahren.json');
    const regelPfad = join(tmp, 'regelwerk-meta.json');
    const icdPfad = join(tmp, 'icd10gm2026syst_kodes.txt');

    writeFileSync(dgPfad, JSON.stringify(roh.diagnosegruppen), 'utf8');
    writeFileSync(katPfad, JSON.stringify(roh.katalog), 'utf8');
    writeFileSync(
      podoPfad,
      `export const PREISSTAND = '01-07-26';\n` +
        `export const PODOLOGIE_POSITIONS_2025 = ${JSON.stringify(roh.podologie.PODOLOGIE_POSITIONS_2025)};\n` +
        `export const PODOLOGIE_POSITIONS_2026 = ${JSON.stringify(roh.podologie.PODOLOGIE_POSITIONS_2026)};\n`,
      'utf8'
    );
    writeFileSync(
      physioPfad,
      `export const PREISSTAND = '01-01-26';\n` +
        `export function resolvePositionsnummer(t, c='22') { const m={'21':'1','22':'2','27':'6','28':'8'}; return /^X\\d{4}$/.test(t) ? m[c]+t.slice(1) : t; }\n` +
        `export const PHYSIO_PREISFENSTER = ${JSON.stringify(roh.physio.PHYSIO_PREISFENSTER)};\n`,
      'utf8'
    );
    writeFileSync(
      logoPfad,
      `export const LOGO_PREISSTAND = '01-07-26';\n` +
        `export const LOGO_PREISFENSTER = ${JSON.stringify(roh.logo.LOGO_PREISFENSTER)};\n`,
      'utf8'
    );
    writeFileSync(ergoPfad, `export const ERGO_PREISSTAND = '01-07-26';
export const ERGO_PREISFENSTER = ${JSON.stringify(roh.ergo.ERGO_PREISFENSTER)};
`, 'utf8');
    writeFileSync(
      anlage3Pfad,
      `export const VERORDNUNGSART_HEILMITTEL = ${JSON.stringify(roh.anlage3.VERORDNUNGSART_HEILMITTEL)};\n` +
        `export const ABRECHNUNGSCODE = ${JSON.stringify(roh.anlage3.ABRECHNUNGSCODE)};\n`,
      'utf8'
    );
    writeFileSync(massnahmenPfad, JSON.stringify(roh.massnahmen), 'utf8');
    writeFileSync(heilmrlAllgemeinPfad, JSON.stringify(roh.heilmrlAllgemein), 'utf8');
    writeFileSync(telePfad, JSON.stringify(roh.telemedizin), 'utf8');
    writeFileSync(blankoErgoPfad, JSON.stringify(roh.blankoErgo), 'utf8');
    writeFileSync(fristenPfad, JSON.stringify(roh.fristen), 'utf8');
    writeFileSync(leistungsbeschreibungPfad, JSON.stringify(roh.leistungsbeschreibung), 'utf8');
    writeFileSync(korrekturverfahrenPfad, JSON.stringify(roh.korrekturverfahren), 'utf8');
    writeFileSync(
      regelPfad,
      readFileSync(standardQuellenPfade().regelwerk, 'utf8'),
      'utf8'
    );
    writeFileSync(
      icdPfad,
      '5;T;N;13;M20-M25;M24.21;M24.21;M2421;Krankheiten der Bänder: Schulterregion;;;;\n' +
        '5;T;N;19;T80-T88;T84.10;T84.10;T8410;Mechanische Komplikation: Mehrere Lokalisationen;;;;\n',
      'utf8'
    );

    const planPfad = join(tmp, 'plan.json');
    const freigabePfad = join(tmp, 'freigabe.json');
    const sitemapPfad = join(tmp, 'sitemap-daten.xml');
    const laufPfad = join(tmp, '_lauf.json');

    writeFileSync(
      planPfad,
      JSON.stringify({
        start: '2026-12-03',
        genel_pro_tag: 2,
        bereich_pro_tag: 8,
        rotation: ['podologie', 'physio', 'ergo', 'logo'],
        auffuellen: true,
      }),
      'utf8'
    );
    writeFileSync(freigabePfad, JSON.stringify({ freigegeben: {} }), 'utf8');

    const gemeinsameOpts = {
      rootDir: tmp,
      pfade: {
        diagnosegruppen: dgPfad,
        katalog: katPfad,
        podologie: podoPfad,
        physio: physioPfad,
        logo: logoPfad,
        ergo: ergoPfad,
        anlage3: anlage3Pfad,
        massnahmen: massnahmenPfad,
        heilmrlAllgemein: heilmrlAllgemeinPfad,
        telemedizin: telePfad,
        blankoErgo: blankoErgoPfad,
        fristen: fristenPfad,
        leistungsbeschreibung: leistungsbeschreibungPfad,
        korrekturverfahren: korrekturverfahrenPfad,
        regelwerk: regelPfad,
        icd10: icdPfad,
      },
      planPfad,
      freigabePfad,
      datenDir,
      sitemapPfad,
      laufPfad,
    };

    // 1. Pre-Start-Lauf gibt 0 Seiten frei
    const vorStart = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-02', dry: true });
    assert.equal(vorStart.lauf.neu.length, 0);

    // 2. Erster echter Lauf (Tag 0: 2 genel + 8 podo -> inkl. DF, UI1, UI2, 78610, 78620, 78530, 79933, 79934)
    const lauf1 = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-03' });
    assert.equal(lauf1.lauf.neu.length, 10);
    assert.equal(lauf1.lauf.gestoppt.length, 0);
    assert.ok(existsSync(join(datenDir, 'daten.css')));
    const dfHtmlPfad = join(datenDir, 'podologie', 'diagnosegruppe-df.html');
    assert.ok(existsSync(dfHtmlPfad));
    const dfHtmlUrsprung = readFileSync(dfHtmlPfad, 'utf8');
    const sitemapTag1 = readFileSync(sitemapPfad, 'utf8');
    assert.ok(sitemapTag1.includes('<loc>https://praxura.de/daten/podologie/diagnosegruppe-df.html</loc><lastmod>2026-12-01</lastmod>'));

    // 3. Idempotenz am selben Tag
    const lauf1b = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-03' });
    assert.equal(lauf1b.lauf.neu.length, 0);

    // 4. Ungeprüfte Änderung an HeilM-RL-Quelle -> diagnosegruppen gestoppt, bereits freigegebene DF-Datei UNVERÄNDERT
    writeFileSync(rlPfad, 'HeilM-RL ungeprüft geändert\n', 'utf8');
    const dgManip = JSON.parse(readFileSync(dgPfad, 'utf8'));
    dgManip.gruppen[0].hoechstmenge_je_vo = 99;
    writeFileSync(dgPfad, JSON.stringify(dgManip), 'utf8');

    const laufStop = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-04' });
    assert.ok(laufStop.lauf.gestoppt.some(m => m.includes('gestoppt: diagnosegruppen')));
    assert.equal(readFileSync(dfHtmlPfad, 'utf8'), dfHtmlUrsprung, 'Gestoppte Familie darf veröffentlichte HTML-Datei nicht überschreiben');

    // --quellen-bestaetigen darf Manifest-Mismatch NICHT freigeben!
    const bestaetigVersuch = await fuehreLaufAus({
      ...gemeinsameOpts,
      heute: '2026-12-04',
      quellenBestaetigen: true,
    });
    assert.ok(bestaetigVersuch.lauf.gestoppt.some(m => m.includes('gestoppt: diagnosegruppen')));
    const laufImmerNochStop = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-05', dry: true });
    assert.ok(laufImmerNochStop.lauf.gestoppt.some(m => m.includes('gestoppt: diagnosegruppen')));

    // 5. Fehlende Quelldatei (diagnosegruppen-geprueft.json gelöscht UND physio_positions.js gelöscht):
    //    betroffene Familien stoppen, bereits freigegebene HTML-Dateien, Sitemap-Daten, verwandte Links und Hubs bleiben erhalten!
    rmSync(dgPfad);
    rmSync(physioPfad);

    const laufFehlt = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-05' });
    assert.ok(laufFehlt.lauf.gestoppt.some(m => m.includes('gestoppt: diagnosegruppen')));
    assert.ok(laufFehlt.lauf.gestoppt.some(m => m.includes('gestoppt: hpnr_physio')));
    assert.ok(laufFehlt.lauf.gestoppt.some(m => m.includes('gestoppt: telemedizin')));
    assert.equal(laufFehlt.lauf.gestoppt.some(m => m.includes('gestoppt: hpnr_podologie')), false);

    // DF-HTML bleibt erhalten
    assert.ok(existsSync(dfHtmlPfad), 'Veröffentlichte DF-Seite darf bei fehlender Quelldatei nicht gelöscht werden');
    assert.equal(readFileSync(dfHtmlPfad, 'utf8'), dfHtmlUrsprung);

    // Sitemap behält DF mit originalem lastmod 2026-12-01
    const sitemapFehlt = readFileSync(sitemapPfad, 'utf8');
    assert.ok(
      sitemapFehlt.includes('<loc>https://praxura.de/daten/podologie/diagnosegruppe-df.html</loc><lastmod>2026-12-01</lastmod>'),
      'Sitemap muss bestehende Seiten samt lastmod bewahren'
    );

    // Hub listet DF weiterhin auf
    const podoHub = readFileSync(join(datenDir, 'podologie', 'index.html'), 'utf8');
    assert.ok(podoHub.includes('/daten/podologie/diagnosegruppe-df.html'), 'Bereichs-Hub muss bewahrte Seite auflisten');

    // Aktive Podologie-HPNR (79933) verlinkt weiterhin auf die bewahrte DF-Seite
    const hbHtml = readFileSync(join(datenDir, 'podologie', 'positionsnummer-79933.html'), 'utf8');
    assert.ok(hbHtml.includes('/daten/podologie/diagnosegruppe-df.html'), 'Verwandte Links müssen bewahrte Seite behalten');

    // Eine vorhandene, aber unlesbare Quelle darf weder freigegeben werden noch den Lauf abbrechen.
    writeFileSync(dgPfad, '{', 'utf8');
    const laufDefekt = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-06' });
    assert.ok(laufDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: diagnosegruppen')));
    assert.equal(readFileSync(dfHtmlPfad, 'utf8'), dfHtmlUrsprung);

    // Eine syntaktisch gültige, aber nicht bestätigte Änderung erreicht den Renderer nicht.
    const regelwerk = JSON.parse(readFileSync(regelPfad, 'utf8'));
    regelwerk.podologie_ui_hinweise.verwandte_positionen = '78610';
    writeFileSync(regelPfad, JSON.stringify(regelwerk), 'utf8');
    const laufRegelDefekt = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-06' });
    assert.ok(laufRegelDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: hpnr_podologie')));
    assert.ok(laufRegelDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: hpnr_logo')));
    assert.ok(laufRegelDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: blanko')));
    assert.ok(laufRegelDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: schluessel')));
    assert.ok(laufRegelDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: massnahme')));
    assert.ok(laufRegelDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: heilmrl_allgemein')));
    assert.ok(laufRegelDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: telemedizin')));
    assert.ok(laufRegelDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: blanko_ergo')));
    assert.ok(laufRegelDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: fristen')));
    assert.ok(laufRegelDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: leistungsbeschreibung')));
    assert.ok(laufRegelDefekt.lauf.gestoppt.some(m => m.includes('gestoppt: korrekturverfahren')));
    assert.equal(readFileSync(dfHtmlPfad, 'utf8'), dfHtmlUrsprung);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Fehlende diagnosegruppen-geprueft.json im Erstlauf wirft keinen Fehler und erlaubt andere Familien', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-daten-ohne-dg-'));
  try {
    const roh = erstelleFixtureRohdaten();
    const katPfad = join(tmp, 'katalog.json');
    const regelPfad = join(tmp, 'regelwerk-meta.json');
    writeFileSync(katPfad, JSON.stringify(roh.katalog), 'utf8');
    writeFileSync(regelPfad, readFileSync(standardQuellenPfade().regelwerk, 'utf8'), 'utf8');

    const { seiten } = await ladeAlleSeiten({
      rootDir: tmp,
      heute: '2026-12-03',
      pfade: {
        diagnosegruppen: join(tmp, 'nicht-vorhanden.json'),
        katalog: katPfad,
        podologie: join(tmp, 'nicht-vorhanden-podo.js'),
        physio: join(tmp, 'nicht-vorhanden-physio.js'),
        logo: join(tmp, 'nicht-vorhanden-logo.js'),
        massnahmen: join(tmp, 'nicht-vorhanden-massnahmen.json'),
        heilmrlAllgemein: join(tmp, 'nicht-vorhanden-heilmrl-allgemein.json'),
        telemedizin: join(tmp, 'nicht-vorhanden-telemedizin.json'),
        blankoErgo: join(tmp, 'nicht-vorhanden-blanko-ergo.json'),
        regelwerk: regelPfad,
        icd10: join(tmp, 'nicht-vorhanden-icd.txt'),
      },
    });
    assert.ok(seiten.some(s => s.familie === 'lhb'));
    assert.ok(seiten.some(s => s.familie === 'blanko'));
    assert.equal(seiten.some(s => s.familie === 'diagnosegruppe'), false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Smoke-Test: prüft ALLE echten Repo-Seiten und alle 6 Hubs ohne Auslassung', async (t) => {
  const pfade = standardQuellenPfade();
  if (!existsSync(pfade.diagnosegruppen)) {
    t.skip('tools/daten-seiten/daten/diagnosegruppen-geprueft.json fehlt noch');
    return;
  }

  const { seiten } = await ladeAlleSeiten({ heute: '2026-12-03' });
  assert.ok(seiten.length > 100, `Erwartet >100 echte Seiten, erhalten: ${seiten.length}`);
  const map = new Map(seiten.map(s => [s.slug, s]));

  // Alte Nagelspangen-Codes sind keine Einzelseiten, 78510 bleibt
  for (const alt of ['78210', '78220', '78230', '78300', '78400']) {
    assert.equal(map.has(`podologie/positionsnummer-${alt}`), false, `Alte Position ${alt} darf keine Einzelseite haben`);
  }
  assert.ok(map.has('podologie/positionsnummer-78510'), '78510 muss als Einzelseite bestehen bleiben');

  // Ergo-HPNR: Preis, Zuzahlung, Fachquelle; Schienen ohne Festpreis (X4405/X4406) bekommen keine Seite
  const ergoModell = seiten.find(s => s.slug === 'ergotherapie/positionsnummer-54102');
  assert.ok(ergoModell, 'Ergo-Positionsseite 54102 muss erzeugt werden');
  assert.equal(ergoModell.datenfamilie, 'hpnr_ergo');
  const ergoHtml = renderSeite(ergoModell, { freigegebeneMap: map });
  assert.ok(ergoHtml.includes('59,27 €'));
  assert.ok(ergoHtml.includes('5,93 €'));
  assert.ok(ergoHtml.includes('Abschnitt A (Vergütungsliste ab dem 01.07.2026)'));
  assert.equal(ergoHtml.includes('Platzhalter-Code'), false, 'Ergo-Seite darf keinen Physio-Platzhalter-Code enthalten');
  assert.equal(seiten.some(s => s.slug === 'ergotherapie/positionsnummer-54405'), false, 'Schiene ohne Festpreis darf keine Seite bekommen');
  assert.equal(seiten.filter(s => s.datenfamilie === 'hpnr_ergo').length, 38);

  // JEDE einzelne echte Seite prüfen (kein .slice!)
  for (const s of seiten) {
    const html = renderSeite(s, { freigegebeneMap: map });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: s.familie === 'hpnr',
      istIcdSeite: Boolean(s.icd_block),
      ctaTyp: s.kategorie === 'ergo' || s.kategorie === 'logo' ? 'sanft' : 'voll',
    });
    assert.equal(html.includes('Lebensjahres Einheiten'), false, `Doppelte Einheit auf ${s.slug}`);
    assert.equal(html.includes('Erkrankungen Einheiten'), false, `Doppelte Einheit auf ${s.slug}`);
  }

  // Alle 6 Hubs prüfen (Gesamt-Hub + 5 Bereichs-Hubs)
  pruefeHtmlPflichten(renderGesamtHub(seiten), { erwartetUrl: '/daten/index.html', ctaTyp: 'voll' });
  for (const key of BEREICH_REIHENFOLGE) {
    const ordner =
      key === 'podologie'
        ? 'podologie'
        : key === 'physio'
          ? 'physiotherapie'
          : key === 'ergo'
            ? 'ergotherapie'
            : key === 'logo'
              ? 'logopaedie'
              : 'allgemein';
    pruefeHtmlPflichten(renderBereichsHub(key, seiten), {
      erwartetUrl: `/daten/${ordner}/index.html`,
      ctaTyp: key === 'ergo' || key === 'logo' ? 'sanft' : 'voll',
    });
  }

  // Stichproben der fachlichen Anforderungen auf echten Daten
  const blankoHtml = renderSeite(map.get('allgemein/blankoverordnung-physiotherapie-schulter-icd'), {
    freigegebeneMap: map,
  });
  assert.ok(blankoHtml.includes('65 Einträge'));
  assert.ok(blankoHtml.includes('Stellt die Ärztin oder der Arzt bei einer dieser Diagnosen eine Blankoverordnung aus, bestimmen'));
  assert.ok(blankoHtml.includes('ohne Zweitcode oder Z98.88'));
  assert.equal(blankoHtml.includes('Ellenbogen'), false);

  const lhbWsHtml = renderSeite(map.get('physiotherapie/langfristiger-heilmittelbedarf'), {
    freigegebeneMap: map,
  });
  assert.ok(lhbWsHtml.includes('G99.2 oder G55.2'));

  const p78610Html = renderSeite(map.get('podologie/positionsnummer-78610'), { freigegebeneMap: map });
  assert.ok(p78610Html.includes('Bisherige Positionen (Verordnungen bis 30.09.2025)'));
  assert.ok(p78610Html.includes('zweimal je Tag abgegeben'));
  assert.equal(p78610Html.includes('ersetzt durch'), false);
  assert.equal(p78610Html.includes('ungültig ab 01.10.2025'), false);

  const p78530Html = renderSeite(map.get('podologie/positionsnummer-78530'), { freigegebeneMap: map });
  assert.ok(p78530Html.includes('keine Zuzahlung'));
  assert.equal(p78530Html.includes('10 €'), false);

  const p33102Html = renderSeite(map.get('logopaedie/positionsnummer-33102'), { freigegebeneMap: map });
  assert.ok(p33102Html.includes('57,06 €'));
  assert.ok(p33102Html.includes('5,71 €'));
  assert.equal(p33102Html.includes('Status auf der Verordnung'), false);
  assert.equal(p33102Html.includes('Platzhalter-Code'), false);

  const p33302Html = renderSeite(map.get('logopaedie/positionsnummer-33302'), { freigegebeneMap: map });
  assert.ok(p33302Html.includes('6,72 €'));
  assert.ok(p33302Html.includes('keine Zuzahlung'));
});

test('Schlüssel-Familie: >= 10 Seiten, exakter Import aus anlage3_v22.js, nur Heilmittel bei Abrechnungscode, Pflichten & Hub-Link', async () => {
  const { seiten } = await ladeAlleSeiten({ heute: '2026-12-03' });
  const schluesselSeiten = seiten.filter(s => s.familie === 'schluessel');
  assert.ok(schluesselSeiten.length >= 10, `Erwartet >= 10 Schlüssel-Seiten, erhalten: ${schluesselSeiten.length}`);
  assert.equal(schluesselSeiten.length, SCHLUESSEL_KAPITEL.length);

  const alleMap = new Map(seiten.map(s => [s.slug, s]));
  for (const s of schluesselSeiten) {
    assert.equal(s.kategorie, 'genel');
    assert.equal(s.datenfamilie, 'schluessel');
    assert.ok(s.slug.startsWith('allgemein/schluessel-'), `Unerwarteter Slug: ${s.slug}`);
    assert.equal(s.tabellen.length, 1);
    assert.deepEqual(s.tabellen[0].kopf, ['Wert', 'Bedeutung (Kurzfassung)']);
    assert.ok(s.faq.length >= 2 && s.faq.length <= 3, `FAQ-Anzahl außerhalb 2-3 auf ${s.slug}`);
    assert.deepEqual(s.verwandt, [], `Keine erzwungenen Querverweise auf ${s.slug}`);

    const def = SCHLUESSEL_KAPITEL.find(d => d.slug === s.slug);
    assert.ok(def, `Metadaten für ${s.slug} fehlen`);
    const quellExport = anlage3Echt[def.exportName];
    assert.ok(quellExport, `Export ${def.exportName} fehlt in anlage3_v22.js`);

    const erwartetZeilen = Object.entries(quellExport)
      .filter(([, v]) => !def.nurLeistungsbereich || v?.leistungsbereich === def.nurLeistungsbereich)
      .map(([k, v]) => [k, typeof v === 'object' ? v.label : v])
      .sort((a, b) => vergleicheStabil(a[0], b[0]));

    assert.deepEqual(
      s.tabellen[0].zeilen,
      erwartetZeilen,
      `Tabellenwerte für ${def.exportName} müssen identisch zum Import aus anlage3_v22.js sein`
    );

    const html = renderSeite(s, { freigegebeneMap: alleMap });
    pruefeHtmlPflichten(html, { erwartetUrl: s.url, ctaTyp: 'voll' });
    assert.ok(html.includes('Version 21 (Stand 19.09.2025), gültig bis 31.01.2027'));
    assert.ok(html.includes('Für Heilmittel sind die Werte in Version 22 nach unserem Abgleich unverändert.'));
    assert.ok(html.includes('vorbereiten'));
    assert.equal(/abrechnen\s+lassen/i.test(html), false);
    assert.equal(/wir\s+rechnen\s+ab/i.test(html), false);

    // Verwandte Seiten enthält nur den Allgemein-Hub
    const verwandteMatch = html.match(/<nav class="verwandte-seiten"[\s\S]*?<\/nav>/);
    assert.ok(verwandteMatch);
    assert.ok(verwandteMatch[0].includes('/daten/allgemein/index.html'));
    const linkTreffer = [...verwandteMatch[0].matchAll(/<a href="/g)];
    assert.equal(linkTreffer.length, 1, `Genau ein verwandter Link (Hub allgemein) erwartet auf ${s.slug}`);
  }

  // ABRECHNUNGSCODE darf keine Hilfsmittel-/HKP-/Hebammen-Codes enthalten
  const abrSeite = schluesselSeiten.find(s => s.slug === 'allgemein/schluessel-abrechnungscode');
  assert.ok(abrSeite);
  const abrWerte = new Set(abrSeite.tabellen[0].zeilen.map(([w]) => w));
  assert.equal(abrWerte.has('11'), false, 'Hilfsmittel-Code 11 darf nicht erscheinen');
  assert.equal(abrWerte.has('31'), false, 'HKP-Code 31 darf nicht erscheinen');
  assert.equal(abrWerte.has('50'), false, 'Hebammen-Code 50 darf nicht erscheinen');
  assert.ok(abrWerte.has('22') && abrWerte.has('71'), 'Heilmittel-Codes 22 und 71 müssen enthalten sein');
});

test('Bremse: Hash-Stopp für anlage3 stoppt schluessel-Familie isoliert', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-anlage3-bremse-'));
  try {
    const anlage3Pfad = join(tmp, 'anlage3_v22.mjs');
    const regelPfad = join(tmp, 'regelwerk-meta.json');
    writeFileSync(
      anlage3Pfad,
      "export const VERORDNUNGSART_HEILMITTEL = { '03': 'orientierende Behandlungsmenge' };\n",
      'utf8'
    );
    writeFileSync(regelPfad, '{"zuzahlung":{"satz_prozent":10}}\n', 'utf8');

    const pfade = { anlage3: anlage3Pfad, regelwerk: regelPfad };
    const lauf1 = pruefeQuellenHashes({ rootDir: tmp, rohdaten: {}, pfade, gespeicherteHashes: {} });
    assert.equal(lauf1.gestoppteFamilien.size, 0);
    assert.ok(lauf1.neueHashes.anlage3);

    // Änderung an anlage3_v22.js -> schluessel stoppt, andere Familien bleiben unberührt
    writeFileSync(
      anlage3Pfad,
      "export const VERORDNUNGSART_HEILMITTEL = { '03': 'geändert' };\n",
      'utf8'
    );
    const stopAend = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopAend.gestoppteFamilien.has('schluessel'));
    assert.equal(stopAend.gestoppteFamilien.has('katalog'), false);
    assert.ok(stopAend.meldungen.some(m => m.includes('gestoppt: schluessel')));

    // Fehlende anlage3-Datei -> schluessel stoppt
    rmSync(anlage3Pfad);
    const stopFehlt = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopFehlt.gestoppteFamilien.has('schluessel'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Maßnahmen-Familie: alle Seiten aus heilmrl-massnahmen.json, §-Angabe, HeilM-RL-Quelle, Kurzfassung, kein €, Pflichten & Stopp', async () => {
  const { rohdaten, seiten } = await ladeAlleSeiten({ heute: '2026-12-06' });
  const massnahmenSeiten = seiten.filter(s => s.familie === 'massnahme');
  assert.ok(massnahmenSeiten.length >= 18, `Erwartet >= 18 Maßnahmen-Seiten, erhalten: ${massnahmenSeiten.length}`);
  assert.equal(massnahmenSeiten.length, rohdaten.massnahmen.massnahmen.length);

  const bereiche = new Set(massnahmenSeiten.map(s => s.kategorie));
  assert.deepEqual([...bereiche].sort(), ['ergo', 'logo', 'physio', 'podologie']);

  const alleMap = new Map(seiten.map(s => [s.slug, s]));
  for (const s of massnahmenSeiten) {
    assert.equal(s.datenfamilie, 'massnahme');
    assert.ok(s.slug.includes('/massnahme-'), `Unerwarteter Slug: ${s.slug}`);
    assert.deepEqual(s.verwandt, [], `Keine erzwungenen Querverweise auf ${s.slug}`);
    assert.ok(s.tabellen.length === 1 && s.tabellen[0].schluessel_wert, `Eckdaten-Tabelle fehlt auf ${s.slug}`);
    assert.ok(Array.isArray(s.listen) && s.listen.length >= 1, `Inhaltsliste fehlt auf ${s.slug}`);
    assert.ok(Array.isArray(s.faq) && s.faq.length >= 2, `FAQ fehlt auf ${s.slug}`);

    const html = renderSeite(s, { freigegebeneMap: alleMap });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: false,
      istIcdSeite: false,
      ctaTyp: s.kategorie === 'ergo' || s.kategorie === 'logo' ? 'sanft' : 'voll',
    });

    assert.ok(html.includes('§'), `Paragrafenangabe fehlt auf ${s.slug}`);
    assert.ok(html.includes('Gemeinsamer Bundesausschuss (G-BA)'), `G-BA-Quelle fehlt auf ${s.slug}`);
    assert.ok(html.includes('Heilmittel-Richtlinie (HeilM-RL)'), `HeilM-RL-Quelle fehlt auf ${s.slug}`);
    assert.ok(html.includes('Kurzfassung'), `Kurzfassung-Kennzeichnung fehlt auf ${s.slug}`);
    assert.equal(html.includes('€'), false, `Keine Preisangabe (€) auf Maßnahmen-Seite ${s.slug} erlaubt`);

    const ordner =
      s.kategorie === 'podologie'
        ? 'podologie'
        : s.kategorie === 'physio'
          ? 'physiotherapie'
          : s.kategorie === 'ergo'
            ? 'ergotherapie'
            : 'logopaedie';
    const verwandteMatch = html.match(/<nav class="verwandte-seiten"[\s\S]*?<\/nav>/);
    assert.ok(verwandteMatch);
    assert.ok(verwandteMatch[0].includes(`/daten/${ordner}/index.html`));
  }

  // Familie über gestoppteFamilien abschaltbar
  const ohneMassnahme = erzeugeSeitenModelle(rohdaten, {
    heute: '2026-12-06',
    gestoppteFamilien: new Set(['massnahme']),
  });
  assert.equal(ohneMassnahme.some(s => s.familie === 'massnahme'), false);
  assert.ok(ohneMassnahme.some(s => s.familie === 'diagnosegruppe'));
});

test('Bremse: Hash-Stopp für massnahmen stoppt massnahme-Familie isoliert', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-massnahmen-bremse-'));
  try {
    const massnahmenPfad = join(tmp, 'heilmrl-massnahmen.json');
    const regelPfad = join(tmp, 'regelwerk-meta.json');
    writeFileSync(
      massnahmenPfad,
      JSON.stringify({ _meta: { stand: '2025-05-15' }, massnahmen: [] }),
      'utf8'
    );
    writeFileSync(regelPfad, '{"zuzahlung":{"satz_prozent":10}}\n', 'utf8');

    const pfade = { massnahmen: massnahmenPfad, regelwerk: regelPfad };
    const lauf1 = pruefeQuellenHashes({ rootDir: tmp, rohdaten: {}, pfade, gespeicherteHashes: {} });
    assert.equal(lauf1.gestoppteFamilien.size, 0);
    assert.ok(lauf1.neueHashes.massnahmen);

    // Änderung an heilmrl-massnahmen.json -> massnahme stoppt, andere Familien bleiben unberührt
    writeFileSync(
      massnahmenPfad,
      JSON.stringify({ _meta: { stand: '2025-05-15' }, massnahmen: [{ slug: 'physio/massnahme-test' }] }),
      'utf8'
    );
    const stopAend = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopAend.gestoppteFamilien.has('massnahme'));
    assert.equal(stopAend.gestoppteFamilien.has('katalog'), false);
    assert.ok(stopAend.meldungen.some(m => m.includes('gestoppt: massnahme')));

    // Fehlende heilmrl-massnahmen.json -> massnahme stoppt
    rmSync(massnahmenPfad);
    const stopFehlt = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopFehlt.gestoppteFamilien.has('massnahme'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Allgemeine HeilM-RL-Seiten: beide Seiten aus heilmrl-allgemein.json, vollständige Tabellen, Fundstellen, kein €, Stopp', async () => {
  const { rohdaten, seiten } = await ladeAlleSeiten({ heute: '2026-12-06' });
  const voSeite = seiten.find(s => s.slug === 'allgemein/verordnung-aendern');
  const nvfSeite = seiten.find(s => s.slug === 'allgemein/nicht-verordnungsfaehige-heilmittel');

  assert.ok(voSeite, 'Seite allgemein/verordnung-aendern muss erzeugt werden');
  assert.ok(nvfSeite, 'Seite allgemein/nicht-verordnungsfaehige-heilmittel muss erzeugt werden');
  assert.equal(voSeite.familie, 'vo_aenderung');
  assert.equal(nvfSeite.familie, 'nicht_verordnungsfaehig');
  assert.equal(voSeite.kategorie, 'genel');
  assert.equal(nvfSeite.kategorie, 'genel');
  assert.equal(voSeite.datenfamilie, 'heilmrl_allgemein');
  assert.equal(nvfSeite.datenfamilie, 'heilmrl_allgemein');

  assert.deepEqual(voSeite.tabellen[0].kopf, [
    'Änderungsfall',
    'Was darf geändert werden / Voraussetzung',
    'Unterschrift/Rücksprache nötig?',
    'Fundstelle',
  ]);
  assert.equal(voSeite.tabellen[0].zeilen.length, 16, 'Alle 16 Änderungsfälle (a–m) der Anlage 3 erwartet');
  for (const zeile of voSeite.tabellen[0].zeilen) {
    assert.ok(zeile[3].includes('Anlage 3'), `Fundstelle fehlt in VO-Änderungszeile: ${zeile[0]}`);
  }

  assert.deepEqual(nvfSeite.tabellen[0].kopf, ['Maßnahme', 'Abschnitt', 'Fundstelle']);
  assert.equal(nvfSeite.tabellen[0].zeilen.length, 23, 'Alle 23 Einträge (12 + 4 + 7) der Anlage 1 erwartet');
  for (const zeile of nvfSeite.tabellen[0].zeilen) {
    assert.ok(zeile[2].includes('Anlage 1'), `Fundstelle fehlt in Anlage-1-Zeile: ${zeile[0]}`);
  }
  assert.ok(Array.isArray(nvfSeite.listen) && nvfSeite.listen.length >= 1, 'Abschnittsunterscheidung a/b/c fehlt');

  const alleMap = new Map(seiten.map(s => [s.slug, s]));
  for (const s of [voSeite, nvfSeite]) {
    assert.ok(Array.isArray(s.faq) && s.faq.length >= 3 && s.faq.length <= 5, `FAQ-Anzahl außerhalb 3-5 auf ${s.slug}`);
    assert.deepEqual(s.verwandt, [], `Keine erzwungenen Querverweise auf ${s.slug}`);

    const html = renderSeite(s, { freigegebeneMap: alleMap });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: false,
      istIcdSeite: false,
      ctaTyp: 'voll',
    });
    assert.ok(html.includes('Gemeinsamer Bundesausschuss (G-BA)'), `G-BA-Quelle fehlt auf ${s.slug}`);
    assert.ok(html.includes('Heilmittel-Richtlinie (HeilM-RL)'), `HeilM-RL-Quelle fehlt auf ${s.slug}`);
    assert.ok(html.includes('Kurzfassung'), `Kurzfassung-Kennzeichnung fehlt auf ${s.slug}`);
    assert.equal(html.includes('€'), false, `Keine Preisangabe (€) auf ${s.slug} erlaubt`);
    assert.equal(html.includes('quelle_zeilen'), false, `Interne quelle_zeilen dürfen nicht auf ${s.slug} erscheinen`);
    assert.equal(html.includes('2346-2347'), false, `Interne Zeilenangabe darf nicht auf ${s.slug} erscheinen`);
    assert.equal(html.includes('1807-1809'), false, `Interne Zeilenangabe darf nicht auf ${s.slug} erscheinen`);

    const verwandteMatch = html.match(/<nav class="verwandte-seiten"[\s\S]*?<\/nav>/);
    assert.ok(verwandteMatch);
    assert.ok(verwandteMatch[0].includes('/daten/allgemein/index.html'));
  }

  // Familie über gestoppteFamilien abschaltbar
  const ohneAllgemein = erzeugeSeitenModelle(rohdaten, {
    heute: '2026-12-06',
    gestoppteFamilien: new Set(['heilmrl_allgemein']),
  });
  assert.equal(ohneAllgemein.some(s => s.datenfamilie === 'heilmrl_allgemein'), false);
  assert.ok(ohneAllgemein.some(s => s.familie === 'diagnosegruppe'));
  assert.ok(ohneAllgemein.some(s => s.familie === 'massnahme'));
});

test('Bremse: Hash-Stopp für heilmrl_allgemein stoppt heilmrl_allgemein-Familie isoliert', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-heilmrl-allgemein-bremse-'));
  try {
    const allgemeinPfad = join(tmp, 'heilmrl-allgemein.json');
    const regelPfad = join(tmp, 'regelwerk-meta.json');
    writeFileSync(allgemeinPfad, JSON.stringify({ _meta: { stand: '2025-05-15' } }), 'utf8');
    writeFileSync(regelPfad, '{"zuzahlung":{"satz_prozent":10}}\n', 'utf8');

    const pfade = { heilmrlAllgemein: allgemeinPfad, regelwerk: regelPfad };
    const lauf1 = pruefeQuellenHashes({ rootDir: tmp, rohdaten: {}, pfade, gespeicherteHashes: {} });
    assert.equal(lauf1.gestoppteFamilien.size, 0);
    assert.ok(lauf1.neueHashes.heilmrl_allgemein);

    // Änderung an heilmrl-allgemein.json -> heilmrl_allgemein stoppt, andere Familien bleiben unberührt
    writeFileSync(
      allgemeinPfad,
      JSON.stringify({ _meta: { stand: '2025-05-15' }, geaendert: true }),
      'utf8'
    );
    const stopAend = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopAend.gestoppteFamilien.has('heilmrl_allgemein'));
    assert.equal(stopAend.gestoppteFamilien.has('katalog'), false);
    assert.ok(stopAend.meldungen.some(m => m.includes('gestoppt: heilmrl_allgemein')));

    // Fehlende heilmrl-allgemein.json -> heilmrl_allgemein stoppt
    rmSync(allgemeinPfad);
    const stopFehlt = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopFehlt.gestoppteFamilien.has('heilmrl_allgemein'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Telemedizin-Familie: 4 Seiten, Fundstellen, kein €, dynamische Positionen mit HPNR-Links, interne quelle_zeilen ausgeblendet & Stopp', async () => {
  const { rohdaten, seiten } = await ladeAlleSeiten({ heute: '2026-12-06' });
  const teleSeiten = seiten.filter(s => s.familie === 'telemedizin');
  assert.equal(teleSeiten.length, 4, `Genau 4 Telemedizin-Seiten erwartet, erhalten: ${teleSeiten.length}`);
  assert.deepEqual(
    teleSeiten.map(s => s.slug).sort(),
    [
      'allgemein/heilmittel-telemedizin',
      'ergotherapie/telemedizin',
      'logopaedie/telemedizin',
      'physiotherapie/telemedizin',
    ]
  );

  // regelwerk-meta.json darf im volltext kein "Stand TT.MM.JJJJ" enthalten
  const volltext = rohdaten.regelwerk?.quellen?.physio_vertrag?.volltext || '';
  assert.ok(volltext.length > 0, 'physio_vertrag muss in regelwerk-meta.json gepflegt sein');
  assert.equal(/Stand\s+\d{2}\.\d{2}\.\d{4}/.test(volltext), false, 'volltext darf kein „Stand TT.MM.JJJJ“ enthalten');

  const alleMap = new Map(seiten.map(s => [s.slug, s]));
  for (const s of teleSeiten) {
    assert.equal(s.datenfamilie, 'telemedizin');
    assert.ok(Array.isArray(s.faq) && s.faq.length >= 3 && s.faq.length <= 5, `FAQ-Anzahl außerhalb 3-5 auf ${s.slug}`);

    const regelnTabelle = s.tabellen[s.tabellen.length - 1];
    assert.ok(regelnTabelle && regelnTabelle.zeilen.length > 0, `Regel-Tabelle fehlt auf ${s.slug}`);
    for (const zeile of regelnTabelle.zeilen) {
      const fundstelle = zeile[2] || '';
      assert.ok(
        fundstelle.includes('§') || fundstelle.includes('Anlage ') || fundstelle.includes('Begriffsbestimmungen'),
        `Fundstelle fehlt in Zeile auf ${s.slug}: ${zeile[0]}`
      );
    }

    const html = renderSeite(s, { freigegebeneMap: alleMap });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: false,
      istIcdSeite: false,
      ctaTyp: s.kategorie === 'ergo' || s.kategorie === 'logo' ? 'sanft' : 'voll',
    });
    assert.ok(html.includes('Kurzfassung'), `Kurzfassung-Kennzeichnung fehlt auf ${s.slug}`);
    assert.equal(html.includes('€'), false, `Keine Preisangabe (€) auf ${s.slug} erlaubt`);
    assert.equal(html.includes('quelle_zeilen'), false, `Interne quelle_zeilen dürfen nicht auf ${s.slug} erscheinen`);
    assert.equal(html.includes('780-785'), false, `Interne Zeilenangabe darf nicht auf ${s.slug} erscheinen`);
    assert.equal(html.includes('547-556'), false, `Interne Zeilenangabe darf nicht auf ${s.slug} erscheinen`);
  }

  // Dynamische Positionen aus physio_positions.js, ergo_positions.js, logo_positions.js + HPNR-Verlinkung
  const physioTele = teleSeiten.find(s => s.slug === 'physiotherapie/telemedizin');
  const erwartetPhysioHpnrs = physioEcht.PHYSIO_POSITIONS
    .filter(p => p.telemed)
    .map(p => physioEcht.resolvePositionsnummer(p.x, '22'))
    .sort(vergleicheStabil);
  assert.deepEqual(
    physioTele.tabellen[0].zeilen.map(z => z[0]),
    erwartetPhysioHpnrs,
    'Physio-Telemedizin-Positionen müssen aus physio_positions.js stammen'
  );
  assert.ok(erwartetPhysioHpnrs.includes('20521'), 'X0521-Äquivalent (20521) muss enthalten sein');
  const physioHtml = renderSeite(physioTele, { freigegebeneMap: alleMap });
  assert.ok(physioHtml.includes('Vertrag nach § 125 Abs. 1 SGB V Physiotherapie (Lesefassung Stand 04.04.2022)'));
  assert.ok(physioHtml.includes('Anlage 8'));
  assert.ok(physioHtml.includes('/daten/physiotherapie/positionsnummer-20521.html'));

  const ergoTele = teleSeiten.find(s => s.slug === 'ergotherapie/telemedizin');
  const erwartetErgoHpnrs = ergoEcht.ERGO_POSITIONS.filter(p => p.telemed).map(p => p.hpnr).sort(vergleicheStabil);
  assert.deepEqual(ergoTele.tabellen[0].zeilen.map(z => z[0]), erwartetErgoHpnrs);
  const ergoHtml = renderSeite(ergoTele, { freigegebeneMap: alleMap });
  assert.ok(ergoHtml.includes('/daten/ergotherapie/positionsnummer-54122.html'));

  const logoTele = teleSeiten.find(s => s.slug === 'logopaedie/telemedizin');
  const erwartetLogoHpnrs = logoEcht.LOGO_POSITIONS.filter(p => p.telemed).map(p => p.hpnr).sort(vergleicheStabil);
  assert.deepEqual(logoTele.tabellen[0].zeilen.map(z => z[0]), erwartetLogoHpnrs);
  const logoHtml = renderSeite(logoTele, { freigegebeneMap: alleMap });
  assert.ok(logoHtml.includes('/daten/logopaedie/positionsnummer-33122.html'));

  // Familie über gestoppteFamilien abschaltbar
  const ohneTelemedizin = erzeugeSeitenModelle(rohdaten, {
    heute: '2026-12-06',
    gestoppteFamilien: new Set(['telemedizin']),
  });
  assert.equal(ohneTelemedizin.some(s => s.datenfamilie === 'telemedizin'), false);
  assert.ok(ohneTelemedizin.some(s => s.familie === 'diagnosegruppe'));
  assert.ok(ohneTelemedizin.some(s => s.datenfamilie === 'heilmrl_allgemein'));
});

test('Bremse: Hash-Stopp für telemedizin stoppt telemedizin-Familie isoliert und bei Positionsänderungen', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-telemedizin-bremse-'));
  try {
    const telePfad = join(tmp, 'telemedizin.json');
    const physioPfad = join(tmp, 'physio_positions.mjs');
    const regelPfad = join(tmp, 'regelwerk-meta.json');
    writeFileSync(telePfad, JSON.stringify({ _meta: { stand: '2025-05-15' } }), 'utf8');
    writeFileSync(physioPfad, 'export const PHYSIO_PREISFENSTER = [];\n', 'utf8');
    writeFileSync(regelPfad, '{"zuzahlung":{"satz_prozent":10}}\n', 'utf8');

    const pfade = { telemedizin: telePfad, physio: physioPfad, regelwerk: regelPfad };
    const lauf1 = pruefeQuellenHashes({ rootDir: tmp, rohdaten: {}, pfade, gespeicherteHashes: {} });
    assert.equal(lauf1.gestoppteFamilien.size, 0);
    assert.ok(lauf1.neueHashes.telemedizin);

    // 1. Änderung an telemedizin.json -> telemedizin stoppt, andere Familien bleiben unberührt
    writeFileSync(
      telePfad,
      JSON.stringify({ _meta: { stand: '2025-05-15' }, geaendert: true }),
      'utf8'
    );
    const stopAend = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopAend.gestoppteFamilien.has('telemedizin'));
    assert.equal(stopAend.gestoppteFamilien.has('hpnr_physio'), false);
    assert.ok(stopAend.meldungen.some(m => m.includes('gestoppt: telemedizin')));

    // Zurücksetzen
    writeFileSync(telePfad, JSON.stringify({ _meta: { stand: '2025-05-15' } }), 'utf8');

    // 2. Änderung an physio_positions -> hpnr_physio UND telemedizin stoppen
    writeFileSync(physioPfad, 'export const PHYSIO_PREISFENSTER = [{ positionen: [] }];\n', 'utf8');
    const stopPos = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopPos.gestoppteFamilien.has('hpnr_physio'));
    assert.ok(stopPos.gestoppteFamilien.has('telemedizin'));

    // 3. Fehlende telemedizin.json -> telemedizin stoppt
    rmSync(telePfad);
    const stopFehlt = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopFehlt.gestoppteFamilien.has('telemedizin'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Blankoverordnung-Ergotherapie-Familie: 4 Seiten, Fundstellen, kein € und keine 5xxxx-Nummer, interne quelle_zeilen ausgeblendet & Stopp', async () => {
  const { rohdaten, seiten } = await ladeAlleSeiten({ heute: '2026-12-06' });
  const blankoErgoSeiten = seiten.filter(s => s.familie === 'blanko_ergo');
  assert.equal(blankoErgoSeiten.length, 4, `Genau 4 blanko_ergo-Seiten erwartet, erhalten: ${blankoErgoSeiten.length}`);
  assert.deepEqual(
    blankoErgoSeiten.map(s => s.slug).sort(),
    [
      'ergotherapie/blankoverordnung',
      'ergotherapie/blankoverordnung-ps3',
      'ergotherapie/blankoverordnung-ps4',
      'ergotherapie/blankoverordnung-sb1',
    ]
  );

  // regelwerk-meta.json darf im volltext der neuen Quellen kein "Stand TT.MM.JJJJ" enthalten
  for (const key of ['blanko_ergo_vertrag', 'blanko_ergo_anlage1', 'blanko_ergo_anlage3', 'blanko_ergo_fak']) {
    const volltext = rohdaten.regelwerk?.quellen?.[key]?.volltext || '';
    assert.ok(volltext.length > 0, `${key} muss in regelwerk-meta.json gepflegt sein`);
    assert.equal(/Stand\s+\d{2}\.\d{2}\.\d{4}/.test(volltext), false, `${key} volltext darf kein „Stand TT.MM.JJJJ“ enthalten`);
  }

  const alleMap = new Map(seiten.map(s => [s.slug, s]));
  for (const s of blankoErgoSeiten) {
    assert.equal(s.kategorie, 'ergo');
    assert.equal(s.datenfamilie, 'blanko_ergo');
    assert.ok(Array.isArray(s.faq) && s.faq.length >= 3 && s.faq.length <= 5, `FAQ-Anzahl außerhalb 3-5 auf ${s.slug}`);
    assert.ok(s.tabellen.length >= 2, `Mindestens 2 Tabellen erwartet auf ${s.slug}`);

    for (const tab of s.tabellen) {
      assert.ok(tab.zeilen.length > 0, `Leere Tabelle auf ${s.slug}`);
      for (const zeile of tab.zeilen) {
        const fundstelle = zeile[zeile.length - 1] || '';
        assert.ok(
          fundstelle.includes('§') || fundstelle.includes('Anlage ') || fundstelle.includes('FAK'),
          `Fundstelle fehlt in Zeile auf ${s.slug}: ${zeile[0]}`
        );
      }
    }

    const html = renderSeite(s, { freigegebeneMap: alleMap });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: false,
      istIcdSeite: false,
      ctaTyp: 'sanft',
    });
    assert.ok(html.includes('Kurzfassung'), `Kurzfassung-Kennzeichnung fehlt auf ${s.slug}`);
    assert.ok(html.includes('01.04.2024'), `Fassung/Geltungsbeginn 01.04.2024 fehlt auf ${s.slug}`);
    assert.ok(html.includes('2 HE 27-23'), `Schiedsspruch 2 HE 27-23 fehlt auf ${s.slug}`);
    assert.ok(
      html.includes('Die Vergütung regelt Anlage 2 zum Vertrag nach § 125a SGB V Ergotherapie'),
      `Pflichtsatz zur Vergütung fehlt auf ${s.slug}`
    );
    assert.equal(html.includes('€'), false, `Keine Preisangabe (€) auf ${s.slug} erlaubt`);
    assert.doesNotMatch(html, /\b5\d{4}\b/, `Keine 5-stellige Positionsnummer beginnend mit 5 auf ${s.slug} erlaubt`);
    assert.equal(html.includes('quelle_zeilen'), false, `Interne quelle_zeilen dürfen nicht auf ${s.slug} erscheinen`);
    assert.equal(html.includes('A1:16-18'), false, `Interne Zeilenangabe darf nicht auf ${s.slug} erscheinen`);
    assert.equal(html.includes('V:26-28'), false, `Interne Zeilenangabe darf nicht auf ${s.slug} erscheinen`);
  }

  // Fachliche Schwellenwerte und Verknüpfungen prüfen
  const uebHtml = renderSeite(alleMap.get('ergotherapie/blankoverordnung'), { freigegebeneMap: alleMap });
  assert.ok(uebHtml.includes('BLANKOVERORDNUNG'));
  assert.ok(uebHtml.includes('16 Wochen'));
  assert.ok(uebHtml.includes('0 – 128 ZI'));
  assert.ok(uebHtml.includes('0 – 176 ZI'));
  assert.ok(uebHtml.includes('/daten/ergotherapie/blankoverordnung-sb1.html'));
  assert.ok(uebHtml.includes('/daten/ergotherapie/blankoverordnung-ps3.html'));
  assert.ok(uebHtml.includes('/daten/ergotherapie/blankoverordnung-ps4.html'));
  assert.ok(uebHtml.includes('/daten/ergotherapie/diagnosegruppe-sb1.html'));

  const sb1Html = renderSeite(alleMap.get('ergotherapie/blankoverordnung-sb1'), { freigegebeneMap: alleMap });
  assert.ok(sb1Html.includes('0 – 128 ZI'));
  assert.ok(sb1Html.includes('129 – 176 ZI'));
  assert.ok(sb1Html.includes('ab 177 ZI'));
  assert.ok(sb1Html.includes('nicht abschließend'));
  assert.ok(sb1Html.includes('Thermische Anwendungen'));
  assert.ok(sb1Html.includes('/daten/ergotherapie/blankoverordnung.html'));
  assert.ok(sb1Html.includes('/daten/ergotherapie/diagnosegruppe-sb1.html'));

  const ps3Html = renderSeite(alleMap.get('ergotherapie/blankoverordnung-ps3'), { freigegebeneMap: alleMap });
  assert.ok(ps3Html.includes('0 – 176 ZI'));
  assert.ok(ps3Html.includes('177 – 200 ZI'));
  assert.ok(ps3Html.includes('ab 201 ZI'));
  assert.ok(ps3Html.includes('nicht abschließend'));
  assert.ok(ps3Html.includes('/daten/ergotherapie/diagnosegruppe-ps3.html'));

  const ps4Html = renderSeite(alleMap.get('ergotherapie/blankoverordnung-ps4'), { freigegebeneMap: alleMap });
  assert.ok(ps4Html.includes('0 – 176 ZI'));
  assert.ok(ps4Html.includes('177 – 200 ZI'));
  assert.ok(ps4Html.includes('ab 201 ZI'));
  assert.ok(ps4Html.includes('nicht abschließend'));
  assert.ok(ps4Html.includes('Morbus Alzheimer'));
  assert.ok(ps4Html.includes('/daten/ergotherapie/diagnosegruppe-ps4.html'));

  // Familie über gestoppteFamilien abschaltbar (bestehende Familie blanko bleibt aktiv)
  const ohneBlankoErgo = erzeugeSeitenModelle(rohdaten, {
    heute: '2026-12-06',
    gestoppteFamilien: new Set(['blanko_ergo']),
  });
  assert.equal(ohneBlankoErgo.some(s => s.datenfamilie === 'blanko_ergo'), false);
  assert.ok(ohneBlankoErgo.some(s => s.familie === 'blanko'));
  assert.ok(ohneBlankoErgo.some(s => s.familie === 'diagnosegruppe'));
});

test('Bremse & End-to-End mit eigenen pfaden: Hash-Stopp für blanko_ergo stoppt blanko_ergo isoliert', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-blanko-ergo-bremse-'));
  try {
    const datenDir = join(tmp, 'daten');
    mkdirSync(datenDir, { recursive: true });
    const blankoErgoPfad = join(tmp, 'blanko-ergo.json');
    const regelPfad = join(tmp, 'regelwerk-meta.json');
    const roh = erstelleFixtureRohdaten();
    writeFileSync(blankoErgoPfad, JSON.stringify(roh.blankoErgo), 'utf8');
    writeFileSync(regelPfad, readFileSync(standardQuellenPfade().regelwerk, 'utf8'), 'utf8');

    const pfade = { blankoErgo: blankoErgoPfad, regelwerk: regelPfad };
    const lauf1 = pruefeQuellenHashes({ rootDir: tmp, rohdaten: {}, pfade, gespeicherteHashes: {} });
    assert.equal(lauf1.gestoppteFamilien.size, 0);
    assert.ok(lauf1.neueHashes.blanko_ergo);

    // End-to-End-Lauf mit eigenen pfaden (nur blankoErgo + regelwerk)
    const planPfad = join(tmp, 'plan.json');
    const freigabePfad = join(tmp, 'freigabe.json');
    const sitemapPfad = join(tmp, 'sitemap-daten.xml');
    const laufPfad = join(tmp, '_lauf.json');
    writeFileSync(
      planPfad,
      JSON.stringify({ start: '2026-12-06', genel_pro_tag: 0, bereich_pro_tag: 4, rotation: ['ergo'], auffuellen: false }),
      'utf8'
    );
    writeFileSync(freigabePfad, JSON.stringify({ freigegeben: {} }), 'utf8');

    const e2eLauf = await fuehreLaufAus({
      rootDir: tmp,
      heute: '2026-12-06',
      pfade,
      planPfad,
      freigabePfad,
      datenDir,
      sitemapPfad,
      laufPfad,
    });
    assert.equal(e2eLauf.lauf.neu.length, 4);
    assert.equal(e2eLauf.lauf.gestoppt.some(m => m.includes('blanko_ergo')), false);
    for (const datei of ['blankoverordnung.html', 'blankoverordnung-sb1.html', 'blankoverordnung-ps3.html', 'blankoverordnung-ps4.html']) {
      assert.ok(existsSync(join(datenDir, 'ergotherapie', datei)), `Erwartete HTML fehlt: ${datei}`);
    }
    const uebHtmlPfad = join(datenDir, 'ergotherapie', 'blankoverordnung.html');
    const uebHtmlUrsprung = readFileSync(uebHtmlPfad, 'utf8');
    const sitemap = readFileSync(sitemapPfad, 'utf8');
    assert.ok(sitemap.includes('/daten/ergotherapie/blankoverordnung.html'));

    // Änderung an blanko-ergo.json -> blanko_ergo stoppt im E2E-Lauf und bewahrt HTML
    writeFileSync(blankoErgoPfad, JSON.stringify({ ...roh.blankoErgo, geaendert: true }), 'utf8');
    const e2eStop = await fuehreLaufAus({
      rootDir: tmp,
      heute: '2026-12-07',
      pfade,
      planPfad,
      freigabePfad,
      datenDir,
      sitemapPfad,
      laufPfad,
    });
    assert.ok(e2eStop.lauf.gestoppt.some(m => m.includes('gestoppt: blanko_ergo')));
    assert.equal(readFileSync(uebHtmlPfad, 'utf8'), uebHtmlUrsprung);

    // Isolierte Hash-Prüfung: Änderung an blanko-ergo.json -> blanko_ergo stoppt isoliert
    const stopAend = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopAend.gestoppteFamilien.has('blanko_ergo'));
    assert.equal(stopAend.gestoppteFamilien.has('blanko'), false);
    assert.ok(stopAend.meldungen.some(m => m.includes('gestoppt: blanko_ergo')));

    // Fehlende blanko-ergo.json -> blanko_ergo stoppt
    rmSync(blankoErgoPfad);
    const stopFehlt = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopFehlt.gestoppteFamilien.has('blanko_ergo'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Fristen-Familie: 5 Seiten, Kategorien, Vergleichstabelle, kein €, keine 5-stellige Nummer, quelle_zeilen ausgeblendet', () => {
  const regelwerk = JSON.parse(readFileSync(standardQuellenPfade().regelwerk, 'utf8'));
  for (const key of ['physio_vertrag', 'ergo_vertrag', 'logo_vertrag', 'podo_vertrag']) {
    const volltext = regelwerk?.quellen?.[key]?.volltext || '';
    assert.ok(volltext.length > 0, `${key} muss in regelwerk-meta.json gepflegt sein`);
    assert.equal(/Stand\s+\d{2}\.\d{2}\.\d{4}/.test(volltext), false, `${key} volltext darf kein „Stand TT.MM.JJJJ“ enthalten`);
  }

  const fristenFixture = {
    _meta: {
      abgleich_am: '2026-12-16',
      quelle: 'Heilmittel-Richtlinie (HeilM-RL)',
      stand: '2025-05-15',
      gueltig_ab: '2025-08-05',
      link: 'https://www.g-ba.de/richtlinien/12/',
      quelldateien: ['heilmittel-rl.txt'],
    },
    allgemein: {
      slug: 'allgemein/heilmittel-fristen',
      titel: 'Heilmittel-Fristen: Behandlungsbeginn & Unterbrechung',
      h1: 'Heilmittel-Fristen im Überblick',
      beschreibung: 'Fristen für Behandlungsbeginn und Unterbrechung nach HeilM-RL (Kurzfassung).',
      tldr: 'Fristen nach § 15 und § 16 Abs. 3 HeilM-RL (Kurzfassung).',
      tabelle_caption: 'Allgemeine Fristen laut HeilM-RL',
      tabelle_hinweis: 'Details je Fachbereich stehen in den verlinkten Bereichsseiten.',
      punkte: [
        {
          thema: 'Behandlungsbeginn',
          inhalt: '28 Kalendertage, bei dringlichem Bedarf 14 Kalendertage (Kurzfassung).',
          fundstelle: '§ 15 Abs. 1 HeilM-RL',
          quelle_zeilen: 'F-ALLG-1-10',
        },
        { thema: '', inhalt: 'Unvollständig', fundstelle: '§ 15' },
      ],
      vergleich_tabelle: {
        caption: 'Fristen im Vergleich',
        kopf: ['Fachbereich', 'Regelbeginn', 'Dringlich', 'Unterbrechung', 'Fundstelle'],
        zeilen: [
          ['Physiotherapie', '28 Kalendertage', '14 Kalendertage', '14 Kalendertage', '§ 15 HeilM-RL; § 6 Vertrag'],
          ['Ergotherapie', '28 Kalendertage', '14 Kalendertage', '14 Kalendertage', '§ 15 HeilM-RL; § 7 Vertrag'],
          ['Logopädie', '28 Kalendertage', '14 Kalendertage', '14 Kalendertage', '§ 15 HeilM-RL; § 7 Vertrag'],
          ['Podologie', '28 Kalendertage', '14 Kalendertage', '56 Kalendertage', '§ 15 HeilM-RL; § 7 Vertrag'],
        ],
        hinweis: 'Kurzfassung; maßgeblich sind Originalrichtlinie und Verträge.',
        quelle_zeilen: 'F-VT-99-111',
      },
      hinweise_listen: [
        { titel: 'Hinweise (Kurzfassung)', eintraege: ['Fristbeginn am Tag nach der Ausstellung.'] },
        { titel: 'Leere Liste', eintraege: [''] },
      ],
      faq: [
        { frage: 'Frage 1?', antwort: 'Antwort 1 (Kurzfassung).' },
        { frage: 'Frage 2?', antwort: 'Antwort 2 (Kurzfassung).' },
        { frage: 'Frage 3?', antwort: 'Antwort 3 (Kurzfassung).' },
        { frage: 'Frage 4?', antwort: 'Antwort 4 (Kurzfassung).' },
        { frage: 'Frage 5?', antwort: 'Antwort 5 (Kurzfassung).' },
        { frage: 'Frage 6?', antwort: 'Überzählige Frage wird gekappt.' },
      ],
    },
    bereiche: {
      physio: {
        slug: 'physiotherapie/fristen',
        titel: 'Fristen Physiotherapie: Behandlungsbeginn & Unterbrechung',
        h1: 'Fristen in der Physiotherapie',
        beschreibung: 'Fristen Physiotherapie (Kurzfassung).',
        tldr: 'Fristen in der Physiotherapie nach § 15 HeilM-RL und Vertrag (Kurzfassung).',
        punkte: [
          { thema: 'Beginn', inhalt: '28 Kalendertage (Kurzfassung).', fundstelle: '§ 15 Abs. 1 HeilM-RL', quelle_zeilen: 'F-PH-1' },
        ],
        faq: [{ frage: 'Frist Physio?', antwort: '28 Kalendertage (Kurzfassung).' }],
      },
      ergo: {
        slug: 'ergotherapie/fristen',
        titel: 'Fristen Ergotherapie: Behandlungsbeginn & Unterbrechung',
        h1: 'Fristen in der Ergotherapie',
        beschreibung: 'Fristen Ergotherapie (Kurzfassung).',
        tldr: 'Fristen in der Ergotherapie nach § 15 HeilM-RL und Vertrag (Kurzfassung).',
        punkte: [
          { thema: 'Beginn', inhalt: '28 Kalendertage (Kurzfassung).', fundstelle: '§ 15 Abs. 1 HeilM-RL', quelle_zeilen: 'F-ER-1' },
        ],
        faq: [{ frage: 'Frist Ergo?', antwort: '28 Kalendertage (Kurzfassung).' }],
      },
      logo: {
        slug: 'logopaedie/fristen',
        titel: 'Fristen Logopädie: Behandlungsbeginn & Unterbrechung',
        h1: 'Fristen in der Logopädie',
        beschreibung: 'Fristen Logopädie (Kurzfassung).',
        tldr: 'Fristen in der Logopädie nach § 15 HeilM-RL und Vertrag (Kurzfassung).',
        punkte: [
          { thema: 'Beginn', inhalt: '28 Kalendertage (Kurzfassung).', fundstelle: '§ 15 Abs. 1 HeilM-RL', quelle_zeilen: 'F-LO-1' },
        ],
        faq: [{ frage: 'Frist Logo?', antwort: '28 Kalendertage (Kurzfassung).' }],
      },
      podologie: {
        slug: 'podologie/fristen',
        titel: 'Fristen Podologie: Behandlungsbeginn & Unterbrechung',
        h1: 'Fristen in der Podologie',
        beschreibung: 'Fristen Podologie (Kurzfassung).',
        tldr: 'Fristen in der Podologie nach § 15 HeilM-RL und Vertrag (Kurzfassung).',
        punkte: [
          { thema: 'Beginn', inhalt: '28 Kalendertage (Kurzfassung).', fundstelle: '§ 15 Abs. 1 HeilM-RL', quelle_zeilen: 'F-PO-1' },
        ],
        faq: [{ frage: 'Frist Podo?', antwort: '28 Kalendertage (Kurzfassung).' }],
      },
    },
  };

  const direkt = baueFristenSeiten(fristenFixture, regelwerk);
  assert.equal(direkt.length, 5);

  const roh = { ...erstelleFixtureRohdaten(), fristen: fristenFixture, regelwerk };
  const seiten = erzeugeSeitenModelle(roh, { heute: '2026-12-16' });
  const fristenSeiten = seiten.filter(s => s.familie === 'fristen');
  assert.equal(fristenSeiten.length, 5, 'Genau 5 Fristen-Seiten erwartet');
  assert.deepEqual(
    fristenSeiten.map(s => [s.slug, s.kategorie]).sort((a, b) => vergleicheStabil(a[0], b[0])),
    [
      ['allgemein/heilmittel-fristen', 'genel'],
      ['ergotherapie/fristen', 'ergo'],
      ['logopaedie/fristen', 'logo'],
      ['physiotherapie/fristen', 'physio'],
      ['podologie/fristen', 'podologie'],
    ]
  );

  const alleMap = new Map(seiten.map(s => [s.slug, s]));
  const allg = fristenSeiten.find(s => s.slug === 'allgemein/heilmittel-fristen');
  assert.equal(allg.tabellen.length, 2);
  assert.deepEqual(allg.tabellen[0].kopf, ['Regelungsbereich', 'Regelung laut HeilM-RL (Kurzfassung)', 'Fundstelle']);
  assert.equal(allg.tabellen[0].zeilen.length, 1, 'Unvollständiger Punkt muss gefiltert werden');
  assert.equal(allg.tabellen[1].kopf.length, 5);
  assert.equal(allg.tabellen[1].zeilen.length, 4);
  assert.equal(allg.tabellen[1].schluessel_wert, true);
  assert.ok(allg.tabellen[1].hinweis);
  assert.equal(allg.listen.length, 1, 'Leere Liste muss gefiltert werden');
  assert.equal(allg.faq.length, 5, 'FAQ darf maximal 5 Einträge enthalten');
  assert.equal(allg.quellen.length, 5, 'Allgemeine Seite braucht HeilM-RL + 4 Verträge');

  for (const s of fristenSeiten) {
    assert.equal(s.datenfamilie, 'fristen');
    if (s.slug !== 'allgemein/heilmittel-fristen') {
      assert.equal(s.tabellen.length, 1);
      assert.deepEqual(s.tabellen[0].kopf, ['Regelungsbereich', 'Regelung laut Vertrag und HeilM-RL (Kurzfassung)', 'Fundstelle']);
      assert.equal(s.quellen.length, 2, `Bereichsseite ${s.slug} braucht HeilM-RL + Bereichsvertrag`);
      assert.ok(s.verwandt.includes('allgemein/heilmittel-fristen'));
    }

    const serialisiert = JSON.stringify(s);
    assert.equal(serialisiert.includes('quelle_zeilen'), false, `quelle_zeilen darf nicht im Modell von ${s.slug} stehen`);
    assert.equal(serialisiert.includes('F-ALLG-1-10'), false);
    assert.equal(serialisiert.includes('F-VT-99-111'), false);

    const html = renderSeite(s, { freigegebeneMap: alleMap });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: false,
      istIcdSeite: false,
      ctaTyp: s.kategorie === 'ergo' || s.kategorie === 'logo' ? 'sanft' : 'voll',
    });
    assert.ok(html.includes('Kurzfassung'), `Kurzfassung-Kennzeichnung fehlt auf ${s.slug}`);
    assert.equal(html.includes('€'), false, `Keine Preisangabe (€) auf ${s.slug} erlaubt`);
    assert.doesNotMatch(html, /\b\d{5}\b/, `Keine 5-stellige Nummer auf ${s.slug} erlaubt`);
    assert.equal(html.includes('quelle_zeilen'), false);
    assert.equal(html.includes('F-VT-99-111'), false);
  }

  // Fallback ohne regelwerk.quellen
  const ohneRegelwerk = baueFristenSeiten(fristenFixture, {});
  assert.equal(ohneRegelwerk.length, 5);
  assert.ok(ohneRegelwerk[0].quellen.every(q => q.herausgeber && q.titel));

  // Familie über gestoppteFamilien abschaltbar
  const ohneFristen = erzeugeSeitenModelle(roh, {
    heute: '2026-12-16',
    gestoppteFamilien: new Set(['fristen']),
  });
  assert.equal(ohneFristen.some(s => s.datenfamilie === 'fristen'), false);
  assert.ok(ohneFristen.some(s => s.familie === 'telemedizin'));
});

test('Bremse: Hash-Stopp für fristen stoppt nur fristen', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-fristen-bremse-'));
  try {
    const datenDir = join(tmp, 'daten');
    mkdirSync(datenDir, { recursive: true });
    const fristenPfad = join(tmp, 'fristen.json');
    const telePfad = join(tmp, 'telemedizin.json');
    const regelPfad = join(tmp, 'regelwerk-meta.json');
    const roh = erstelleFixtureRohdaten();
    writeFileSync(fristenPfad, JSON.stringify(roh.fristen), 'utf8');
    writeFileSync(telePfad, JSON.stringify(roh.telemedizin), 'utf8');
    writeFileSync(regelPfad, readFileSync(standardQuellenPfade().regelwerk, 'utf8'), 'utf8');

    const pfade = { fristen: fristenPfad, telemedizin: telePfad, regelwerk: regelPfad };
    const lauf1 = pruefeQuellenHashes({ rootDir: tmp, rohdaten: {}, pfade, gespeicherteHashes: {} });
    assert.equal(lauf1.gestoppteFamilien.size, 0);
    assert.ok(lauf1.neueHashes.fristen);

    // End-to-End-Lauf mit eigenen Pfaden
    const planPfad = join(tmp, 'plan.json');
    const freigabePfad = join(tmp, 'freigabe.json');
    const sitemapPfad = join(tmp, 'sitemap-daten.xml');
    const laufPfad = join(tmp, '_lauf.json');
    writeFileSync(
      planPfad,
      JSON.stringify({ start: '2026-12-16', genel_pro_tag: 2, bereich_pro_tag: 8, rotation: ['podologie', 'physio', 'ergo', 'logo'], auffuellen: true }),
      'utf8'
    );
    writeFileSync(freigabePfad, JSON.stringify({ freigegeben: {} }), 'utf8');

    const e2eLauf = await fuehreLaufAus({
      rootDir: tmp,
      heute: '2026-12-16',
      pfade,
      planPfad,
      freigabePfad,
      datenDir,
      sitemapPfad,
      laufPfad,
    });
    assert.equal(e2eLauf.lauf.gestoppt.some(m => m.includes('fristen')), false);
    const allgHtmlPfad = join(datenDir, 'allgemein', 'heilmittel-fristen.html');
    assert.ok(existsSync(allgHtmlPfad), 'allgemein/heilmittel-fristen.html muss erzeugt werden');
    const allgHtmlUrsprung = readFileSync(allgHtmlPfad, 'utf8');
    const sitemap = readFileSync(sitemapPfad, 'utf8');
    assert.ok(sitemap.includes('/daten/allgemein/heilmittel-fristen.html'));

    // Änderung an fristen.json -> fristen stoppt im E2E-Lauf und bewahrt HTML, telemedizin bleibt aktiv
    writeFileSync(fristenPfad, JSON.stringify({ ...roh.fristen, geaendert: true }), 'utf8');
    const e2eStop = await fuehreLaufAus({
      rootDir: tmp,
      heute: '2026-12-17',
      pfade,
      planPfad,
      freigabePfad,
      datenDir,
      sitemapPfad,
      laufPfad,
    });
    assert.ok(e2eStop.lauf.gestoppt.some(m => m.includes('gestoppt: fristen')));
    // Im Fixture fehlen Positionsdateien; telemedizin ist daher schon im ersten Lauf gestoppt.
    // Entscheidend: die Änderung an fristen.json fügt nur den fristen-Stopp hinzu.
    const neueStopps = e2eStop.lauf.gestoppt.filter(m => !e2eLauf.lauf.gestoppt.includes(m));
    assert.deepEqual(neueStopps.map(m => m.split(' – ')[0]), ['gestoppt: fristen']);
    assert.equal(readFileSync(allgHtmlPfad, 'utf8'), allgHtmlUrsprung);

    // Isolierte Hash-Prüfung: Änderung an fristen.json -> nur fristen stoppt
    const stopAend = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopAend.gestoppteFamilien.has('fristen'));
    assert.equal(stopAend.gestoppteFamilien.has('telemedizin'), false);
    assert.equal(stopAend.gestoppteFamilien.has('blanko'), false);
    assert.ok(stopAend.meldungen.some(m => m.includes('gestoppt: fristen')));

    // Fehlende fristen.json -> fristen stoppt isoliert
    rmSync(fristenPfad);
    const stopFehlt = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopFehlt.gestoppteFamilien.has('fristen'));
    assert.equal(stopFehlt.gestoppteFamilien.has('telemedizin'), false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Leistungsbeschreibung-Familie: Seiten je Bereich, Positionsnummer-Spalte nur Ergo, Positionslink nur bei vorhandener Position, kein €, quelle_zeilen ausgeblendet', () => {
  const regelwerk = JSON.parse(readFileSync(standardQuellenPfade().regelwerk, 'utf8'));
  for (const key of ['ergo_anlage1', 'ergo_vertrag', 'logo_anlage1', 'logo_vertrag']) {
    const q = regelwerk?.quellen?.[key];
    const volltext = q?.volltext || '';
    assert.ok(volltext.length > 0, `${key} muss in regelwerk-meta.json gepflegt sein`);
    assert.ok(q?.link, `${key} muss einen Link in regelwerk-meta.json besitzen`);
    assert.equal(/Stand\s+\d{2}\.\d{2}\.\d{4}/.test(volltext), false, `${key} volltext darf kein „Stand TT.MM.JJJJ“ enthalten`);
  }

  const lbFixture = {
    _meta: {
      abgleich_am: '2026-12-16',
      quelle: 'Anlage 1 Leistungsbeschreibung zum Vertrag nach § 125 Abs. 1 SGB V',
      stand: '2026-07-01',
      gueltig_ab: '2026-07-01',
      quelldateien: ['ergo-anlage-1.txt', 'logo-anlage-1.txt'],
    },
    bereiche: {
      ergo: {
        uebersicht: {
          slug: 'ergotherapie/leistungsbeschreibung',
          titel: 'Leistungsbeschreibung Ergotherapie: Anlage 1 § 125-Vertrag',
          h1: 'Leistungsbeschreibung Ergotherapie (Anlage 1 § 125-Vertrag)',
          beschreibung: 'Leistungsbeschreibung Ergotherapie nach Anlage 1 (Kurzfassung).',
          tldr: 'Anlage 1 regelt Leistungen und Zeitvorgaben in der Ergotherapie (Kurzfassung).',
          tabelle_caption: 'Allgemeine Regeln laut Anlage 1 Ergotherapie',
          tabelle_hinweis: 'Kurzfassung ohne Gewähr.',
          punkte: [
            {
              thema: 'Dokumentation',
              inhalt: 'Leistungsdokumentation ist Teil der Zeitvorgabe (Kurzfassung).',
              fundstelle: 'Anlage 1 Abschnitt A',
              quelle_zeilen: 'LB-ERGO-1-10',
            },
            { thema: '', inhalt: 'Unvollständig', fundstelle: 'Anlage 1' },
          ],
          hinweise_listen: [
            { titel: 'Hinweise (Kurzfassung)', eintraege: ['Gilt je verordneter Leistung (Kurzfassung).'] },
            { titel: 'Leere Liste', eintraege: [''] },
          ],
          faq: [
            { frage: 'Frage 1?', antwort: 'Antwort 1 (Kurzfassung).' },
            { frage: 'Frage 2?', antwort: 'Antwort 2 (Kurzfassung).' },
            { frage: 'Frage 3?', antwort: 'Antwort 3 (Kurzfassung).' },
            { frage: 'Frage 4?', antwort: 'Antwort 4 (Kurzfassung).' },
            { frage: 'Frage 5?', antwort: 'Antwort 5 (Kurzfassung).' },
            { frage: 'Frage 6?', antwort: 'Überzählige Frage wird gekappt.' },
          ],
        },
        leistungen: [
          {
            schluessel: 'motorisch-funktionelle-behandlung',
            slug: 'ergotherapie/leistungsbeschreibung-motorisch-funktionelle-behandlung',
            titel: 'Motorisch-funktionelle Behandlung: Leistungsbeschreibung & Zeiten',
            h1: 'Motorisch-funktionelle Behandlung (Anlage 1 Ergotherapie)',
            beschreibung: 'Motorisch-funktionelle Behandlung nach Anlage 1 Ergotherapie (Kurzfassung).',
            tldr: 'Inhalte und Zeitvorgaben der motorisch-funktionellen Behandlung (Kurzfassung).',
            zeiten_caption: 'Zeitvorgaben laut Anlage 1',
            zeiten: [
              {
                leistung: 'Einzelbehandlung telemedizinisch',
                hpnr: '54122',
                angabe: '45 Minuten inkl. Doku (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 2.1',
                quelle_zeilen: 'LB-ERGO-20-25',
              },
              {
                leistung: 'Zweiter Verweis auf 54122 ohne Duplikat',
                hpnr: '54122',
                angabe: '45 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 2.1b',
                quelle_zeilen: 'LB-ERGO-26-27',
              },
              {
                leistung: 'Leistung ohne Positionsnummer',
                angabe: 'Richtwert je Einheit (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 2.2',
                quelle_zeilen: 'LB-ERGO-28-30',
              },
              {
                leistung: 'Position ohne Festpreis (54405)',
                hpnr: '54405',
                angabe: 'Nach Aufwand (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 2.3',
                quelle_zeilen: 'LB-ERGO-31-32',
              },
              {
                leistung: 'Veraltete Position (54999)',
                hpnr: '54999',
                angabe: '30 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 2.4',
                quelle_zeilen: 'LB-ERGO-33-34',
              },
              {
                leistung: 'Abgelaufene Position (54888)',
                hpnr: '54888',
                angabe: '30 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 2.5',
                quelle_zeilen: 'LB-ERGO-35-36',
              },
              {
                leistung: 'Künftige Position (54666)',
                hpnr: '54666',
                angabe: '30 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 2.6',
                quelle_zeilen: 'LB-ERGO-37-38',
              },
            ],
            tabelle_caption: 'Leistungsinhalte',
            tabelle_hinweis: 'Kurzfassung.',
            punkte: [
              {
                thema: 'Ziel',
                inhalt: 'Besserung motorischer Funktionen (Kurzfassung).',
                fundstelle: 'Anlage 1 Nr. 2',
                quelle_zeilen: 'LB-ERGO-40-45',
              },
            ],
            listen: [
              { titel: 'Maßnahmen (Kurzfassung)', eintraege: ['Übungsverfahren (Kurzfassung).'] },
            ],
            faq: [
              { frage: 'Dauer?', antwort: '45 Minuten (Kurzfassung).' },
              { frage: 'Frage 2?', antwort: 'Antwort 2.' },
              { frage: 'Frage 3?', antwort: 'Antwort 3.' },
              { frage: 'Frage 4?', antwort: 'Antwort 4.' },
              { frage: 'Frage 5?', antwort: 'Antwort 5.' },
              { frage: 'Frage 6?', antwort: 'Wird gekappt.' },
            ],
          },
          {
            schluessel: 'temporaere-schiene',
            slug: 'ergotherapie/leistungsbeschreibung-temporaere-schiene',
            titel: 'Temporäre Schiene: Leistungsbeschreibung (Anlage 1)',
            h1: 'Temporäre ergotherapeutische Schiene (Anlage 1)',
            beschreibung: 'Temporäre Schiene nach Anlage 1 Ergotherapie (Kurzfassung).',
            tldr: 'Anlage 1 beschreibt die Herstellung temporärer Schienen (Kurzfassung).',
            zeiten: [],
            tabelle_caption: 'Regelungen zur temporären Schiene',
            punkte: [
              {
                thema: 'Fertigung',
                inhalt: 'Individuelle Anpassung als ergänzende Maßnahme (Kurzfassung).',
                fundstelle: 'Anlage 1 Nr. 6',
                quelle_zeilen: 'LB-ERGO-60-65',
              },
            ],
            listen: [],
            faq: [{ frage: 'Wer fertigt an?', antwort: 'Die behandelnde Praxis (Kurzfassung).' }],
          },
          {
            schluessel: 'unvollstaendig',
            slug: 'ergotherapie/leistungsbeschreibung-unvollstaendig',
            titel: 'Unvollständig ohne TLDR',
            tldr: '',
            zeiten: [],
            punkte: [],
          },
        ],
      },
      logo: {
        uebersicht: {
          slug: 'logopaedie/leistungsbeschreibung',
          titel: 'Leistungsbeschreibung Logopädie: Anlage 1 § 125-Vertrag',
          h1: 'Leistungsbeschreibung Logopädie (Anlage 1 § 125-Vertrag)',
          beschreibung: 'Leistungsbeschreibung Logopädie nach Anlage 1 (Kurzfassung).',
          tldr: 'Anlage 1 regelt Leistungen und Zeitvorgaben in der Logopädie (Kurzfassung).',
          tabelle_caption: 'Allgemeine Regeln laut Anlage 1 Logopädie',
          punkte: [
            {
              thema: 'Rahmen',
              inhalt: 'Umfasst Vorbereitung, Therapie und Dokumentation (Kurzfassung).',
              fundstelle: 'Anlage 1 Abschnitt 1',
              quelle_zeilen: 'LB-LOGO-1-10',
            },
          ],
          hinweise_listen: [{ titel: 'Hinweise (Kurzfassung)', eintraege: ['Gilt je Einheit (Kurzfassung).'] }],
          faq: [{ frage: 'Inhalt?', antwort: 'Leistungsbeschreibung nach Anlage 1 (Kurzfassung).' }],
        },
        leistungen: [
          {
            schluessel: 'stimmtherapie',
            slug: 'logopaedie/leistungsbeschreibung-stimmtherapie',
            titel: 'Stimmtherapie: Leistungsbeschreibung & Zeiten (Anlage 1)',
            h1: 'Stimmtherapie (Anlage 1 Logopädie)',
            beschreibung: 'Stimmtherapie nach Anlage 1 Logopädie (Kurzfassung).',
            tldr: 'Inhalte und Zeitvorgaben der Stimmtherapie nach Anlage 1 (Kurzfassung).',
            zeiten_caption: 'Zeitvorgaben Stimmtherapie',
            zeiten: [
              {
                leistung: 'Einzeltherapie 30 Minuten',
                angabe: '30 Minuten Behandlungszeit (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 2.1',
                quelle_zeilen: 'LB-LOGO-20-25',
              },
            ],
            tabelle_caption: 'Leistungsinhalte Stimmtherapie',
            punkte: [
              {
                thema: 'Ziel',
                inhalt: 'Wiederherstellung der stimmlichen Kommunikationsfähigkeit (Kurzfassung).',
                fundstelle: 'Anlage 1 Nr. 2.1',
                quelle_zeilen: 'LB-LOGO-26-30',
              },
            ],
            listen: [{ titel: 'Verfahren (Kurzfassung)', eintraege: ['Stimmübungen (Kurzfassung).'] }],
            faq: [{ frage: 'Dauer?', antwort: '30, 45 oder 60 Minuten Einzeltherapie (Kurzfassung).' }],
          },
        ],
      },
    },
  };

  const ergoTestModul = {
    ERGO_PREISFENSTER: [
      {
        gueltig_ab: '2025-07-01',
        gueltig_bis: '2026-06-30',
        positionen: [
          { hpnr: '54888', label: 'Abgelaufene Position', preis: 30.0, zuzahlung: 3.0, dauer: '30', kat: 'Einzeltherapie' },
        ],
      },
      {
        gueltig_ab: '2026-07-01',
        gueltig_bis: '9999-12-31',
        positionen: [
          { hpnr: '54122', label: 'Motorisch-funktionelle Behandlung (telemedizinisch)', preis: 59.27, zuzahlung: 5.93, dauer: '45', kat: 'Einzeltherapie', telemed: true },
          { hpnr: '54405', label: 'Schiene ohne Festpreis', preis: null, zuzahlung: null, dauer: null, kat: 'Schiene' },
          { hpnr: '54999', label: 'Veraltete Position', preis: 40.0, zuzahlung: 4.0, dauer: '30', kat: 'Einzeltherapie', deprecated: true },
        ],
      },
      {
        gueltig_ab: '2027-01-01',
        gueltig_bis: '9999-12-31',
        positionen: [
          { hpnr: '54666', label: 'Künftige Position', preis: 50.0, zuzahlung: 5.0, dauer: '30', kat: 'Einzeltherapie' },
        ],
      },
    ],
  };

  const direkt = baueLeistungsbeschreibungSeiten(lbFixture, regelwerk, { ergo: ergoTestModul }, { heute: '2026-12-16' });
  assert.equal(direkt.length, 5, 'Erwartet 5 gültige Leistungsbeschreibung-Seiten (3 Ergo + 2 Logo)');

  const rohBasis = erstelleFixtureRohdaten();
  const roh = {
    ...rohBasis,
    ergo: ergoTestModul,
    massnahmen: {
      ...rohBasis.massnahmen,
      massnahmen: [
        ...rohBasis.massnahmen.massnahmen,
        {
          bereich: 'ergo',
          slug: 'ergotherapie/massnahme-motorisch-funktionelle-behandlung',
          titel: 'Motorisch-funktionelle Behandlung',
          paragraf: '§ 36',
          kurzfassung: 'Kurzfassung Motorisch-funktionelle Behandlung.',
          inhalte: ['Inhalt 1'],
          hinweise: ['Hinweis 1'],
        },
        {
          bereich: 'ergo',
          slug: 'ergotherapie/massnahme-therapieergaenzende-massnahmen',
          titel: 'Therapieergänzende Maßnahmen',
          paragraf: '§ 40',
          kurzfassung: 'Kurzfassung Therapieergänzende Maßnahmen.',
          inhalte: ['Inhalt 1'],
          hinweise: ['Hinweis 1'],
        },
        {
          bereich: 'logo',
          slug: 'logopaedie/massnahme-stimmtherapie',
          titel: 'Stimmtherapie',
          paragraf: '§ 31',
          kurzfassung: 'Kurzfassung Stimmtherapie.',
          inhalte: ['Inhalt 1'],
          hinweise: ['Hinweis 1'],
        },
      ],
    },
    leistungsbeschreibung: lbFixture,
    regelwerk,
  };

  const seiten = erzeugeSeitenModelle(roh, { heute: '2026-12-16' });
  const lbSeiten = seiten.filter(s => s.familie === 'leistungsbeschreibung');
  assert.equal(lbSeiten.length, 5);
  assert.deepEqual(
    lbSeiten.map(s => [s.slug, s.kategorie]).sort((a, b) => vergleicheStabil(a[0], b[0])),
    [
      ['ergotherapie/leistungsbeschreibung', 'ergo'],
      ['ergotherapie/leistungsbeschreibung-motorisch-funktionelle-behandlung', 'ergo'],
      ['ergotherapie/leistungsbeschreibung-temporaere-schiene', 'ergo'],
      ['logopaedie/leistungsbeschreibung', 'logo'],
      ['logopaedie/leistungsbeschreibung-stimmtherapie', 'logo'],
    ]
  );

  const alleMap = new Map(seiten.map(s => [s.slug, s]));
  const ergoUeb = lbSeiten.find(s => s.slug === 'ergotherapie/leistungsbeschreibung');
  assert.deepEqual(ergoUeb.tabellen[0].kopf, ['Regelungsbereich', 'Regelung laut Anlage 1 (Kurzfassung)', 'Fundstelle']);
  assert.equal(ergoUeb.tabellen[0].zeilen.length, 1, 'Unvollständiger Punkt muss gefiltert werden');
  assert.equal(ergoUeb.listen.length, 1, 'Leere Liste muss gefiltert werden');
  assert.equal(ergoUeb.faq.length, 5, 'FAQ darf maximal 5 Einträge enthalten');
  assert.deepEqual(ergoUeb.verwandt, [
    'ergotherapie/leistungsbeschreibung-motorisch-funktionelle-behandlung',
    'ergotherapie/leistungsbeschreibung-temporaere-schiene',
  ]);

  const ergoMf = lbSeiten.find(s => s.slug === 'ergotherapie/leistungsbeschreibung-motorisch-funktionelle-behandlung');
  assert.equal(ergoMf.tabellen.length, 2);
  assert.deepEqual(ergoMf.tabellen[0].kopf, ['Leistung', 'Positionsnummer', 'Zeitvorgabe laut Anlage 1 (Kurzfassung)', 'Fundstelle']);
  assert.equal(ergoMf.tabellen[0].zeilen[2][1], '–', 'Fehlende hpnr muss als „–“ dargestellt werden');
  assert.deepEqual(ergoMf.tabellen[1].kopf, ['Regelungsbereich', 'Regelung laut Anlage 1 (Kurzfassung)', 'Fundstelle']);
  assert.equal(ergoMf.faq.length, 5, 'FAQ darf maximal 5 Einträge enthalten');
  assert.ok(ergoMf.verwandt.includes('ergotherapie/leistungsbeschreibung'));
  assert.ok(ergoMf.verwandt.includes('ergotherapie/massnahme-motorisch-funktionelle-behandlung'));
  assert.equal(
    ergoMf.verwandt.filter(v => v === 'ergotherapie/positionsnummer-54122').length,
    1,
    'Vorhandene Ergo-Position 54122 darf genau einmal verlinkt werden'
  );
  for (const ausgeschlossen of ['54405', '54999', '54888', '54666']) {
    assert.equal(
      ergoMf.verwandt.includes(`ergotherapie/positionsnummer-${ausgeschlossen}`),
      false,
      `Nicht vorhandene/ungültige/deprecated Position ${ausgeschlossen} darf nicht verlinkt werden`
    );
  }

  const ergoSchiene = lbSeiten.find(s => s.slug === 'ergotherapie/leistungsbeschreibung-temporaere-schiene');
  assert.equal(ergoSchiene.tabellen.length, 1, 'Leere zeiten-Liste darf keine Zeitentabelle erzeugen');
  assert.ok(ergoSchiene.verwandt.includes('ergotherapie/massnahme-therapieergaenzende-massnahmen'));

  const logoStimm = lbSeiten.find(s => s.slug === 'logopaedie/leistungsbeschreibung-stimmtherapie');
  assert.equal(logoStimm.tabellen.length, 2);
  assert.deepEqual(
    logoStimm.tabellen[0].kopf,
    ['Leistung', 'Zeitvorgabe laut Anlage 1 (Kurzfassung)', 'Fundstelle'],
    'Logo darf keine Positionsnummer-Spalte enthalten'
  );
  assert.ok(logoStimm.verwandt.includes('logopaedie/leistungsbeschreibung'));
  assert.ok(logoStimm.verwandt.includes('logopaedie/massnahme-stimmtherapie'));

  for (const s of lbSeiten) {
    assert.equal(s.datenfamilie, 'leistungsbeschreibung');
    assert.equal(s.cta_typ, 'sanft');
    assert.equal(s.quellen.length, 2, `Anlage 1 + Vertrag erwartet auf ${s.slug}`);

    const serialisiert = JSON.stringify(s);
    assert.equal(serialisiert.includes('quelle_zeilen'), false, `quelle_zeilen darf nicht im Modell von ${s.slug} stehen`);
    assert.equal(serialisiert.includes('LB-ERGO-1-10'), false);
    assert.equal(serialisiert.includes('LB-LOGO-20-25'), false);

    const html = renderSeite(s, { freigegebeneMap: alleMap });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: false,
      istIcdSeite: false,
      ctaTyp: 'sanft',
    });
    assert.ok(html.includes('Kurzfassung'), `Kurzfassung-Kennzeichnung fehlt auf ${s.slug}`);
    assert.equal(html.includes('€'), false, `Keine Preisangabe (€) auf ${s.slug} erlaubt`);
    assert.equal(html.includes('quelle_zeilen'), false);
    assert.equal(html.includes('LB-ERGO-1-10'), false);
  }

  const ergoMfHtml = renderSeite(ergoMf, { freigegebeneMap: alleMap });
  assert.ok(ergoMfHtml.includes('/daten/ergotherapie/positionsnummer-54122.html'));
  assert.ok(ergoMfHtml.includes('/daten/ergotherapie/massnahme-motorisch-funktionelle-behandlung.html'));
  assert.equal(ergoMfHtml.includes('/daten/ergotherapie/positionsnummer-54405.html'), false);
  assert.equal(ergoMfHtml.includes('/daten/ergotherapie/positionsnummer-54999.html'), false);
  assert.equal(ergoMfHtml.includes('/daten/ergotherapie/positionsnummer-54888.html'), false);
  assert.equal(ergoMfHtml.includes('/daten/ergotherapie/positionsnummer-54666.html'), false);

  // Fallback ohne regelwerk.quellen
  const ohneRegelwerk = baueLeistungsbeschreibungSeiten(lbFixture, {}, { ergo: ergoTestModul }, { heute: '2026-12-16' });
  assert.equal(ohneRegelwerk.length, 5);
  assert.ok(ohneRegelwerk.every(s => s.quellen.length === 2 && s.quellen.every(q => q.herausgeber && q.titel)));

  // Familie über gestoppteFamilien abschaltbar
  const ohneLb = erzeugeSeitenModelle(roh, {
    heute: '2026-12-16',
    gestoppteFamilien: new Set(['leistungsbeschreibung']),
  });
  assert.equal(ohneLb.some(s => s.datenfamilie === 'leistungsbeschreibung'), false);
  assert.ok(ohneLb.some(s => s.familie === 'fristen'));
});

test('Bremse: Hash-Stopp für leistungsbeschreibung stoppt nur leistungsbeschreibung', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-leistungsbeschreibung-bremse-'));
  try {
    const datenDir = join(tmp, 'daten');
    mkdirSync(datenDir, { recursive: true });
    const lbPfad = join(tmp, 'leistungsbeschreibung.json');
    const telePfad = join(tmp, 'telemedizin.json');
    const regelPfad = join(tmp, 'regelwerk-meta.json');
    const roh = erstelleFixtureRohdaten();
    writeFileSync(lbPfad, JSON.stringify(roh.leistungsbeschreibung), 'utf8');
    writeFileSync(telePfad, JSON.stringify(roh.telemedizin), 'utf8');
    writeFileSync(regelPfad, readFileSync(standardQuellenPfade().regelwerk, 'utf8'), 'utf8');

    const pfade = { leistungsbeschreibung: lbPfad, telemedizin: telePfad, regelwerk: regelPfad };
    const lauf1 = pruefeQuellenHashes({ rootDir: tmp, rohdaten: {}, pfade, gespeicherteHashes: {} });
    assert.equal(lauf1.gestoppteFamilien.size, 0);
    assert.ok(lauf1.neueHashes.leistungsbeschreibung);

    // End-to-End-Lauf mit eigenen Pfaden
    const planPfad = join(tmp, 'plan.json');
    const freigabePfad = join(tmp, 'freigabe.json');
    const sitemapPfad = join(tmp, 'sitemap-daten.xml');
    const laufPfad = join(tmp, '_lauf.json');
    writeFileSync(
      planPfad,
      JSON.stringify({ start: '2026-12-16', genel_pro_tag: 0, bereich_pro_tag: 8, rotation: ['podologie', 'physio', 'ergo', 'logo'], auffuellen: true }),
      'utf8'
    );
    writeFileSync(freigabePfad, JSON.stringify({ freigegeben: {} }), 'utf8');

    const e2eLauf = await fuehreLaufAus({
      rootDir: tmp,
      heute: '2026-12-16',
      pfade,
      planPfad,
      freigabePfad,
      datenDir,
      sitemapPfad,
      laufPfad,
    });
    assert.equal(e2eLauf.lauf.gestoppt.some(m => m.includes('leistungsbeschreibung')), false);
    const uebHtmlPfad = join(datenDir, 'ergotherapie', 'leistungsbeschreibung.html');
    assert.ok(existsSync(uebHtmlPfad), 'ergotherapie/leistungsbeschreibung.html muss erzeugt werden');
    const uebHtmlUrsprung = readFileSync(uebHtmlPfad, 'utf8');
    const sitemap = readFileSync(sitemapPfad, 'utf8');
    assert.ok(sitemap.includes('/daten/ergotherapie/leistungsbeschreibung.html'));

    // Änderung an leistungsbeschreibung.json -> nur der Stopp leistungsbeschreibung kommt hinzu, HTML bleibt bewahrt
    writeFileSync(lbPfad, JSON.stringify({ ...roh.leistungsbeschreibung, geaendert: true }), 'utf8');
    const e2eStop = await fuehreLaufAus({
      rootDir: tmp,
      heute: '2026-12-17',
      pfade,
      planPfad,
      freigabePfad,
      datenDir,
      sitemapPfad,
      laufPfad,
    });
    assert.ok(e2eStop.lauf.gestoppt.some(m => m.includes('gestoppt: leistungsbeschreibung')));
    // Im Fixture fehlen Positionsdateien; telemedizin ist daher schon im ersten Lauf gestoppt.
    // Entscheidend: die Änderung an leistungsbeschreibung.json fügt nur den leistungsbeschreibung-Stopp hinzu.
    const neueStopps = e2eStop.lauf.gestoppt.filter(m => !e2eLauf.lauf.gestoppt.includes(m));
    assert.deepEqual(neueStopps.map(m => m.split(' – ')[0]), ['gestoppt: leistungsbeschreibung']);
    assert.equal(readFileSync(uebHtmlPfad, 'utf8'), uebHtmlUrsprung);

    // Isolierte Hash-Prüfung: Änderung an leistungsbeschreibung.json -> nur leistungsbeschreibung stoppt
    const stopAend = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopAend.gestoppteFamilien.has('leistungsbeschreibung'));
    assert.equal(stopAend.gestoppteFamilien.has('telemedizin'), false);
    assert.equal(stopAend.gestoppteFamilien.has('fristen'), false);
    assert.ok(stopAend.meldungen.some(m => m.includes('gestoppt: leistungsbeschreibung')));

    // Fehlende leistungsbeschreibung.json -> leistungsbeschreibung stoppt isoliert
    rmSync(lbPfad);
    const stopFehlt = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopFehlt.gestoppteFamilien.has('leistungsbeschreibung'));
    assert.equal(stopFehlt.gestoppteFamilien.has('telemedizin'), false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Leistungsbeschreibung Physio/Podologie: X-Platzhalter-Auflösung, Positionslinks nur bei vorhandener Position, Maßnahmen-Links, Quellen je Anlage, quelle_zeilen ausgeblendet', () => {
  const regelwerk = JSON.parse(readFileSync(standardQuellenPfade().regelwerk, 'utf8'));
  for (const key of ['physio_anlage1', 'physio_vertrag', 'podo_anlage1a', 'podo_anlage1c', 'podo_vertrag']) {
    const q = regelwerk?.quellen?.[key];
    const volltext = q?.volltext || '';
    assert.ok(volltext.length > 0, `${key} muss in regelwerk-meta.json gepflegt sein`);
    assert.ok(q?.link, `${key} muss einen Link in regelwerk-meta.json besitzen`);
    assert.equal(/Stand\s+\d{2}\.\d{2}\.\d{4}/.test(volltext), false, `${key} volltext darf kein „Stand TT.MM.JJJJ“ enthalten`);
  }

  const lbFixture = {
    _meta: {
      abgleich_am: '2026-12-16',
      quelle: 'Anlage 1 Leistungsbeschreibung zum Vertrag nach § 125 Abs. 1 SGB V',
      stand: '2026-12-01',
      gueltig_ab: '2026-12-01',
      quelldateien: ['physio-anlage-1.txt', 'podo-anlage-1a.txt', 'podo-anlage-1c.txt'],
    },
    bereiche: {
      podologie: {
        uebersicht: {
          slug: 'podologie/leistungsbeschreibung',
          titel: 'Leistungsbeschreibung Podologie: Anlage 1a & 1c § 125-Vertrag',
          h1: 'Leistungsbeschreibung Podologie (Anlage 1a und 1c § 125-Vertrag)',
          beschreibung: 'Leistungsbeschreibung Podologie nach Anlage 1a und 1c (Kurzfassung).',
          tldr: 'Anlage 1a regelt podologische Therapie, Anlage 1c Nagelkorrekturspangen (Kurzfassung).',
          tabelle_caption: 'Allgemeine Regeln laut Anlage 1a/1c Podologie',
          punkte: [
            {
              thema: 'Grundsatz',
              inhalt: 'Trennung zwischen Anlage 1a und Anlage 1c (Kurzfassung).',
              fundstelle: 'Anlage 1a Teil 1; Anlage 1c',
              quelle_zeilen: 'LB-PODO-UEB-1-10',
            },
          ],
          hinweise_listen: [{ titel: 'Hinweise (Kurzfassung)', eintraege: ['Dokumentation je Sitzung (Kurzfassung).'] }],
          faq: [{ frage: 'Welche Anlagen gibt es?', antwort: 'Anlage 1a und Anlage 1c (Kurzfassung).' }],
        },
        leistungen: [
          {
            schluessel: 'hornhautabtragung',
            slug: 'podologie/leistungsbeschreibung-hornhautabtragung',
            titel: 'Hornhautabtragung: Leistungsbeschreibung & Zeiten (Anlage 1a)',
            h1: 'Hornhautabtragung (Anlage 1a Podologie)',
            beschreibung: 'Hornhautabtragung laut Anlage 1a Podologie (Kurzfassung).',
            tldr: 'Anlage 1a beschreibt Inhalte der Hornhautabtragung (Kurzfassung).',
            zeiten_caption: 'Zeitvorgaben Hornhautabtragung',
            zeiten: [
              {
                leistung: 'Podologische Behandlung (klein)',
                hpnr: '78010',
                angabe: '35 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1a Nr. 1',
                quelle_zeilen: 'LB-PODO-HH-1-5',
              },
              {
                leistung: 'Nicht vorhandene Position (78020)',
                hpnr: '78020',
                angabe: '50 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1a Nr. 2',
                quelle_zeilen: 'LB-PODO-HH-6-9',
              },
              {
                leistung: 'Leistung ohne Positionsnummer',
                angabe: 'Im Rahmen der Behandlung (Kurzfassung)',
                fundstelle: 'Anlage 1a Nr. 3',
                quelle_zeilen: 'LB-PODO-HH-10-12',
              },
            ],
            tabelle_caption: 'Inhalte Hornhautabtragung',
            punkte: [
              {
                thema: 'Ziel',
                inhalt: 'Schonende Abtragung verdickter Hornhaut (Kurzfassung).',
                fundstelle: 'Anlage 1a Nr. 1',
                quelle_zeilen: 'LB-PODO-HH-13-18',
              },
            ],
            listen: [{ titel: 'Bestandteile (Kurzfassung)', eintraege: ['Inspektion (Kurzfassung).'] }],
            faq: [{ frage: 'Welche Anlage gilt?', antwort: 'Anlage 1a Podologie (Kurzfassung).' }],
          },
          {
            schluessel: 'nagelspangenbehandlung',
            slug: 'podologie/leistungsbeschreibung-nagelspangenbehandlung',
            titel: 'Nagelspangenbehandlung: Leistungsbeschreibung & Zeiten (Anlage 1c)',
            h1: 'Nagelspangenbehandlung (Anlage 1c Podologie)',
            beschreibung: 'Nagelspangenbehandlung laut Anlage 1c Podologie (Kurzfassung).',
            tldr: 'Anlage 1c beschreibt die Nagelspangenbehandlung (Kurzfassung).',
            zeiten_caption: 'Zeitvorgaben Nagelspangenbehandlung',
            zeiten: [
              {
                leistung: 'Nagelspangenbehandlung (X8610)',
                hpnr: 'X8610',
                angabe: '45 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1c Nr. 2',
                quelle_zeilen: 'LB-PODO-NS-1-5',
              },
              {
                leistung: 'Doppelverweis auf 78610 ohne Duplikat',
                hpnr: '78610',
                angabe: '45 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1c Nr. 2b',
                quelle_zeilen: 'LB-PODO-NS-6-8',
              },
              {
                leistung: 'Veraltete Position (78210)',
                hpnr: '78210',
                angabe: 'Altregelung (Kurzfassung)',
                fundstelle: 'Anlage 1b',
                quelle_zeilen: 'LB-PODO-NS-9-10',
              },
            ],
            tabelle_caption: 'Inhalte Nagelspangenbehandlung',
            punkte: [
              {
                thema: 'Ziel',
                inhalt: 'Entlastung des Nagelfalzes (Kurzfassung).',
                fundstelle: 'Anlage 1c Nr. 2',
                quelle_zeilen: 'LB-PODO-NS-11-16',
              },
            ],
            listen: [{ titel: 'Hinweise (Kurzfassung)', eintraege: ['Dokumentation (Kurzfassung).'] }],
            faq: [{ frage: 'Welche Anlage gilt?', antwort: 'Anlage 1c Podologie (Kurzfassung).' }],
          },
          {
            schluessel: 'nagelspange-erstbefund',
            slug: 'podologie/leistungsbeschreibung-nagelspange-erstbefund',
            titel: 'Nagelspange Erstbefund: Leistungsbeschreibung (Anlage 1c)',
            h1: 'Nagelspange Erstbefund (Anlage 1c Podologie)',
            beschreibung: 'Erstbefund bei Nagelkorrekturspangen laut Anlage 1c (Kurzfassung).',
            tldr: 'Anlage 1c regelt die Erstbefundung vor Anlage der Spange (Kurzfassung).',
            zeiten_caption: 'Zeitvorgaben Erstbefund',
            zeiten: [
              {
                leistung: 'Erstbefundung groß (fehlt im Testmodul)',
                hpnr: '78100',
                angabe: '45 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1c Nr. 1',
                quelle_zeilen: 'LB-PODO-EB-1-4',
              },
            ],
            punkte: [],
            faq: [{ frage: 'Wann erfolgt der Erstbefund?', antwort: 'Vor Beginn der Spangentherapie (Kurzfassung).' }],
          },
        ],
      },
      physio: {
        uebersicht: {
          slug: 'physiotherapie/leistungsbeschreibung',
          titel: 'Leistungsbeschreibung Physiotherapie: Anlage 1 § 125-Vertrag',
          h1: 'Leistungsbeschreibung Physiotherapie (Anlage 1 § 125-Vertrag)',
          beschreibung: 'Leistungsbeschreibung Physiotherapie nach Anlage 1 (Kurzfassung).',
          tldr: 'Anlage 1 regelt Leistungen und Richtwerte in der Physiotherapie (Kurzfassung).',
          tabelle_caption: 'Allgemeine Regeln laut Anlage 1 Physiotherapie',
          punkte: [
            {
              thema: 'Grundsatz',
              inhalt: 'Dokumentation und Befundung als Leistungsbestandteil (Kurzfassung).',
              fundstelle: 'Anlage 1 Teil 1',
              quelle_zeilen: 'LB-PHYS-UEB-1-10',
            },
          ],
          hinweise_listen: [{ titel: 'Hinweise (Kurzfassung)', eintraege: ['Gilt je Verordnung (Kurzfassung).'] }],
          faq: [{ frage: 'Was regelt Anlage 1?', antwort: 'Inhalte und Zeitvorgaben (Kurzfassung).' }],
        },
        leistungen: [
          {
            schluessel: 'massagetherapie',
            slug: 'physiotherapie/leistungsbeschreibung-massagetherapie',
            titel: 'Massagetherapie: Leistungsbeschreibung & Zeiten (Anlage 1)',
            h1: 'Massagetherapie (Anlage 1 Physiotherapie)',
            beschreibung: 'Massagetherapie nach Anlage 1 Physiotherapie (Kurzfassung).',
            tldr: 'Anlage 1 beschreibt Inhalte und Zeitvorgaben der Massagetherapie (Kurzfassung).',
            zeiten_caption: 'Zeitvorgaben Massagetherapie',
            zeiten: [
              {
                leistung: 'Klassische Massagetherapie (KMT)',
                hpnr: 'X0106',
                angabe: '15–20 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 1.1',
                quelle_zeilen: 'LB-PHYS-MT-1-5',
              },
              {
                leistung: 'Zweiter Verweis auf X0106 ohne Duplikat',
                hpnr: 'X0106',
                angabe: '15–20 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 1.1b',
                quelle_zeilen: 'LB-PHYS-MT-6-7',
              },
              {
                leistung: 'Nicht vorhandene Position (X0102)',
                hpnr: 'X0102',
                angabe: '15–20 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 1.2',
                quelle_zeilen: 'LB-PHYS-MT-8-9',
              },
              {
                leistung: 'Veraltete Position (X0999)',
                hpnr: 'X0999',
                angabe: '20 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 1.3',
                quelle_zeilen: 'LB-PHYS-MT-10-11',
              },
              {
                leistung: 'Künftige Position (X0666)',
                hpnr: 'X0666',
                angabe: '20 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 1.4',
                quelle_zeilen: 'LB-PHYS-MT-12-13',
              },
              {
                leistung: 'Position ohne Festpreis (X0444)',
                hpnr: 'X0444',
                angabe: 'Nach Vereinbarung (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 1.5',
                quelle_zeilen: 'LB-PHYS-MT-14-15',
              },
            ],
            tabelle_caption: 'Inhalte Massagetherapie',
            punkte: [
              {
                thema: 'Ziel',
                inhalt: 'Tonusregulierung und Durchblutungsförderung (Kurzfassung).',
                fundstelle: 'Anlage 1 Nr. 1',
                quelle_zeilen: 'LB-PHYS-MT-16-20',
              },
            ],
            listen: [{ titel: 'Bestandteile (Kurzfassung)', eintraege: ['Grifftechniken (Kurzfassung).'] }],
            faq: [{ frage: 'Wie lang dauert KMT?', antwort: '15 bis 20 Minuten Richtwert (Kurzfassung).' }],
          },
          {
            schluessel: 'manuelle-lymphdrainage',
            slug: 'physiotherapie/leistungsbeschreibung-manuelle-lymphdrainage',
            titel: 'Manuelle Lymphdrainage: Leistungsbeschreibung (Anlage 1)',
            h1: 'Manuelle Lymphdrainage (Anlage 1 Physiotherapie)',
            beschreibung: 'Manuelle Lymphdrainage nach Anlage 1 Physiotherapie (Kurzfassung).',
            tldr: 'Anlage 1 beschreibt MLD 30, 45 und 60 Minuten (Kurzfassung).',
            zeiten: [
              {
                leistung: 'MLD-30 ohne vorhandene Testposition',
                hpnr: 'X0205',
                angabe: '30 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 2',
                quelle_zeilen: 'LB-PHYS-MLD-1-4',
              },
            ],
            punkte: [],
            faq: [{ frage: 'Welche Zeiten gibt es?', antwort: '30, 45 oder 60 Minuten (Kurzfassung).' }],
          },
          {
            schluessel: 'krankengymnastik',
            slug: 'physiotherapie/leistungsbeschreibung-krankengymnastik',
            titel: 'Krankengymnastik: Leistungsbeschreibung & Zeiten (Anlage 1)',
            h1: 'Krankengymnastik (Anlage 1 Physiotherapie)',
            beschreibung: 'Krankengymnastik nach Anlage 1 Physiotherapie (Kurzfassung).',
            tldr: 'Anlage 1 beschreibt KG Einzel und Geburtsvorbereitung (Kurzfassung).',
            zeiten: [
              {
                leistung: 'Allgemeine Krankengymnastik (KG)',
                hpnr: 'X0501',
                angabe: '15–25 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 3',
                quelle_zeilen: 'LB-PHYS-KG-1-4',
              },
              {
                leistung: 'Geburtsvorbereitung Gruppe (bereits 5-stellig)',
                hpnr: '21901',
                angabe: '60 Minuten (Kurzfassung)',
                fundstelle: 'Anlage 1 Nr. 3b',
                quelle_zeilen: 'LB-PHYS-KG-5-8',
              },
            ],
            punkte: [],
            faq: [{ frage: 'Welche Dauer gilt für KG?', antwort: '15 bis 25 Minuten (Kurzfassung).' }],
          },
        ],
      },
    },
  };

  const podoTestModul = {
    PODOLOGIE_POSITIONS_2025: [
      { hpnr: '78010', label: 'Podologische Behandlung (klein)', preis: 35.16, zuzahlung: 3.52, dauer: '35', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30' },
    ],
    PODOLOGIE_POSITIONS_2026: [
      { hpnr: '78010', label: 'Podologische Behandlung (klein)', preis: 36.1, zuzahlung: 3.61, dauer: '35', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
      { hpnr: '78610', label: 'Nagelspangenbehandlung', preis: 57.2, zuzahlung: 5.72, dauer: '45', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
      { hpnr: '78210', label: 'Anpassung Ross-Fraser-Spange', preis: 101.65, zuzahlung: 10.17, dauer: '90', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31', deprecated: true },
    ],
  };

  const physioTestModul = {
    resolvePositionsnummer: fixtureResolvePositionsnummer,
    PHYSIO_PREISFENSTER: [
      {
        gueltig_ab: '2026-01-01',
        gueltig_bis: '2026-12-31',
        positionen: [
          { x: 'X0106', label: 'Klassische Massagetherapie (KMT)', preis: 21.63, zuzahlung: 2.16, dauer: '15-20' },
          { x: 'X0501', label: 'Allgemeine Krankengymnastik (KG) Einzel', preis: 29.63, zuzahlung: 2.96, dauer: '15-25' },
          { x: '21901', label: 'Geburtsvorbereitung Gruppe', preis: 11.4, zuzahlung: null, dauer: '60' },
          { x: 'X0999', label: 'Veraltete Position', preis: 10.0, zuzahlung: 1.0, dauer: '20', deprecated: true },
          { x: 'X0444', label: 'Position ohne Festpreis', preis: null, zuzahlung: null, dauer: null },
        ],
      },
      {
        gueltig_ab: '2027-01-01',
        gueltig_bis: '9999-12-31',
        positionen: [
          { x: 'X0666', label: 'Künftige Position', preis: 30.0, zuzahlung: 3.0, dauer: '20' },
        ],
      },
    ],
  };

  const direkt = baueLeistungsbeschreibungSeiten(
    lbFixture,
    regelwerk,
    { podologie: podoTestModul, physio: physioTestModul },
    { heute: '2026-12-16' }
  );
  assert.equal(direkt.length, 8, 'Erwartet 8 gültige Seiten (4 Podologie + 4 Physio)');
  assert.deepEqual(
    direkt.map(s => s.slug),
    [
      'podologie/leistungsbeschreibung',
      'podologie/leistungsbeschreibung-hornhautabtragung',
      'podologie/leistungsbeschreibung-nagelspangenbehandlung',
      'podologie/leistungsbeschreibung-nagelspange-erstbefund',
      'physiotherapie/leistungsbeschreibung',
      'physiotherapie/leistungsbeschreibung-massagetherapie',
      'physiotherapie/leistungsbeschreibung-manuelle-lymphdrainage',
      'physiotherapie/leistungsbeschreibung-krankengymnastik',
    ],
    'Reihenfolge muss Podologie vor Physio sein'
  );

  // Auch PODOLOGIE_PREISFENSTER-Format wie in hpnr-Familie wird unterstützt
  const direktPodoFenster = baueLeistungsbeschreibungSeiten(
    lbFixture,
    regelwerk,
    {
      podologie: {
        PODOLOGIE_PREISFENSTER: [
          {
            gueltig_ab: '2026-07-01',
            gueltig_bis: '9999-12-31',
            positionen: podoTestModul.PODOLOGIE_POSITIONS_2026,
          },
        ],
      },
      physio: physioTestModul,
    },
    { heute: '2026-12-16' }
  );
  assert.ok(
    direktPodoFenster
      .find(s => s.slug === 'podologie/leistungsbeschreibung-nagelspangenbehandlung')
      .verwandt.includes('podologie/positionsnummer-78610')
  );

  const rohBasis = erstelleFixtureRohdaten();
  const roh = {
    ...rohBasis,
    podologie: podoTestModul,
    physio: physioTestModul,
    massnahmen: {
      ...rohBasis.massnahmen,
      massnahmen: [
        ...rohBasis.massnahmen.massnahmen,
        {
          bereich: 'podologie',
          slug: 'podologie/massnahme-nagelspangenbehandlung',
          titel: 'Nagelspangenbehandlung (Orthonyxiespange)',
          paragraf: '§ 28b',
          kurzfassung: 'Kurzfassung Nagelspangenbehandlung.',
          inhalte: ['Inhalt 1'],
          hinweise: ['Hinweis 1'],
        },
        {
          bereich: 'physio',
          slug: 'physiotherapie/massnahme-massagetherapie',
          titel: 'Massagetherapie (inkl. Manuelle Lymphdrainage)',
          paragraf: '§ 18',
          kurzfassung: 'Kurzfassung Massagetherapie.',
          inhalte: ['Inhalt 1'],
          hinweise: ['Hinweis 1'],
        },
      ],
    },
    leistungsbeschreibung: lbFixture,
    regelwerk,
  };

  const seiten = erzeugeSeitenModelle(roh, { heute: '2026-12-16' });
  const lbSeiten = seiten.filter(s => s.familie === 'leistungsbeschreibung');
  assert.equal(lbSeiten.length, 8);

  const alleMap = new Map(seiten.map(s => [s.slug, s]));

  // Podologie Übersicht: alle 3 Quellen (Anlage 1a + Anlage 1c + Vertrag)
  const podoUeb = lbSeiten.find(s => s.slug === 'podologie/leistungsbeschreibung');
  assert.equal(podoUeb.quellen.length, 3);
  assert.ok(podoUeb.quellen.some(q => q.volltext === regelwerk.quellen.podo_anlage1a.volltext));
  assert.ok(podoUeb.quellen.some(q => q.volltext === regelwerk.quellen.podo_anlage1c.volltext));
  assert.ok(podoUeb.quellen.some(q => q.volltext === regelwerk.quellen.podo_vertrag.volltext));

  // Podologie Hornhautabtragung: Anlage 1a + Vertrag, 78010 unverändert & verlinkt, 78020 nicht verlinkt, Maßnahmen-Link
  const podoHh = lbSeiten.find(s => s.slug === 'podologie/leistungsbeschreibung-hornhautabtragung');
  assert.deepEqual(podoHh.tabellen[0].kopf, ['Leistung', 'Positionsnummer', 'Zeitvorgabe laut Anlage 1 (Kurzfassung)', 'Fundstelle']);
  assert.equal(podoHh.tabellen[0].zeilen[0][1], '78010');
  assert.equal(podoHh.tabellen[0].zeilen[2][1], '–');
  assert.equal(podoHh.quellen.length, 2);
  assert.ok(podoHh.quellen.some(q => q.volltext === regelwerk.quellen.podo_anlage1a.volltext));
  assert.ok(podoHh.quellen.some(q => q.volltext === regelwerk.quellen.podo_vertrag.volltext));
  assert.equal(podoHh.quellen.some(q => q.volltext === regelwerk.quellen.podo_anlage1c.volltext), false);
  assert.ok(podoHh.verwandt.includes('podologie/leistungsbeschreibung'));
  assert.ok(podoHh.verwandt.includes('podologie/massnahme-podologische-therapie'));
  assert.ok(podoHh.verwandt.includes('podologie/positionsnummer-78010'));
  assert.equal(podoHh.verwandt.includes('podologie/positionsnummer-78020'), false);

  // Podologie Nagelspangenbehandlung: Anlage 1c + Vertrag, X8610 -> 78610 aufgelöst & genau 1x verlinkt, 78210 ausgeschlossen
  const podoNs = lbSeiten.find(s => s.slug === 'podologie/leistungsbeschreibung-nagelspangenbehandlung');
  assert.equal(podoNs.tabellen[0].zeilen[0][1], '78610', 'X8610 muss auf 78610 aufgelöst werden');
  assert.equal(podoNs.quellen.length, 2);
  assert.ok(podoNs.quellen.some(q => q.volltext === regelwerk.quellen.podo_anlage1c.volltext));
  assert.ok(podoNs.quellen.some(q => q.volltext === regelwerk.quellen.podo_vertrag.volltext));
  assert.equal(podoNs.quellen.some(q => q.volltext === regelwerk.quellen.podo_anlage1a.volltext), false);
  assert.ok(podoNs.verwandt.includes('podologie/massnahme-nagelspangenbehandlung'));
  assert.equal(podoNs.verwandt.filter(v => v === 'podologie/positionsnummer-78610').length, 1);
  assert.equal(podoNs.verwandt.includes('podologie/positionsnummer-78210'), false);

  // Podologie nagelspange-erstbefund: Anlage 1c + Vertrag, Maßnahmen-Link auf nagelspangenbehandlung, 78100 nicht im Testmodul
  const podoEb = lbSeiten.find(s => s.slug === 'podologie/leistungsbeschreibung-nagelspange-erstbefund');
  assert.equal(podoEb.quellen.length, 2);
  assert.ok(podoEb.quellen.some(q => q.volltext === regelwerk.quellen.podo_anlage1c.volltext));
  assert.ok(podoEb.verwandt.includes('podologie/massnahme-nagelspangenbehandlung'));
  assert.equal(podoEb.verwandt.includes('podologie/positionsnummer-78100'), false);

  // Physio Massagetherapie: Zelle nur X0106, Präfix-Erklärung einmal im Tabellenhinweis, Link auf 20106 (genau 1x), fehlende/deprecated/future/null ausgeschlossen
  const physioMt = lbSeiten.find(s => s.slug === 'physiotherapie/leistungsbeschreibung-massagetherapie');
  assert.deepEqual(physioMt.tabellen[0].kopf, ['Leistung', 'Positionsnummer', 'Zeitvorgabe laut Anlage 1 (Kurzfassung)', 'Fundstelle']);
  assert.equal(physioMt.tabellen[0].zeilen[0][1], 'X0106');
  assert.ok(
    String(physioMt.tabellen[0].hinweis || '').includes('Präfix 2 = Physiotherapeut, 1 = Masseur, 6 = Krankenhaus, 8 = Kurort'),
    'Präfix-Erklärung fehlt im Tabellenhinweis'
  );
  assert.ok(physioMt.verwandt.includes('physiotherapie/leistungsbeschreibung'));
  assert.ok(physioMt.verwandt.includes('physiotherapie/massnahme-massagetherapie'));
  assert.equal(physioMt.verwandt.filter(v => v === 'physiotherapie/positionsnummer-20106').length, 1);
  for (const ausgeschlossen of ['20102', '20999', '20666', '20444']) {
    assert.equal(physioMt.verwandt.includes(`physiotherapie/positionsnummer-${ausgeschlossen}`), false);
  }

  // Physio MLD -> massnahme-massagetherapie; KG -> massnahme-bewegungstherapie + 20501 + 21901
  const physioMld = lbSeiten.find(s => s.slug === 'physiotherapie/leistungsbeschreibung-manuelle-lymphdrainage');
  assert.ok(physioMld.verwandt.includes('physiotherapie/massnahme-massagetherapie'));
  assert.equal(physioMld.verwandt.includes('physiotherapie/positionsnummer-20205'), false);

  const physioKg = lbSeiten.find(s => s.slug === 'physiotherapie/leistungsbeschreibung-krankengymnastik');
  assert.equal(physioKg.tabellen[0].zeilen[1][1], '21901');
  assert.ok(physioKg.verwandt.includes('physiotherapie/massnahme-bewegungstherapie'));
  assert.ok(physioKg.verwandt.includes('physiotherapie/positionsnummer-20501'));
  assert.ok(physioKg.verwandt.includes('physiotherapie/positionsnummer-21901'));

  for (const s of lbSeiten) {
    assert.equal(s.datenfamilie, 'leistungsbeschreibung');
    assert.equal(s.cta_typ, 'voll');
    if (s.kategorie === 'physio') {
      assert.equal(s.quellen.length, 2);
      assert.ok(s.quellen.some(q => q.volltext === regelwerk.quellen.physio_anlage1.volltext));
      assert.ok(s.quellen.some(q => q.volltext === regelwerk.quellen.physio_vertrag.volltext));
    }

    const serialisiert = JSON.stringify(s);
    assert.equal(serialisiert.includes('quelle_zeilen'), false, `quelle_zeilen darf nicht im Modell von ${s.slug} stehen`);
    assert.equal(serialisiert.includes('LB-PODO-'), false);
    assert.equal(serialisiert.includes('LB-PHYS-'), false);

    const html = renderSeite(s, { freigegebeneMap: alleMap });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: false,
      istIcdSeite: false,
      ctaTyp: 'voll',
    });
    assert.ok(html.includes('Kurzfassung'), `Kurzfassung-Kennzeichnung fehlt auf ${s.slug}`);
    assert.equal(html.includes('€'), false, `Keine Preisangabe (€) auf ${s.slug} erlaubt`);
    assert.equal(html.includes('quelle_zeilen'), false);
    assert.equal(html.includes('LB-PODO-'), false);
    assert.equal(html.includes('LB-PHYS-'), false);
  }

  const physioMtHtml = renderSeite(physioMt, { freigegebeneMap: alleMap });
  assert.ok(physioMtHtml.includes('/daten/physiotherapie/positionsnummer-20106.html'));
  assert.ok(physioMtHtml.includes('/daten/physiotherapie/massnahme-massagetherapie.html'));
  assert.equal(physioMtHtml.includes('/daten/physiotherapie/positionsnummer-20102.html'), false);

  const podoNsHtml = renderSeite(podoNs, { freigegebeneMap: alleMap });
  assert.ok(podoNsHtml.includes('/daten/podologie/positionsnummer-78610.html'));
  assert.ok(podoNsHtml.includes('/daten/podologie/massnahme-nagelspangenbehandlung.html'));
  assert.equal(podoNsHtml.includes('/daten/podologie/positionsnummer-78210.html'), false);

  // Fallback ohne regelwerk.quellen
  const ohneRegelwerk = baueLeistungsbeschreibungSeiten(
    lbFixture,
    {},
    { podologie: podoTestModul, physio: physioTestModul },
    { heute: '2026-12-16' }
  );
  assert.equal(ohneRegelwerk.length, 8);
  for (const s of ohneRegelwerk) {
    const erwartetAnzahl = s.slug === 'podologie/leistungsbeschreibung' ? 3 : 2;
    assert.equal(s.quellen.length, erwartetAnzahl);
    assert.ok(s.quellen.every(q => q.herausgeber && q.titel));
  }
});

test('Korrekturverfahren-Familie: Seiten, Kategorie genel, Zusatztabelle, kein €, quelle_zeilen ausgeblendet, verwandt nur auf existierende Slugs', () => {
  const regelwerk = JSON.parse(readFileSync(standardQuellenPfade().regelwerk, 'utf8'));
  const kvQuelle = regelwerk?.quellen?.korrekturverfahren;
  assert.ok(kvQuelle?.volltext && kvQuelle.volltext.length > 0, 'korrekturverfahren muss in regelwerk-meta.json gepflegt sein');
  assert.ok(kvQuelle?.link, 'korrekturverfahren muss einen Link in regelwerk-meta.json besitzen');
  assert.equal(/Stand\s+\d{2}\.\d{2}\.\d{4}/.test(kvQuelle.volltext), false, 'volltext darf kein „Stand TT.MM.JJJJ“ enthalten');
  assert.equal(kvQuelle.volltext.includes('GKV-Spitzenverband'), false, 'Unbelegter Herausgeber darf nicht in volltext stehen');

  const kvFixture = {
    _meta: {
      abgleich_am: '2026-12-16',
      quelle: 'Gemeinsame Umsetzungsempfehlungen zum Korrekturverfahren im Heilmittelbereich',
      stand: '2025-02-13',
      gueltig_ab: '2025-10-01',
      link: 'https://www.gkv-datenaustausch.de/media/dokumente/leistungserbringer_1/sonstige_leistungserbringer/technische_anlagen_aktuell_4/Gemeinsame_Umsetzungsempfehlungen_zum_Korrekturverfahren_Heilmittel_20250213.pdf',
      quelldateien: ['Gemeinsame_Umsetzungsempfehlungen_zum_Korrekturverfahren_Heilmittel_20250213.txt'],
    },
    seiten: [
      {
        slug: 'allgemein/korrekturverfahren-heilmittel',
        titel: 'Korrekturverfahren Heilmittel (§ 302 SGB V): Übersicht & VKZ',
        h1: 'Korrekturverfahren im Heilmittelbereich – Übersicht',
        beschreibung: 'Übersicht zum Korrekturverfahren im Heilmittelbereich nach § 302 SGB V (Kurzfassung).',
        tldr: 'Rechnungen im Korrekturverfahren müssen per DTA mit eindeutigem Verarbeitungskennzeichen übermittelt werden (Kurzfassung).',
        tabelle_caption: 'Grundsätze des Korrekturverfahrens',
        tabelle_hinweis: 'Kurzfassung ohne Gewähr.',
        punkte: [
          {
            thema: 'DTA-Pflicht',
            inhalt: 'Rechnungen im Korrekturverfahren sind verbindlich per DTA zu übermitteln (Kurzfassung).',
            fundstelle: 'Allgemeines',
            quelle_zeilen: 'KV: 8-11',
          },
          { thema: '', inhalt: 'Unvollständig', fundstelle: 'Allgemeines' },
        ],
        zusatz_tabelle: {
          caption: 'Verarbeitungskennzeichen (VKZ)',
          kopf: ['VKZ', 'Bedeutung', 'Fundstelle'],
          zeilen: [
            ['01 (VKZ 1)', 'Erstrechnung', 'Allgemeines'],
            ['02 (VKZ 2)', 'Nachforderung', 'Allgemeines; Nr. 1'],
            ['', 'Leere erste Spalte wird gefiltert', 'Allgemeines'],
          ],
          hinweis: 'Je VKZ ist eine eigene Rechnung zu übermitteln.',
          quelle_zeilen: 'KV: 13-25',
        },
        hinweise_listen: [
          { titel: 'Hinweise (Kurzfassung)', eintraege: ['Immer zuerst VKZ 1 übermitteln (Kurzfassung).', ''] },
          { titel: 'Leere Liste', eintraege: [''] },
        ],
        faq: [
          { frage: 'Frage 1?', antwort: 'Antwort 1 (Kurzfassung).' },
          { frage: 'Frage 2?', antwort: 'Antwort 2 (Kurzfassung).' },
          { frage: 'Frage 3?', antwort: 'Antwort 3 (Kurzfassung).' },
          { frage: 'Frage 4?', antwort: 'Antwort 4 (Kurzfassung).' },
          { frage: 'Frage 5?', antwort: 'Antwort 5 (Kurzfassung).' },
          { frage: 'Frage 6?', antwort: 'Überzählige Frage wird gekappt.' },
        ],
      },
      {
        slug: 'allgemein/korrekturverfahren-nachforderung',
        titel: 'Nachforderung (VKZ 2) im Korrekturverfahren Heilmittel',
        h1: 'Nachforderung mit VKZ 2 im Korrekturverfahren',
        beschreibung: 'Nachforderung (VKZ 2) bei vergessenen Leistungen (Kurzfassung).',
        tldr: 'Mit VKZ 2 werden nicht berechnete Leistungen oder Differenzbeträge nachgefordert (Kurzfassung).',
        tabelle_caption: 'Regeln zu VKZ 2',
        punkte: [
          {
            thema: 'Voraussetzung',
            inhalt: 'Anspruch auf Vergütung bestand bereits bei der Ursprungsrechnung (Kurzfassung).',
            fundstelle: 'Nr. 1',
            quelle_zeilen: 'KV: 77-91',
          },
        ],
        hinweise_listen: [{ titel: 'Urbelege (Kurzfassung)', eintraege: ['Kein erneuter Urbeleg nötig (Nr. 2, Kurzfassung).'] }],
        faq: [{ frage: 'Ist ein Urbeleg nötig?', antwort: 'Nein, bei bereits vorliegender Verordnung genügt der Datensatz (Kurzfassung).' }],
      },
      {
        slug: 'allgemein/korrekturverfahren-korrekturrechnung',
        titel: 'Korrekturrechnung (VKZ 4) bei Rechnungskürzung',
        h1: 'Korrekturrechnung mit VKZ 4 im Korrekturverfahren',
        beschreibung: 'Korrekturrechnung (VKZ 4) bei bemängelten Belegen (Kurzfassung).',
        tldr: 'Bei berechtigter Kürzung durch die Krankenkasse werden Positionen mit VKZ 4 erneut eingereicht (Kurzfassung).',
        tabelle_caption: 'Regeln zu VKZ 4',
        punkte: [
          {
            thema: 'Urbeleg',
            inhalt: 'Bei VKZ 4 ist zwingend ein Urbeleg zusätzlich zum DTA einzureichen (Kurzfassung).',
            fundstelle: 'Nr. 4',
            quelle_zeilen: 'KV: 126-144',
          },
        ],
        faq: [{ frage: 'Wann gilt VKZ 4?', antwort: 'Nach Beanstandung und Kürzung durch die Krankenkasse (Nr. 3, Kurzfassung).' }],
      },
      {
        slug: 'podologie/korrekturverfahren-fremd',
        titel: 'Ungültiger Slug-Präfix muss übersprungen werden',
        tldr: 'Darf nicht gebaut werden.',
        punkte: [{ thema: 'Test', inhalt: 'Test', fundstelle: 'Nr. 1' }],
      },
    ],
  };

  const direkt = baueKorrekturverfahrenSeiten(kvFixture, regelwerk);
  assert.equal(direkt.length, 3, 'Genau 3 gültige Korrekturverfahren-Seiten erwartet');

  // Fall A: Schlüssel-Seiten sind NICHT in anlage3 vorhanden -> verwandt darf nur auf existierende Slugs zeigen
  const rohOhneSchluessel = {
    ...erstelleFixtureRohdaten(),
    korrekturverfahren: kvFixture,
    regelwerk,
  };
  const seitenOhneSchluessel = erzeugeSeitenModelle(rohOhneSchluessel, { heute: '2026-12-16' });
  const kvSeitenOhne = seitenOhneSchluessel.filter(s => s.familie === 'korrekturverfahren');
  assert.equal(kvSeitenOhne.length, 3);

  const alleSlugsOhne = new Set(seitenOhneSchluessel.map(s => s.slug));
  for (const s of kvSeitenOhne) {
    for (const rel of s.verwandt) {
      assert.ok(alleSlugsOhne.has(rel), `Verwandt-Link ${rel} existiert nicht auf ${s.slug}`);
    }
    assert.equal(s.verwandt.includes('allgemein/schluessel-verarbeitungskennzeichen'), false);
    assert.equal(s.verwandt.includes('allgemein/schluessel-zuzahlungskennzeichen'), false);
    assert.equal(s.verwandt.includes('podologie/korrekturverfahren-fremd'), false);
  }

  // Fall B: Schlüssel-Seiten existieren -> verwandt verlinkt wie vorgegeben
  const rohMitSchluessel = {
    ...erstelleFixtureRohdaten(),
    anlage3: {
      ...erstelleFixtureRohdaten().anlage3,
      VERARBEITUNGSKENNZEICHEN: anlage3Echt.VERARBEITUNGSKENNZEICHEN,
      ZUZAHLUNGSKENNZEICHEN: anlage3Echt.ZUZAHLUNGSKENNZEICHEN,
    },
    korrekturverfahren: kvFixture,
    regelwerk,
  };
  const seiten = erzeugeSeitenModelle(rohMitSchluessel, { heute: '2026-12-16' });
  const kvSeiten = seiten.filter(s => s.familie === 'korrekturverfahren');
  assert.equal(kvSeiten.length, 3);

  const alleMap = new Map(seiten.map(s => [s.slug, s]));
  const ueb = kvSeiten.find(s => s.slug === 'allgemein/korrekturverfahren-heilmittel');
  assert.equal(ueb.tabellen.length, 2);
  assert.deepEqual(ueb.tabellen[0].kopf, ['Thema', 'Empfehlung (Kurzfassung)', 'Fundstelle']);
  assert.equal(ueb.tabellen[0].zeilen.length, 1, 'Unvollständiger Punkt muss gefiltert werden');
  assert.deepEqual(ueb.tabellen[1].kopf, ['VKZ', 'Bedeutung', 'Fundstelle']);
  assert.equal(ueb.tabellen[1].zeilen.length, 2, 'Leere Zeile in zusatz_tabelle muss gefiltert werden');
  assert.equal(ueb.tabellen[1].schluessel_wert, true);
  assert.equal(ueb.tabellen[1].hinweis, 'Je VKZ ist eine eigene Rechnung zu übermitteln.');
  assert.equal(ueb.listen.length, 1, 'Leere Liste muss gefiltert werden');
  assert.equal(ueb.faq.length, 5, 'FAQ darf maximal 5 Einträge enthalten');
  assert.deepEqual(ueb.verwandt, [
    'allgemein/korrekturverfahren-korrekturrechnung',
    'allgemein/korrekturverfahren-nachforderung',
    'allgemein/schluessel-verarbeitungskennzeichen',
    'allgemein/schluessel-zuzahlungskennzeichen',
  ]);

  const themaVkz2 = kvSeiten.find(s => s.slug === 'allgemein/korrekturverfahren-nachforderung');
  assert.deepEqual(themaVkz2.verwandt, [
    'allgemein/korrekturverfahren-heilmittel',
    'allgemein/korrekturverfahren-korrekturrechnung',
    'allgemein/schluessel-verarbeitungskennzeichen',
  ]);

  for (const s of kvSeiten) {
    assert.equal(s.kategorie, 'genel');
    assert.equal(s.datenfamilie, 'korrekturverfahren');
    assert.equal(s.cta_typ, 'voll');
    assert.equal(s.quellen.length, 1);

    const serialisiert = JSON.stringify(s);
    assert.equal(serialisiert.includes('quelle_zeilen'), false, `quelle_zeilen darf nicht im Modell von ${s.slug} stehen`);
    assert.equal(serialisiert.includes('KV: 8-11'), false);
    assert.equal(serialisiert.includes('KV: 13-25'), false);

    const html = renderSeite(s, { freigegebeneMap: alleMap });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: false,
      istIcdSeite: false,
      ctaTyp: 'voll',
    });
    assert.ok(html.includes('Kurzfassung'), `Kurzfassung-Kennzeichnung fehlt auf ${s.slug}`);
    assert.equal(html.includes('€'), false, `Keine Preisangabe (€) auf ${s.slug} erlaubt`);
    assert.equal(html.includes('quelle_zeilen'), false);
  }

  // Fallback ohne regelwerk.quellen
  const ohneRegelwerk = baueKorrekturverfahrenSeiten(kvFixture, {});
  assert.equal(ohneRegelwerk.length, 3);
  assert.ok(ohneRegelwerk[0].quellen[0].volltext.includes('Gemeinsame Umsetzungsempfehlungen'));
  assert.ok(ohneRegelwerk[0].quellen[0].link);

  // Familie über gestoppteFamilien abschaltbar
  const ohneKv = erzeugeSeitenModelle(rohMitSchluessel, {
    heute: '2026-12-16',
    gestoppteFamilien: new Set(['korrekturverfahren']),
  });
  assert.equal(ohneKv.some(s => s.datenfamilie === 'korrekturverfahren'), false);
  assert.ok(ohneKv.some(s => s.familie === 'fristen'));
});

test('Bremse: Hash-Stopp für korrekturverfahren stoppt nur korrekturverfahren', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-korrekturverfahren-bremse-'));
  try {
    const datenDir = join(tmp, 'daten');
    mkdirSync(datenDir, { recursive: true });
    const kvPfad = join(tmp, 'korrekturverfahren.json');
    const telePfad = join(tmp, 'telemedizin.json');
    const regelPfad = join(tmp, 'regelwerk-meta.json');
    const roh = erstelleFixtureRohdaten();
    writeFileSync(kvPfad, JSON.stringify(roh.korrekturverfahren), 'utf8');
    writeFileSync(telePfad, JSON.stringify(roh.telemedizin), 'utf8');
    writeFileSync(regelPfad, readFileSync(standardQuellenPfade().regelwerk, 'utf8'), 'utf8');

    const pfade = { korrekturverfahren: kvPfad, telemedizin: telePfad, regelwerk: regelPfad };
    const lauf1 = pruefeQuellenHashes({ rootDir: tmp, rohdaten: {}, pfade, gespeicherteHashes: {} });
    assert.equal(lauf1.gestoppteFamilien.size, 0);
    assert.ok(lauf1.neueHashes.korrekturverfahren);

    // End-to-End-Lauf mit eigenen Pfaden
    const planPfad = join(tmp, 'plan.json');
    const freigabePfad = join(tmp, 'freigabe.json');
    const sitemapPfad = join(tmp, 'sitemap-daten.xml');
    const laufPfad = join(tmp, '_lauf.json');
    writeFileSync(
      planPfad,
      JSON.stringify({ start: '2026-12-16', genel_pro_tag: 5, bereich_pro_tag: 0, rotation: ['podologie', 'physio', 'ergo', 'logo'], auffuellen: true }),
      'utf8'
    );
    writeFileSync(freigabePfad, JSON.stringify({ freigegeben: {} }), 'utf8');

    const e2eLauf = await fuehreLaufAus({
      rootDir: tmp,
      heute: '2026-12-16',
      pfade,
      planPfad,
      freigabePfad,
      datenDir,
      sitemapPfad,
      laufPfad,
    });
    assert.equal(e2eLauf.lauf.gestoppt.some(m => m.includes('korrekturverfahren')), false);
    const uebHtmlPfad = join(datenDir, 'allgemein', 'korrekturverfahren-heilmittel.html');
    assert.ok(existsSync(uebHtmlPfad), 'allgemein/korrekturverfahren-heilmittel.html muss erzeugt werden');
    const uebHtmlUrsprung = readFileSync(uebHtmlPfad, 'utf8');
    const sitemap = readFileSync(sitemapPfad, 'utf8');
    assert.ok(sitemap.includes('/daten/allgemein/korrekturverfahren-heilmittel.html'));

    // Änderung an korrekturverfahren.json -> nur der Stopp korrekturverfahren kommt hinzu, HTML bleibt bewahrt
    writeFileSync(kvPfad, JSON.stringify({ ...roh.korrekturverfahren, geaendert: true }), 'utf8');
    const e2eStop = await fuehreLaufAus({
      rootDir: tmp,
      heute: '2026-12-17',
      pfade,
      planPfad,
      freigabePfad,
      datenDir,
      sitemapPfad,
      laufPfad,
    });
    assert.ok(e2eStop.lauf.gestoppt.some(m => m.includes('gestoppt: korrekturverfahren')));
    // Im Fixture fehlen Positionsdateien; telemedizin ist daher schon im ersten Lauf gestoppt.
    // Entscheidend: die Änderung an korrekturverfahren.json fügt nur den korrekturverfahren-Stopp hinzu.
    const neueStopps = e2eStop.lauf.gestoppt.filter(m => !e2eLauf.lauf.gestoppt.includes(m));
    assert.deepEqual(neueStopps.map(m => m.split(' – ')[0]), ['gestoppt: korrekturverfahren']);
    assert.equal(readFileSync(uebHtmlPfad, 'utf8'), uebHtmlUrsprung);

    // Isolierte Hash-Prüfung: Änderung an korrekturverfahren.json -> nur korrekturverfahren stoppt
    const stopAend = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopAend.gestoppteFamilien.has('korrekturverfahren'));
    assert.equal(stopAend.gestoppteFamilien.has('telemedizin'), false);
    assert.equal(stopAend.gestoppteFamilien.has('fristen'), false);
    assert.ok(stopAend.meldungen.some(m => m.includes('gestoppt: korrekturverfahren')));

    // Fehlende korrekturverfahren.json -> korrekturverfahren stoppt isoliert
    rmSync(kvPfad);
    const stopFehlt = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: {},
      pfade,
      gespeicherteHashes: lauf1.neueHashes,
    });
    assert.ok(stopFehlt.gestoppteFamilien.has('korrekturverfahren'));
    assert.equal(stopFehlt.gestoppteFamilien.has('telemedizin'), false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('LHB: eine Seite je Fachbereich, kein Paar aus ICD-Code und Diagnosegruppe geht verloren', async () => {
  const { rohdaten } = await ladeRohdaten();
  const lhb = erzeugeSeitenModelle(rohdaten, { heute: '2026-12-22' }).filter(s => s.familie === 'lhb');
  assert.deepEqual(
    lhb.map(s => s.slug).sort(),
    ['ergotherapie', 'logopaedie', 'physiotherapie'].map(o => `${o}/langfristiger-heilmittelbedarf`)
  );
  const quelle = Object.values(rohdaten.katalog.lhb_bvb)
    .flatMap(e => e.diagnosegruppen.map(dg => `${e.icd}|${dg}`))
    .sort();
  const seiten = lhb.flatMap(s => s.icd_block.zeilen.flatMap(z => z[2].split(', ').map(dg => `${z[0]}|${dg}`))).sort();
  assert.deepEqual(seiten, quelle);

  // Die alten Adressen je Diagnosegruppe müssen weiterleiten.
  const { redirects } = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
  const regel = redirects.find(r => r.source.includes('langfristiger-heilmittelbedarf-'));
  assert.equal(regel?.destination, '/daten/:bereich/langfristiger-heilmittelbedarf.html');
  assert.equal(regel?.permanent, true);
});
