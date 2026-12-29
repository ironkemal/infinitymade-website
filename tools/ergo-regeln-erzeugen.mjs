#!/usr/bin/env node
/**
 * Erzeugt aus den geprüften Quellen alles, was Server und Browser für die
 * Prüfung in Ergotherapie und Logopädie brauchen:
 *   - Abschnitte `ergo` und `logo` in api-backend/ai/validators/diagnosegruppen.json
 *   - module/verordnung-regeln-ergo.js, module/verordnung-regeln-logo.js   (dieselben Daten für den Browser)
 *   - module/lhb-bvb-liste.js            (LHB/BVB-Liste aus heilmittel-catalog.json)
 *   - module/katalog-regeln.js           (Kopie von katalogRules.js)
 *   - module/ergo-gueltigkeit.js         (Kopie von api-backend/lib/ergo-gueltigkeit.js: Pausen, Entlassung, Folgeverordnung)
 *   - module/ergo-bg.js                  (Kopie von api-backend/lib/ergo-bg.js: BG/DGUV-Fristen und Langzeitverordnung)
 *
 * Aufruf: node tools/ergo-regeln-erzeugen.mjs
 * Die Aktualität prüfen module/verordnung-ergo.test.js und module/verordnung-logo.test.js.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const WURZEL = new URL('../', import.meta.url);
const lies = pfad => readFileSync(new URL(pfad, WURZEL), 'utf8');
const KOPF = quelle => `// Erzeugt von tools/ergo-regeln-erzeugen.mjs aus ${quelle}. Nicht von Hand ändern.\n`;

/** Katalogname → Art. Reihenfolge zählt: „Sensomotorisch“ enthält „motorisch“. */
function art(name) {
  if (/^Psychisch/.test(name)) return 'PFB';
  if (/^Sensomotorisch/.test(name)) return 'SPB';
  if (/^Motorisch/.test(name)) return 'MFB';
  if (/^Hirnleistung/.test(name)) return 'HLT';
  if (/^Thermisch/.test(name)) return 'THERMO';
  throw new Error(`Unbekanntes Heilmittel in der Quelle: ${name}`);
}
const arten = namen => [...new Set(namen.map(art))];

const QUELLE = 'tools/daten-seiten/daten/diagnosegruppen-geprueft.json';
const gruppenDer = bereich => JSON.parse(lies(QUELLE)).gruppen.filter(g => g.bereich === bereich);
/** „x“ ist die patientenindividuelle Leitsymptomatik (Feld d) und kein Katalogtext. */
const leitsymptome = g => Object.fromEntries(g.leitsymptomatik.filter(l => l.buchstabe !== 'x').map(l => [l.buchstabe, l.text]));

/** Logopädie: Heilmittel werden hier nicht je Gruppe geprüft, deshalb stehen keine im Eintrag. */
function logoKatalog(server) {
  return Object.fromEntries(gruppenDer('logo').map(g => [g.code, {
    name: server[g.code]?.name ?? g.bezeichnung,
    leitsymptomatik: leitsymptome(g),
    hoechstmenge: g.hoechstmenge_je_vo,
    orientierende_menge: g.orientierende_behandlungsmenge,
    frequency_hint: server[g.code]?.frequency_hint ?? g.frequenzempfehlung,
  }]));
}

function ergoKatalog(server) {
  const katalog = {};
  for (const g of gruppenDer('ergo')) {
    const orient = g.orientierende_behandlungsmenge;
    // EN1 steht als Satz in der Quelle: „bis zu 40 …; bis zu 60 … bis zur Vollendung des 18. …“
    const staffel = typeof orient === 'string'
      ? /bis zu (\d+) Einheiten; bis zu (\d+) Einheiten, längstens bis zur Vollendung des 18\./.exec(orient)
      : null;
    if (typeof orient === 'string' && !staffel) throw new Error(`Orientierende Menge ${g.code} nicht lesbar: ${orient}`);
    katalog[g.code] = {
      name: server[g.code]?.name ?? g.bezeichnung,
      leitsymptomatik: leitsymptome(g),
      heilmittel_vorrangig: arten(g.heilmittel_vorrangig),
      heilmittel_ergaenzend: arten(g.heilmittel_ergaenzend),
      hoechstmenge: g.hoechstmenge_je_vo,
      orientierende_menge: staffel ? Number(staffel[1]) : orient,
      ...(staffel ? { orientierende_menge_bis_18: Number(staffel[2]) } : {}),
      // Schreibweise des Servers behalten („1-3 x“), sie steht in gespeicherten Prüfergebnissen.
      frequency_hint: server[g.code]?.frequency_hint ?? g.frequenzempfehlung,
      ...(g.besonderheiten ? { eingangsdiagnostik: g.besonderheiten } : {}),
    };
  }
  return katalog;
}

/** Nur diesen Abschnitt ersetzen — der Rest der Datei ist von Hand gesetzt. */
function mitAbschnitt(json, name, katalog) {
  const start = json.indexOf(`\n  "${name}": {`);
  const ende = json.indexOf('\n  }', start + 1);
  if (start < 0 || ende < 0) throw new Error(`Abschnitt "${name}" nicht gefunden`);
  const block = JSON.stringify({ [name]: katalog }, null, 2).slice(1, -2);
  return json.slice(0, start) + block + json.slice(ende + '\n  }'.length);
}

function lhbListe() {
  const quelle = JSON.parse(lies('api-backend/ai/validators/heilmittel-catalog.json'));
  const kuenftig = quelle.lhb_bvb_kuenftig;
  const gruppen = [];
  const hinweise = [];
  const nummer = (werte, wert) => (werte.includes(wert) ? werte.indexOf(wert) : werte.push(wert) - 1);
  // Dritte Stelle nur, wo die Liste einen zweiten Code verlangt; mehrere durch Leerzeichen getrennt, einer davon genügt.
  const zweiter = e => {
    const alle = e.second_icds || [e.second_icd].filter(Boolean);
    if ((e.second_icd ?? undefined) !== alle[0]) throw new Error(`second_icd und second_icds passen nicht zusammen: ${e.icd}`);
    return alle.length ? [alle.join(' ')] : [];
  };
  const zeilen = (name, liste) => `/** @type {Record<string, [number, number, string?]>} */\nconst ${name} = {\n`
    + Object.entries(liste).map(([icd, e]) =>
      `  ${JSON.stringify(icd)}: ${JSON.stringify([nummer(gruppen, e.diagnosegruppen.join(' ')), e.hinweis ? nummer(hinweise, e.hinweis) : -1, ...zweiter(e)])},\n`
    ).join('')
    + '};\n';
  const bisher = zeilen('BISHER', quelle.lhb_bvb);
  const neu = zeilen('KUENFTIG', kuenftig?.eintraege ?? {});
  return KOPF('api-backend/ai/validators/heilmittel-catalog.json')
    + `const GRUPPEN = ${JSON.stringify(gruppen, null, 2)};\n`
    + `const HINWEISE = ${JSON.stringify(hinweise, null, 2)};\n`
    + bisher + neu
    + `
const entpacke = (/** @type {Record<string, [number, number, string?]>} */ zeilen) =>
  Object.fromEntries(Object.entries(zeilen).map(([icd, [g, h, zweite]]) => {
    const codes = zweite ? zweite.split(' ') : [];
    return [icd, {
      diagnosegruppen: GRUPPEN[g].split(' '), hinweis: h < 0 ? null : HINWEISE[h],
      ...(codes.length ? { second_icd: codes[0] } : {}), ...(codes.length > 1 ? { second_icds: codes } : {}),
    }];
  }));

export const LHB_LISTE = {
  lhb_bvb: entpacke(BISHER),
`
    + (kuenftig ? `  lhb_bvb_kuenftig: { gueltig_ab: '${kuenftig.gueltig_ab}', eintraege: entpacke(KUENFTIG) },\n` : '')
    + '};\n';
}

/** @returns {Promise<Record<string, string>>} Pfad → Soll-Inhalt */
export async function erzeuge() {
  const json = lies('api-backend/ai/validators/diagnosegruppen.json');
  const ergo = ergoKatalog(JSON.parse(json).ergo);
  const logo = logoKatalog(JSON.parse(json).logo);
  return {
    'api-backend/ai/validators/diagnosegruppen.json': mitAbschnitt(mitAbschnitt(json, 'ergo', ergo), 'logo', logo),
    'module/verordnung-regeln-ergo.js': KOPF(QUELLE) + `export const ERGO_KATALOG = ${JSON.stringify(ergo, null, 2)};\n`,
    'module/verordnung-regeln-logo.js': KOPF(QUELLE) + `export const LOGO_KATALOG = ${JSON.stringify(logo, null, 2)};\n`,
    'module/lhb-bvb-liste.js': lhbListe(),
    'module/katalog-regeln.js': lies('api-backend/ai/validators/katalogRules.js'),
    'module/ergo-gueltigkeit.js': lies('api-backend/lib/ergo-gueltigkeit.js'),
    'module/ergo-bg.js': lies('api-backend/lib/ergo-bg.js'),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  for (const [pfad, inhalt] of Object.entries(await erzeuge())) {
    writeFileSync(new URL(pfad, WURZEL), inhalt);
    console.log('geschrieben:', pfad);
  }
}
