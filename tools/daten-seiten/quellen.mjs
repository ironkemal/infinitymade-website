// Lädt geprüfte Datenquellen und erzeugt deterministische Seitenmodelle für /daten/.
// Reine Modellfunktionen + Dateilader ohne externe Abhängigkeiten.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
    produkt_label: 'Heilmittelabrechnung mit Praxura',
  }),
});

export const BEREICH_REIHENFOLGE = Object.freeze([
  'podologie',
  'physio',
  'ergo',
  'logo',
  'genel',
]);

// Reihenfolge innerhalb einer Kategorie: Diagnosegruppen zuerst, dann LHB, dann HPNR.
export const FAMILIEN_RANG = Object.freeze({
  diagnosegruppe: 1,
  vergleich: 1,
  lhb: 2,
  blanko: 2,
  hpnr: 3,
});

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
 * Parst PREISSTAND ("01-07-26") zu "2026-07-01".
 * @param {string | null | undefined} stand
 * @returns {string | null}
 */
export function parsePreisstandDatum(stand) {
  if (!stand) return null;
  const m = String(stand).trim().match(/^(\d{2})-(\d{2})-(\d{2})$/);
  if (!m) return parseEditionDatum(stand);
  return `20${m[3]}-${m[2]}-${m[1]}`;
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
    stand: meta?.stand || '2025-05-15',
    gueltig_ab: meta?.gueltig_ab || '2025-08-05',
    link: meta?.link || 'https://www.g-ba.de/richtlinien/12/',
  };
}

function quelleneintragKbvListe(meta, titel) {
  const stand = parseEditionDatum(meta?.edition) || '2026-01-01';
  return {
    herausgeber: 'Kassenärztliche Bundesvereinigung (KBV)',
    titel: titel || 'Diagnoseliste langfristiger Heilmittelbedarf und besonderer Verordnungsbedarf',
    stand,
    gueltig_ab: stand,
    link: 'https://www.kbv.de/documents/praxis/verordnungen/heilmittel/heilmittel-diagnoseliste.pdf',
  };
}

function quelleneintragPreise(bereich, { gueltig_ab, stand }) {
  if (bereich === 'podologie') {
    return {
      herausgeber: 'GKV-Spitzenverband',
      titel: 'Vertrag nach § 125 Abs. 1 SGB V Podologie, Anlage 2 (Vergütungsvereinbarung)',
      stand: stand || '2025-06-17',
      gueltig_ab: gueltig_ab || '2025-07-01',
      link: 'https://www.gkv-spitzenverband.de/krankenversicherung/125-podologie-36870.html',
    };
  }
  return {
    herausgeber: 'GKV-Spitzenverband',
    titel: 'Vertrag nach § 125 Abs. 1 SGB V Physiotherapie, Anlage 2 (Vergütungsvereinbarung)',
    stand: stand || '2025-12-01',
    gueltig_ab: gueltig_ab || '2026-01-01',
    link: 'https://www.gkv-spitzenverband.de/krankenversicherung/125-physiotherapie-36869.html',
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

/**
 * Erzeugt das Seitenmodell für eine einzelne Diagnosegruppe.
 */
function baueDiagnosegruppeSeite(gruppe, meta) {
  const bereichInfo = BEREICHE[gruppe.bereich];
  if (!bereichInfo) return null;

  const code = String(gruppe.code).trim();
  const codeSlug = normalisiereCode(code);
  const slug = `${bereichInfo.ordner}/diagnosegruppe-${codeSlug}`;
  const url = `/daten/${slug}.html`;
  const bezeichnung = String(gruppe.bezeichnung || code).trim();
  const hoechst = gruppe.hoechstmenge_je_vo;
  const orient = gruppe.orientierende_behandlungsmenge;
  const freq = gruppe.frequenzempfehlung ? String(gruppe.frequenzempfehlung).trim() : null;
  const vorrangig = extrahiereHeilmittelListe(gruppe.heilmittel_vorrangig);
  const ergaenzend = extrahiereHeilmittelListe(gruppe.heilmittel_ergaenzend);
  const leitsymptome = Array.isArray(gruppe.leitsymptomatik) ? gruppe.leitsymptomatik : [];

  const hoechstText = hoechst != null ? `${hoechst} Einheiten` : 'keine Angabe';
  const orientText = orient != null ? `${orient} Einheiten` : 'nicht festgelegt';

  const tldrTeile = [
    `Für die Diagnosegruppe ${code} (${bezeichnung}) im Bereich ${bereichInfo.name} beträgt die Höchstmenge je Verordnung im Regelfall ${hoechstText}.`,
  ];
  if (orient != null) {
    tldrTeile.push(`Die orientierende Behandlungsmenge liegt bei ${orient} Einheiten.`);
  } else {
    tldrTeile.push('Eine orientierende Behandlungsmenge ist im Heilmittelkatalog nicht festgelegt.');
  }
  if (freq) {
    tldrTeile.push(`Die Frequenzempfehlung lautet: ${freq}.`);
  }

  const eckdatenZeilen = [
    ['Fachbereich', bereichInfo.name],
    ['Diagnosegruppe', code],
    ['Bezeichnung', bezeichnung],
    ['Höchstmenge je Verordnung', hoechstText],
    ['Orientierende Behandlungsmenge', orientText],
    ['Frequenzempfehlung', freq || 'keine Angabe'],
  ];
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
      antwort:
        hoechst != null
          ? `Höchstens ${hoechst} Behandlungseinheiten je Verordnung im Regelfall (Diagnosegruppe ${code}, ${bereichInfo.name}).`
          : `Für die Diagnosegruppe ${code} ist in den vorliegenden Katalogdaten keine feste Höchstmenge je Verordnung hinterlegt.`,
    },
    {
      frage: `Wie hoch ist die orientierende Behandlungsmenge bei ${code}?`,
      antwort:
        orient != null
          ? `Die orientierende Behandlungsmenge beträgt ${orient} Behandlungseinheiten je Verordnungsfall.`
          : `Im Heilmittelkatalog ist für die Diagnosegruppe ${code} keine orientierende Behandlungsmenge festgelegt.`,
    },
  ];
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
    `Diagnosegruppe ${code} (${bezeichnung}) in der ${bereichInfo.name}: Höchstmenge ${hoechstText}, orientierende Menge ${orientText}, Heilmittel und Leitsymptomatik.`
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
    verwandt: [],
    cta_typ: bereichInfo.cta_typ,
  };
}

/**
 * Erzeugt die LHB/BVB-Seiten (eine Seite pro Diagnosegruppe mit >= 1 ICD-10-Code).
 */
function baueLhbSeiten(katalog, dgMap) {
  if (!katalog || !katalog.lhb_bvb || typeof katalog.lhb_bvb !== 'object') return [];
  const meta = katalog._meta || {};
  const edition = meta.edition || 'Stand 1. Januar 2026';
  const abgleichAm =
    meta.abgleich_am || (meta.generated_at_utc ? String(meta.generated_at_utc).slice(0, 10) : null);

  /** @type {Map<string, any[]>} */
  const nachDg = new Map();
  for (const [schluessel, eintrag] of Object.entries(katalog.lhb_bvb)) {
    if (!eintrag || !Array.isArray(eintrag.diagnosegruppen)) continue;
    const icd = String(eintrag.icd || schluessel).trim();
    for (const rawDg of eintrag.diagnosegruppen) {
      const dg = String(rawDg || '').trim();
      if (!dg) continue;
      if (!nachDg.has(dg)) nachDg.set(dg, []);
      nachDg.get(dg).push({
        icd,
        diagnose: String(eintrag.diagnose || '').trim(),
        second_icd: eintrag.second_icd ? String(eintrag.second_icd).trim() : null,
        hinweis: eintrag.hinweis ? String(eintrag.hinweis).trim() : null,
        physio: Boolean(eintrag.physio),
        ergo: Boolean(eintrag.ergo),
        stimm: Boolean(eintrag.stimm),
      });
    }
  }

  const seiten = [];
  const sortierteDgs = [...nachDg.keys()].sort(vergleicheStabil);
  for (const code of sortierteDgs) {
    const eintraege = nachDg
      .get(code)
      .slice()
      .sort((a, b) => vergleicheStabil(a.icd, b.icd));
    if (eintraege.length === 0) continue;

    const bereichKey = ermittleDgBereich(code, dgMap, eintraege);
    const bereichInfo = BEREICHE[bereichKey];
    const codeSlug = normalisiereCode(code);
    const slug = `${bereichInfo.ordner}/langfristiger-heilmittelbedarf-${codeSlug}`;
    const url = `/daten/${slug}.html`;
    const dgInfo = dgMap.get(code);
    const dgBezeichnung = dgInfo?.bezeichnung ? ` (${dgInfo.bezeichnung})` : '';
    const hatZweitcode = eintraege.some(e => Boolean(e.second_icd));
    const hatHinweis = eintraege.some(e => Boolean(e.hinweis));

    const tldr =
      `Für die Diagnosegruppe ${code}${dgBezeichnung} im Bereich ${bereichInfo.name} führt die KBV-Diagnoseliste (${edition}) ` +
      `${eintraege.length} ICD-10-Codes für den langfristigen Heilmittelbedarf oder besonderen Verordnungsbedarf auf. ` +
      `Bei Vorliegen einer gelisteten Diagnose kann eine Behandlungsmenge für bis zu 12 Wochen je Verordnung verordnet werden.`;

    const ueberblickZeilen = [
      ['Fachbereich', bereichInfo.name],
      ['Diagnosegruppe', dgInfo?.bezeichnung ? `${code} – ${dgInfo.bezeichnung}` : code],
      ['Gelistete ICD-10-Codes', String(eintraege.length)],
      ['Ausgabe der KBV-Diagnoseliste', edition],
    ];

    const faq = [
      {
        frage: `Wie viele ICD-10-Codes umfasst die LHB/BVB-Liste für Diagnosegruppe ${code}?`,
        antwort: `Die KBV-Diagnoseliste (${edition}) enthält ${eintraege.length} ICD-10-Codes für die Diagnosegruppe ${code}.`,
      },
      {
        frage: `Welche Verordnungsmenge ist bei LHB oder BVB für ${code} möglich?`,
        antwort:
          'Bei anerkanntem langfristigem Heilmittelbedarf oder besonderem Verordnungsbedarf können Behandlungseinheiten für einen Zeitraum von bis zu 12 Wochen je Verordnung verordnet werden.',
      },
    ];
    if (hatZweitcode) {
      faq.push({
        frage: 'Wann muss ein Zweitcode auf der Verordnung angegeben sein?',
        antwort:
          'Bei Einträgen mit ausgewiesenem Zweitcode müssen beide ICD-10-Codes gemeinsam kodiert sein, damit der Eintrag der Diagnoseliste greift.',
      });
    } else if (hatHinweis) {
      faq.push({
        frage: 'Worauf beziehen sich die Hinweise in der Tabelle?',
        antwort:
          'Die Hinweise nennen einschränkende Bedingungen aus der KBV-Diagnoseliste, etwa eine zeitliche Begrenzung nach einem Akutereignis.',
      });
    }

    const beschreibung = kuerzeBeschreibung(
      `Langfristiger Heilmittelbedarf & BVB bei Diagnosegruppe ${code} (${bereichInfo.name}): ${eintraege.length} ICD-10-Codes nach KBV-Diagnoseliste (${edition}).`
    );

    seiten.push({
      slug,
      url,
      kategorie: bereichInfo.schluessel,
      familie: 'lhb',
      datenfamilie: 'katalog',
      code,
      titel: `Langfristiger Heilmittelbedarf ${code} (${bereichInfo.name}): ICD-10-Liste`,
      h1: `Langfristiger Heilmittelbedarf & BVB – Diagnosegruppe ${code}`,
      beschreibung,
      tldr,
      tabellen: [
        {
          caption: `Übersicht LHB/BVB für Diagnosegruppe ${code}`,
          kopf: ['Merkmal', 'Angabe'],
          zeilen: ueberblickZeilen,
          schluessel_wert: true,
        },
      ],
      icd_block: {
        titel: `ICD-10-Codes für Diagnosegruppe ${code} (${eintraege.length} Einträge)`,
        kopf: ['ICD-10-Code', 'Diagnose', 'Zweitcode', 'Hinweis'],
        zeilen: eintraege.map(e => [
          e.icd,
          e.diagnose || '–',
          e.second_icd || '–',
          e.hinweis || '–',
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
 */
function baueBlankoSchulterSeite(katalog) {
  if (!katalog || !katalog.blanko_physio_shoulder || typeof katalog.blanko_physio_shoulder !== 'object') {
    return null;
  }
  const eintraege = Object.entries(katalog.blanko_physio_shoulder)
    .map(([icd, info]) => ({
      icd: String(icd).trim(),
      diagnosegruppe: String(info?.diagnosegruppe || 'EX').trim(),
      diagnose: String(info?.diagnose || '').trim(),
      second_icd: info?.second_icd ? String(info.second_icd).trim() : null,
    }))
    .sort((a, b) => vergleicheStabil(a.icd, b.icd));

  if (eintraege.length === 0) return null;

  const meta = katalog._meta || {};
  const edition = meta.edition || 'Stand 1. Januar 2026';
  const abgleichAm =
    meta.abgleich_am || (meta.generated_at_utc ? String(meta.generated_at_utc).slice(0, 10) : null);

  const gruppen = [...new Set(eintraege.map(e => e.diagnosegruppe))].sort(vergleicheStabil);
  const slug = 'allgemein/blankoverordnung-physiotherapie-schulter-icd';
  const url = `/daten/${slug}.html`;

  const tldr =
    `Für die Blankoverordnung in der Physiotherapie bei Erkrankungen der Schulter enthält die KBV-Diagnoseliste (${edition}) ` +
    `${eintraege.length} ICD-10-Codes in der Diagnosegruppe ${gruppen.join(', ')}. ` +
    `Bei diesen Diagnosen entscheiden Physiotherapeutinnen und Physiotherapeuten im Rahmen des Vertrags nach § 125a SGB V selbst über Heilmittel, Menge und Frequenz.`;

  const beschreibung = kuerzeBeschreibung(
    `Blankoverordnung Physiotherapie Schulter: alle ${eintraege.length} ICD-10-Codes (${gruppen.join(', ')}) laut KBV-Diagnoseliste (${edition}).`
  );

  return {
    slug,
    url,
    kategorie: 'genel',
    familie: 'blanko',
    datenfamilie: 'katalog',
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
          ['Anzahl ICD-10-Codes', String(eintraege.length)],
          ['Grundlage', `Vertrag nach § 125a SGB V / KBV-Diagnoseliste (${edition})`],
        ],
        schluessel_wert: true,
      },
    ],
    icd_block: {
      titel: `Gelistete ICD-10-Codes für die Schulter (${eintraege.length} Einträge)`,
      kopf: ['ICD-10-Code', 'Diagnosegruppe', 'Diagnose', 'Zweitcode'],
      zeilen: eintraege.map(e => [
        e.icd,
        e.diagnosegruppe,
        e.diagnose || '–',
        e.second_icd || '–',
      ]),
      quellenangabe: ICD_QUELLENANGABE,
      quelle_link: ICD_QUELLE_LINK,
    },
    faq: [
      {
        frage: 'Wie viele ICD-10-Codes berechtigen zur Blankoverordnung Physiotherapie Schulter?',
        antwort: `Die KBV-Diagnoseliste (${edition}) umfasst ${eintraege.length} ICD-10-Codes für die Blankoverordnung bei Schultererkrankungen.`,
      },
      {
        frage: 'Welche Diagnosegruppe gilt bei der Blankoverordnung Schulter?',
        antwort: `Die gelisteten ICD-10-Codes sind der Diagnosegruppe ${gruppen.join(', ')} zugeordnet.`,
      },
      {
        frage: 'Wann ist ein Zweitcode erforderlich?',
        antwort:
          'Wenn in der Tabelle ein Zweitcode aufgeführt ist, müssen beide ICD-10-Codes gemeinsam auf der Verordnung stehen.',
      },
    ],
    quellen: [
      quelleneintragKbvListe(meta, 'Diagnoseliste Blankoverordnung Physiotherapie (Schulter)'),
      {
        herausgeber: 'GKV-Spitzenverband',
        titel: 'Vertrag nach § 125a SGB V über die Versorgung mit Leistungen der Physiotherapie',
        stand: '2024-08-30',
        gueltig_ab: '2024-11-01',
        link: 'https://www.gkv-spitzenverband.de/krankenversicherung/125-physiotherapie-36869.html',
      },
    ],
    abgleich_am: abgleichAm,
    verwandt: [],
    cta_typ: 'voll',
  };
}

/**
 * Erzeugt die Vergleichsseite aller Höchstmengen über alle Bereiche.
 */
function baueHoechstmengenVergleichSeite(diagnosegruppen) {
  if (!diagnosegruppen || !Array.isArray(diagnosegruppen.gruppen) || diagnosegruppen.gruppen.length === 0) {
    return null;
  }
  const meta = diagnosegruppen._meta || {};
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
  const slug = 'allgemein/hoechstmengen-heilmittel-diagnosegruppen';
  const url = `/daten/${slug}.html`;

  const tldr =
    `Diese Übersicht vergleicht die Höchstmenge je Verordnung, die orientierende Behandlungsmenge und die Frequenzempfehlung ` +
    `aller ${sortiert.length} Diagnosegruppen aus ${bereichNamen.length} Heilmittelbereichen (${bereichNamen.join(', ')}). ` +
    `Die Werte entsprechen dem Regelfall gemäß Anlage 1 der Heilmittel-Richtlinie.`;

  const beschreibung = kuerzeBeschreibung(
    `Vergleich aller ${sortiert.length} Heilmittel-Diagnosegruppen: Höchstmenge je Verordnung, orientierende Behandlungsmenge und Frequenzempfehlung im Überblick.`
  );

  return {
    slug,
    url,
    kategorie: 'genel',
    familie: 'vergleich',
    datenfamilie: 'diagnosegruppen',
    titel: 'Höchstmengen je Verordnung: Alle Heilmittel-Diagnosegruppen im Vergleich',
    h1: 'Höchstmengen aller Heilmittel-Diagnosegruppen im Vergleich',
    beschreibung,
    tldr,
    tabellen: [
      {
        caption: `Alle ${sortiert.length} Diagnosegruppen nach Fachbereich (Heilmittelkatalog)`,
        kopf: [
          'Fachbereich',
          'Code',
          'Bezeichnung',
          'Höchstmenge je VO',
          'Orientierende Menge',
          'Frequenzempfehlung',
        ],
        zeilen: sortiert.map(g => [
          BEREICHE[g.bereich].name,
          String(g.code),
          String(g.bezeichnung || ''),
          g.hoechstmenge_je_vo != null ? `${g.hoechstmenge_je_vo}` : '–',
          g.orientierende_behandlungsmenge != null ? `${g.orientierende_behandlungsmenge}` : '–',
          g.frequenzempfehlung ? String(g.frequenzempfehlung) : '–',
        ]),
      },
    ],
    faq: [
      {
        frage: 'Wie viele Diagnosegruppen umfasst diese Vergleichstabelle?',
        antwort: `Die Tabelle enthält ${sortiert.length} Diagnosegruppen aus den Bereichen ${bereichNamen.join(', ')}.`,
      },
      {
        frage: 'Worin unterscheiden sich Höchstmenge je Verordnung und orientierende Behandlungsmenge?',
        antwort:
          'Die Höchstmenge je Verordnung begrenzt die Behandlungseinheiten auf einem einzelnen Rezept im Regelfall. Die orientierende Behandlungsmenge benennt die im Heilmittelkatalog vorgesehene Gesamtmenge für einen Verordnungsfall.',
      },
    ],
    quellen: [quelleneintragHeilMRL(meta)],
    abgleich_am: meta.abgleich_am || null,
    verwandt: [],
    cta_typ: 'voll',
  };
}

/**
 * Löst eine Physio-Vorlagennummer ("X0501") mit Standard-Präfix "2" (Physiotherapeut) auf.
 */
function loesePhysioHpnr(eintrag) {
  if (eintrag.hpnr) return String(eintrag.hpnr).trim();
  const x = String(eintrag.x || '').trim();
  if (/^X\d{4}$/.test(x)) return `2${x.slice(1)}`;
  return x;
}

/**
 * Erzeugt die HPNR-Seiten aus chronologischen Preisfenstern (eine Seite pro HPNR).
 * Preis wird NUR angezeigt, wenn eine Zeile am Build-Datum gültig ist (gueltig_ab <= heute <= gueltig_bis).
 */
function baueHpnrSeiten(bereich, zeilen, { heute, preisstand, abgleich_am = null }) {
  if (!Array.isArray(zeilen) || zeilen.length === 0) return [];
  const bereichInfo = BEREICHE[bereich];
  const datenfamilie = bereich === 'podologie' ? 'hpnr_podologie' : 'hpnr_physio';

  /** @type {Map<string, any[]>} */
  const nachHpnr = new Map();
  for (const z of zeilen) {
    const hpnr = bereich === 'physio' ? loesePhysioHpnr(z) : String(z.hpnr || '').trim();
    if (!hpnr) continue;
    if (!nachHpnr.has(hpnr)) nachHpnr.set(hpnr, []);
    nachHpnr.get(hpnr).push({ ...z, hpnr });
  }

  const seiten = [];
  const sortierteHpnrs = [...nachHpnr.keys()].sort(vergleicheStabil);

  for (const hpnr of sortierteHpnrs) {
    const alleZeilen = nachHpnr
      .get(hpnr)
      .slice()
      .sort((a, b) => vergleicheStabil(a.gueltig_ab || '', b.gueltig_ab || ''));

    // Gültige Zeile am Build-Datum (gueltig_ab <= heute <= gueltig_bis)
    const aktuell =
      alleZeilen.find(z => z.gueltig_ab && z.gueltig_bis && z.gueltig_ab <= heute && heute <= z.gueltig_bis) ||
      null;

    // Vorherige Preiszeilen als Historie (chronologisch absteigend)
    const stichtag = aktuell ? aktuell.gueltig_ab : heute;
    const historie = alleZeilen
      .filter(z => z !== aktuell && z.gueltig_bis && z.gueltig_bis < stichtag)
      .sort((a, b) => (a.gueltig_ab < b.gueltig_ab ? 1 : a.gueltig_ab > b.gueltig_ab ? -1 : 0));

    const basis = aktuell || alleZeilen[alleZeilen.length - 1];
    const label = String(basis.label || hpnr).trim();
    const diagnosegruppen = Array.isArray(basis.diagnosegruppen) ? basis.diagnosegruppen : [];
    const notiz = basis.notiz || alleZeilen.find(z => z.notiz)?.notiz || null;
    const ersetztDurch = basis.ersetzt_durch || alleZeilen.find(z => z.ersetzt_durch)?.ersetzt_durch || null;
    const ungueltigAb = basis.ungueltig_ab || alleZeilen.find(z => z.ungueltig_ab)?.ungueltig_ab || null;

    const slug = `${bereichInfo.ordner}/positionsnummer-${normalisiereCode(hpnr)}`;
    const url = `/daten/${slug}.html`;

    const gueltigBisText = (bis) => (!bis || bis === '9999-12-31' ? 'bis auf Weiteres' : formatDatumDe(bis));

    const tabellen = [];
    let tldr = '';
    const faq = [];

    if (aktuell) {
      const preisText = formatEuro(aktuell.preis);
      const zuzahlungText =
        aktuell.zuzahlung != null ? `${formatEuro(aktuell.zuzahlung)} (10 % je Einheit)` : 'keine Zuzahlung';
      const abDe = formatDatumDe(aktuell.gueltig_ab);
      const bisDe = gueltigBisText(aktuell.gueltig_bis);

      tldr =
        `Die Positionsnummer ${hpnr} (${label}) im Bereich ${bereichInfo.name} wird ab ${abDe} mit ${preisText} vergütet. ` +
        (aktuell.zuzahlung != null
          ? `Die anteilige gesetzliche Zuzahlung beträgt ${formatEuro(aktuell.zuzahlung)} je Einheit (zzgl. 10,00 € je Verordnung ab 18 Jahren ohne Befreiung).`
          : 'Für diese Position fällt keine prozentuale Zuzahlung je Einheit an.');
      if (aktuell.dauer) {
        tldr += ` Die angegebene Regelbehandlungszeit liegt bei ${aktuell.dauer} Minuten.`;
      }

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
          `${aktuell.x} (Präfix 2 = Physiotherapeut, 1 = Masseur, 6 = Krankenhaus, 8 = Kurort)`,
        ]);
      }
      if (aktuell.dauer) {
        zeilenAktuell.push(['Regelbehandlungszeit', `${aktuell.dauer} Minuten`]);
      }
      if (diagnosegruppen.length > 0) {
        zeilenAktuell.push(['Diagnosegruppen', diagnosegruppen.join(', ')]);
      } else if (aktuell.kat) {
        zeilenAktuell.push(['Leistungsgruppe', String(aktuell.kat)]);
      }
      if (aktuell.deprecated) {
        const hinweisDep =
          `Veraltete Position${ungueltigAb ? ` (ungültig ab ${formatDatumDe(ungueltigAb)})` : ''}` +
          `${ersetztDurch ? `, ersetzt durch Positionsnummer ${ersetztDurch}` : ''}.`;
        zeilenAktuell.push(['Vertragsstatus', hinweisDep]);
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

      faq.push(
        {
          frage: `Wie hoch ist die Vergütung für Positionsnummer ${hpnr}?`,
          antwort: `Ab ${abDe} beträgt die Vergütung für ${hpnr} (${label}) ${preisText} je Einheit. Maßgeblich ist ausschließlich die Vergütungsvereinbarung (Anlage 2 zum Vertrag nach § 125 SGB V).`,
        },
        {
          frage: `Wie hoch ist die Zuzahlung bei Positionsnummer ${hpnr}?`,
          antwort:
            aktuell.zuzahlung != null
              ? `Für Versicherte ab 18 Jahren ohne Befreiungsbescheinigung beträgt der 10-%-Anteil ${formatEuro(aktuell.zuzahlung)} je Einheit, zuzüglich 10,00 € je Verordnung (§ 61 SGB V).`
              : 'Für diese Positionsnummer fällt keine prozentuale Zuzahlung je Einheit an.',
        }
      );
    } else {
      tldr = `Für die Positionsnummer ${hpnr} (${label}) im Bereich ${bereichInfo.name} gilt: Derzeit keine gültige Preisangabe hinterlegt.`;
      const zeilenOhnePreis = [
        ['Positionsnummer', hpnr],
        ['Leistungsbezeichnung', label],
        ['Aktuelle Vergütung', 'Derzeit keine gültige Preisangabe hinterlegt.'],
      ];
      if (diagnosegruppen.length > 0) {
        zeilenOhnePreis.push(['Diagnosegruppen', diagnosegruppen.join(', ')]);
      } else if (basis.kat) {
        zeilenOhnePreis.push(['Leistungsgruppe', String(basis.kat)]);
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
    } else if (basis.dauer) {
      faq.push({
        frage: `Welche Behandlungszeit gilt für Positionsnummer ${hpnr}?`,
        antwort: `Für die Positionsnummer ${hpnr} ist eine Regelbehandlungszeit von ${basis.dauer} Minuten angegeben.`,
      });
    }

    const beschreibung = kuerzeBeschreibung(
      aktuell
        ? `Positionsnummer ${hpnr} (${label}) in der ${bereichInfo.name}: Vergütung ${formatEuro(aktuell.preis)} ab ${formatDatumDe(aktuell.gueltig_ab)}, Zuzahlung und Eckdaten.`
        : `Positionsnummer ${hpnr} (${label}) in der ${bereichInfo.name}: Leistungsbezeichnung und Vertragsangaben laut Anlage 2 (§ 125 SGB V).`
    );

    const quelleGueltigAb = aktuell?.gueltig_ab || basis.gueltig_ab || null;
    const quelleStand = parsePreisstandDatum(preisstand) || quelleGueltigAb;

    seiten.push({
      slug,
      url,
      kategorie: bereichInfo.schluessel,
      familie: 'hpnr',
      datenfamilie,
      ist_preisseite: true,
      hpnr,
      diagnosegruppen,
      titel: `Positionsnummer ${hpnr} (${bereichInfo.name}): ${label}`,
      h1: `Positionsnummer ${hpnr} – ${label}`,
      beschreibung,
      tldr,
      tabellen,
      faq,
      quellen: [quelleneintragPreise(bereich, { gueltig_ab: quelleGueltigAb, stand: quelleStand })],
      abgleich_am,
      verwandt: [],
      cta_typ: bereichInfo.cta_typ,
    });
  }

  return seiten;
}

/**
 * Verknüpft verwandte Seiten bidirektional (Diagnosegruppe <-> LHB <-> HPNR <-> Vergleich/Blanko).
 */
function verknuepfeVerwandte(seiten) {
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
    } else if (s.familie === 'lhb' && s.code) {
      if (!lhbSlugs.has(s.code)) lhbSlugs.set(s.code, new Set());
      lhbSlugs.get(s.code).add(s.slug);
    } else if (s.familie === 'hpnr' && Array.isArray(s.diagnosegruppen)) {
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
    const rel = new Set();

    if (s.familie === 'diagnosegruppe' && s.code) {
      for (const l of lhbSlugs.get(s.code) || []) rel.add(l);
      for (const h of hpnrNachDg.get(s.code) || []) rel.add(h);
      if (hatVergleich) rel.add(vergleichSlug);
      if (hatBlanko && s.code === 'EX' && s.kategorie === 'physio') rel.add(blankoSlug);
    } else if (s.familie === 'lhb' && s.code) {
      for (const d of dgSlugs.get(s.code) || []) rel.add(d);
      for (const h of hpnrNachDg.get(s.code) || []) rel.add(h);
      if (hatVergleich) rel.add(vergleichSlug);
      if (hatBlanko && s.code === 'EX' && s.kategorie === 'physio') rel.add(blankoSlug);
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
    s.verwandt = [...rel].filter(r => bySlug.has(r)).sort(vergleicheStabil);
  }
}

/**
 * Reine Funktion: Baut alle Seitenmodelle aus geladenen Rohdaten.
 * Sortiert stabil innerhalb jeder Kategorie: Diagnosegruppen -> LHB -> HPNR.
 *
 * @param {object} rohdaten
 * @param {any} [rohdaten.diagnosegruppen]
 * @param {any} [rohdaten.katalog]
 * @param {any} [rohdaten.podologie]
 * @param {any} [rohdaten.physio]
 * @param {{ heute: string }} optionen
 * @returns {any[]}
 */
export function erzeugeSeitenModelle(rohdaten, { heute }) {
  if (!heute || !/^\d{4}-\d{2}-\d{2}$/.test(heute)) {
    throw new Error(`Ungültiges Datum für erzeugeSeitenModelle: ${heute}`);
  }

  const seiten = [];
  /** @type {Map<string, any>} */
  const dgMap = new Map();

  // 1. Diagnosegruppen + Höchstmengen-Vergleich
  const dgDaten = rohdaten?.diagnosegruppen || null;
  if (dgDaten && Array.isArray(dgDaten.gruppen)) {
    for (const g of dgDaten.gruppen) {
      if (!g || !g.code || !g.bereich) continue;
      dgMap.set(String(g.code).trim(), g);
      const modell = baueDiagnosegruppeSeite(g, dgDaten._meta || {});
      if (modell) seiten.push(modell);
    }
    const vergleich = baueHoechstmengenVergleichSeite(dgDaten);
    if (vergleich) seiten.push(vergleich);
  }

  // 2. LHB/BVB + Blankoverordnung Schulter
  const katalog = rohdaten?.katalog || null;
  if (katalog) {
    seiten.push(...baueLhbSeiten(katalog, dgMap));
    const blanko = baueBlankoSchulterSeite(katalog);
    if (blanko) seiten.push(blanko);
  }

  // 3. Positionsnummern Podologie
  const podo = rohdaten?.podologie || null;
  if (podo) {
    let podoZeilen = [];
    if (Array.isArray(podo.PODOLOGIE_PREISFENSTER)) {
      podoZeilen = podo.PODOLOGIE_PREISFENSTER.flatMap(f =>
        (f.positionen || []).map(p => ({
          ...p,
          gueltig_ab: p.gueltig_ab || f.gueltig_ab,
          gueltig_bis: p.gueltig_bis || f.gueltig_bis,
        }))
      );
    } else {
      podoZeilen = [
        ...(Array.isArray(podo.PODOLOGIE_POSITIONS_2025) ? podo.PODOLOGIE_POSITIONS_2025 : []),
        ...(Array.isArray(podo.PODOLOGIE_POSITIONS_2026) ? podo.PODOLOGIE_POSITIONS_2026 : []),
      ];
    }
    seiten.push(
      ...baueHpnrSeiten('podologie', podoZeilen, {
        heute,
        preisstand: podo.PREISSTAND || null,
        abgleich_am: podo.abgleich_am || null,
      })
    );
  }

  // 4. Positionsnummern Physiotherapie
  const physio = rohdaten?.physio || null;
  if (physio && Array.isArray(physio.PHYSIO_PREISFENSTER)) {
    const physioZeilen = physio.PHYSIO_PREISFENSTER.flatMap(f =>
      (f.positionen || []).map(p => ({
        ...p,
        gueltig_ab: p.gueltig_ab || f.gueltig_ab,
        gueltig_bis: p.gueltig_bis || f.gueltig_bis,
      }))
    );
    seiten.push(
      ...baueHpnrSeiten('physio', physioZeilen, {
        heute,
        preisstand: physio.PREISSTAND || null,
        abgleich_am: physio.abgleich_am || null,
      })
    );
  }

  // Stabile Sortierung: Bereich -> Familie (DG -> LHB -> HPNR) -> Slug
  seiten.sort((a, b) => {
    const bA = BEREICH_REIHENFOLGE.indexOf(a.kategorie);
    const bB = BEREICH_REIHENFOLGE.indexOf(b.kategorie);
    if (bA !== bB) return bA - bB;
    const fA = FAMILIEN_RANG[a.familie] ?? 99;
    const fB = FAMILIEN_RANG[b.familie] ?? 99;
    if (fA !== fB) return fA - fB;
    return vergleicheStabil(a.slug, b.slug);
  });

  verknuepfeVerwandte(seiten);
  return seiten;
}

/**
 * Standardpfade der drei Datenquellen relativ zum Repo-Wurzelverzeichnis.
 */
export function standardQuellenPfade(rootDir = STANDARD_ROOT) {
  return {
    diagnosegruppen: join(rootDir, 'tools', 'daten-seiten', 'daten', 'diagnosegruppen-geprueft.json'),
    katalog: join(rootDir, 'api-backend', 'ai', 'validators', 'heilmittel-catalog.json'),
    podologie: join(rootDir, 'api-backend', 'billing', 'codes', 'podologie_positions.js'),
    physio: join(rootDir, 'api-backend', 'billing', 'codes', 'physio_positions.js'),
  };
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
 * Lädt alle Rohdaten vom Dateisystem. Fehlende diagnosegruppen-geprueft.json ist kein Fehler.
 */
export async function ladeRohdaten({ rootDir = STANDARD_ROOT, pfade = null } = {}) {
  const quellen = { ...standardQuellenPfade(rootDir), ...(pfade || {}) };

  let diagnosegruppen = null;
  if (quellen.diagnosegruppen && existsSync(quellen.diagnosegruppen)) {
    diagnosegruppen = JSON.parse(readFileSync(quellen.diagnosegruppen, 'utf8'));
  }

  let katalog = null;
  if (quellen.katalog && existsSync(quellen.katalog)) {
    katalog = JSON.parse(readFileSync(quellen.katalog, 'utf8'));
  }

  let podologie = null;
  if (quellen.podologie && existsSync(quellen.podologie)) {
    podologie = await importFrisch(quellen.podologie);
  }

  let physio = null;
  if (quellen.physio && existsSync(quellen.physio)) {
    physio = await importFrisch(quellen.physio);
  }

  return {
    rohdaten: { diagnosegruppen, katalog, podologie, physio },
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
