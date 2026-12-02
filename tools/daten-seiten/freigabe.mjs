#!/usr/bin/env node
// Täglicher Freigabelauf + kompletter Rebuild von daten/ und sitemap-daten.xml.
// Aufruf:
//   node tools/daten-seiten/freigabe.mjs [--heute=YYYY-MM-DD] [--dry] [--nur-bauen] [--quellen-bestaetigen]

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BEREICHE,
  BEREICH_REIHENFOLGE,
  STANDARD_ROOT,
  ladeAlleSeiten,
  vergleicheStabil,
} from './quellen.mjs';
import {
  BASIS_URL,
  renderBereichsHub,
  renderGesamtHub,
  renderSeite,
} from './render.mjs';

const SKRIPT_DIR = dirname(fileURLToPath(import.meta.url));

/**
 * Liefert das heutige Datum (YYYY-MM-DD) in der Zeitzone Europe/Berlin.
 * @param {Date} [jetzt]
 * @returns {string}
 */
export function heuteBerlin(jetzt = new Date()) {
  const teile = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(jetzt);
  const jahr = teile.find(t => t.type === 'year')?.value;
  const monat = teile.find(t => t.type === 'month')?.value;
  const tag = teile.find(t => t.type === 'day')?.value;
  return `${jahr}-${monat}-${tag}`;
}

/**
 * Berechnet die Anzahl Kalendertage seit startIso (zeitzonenfrei über UTC).
 * @param {string} startIso
 * @param {string} heuteIso
 * @returns {number}
 */
export function tagIndexSeit(startIso, heuteIso) {
  const [yS, mS, dS] = startIso.split('-').map(Number);
  const [yH, mH, dH] = heuteIso.split('-').map(Number);
  const diffMs = Date.UTC(yH, mH - 1, dH) - Date.UTC(yS, mS - 1, dS);
  return Math.floor(diffMs / 86_400_000);
}

/**
 * Berechnet den SHA-256-Hash einer Datei als Hex-String (oder null, wenn Datei fehlt).
 * @param {string} dateiPfad
 * @returns {string | null}
 */
export function sha256Datei(dateiPfad) {
  if (!dateiPfad || !existsSync(dateiPfad)) return null;
  const inhalt = readFileSync(dateiPfad);
  return createHash('sha256').update(inhalt).digest('hex');
}

/**
 * Prüft die SHA-256-Hashes aller Datenfamilien gegen _meta.quellen_hashes bzw. freigabe.json.quellen_hashes.
 * Abweichende Hashes stoppen nur die betroffene Familie; bereits freigegebene Seiten bleiben stehen.
 */
export function pruefeQuellenHashes({ rootDir, rohdaten, pfade, gespeicherteHashes = {} }) {
  /** @type {Set<string>} */
  const gestoppteFamilien = new Set();
  /** @type {string[]} */
  const meldungen = [];
  /** @type {Record<string, string>} */
  const neueHashes = { ...gespeicherteHashes };
  /** @type {Record<string, string>} */
  const aktuelleHashes = { ...gespeicherteHashes };

  // 1. Diagnosegruppen: gegen _meta.quellen_hashes prüfen (Fallback: Hash der JSON-Datei)
  if (rohdaten?.diagnosegruppen && pfade?.diagnosegruppen && existsSync(pfade.diagnosegruppen)) {
    const metaHashes = rohdaten.diagnosegruppen._meta?.quellen_hashes;
    if (metaHashes && typeof metaHashes === 'object' && Object.keys(metaHashes).length > 0) {
      let abgewichen = false;
      for (const [relPfad, erwarteterHash] of Object.entries(metaHashes)) {
        const vollPfad = resolve(rootDir, relPfad);
        const aktuell = sha256Datei(vollPfad);
        if (aktuell) aktuelleHashes[relPfad] = aktuell;
        const referenz = gespeicherteHashes[relPfad] || erwarteterHash;
        if (!aktuell || aktuell !== referenz) {
          abgewichen = true;
        }
      }
      if (abgewichen) {
        gestoppteFamilien.add('diagnosegruppen');
        meldungen.push('gestoppt: diagnosegruppen – Quelle geändert, bitte prüfen');
      }
    } else {
      const aktuell = sha256Datei(pfade.diagnosegruppen);
      if (aktuell) {
        aktuelleHashes.diagnosegruppen = aktuell;
        if (!gespeicherteHashes.diagnosegruppen) {
          neueHashes.diagnosegruppen = aktuell;
        } else if (gespeicherteHashes.diagnosegruppen !== aktuell) {
          gestoppteFamilien.add('diagnosegruppen');
          meldungen.push('gestoppt: diagnosegruppen – Quelle geändert, bitte prüfen');
        }
      }
    }
  }

  // 2. Katalog (LHB/BVB + Blanko), Podologie-HPNR, Physio-HPNR: gegen freigabe.json.quellen_hashes prüfen
  const dateiPruefungen = [
    { familie: 'katalog', pfad: pfade?.katalog },
    { familie: 'hpnr_podologie', pfad: pfade?.podologie },
    { familie: 'hpnr_physio', pfad: pfade?.physio },
  ];

  for (const { familie, pfad } of dateiPruefungen) {
    if (!pfad || !existsSync(pfad)) continue;
    const aktuell = sha256Datei(pfad);
    if (!aktuell) continue;
    aktuelleHashes[familie] = aktuell;
    if (!gespeicherteHashes[familie]) {
      // Erster Lauf setzt den Ausgangs-Hash automatisch
      neueHashes[familie] = aktuell;
    } else if (gespeicherteHashes[familie] !== aktuell) {
      gestoppteFamilien.add(familie);
      meldungen.push(`gestoppt: ${familie} – Quelle geändert, bitte prüfen`);
    }
  }

  return { gestoppteFamilien, meldungen, neueHashes, aktuelleHashes };
}

/**
 * Reine Funktion: Wählt die heute neu freizugebenden Seiten gemäß Plan, Rotation und Idempotenz.
 * Ein zweiter Lauf am selben Tag gibt keine weiteren Seiten frei.
 */
export function waehleTagesfreigabe({ seiten, plan, freigegeben = {}, heute, gestoppteFamilien = new Set() }) {
  const rotation = Array.isArray(plan.rotation) && plan.rotation.length > 0
    ? plan.rotation
    : ['podologie', 'physio', 'ergo', 'logo'];
  const genelProTag = Number(plan.genel_pro_tag) || 0;
  const bereichProTag = Number(plan.bereich_pro_tag) || 0;
  const auffuellen = Boolean(plan.auffuellen);

  const tagIndex = tagIndexSeit(plan.start, heute);
  const rotIdx = ((tagIndex % rotation.length) + rotation.length) % rotation.length;
  const tagesbereich = rotation[rotIdx];

  const bySlug = new Map(seiten.map(s => [s.slug, s]));
  const schonHeute = Object.entries(freigegeben).filter(([, datum]) => datum === heute);
  const genelHeute = schonHeute.filter(([slug]) => bySlug.get(slug)?.kategorie === 'genel').length;
  const bereichHeute = schonHeute.length - genelHeute;

  const gesamtBudget = genelProTag + bereichProTag;
  const gesamtRest = Math.max(0, gesamtBudget - schonHeute.length);

  if (gesamtRest === 0) {
    return { neu: [], tagesbereich, tagIndex };
  }

  // Noch nicht freigegebene, nicht gestoppte Seiten nach Kategorie sammeln (Reihenfolge bleibt stabil)
  /** @type {Record<string, any[]>} */
  const pools = { genel: [], podologie: [], physio: [], ergo: [], logo: [] };
  for (const s of seiten) {
    if (freigegeben[s.slug]) continue;
    if (s.datenfamilie && gestoppteFamilien.has(s.datenfamilie)) continue;
    if (!pools[s.kategorie]) pools[s.kategorie] = [];
    pools[s.kategorie].push(s);
  }

  const genelZiel = Math.min(gesamtRest, Math.max(0, genelProTag - genelHeute));
  const pickedGenel = pools.genel.slice(0, genelZiel);

  /** @type {any[]} */
  const pickedBereich = [];
  if (auffuellen) {
    let restFuerRotation = Math.max(0, gesamtRest - pickedGenel.length);
    for (let i = 0; i < rotation.length && restFuerRotation > 0; i++) {
      const kat = rotation[(rotIdx + i) % rotation.length];
      const treffer = (pools[kat] || []).slice(0, restFuerRotation);
      pickedBereich.push(...treffer);
      restFuerRotation -= treffer.length;
    }
  } else {
    const bereichZiel = Math.min(
      Math.max(0, gesamtRest - pickedGenel.length),
      Math.max(0, bereichProTag - bereichHeute)
    );
    pickedBereich.push(...(pools[tagesbereich] || []).slice(0, bereichZiel));
  }

  return {
    neu: [...pickedGenel, ...pickedBereich],
    tagesbereich,
    tagIndex,
  };
}

/**
 * Löscht rekursiv alle *.html-Dateien in datenDir (daten/daten.css bleibt unberührt).
 */
function loescheHtmlDateien(verzeichnis) {
  if (!existsSync(verzeichnis)) return;
  for (const eintrag of readdirSync(verzeichnis)) {
    const vollPfad = join(verzeichnis, eintrag);
    const st = statSync(vollPfad);
    if (st.isDirectory()) {
      loescheHtmlDateien(vollPfad);
    } else if (eintrag.endsWith('.html')) {
      rmSync(vollPfad);
    }
  }
}

/**
 * Baut das Verzeichnis daten/ komplett neu (nur freigegebene Seiten + Hubs).
 */
export function baueDatenVerzeichnis({ datenDir, seiten, freigegeben }) {
  mkdirSync(datenDir, { recursive: true });
  loescheHtmlDateien(datenDir);

  const freigegebeneSeiten = seiten.filter(s => Boolean(freigegeben[s.slug]));
  const freigegebeneMap = new Map(freigegebeneSeiten.map(s => [s.slug, s]));

  // Freigegebene Einzelseiten schreiben
  for (const modell of freigegebeneSeiten) {
    const zielPfad = join(datenDir, ...modell.slug.split('/')) + '.html';
    mkdirSync(dirname(zielPfad), { recursive: true });
    writeFileSync(zielPfad, renderSeite(modell, { freigegebeneMap }), 'utf8');
  }

  // Bereichs-Hubs schreiben (listen nur freigegebene Seiten)
  for (const key of BEREICH_REIHENFOLGE) {
    const info = BEREICHE[key];
    const hubPfad = join(datenDir, info.ordner, 'index.html');
    mkdirSync(dirname(hubPfad), { recursive: true });
    writeFileSync(hubPfad, renderBereichsHub(key, freigegebeneSeiten), 'utf8');
  }

  // Gesamt-Hub schreiben
  writeFileSync(join(datenDir, 'index.html'), renderGesamtHub(freigegebeneSeiten), 'utf8');

  return freigegebeneSeiten;
}

/**
 * Erzeugt den XML-Inhalt für sitemap-daten.xml (lastmod = abgleich_am bzw. Freigabedatum).
 */
export function baueSitemapXml({ freigegebeneSeiten, freigegeben, heute }) {
  /** @type {Array<{ loc: string, lastmod: string, priority: string }>} */
  const eintraege = [];

  const seitenEintraege = freigegebeneSeiten
    .map(s => ({
      loc: `${BASIS_URL}${s.url}`,
      lastmod: s.abgleich_am || freigegeben[s.slug] || heute,
      priority: s.familie === 'vergleich' || s.familie === 'blanko' ? '0.8' : '0.7',
      kategorie: s.kategorie,
    }))
    .sort((a, b) => vergleicheStabil(a.loc, b.loc));

  const maxDatum = (liste) => {
    const daten = liste.map(e => e.lastmod).filter(Boolean).sort();
    return daten.length > 0 ? daten[daten.length - 1] : heute;
  };

  // Gesamt-Hub
  eintraege.push({
    loc: `${BASIS_URL}/daten/index.html`,
    lastmod: maxDatum(seitenEintraege),
    priority: '0.8',
  });

  // Bereichs-Hubs mit mindestens einer freigegebenen Seite
  for (const key of BEREICH_REIHENFOLGE) {
    const katSeiten = seitenEintraege.filter(e => e.kategorie === key);
    if (katSeiten.length === 0) continue;
    const info = BEREICHE[key];
    eintraege.push({
      loc: `${BASIS_URL}/daten/${info.ordner}/index.html`,
      lastmod: maxDatum(katSeiten),
      priority: '0.7',
    });
  }

  for (const s of seitenEintraege) {
    eintraege.push({ loc: s.loc, lastmod: s.lastmod, priority: s.priority });
  }

  const zeilen = eintraege.map(
    e =>
      `  <url><loc>${e.loc}</loc><lastmod>${e.lastmod}</lastmod><priority>${e.priority}</priority></url>`
  );

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${zeilen.join('\n')}\n</urlset>\n`;
}

/**
 * Zählt die noch nicht freigegebenen Seiten je Kategorie.
 */
function zaehleRest(seiten, freigegeben) {
  /** @type {Record<string, number>} */
  const rest = { podologie: 0, physio: 0, ergo: 0, logo: 0, genel: 0 };
  for (const s of seiten) {
    if (freigegeben[s.slug]) continue;
    rest[s.kategorie] = (rest[s.kategorie] || 0) + 1;
  }
  return rest;
}

/**
 * Formatiert eine einzeilige Zusammenfassung für stdout.
 */
export function formatiereZusammenfassung(lauf, hinweis = '') {
  const restText = Object.entries(lauf.rest)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  const stopText = lauf.gestoppt.length > 0 ? `; ${lauf.gestoppt.join('; ')}` : '';
  const suffix = hinweis ? ` [${hinweis}]` : '';
  return `Praxura Daten-Seiten ${lauf.datum}: ${lauf.neu.length} neu, ${lauf.gesamt_frei} online, Rest: ${restText}${stopText}${suffix}`;
}

/**
 * Führt einen vollständigen Freigabe- oder Build-Lauf aus (auch direkt für Tests nutzbar).
 */
export async function fuehreLaufAus({
  rootDir = STANDARD_ROOT,
  heute = heuteBerlin(),
  dry = false,
  nurBauen = false,
  quellenBestaetigen = false,
  pfade = null,
  planPfad = null,
  freigabePfad = null,
  datenDir = null,
  sitemapPfad = null,
  laufPfad = null,
} = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(heute)) {
    throw new Error(`Ungültiges --heute Datum (erwartet YYYY-MM-DD): ${heute}`);
  }

  const pfadPlan = planPfad || join(rootDir, 'tools', 'daten-seiten', 'plan.json');
  const pfadFreigabe = freigabePfad || join(rootDir, 'tools', 'daten-seiten', 'freigabe.json');
  const zielDatenDir = datenDir || join(rootDir, 'daten');
  const zielSitemap = sitemapPfad || join(rootDir, 'sitemap-daten.xml');
  const zielLauf = laufPfad || join(rootDir, 'tools', 'daten-seiten', '_lauf.json');

  const plan = JSON.parse(readFileSync(pfadPlan, 'utf8'));
  const zustand = existsSync(pfadFreigabe)
    ? JSON.parse(readFileSync(pfadFreigabe, 'utf8'))
    : { freigegeben: {} };
  const freigegeben = { ...(zustand.freigegeben || {}) };
  const gespeicherteHashes = { ...(zustand.quellen_hashes || {}) };

  const { seiten, rohdaten, pfade: geladenePfade } = await ladeAlleSeiten({ rootDir, heute, pfade });
  const hashPruefung = pruefeQuellenHashes({
    rootDir,
    rohdaten,
    pfade: geladenePfade,
    gespeicherteHashes,
  });

  if (quellenBestaetigen) {
    const bestaetigtZustand = {
      freigegeben,
      quellen_hashes: hashPruefung.aktuelleHashes,
    };
    if (!dry) {
      mkdirSync(dirname(pfadFreigabe), { recursive: true });
      writeFileSync(pfadFreigabe, `${JSON.stringify(bestaetigtZustand, null, 2)}\n`, 'utf8');
    }
    const lauf = {
      datum: heute,
      neu: [],
      gestoppt: [],
      rest: zaehleRest(seiten, freigegeben),
      gesamt_frei: Object.keys(freigegeben).length,
    };
    return {
      lauf,
      zusammenfassung: formatiereZusammenfassung(
        lauf,
        dry ? 'dry-run, quellen-bestaetigen' : 'quellen-bestaetigt'
      ),
      zustand: bestaetigtZustand,
    };
  }

  let neuSeiten = [];
  if (!nurBauen) {
    const auswahl = waehleTagesfreigabe({
      seiten,
      plan,
      freigegeben,
      heute,
      gestoppteFamilien: hashPruefung.gestoppteFamilien,
    });
    neuSeiten = auswahl.neu;
    for (const s of neuSeiten) {
      freigegeben[s.slug] = heute;
    }
  }

  const neuerZustand = {
    freigegeben,
    quellen_hashes: hashPruefung.neueHashes,
  };

  const freigegebeneSeiten = seiten.filter(s => Boolean(freigegeben[s.slug]));
  const lauf = {
    datum: heute,
    neu: neuSeiten.map(s => `${BASIS_URL}${s.url}`),
    gestoppt: hashPruefung.meldungen,
    rest: zaehleRest(seiten, freigegeben),
    gesamt_frei: freigegebeneSeiten.length,
  };

  if (!dry) {
    if (!nurBauen) {
      mkdirSync(dirname(pfadFreigabe), { recursive: true });
      writeFileSync(pfadFreigabe, `${JSON.stringify(neuerZustand, null, 2)}\n`, 'utf8');
    }
    baueDatenVerzeichnis({ datenDir: zielDatenDir, seiten, freigegeben });
    const sitemapXml = baueSitemapXml({ freigegebeneSeiten, freigegeben, heute });
    writeFileSync(zielSitemap, sitemapXml, 'utf8');
    mkdirSync(dirname(zielLauf), { recursive: true });
    writeFileSync(zielLauf, `${JSON.stringify(lauf, null, 2)}\n`, 'utf8');
  }

  const hinweis = dry ? 'dry-run' : nurBauen ? 'nur-bauen' : '';
  return {
    lauf,
    zusammenfassung: formatiereZusammenfassung(lauf, hinweis),
    zustand: neuerZustand,
  };
}

/**
 * Parst CLI-Argumente.
 */
function parseArgs(argv) {
  let heute = heuteBerlin();
  let dry = false;
  let nurBauen = false;
  let quellenBestaetigen = false;

  for (const arg of argv) {
    if (arg === '--dry') dry = true;
    else if (arg === '--nur-bauen') nurBauen = true;
    else if (arg === '--quellen-bestaetigen') quellenBestaetigen = true;
    else if (arg.startsWith('--heute=')) heute = arg.slice('--heute='.length).trim();
    else throw new Error(`Unbekanntes Argument: ${arg}`);
  }

  return { heute, dry, nurBauen, quellenBestaetigen };
}

function istDirektAusgefuehrt() {
  if (!process.argv[1]) return false;
  const a = resolve(process.argv[1]);
  const b = resolve(fileURLToPath(import.meta.url));
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (istDirektAusgefuehrt()) {
  const opts = parseArgs(process.argv.slice(2));
  fuehreLaufAus({ ...opts, rootDir: resolve(SKRIPT_DIR, '..', '..') })
    .then(({ zusammenfassung }) => {
      console.log(zusammenfassung);
    })
    .catch(err => {
      console.error(err.message || err);
      process.exit(1);
    });
}
