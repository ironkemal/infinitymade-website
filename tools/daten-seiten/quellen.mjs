// Lädt geprüfte Datenquellen und erzeugt deterministische Seitenmodelle für /daten/.
// Reine Modellfunktionen + Dateilader ohne externe Abhängigkeiten.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseKodes } from '../icd10-seed.mjs';

const MODUL_DIR = dirname(fileURLToPath(import.meta.url));
export const STANDARD_ROOT = resolve(MODUL_DIR, '..', '..');

export const ICD_QUELLENANGABE =
  'ICD-10-GM Version 2026, Systematisches Verzeichnis, hrsg. vom BfArM im Auftrag des BMG; © WHO 1992 / Commonwealth of Australia 1998';
export const ICD_QUELLE_LINK =
  'https://www.bfarm.de/DE/Kodiersysteme/Klassifikationen/ICD/ICD-10-GM/_node.html';

export const BEREICHE = Object.freeze({
  podologie: Object.freeze({
    schluessel: 'podologie',
    ordner: 'podologie',
    name: 'Podologie',
    cta_typ: 'voll',
    produkt_url: '/praxissoftware-podologie.html',
    produkt_label: 'Praxura für Podologie',
  }),
  physio: Object.freeze({
    schluessel: 'physio',
    ordner: 'physiotherapie',
    name: 'Physiotherapie',
    cta_typ: 'voll',
    produkt_url: '/praxissoftware-physiotherapie.html',
    produkt_label: 'Praxura für Physiotherapie',
  }),
  ergo: Object.freeze({
    schluessel: 'ergo',
    ordner: 'ergotherapie',
    name: 'Ergotherapie',
    cta_typ: 'sanft',
    produkt_url: null,
    produkt_label: null,
  }),
  logo: Object.freeze({
    schluessel: 'logo',
    ordner: 'logopaedie',
    name: 'Logopädie',
    cta_typ: 'sanft',
    produkt_url: null,
    produkt_label: null,
  }),
  genel: Object.freeze({
    schluessel: 'genel',
    ordner: 'allgemein',
    name: 'Allgemein',
    cta_typ: 'voll',
    produkt_url: '/heilmittelabrechnung-software.html',
    produkt_label: 'Praxura für Heilmittelpraxen',
  }),
});

export const BEREICH_REIHENFOLGE = Object.freeze([
  'podologie',
  'physio',
  'ergo',
  'logo',
  'genel',
]);

// Reihenfolge innerhalb einer Kategorie: Diagnosegruppen zuerst, dann LHB, dann HPNR, dann Maßnahmen und allgemeine Übersichten.
export const FAMILIEN_RANG = Object.freeze({
  diagnosegruppe: 1,
  vergleich: 1,
  lhb: 2,
  blanko: 2,
  blanko_ergo: 2,
  hpnr: 3,
  schluessel: 3,
  massnahme: 4,
  vo_aenderung: 5,
  nicht_verordnungsfaehig: 6,
  telemedizin: 7,
  fristen: 8,
  leistungsbeschreibung: 9,
  korrekturverfahren: 10,
});

// Kapitelnummern und Schlüsselbezeichnungen aus dem Textkörper (nicht Inhaltsverzeichnis)
// von wissensbank/gemeinsam/302-tp5/Anlage_3_TP5_V21_20250919.txt ermittelt.
export const SCHLUESSEL_KAPITEL = Object.freeze([
  Object.freeze({
    exportName: 'VERARBEITUNGSKENNZEICHEN',
    slug: 'allgemein/schluessel-verarbeitungskennzeichen',
    kapitel: '8.1.7',
    schluesselname: 'Kennzeichen für die Weiterverarbeitung der Nachricht',
    titelKurz: 'Verarbeitungskennzeichen',
    beschreibungKurz:
      'steuert im § 302-Datensatz, ob eine reguläre Abrechnung, Nachforderung, Zuzahlungsforderung, Korrekturrechnung oder Wiederaufnahme vorliegt.',
  }),
  Object.freeze({
    exportName: 'RECHNUNGSART',
    slug: 'allgemein/schluessel-rechnungsart',
    kapitel: '8.1.4',
    schluesselname: 'Rechnungsart',
    titelKurz: 'Rechnungsart',
    beschreibungKurz:
      'kennzeichnet, ob der Leistungserbringer selbst oder über eine Abrechnungsstelle (mit oder ohne Inkassovollmacht) abrechnet und an welches IK gezahlt wird.',
  }),
  Object.freeze({
    exportName: 'ZUZAHLUNGSKENNZEICHEN',
    slug: 'allgemein/schluessel-zuzahlungskennzeichen',
    kapitel: '8.1.3',
    schluesselname: 'Zuzahlung',
    titelKurz: 'Zuzahlungskennzeichen',
    beschreibungKurz:
      'gibt für den Abrechnungsfall an, ob eine gesetzliche Zuzahlungspflicht, eine Befreiung oder ein Statuswechsel während der Behandlung vorliegt.',
  }),
  Object.freeze({
    exportName: 'UNFALLKENNZEICHEN',
    slug: 'allgemein/schluessel-unfallkennzeichen',
    kapitel: '8.1.2',
    schluesselname: 'Unfall/Sonstiges',
    titelKurz: 'Unfallkennzeichen',
    beschreibungKurz:
      'kennzeichnet mögliche Ersatzansprüche bei Arbeits-, Wege- oder sonstigen Unfällen sowie besonderen Entschädigungstatbeständen.',
  }),
  Object.freeze({
    exportName: 'VERORDNUNGSBESONDERHEITEN',
    slug: 'allgemein/schluessel-verordnungsbesonderheiten',
    kapitel: '8.1.11',
    schluesselname: 'Kennzeichen Verordnungsbesonderheiten',
    titelKurz: 'Verordnungsbesonderheiten',
    beschreibungKurz:
      'kennzeichnet spezifische Verordnungsanlässe wie zahnärztliche Verordnungen, Schwangerschaft/Entbindung, Entlassmanagement, Terminservicestellen oder Modellvorhaben.',
  }),
  Object.freeze({
    exportName: 'VERORDNUNGSART_HEILMITTEL',
    slug: 'allgemein/schluessel-verordnungsart',
    kapitel: '8.1.12',
    schluesselname: 'Kennzeichen Verordnungsart bei Heilmittel',
    titelKurz: 'Verordnungsart bei Heilmitteln',
    beschreibungKurz:
      'unterscheidet bei Heilmittelverordnungen zwischen orientierender Behandlungsmenge gemäß Heilmittelkatalog, besonderem bzw. langfristigem Heilmittelbedarf und Blankoverordnung.',
  }),
  Object.freeze({
    exportName: 'BELEGINFORMATION',
    slug: 'allgemein/schluessel-beleginformation',
    kapitel: '8.1.18',
    schluesselname: 'Schlüssel Beleginformation',
    titelKurz: 'Beleginformation',
    beschreibungKurz:
      'gibt im § 302-Datensatz an, ob und auf welchem Weg Belege zum Abrechnungsfall übermittelt werden.',
  }),
  Object.freeze({
    exportName: 'ABRECHNUNGSCODE',
    slug: 'allgemein/schluessel-abrechnungscode',
    kapitel: '8.1.5.1',
    schluesselname: 'Abrechnungscode',
    titelKurz: 'Abrechnungscode (Heilmittel)',
    beschreibungKurz:
      'verschlüsselt die Berufsgruppe bzw. Einrichtung des Leistungserbringers im 7-stelligen Leistungserbringergruppenschlüssel (hier ausschließlich Leistungsbereich B – Heilmittel).',
    nurLeistungsbereich: 'B',
  }),
  Object.freeze({
    exportName: 'ART_GENEHMIGUNG_HEILMITTEL',
    slug: 'allgemein/schluessel-art-der-genehmigung',
    kapitel: '8.1.17',
    schluesselname: 'Schlüssel Art der Genehmigung',
    titelKurz: 'Art der Genehmigung (Heilmittel)',
    beschreibungKurz:
      'kennzeichnet im SKZ-Segment die Art der Genehmigung bezogen auf den Leistungsbereich B (Heilmittel).',
  }),
  Object.freeze({
    exportName: 'TARIFBEREICH',
    slug: 'allgemein/schluessel-tarifbereich',
    kapitel: '8.1.5.2',
    schluesselname: 'Tarifkennzeichen (Tarifbereich, 1. und 2. Stelle)',
    titelKurz: 'Tarifbereich (Tarifkennzeichen)',
    beschreibungKurz:
      'bildet die 1. und 2. Stelle des 5-stelligen Tarifkennzeichens und ordnet den gültigen Tarifbereich (Bundeseinheitlicher Tarif oder Region) zu.',
  }),
  Object.freeze({
    exportName: 'SUMMENSTATUS',
    slug: 'allgemein/schluessel-summenstatus',
    kapitel: '8.1.6',
    schluesselname: 'Summenstatus',
    titelKurz: 'Summenstatus',
    beschreibungKurz:
      'kennzeichnet im Summensegment die Endsummen nach Versichertenstatus-Gruppe.',
  }),
]);

const MONATE_DE = Object.freeze({
  januar: '01',
  februar: '02',
  märz: '03',
  maerz: '03',
  april: '04',
  mai: '05',
  juni: '06',
  juli: '07',
  august: '08',
  september: '09',
  oktober: '10',
  november: '11',
  dezember: '12',
});

let standardRegelwerkCache = null;

function ladeStandardRegelwerk() {
  if (standardRegelwerkCache) return standardRegelwerkCache;
  const pfad = join(MODUL_DIR, 'daten', 'regelwerk-meta.json');
  if (existsSync(pfad)) {
    standardRegelwerkCache = JSON.parse(readFileSync(pfad, 'utf8'));
    return standardRegelwerkCache;
  }
  return {};
}

/**
 * Stabile, betriebssystemunabhängige natürliche Sortierung (Zahlen numerisch, Text nach Codepoint).
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function vergleicheStabil(a, b) {
  const teileA = String(a).split(/(\d+)/);
  const teileB = String(b).split(/(\d+)/);
  const max = Math.max(teileA.length, teileB.length);
  for (let i = 0; i < max; i++) {
    const x = teileA[i] ?? '';
    const y = teileB[i] ?? '';
    if (x === y) continue;
    const numX = /^\d+$/.test(x);
    const numY = /^\d+$/.test(y);
    if (numX && numY) {
      const diff = Number(x) - Number(y);
      if (diff !== 0) return diff;
    }
    return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * Lexikalischer Vergleich für ISO-Daten (YYYY-MM-DD).
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 * @returns {number}
 */
export function vergleicheIso(a, b) {
  const x = String(a || '');
  const y = String(b || '');
  return x < y ? -1 : x > y ? 1 : 0;
}

function maxIso(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return a >= b ? a : b;
}

function minIso(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return a <= b ? a : b;
}

/**
 * Formatiert ein ISO-Datum YYYY-MM-DD als TT.MM.JJJJ.
 * @param {string | null | undefined} iso
 * @returns {string | null}
 */
export function formatDatumDe(iso) {
  if (!iso) return null;
  const s = String(iso).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  if (/^\d{2}\.\d{2}\.\d{4}$/.test(s)) return s;
  return s;
}

/**
 * Formatiert einen Euro-Betrag im deutschen Format (z. B. 36,10 €).
 * @param {number} wert
 * @returns {string}
 */
export function formatEuro(wert) {
  return `${Number(wert).toFixed(2).replace('.', ',')} €`;
}

/**
 * Kürzt eine Meta-Beschreibung sauber an einer Wortgrenze auf maximal 155 Zeichen.
 * @param {string} text
 * @param {number} [max=155]
 * @returns {string}
 */
export function kuerzeBeschreibung(text, max = 155) {
  const sauber = String(text || '').replace(/\s+/g, ' ').trim();
  if (sauber.length <= max) return sauber;
  const schnitt = sauber.slice(0, max - 1);
  const letztesLeer = schnitt.lastIndexOf(' ');
  const basis = letztesLeer > Math.floor(max * 0.6) ? schnitt.slice(0, letztesLeer) : schnitt;
  return `${basis.replace(/[.,;:\-–]+$/, '')}…`;
}

/**
 * Normalisiert einen Diagnosegruppen- oder HPNR-Code für URL-Slugs.
 * @param {string} code
 * @returns {string}
 */
export function normalisiereCode(code) {
  return String(code || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Parst eine Datumsangabe wie "Stand 1. Januar 2026" zu "2026-01-01".
 * @param {string | null | undefined} edition
 * @returns {string | null}
 */
export function parseEditionDatum(edition) {
  if (!edition) return null;
  const s = String(edition).trim();
  const iso = s.match(/(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const de = s.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
  if (de) return `${de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}`;
  const wort = s.match(/(\d{1,2})\.\s*([A-Za-zÄÖÜäöüß]+)\s+(\d{4})/);
  if (wort) {
    const monat = MONATE_DE[wort[2].toLowerCase()];
    if (monat) return `${wort[3]}-${monat}-${wort[1].padStart(2, '0')}`;
  }
  return null;
}

/**
 * Ermittelt den Bereich einer Diagnosegruppe (zuerst aus geprüften Daten, sonst nach HeilM-RL-Kürzel).
 * @param {string} code
 * @param {Map<string, any>} dgMap
 * @param {any[]} eintraege
 * @returns {'podologie' | 'physio' | 'ergo' | 'logo'}
 */
export function ermittleDgBereich(code, dgMap, eintraege = []) {
  const bekannt = dgMap.get(code);
  if (bekannt && BEREICHE[bekannt.bereich]) return bekannt.bereich;
  const c = String(code || '').toUpperCase();
  if (/^(DF|NF|QF|UI\d*)$/.test(c)) return 'podologie';
  if (/^(SB\d*|EN\d*|PS\d*)$/.test(c)) return 'ergo';
  if (/^(ST\d*|SP\d*|RE\d*|SF|SC)$/.test(c)) return 'logo';
  if (/^(WS|EX|ZN|PN|AT|LY|CS|GE|SO\d+|CD\d*)$/.test(c)) return 'physio';
  if (eintraege.some(e => e.physio)) return 'physio';
  if (eintraege.some(e => e.ergo)) return 'ergo';
  if (eintraege.some(e => e.stimm)) return 'logo';
  return 'physio';
}

function quelleneintragHeilMRL(meta) {
  return {
    herausgeber: 'Gemeinsamer Bundesausschuss (G-BA)',
    titel: meta?.quelle || 'Heilmittel-Richtlinie (HeilM-RL), Anlage 1 Heilmittelkatalog',
    stand: meta?.stand || null,
    gueltig_ab: meta?.gueltig_ab || null,
    link: meta?.link || 'https://www.g-ba.de/richtlinien/12/',
  };
}

function quelleneintragKbvListe(meta, titel) {
  const stand = parseEditionDatum(meta?.edition) || null;
  return {
    herausgeber: 'Kassenärztliche Bundesvereinigung (KBV)',
    titel: titel || 'Diagnoseliste langfristiger Heilmittelbedarf und besonderer Verordnungsbedarf',
    stand,
    gueltig_ab: stand,
    link: 'https://www.kbv.de/documents/praxis/verordnungen/heilmittel/heilmittel-diagnoseliste.pdf',
  };
}

function quelleneintragPreise(bereich, regelwerk) {
  const quellenSchluessel = {
    podologie: 'preise_podologie',
    physio: 'preise_physio',
    logo: 'preise_logo',
    ergo: 'preise_ergo',
  };
  const fallbackTitel = {
    podologie: 'Vertrag nach § 125 Abs. 1 SGB V Podologie, Anlage 2 (Vergütungsvereinbarung)',
    physio: 'Vertrag nach § 125 Abs. 1 SGB V Physiotherapie, Anlage 2 (Vergütungsvereinbarung)',
    logo: 'Vertrag nach § 125 Abs. 1 SGB V Stimm-, Sprech-, Sprach- und Schlucktherapie, Anlage 2 (Vergütungsvereinbarung)',
    ergo: 'Vertrag nach § 125 Abs. 1 SGB V Ergotherapie, Anlage 2 (Vergütungsvereinbarung)',
  };
  const q = regelwerk?.quellen?.[quellenSchluessel[bereich]];
  if (q && q.volltext) {
    return {
      volltext: q.volltext,
      link: q.link || null,
    };
  }
  return {
    herausgeber: 'GKV-Spitzenverband',
    titel:
      fallbackTitel[bereich] ||
      'Vertrag nach § 125 Abs. 1 SGB V, Anlage 2 (Vergütungsvereinbarung)',
    stand: null,
    gueltig_ab: null,
  };
}

function extrahiereHeilmittelListe(liste) {
  if (!Array.isArray(liste)) return [];
  return liste
    .map(e => {
      if (typeof e === 'string') return e.trim();
      if (e && typeof e === 'object') return String(e.name || e.bezeichnung || e.text || '').trim();
      return '';
    })
    .filter(Boolean);
}

function anzeigeBezeichnung(code, rohBezeichnung, regelwerk) {
  const override = regelwerk?.diagnosegruppen_bezeichnungen?.[code];
  if (override) return String(override).trim();
  return String(rohBezeichnung || code).trim();
}

function formatiereHoechstmenge(hoechst) {
  if (typeof hoechst === 'number') {
    return {
      tabelle: `bis zu ${hoechst} Einheiten`,
      vergleich: `bis zu ${hoechst}`,
      faq: `Bis zu ${hoechst} Behandlungseinheiten`,
    };
  }
  if (typeof hoechst === 'string' && hoechst.trim()) {
    const t = hoechst.trim();
    return { tabelle: t, vergleich: t, faq: t };
  }
  return { tabelle: 'keine Angabe', vergleich: '–', faq: null };
}

function formatiereOrientMenge(orient, code) {
  if (typeof orient === 'number') {
    return {
      tabelle: `bis zu ${orient} Einheiten`,
      tldr: `Die orientierende Behandlungsmenge liegt bei bis zu ${orient} Einheiten.`,
      faq: `Die orientierende Behandlungsmenge beträgt bis zu ${orient} Behandlungseinheiten je Verordnungsfall.`,
      vergleich: `bis zu ${orient}`,
    };
  }
  if (typeof orient === 'string' && orient.trim()) {
    const t = orient.trim();
    return {
      tabelle: t,
      tldr: `Die orientierende Behandlungsmenge lautet: ${t}.`,
      faq: `Die orientierende Behandlungsmenge lautet: ${t}.`,
      vergleich: t,
    };
  }
  return {
    tabelle: 'nicht festgelegt',
    tldr: 'Eine orientierende Behandlungsmenge ist im Heilmittelkatalog nicht festgelegt.',
    faq: `Im Heilmittelkatalog ist für die Diagnosegruppe ${code} keine orientierende Behandlungsmenge festgelegt.`,
    vergleich: '–',
  };
}

/**
 * Wertet second_icds vorrangig gegenüber second_icd aus (inkl. Alternativen ohne Zweitcode).
 */
export function formatiereZweitcodes(eintrag) {
  if (Array.isArray(eintrag?.second_icds) && eintrag.second_icds.length > 0) {
    const sauber = [];
    for (const v of eintrag.second_icds) {
      const norm = v == null ? null : String(v).trim() || null;
      if (!sauber.includes(norm)) sauber.push(norm);
    }
    const hatOhne = sauber.includes(null);
    const codes = sauber.filter(Boolean);
    if (codes.length === 0) return { text: '–', hatZweitcode: false, hatOptional: false };
    if (hatOhne) {
      return {
        text: `ohne Zweitcode oder ${codes.join(' oder ')}`,
        hatZweitcode: true,
        hatOptional: true,
      };
    }
    return { text: codes.join(' oder '), hatZweitcode: true, hatOptional: false };
  }
  const einzeln = eintrag?.second_icd ? String(eintrag.second_icd).trim() : '';
  if (einzeln) return { text: einzeln, hatZweitcode: true, hatOptional: false };
  return { text: '–', hatZweitcode: false, hatOptional: false };
}

/**
 * Erzeugt das Seitenmodell für eine einzelne Diagnosegruppe.
 */
function baueDiagnosegruppeSeite(gruppe, meta, regelwerk) {
  const bereichInfo = BEREICHE[gruppe.bereich];
  if (!bereichInfo) return null;

  const code = String(gruppe.code).trim();
  const codeSlug = normalisiereCode(code);
  const slug = `${bereichInfo.ordner}/diagnosegruppe-${codeSlug}`;
  const url = `/daten/${slug}.html`;
  const bezeichnung = anzeigeBezeichnung(code, gruppe.bezeichnung, regelwerk);
  const hoechstInfo = formatiereHoechstmenge(gruppe.hoechstmenge_je_vo);
  const orientInfo = formatiereOrientMenge(gruppe.orientierende_behandlungsmenge, code);
  const freq = gruppe.frequenzempfehlung ? String(gruppe.frequenzempfehlung).trim() : null;
  const vorrangig = extrahiereHeilmittelListe(gruppe.heilmittel_vorrangig);
  const ergaenzend = extrahiereHeilmittelListe(gruppe.heilmittel_ergaenzend);
  const leitsymptome = Array.isArray(gruppe.leitsymptomatik) ? gruppe.leitsymptomatik : [];

  const uiRegel = regelwerk?.podologie_ui_hinweise;
  const istPodologieUi =
    gruppe.bereich === 'podologie' &&
    Array.isArray(uiRegel?.gruppen) &&
    uiRegel.gruppen.includes(code);

  const tldrTeile = [
    `Für die Diagnosegruppe ${code} (${bezeichnung}) im Bereich ${bereichInfo.name} beträgt die Höchstmenge je Verordnung im Regelfall ${hoechstInfo.tabelle}.`,
    orientInfo.tldr,
  ];
  if (freq) {
    tldrTeile.push(`Die Frequenzempfehlung lautet: ${freq}.`);
  }
  if (istPodologieUi && uiRegel.text_icd && uiRegel.text_zehennagel) {
    tldrTeile.push(`${uiRegel.text_icd} ${uiRegel.text_zehennagel}`);
  }

  const eckdatenZeilen = [
    ['Fachbereich', bereichInfo.name],
    ['Diagnosegruppe', code],
    ['Bezeichnung', bezeichnung],
    ['Höchstmenge je Verordnung', hoechstInfo.tabelle],
    ['Orientierende Behandlungsmenge', orientInfo.tabelle],
    ['Frequenzempfehlung', freq || 'keine Angabe'],
  ];
  if (istPodologieUi) {
    if (uiRegel.text_icd) eckdatenZeilen.push(['Maßgeblicher ICD-10-Code', uiRegel.text_icd]);
    if (uiRegel.text_zehennagel) eckdatenZeilen.push(['Geltungsbereich je Verordnung', uiRegel.text_zehennagel]);
  }
  if (gruppe.besonderheiten) {
    eckdatenZeilen.push(['Besonderheiten', String(gruppe.besonderheiten).trim()]);
  }

  const tabellen = [
    {
      caption: `Eckdaten zur Diagnosegruppe ${code} (${bereichInfo.name})`,
      kopf: ['Merkmal', 'Angabe laut Heilmittelkatalog'],
      zeilen: eckdatenZeilen,
      schluessel_wert: true,
    },
  ];

  if (leitsymptome.length > 0) {
    tabellen.push({
      caption: `Leitsymptomatik bei Diagnosegruppe ${code}`,
      kopf: ['Buchstabe', 'Beschreibung'],
      zeilen: leitsymptome.map(l => [
        String(l.buchstabe || '').trim(),
        String(l.text || '').trim(),
      ]),
    });
  }

  const listen = [];
  if (vorrangig.length > 0) {
    listen.push({ titel: `Vorrangige Heilmittel (${code})`, eintraege: vorrangig });
  }
  if (ergaenzend.length > 0) {
    listen.push({ titel: `Ergänzende Heilmittel (${code})`, eintraege: ergaenzend });
  }

  const faq = [
    {
      frage: `Wie viele Behandlungen dürfen bei ${code} je Verordnung verordnet werden?`,
      antwort: hoechstInfo.faq
        ? `${hoechstInfo.faq} je Verordnung im Regelfall (Diagnosegruppe ${code}, ${bereichInfo.name}).`
        : `Für die Diagnosegruppe ${code} ist in den vorliegenden Katalogdaten keine feste Höchstmenge je Verordnung hinterlegt.`,
    },
    {
      frage: `Wie hoch ist die orientierende Behandlungsmenge bei ${code}?`,
      antwort: orientInfo.faq,
    },
  ];
  if (istPodologieUi && uiRegel.text_icd && uiRegel.text_zehennagel) {
    faq.push({
      frage: `Welcher ICD-Schlüssel und Geltungsbereich gelten bei ${code}?`,
      antwort: `${uiRegel.text_icd} ${uiRegel.text_zehennagel}`,
    });
  }
  if (freq) {
    faq.push({
      frage: `Welche Behandlungsfrequenz gilt für ${code}?`,
      antwort: `Die Frequenzempfehlung laut Heilmittelkatalog lautet: ${freq}.`,
    });
  }
  if (vorrangig.length > 0) {
    faq.push({
      frage: `Welche vorrangigen Heilmittel sieht der Katalog bei ${code} vor?`,
      antwort: `Als vorrangige Heilmittel sind aufgeführt: ${vorrangig.join(', ')}.`,
    });
  }

  const beschreibung = kuerzeBeschreibung(
    `Diagnosegruppe ${code} (${bezeichnung}) in der ${bereichInfo.name}: Höchstmenge ${hoechstInfo.tabelle}, orientierende Menge ${orientInfo.tabelle}.`
  );

  return {
    slug,
    url,
    kategorie: bereichInfo.schluessel,
    familie: 'diagnosegruppe',
    datenfamilie: 'diagnosegruppen',
    code,
    titel: `Diagnosegruppe ${code} (${bereichInfo.name}): Höchstmenge & Heilmittel`,
    h1: `Diagnosegruppe ${code} – ${bezeichnung}`,
    beschreibung,
    tldr: tldrTeile.join(' '),
    tabellen,
    listen,
    faq,
    quellen: [quelleneintragHeilMRL(meta)],
    abgleich_am: meta?.abgleich_am || null,
    verwandt: istPodologieUi && Array.isArray(uiRegel.verwandte_positionen)
      ? uiRegel.verwandte_positionen.map(hpnr => `podologie/positionsnummer-${hpnr}`)
      : [],
    cta_typ: bereichInfo.cta_typ,
  };
}

/**
 * Erzeugt die LHB/BVB-Seiten: eine Seite je Fachbereich, jeder ICD-10-Eintrag steht einmal mit allen
 * zugehörigen Diagnosegruppen. Bis 22.12.2026 gab es 33 Seiten je Diagnosegruppe, die sich fast nur in
 * der Liste unterschieden; ihre Adressen leitet vercel.json hierher um.
 */
function baueLhbSeiten(katalog, dgMap, regelwerk) {
  if (!katalog || !katalog.lhb_bvb || typeof katalog.lhb_bvb !== 'object') return [];
  const meta = katalog._meta || {};
  const edition = meta.edition || null;
  const editionKlammer = edition ? ` (${edition})` : '';
  const abgleichAm = meta.abgleich_am || null;
  const lhbRegel = regelwerk?.lhb_bvb || null;

  /** @type {Map<string, { zeilen: any[], anzahlJeDg: Map<string, number> }>} */
  const nachBereich = new Map();
  for (const [schluessel, eintrag] of Object.entries(katalog.lhb_bvb)) {
    if (!eintrag || !Array.isArray(eintrag.diagnosegruppen)) continue;
    const zweit = formatiereZweitcodes(eintrag);
    /** @type {Map<string, Set<string>>} */
    const dgsJeBereich = new Map();
    for (const rawDg of eintrag.diagnosegruppen) {
      const dg = String(rawDg || '').trim();
      if (!dg) continue;
      const bereich = ermittleDgBereich(dg, dgMap, [eintrag]);
      if (!dgsJeBereich.has(bereich)) dgsJeBereich.set(bereich, new Set());
      dgsJeBereich.get(bereich)?.add(dg);
    }
    for (const [bereich, dgs] of dgsJeBereich) {
      if (!nachBereich.has(bereich)) nachBereich.set(bereich, { zeilen: [], anzahlJeDg: new Map() });
      const ziel = nachBereich.get(bereich);
      if (!ziel) continue;
      const codes = [...dgs].sort(vergleicheStabil);
      for (const c of codes) ziel.anzahlJeDg.set(c, (ziel.anzahlJeDg.get(c) || 0) + 1);
      ziel.zeilen.push({
        icd: String(eintrag.icd || schluessel).trim(),
        diagnose: String(eintrag.diagnose || '').trim(),
        codes,
        second_icd_text: zweit.text,
        hat_zweitcode: zweit.hatZweitcode,
        hat_optional_zweitcode: zweit.hatOptional,
        hinweis: eintrag.hinweis ? String(eintrag.hinweis).trim() : null,
      });
    }
  }

  const seiten = [];
  for (const bereichKey of BEREICH_REIHENFOLGE) {
    const daten = nachBereich.get(bereichKey);
    if (!daten) continue;
    const bereichInfo = BEREICHE[bereichKey];
    const zeilen = daten.zeilen.slice().sort((a, b) => vergleicheStabil(a.icd, b.icd));
    const dgCodes = [...daten.anzahlJeDg.keys()].sort(vergleicheStabil);
    const slug = `${bereichInfo.ordner}/langfristiger-heilmittelbedarf`;
    const rechts = lhbRegel?.rechtsgrundlage_menge ? ` (${lhbRegel.rechtsgrundlage_menge})` : '';

    const tldrTeile = [
      `Die KBV-Diagnoseliste${editionKlammer} nennt für ${bereichInfo.name} ${zeilen.length} Einträge mit ICD-10-Code, bei denen langfristiger Heilmittelbedarf (LHB) oder besonderer Verordnungsbedarf (BVB) gilt. Jeder Eintrag gilt nur für die Diagnosegruppen, die in seiner Zeile stehen.`,
    ];
    if (lhbRegel?.max_dauer_wochen) {
      tldrTeile.push(
        `Bei einer gelisteten Diagnose kann eine Behandlungsmenge für bis zu ${lhbRegel.max_dauer_wochen} Wochen je Verordnung verordnet werden; die regulären Höchstmengen sind dabei nicht bindend${rechts}.`
      );
    }

    const faq = [
      {
        frage: 'Wie prüfe ich, ob eine Diagnose auf der Liste steht?',
        antwort:
          'Suchen Sie den ICD-10-Code der Verordnung in der Tabelle. Danach muss die Diagnosegruppe der Verordnung in derselben Zeile stehen, und ein genannter Zweitcode oder Hinweis muss ebenfalls passen.',
      },
    ];
    if (lhbRegel?.max_dauer_wochen) {
      faq.push({
        frage: 'Welche Verordnungsmenge ist bei LHB oder BVB möglich?',
        antwort: `Bei anerkanntem langfristigem Heilmittelbedarf oder besonderem Verordnungsbedarf können Behandlungseinheiten für einen Zeitraum von bis zu ${lhbRegel.max_dauer_wochen} Wochen je Verordnung verordnet werden; die regulären Mengen des Heilmittelkatalogs sind nicht bindend${rechts}.`,
      });
    }
    if (zeilen.some(z => z.hat_zweitcode)) {
      faq.push({
        frage: 'Wann muss ein Zweitcode auf der Verordnung angegeben sein?',
        antwort: zeilen.some(z => z.hat_optional_zweitcode)
          ? 'Bei Einträgen mit ausgewiesenem Zweitcode müssen beide ICD-10-Codes gemeinsam kodiert sein, sofern nicht ausdrücklich „ohne Zweitcode“ als Alternative genannt ist.'
          : 'Bei Einträgen mit ausgewiesenem Zweitcode müssen beide ICD-10-Codes gemeinsam kodiert sein, damit der Eintrag der Diagnoseliste greift.',
      });
    }
    if (zeilen.some(z => z.hinweis)) {
      faq.push({
        frage: 'Worauf beziehen sich die Hinweise in der Tabelle?',
        antwort:
          'Die Hinweise nennen einschränkende Bedingungen aus der KBV-Diagnoseliste, etwa eine zeitliche Begrenzung nach einem Akutereignis.',
      });
    }

    seiten.push({
      slug,
      url: `/daten/${slug}.html`,
      kategorie: bereichInfo.schluessel,
      familie: 'lhb',
      datenfamilie: 'katalog',
      diagnosegruppen: dgCodes,
      titel: `Langfristiger Heilmittelbedarf ${bereichInfo.name}: ICD-10-Liste`,
      h1: `Langfristiger Heilmittelbedarf & BVB – ${bereichInfo.name}`,
      beschreibung: kuerzeBeschreibung(
        `Langfristiger Heilmittelbedarf & BVB in der ${bereichInfo.name}: ${zeilen.length} Einträge der KBV-Diagnoseliste${editionKlammer} mit Diagnosegruppen.`
      ),
      tldr: tldrTeile.join(' '),
      tabellen: [
        {
          caption: `Einträge je Diagnosegruppe${editionKlammer}`,
          kopf: ['Diagnosegruppe', 'Bezeichnung', 'Einträge'],
          zeilen: dgCodes.map(c => {
            const info = dgMap.get(c);
            const bez = info ? anzeigeBezeichnung(c, info.bezeichnung, regelwerk) : null;
            return [c, bez || '–', String(daten.anzahlJeDg.get(c))];
          }),
        },
      ],
      icd_block: {
        titel: `ICD-10-Codes und Diagnosegruppen (${zeilen.length} Einträge)`,
        kopf: ['ICD-10-Code', 'Diagnose', 'Diagnosegruppen', 'Zweitcode', 'Hinweis'],
        zeilen: zeilen.map(z => [
          z.icd,
          z.diagnose || '–',
          z.codes.join(', '),
          z.second_icd_text,
          z.hinweis || '–',
        ]),
        quellenangabe: ICD_QUELLENANGABE,
        quelle_link: ICD_QUELLE_LINK,
      },
      faq,
      quellen: [quelleneintragKbvListe(meta)],
      abgleich_am: abgleichAm,
      verwandt: [],
      cta_typ: bereichInfo.cta_typ,
    });
  }

  return seiten;
}

/**
 * Erzeugt die Seite "Blankoverordnung Physiotherapie Schulter – ICD-Liste".
 * Nutzt für bekannte KBV-Titelabweichungen (M24.21, T84.10) die BfArM-ICD-10-GM-2026-Titel
 * aus parseKodes oder weist per Fußnote darauf hin, ohne den fehlerhaften KBV-Text als ICD-Titel auszugeben.
 */
function baueBlankoSchulterSeite(katalog, regelwerk, icd10Titel = null) {
  if (!katalog || !katalog.blanko_physio_shoulder || typeof katalog.blanko_physio_shoulder !== 'object') {
    return null;
  }

  const korrekturen = regelwerk?.blanko_icd_korrekturen || {};
  const fussnoten = [];

  const holeIcdTitel = (code) => {
    if (!icd10Titel) return null;
    if (icd10Titel instanceof Map) return icd10Titel.get(code) || null;
    return icd10Titel[code] || null;
  };

  const eintraege = Object.entries(katalog.blanko_physio_shoulder)
    .map(([rawIcd, info]) => {
      const icd = String(rawIcd).trim();
      const zweit = formatiereZweitcodes(info);
      let diagnose = String(info?.diagnose || '').trim();
      const korrektur = korrekturen[icd];
      if (korrektur) {
        const bfarmTitel = holeIcdTitel(icd);
        if (bfarmTitel) {
          diagnose = String(bfarmTitel).trim();
          if (korrektur.hinweis_bfarm) fussnoten.push(korrektur.hinweis_bfarm);
        } else {
          diagnose = '– (Bezeichnung laut ICD-10-GM 2026 siehe Fußnote)';
          if (korrektur.hinweis_fallback) fussnoten.push(korrektur.hinweis_fallback);
        }
      }
      return {
        icd,
        diagnosegruppe: String(info?.diagnosegruppe || 'EX').trim(),
        diagnose,
        second_icd_text: zweit.text,
        hat_optional_zweitcode: zweit.hatOptional,
      };
    })
    .sort((a, b) => vergleicheStabil(a.icd, b.icd));

  if (eintraege.length === 0) return null;

  const meta = katalog._meta || {};
  const edition = meta.edition || null;
  const editionKlammer = edition ? ` (${edition})` : '';
  const abgleichAm = meta.abgleich_am || null;
  const hatOptionalZweitcode = eintraege.some(e => e.hat_optional_zweitcode);

  const gruppen = [...new Set(eintraege.map(e => e.diagnosegruppe))].sort(vergleicheStabil);
  const slug = 'allgemein/blankoverordnung-physiotherapie-schulter-icd';
  const url = `/daten/${slug}.html`;

  const tldr =
    `Für die Blankoverordnung in der Physiotherapie bei Erkrankungen der Schulter enthält die KBV-Diagnoseliste${editionKlammer} ` +
    `${eintraege.length} Einträge in der Diagnosegruppe ${gruppen.join(', ')}. ` +
    `Stellt die Ärztin oder der Arzt bei einer dieser Diagnosen eine Blankoverordnung aus, bestimmen Physiotherapeutinnen und Physiotherapeuten im Rahmen des Vertrags nach § 125a SGB V selbst über Heilmittel, Menge und Frequenz.`;

  const beschreibung = kuerzeBeschreibung(
    `Blankoverordnung Physiotherapie Schulter: alle ${eintraege.length} Einträge (${gruppen.join(', ')}) laut KBV-Diagnoseliste${editionKlammer}.`
  );

  const quellen = [quelleneintragKbvListe(meta, 'Diagnoseliste Blankoverordnung Physiotherapie (Schulter)')];
  if (regelwerk?.quellen?.blanko_vertrag) {
    quellen.push({ ...regelwerk.quellen.blanko_vertrag });
  }

  return {
    slug,
    url,
    kategorie: 'genel',
    familie: 'blanko',
    datenfamilie: 'blanko',
    titel: 'Blankoverordnung Physiotherapie Schulter – ICD-Liste',
    h1: 'Blankoverordnung Physiotherapie Schulter – ICD-Liste',
    beschreibung,
    tldr,
    tabellen: [
      {
        caption: 'Eckdaten Blankoverordnung Physiotherapie Schulter',
        kopf: ['Merkmal', 'Angabe'],
        zeilen: [
          ['Fachbereich', 'Physiotherapie'],
          ['Diagnosegruppe', gruppen.join(', ')],
          ['Anzahl Einträge', String(eintraege.length)],
          ['Grundlage', `Vertrag nach § 125a SGB V / KBV-Diagnoseliste${editionKlammer}`],
        ],
        schluessel_wert: true,
      },
    ],
    icd_block: {
      titel: `Gelistete ICD-10-Einträge für die Schulter (${eintraege.length} Einträge)`,
      kopf: ['ICD-10-Code', 'Diagnosegruppe', 'Diagnose', 'Zweitcode'],
      zeilen: eintraege.map(e => [
        e.icd,
        e.diagnosegruppe,
        e.diagnose || '–',
        e.second_icd_text,
      ]),
      fussnoten: [...new Set(fussnoten)],
      quellenangabe: ICD_QUELLENANGABE,
      quelle_link: ICD_QUELLE_LINK,
    },
    faq: [
      {
        frage: 'Wie viele Einträge umfasst die Liste für die Blankoverordnung Physiotherapie Schulter?',
        antwort: `Die KBV-Diagnoseliste${editionKlammer} umfasst ${eintraege.length} Einträge für die Blankoverordnung bei Schultererkrankungen.`,
      },
      {
        frage: 'Welche Diagnosegruppe gilt bei der Blankoverordnung Schulter?',
        antwort: `Die gelisteten Einträge sind der Diagnosegruppe ${gruppen.join(', ')} zugeordnet.`,
      },
      {
        frage: 'Wann ist ein Zweitcode erforderlich?',
        antwort: hatOptionalZweitcode
          ? 'Wenn in der Tabelle ein Zweitcode aufgeführt ist, müssen beide ICD-10-Codes gemeinsam auf der Verordnung stehen, sofern nicht ausdrücklich „ohne Zweitcode“ als Alternative genannt ist.'
          : 'Wenn in der Tabelle ein Zweitcode aufgeführt ist, müssen beide ICD-10-Codes gemeinsam auf der Verordnung stehen.',
      },
    ],
    quellen,
    abgleich_am: abgleichAm,
    verwandt: [],
    cta_typ: 'voll',
  };
}

/**
 * Erzeugt die Vergleichsseite der Höchstmengen aus vier Heilmittelbereichen (ohne Ernährungstherapie).
 */
function baueHoechstmengenVergleichSeite(diagnosegruppen, regelwerk) {
  if (!diagnosegruppen || !Array.isArray(diagnosegruppen.gruppen) || diagnosegruppen.gruppen.length === 0) {
    return null;
  }
  const meta = diagnosegruppen._meta || {};
  const lhbRegel = regelwerk?.lhb_bvb || null;
  const sortiert = diagnosegruppen.gruppen
    .filter(g => g && BEREICHE[g.bereich])
    .slice()
    .sort((a, b) => {
      const idxA = BEREICH_REIHENFOLGE.indexOf(a.bereich);
      const idxB = BEREICH_REIHENFOLGE.indexOf(b.bereich);
      if (idxA !== idxB) return idxA - idxB;
      return vergleicheStabil(a.code, b.code);
    });

  if (sortiert.length === 0) return null;

  const bereichNamen = [...new Set(sortiert.map(g => BEREICHE[g.bereich].name))];
  const anzahlWort = bereichNamen.length === 4 ? 'vier' : String(bereichNamen.length);
  const slug = 'allgemein/hoechstmengen-heilmittel-diagnosegruppen';
  const url = `/daten/${slug}.html`;

  const tldr =
    `Diese Übersicht vergleicht die Höchstmenge je Verordnung, die orientierende Behandlungsmenge und die Frequenzempfehlung ` +
    `von ${sortiert.length} Diagnosegruppen aus ${anzahlWort} Heilmittelbereichen (${bereichNamen.join(', ')}). ` +
    `Die Werte entsprechen dem Regelfall im Heilmittelkatalog der Heilmittel-Richtlinie.`;

  const beschreibung = kuerzeBeschreibung(
    `Vergleich von ${sortiert.length} Heilmittel-Diagnosegruppen aus ${anzahlWort} Heilmittelbereichen: Höchstmenge je Verordnung, orientierende Menge und Frequenz.`
  );

  const orientRechts = lhbRegel?.orientierende_menge_rechtsgrundlage
    ? ` (${lhbRegel.orientierende_menge_rechtsgrundlage})`
    : '';
  const faq = [
    {
      frage: 'Wie viele Diagnosegruppen umfasst diese Vergleichstabelle?',
      antwort: `Die Tabelle enthält ${sortiert.length} Diagnosegruppen aus ${anzahlWort} Heilmittelbereichen (${bereichNamen.join(', ')}).`,
    },
    {
      frage: 'Ist die orientierende Behandlungsmenge eine verbindliche Obergrenze?',
      antwort:
        `Nein. Die orientierende Behandlungsmenge ist keine starre Obergrenze, sondern bezeichnet die im Heilmittelkatalog vorgesehene Gesamtmenge für einen Verordnungsfall und kann bei medizinischer Notwendigkeit überschritten werden${orientRechts}. ` +
        `Die Höchstmenge je Verordnung begrenzt hingegen die Einheiten auf dem einzelnen Rezept im Regelfall.`,
    },
  ];
  if (lhbRegel?.max_dauer_wochen) {
    const lhbRechts = lhbRegel.rechtsgrundlage_menge ? ` (${lhbRegel.rechtsgrundlage_menge})` : '';
    faq.push({
      frage: 'Welche Mengen gelten bei langfristigem Heilmittelbedarf (LHB) oder besonderem Verordnungsbedarf (BVB)?',
      antwort: `Bei anerkanntem langfristigem Heilmittelbedarf (LHB) oder besonderem Verordnungsbedarf (BVB) können Behandlungseinheiten für bis zu ${lhbRegel.max_dauer_wochen} Wochen je Verordnung verordnet werden; die regulären Mengen sind dabei nicht bindend${lhbRechts}.`,
    });
  }

  return {
    slug,
    url,
    kategorie: 'genel',
    familie: 'vergleich',
    datenfamilie: 'diagnosegruppen',
    titel: `Höchstmengen je Verordnung: Diagnosegruppen aus ${anzahlWort} Heilmittelbereichen`,
    h1: `Höchstmengen der Diagnosegruppen aus ${anzahlWort} Heilmittelbereichen`,
    beschreibung,
    tldr,
    tabellen: [
      {
        caption: `${sortiert.length} Diagnosegruppen aus ${anzahlWort} Heilmittelbereichen (Heilmittelkatalog)`,
        kopf: [
          'Fachbereich',
          'Code',
          'Bezeichnung',
          'Höchstmenge je VO',
          'Orientierende Menge',
          'Frequenzempfehlung',
        ],
        zeilen: sortiert.map(g => {
          const code = String(g.code).trim();
          return [
            BEREICHE[g.bereich].name,
            code,
            anzeigeBezeichnung(code, g.bezeichnung, regelwerk),
            formatiereHoechstmenge(g.hoechstmenge_je_vo).vergleich,
            formatiereOrientMenge(g.orientierende_behandlungsmenge, code).vergleich,
            g.frequenzempfehlung ? String(g.frequenzempfehlung) : '–',
          ];
        }),
      },
    ],
    faq,
    quellen: [quelleneintragHeilMRL(meta)],
    abgleich_am: meta.abgleich_am || null,
    verwandt: [],
    cta_typ: 'voll',
  };
}

/**
 * Löst eine Physio-Vorlagennummer ("X0501") bevorzugt über das dynamisch geladene resolvePositionsnummer auf.
 */
function loesePhysioHpnr(eintrag, resolvePositionsnummer) {
  if (eintrag.hpnr) return String(eintrag.hpnr).trim();
  const x = String(eintrag.x || '').trim();
  if (!x) return '';
  if (typeof resolvePositionsnummer === 'function') {
    return resolvePositionsnummer(x, '22');
  }
  return x;
}

function formatierePhysioPlatzhalter(xCode, resolvePositionsnummer, regelwerk) {
  const codes = Array.isArray(regelwerk?.physio_abrechnungscodes) ? regelwerk.physio_abrechnungscodes : [];
  if (typeof resolvePositionsnummer !== 'function' || codes.length === 0 || !/^X\d{4}$/.test(xCode)) {
    return xCode;
  }
  const teile = [];
  for (const eintrag of codes) {
    try {
      const aufgeloest = resolvePositionsnummer(xCode, eintrag.code);
      if (aufgeloest && aufgeloest.length > 0) {
        teile.push(`${aufgeloest[0]} = ${eintrag.bezeichnung}`);
      }
    } catch {
      // Unbekannter Abrechnungscode wird übersprungen
    }
  }
  return teile.length > 0 ? `${xCode} (Präfix ${teile.join(', ')})` : xCode;
}

function formatiereDauerAngabe(dauer) {
  if (dauer == null || String(dauer).trim() === '') return null;
  const s = String(dauer).trim();
  const istAufschlag = s.startsWith('+');
  return {
    istAufschlag,
    bezeichnung: istAufschlag ? 'Zeitaufschlag' : 'Regelleistungszeit',
    wert: `${s} Minuten`,
    tldr: istAufschlag
      ? `Der angegebene Zeitaufschlag beträgt ${s} Minuten.`
      : `Die angegebene Regelleistungszeit liegt bei ${s} Minuten.`,
    faq: (hpnr) =>
      istAufschlag
        ? `Für die Positionsnummer ${hpnr} ist ein Zeitaufschlag von ${s} Minuten angegeben.`
        : `Für die Positionsnummer ${hpnr} ist eine Regelleistungszeit von ${s} Minuten angegeben.`,
  };
}

/**
 * Baut für Position 78610 die Übersichtstabelle der bisherigen Nagelspangen-Positionen
 * (Verordnungen mit Ausstellungsdatum bis 30.09.2025).
 */
function baueBisherigeNagelspangeTabelle(alteNachHpnr, regelwerk) {
  const cfg = regelwerk?.podologie_nagelspange_alt;
  if (!cfg || !Array.isArray(cfg.positionen) || alteNachHpnr.size === 0) return null;

  const zeilen = [];
  for (const code of cfg.positionen) {
    const eintraege = alteNachHpnr.get(code);
    if (!eintraege || eintraege.length === 0) continue;
    zeilen.push([code, String(eintraege[0].label || code).trim()]);
  }

  if (zeilen.length === 0) return null;

  return {
    caption: cfg.tabelle_titel,
    kopf: ['Positionsnummer', 'Leistungsbezeichnung'],
    zeilen,
    hinweis: cfg.hinweis || null,
  };
}

/**
 * Erzeugt die HPNR-Seiten aus chronologischen Preisfenstern (eine Seite pro HPNR).
 * Preis wird NUR angezeigt, wenn eine aktive Zeile am Build-Datum gültig ist (gueltig_ab <= heute <= gueltig_bis).
 */
function baueHpnrSeiten(
  bereich,
  zeilen,
  { heute, abgleich_am = null, regelwerk = {}, resolvePositionsnummer = null }
) {
  if (!Array.isArray(zeilen) || zeilen.length === 0) return [];
  const bereichInfo = BEREICHE[bereich];
  const datenfamilie = `hpnr_${bereich}`;
  const zuzRegel = regelwerk?.zuzahlung || null;

  const ausgeschlosseneAlt = new Set(
    bereich === 'podologie' && Array.isArray(regelwerk?.podologie_nagelspange_alt?.positionen)
      ? regelwerk.podologie_nagelspange_alt.positionen
      : []
  );
  const zielFuerAlt =
    bereich === 'podologie' ? regelwerk?.podologie_nagelspange_alt?.ziel_hpnr || '78610' : null;
  const prioListe =
    bereich === 'podologie' && Array.isArray(regelwerk?.podologie_prioritaet)
      ? regelwerk.podologie_prioritaet
      : [];

  /** @type {Map<string, any[]>} */
  const nachHpnr = new Map();
  /** @type {Map<string, any[]>} */
  const alteNagelspangeNachHpnr = new Map();

  for (const z of zeilen) {
    const hpnr = bereich === 'physio' ? loesePhysioHpnr(z, resolvePositionsnummer) : String(z.hpnr || '').trim();
    if (!hpnr) continue;
    if (ausgeschlosseneAlt.has(hpnr)) {
      if (!alteNagelspangeNachHpnr.has(hpnr)) alteNagelspangeNachHpnr.set(hpnr, []);
      alteNagelspangeNachHpnr.get(hpnr).push({ ...z, hpnr });
      continue;
    }
    if (!nachHpnr.has(hpnr)) nachHpnr.set(hpnr, []);
    nachHpnr.get(hpnr).push({ ...z, hpnr });
  }

  const seiten = [];
  const sortierteHpnrs = [...nachHpnr.keys()].sort(vergleicheStabil);

  for (const hpnr of sortierteHpnrs) {
    const alleZeilen = nachHpnr
      .get(hpnr)
      .slice()
      .sort((a, b) => {
        const cmpAb = vergleicheIso(a.gueltig_ab, b.gueltig_ab);
        if (cmpAb !== 0) return cmpAb;
        return vergleicheIso(a.gueltig_bis, b.gueltig_bis);
      });

    // Aktive gültige Zeile am Build-Datum (neuestes gueltig_ab gewinnt; deprecated/ungültige ausgeschlossen)
    const gueltigeZeilen = alleZeilen.filter(
      z =>
        !z.deprecated &&
        !(z.ungueltig_ab && z.ungueltig_ab <= heute) &&
        z.gueltig_ab &&
        z.gueltig_bis &&
        z.gueltig_ab <= z.gueltig_bis &&
        z.gueltig_ab <= heute &&
        heute <= z.gueltig_bis
    );
    const aktuell = gueltigeZeilen.length > 0 ? gueltigeZeilen[gueltigeZeilen.length - 1] : null;
    const istDeprecated = !aktuell && alleZeilen.every(z => Boolean(z.deprecated || (z.ungueltig_ab && z.ungueltig_ab <= heute)));

    // Vorherige Preiszeilen als Historie (chronologisch absteigend nach gueltig_ab)
    const stichtag = aktuell ? aktuell.gueltig_ab : heute;
    const historie = alleZeilen
      .filter(z => z !== aktuell && z.gueltig_bis && z.gueltig_bis < stichtag)
      .sort((a, b) => vergleicheIso(b.gueltig_ab, a.gueltig_ab));

    const basis = aktuell || alleZeilen[alleZeilen.length - 1];
    const label = String(basis.label || hpnr).trim();
    const diagnosegruppen = Array.isArray(basis.diagnosegruppen) ? basis.diagnosegruppen : [];
    const gepruefteNotiz =
      bereich === 'podologie' && regelwerk?.podologie_hinweise?.[hpnr]
        ? String(regelwerk.podologie_hinweise[hpnr]).trim()
        : null;
    const notiz = gepruefteNotiz || basis.notiz || alleZeilen.find(z => z.notiz)?.notiz || null;

    const slug = `${bereichInfo.ordner}/positionsnummer-${normalisiereCode(hpnr)}`;
    const url = `/daten/${slug}.html`;

    const gueltigBisText = (bis) => (!bis || bis === '9999-12-31' ? 'bis auf Weiteres' : formatDatumDe(bis));
    const dauerAktuell = formatiereDauerAngabe(aktuell?.dauer);
    const dauerBasis = formatiereDauerAngabe(basis?.dauer);

    const tabellen = [];
    let tldr = '';
    const faq = [];

    if (aktuell) {
      const preisText = formatEuro(aktuell.preis);
      const hatZuzahlung = aktuell.zuzahlung != null;
      const satzProzent = zuzRegel?.satz_prozent;
      const voGebuehr = zuzRegel?.verordnungsgebuehr_euro;
      const voNeu = zuzRegel?.verordnungsgebuehr_neu;
      const voSatz = voNeu
        ? `Dazu kommt einmal je Verordnung, nicht je Position, die Pauschale: ${voGebuehr} € bei erster Behandlung bis ${formatDatumDe(voNeu.bis_alt)}, ${voNeu.euro} € bei erster Behandlung ab ${formatDatumDe(voNeu.ab)}`
        : `Die ${voGebuehr} € fallen einmal je Verordnung an, nicht je Position`;
      const altersgrenze = zuzRegel?.altersgrenze_jahre;
      const rechtsgrundlage = zuzRegel?.rechtsgrundlage;
      const befreiung = zuzRegel?.befreiung?.[bereich] || '';

      const zuzahlungText = hatZuzahlung
        ? satzProzent != null
          ? `${formatEuro(aktuell.zuzahlung)} · ${satzProzent} % des Preises je Einheit (Anlage 2, nachrichtlich)`
          : formatEuro(aktuell.zuzahlung)
        : 'keine Zuzahlung';
      const abDe = formatDatumDe(aktuell.gueltig_ab);
      const bisDe = gueltigBisText(aktuell.gueltig_bis);

      const tldrTeile = [
        `Die Positionsnummer ${hpnr} (${label}) im Bereich ${bereichInfo.name} wird ab ${abDe} mit ${preisText} vergütet.`,
      ];
      if (hatZuzahlung) {
        if (satzProzent != null && voGebuehr != null && altersgrenze != null) {
          tldrTeile.push(
            `Der Zuzahlungsanteil für Versicherte, die das ${altersgrenze}. Lebensjahr vollendet haben, beträgt ${zuzahlungText}. ${voSatz}.`
          );
        } else {
          tldrTeile.push(`Die anteilige Zuzahlung beträgt ${formatEuro(aktuell.zuzahlung)} je Einheit.`);
        }
      } else {
        tldrTeile.push('Für diese Position fällt keine Zuzahlung an.');
      }
      if (dauerAktuell) {
        tldrTeile.push(dauerAktuell.tldr);
      }
      tldr = tldrTeile.join(' ');

      const zeilenAktuell = [
        ['Positionsnummer', hpnr],
        ['Leistungsbezeichnung', label],
        ['Vergütung je Einheit', preisText],
        ['Zuzahlung je Einheit', zuzahlungText],
        ['Gültig ab', abDe || '–'],
        ['Gültig bis', bisDe || '–'],
      ];
      if (bereich === 'physio' && aktuell.x && aktuell.x !== hpnr) {
        zeilenAktuell.push([
          'Platzhalter-Code (Anlage 2)',
          formatierePhysioPlatzhalter(aktuell.x, resolvePositionsnummer, regelwerk),
        ]);
      }
      if (dauerAktuell) {
        zeilenAktuell.push([dauerAktuell.bezeichnung, dauerAktuell.wert]);
      }
      if (diagnosegruppen.length > 0) {
        zeilenAktuell.push(['Diagnosegruppen', diagnosegruppen.join(', ')]);
      } else if (aktuell.kat) {
        zeilenAktuell.push(['Leistungsgruppe', String(aktuell.kat)]);
      }
      if (notiz) {
        zeilenAktuell.push(['Hinweis', String(notiz)]);
      }

      tabellen.push({
        caption: `Vergütung für Positionsnummer ${hpnr} (${bereichInfo.name})`,
        kopf: ['Merkmal', 'Angabe'],
        zeilen: zeilenAktuell,
        schluessel_wert: true,
      });

      const faqZuzahlungAntwort = hatZuzahlung
        ? satzProzent != null && voGebuehr != null && altersgrenze != null
          ? `Für Versicherte, die das ${altersgrenze}. Lebensjahr vollendet haben, beträgt der Anteil je Einheit ${zuzahlungText}. ${voSatz}${rechtsgrundlage ? ` (${rechtsgrundlage})` : ''}. ${befreiung}`.trim()
          : `Die anteilige Zuzahlung beträgt ${formatEuro(aktuell.zuzahlung)} je Einheit.`
        : 'Für diese Positionsnummer fällt keine Zuzahlung an.';

      faq.push(
        {
          frage: `Wie hoch ist die Vergütung für Positionsnummer ${hpnr}?`,
          antwort: `Ab ${abDe} beträgt die Vergütung für ${hpnr} (${label}) ${preisText} je Einheit. Maßgeblich ist ausschließlich die Vergütungsvereinbarung (Anlage 2 zum Vertrag nach § 125 SGB V).`,
        },
        {
          frage: hatZuzahlung
            ? `Wie hoch ist die Zuzahlung bei Positionsnummer ${hpnr}?`
            : `Fällt bei Positionsnummer ${hpnr} eine Zuzahlung an?`,
          antwort: faqZuzahlungAntwort,
        }
      );
    } else {
      tldr = `Für die Positionsnummer ${hpnr} (${label}) im Bereich ${bereichInfo.name} gilt: Derzeit keine gültige Preisangabe hinterlegt.`;
      const zeilenOhnePreis = [
        ['Positionsnummer', hpnr],
        ['Leistungsbezeichnung', label],
        ['Aktuelle Vergütung', 'Derzeit keine gültige Preisangabe hinterlegt.'],
      ];
      if (dauerBasis) {
        zeilenOhnePreis.push([dauerBasis.bezeichnung, dauerBasis.wert]);
      }
      if (diagnosegruppen.length > 0) {
        zeilenOhnePreis.push(['Diagnosegruppen', diagnosegruppen.join(', ')]);
      } else if (basis.kat) {
        zeilenOhnePreis.push(['Leistungsgruppe', String(basis.kat)]);
      }
      if (istDeprecated) {
        zeilenOhnePreis.push(['Vertragsstatus', 'Nicht mehr für aktuelle Verordnungen aktiv.']);
      }
      if (notiz) {
        zeilenOhnePreis.push(['Hinweis', String(notiz)]);
      }
      tabellen.push({
        caption: `Positionsnummer ${hpnr} (${bereichInfo.name})`,
        kopf: ['Merkmal', 'Angabe'],
        zeilen: zeilenOhnePreis,
        schluessel_wert: true,
      });

      faq.push({
        frage: `Wie hoch ist die aktuelle Vergütung für Positionsnummer ${hpnr}?`,
        antwort:
          'Derzeit keine gültige Preisangabe hinterlegt. Maßgeblich ist ausschließlich die Vergütungsvereinbarung (Anlage 2 zum Vertrag nach § 125 SGB V).',
      });
    }

    // Bei 78610: Tabelle der bisherigen Nagelspangen-Positionen (Verordnungen bis 30.09.2025)
    if (bereich === 'podologie' && hpnr === zielFuerAlt) {
      const altTabelle = baueBisherigeNagelspangeTabelle(alteNagelspangeNachHpnr, regelwerk);
      if (altTabelle) {
        tabellen.push(altTabelle);
      }
    }

    if (historie.length > 0) {
      tabellen.push({
        caption: `Bisherige Vergütung (Historie) für Positionsnummer ${hpnr}`,
        kopf: ['Gültig ab', 'Gültig bis', 'Vergütung', 'Zuzahlung je Einheit'],
        zeilen: historie.map(h => [
          formatDatumDe(h.gueltig_ab) || '–',
          gueltigBisText(h.gueltig_bis) || '–',
          formatEuro(h.preis),
          h.zuzahlung != null ? formatEuro(h.zuzahlung) : 'keine Zuzahlung',
        ]),
      });
    }

    if (diagnosegruppen.length > 0) {
      faq.push({
        frage: `Für welche Diagnosegruppen ist Positionsnummer ${hpnr} vorgesehen?`,
        antwort: `Die Position ${hpnr} ist den Diagnosegruppen ${diagnosegruppen.join(', ')} zugeordnet.`,
      });
    } else if (dauerBasis) {
      faq.push({
        frage: dauerBasis.istAufschlag
          ? `Welcher Zeitaufschlag gilt für Positionsnummer ${hpnr}?`
          : `Welche Regelleistungszeit gilt für Positionsnummer ${hpnr}?`,
        antwort: dauerBasis.faq(hpnr),
      });
    }

    const beschreibung = kuerzeBeschreibung(
      aktuell
        ? aktuell.zuzahlung != null
          ? `Positionsnummer ${hpnr} (${label}) in der ${bereichInfo.name}: Vergütung ${formatEuro(aktuell.preis)} ab ${formatDatumDe(aktuell.gueltig_ab)}, Zuzahlung und Eckdaten.`
          : `Positionsnummer ${hpnr} (${label}) in der ${bereichInfo.name}: Vergütung ${formatEuro(aktuell.preis)} ab ${formatDatumDe(aktuell.gueltig_ab)}, keine Zuzahlung.`
        : `Positionsnummer ${hpnr} (${label}) in der ${bereichInfo.name}: Leistungsbezeichnung und Vertragsangaben laut Anlage 2 (§ 125 SGB V).`
    );

    const prioIdx = prioListe.indexOf(hpnr);
    const prioritaet = prioIdx >= 0 ? prioIdx + 1 : 999;

    seiten.push({
      slug,
      url,
      kategorie: bereichInfo.schluessel,
      familie: 'hpnr',
      datenfamilie,
      ist_preisseite: true,
      ist_deprecated: istDeprecated,
      prioritaet,
      hpnr,
      diagnosegruppen,
      titel: `Positionsnummer ${hpnr} (${bereichInfo.name}): ${label}`,
      h1: `Positionsnummer ${hpnr} – ${label}`,
      beschreibung,
      tldr,
      tabellen,
      faq,
      quellen: [quelleneintragPreise(bereich, regelwerk)],
      abgleich_am,
      verwandt: [],
      cta_typ: bereichInfo.cta_typ,
    });
  }

  return seiten;
}

function quelleneintragAnlage3(def) {
  const abschnittInfo = def.kapitel
    ? `, Abschnitt ${def.kapitel} (${def.schluesselname})`
    : ` (${def.schluesselname})`;
  return {
    volltext:
      `GKV-Spitzenverband, Technische Anlage 3 zu den Richtlinien nach § 302 SGB V (TP5), ` +
      `Schlüsselverzeichnisse${abschnittInfo}, Version 21 (Stand 19.09.2025), gültig bis 31.01.2027. ` +
      `Hinweis: Ab 01.02.2027 gilt Version 22. Für Heilmittel sind die Werte in Version 22 nach unserem Abgleich unverändert`,
    link: null,
  };
}

/**
 * Erzeugt die GEO-Seiten für die Heilmittel-relevanten § 302-Schlüsselverzeichnisse aus anlage3_v22.js.
 */
function baueSchluesselSeiten(anlage3) {
  if (!anlage3 || typeof anlage3 !== 'object') return [];
  const seiten = [];

  for (const def of SCHLUESSEL_KAPITEL) {
    const rohObj = anlage3[def.exportName];
    if (!rohObj || typeof rohObj !== 'object') continue;

    /** @type {Array<[string, string]>} */
    const eintraege = [];
    for (const [wert, wertInhalt] of Object.entries(rohObj)) {
      if (def.nurLeistungsbereich) {
        if (!wertInhalt || typeof wertInhalt !== 'object') continue;
        if (wertInhalt.leistungsbereich !== def.nurLeistungsbereich) continue;
        eintraege.push([String(wert), String(wertInhalt.label)]);
      } else {
        if (wertInhalt == null) continue;
        const bedeutung = typeof wertInhalt === 'object' ? wertInhalt.label : wertInhalt;
        if (bedeutung == null) continue;
        eintraege.push([String(wert), String(bedeutung)]);
      }
    }

    eintraege.sort((a, b) => vergleicheStabil(a[0], b[0]));
    if (eintraege.length === 0) continue;

    const ersterWert = eintraege[0][0];
    const letzterWert = eintraege[eintraege.length - 1][0];
    const werteSpanne = eintraege.length > 1 ? `${ersterWert}–${letzterWert}` : ersterWert;
    const wertePhrase = eintraege.length > 1 ? `der Werte ${werteSpanne}` : `des Werts ${ersterWert}`;
    const titel = `${def.titelKurz} (§ 302 Schlüssel): Bedeutung ${wertePhrase}`;
    const h1 = titel;

    const abschnittText = def.kapitel ? `, Abschnitt ${def.kapitel}` : '';
    const tldrListe =
      eintraege.length <= 6
        ? eintraege.length === 1
          ? `Für Heilmittel ist in dieser Tabelle aufgeführt: ${ersterWert} = ${eintraege[0][1]}.`
          : `Im Einzelnen gilt: ${eintraege.map(([w, b]) => `${w} = ${b}`).join('; ')}.`
        : `Für Heilmittel umfasst der Schlüssel ${eintraege.length} Werte von ${ersterWert} (${eintraege[0][1]}) bis ${letzterWert} (${eintraege[eintraege.length - 1][1]}).`;

    const tldr =
      `Der Schlüssel „${def.schluesselname}“ (Anlage 3 TP5 zu § 302 SGB V${abschnittText}) ${def.beschreibungKurz} ` +
      tldrListe;

    const faq = [
      {
        frage: `Was bedeutet der Wert ${ersterWert} beim Schlüssel ${def.titelKurz}?`,
        antwort: `Der Schlüsselwert ${ersterWert} steht in Anlage 3 TP5 (§ 302 SGB V${abschnittText}) sinngemäß für: ${eintraege[0][1]}. Maßgeblich ist der Wortlaut der Anlage 3.`,
      },
    ];
    if (eintraege.length >= 2) {
      faq.push({
        frage: `Wofür steht der Wert ${eintraege[1][0]} im Schlüssel ${def.titelKurz}?`,
        antwort: `Der Wert ${eintraege[1][0]} steht in Anlage 3 TP5 (§ 302 SGB V${abschnittText}) sinngemäß für: ${eintraege[1][1]}. Maßgeblich ist der Wortlaut der Anlage 3.`,
      });
    }
    faq.push({
      frage: `Welche Werte umfasst der Schlüssel ${def.titelKurz} für Heilmittel?`,
      antwort:
        `Für Heilmittel sind hier ${eintraege.length} ` +
        `${eintraege.length === 1 ? 'Wert' : 'Werte'} aufgeführt (${eintraege.map(([w]) => w).join(', ')}); als „nicht belegt“ gekennzeichnete und fachfremde Werte der Anlage 3 TP5 (Version 21${abschnittText}) sind weggelassen. ` +
        `Ab 01.02.2027 gilt Version 22; für Heilmittel sind die Werte in Version 22 nach unserem Abgleich unverändert.`,
    });

    const beschreibung = kuerzeBeschreibung(
      `${def.titelKurz} nach § 302 SGB V (Anlage 3 TP5${abschnittText}): ` +
        `${eintraege.length === 1 ? `Wert ${ersterWert}` : `${eintraege.length} Werte (${werteSpanne})`} mit Bedeutung für Heilmittelpraxen.`
    );

    const url = `/daten/${def.slug}.html`;
    seiten.push({
      slug: def.slug,
      url,
      kategorie: 'genel',
      familie: 'schluessel',
      datenfamilie: 'schluessel',
      code: def.exportName,
      titel,
      h1,
      beschreibung,
      tldr,
      tabellen: [
        {
          caption: `${def.titelKurz} – Schlüsselwerte (Anlage 3 TP5${abschnittText})`,
          kopf: ['Wert', 'Bedeutung (Kurzfassung)'],
          zeilen: eintraege,
          schluessel_wert: true,
          ...(def.nurLeistungsbereich
            ? { hinweis: `Abgebildet sind ausschließlich die Heilmittel-Codes des Leistungsbereichs ${def.nurLeistungsbereich}.` }
            : {}),
        },
      ],
      faq,
      quellen: [quelleneintragAnlage3(def)],
      abgleich_am: anlage3.abgleich_am || null,
      verwandt: [],
      cta_typ: BEREICHE.genel.cta_typ,
    });
  }

  return seiten;
}

/**
 * Erzeugt die GEO-Seiten für die einzelnen Heilmittel/Maßnahmen laut HeilM-RL (Erster Teil, §§ 18–40).
 */
export function baueMassnahmenSeiten(daten, regelwerk = {}) {
  if (!daten || !Array.isArray(daten.massnahmen)) return [];
  const meta = daten._meta || {};
  const quelleBasis = regelwerk?.quellen?.heilmrl
    ? { ...regelwerk.quellen.heilmrl }
    : quelleneintragHeilMRL(meta);
  const abgleichAm = meta.abgleich_am || null;

  const seiten = [];
  for (const eintrag of daten.massnahmen) {
    if (!eintrag || typeof eintrag !== 'object') continue;
    const bereichInfo = BEREICHE[eintrag.bereich];
    const slug = String(eintrag.slug || '').trim();
    const titelKurz = String(eintrag.titel || '').trim();
    const paragraf = String(eintrag.paragraf || '').trim();
    const kurzfassung = String(eintrag.kurzfassung || '').trim();
    if (!bereichInfo || !slug || !titelKurz || !paragraf || !kurzfassung) continue;

    const inhalte = Array.isArray(eintrag.inhalte)
      ? eintrag.inhalte.map(p => String(p || '').trim()).filter(Boolean)
      : [];
    const hinweise = Array.isArray(eintrag.hinweise)
      ? eintrag.hinweise.map(h => String(h || '').trim()).filter(Boolean)
      : typeof eintrag.hinweise === 'string' && eintrag.hinweise.trim()
        ? [eintrag.hinweise.trim()]
        : [];

    const url = `/daten/${slug}.html`;
    const titel = `${titelKurz} (${bereichInfo.name}, ${paragraf} HeilM-RL)`;
    const h1 = `${titelKurz} – ${paragraf} HeilM-RL`;
    const tldr = `${kurzfassung} (Kurzfassung in eigenen Worten nach ${paragraf} HeilM-RL; maßgeblich ist ausschließlich das Originaldokument.)`;
    const beschreibung = kuerzeBeschreibung(
      `${titelKurz} laut ${paragraf} HeilM-RL (${bereichInfo.name}): Kurzfassung zu Zielen, Inhalten und Verordnung.`
    );

    const eckdatenZeilen = [
      ['Fachbereich', bereichInfo.name],
      ['Maßnahme', titelKurz],
      ['Rechtsgrundlage', `Heilmittel-Richtlinie (HeilM-RL), ${paragraf}`],
      ['Darstellungsform', 'Kurzfassung in eigenen Worten'],
    ];
    // eintrag.quelle_zeilen = interner Prüfanker (Zeilen unserer txt-Fassung), erscheint nicht auf der Seite.

    const listen = [];
    if (inhalte.length > 0) {
      listen.push({
        titel: `Ziele und Inhalte laut Richtlinie (${paragraf}, Kurzfassung)`,
        eintraege: inhalte,
      });
    }
    if (hinweise.length > 0) {
      listen.push({
        titel: 'Verordnungshinweise und Abgrenzung (Kurzfassung)',
        eintraege: hinweise,
      });
    }

    const faq = [
      {
        frage: `Was ist ${titelKurz} laut Heilmittel-Richtlinie?`,
        antwort: `${kurzfassung} (Kurzfassung nach ${paragraf} HeilM-RL; maßgeblich ist das Originaldokument.)`,
      },
    ];
    if (inhalte.length > 0) {
      faq.push({
        frage: `Welche Ziele und Inhalte nennt ${paragraf} HeilM-RL für ${titelKurz}?`,
        antwort: `In der Kurzfassung umfasst die Maßnahme laut Richtlinie: ${inhalte.join(' ')}`,
      });
    }
    if (hinweise.length > 0) {
      faq.push({
        frage: `Was ist bei der Verordnung von ${titelKurz} laut HeilM-RL zu beachten?`,
        antwort: `${hinweise.join(' ')} (Kurzfassung nach HeilM-RL.)`,
      });
    }

    seiten.push({
      slug,
      url,
      kategorie: bereichInfo.schluessel,
      familie: 'massnahme',
      datenfamilie: 'massnahme',
      titel,
      h1,
      beschreibung,
      tldr,
      tabellen: [
        {
          caption: `Eckdaten zu ${titelKurz} (${paragraf} HeilM-RL)`,
          kopf: ['Merkmal', 'Angabe (Kurzfassung)'],
          zeilen: eckdatenZeilen,
          schluessel_wert: true,
        },
      ],
      listen,
      faq,
      quellen: [{ ...quelleBasis }],
      abgleich_am: abgleichAm,
      verwandt: [],
      cta_typ: bereichInfo.cta_typ,
    });
  }

  return seiten;
}

/**
 * Erzeugt die allgemeinen HeilM-RL-Datenseiten (Anlage 3 Verordnungsänderungen, Anlage 1 nicht verordnungsfähige Heilmittel).
 * Interne quelle_zeilen-Felder werden nicht in das Seitenmodell übernommen.
 */
export function baueHeilmrlAllgemeinSeiten(daten, regelwerk = {}) {
  if (!daten || typeof daten !== 'object') return [];
  const meta = daten._meta || {};
  const abgleichAm = meta.abgleich_am || null;
  const quelleRegelwerk = regelwerk?.quellen?.heilmrl ? { ...regelwerk.quellen.heilmrl } : null;

  const baueAllgemeinModell = (satz, familie, kopf, baueZeile) => {
    if (!satz || typeof satz !== 'object') return null;
    const slug = String(satz.slug || '').trim();
    const titel = String(satz.titel || '').trim();
    const h1 = String(satz.h1 || titel).trim();
    const tldr = String(satz.tldr || '').trim();
    const zeilen = baueZeile();
    if (!slug || !titel || !tldr || zeilen.length === 0) return null;

    const quelle = quelleRegelwerk
      ? { ...quelleRegelwerk }
      : quelleneintragHeilMRL({
          ...meta,
          ...(satz.quelle_titel ? { quelle: satz.quelle_titel } : {}),
        });

    const listen = Array.isArray(satz.hinweise_listen)
      ? satz.hinweise_listen
          .filter(l => l && l.titel && Array.isArray(l.eintraege) && l.eintraege.length > 0)
          .map(l => ({
            titel: String(l.titel).trim(),
            eintraege: l.eintraege.map(e => String(e || '').trim()).filter(Boolean),
          }))
      : [];

    const faq = Array.isArray(satz.faq)
      ? satz.faq
          .filter(f => f && f.frage && f.antwort)
          .map(f => ({
            frage: String(f.frage).trim(),
            antwort: String(f.antwort).trim(),
          }))
      : [];

    return {
      slug,
      url: `/daten/${slug}.html`,
      kategorie: BEREICHE.genel.schluessel,
      familie,
      datenfamilie: 'heilmrl_allgemein',
      titel,
      h1,
      beschreibung: kuerzeBeschreibung(satz.beschreibung || tldr),
      tldr,
      tabellen: [
        {
          caption: String(satz.tabelle_caption || titel).trim(),
          kopf,
          zeilen,
          schluessel_wert: true,
          ...(satz.tabelle_hinweis ? { hinweis: String(satz.tabelle_hinweis).trim() } : {}),
        },
      ],
      listen,
      faq,
      quellen: [quelle],
      abgleich_am: abgleichAm,
      verwandt: [],
      cta_typ: BEREICHE.genel.cta_typ,
    };
  };

  const seiten = [];

  const voSatz = daten.verordnung_aendern;
  const voModell = baueAllgemeinModell(
    voSatz,
    'vo_aenderung',
    ['Änderungsfall', 'Was darf geändert werden / Voraussetzung', 'Unterschrift/Rücksprache nötig?', 'Fundstelle'],
    () =>
      Array.isArray(voSatz?.faelle)
        ? voSatz.faelle
            .filter(f => f && f.aenderungsfall && f.voraussetzung && f.unterschrift_ruecksprache && f.fundstelle)
            .map(f => [
              String(f.aenderungsfall).trim(),
              String(f.voraussetzung).trim(),
              String(f.unterschrift_ruecksprache).trim(),
              String(f.fundstelle).trim(),
            ])
        : []
  );
  if (voModell) seiten.push(voModell);

  const nvfSatz = daten.nicht_verordnungsfaehig;
  const nvfModell = baueAllgemeinModell(
    nvfSatz,
    'nicht_verordnungsfaehig',
    ['Maßnahme', 'Abschnitt', 'Fundstelle'],
    () =>
      Array.isArray(nvfSatz?.eintraege)
        ? nvfSatz.eintraege
            .filter(e => e && e.massnahme && e.abschnitt && e.fundstelle)
            .map(e => [
              String(e.massnahme).trim(),
              String(e.abschnitt).trim(),
              String(e.fundstelle).trim(),
            ])
        : []
  );
  if (nvfModell) seiten.push(nvfModell);

  return seiten;
}

function leseBereichsPositionen(bereich, modul) {
  if (!modul || typeof modul !== 'object') return [];
  if (bereich === 'podologie') {
    if (Array.isArray(modul.PODOLOGIE_PREISFENSTER)) return extrahiereFensterZeilen(modul.PODOLOGIE_PREISFENSTER);
    return [
      ...(Array.isArray(modul.PODOLOGIE_POSITIONS_2025) ? modul.PODOLOGIE_POSITIONS_2025 : []),
      ...(Array.isArray(modul.PODOLOGIE_POSITIONS_2026) ? modul.PODOLOGIE_POSITIONS_2026 : []),
    ];
  } else if (bereich === 'physio') {
    if (Array.isArray(modul.PHYSIO_PREISFENSTER)) return extrahiereFensterZeilen(modul.PHYSIO_PREISFENSTER);
    if (Array.isArray(modul.PHYSIO_POSITIONS)) return modul.PHYSIO_POSITIONS;
    if (Array.isArray(modul.PHYSIO_POSITIONS_2026)) return modul.PHYSIO_POSITIONS_2026;
  } else if (bereich === 'ergo') {
    if (Array.isArray(modul.ERGO_PREISFENSTER)) return extrahiereFensterZeilen(modul.ERGO_PREISFENSTER);
    if (Array.isArray(modul.ERGO_POSITIONS)) return modul.ERGO_POSITIONS;
    if (Array.isArray(modul.ERGO_POSITIONS_2026)) return modul.ERGO_POSITIONS_2026;
  } else if (bereich === 'logo') {
    if (Array.isArray(modul.LOGO_PREISFENSTER)) return extrahiereFensterZeilen(modul.LOGO_PREISFENSTER);
    if (Array.isArray(modul.LOGO_POSITIONS)) return modul.LOGO_POSITIONS;
    if (Array.isArray(modul.LOGO_POSITIONS_2026)) return modul.LOGO_POSITIONS_2026;
  }
  return [];
}

/**
 * Filtert die telemedizinischen Positionsnummern (telemed: true) eines Bereichs aus dem Positionsmodul.
 * Ermittelt ausschließlich Positionsnummer, Platzhaltercode (falls vorhanden), Bezeichnung und Dauer
 * ohne Preise oder Zuzahlungen, damit die Ausgaben mit den Positionsdateien synchron bleiben.
 *
 * @param {'physio' | 'ergo' | 'logo'} bereich
 * @param {any} modul
 * @param {string | null} [heute=null]
 * @returns {Array<{ hpnr: string, x: string | null, label: string, dauer: string, hatPreis: boolean }>}
 */
export function ermittleTelemedPositionen(bereich, modul, heute = null) {
  const rohZeilen = leseBereichsPositionen(bereich, modul);
  if (rohZeilen.length === 0) return [];

  const resolveFn =
    bereich === 'physio' && typeof modul.resolvePositionsnummer === 'function'
      ? modul.resolvePositionsnummer
      : null;

  /** @type {Map<string, any[]>} */
  const nachHpnr = new Map();
  for (const z of rohZeilen) {
    if (!z || z.telemed !== true) continue;
    if (z.deprecated || (heute && z.ungueltig_ab && z.ungueltig_ab <= heute)) continue;
    const hpnr = bereich === 'physio' ? loesePhysioHpnr(z, resolveFn) : String(z.hpnr || '').trim();
    if (!hpnr) continue;
    if (!nachHpnr.has(hpnr)) nachHpnr.set(hpnr, []);
    nachHpnr.get(hpnr).push({ ...z, hpnr });
  }

  const ergebnis = [];
  for (const hpnr of [...nachHpnr.keys()].sort(vergleicheStabil)) {
    const eintraege = nachHpnr
      .get(hpnr)
      .slice()
      .sort((a, b) => {
        const cmp = vergleicheIso(a.gueltig_ab, b.gueltig_ab);
        return cmp !== 0 ? cmp : vergleicheIso(a.gueltig_bis, b.gueltig_bis);
      });
    const aktiv = heute
      ? eintraege.filter(e => (!e.gueltig_ab || e.gueltig_ab <= heute) && (!e.gueltig_bis || heute <= e.gueltig_bis))
      : [];
    const gewaehlt = aktiv.length > 0 ? aktiv[aktiv.length - 1] : eintraege[eintraege.length - 1];
    const dauerInfo = formatiereDauerAngabe(gewaehlt.dauer);
    ergebnis.push({
      hpnr,
      x: gewaehlt.x ? String(gewaehlt.x).trim() : null,
      label: String(gewaehlt.label || hpnr).trim(),
      dauer: dauerInfo ? dauerInfo.wert : '–',
      hatPreis: gewaehlt.preis != null,
    });
  }
  return ergebnis;
}

/**
 * Erzeugt die Telemedizin-Datenseiten (allgemein/heilmittel-telemedizin sowie physiotherapie/ergotherapie/logopaedie).
 * Ermittelt Positionen dynamisch per Filter (`telemed: true`) ohne Preise/Zuzahlungen und verlinkt auf bestehende HPNR-Seiten.
 * Interne quelle_zeilen-Felder werden nicht in das Seitenmodell übernommen.
 *
 * @param {any} daten
 * @param {any} [regelwerk={}]
 * @param {{ physio?: any, ergo?: any, logo?: any }} [positionen={}]
 * @param {{ heute?: string | null }} [optionen={}]
 * @returns {any[]}
 */
export function baueTelemedizinSeiten(daten, regelwerk = {}, positionen = {}, { heute = null } = {}) {
  if (!daten || typeof daten !== 'object') return [];
  const meta = daten._meta || {};
  const abgleichAm = meta.abgleich_am || null;
  const quelleHeilMRL = regelwerk?.quellen?.heilmrl
    ? { ...regelwerk.quellen.heilmrl }
    : quelleneintragHeilMRL(meta);

  const bereinigeListen = satz =>
    Array.isArray(satz?.hinweise_listen)
      ? satz.hinweise_listen
          .filter(l => l && l.titel && Array.isArray(l.eintraege) && l.eintraege.length > 0)
          .map(l => ({
            titel: String(l.titel).trim(),
            eintraege: l.eintraege.map(e => String(e || '').trim()).filter(Boolean),
          }))
      : [];

  const bereinigeFaq = satz =>
    Array.isArray(satz?.faq)
      ? satz.faq
          .filter(f => f && f.frage && f.antwort)
          .map(f => ({
            frage: String(f.frage).trim(),
            antwort: String(f.antwort).trim(),
          }))
      : [];

  const bereinigePunkteZeilen = satz =>
    Array.isArray(satz?.punkte)
      ? satz.punkte
          .filter(p => p && p.thema && p.inhalt && p.fundstelle)
          .map(p => [
            String(p.thema).trim(),
            String(p.inhalt).trim(),
            String(p.fundstelle).trim(),
          ])
      : [];

  const seiten = [];

  // 1. Allgemeine HeilM-RL-Seite (allgemein/heilmittel-telemedizin)
  const allg = daten.allgemein;
  if (allg && typeof allg === 'object') {
    const slug = String(allg.slug || '').trim();
    const titel = String(allg.titel || '').trim();
    const h1 = String(allg.h1 || titel).trim();
    const tldr = String(allg.tldr || '').trim();
    const zeilen = bereinigePunkteZeilen(allg);
    if (slug && titel && tldr && zeilen.length > 0) {
      seiten.push({
        slug,
        url: `/daten/${slug}.html`,
        kategorie: BEREICHE.genel.schluessel,
        familie: 'telemedizin',
        datenfamilie: 'telemedizin',
        titel,
        h1,
        beschreibung: kuerzeBeschreibung(allg.beschreibung || tldr),
        tldr,
        tabellen: [
          {
            caption: String(allg.tabelle_caption || titel).trim(),
            kopf: ['Regelungsbereich', 'Voraussetzung laut HeilM-RL (Kurzfassung)', 'Fundstelle'],
            zeilen,
            schluessel_wert: true,
            ...(allg.tabelle_hinweis ? { hinweis: String(allg.tabelle_hinweis).trim() } : {}),
          },
        ],
        listen: bereinigeListen(allg),
        faq: bereinigeFaq(allg),
        quellen: [{ ...quelleHeilMRL }],
        abgleich_am: abgleichAm,
        verwandt: ['physiotherapie/telemedizin', 'ergotherapie/telemedizin', 'logopaedie/telemedizin'],
        cta_typ: BEREICHE.genel.cta_typ,
      });
    }
  }

  // 2. Bereichsseiten (physio, ergo, logo)
  for (const bereich of ['physio', 'ergo', 'logo']) {
    const satz = daten.bereiche?.[bereich];
    const bereichInfo = BEREICHE[bereich];
    if (!satz || typeof satz !== 'object' || !bereichInfo) continue;

    const slug = String(satz.slug || '').trim();
    const titel = String(satz.titel || '').trim();
    const h1 = String(satz.h1 || titel).trim();
    const basisTldr = String(satz.tldr || '').trim();
    const punkteZeilen = bereinigePunkteZeilen(satz);
    const telePos = ermittleTelemedPositionen(bereich, positionen?.[bereich], heute);
    if (!slug || !titel || !basisTldr || (punkteZeilen.length === 0 && telePos.length === 0)) continue;

    const tabellen = [];
    if (telePos.length > 0) {
      tabellen.push({
        caption: String(satz.positionen_caption || `Telemedizinische Positionsnummern (${bereichInfo.name})`).trim(),
        kopf: ['Positionsnummer', 'Bezeichnung', 'Dauer'],
        zeilen: telePos.map(p => [p.hpnr, p.label, p.dauer]),
        schluessel_wert: true,
        ...(satz.positionen_hinweis ? { hinweis: String(satz.positionen_hinweis).trim() } : {}),
      });
    }
    if (punkteZeilen.length > 0) {
      tabellen.push({
        caption: String(satz.tabelle_caption || titel).trim(),
        kopf: ['Regelungsbereich', 'Grundsatz / Einordnung (Kurzfassung)', 'Fundstelle'],
        zeilen: punkteZeilen,
        schluessel_wert: true,
        ...(satz.tabelle_hinweis ? { hinweis: String(satz.tabelle_hinweis).trim() } : {}),
      });
    }

    const posCodes = telePos.map(p => p.hpnr);
    const tldr =
      telePos.length > 0
        ? `${basisTldr} In der hinterlegten Vergütungsliste sind derzeit ${telePos.length} telemedizinische Positionsnummern ausgewiesen (${posCodes.join(', ')}; Preise siehe verlinkte Positionsnummer-Seiten).`
        : basisTldr;

    const basisFaq = bereinigeFaq(satz);
    const posFaq =
      telePos.length > 0
        ? [
            {
              frage: `Welche telemedizinischen Positionsnummern gibt es in der ${bereichInfo.name}?`,
              antwort:
                `In der hinterlegten Vergütungsliste (Anlage 2) sind derzeit ${telePos.length} telemedizinische Positionsnummern ausgewiesen: ` +
                `${telePos.map(p => `${p.hpnr} (${p.label}, ${p.dauer})`).join('; ')}. ` +
                `Preise und Zuzahlungen sind auf den jeweils verlinkten Positionsnummer-Seiten dargestellt.`,
            },
          ]
        : [];
    const faq = [...posFaq, ...basisFaq].slice(0, 5);

    const quellen = [{ ...quelleHeilMRL }];
    if (bereich === 'physio' && regelwerk?.quellen?.physio_vertrag) {
      quellen.push({ ...regelwerk.quellen.physio_vertrag });
    }
    quellen.push(quelleneintragPreise(bereich, regelwerk));

    const verwandt = [
      'allgemein/heilmittel-telemedizin',
      ...telePos
        .filter(p => p.hatPreis)
        .map(p => `${bereichInfo.ordner}/positionsnummer-${normalisiereCode(p.hpnr)}`),
    ];

    seiten.push({
      slug,
      url: `/daten/${slug}.html`,
      kategorie: bereichInfo.schluessel,
      familie: 'telemedizin',
      datenfamilie: 'telemedizin',
      titel,
      h1,
      beschreibung: kuerzeBeschreibung(satz.beschreibung || tldr),
      tldr,
      tabellen,
      listen: bereinigeListen(satz),
      faq,
      quellen,
      abgleich_am: abgleichAm,
      verwandt,
      cta_typ: bereichInfo.cta_typ,
    });
  }

  return seiten;
}

function quelleneintraegeBlankoErgo(meta, regelwerk) {
  const quellenCfg = regelwerk?.quellen || {};
  const schluessel = [
    ['blanko_ergo_vertrag', 'Vertrag nach § 125a SGB V über die Heilmittelversorgung mit erweiterter Versorgungsverantwortung in der Ergotherapie und deren Vergütung i. d. F. vom 01.04.2024 (gemäß Schiedsspruch 2 HE 27-23 vom 14.12.2023)'],
    ['blanko_ergo_anlage1', 'Anlage 1 (Indikationsspezifische Anlage für die Diagnosegruppen PS3, PS4 und SB1) zum Vertrag nach § 125a SGB V für Ergotherapie i. d. F. vom 01.04.2024'],
    ['blanko_ergo_anlage3', 'Anlage 3 (Notwendige Angaben auf der Heilmittelverordnung mit erweiterter Versorgungsverantwortung) zum Vertrag nach § 125a SGB V für Ergotherapie i. d. F. vom 01.04.2024'],
    ['blanko_ergo_fak', 'Fragen-Antworten-Katalog zum Vertrag nach § 125a SGB V in der Ergotherapie (Fassung vom 29.07.2025; nicht normativ, Vorrang hat der Vertrag)'],
  ];
  const liste = schluessel.map(([key, fallbackTitel]) => {
    const q = quellenCfg[key];
    if (q && q.volltext) {
      return { volltext: q.volltext, link: q.link || null };
    }
    return {
      herausgeber: 'GKV-Spitzenverband, BED und DVE',
      titel: fallbackTitel,
      stand: null,
      gueltig_ab: null,
      link: null,
    };
  });
  const heilmrl = quellenCfg.heilmrl ? { ...quellenCfg.heilmrl } : quelleneintragHeilMRL(meta);
  liste.push(heilmrl);
  return liste;
}

/**
 * Erzeugt die 4 Datenseiten der Familie `blanko_ergo` (Übersicht + SB1, PS3, PS4).
 * Interne `quelle_zeilen`-Felder werden nicht in die Seitenmodelle übernommen.
 *
 * @param {any} daten
 * @param {any} [regelwerk={}]
 * @returns {any[]}
 */
export function baueBlankoErgoSeiten(daten, regelwerk = {}) {
  if (!daten || typeof daten !== 'object') return [];
  const meta = daten._meta || {};
  const abgleichAm = meta.abgleich_am || null;
  const bereichInfo = BEREICHE.ergo;
  const quellen = quelleneintraegeBlankoErgo(meta, regelwerk);

  const bereinigeListen = satz =>
    Array.isArray(satz)
      ? satz
          .filter(l => l && l.titel && Array.isArray(l.eintraege) && l.eintraege.length > 0)
          .map(l => ({
            titel: String(l.titel).trim(),
            eintraege: l.eintraege.map(e => String(e || '').trim()).filter(Boolean),
          }))
      : [];

  const bereinigeFaq = satz =>
    Array.isArray(satz)
      ? satz
          .filter(f => f && f.frage && f.antwort)
          .map(f => ({
            frage: String(f.frage).trim(),
            antwort: String(f.antwort).trim(),
          }))
      : [];

  const seiten = [];
  const gruppenEintraege =
    daten.diagnosegruppen && typeof daten.diagnosegruppen === 'object'
      ? Object.values(daten.diagnosegruppen).filter(g => g && g.slug && g.code)
      : [];
  const gruppenSlugs = gruppenEintraege.map(g => String(g.slug).trim());

  // 1. Übersichtsseite (ergotherapie/blankoverordnung)
  const ueb = daten.uebersicht;
  if (ueb && typeof ueb === 'object') {
    const slug = String(ueb.slug || '').trim();
    const titel = String(ueb.titel || '').trim();
    const h1 = String(ueb.h1 || titel).trim();
    const tldr = String(ueb.tldr || '').trim();
    const regelnZeilen = Array.isArray(ueb.punkte)
      ? ueb.punkte
          .filter(p => p && p.thema && p.inhalt && p.fundstelle)
          .map(p => [String(p.thema).trim(), String(p.inhalt).trim(), String(p.fundstelle).trim()])
      : [];

    if (slug && titel && tldr && regelnZeilen.length > 0) {
      const tabellen = [
        {
          caption: String(ueb.tabelle_caption || titel).trim(),
          kopf: ['Regelungsbereich', 'Regelung laut Vertrag, Anlagen und HeilM-RL (Kurzfassung)', 'Fundstelle'],
          zeilen: regelnZeilen,
          schluessel_wert: true,
          ...(ueb.tabelle_hinweis ? { hinweis: String(ueb.tabelle_hinweis).trim() } : {}),
        },
      ];
      if (ueb.ampel_tabelle && Array.isArray(ueb.ampel_tabelle.zeilen) && ueb.ampel_tabelle.zeilen.length > 0) {
        tabellen.push({
          caption: String(ueb.ampel_tabelle.caption || 'Ampelsystem der Blankoverordnung Ergotherapie').trim(),
          kopf: (ueb.ampel_tabelle.kopf || []).map(k => String(k).trim()),
          zeilen: ueb.ampel_tabelle.zeilen.map(z => z.map(w => String(w).trim())),
          schluessel_wert: true,
          ...(ueb.ampel_tabelle.hinweis ? { hinweis: String(ueb.ampel_tabelle.hinweis).trim() } : {}),
        });
      }

      const verwandt = [
        ...gruppenSlugs,
        ...gruppenEintraege.map(g => `${bereichInfo.ordner}/diagnosegruppe-${normalisiereCode(g.code)}`),
      ];

      seiten.push({
        slug,
        url: `/daten/${slug}.html`,
        kategorie: bereichInfo.schluessel,
        familie: 'blanko_ergo',
        datenfamilie: 'blanko_ergo',
        titel,
        h1,
        beschreibung: kuerzeBeschreibung(ueb.beschreibung || tldr),
        tldr,
        tabellen,
        listen: bereinigeListen(ueb.hinweise_listen),
        faq: bereinigeFaq(ueb.faq),
        quellen: quellen.map(q => ({ ...q })),
        abgleich_am: abgleichAm,
        verwandt,
        cta_typ: bereichInfo.cta_typ,
      });
    }
  }

  // 2. Diagnosegruppenseiten (SB1, PS3, PS4)
  const uebersichtSlug = ueb?.slug ? String(ueb.slug).trim() : null;
  for (const g of gruppenEintraege) {
    const code = String(g.code).trim();
    const slug = String(g.slug).trim();
    const titel = String(g.titel || '').trim();
    const h1 = String(g.h1 || titel).trim();
    const tldr = String(g.tldr || '').trim();
    const eckdatenZeilen = Array.isArray(g.eckdaten)
      ? g.eckdaten
          .filter(e => e && e.merkmal && e.angabe && e.fundstelle)
          .map(e => [String(e.merkmal).trim(), String(e.angabe).trim(), String(e.fundstelle).trim()])
      : [];
    const ampelZeilen = Array.isArray(g.ampel_phasen)
      ? g.ampel_phasen
          .filter(a => a && a.phase && a.schwelle && a.wirkung && a.fundstelle)
          .map(a => [
            String(a.phase).trim(),
            String(a.schwelle).trim(),
            String(a.wirkung).trim(),
            String(a.fundstelle).trim(),
          ])
      : [];

    if (!slug || !titel || !tldr || (eckdatenZeilen.length === 0 && ampelZeilen.length === 0)) continue;

    const tabellen = [];
    if (eckdatenZeilen.length > 0) {
      tabellen.push({
        caption: String(g.eckdaten_caption || `Eckdaten Blankoverordnung ${code}`).trim(),
        kopf: ['Merkmal', 'Angabe (Kurzfassung)', 'Fundstelle'],
        zeilen: eckdatenZeilen,
        schluessel_wert: true,
        ...(g.eckdaten_hinweis ? { hinweis: String(g.eckdaten_hinweis).trim() } : {}),
      });
    }
    if (ampelZeilen.length > 0) {
      tabellen.push({
        caption: String(g.ampel_caption || `Ampelsystem für ${code}`).trim(),
        kopf: ['Ampelphase', 'Zeitintervalle (à 15 Min.)', 'Wirkung & Bedingung (Kurzfassung)', 'Fundstelle'],
        zeilen: ampelZeilen,
        schluessel_wert: true,
        ...(g.ampel_hinweis ? { hinweis: String(g.ampel_hinweis).trim() } : {}),
      });
    }

    const verwandt = [
      ...(uebersichtSlug ? [uebersichtSlug] : []),
      `${bereichInfo.ordner}/diagnosegruppe-${normalisiereCode(code)}`,
      ...gruppenSlugs.filter(s => s !== slug),
    ];

    seiten.push({
      slug,
      url: `/daten/${slug}.html`,
      kategorie: bereichInfo.schluessel,
      familie: 'blanko_ergo',
      datenfamilie: 'blanko_ergo',
      code,
      titel,
      h1,
      beschreibung: kuerzeBeschreibung(g.beschreibung || tldr),
      tldr,
      tabellen,
      listen: bereinigeListen(g.listen),
      faq: bereinigeFaq(g.faq),
      quellen: quellen.map(q => ({ ...q })),
      abgleich_am: abgleichAm,
      verwandt,
      cta_typ: bereichInfo.cta_typ,
    });
  }

  return seiten;
}

function quelleneintragFristenVertrag(bereich, regelwerk) {
  const vertragMeta = {
    physio: {
      schluessel: 'physio_vertrag',
      herausgeber: 'GKV-Spitzenverband und Physiotherapie-Verbände',
      titel: 'Vertrag nach § 125 Abs. 1 SGB V über die Versorgung mit Leistungen der Physiotherapie und deren Vergütung',
    },
    ergo: {
      schluessel: 'ergo_vertrag',
      herausgeber: 'GKV-Spitzenverband, BED und DVE',
      titel: 'Vertrag nach § 125 Abs. 1 SGB V über die Versorgung mit Leistungen der Ergotherapie und deren Vergütung',
    },
    logo: {
      schluessel: 'logo_vertrag',
      herausgeber: 'GKV-Spitzenverband',
      titel: 'Vertrag nach § 125 Abs. 1 SGB V über die Versorgung mit Leistungen der Stimm-, Sprech-, Sprach- und Schlucktherapie und deren Vergütung',
    },
    podologie: {
      schluessel: 'podo_vertrag',
      herausgeber: 'GKV-Spitzenverband und Podologie-Verbände',
      titel: 'Vertrag nach § 125 Abs. 1 SGB V über die Versorgung mit Podologie',
    },
  };
  const info = vertragMeta[bereich];
  if (!info) return null;
  const q = regelwerk?.quellen?.[info.schluessel];
  if (q && q.volltext) {
    return {
      volltext: q.volltext,
      link: q.link || null,
    };
  }
  if (q && (q.titel || q.herausgeber)) {
    return { ...q };
  }
  return {
    herausgeber: info.herausgeber,
    titel: info.titel,
    stand: null,
    gueltig_ab: null,
    link: null,
  };
}

/**
 * Erzeugt bis zu 5 Datenseiten der Familie `fristen` (`allgemein/heilmittel-fristen` sowie
 * die Bereichsseiten für `physio`, `ergo`, `logo`, `podologie`).
 * Interne `quelle_zeilen`-Felder werden nicht in die Seitenmodelle übernommen.
 *
 * @param {any} daten
 * @param {any} [regelwerk={}]
 * @returns {any[]}
 */
export function baueFristenSeiten(daten, regelwerk = {}) {
  if (!daten || typeof daten !== 'object') return [];
  const meta = daten._meta || {};
  const abgleichAm = meta.abgleich_am || null;
  const quelleHeilMRL = regelwerk?.quellen?.heilmrl
    ? { ...regelwerk.quellen.heilmrl }
    : quelleneintragHeilMRL(meta);

  const bereinigeListen = satz =>
    Array.isArray(satz?.hinweise_listen)
      ? satz.hinweise_listen
          .map(l => ({
            titel: String(l?.titel || '').trim(),
            eintraege: Array.isArray(l?.eintraege)
              ? l.eintraege.map(e => String(e || '').trim()).filter(Boolean)
              : [],
          }))
          .filter(l => l.titel && l.eintraege.length > 0)
      : [];

  const bereinigeFaq = satz =>
    Array.isArray(satz?.faq)
      ? satz.faq
          .map(f => ({
            frage: String(f?.frage || '').trim(),
            antwort: String(f?.antwort || '').trim(),
          }))
          .filter(f => f.frage && f.antwort)
          .slice(0, 5)
      : [];

  const bereinigePunkteZeilen = satz =>
    Array.isArray(satz?.punkte)
      ? satz.punkte
          .map(p => [
            String(p?.thema || '').trim(),
            String(p?.inhalt || '').trim(),
            String(p?.fundstelle || '').trim(),
          ])
          .filter(([thema, inhalt, fundstelle]) => Boolean(thema && inhalt && fundstelle))
      : [];

  const bereichSchluessel = ['physio', 'ergo', 'logo', 'podologie'];
  const bereichSlugs = bereichSchluessel
    .map(b => String(daten.bereiche?.[b]?.slug || '').trim())
    .filter(Boolean);

  const seiten = [];

  // 1. Allgemeine Fristen-Seite (allgemein/heilmittel-fristen)
  const allg = daten.allgemein;
  let allgSlug = null;
  if (allg && typeof allg === 'object') {
    const slug = String(allg.slug || '').trim();
    const titel = String(allg.titel || '').trim();
    const h1 = String(allg.h1 || titel).trim();
    const tldr = String(allg.tldr || '').trim();
    const punkteZeilen = bereinigePunkteZeilen(allg);

    const vt = allg.vergleich_tabelle;
    const vtKopf = Array.isArray(vt?.kopf)
      ? vt.kopf.map(k => String(k ?? '').trim()).filter(Boolean)
      : [];
    const vtZeilen = Array.isArray(vt?.zeilen)
      ? vt.zeilen
          .filter(z => Array.isArray(z) && (vtKopf.length === 0 || z.length === vtKopf.length))
          .map(z => z.map(w => String(w ?? '').trim()))
          .filter(z => Boolean(z[0]) && z.slice(1).some(Boolean))
      : [];

    const tabellen = [];
    if (punkteZeilen.length > 0) {
      tabellen.push({
        caption: String(allg.tabelle_caption || titel).trim(),
        kopf: ['Regelungsbereich', 'Regelung laut HeilM-RL (Kurzfassung)', 'Fundstelle'],
        zeilen: punkteZeilen,
        schluessel_wert: true,
        ...(allg.tabelle_hinweis ? { hinweis: String(allg.tabelle_hinweis).trim() } : {}),
      });
    }
    if (vtKopf.length > 0 && vtZeilen.length > 0) {
      tabellen.push({
        caption: String(vt.caption || 'Fristen im Vergleich (HeilM-RL und Verträge)').trim(),
        kopf: vtKopf,
        zeilen: vtZeilen,
        schluessel_wert: true,
        ...(vt.hinweis ? { hinweis: String(vt.hinweis).trim() } : {}),
      });
    }

    if (slug && titel && tldr && tabellen.length > 0) {
      allgSlug = slug;
      const quellen = [
        { ...quelleHeilMRL },
        ...bereichSchluessel.map(b => quelleneintragFristenVertrag(b, regelwerk)).filter(Boolean),
      ];
      seiten.push({
        slug,
        url: `/daten/${slug}.html`,
        kategorie: BEREICHE.genel.schluessel,
        familie: 'fristen',
        datenfamilie: 'fristen',
        titel,
        h1,
        beschreibung: kuerzeBeschreibung(allg.beschreibung || tldr),
        tldr,
        tabellen,
        listen: bereinigeListen(allg),
        faq: bereinigeFaq(allg),
        quellen,
        abgleich_am: abgleichAm,
        verwandt: [...bereichSlugs],
        cta_typ: BEREICHE.genel.cta_typ,
      });
    }
  }

  // 2. Bereichsseiten (physio, ergo, logo, podologie)
  for (const bereich of bereichSchluessel) {
    const satz = daten.bereiche?.[bereich];
    const bereichInfo = BEREICHE[bereich];
    if (!satz || typeof satz !== 'object' || !bereichInfo) continue;

    const slug = String(satz.slug || '').trim();
    const titel = String(satz.titel || '').trim();
    const h1 = String(satz.h1 || titel).trim();
    const tldr = String(satz.tldr || '').trim();
    const punkteZeilen = bereinigePunkteZeilen(satz);
    if (!slug || !titel || !tldr || punkteZeilen.length === 0) continue;

    const vertragQuelle = quelleneintragFristenVertrag(bereich, regelwerk);
    const quellen = [{ ...quelleHeilMRL }, ...(vertragQuelle ? [vertragQuelle] : [])];
    const verwandt = [
      ...(allgSlug ? [allgSlug] : []),
      ...bereichSlugs.filter(s => s !== slug),
    ];

    seiten.push({
      slug,
      url: `/daten/${slug}.html`,
      kategorie: bereichInfo.schluessel,
      familie: 'fristen',
      datenfamilie: 'fristen',
      titel,
      h1,
      beschreibung: kuerzeBeschreibung(satz.beschreibung || tldr),
      tldr,
      tabellen: [
        {
          caption: String(satz.tabelle_caption || titel).trim(),
          kopf: ['Regelungsbereich', 'Regelung laut Vertrag und HeilM-RL (Kurzfassung)', 'Fundstelle'],
          zeilen: punkteZeilen,
          schluessel_wert: true,
          ...(satz.tabelle_hinweis ? { hinweis: String(satz.tabelle_hinweis).trim() } : {}),
        },
      ],
      listen: bereinigeListen(satz),
      faq: bereinigeFaq(satz),
      quellen,
      abgleich_am: abgleichAm,
      verwandt,
      cta_typ: bereichInfo.cta_typ,
    });
  }

  return seiten.slice(0, 5);
}

const LEISTUNGSBESCHREIBUNG_MASSNAHMEN = Object.freeze({
  podologie: Object.freeze({
    befundung: 'podologie/massnahme-podologische-therapie',
    hornhautabtragung: 'podologie/massnahme-podologische-therapie',
    nagelbearbeitung: 'podologie/massnahme-podologische-therapie',
    komplexbehandlung: 'podologie/massnahme-podologische-therapie',
    'nagelspange-erstbefund': 'podologie/massnahme-nagelspangenbehandlung',
    nagelspangenbehandlung: 'podologie/massnahme-nagelspangenbehandlung',
    'nagelspange-kontrolle-abschluss': 'podologie/massnahme-nagelspangenbehandlung',
  }),
  physio: Object.freeze({
    massagetherapie: 'physiotherapie/massnahme-massagetherapie',
    'manuelle-lymphdrainage': 'physiotherapie/massnahme-massagetherapie',
    uebungsbehandlung: 'physiotherapie/massnahme-bewegungstherapie',
    chirogymnastik: 'physiotherapie/massnahme-bewegungstherapie',
    krankengymnastik: 'physiotherapie/massnahme-bewegungstherapie',
    'kg-zns': 'physiotherapie/massnahme-bewegungstherapie',
    'manuelle-therapie': 'physiotherapie/massnahme-bewegungstherapie',
    traktionsbehandlung: 'physiotherapie/massnahme-traktionsbehandlung',
    elektrotherapie: 'physiotherapie/massnahme-elektrotherapie',
    kohlensaeurebaeder: 'physiotherapie/massnahme-kohlensaeurebaeder',
    inhalationstherapie: 'physiotherapie/massnahme-inhalationstherapie',
    thermotherapie: 'physiotherapie/massnahme-thermotherapie',
    'standardisierte-heilmittelkombination': 'physiotherapie/massnahme-standardisierte-heilmittelkombination',
  }),
  ergo: Object.freeze({
    'motorisch-funktionelle-behandlung': 'ergotherapie/massnahme-motorisch-funktionelle-behandlung',
    'sensomotorisch-perzeptive-behandlung': 'ergotherapie/massnahme-sensomotorisch-perzeptive-behandlung',
    hirnleistungstraining: 'ergotherapie/massnahme-hirnleistungstraining',
    'psychisch-funktionelle-behandlung': 'ergotherapie/massnahme-psychisch-funktionelle-behandlung',
    thermotherapie: 'ergotherapie/massnahme-therapieergaenzende-massnahmen',
    'temporaere-schiene': 'ergotherapie/massnahme-therapieergaenzende-massnahmen',
  }),
  logo: Object.freeze({
    stimmtherapie: 'logopaedie/massnahme-stimmtherapie',
    sprechtherapie: 'logopaedie/massnahme-sprechtherapie',
    sprachtherapie: 'logopaedie/massnahme-sprachtherapie',
    schlucktherapie: 'logopaedie/massnahme-schlucktherapie',
  }),
});

function quelleneintragAnlage1(schluessel, regelwerk) {
  const anlage1Meta = {
    ergo: {
      schluessel: 'ergo_anlage1',
      herausgeber: 'GKV-Spitzenverband, BED und DVE',
      titel: 'Anlage 1 Leistungsbeschreibung zum Vertrag nach § 125 Abs. 1 SGB V über die Versorgung mit Leistungen der Ergotherapie und deren Vergütung',
    },
    logo: {
      schluessel: 'logo_anlage1',
      herausgeber: 'GKV-Spitzenverband',
      titel: 'Anlage 1 Leistungsbeschreibung zum Vertrag nach § 125 Abs. 1 SGB V über die Versorgung mit Leistungen der Stimm-, Sprech-, Sprach- und Schlucktherapie',
    },
    physio: {
      schluessel: 'physio_anlage1',
      herausgeber: 'GKV-Spitzenverband und Physiotherapie-Verbände',
      titel: 'Anlage 1 Leistungsbeschreibung zum Vertrag nach § 125 Abs. 1 SGB V über die Versorgung mit Leistungen der Physiotherapie',
    },
    podo_1a: {
      schluessel: 'podo_anlage1a',
      herausgeber: 'GKV-Spitzenverband und Podologie-Verbände',
      titel: 'Anlage 1a Leistungsbeschreibung zum Vertrag nach § 125 Abs. 1 SGB V für Podologie (Podologische Therapie)',
    },
    podo_1c: {
      schluessel: 'podo_anlage1c',
      herausgeber: 'GKV-Spitzenverband und Podologie-Verbände',
      titel: 'Anlage 1c Leistungsbeschreibung zum Vertrag nach § 125 Abs. 1 SGB V für Podologie (Nagelkorrekturspangen)',
    },
  };
  const info = anlage1Meta[schluessel];
  if (!info) return null;
  const q = regelwerk?.quellen?.[info.schluessel];
  if (q && q.volltext) {
    return {
      volltext: q.volltext,
      link: q.link || null,
    };
  }
  if (q && (q.titel || q.herausgeber)) {
    return { ...q };
  }
  return {
    herausgeber: info.herausgeber,
    titel: info.titel,
    stand: null,
    gueltig_ab: null,
    link: null,
  };
}

function loesePodologieHpnr(wert) {
  const roh = String(wert || '').trim();
  if (!roh || roh === '–') return '';
  if (/^X\d{4}$/.test(roh)) return `7${roh.slice(1)}`;
  return roh;
}

function loeseLeistungsbeschreibungHpnr(bereich, wert, resolvePhysioFn) {
  const roh = String(wert || '').trim();
  if (!roh || roh === '–') return '';
  if (bereich === 'physio') {
    if (typeof resolvePhysioFn === 'function' && (/^X\d{4}$/.test(roh) || /^\d+$/.test(roh))) {
      try {
        return loesePhysioHpnr({ x: roh }, resolvePhysioFn);
      } catch {
        return roh;
      }
    }
    return roh;
  }
  if (bereich === 'podologie') {
    return loesePodologieHpnr(roh);
  }
  return roh;
}

function ermittleVorhandeneHpnrs(bereich, modul, heute = null, regelwerk = {}) {
  const rohZeilen = leseBereichsPositionen(bereich, modul);
  const resolvePhysioFn =
    bereich === 'physio' && typeof modul?.resolvePositionsnummer === 'function'
      ? modul.resolvePositionsnummer
      : null;
  const ausgeschlosseneAlt = new Set(
    bereich === 'podologie' && Array.isArray(regelwerk?.podologie_nagelspange_alt?.positionen)
      ? regelwerk.podologie_nagelspange_alt.positionen
      : []
  );

  /** @type {Map<string, any[]>} */
  const nachHpnr = new Map();
  for (const z of rohZeilen) {
    if (!z || z.deprecated || (heute && z.ungueltig_ab && z.ungueltig_ab <= heute)) continue;
    let hpnr = '';
    if (bereich === 'physio') {
      hpnr = loesePhysioHpnr(z, resolvePhysioFn);
    } else if (bereich === 'podologie') {
      hpnr = loesePodologieHpnr(z.hpnr || z.x);
    } else {
      hpnr = String(z.hpnr || '').trim();
    }
    if (!hpnr || ausgeschlosseneAlt.has(hpnr)) continue;
    if (!nachHpnr.has(hpnr)) nachHpnr.set(hpnr, []);
    nachHpnr.get(hpnr).push({ ...z, hpnr });
  }

  const vorhanden = new Set();
  for (const [hpnr, liste] of nachHpnr.entries()) {
    const eintraege = liste.slice().sort((a, b) => {
      const cmp = vergleicheIso(a.gueltig_ab, b.gueltig_ab);
      return cmp !== 0 ? cmp : vergleicheIso(a.gueltig_bis, b.gueltig_bis);
    });
    const gewaehlt = heute
      ? eintraege.filter(e => (!e.gueltig_ab || e.gueltig_ab <= heute) && (!e.gueltig_bis || heute <= e.gueltig_bis)).pop() || null
      : eintraege[eintraege.length - 1];
    if (gewaehlt && gewaehlt.preis != null) {
      vorhanden.add(hpnr);
    }
  }
  return vorhanden;
}

/**
 * Erzeugt die Datenseiten der Familie `leistungsbeschreibung` (Übersichten und Einzelleistungen für `podologie`, `physio`, `ergo` und `logo`).
 * Interne `quelle_zeilen`-Felder werden nicht in die Seitenmodelle übernommen.
 *
 * @param {any} daten
 * @param {any} [regelwerk={}]
 * @param {{ podologie?: any, physio?: any, ergo?: any, logo?: any }} [positionen={}]
 * @param {{ heute?: string | null }} [optionen={}]
 * @returns {any[]}
 */
export function baueLeistungsbeschreibungSeiten(daten, regelwerk = {}, positionen = {}, { heute = null } = {}) {
  if (!daten || typeof daten !== 'object') return [];
  const meta = daten._meta || {};
  const abgleichAm = meta.abgleich_am || null;
  const vorhandeneHpnrs = {
    podologie: ermittleVorhandeneHpnrs('podologie', positionen?.podologie, heute, regelwerk),
    physio: ermittleVorhandeneHpnrs('physio', positionen?.physio, heute, regelwerk),
    ergo: ermittleVorhandeneHpnrs('ergo', positionen?.ergo, heute, regelwerk),
  };

  const bereinigeListen = liste =>
    Array.isArray(liste)
      ? liste
          .map(l => ({
            titel: String(l?.titel || '').trim(),
            eintraege: Array.isArray(l?.eintraege)
              ? l.eintraege.map(e => String(e || '').trim()).filter(Boolean)
              : [],
          }))
          .filter(l => l.titel && l.eintraege.length > 0)
      : [];

  const bereinigeFaq = satz =>
    Array.isArray(satz?.faq)
      ? satz.faq
          .map(f => ({
            frage: String(f?.frage || '').trim(),
            antwort: String(f?.antwort || '').trim(),
          }))
          .filter(f => f.frage && f.antwort)
          .slice(0, 5)
      : [];

  const bereinigePunkteZeilen = satz =>
    Array.isArray(satz?.punkte)
      ? satz.punkte
          .map(p => [
            String(p?.thema || '').trim(),
            String(p?.inhalt || '').trim(),
            String(p?.fundstelle || '').trim(),
          ])
          .filter(([thema, inhalt, fundstelle]) => Boolean(thema && inhalt && fundstelle))
      : [];

  const seiten = [];

  for (const bereich of ['podologie', 'physio', 'ergo', 'logo']) {
    const satz = daten.bereiche?.[bereich];
    const bereichInfo = BEREICHE[bereich];
    if (!satz || typeof satz !== 'object' || !bereichInfo) continue;

    const vertragQuelle = quelleneintragFristenVertrag(bereich, regelwerk);
    const baueQuellen = anlage1Keys => [
      ...anlage1Keys.map(k => quelleneintragAnlage1(k, regelwerk)).filter(Boolean),
      ...(vertragQuelle ? [vertragQuelle] : []),
    ];
    const uebersichtQuellen =
      bereich === 'podologie' ? baueQuellen(['podo_1a', 'podo_1c']) : baueQuellen([bereich]);

    const hatHpnrSpalte = bereich !== 'logo';
    const resolvePhysioFn =
      bereich === 'physio' && typeof positionen?.physio?.resolvePositionsnummer === 'function'
        ? positionen.physio.resolvePositionsnummer
        : null;

    const ueb = satz.uebersicht && typeof satz.uebersicht === 'object' ? satz.uebersicht : null;
    const uebSlug = ueb ? String(ueb.slug || '').trim() : '';
    const uebTitel = ueb ? String(ueb.titel || '').trim() : '';
    const uebH1 = ueb ? String(ueb.h1 || uebTitel).trim() : '';
    const uebTldr = ueb ? String(ueb.tldr || '').trim() : '';
    const uebPunkteZeilen = ueb ? bereinigePunkteZeilen(ueb) : [];
    const hatUebersicht = Boolean(uebSlug && uebTitel && uebTldr && uebPunkteZeilen.length > 0);
    const gueltigerUebersichtSlug = hatUebersicht ? uebSlug : null;

    const leistungsSeiten = [];
    for (const l of Array.isArray(satz.leistungen) ? satz.leistungen : []) {
      if (!l || typeof l !== 'object') continue;
      const schluessel = String(l.schluessel || '').trim();
      const slug = String(l.slug || '').trim();
      const titel = String(l.titel || '').trim();
      const h1 = String(l.h1 || titel).trim();
      const tldr = String(l.tldr || '').trim();

      const zeitenZeilen = [];
      const hpnrsAufSeite = [];
      let physioPraefixHinweis = null;
      for (const z of Array.isArray(l.zeiten) ? l.zeiten : []) {
        if (!z || typeof z !== 'object') continue;
        const leistung = String(z.leistung || '').trim();
        const angabe = String(z.angabe || '').trim();
        const fundstelle = String(z.fundstelle || '').trim();
        if (!leistung || !angabe || !fundstelle) continue;
        if (hatHpnrSpalte) {
          const hpnrRoh = z.hpnr != null ? String(z.hpnr).trim() : '';
          const hpnrAufgeloest = loeseLeistungsbeschreibungHpnr(bereich, hpnrRoh, resolvePhysioFn);
          let hpnrAnzeige = '–';
          if (hpnrRoh && hpnrRoh !== '–') {
            if (bereich === 'physio') {
              // In der Tabelle nur der X-Platzhalter; die Präfix-Erklärung steht einmal im Tabellenhinweis.
              hpnrAnzeige = hpnrRoh;
              const voll = formatierePhysioPlatzhalter(hpnrRoh, resolvePhysioFn, regelwerk);
              const praefix = String(voll).match(/\((Präfix[^)]*)\)/);
              if (praefix && !physioPraefixHinweis) physioPraefixHinweis = praefix[1];
            } else if (bereich === 'podologie') {
              hpnrAnzeige = hpnrAufgeloest || hpnrRoh;
            } else {
              hpnrAnzeige = hpnrRoh;
            }
          }
          zeitenZeilen.push([leistung, hpnrAnzeige, angabe, fundstelle]);
          if (hpnrAufgeloest && !hpnrsAufSeite.includes(hpnrAufgeloest)) {
            hpnrsAufSeite.push(hpnrAufgeloest);
          }
        } else {
          zeitenZeilen.push([leistung, angabe, fundstelle]);
        }
      }

      const punkteZeilen = bereinigePunkteZeilen(l);
      if (!slug || !titel || !tldr || (zeitenZeilen.length === 0 && punkteZeilen.length === 0)) continue;

      const tabellen = [];
      if (zeitenZeilen.length > 0) {
        tabellen.push({
          caption: String(l.zeiten_caption || `Zeitvorgaben laut Anlage 1 (${titel})`).trim(),
          kopf: hatHpnrSpalte
            ? ['Leistung', 'Positionsnummer', 'Zeitvorgabe laut Anlage 1 (Kurzfassung)', 'Fundstelle']
            : ['Leistung', 'Zeitvorgabe laut Anlage 1 (Kurzfassung)', 'Fundstelle'],
          zeilen: zeitenZeilen,
          schluessel_wert: true,
          ...(() => {
            const teile = [
              l.zeiten_hinweis ? String(l.zeiten_hinweis).trim() : '',
              physioPraefixHinweis ? `„X“ in der Positionsnummer: ${physioPraefixHinweis}.` : '',
            ].filter(Boolean);
            return teile.length > 0 ? { hinweis: teile.join(' ') } : {};
          })(),
        });
      }
      if (punkteZeilen.length > 0) {
        tabellen.push({
          caption: String(l.tabelle_caption || titel).trim(),
          kopf: ['Regelungsbereich', 'Regelung laut Anlage 1 (Kurzfassung)', 'Fundstelle'],
          zeilen: punkteZeilen,
          schluessel_wert: true,
          ...(l.tabelle_hinweis ? { hinweis: String(l.tabelle_hinweis).trim() } : {}),
        });
      }

      const massnahmeSlug = LEISTUNGSBESCHREIBUNG_MASSNAHMEN[bereich]?.[schluessel] || null;
      const bereichVorhandeneHpnrs = vorhandeneHpnrs[bereich];
      const hpnrSlugs =
        hatHpnrSpalte && bereichVorhandeneHpnrs
          ? hpnrsAufSeite
              .filter(hpnr => bereichVorhandeneHpnrs.has(hpnr))
              .map(hpnr => `${bereichInfo.ordner}/positionsnummer-${normalisiereCode(hpnr)}`)
          : [];

      const verwandt = [
        ...new Set([
          ...(gueltigerUebersichtSlug ? [gueltigerUebersichtSlug] : []),
          ...(massnahmeSlug ? [massnahmeSlug] : []),
          ...hpnrSlugs,
        ]),
      ];

      const leistungQuellen =
        bereich === 'podologie'
          ? baueQuellen([
              schluessel.startsWith('nagelspange-') || schluessel === 'nagelspangenbehandlung'
                ? 'podo_1c'
                : 'podo_1a',
            ])
          : uebersichtQuellen;

      leistungsSeiten.push({
        slug,
        url: `/daten/${slug}.html`,
        kategorie: bereichInfo.schluessel,
        familie: 'leistungsbeschreibung',
        datenfamilie: 'leistungsbeschreibung',
        titel,
        h1,
        beschreibung: kuerzeBeschreibung(l.beschreibung || tldr),
        tldr,
        tabellen,
        listen: bereinigeListen(l.listen),
        faq: bereinigeFaq(l),
        quellen: leistungQuellen.map(q => ({ ...q })),
        abgleich_am: abgleichAm,
        verwandt,
        cta_typ: bereichInfo.cta_typ,
      });
    }

    if (hatUebersicht) {
      seiten.push({
        slug: uebSlug,
        url: `/daten/${uebSlug}.html`,
        kategorie: bereichInfo.schluessel,
        familie: 'leistungsbeschreibung',
        datenfamilie: 'leistungsbeschreibung',
        titel: uebTitel,
        h1: uebH1,
        beschreibung: kuerzeBeschreibung(ueb.beschreibung || uebTldr),
        tldr: uebTldr,
        tabellen: [
          {
            caption: String(ueb.tabelle_caption || uebTitel).trim(),
            kopf: ['Regelungsbereich', 'Regelung laut Anlage 1 (Kurzfassung)', 'Fundstelle'],
            zeilen: uebPunkteZeilen,
            schluessel_wert: true,
            ...(ueb.tabelle_hinweis ? { hinweis: String(ueb.tabelle_hinweis).trim() } : {}),
          },
        ],
        listen: bereinigeListen(ueb.hinweise_listen),
        faq: bereinigeFaq(ueb),
        quellen: uebersichtQuellen.map(q => ({ ...q })),
        abgleich_am: abgleichAm,
        verwandt: [...new Set(leistungsSeiten.map(s => s.slug))],
        cta_typ: bereichInfo.cta_typ,
      });
    }

    seiten.push(...leistungsSeiten);
  }

  return seiten;
}

function quelleneintragKorrekturverfahren(meta, regelwerk) {
  const q = regelwerk?.quellen?.korrekturverfahren;
  if (q && q.volltext) {
    return {
      volltext: q.volltext,
      link: q.link || null,
    };
  }
  if (q && (q.titel || q.herausgeber)) {
    return { ...q };
  }
  const titel = String(
    meta?.quelle || 'Gemeinsame Umsetzungsempfehlungen zum Korrekturverfahren im Heilmittelbereich'
  ).trim();
  const link =
    meta?.link ||
    'https://www.gkv-datenaustausch.de/media/dokumente/leistungserbringer_1/sonstige_leistungserbringer/technische_anlagen_aktuell_4/Gemeinsame_Umsetzungsempfehlungen_zum_Korrekturverfahren_Heilmittel_20250213.pdf';
  if (meta?.herausgeber) {
    return {
      herausgeber: String(meta.herausgeber).trim(),
      titel,
      stand: meta?.stand || null,
      gueltig_ab: meta?.gueltig_ab || null,
      link,
    };
  }
  const teile = [titel];
  const standDe = formatDatumDe(meta?.stand);
  if (standDe) teile.push(`Stand ${standDe}`);
  const gueltigDe = formatDatumDe(meta?.gueltig_ab);
  if (gueltigDe) teile.push(`gültig ab ${gueltigDe}`);
  return {
    volltext: teile.join(', '),
    link,
  };
}

/**
 * Erzeugt die Datenseiten der Familie `korrekturverfahren` (`allgemein/korrekturverfahren-*`).
 * Interne `quelle_zeilen`-Felder werden nicht in die Seitenmodelle übernommen.
 *
 * @param {any} daten
 * @param {any} [regelwerk={}]
 * @returns {any[]}
 */
export function baueKorrekturverfahrenSeiten(daten, regelwerk = {}) {
  if (!daten || typeof daten !== 'object' || !Array.isArray(daten.seiten)) return [];
  const meta = daten._meta || {};
  const abgleichAm = meta.abgleich_am || null;
  const quelleKorrektur = quelleneintragKorrekturverfahren(meta, regelwerk);

  const bereinigeListen = satz =>
    Array.isArray(satz?.hinweise_listen)
      ? satz.hinweise_listen
          .map(l => ({
            titel: String(l?.titel || '').trim(),
            eintraege: Array.isArray(l?.eintraege)
              ? l.eintraege.map(e => String(e || '').trim()).filter(Boolean)
              : [],
          }))
          .filter(l => l.titel && l.eintraege.length > 0)
      : [];

  const bereinigeFaq = satz =>
    Array.isArray(satz?.faq)
      ? satz.faq
          .map(f => ({
            frage: String(f?.frage || '').trim(),
            antwort: String(f?.antwort || '').trim(),
          }))
          .filter(f => f.frage && f.antwort)
          .slice(0, 5)
      : [];

  const bereinigePunkteZeilen = satz =>
    Array.isArray(satz?.punkte)
      ? satz.punkte
          .map(p => [
            String(p?.thema || '').trim(),
            String(p?.inhalt || '').trim(),
            String(p?.fundstelle || '').trim(),
          ])
          .filter(([thema, inhalt, fundstelle]) => Boolean(thema && inhalt && fundstelle))
      : [];

  const seiten = [];
  for (const eintrag of daten.seiten) {
    if (!eintrag || typeof eintrag !== 'object') continue;
    const slug = String(eintrag.slug || '').trim();
    if (!slug.startsWith('allgemein/korrekturverfahren')) continue;

    const titel = String(eintrag.titel || '').trim();
    const h1 = String(eintrag.h1 || titel).trim();
    const tldr = String(eintrag.tldr || '').trim();
    const punkteZeilen = bereinigePunkteZeilen(eintrag);

    const zt = eintrag.zusatz_tabelle;
    const ztKopf = Array.isArray(zt?.kopf)
      ? zt.kopf.map(k => String(k ?? '').trim()).filter(Boolean)
      : [];
    const ztZeilen = Array.isArray(zt?.zeilen)
      ? zt.zeilen
          .filter(z => Array.isArray(z) && (ztKopf.length === 0 || z.length === ztKopf.length))
          .map(z => z.map(w => String(w ?? '').trim()))
          .filter(z => Boolean(z[0]) && z.slice(1).some(Boolean))
      : [];

    const tabellen = [];
    if (punkteZeilen.length > 0) {
      tabellen.push({
        caption: String(eintrag.tabelle_caption || titel).trim(),
        kopf: ['Thema', 'Empfehlung (Kurzfassung)', 'Fundstelle'],
        zeilen: punkteZeilen,
        schluessel_wert: true,
        ...(eintrag.tabelle_hinweis && String(eintrag.tabelle_hinweis).trim()
          ? { hinweis: String(eintrag.tabelle_hinweis).trim() }
          : {}),
      });
    }
    if (ztKopf.length > 0 && ztZeilen.length > 0) {
      tabellen.push({
        caption: String(zt.caption || titel).trim(),
        kopf: ztKopf,
        zeilen: ztZeilen,
        schluessel_wert: true,
        ...(zt.hinweis && String(zt.hinweis).trim() ? { hinweis: String(zt.hinweis).trim() } : {}),
      });
    }

    if (!titel || !tldr || tabellen.length === 0) continue;

    seiten.push({
      slug,
      url: `/daten/${slug}.html`,
      kategorie: BEREICHE.genel.schluessel,
      familie: 'korrekturverfahren',
      datenfamilie: 'korrekturverfahren',
      titel,
      h1,
      beschreibung: kuerzeBeschreibung(eintrag.beschreibung || tldr),
      tldr,
      tabellen,
      listen: bereinigeListen(eintrag),
      faq: bereinigeFaq(eintrag),
      quellen: [{ ...quelleKorrektur }],
      abgleich_am: abgleichAm,
      verwandt: [],
      cta_typ: BEREICHE.genel.cta_typ,
    });
  }

  if (seiten.length === 0) return seiten;
  const uebersichtSlug =
    seiten.find(s => s.slug === 'allgemein/korrekturverfahren-heilmittel')?.slug || seiten[0].slug;
  const alleSlugs = seiten.map(s => s.slug);

  for (const s of seiten) {
    const andereKorrektur = alleSlugs.filter(slug => slug !== s.slug);
    if (s.slug === uebersichtSlug) {
      s.verwandt = [
        ...andereKorrektur,
        'allgemein/schluessel-verarbeitungskennzeichen',
        'allgemein/schluessel-zuzahlungskennzeichen',
      ];
    } else {
      const andereThemen = andereKorrektur.filter(slug => slug !== uebersichtSlug);
      s.verwandt = [
        uebersichtSlug,
        ...andereThemen,
        'allgemein/schluessel-verarbeitungskennzeichen',
      ];
    }
  }

  return seiten;
}

/**
 * Verknüpft verwandte Seiten bidirektional (Diagnosegruppe <-> LHB <-> HPNR <-> Vergleich/Blanko).
 * Veraltete HPNR-Einträge werden nicht aus Diagnosegruppen heraus verlinkt.
 */
export function verknuepfeVerwandte(seiten) {
  const bySlug = new Map(seiten.map(s => [s.slug, s]));
  /** @type {Map<string, Set<string>>} */
  const dgSlugs = new Map();
  /** @type {Map<string, Set<string>>} */
  const lhbSlugs = new Map();
  /** @type {Map<string, Set<string>>} */
  const hpnrNachDg = new Map();

  for (const s of seiten) {
    if (s.familie === 'diagnosegruppe' && s.code) {
      if (!dgSlugs.has(s.code)) dgSlugs.set(s.code, new Set());
      dgSlugs.get(s.code).add(s.slug);
    } else if (s.familie === 'lhb' && Array.isArray(s.diagnosegruppen)) {
      for (const dg of s.diagnosegruppen) {
        if (!lhbSlugs.has(dg)) lhbSlugs.set(dg, new Set());
        lhbSlugs.get(dg)?.add(s.slug);
      }
    } else if (s.familie === 'hpnr' && !s.ist_deprecated && Array.isArray(s.diagnosegruppen)) {
      for (const dg of s.diagnosegruppen) {
        if (!hpnrNachDg.has(dg)) hpnrNachDg.set(dg, new Set());
        hpnrNachDg.get(dg).add(s.slug);
      }
    }
  }

  const vergleichSlug = 'allgemein/hoechstmengen-heilmittel-diagnosegruppen';
  const blankoSlug = 'allgemein/blankoverordnung-physiotherapie-schulter-icd';
  const hatVergleich = bySlug.has(vergleichSlug);
  const hatBlanko = bySlug.has(blankoSlug);

  for (const s of seiten) {
    /** @type {Set<string>} */
    const rel = new Set(s.verwandt || []);

    if (s.familie === 'diagnosegruppe' && s.code) {
      for (const l of lhbSlugs.get(s.code) || []) rel.add(l);
      for (const h of hpnrNachDg.get(s.code) || []) rel.add(h);
      if (hatVergleich) rel.add(vergleichSlug);
      if (hatBlanko && s.code === 'EX' && s.kategorie === 'physio') rel.add(blankoSlug);
    } else if (s.familie === 'lhb' && Array.isArray(s.diagnosegruppen)) {
      for (const dg of s.diagnosegruppen) {
        for (const d of dgSlugs.get(dg) || []) rel.add(d);
      }
      if (hatVergleich) rel.add(vergleichSlug);
      if (hatBlanko && s.kategorie === 'physio') rel.add(blankoSlug);
    } else if (s.familie === 'hpnr' && Array.isArray(s.diagnosegruppen)) {
      for (const dg of s.diagnosegruppen) {
        for (const d of dgSlugs.get(dg) || []) rel.add(d);
        for (const l of lhbSlugs.get(dg) || []) rel.add(l);
      }
    } else if (s.familie === 'vergleich') {
      if (hatBlanko) rel.add(blankoSlug);
      for (const dSet of dgSlugs.values()) {
        for (const d of dSet) rel.add(d);
      }
    } else if (s.familie === 'blanko') {
      for (const d of dgSlugs.get('EX') || []) rel.add(d);
      for (const l of lhbSlugs.get('EX') || []) rel.add(l);
      if (hatVergleich) rel.add(vergleichSlug);
    }

    rel.delete(s.slug);
    s.verwandt = [...rel].filter(r => bySlug.has(r)).sort((a, b) => {
      const pA = bySlug.get(a)?.prioritaet ?? 999;
      const pB = bySlug.get(b)?.prioritaet ?? 999;
      if (pA !== pB) return pA - pB;
      return vergleicheStabil(a, b);
    });
  }
}

/**
 * Bildet aus Preisfenstern die zeitliche Schnittmenge zwischen Fenster- und Positionsgültigkeit.
 */
function extrahiereFensterZeilen(fensterListe) {
  const zeilen = [];
  for (const f of fensterListe) {
    for (const p of f.positionen || []) {
      const gueltig_ab = maxIso(p.gueltig_ab, f.gueltig_ab);
      const gueltig_bis = minIso(p.gueltig_bis, f.gueltig_bis);
      if (gueltig_ab && gueltig_bis && gueltig_ab > gueltig_bis) continue;
      zeilen.push({
        ...p,
        gueltig_ab,
        gueltig_bis,
      });
    }
  }
  return zeilen;
}

/**
 * Reine Funktion: Baut alle Seitenmodelle aus geladenen Rohdaten.
 * Sortiert stabil innerhalb jeder Kategorie: Diagnosegruppen -> LHB -> HPNR (Priorität -> Slug).
 *
 * @param {object} rohdaten
 * @param {any} [rohdaten.diagnosegruppen]
 * @param {any} [rohdaten.katalog]
 * @param {any} [rohdaten.podologie]
 * @param {any} [rohdaten.physio]
 * @param {any} [rohdaten.logo]
 * @param {any} [rohdaten.ergo]
 * @param {any} [rohdaten.anlage3]
 * @param {any} [rohdaten.massnahmen]
 * @param {any} [rohdaten.heilmrlAllgemein]
 * @param {any} [rohdaten.telemedizin]
 * @param {any} [rohdaten.blankoErgo]
 * @param {any} [rohdaten.fristen]
 * @param {any} [rohdaten.leistungsbeschreibung]
 * @param {any} [rohdaten.korrekturverfahren]
 * @param {any} [rohdaten.regelwerk]
 * @param {Record<string, string> | Map<string, string> | null} [rohdaten.icd10Titel]
 * @param {{ heute: string, gestoppteFamilien?: Set<string> }} optionen
 * @returns {any[]}
 */
export function erzeugeSeitenModelle(rohdaten, { heute, gestoppteFamilien = new Set() }) {
  if (!heute || !/^\d{4}-\d{2}-\d{2}$/.test(heute)) {
    throw new Error(`Ungültiges Datum für erzeugeSeitenModelle: ${heute}`);
  }

  const regelwerk = rohdaten?.regelwerk === undefined ? ladeStandardRegelwerk() : rohdaten.regelwerk;
  const icd10Titel = rohdaten?.icd10Titel || null;

  const seiten = [];
  /** @type {Map<string, any>} */
  const dgMap = new Map();

  // 1. Diagnosegruppen + Höchstmengen-Vergleich
  const dgDaten = rohdaten?.diagnosegruppen || null;
  if (!gestoppteFamilien.has('diagnosegruppen') && Array.isArray(dgDaten?.gruppen)) {
    for (const g of dgDaten.gruppen) {
      if (!g || !g.code || !g.bereich) continue;
      dgMap.set(String(g.code).trim(), g);
      const modell = baueDiagnosegruppeSeite(g, dgDaten._meta || {}, regelwerk);
      if (modell) seiten.push(modell);
    }
    const vergleich = baueHoechstmengenVergleichSeite(dgDaten, regelwerk);
    if (vergleich) seiten.push(vergleich);
  }

  // 2. LHB/BVB + Blankoverordnung Schulter
  const katalog = rohdaten?.katalog || null;
  if (katalog && !gestoppteFamilien.has('katalog')) {
    seiten.push(...baueLhbSeiten(katalog, dgMap, regelwerk));
  }
  if (katalog && !gestoppteFamilien.has('blanko')) {
    const blanko = baueBlankoSchulterSeite(katalog, regelwerk, icd10Titel);
    if (blanko) seiten.push(blanko);
  }

  // 3. Positionsnummern Podologie
  const podo = rohdaten?.podologie || null;
  if (podo && !gestoppteFamilien.has('hpnr_podologie')) {
    let podoZeilen = [];
    if (Array.isArray(podo.PODOLOGIE_PREISFENSTER)) {
      podoZeilen = extrahiereFensterZeilen(podo.PODOLOGIE_PREISFENSTER);
    } else {
      podoZeilen = [
        ...(Array.isArray(podo.PODOLOGIE_POSITIONS_2025) ? podo.PODOLOGIE_POSITIONS_2025 : []),
        ...(Array.isArray(podo.PODOLOGIE_POSITIONS_2026) ? podo.PODOLOGIE_POSITIONS_2026 : []),
      ];
    }
    seiten.push(
      ...baueHpnrSeiten('podologie', podoZeilen, {
        heute,
        abgleich_am: podo.abgleich_am || null,
        regelwerk,
      })
    );
  }

  // 4. Positionsnummern Physiotherapie (dynamische resolvePositionsnummer aus Modul wiederverwenden)
  const physio = rohdaten?.physio || null;
  if (!gestoppteFamilien.has('hpnr_physio') && Array.isArray(physio?.PHYSIO_PREISFENSTER)) {
    const physioZeilen = extrahiereFensterZeilen(physio.PHYSIO_PREISFENSTER);
    seiten.push(
      ...baueHpnrSeiten('physio', physioZeilen, {
        heute,
        abgleich_am: physio.abgleich_am || null,
        regelwerk,
        resolvePositionsnummer:
          typeof physio.resolvePositionsnummer === 'function'
            ? physio.resolvePositionsnummer
            : null,
      })
    );
  }

  // 5. Positionsnummern Logopädie
  const logo = rohdaten?.logo || null;
  if (!gestoppteFamilien.has('hpnr_logo') && Array.isArray(logo?.LOGO_PREISFENSTER)) {
    const logoZeilen = extrahiereFensterZeilen(logo.LOGO_PREISFENSTER);
    seiten.push(
      ...baueHpnrSeiten('logo', logoZeilen, {
        heute,
        abgleich_am: logo.abgleich_am || null,
        regelwerk,
      })
    );
  }

  // 5b. Positionsnummern Ergotherapie (ohne Festpreis-Positionen wie Schienen X4405/X4406)
  const ergo = rohdaten?.ergo || null;
  if (!gestoppteFamilien.has('hpnr_ergo') && Array.isArray(ergo?.ERGO_PREISFENSTER)) {
    const ergoZeilen = extrahiereFensterZeilen(ergo.ERGO_PREISFENSTER).filter(z => z.preis != null);
    seiten.push(
      ...baueHpnrSeiten('ergo', ergoZeilen, {
        heute,
        abgleich_am: ergo.abgleich_am || null,
        regelwerk,
      })
    );
  }

  // 6. § 302 SGB V Schlüsselverzeichnisse (Anlage 3 TP5)
  const anlage3 = rohdaten?.anlage3 || null;
  if (anlage3 && !gestoppteFamilien.has('schluessel')) {
    seiten.push(...baueSchluesselSeiten(anlage3));
  }

  // 7. Heilmittel-Maßnahmen laut HeilM-RL (Erster Teil, §§ 18–40)
  const massnahmen = rohdaten?.massnahmen || null;
  if (massnahmen && !gestoppteFamilien.has('massnahme')) {
    seiten.push(...baueMassnahmenSeiten(massnahmen, regelwerk));
  }

  // 8. Allgemeine HeilM-RL-Übersichten (Anlage 3 VO-Änderung, Anlage 1 nicht verordnungsfähige Heilmittel)
  const heilmrlAllgemein = rohdaten?.heilmrlAllgemein || null;
  if (heilmrlAllgemein && !gestoppteFamilien.has('heilmrl_allgemein')) {
    seiten.push(...baueHeilmrlAllgemeinSeiten(heilmrlAllgemein, regelwerk));
  }

  // 9. Telemedizinische Leistungen (HeilM-RL + Physio-Vertrag + Positionen aus Preisdateien)
  const telemedizin = rohdaten?.telemedizin || null;
  if (telemedizin && !gestoppteFamilien.has('telemedizin')) {
    seiten.push(...baueTelemedizinSeiten(telemedizin, regelwerk, { physio, ergo, logo }, { heute }));
  }

  // 10. Blankoverordnung Ergotherapie (§ 125a SGB V: Übersicht + SB1, PS3, PS4)
  const blankoErgo = rohdaten?.blankoErgo || null;
  if (blankoErgo && !gestoppteFamilien.has('blanko_ergo')) {
    seiten.push(...baueBlankoErgoSeiten(blankoErgo, regelwerk));
  }

  // 11. Fristen (Behandlungsbeginn, Unterbrechung & Verordnungsfristen)
  const fristen = rohdaten?.fristen || null;
  if (fristen && !gestoppteFamilien.has('fristen')) {
    seiten.push(...baueFristenSeiten(fristen, regelwerk));
  }

  // 12. Leistungsbeschreibung (Anlage 1 § 125-Vertrag: Podologie, Physiotherapie, Ergotherapie & Logopädie)
  const leistungsbeschreibung = rohdaten?.leistungsbeschreibung || null;
  if (leistungsbeschreibung && !gestoppteFamilien.has('leistungsbeschreibung')) {
    seiten.push(
      ...baueLeistungsbeschreibungSeiten(
        leistungsbeschreibung,
        regelwerk,
        { podologie: podo, physio, ergo, logo },
        { heute }
      )
    );
  }

  // 13. Korrekturverfahren (§ 302 SGB V, Heilmittel)
  const korrekturverfahren = rohdaten?.korrekturverfahren || null;
  if (korrekturverfahren && !gestoppteFamilien.has('korrekturverfahren')) {
    seiten.push(...baueKorrekturverfahrenSeiten(korrekturverfahren, regelwerk));
  }

  // Stabile Sortierung: Bereich -> Familie (DG -> LHB -> HPNR) -> Priorität -> Slug
  seiten.sort((a, b) => {
    const bA = BEREICH_REIHENFOLGE.indexOf(a.kategorie);
    const bB = BEREICH_REIHENFOLGE.indexOf(b.kategorie);
    if (bA !== bB) return bA - bB;
    const fA = FAMILIEN_RANG[a.familie] ?? 99;
    const fB = FAMILIEN_RANG[b.familie] ?? 99;
    if (fA !== fB) return fA - fB;
    const pA = a.prioritaet ?? 999;
    const pB = b.prioritaet ?? 999;
    if (pA !== pB) return pA - pB;
    return vergleicheStabil(a.slug, b.slug);
  });

  verknuepfeVerwandte(seiten);
  return seiten;
}

/**
 * Standardpfade der Datenquellen relativ zum Repo-Wurzelverzeichnis.
 */
export function standardQuellenPfade(rootDir = STANDARD_ROOT) {
  return {
    diagnosegruppen: join(rootDir, 'tools', 'daten-seiten', 'daten', 'diagnosegruppen-geprueft.json'),
    katalog: join(rootDir, 'api-backend', 'ai', 'validators', 'heilmittel-catalog.json'),
    podologie: join(rootDir, 'api-backend', 'billing', 'codes', 'podologie_positions.js'),
    physio: join(rootDir, 'api-backend', 'billing', 'codes', 'physio_positions.js'),
    logo: join(rootDir, 'api-backend', 'billing', 'codes', 'logo_positions.js'),
    ergo: join(rootDir, 'api-backend', 'billing', 'codes', 'ergo_positions.js'),
    anlage3: join(rootDir, 'api-backend', 'billing', 'codes', 'anlage3_v22.js'),
    massnahmen: join(rootDir, 'tools', 'daten-seiten', 'daten', 'heilmrl-massnahmen.json'),
    heilmrlAllgemein: join(rootDir, 'tools', 'daten-seiten', 'daten', 'heilmrl-allgemein.json'),
    telemedizin: join(rootDir, 'tools', 'daten-seiten', 'daten', 'telemedizin.json'),
    blankoErgo: join(rootDir, 'tools', 'daten-seiten', 'daten', 'blanko-ergo.json'),
    fristen: join(rootDir, 'tools', 'daten-seiten', 'daten', 'fristen.json'),
    leistungsbeschreibung: join(rootDir, 'tools', 'daten-seiten', 'daten', 'leistungsbeschreibung.json'),
    korrekturverfahren: join(rootDir, 'tools', 'daten-seiten', 'daten', 'korrekturverfahren.json'),
    regelwerk: join(rootDir, 'tools', 'daten-seiten', 'daten', 'regelwerk-meta.json'),
    icd10: join(rootDir, 'wissensbank/gemeinsam/icd-10-gm/Klassifikationsdateien/icd10gm2026syst_kodes.txt'),
  };
}

/**
 * Lädt selektiv nur die benötigten ICD-10-GM-2026-Titel aus der BfArM-Kodes-Datei über parseKodes.
 * @param {string | null | undefined} icdPfad
 * @param {Iterable<string>} gesuchteCodes
 * @returns {Record<string, string> | null}
 */
export function ladeIcd10TitelSelektiv(icdPfad, gesuchteCodes) {
  if (!icdPfad || !existsSync(icdPfad)) return null;
  const zielMenge = new Set([...gesuchteCodes].map(c => String(c).trim()).filter(Boolean));
  if (zielMenge.size === 0) return {};

  const roh = readFileSync(icdPfad, 'utf8');
  const trefferZeilen = [];
  for (const zeile of roh.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!zeile.trim()) continue;
    const felder = zeile.split(';');
    if (felder.length >= 6 && zielMenge.has(felder[5])) {
      trefferZeilen.push(zeile);
    }
  }
  if (trefferZeilen.length === 0) return {};

  const geparst = parseKodes(trefferZeilen.join('\n'));
  /** @type {Record<string, string>} */
  const ergebnis = {};
  for (const r of geparst) {
    if (zielMenge.has(r.code)) {
      ergebnis[r.code] = r.titel;
    }
  }
  return ergebnis;
}

/**
 * Lädt ein ESM-Modul dynamisch (Windows-sicher mit file://-URL und mtime-Cache-Buster).
 */
async function importFrisch(dateiPfad) {
  const st = statSync(dateiPfad);
  const url = `${pathToFileURL(dateiPfad).href}?m=${st.mtimeMs}`;
  return import(url);
}

/**
 * Lädt alle Rohdaten vom Dateisystem. Fehlende Quelldateien werfen keinen Fehler,
 * sodass nur die betroffene Datenfamilie gestoppt wird.
 */
export async function ladeRohdaten({ rootDir = STANDARD_ROOT, pfade = null } = {}) {
  const quellen = { ...standardQuellenPfade(rootDir), ...(pfade || {}) };
  const unlesbareQuellen = new Set();
  const leseJson = datei => JSON.parse(readFileSync(datei, 'utf8'));
  const lade = async (schluessel, leseDatei) => {
    const datei = quellen[schluessel];
    if (!datei || !existsSync(datei)) return null;
    try {
      return await leseDatei(datei);
    } catch {
      unlesbareQuellen.add(schluessel);
      return null;
    }
  };
  const regelwerk = await lade('regelwerk', leseJson);
  const diagnosegruppen = await lade('diagnosegruppen', leseJson);
  const katalog = await lade('katalog', leseJson);
  const podologie = await lade('podologie', importFrisch);
  const physio = await lade('physio', importFrisch);
  const logo = await lade('logo', importFrisch);
  const ergo = await lade('ergo', importFrisch);
  const anlage3 = await lade('anlage3', importFrisch);
  const massnahmen = await lade('massnahmen', leseJson);
  const heilmrlAllgemein = await lade('heilmrlAllgemein', leseJson);
  const telemedizin = await lade('telemedizin', leseJson);
  const blankoErgo = await lade('blankoErgo', leseJson);
  const fristen = await lade('fristen', leseJson);
  const leistungsbeschreibung = await lade('leistungsbeschreibung', leseJson);
  const korrekturverfahren = await lade('korrekturverfahren', leseJson);
  const gesuchteIcds = Object.keys(regelwerk?.blanko_icd_korrekturen || {});
  const icd10Titel = await lade('icd10', datei => ladeIcd10TitelSelektiv(datei, gesuchteIcds));

  return {
    rohdaten: { diagnosegruppen, katalog, podologie, physio, logo, ergo, anlage3, massnahmen, heilmrlAllgemein, telemedizin, blankoErgo, fristen, leistungsbeschreibung, korrekturverfahren, regelwerk, icd10Titel, unlesbareQuellen },
    pfade: quellen,
  };
}

/**
 * Lädt Rohdaten und liefert fertige Seitenmodelle + Quellenpfade.
 */
export async function ladeAlleSeiten({ rootDir = STANDARD_ROOT, heute, pfade = null }) {
  const geladen = await ladeRohdaten({ rootDir, pfade });
  const seiten = erzeugeSeitenModelle(geladen.rohdaten, { heute });
  return { seiten, ...geladen };
}
