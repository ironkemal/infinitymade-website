#!/usr/bin/env node
// Täglicher Freigabelauf + Rebuild von daten/ und sitemap-daten.xml.
// Aufruf:
//   node tools/daten-seiten/freigabe.mjs [--heute=YYYY-MM-DD] [--dry] [--nur-bauen] [--quellen-bestaetigen]

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BEREICHE,
  BEREICH_REIHENFOLGE,
  FAMILIEN_RANG,
  STANDARD_ROOT,
  erzeugeSeitenModelle,
  ladeRohdaten,
  vergleicheStabil,
  verknuepfeVerwandte,
} from './quellen.mjs';
import {
  BASIS_URL,
  renderBereichsHub,
  renderGesamtHub,
  renderSeite,
} from './render.mjs';
import { sha256Normalisiert } from './pruefen.mjs';

const SKRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ALLE_DATENFAMILIEN = Object.freeze([
  'diagnosegruppen',
  'katalog',
  'blanko',
  'hpnr_podologie',
  'hpnr_physio',
  'hpnr_logo',
  'hpnr_ergo',
  'schluessel',
  'massnahme',
  'heilmrl_allgemein',
  'telemedizin',
  'blanko_ergo',
  'fristen',
  'leistungsbeschreibung',
  'korrekturverfahren',
]);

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
 * Escaped Sonderzeichen sicher für XML-Elementinhalte und -Attribute.
 * @param {unknown} wert
 * @returns {string}
 */
export function escapeXml(wert) {
  if (wert == null) return '';
  return String(wert)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function istIsoDatum(wert) {
  return typeof wert === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(wert);
}

/**
 * Berechnet den SHA-256-Hash einer Datei plattformunabhängig (CRLF -> LF bei Textdateien).
 * Gibt null zurück, wenn die Datei fehlt.
 * @param {string} dateiPfad
 * @returns {string | null}
 */
export function sha256Datei(dateiPfad) {
  if (!dateiPfad || !existsSync(dateiPfad) || !statSync(dateiPfad).isFile()) return null;
  return sha256Normalisiert(dateiPfad);
}

function hatFreigegebeneFuerFamilie(freigegeben, seitenMeta, familie) {
  for (const slug of Object.keys(freigegeben || {})) {
    if (seitenMeta?.[slug]?.datenfamilie === familie) return true;
  }
  return false;
}

/**
 * Prüft die SHA-256-Hashes aller Datenfamilien gegen _meta.quellen_hashes und freigabe.json.quellen_hashes.
 * Invariante:
 *  - Änderung an einer geprüften Quelle ODER an der abgeleiteten JSON-Datei stoppt die Familie.
 *  - Das Quellen-Manifest (_meta.quellen_hashes) muss immer mit den realen normalisierten Hashes
 *    übereinstimmen — auch bei --quellen-bestaetigen (sonst pruefen.mjs neu ausführen).
 *  - Fehlende Quelldateien stoppen nur die betroffene Familie; freigegebene Seiten bleiben erhalten.
 */
export function pruefeQuellenHashes({
  rootDir,
  rohdaten,
  pfade,
  gespeicherteHashes = {},
  freigegeben = {},
  seitenMeta = {},
}) {
  /** @type {Set<string>} */
  const gestoppteFamilien = new Set();
  /** @type {Set<string>} */
  const manifestFehler = new Set();
  /** @type {string[]} */
  const meldungen = [];
  /** @type {Record<string, string>} */
  const neueHashes = { ...gespeicherteHashes };
  /** @type {Record<string, string>} */
  const aktuelleHashes = { ...gespeicherteHashes };

  const meldeStopp = (familie, grund = 'Quelle geändert, bitte prüfen') => {
    gestoppteFamilien.add(familie);
    meldungen.push(`gestoppt: ${familie} – ${grund}`);
  };
  const unlesbar = rohdaten?.unlesbareQuellen || new Set();
  const quellPfad = schluessel => unlesbar.has(schluessel) ? null : pfade?.[schluessel];
  const fehlt = 'Quelldatei fehlt oder ist nicht lesbar, bitte prüfen';

  // 0. Geprüfte Regelwerks-Metadaten (beeinflussen alle aktiven/verfolgten Datenfamilien)
  if (pfade?.regelwerk !== undefined || gespeicherteHashes.regelwerk) {
    const regelPfad = quellPfad('regelwerk');
    if (!regelPfad || !existsSync(regelPfad)) {
      for (const fam of ALLE_DATENFAMILIEN) {
        meldeStopp(fam, fehlt);
      }
    } else {
      const aktuell = sha256Datei(regelPfad);
      if (aktuell) {
        aktuelleHashes.regelwerk = aktuell;
        if (!gespeicherteHashes.regelwerk) {
          neueHashes.regelwerk = aktuell;
        } else if (gespeicherteHashes.regelwerk !== aktuell) {
          for (const fam of ALLE_DATENFAMILIEN) {
            meldeStopp(fam, 'Quelle geändert, bitte prüfen');
          }
        }
      }
    }
  }

  // 1. Diagnosegruppen: Manifest (_meta.quellen_hashes) UND abgeleitete JSON-Datei prüfen
  const dgPfad = quellPfad('diagnosegruppen');
  const hatDgVerfolgt =
    Boolean(gespeicherteHashes.diagnosegruppen) ||
    hatFreigegebeneFuerFamilie(freigegeben, seitenMeta, 'diagnosegruppen');

  if (dgPfad && existsSync(dgPfad)) {
    const dgJsonHash = sha256Datei(dgPfad);
    const metaHashes = rohdaten?.diagnosegruppen?._meta?.quellen_hashes;
    const hatManifest = Boolean(metaHashes && typeof metaHashes === 'object' && Object.keys(metaHashes).length > 0);
    let manifestAbgewichen = !hatManifest;
    let manifestFehlt = false;
    let basisAbgewichen = false;

    if (hatManifest) {
      for (const [relPfad, erwarteterHash] of Object.entries(metaHashes)) {
        const vollPfad = resolve(rootDir, relPfad);
        const relativ = relative(rootDir, vollPfad);
        const aktuell = relativ && relativ !== '..' && !relativ.startsWith(`..${sep}`) && !isAbsolute(relativ)
          ? sha256Datei(vollPfad)
          : null;
        if (!aktuell) {
          manifestAbgewichen = true;
          manifestFehlt = true;
        } else if (aktuell !== erwarteterHash) {
          manifestAbgewichen = true;
        } else if (gespeicherteHashes[relPfad] && gespeicherteHashes[relPfad] !== aktuell) {
          basisAbgewichen = true;
        }
      }
      // Geänderte Quellpfade müssen zusammen mit dem neuen, gültigen Manifest bestätigt werden.
      for (const pfad of Object.keys(gespeicherteHashes)) {
        if (pfad.includes('/') && !Object.hasOwn(metaHashes, pfad)) {
          basisAbgewichen = true;
          delete aktuelleHashes[pfad];
        }
      }
    }

    if (dgJsonHash && gespeicherteHashes.diagnosegruppen && gespeicherteHashes.diagnosegruppen !== dgJsonHash) {
      basisAbgewichen = true;
    }

    if (manifestAbgewichen) {
      // Manifest passt nicht zu den Dateien auf Platte -> auch --quellen-bestaetigen darf dies nicht übergehen
      manifestFehler.add('diagnosegruppen');
      meldeStopp(
        'diagnosegruppen',
        manifestFehlt
          ? 'Quelldatei fehlt, Manifest-Hash weicht ab – pruefen.mjs neu ausführen'
          : 'Quelle geändert, bitte prüfen (Manifest-Hash weicht ab – pruefen.mjs neu ausführen)'
      );
    } else {
      // Manifest stimmt mit realen normalisierten Hashes überein
      if (dgJsonHash) aktuelleHashes.diagnosegruppen = dgJsonHash;
      if (hatManifest) {
        for (const [relPfad, erwarteterHash] of Object.entries(metaHashes)) {
          aktuelleHashes[relPfad] = erwarteterHash;
        }
      }

      if (basisAbgewichen) {
        meldeStopp('diagnosegruppen', 'Quelle geändert, bitte prüfen');
      } else {
        if (dgJsonHash && !gespeicherteHashes.diagnosegruppen) {
          neueHashes.diagnosegruppen = dgJsonHash;
        }
        if (hatManifest) {
          for (const [relPfad, erwarteterHash] of Object.entries(metaHashes)) {
            if (!gespeicherteHashes[relPfad]) {
              neueHashes[relPfad] = erwarteterHash;
            }
          }
        }
      }
    }
  } else if (hatDgVerfolgt || unlesbar.has('diagnosegruppen')) {
    meldeStopp('diagnosegruppen', fehlt);
  }

  // 2. Katalog (LHB/BVB + Blanko-Basis)
  if (pfade?.katalog !== undefined || gespeicherteHashes.katalog) {
    const katPfad = quellPfad('katalog');
    if (!katPfad || !existsSync(katPfad)) {
      meldeStopp('katalog', fehlt);
      meldeStopp('blanko', fehlt);
    } else {
      const aktuell = sha256Datei(katPfad);
      if (aktuell) {
        aktuelleHashes.katalog = aktuell;
        if (!gespeicherteHashes.katalog) {
          neueHashes.katalog = aktuell;
        } else if (gespeicherteHashes.katalog !== aktuell) {
          meldeStopp('katalog', 'Quelle geändert, bitte prüfen');
          meldeStopp('blanko', 'Quelle geändert, bitte prüfen');
        }
      }
    }
  }

  // 3. ICD-10-GM-2026-Kodes (wird spezifisch mit der Blanko-Familie gehasht)
  const icdPfad = quellPfad('icd10');
  if (icdPfad && existsSync(icdPfad)) {
    const aktuell = sha256Datei(icdPfad);
    if (aktuell) {
      aktuelleHashes.icd10 = aktuell;
      if (!gespeicherteHashes.icd10) {
        if (gespeicherteHashes.katalog || hatFreigegebeneFuerFamilie(freigegeben, seitenMeta, 'blanko')) {
          meldeStopp('blanko', 'Quelle geändert, bitte prüfen');
        } else {
          neueHashes.icd10 = aktuell;
        }
      } else if (gespeicherteHashes.icd10 !== aktuell) {
        meldeStopp('blanko', 'Quelle geändert, bitte prüfen');
      }
    }
  } else if (gespeicherteHashes.icd10 || unlesbar.has('icd10')) {
    meldeStopp('blanko', fehlt);
  }

  // 4. Podologie-HPNR, Physio-HPNR, Logo-HPNR, Ergo-HPNR, § 302-Schlüssel und HeilM-RL-Maßnahmen (unabhängig voneinander)
  const modulPruefungen = [
    { familie: 'hpnr_podologie', hashSchluessel: 'hpnr_podologie', pfad: quellPfad('podologie') },
    { familie: 'hpnr_physio', hashSchluessel: 'hpnr_physio', pfad: quellPfad('physio') },
    { familie: 'hpnr_logo', hashSchluessel: 'hpnr_logo', pfad: quellPfad('logo') },
    { familie: 'hpnr_ergo', hashSchluessel: 'hpnr_ergo', pfad: quellPfad('ergo') },
    { familie: 'schluessel', hashSchluessel: 'anlage3', pfad: quellPfad('anlage3') },
    { familie: 'massnahme', hashSchluessel: 'massnahmen', pfad: quellPfad('massnahmen') },
    { familie: 'heilmrl_allgemein', hashSchluessel: 'heilmrl_allgemein', pfad: quellPfad('heilmrlAllgemein') },
    { familie: 'telemedizin', hashSchluessel: 'telemedizin', pfad: quellPfad('telemedizin') },
    { familie: 'blanko_ergo', hashSchluessel: 'blanko_ergo', pfad: quellPfad('blankoErgo') },
    { familie: 'fristen', hashSchluessel: 'fristen', pfad: quellPfad('fristen') },
    { familie: 'leistungsbeschreibung', hashSchluessel: 'leistungsbeschreibung', pfad: quellPfad('leistungsbeschreibung') },
    { familie: 'korrekturverfahren', hashSchluessel: 'korrekturverfahren', pfad: quellPfad('korrekturverfahren') },
  ];
  for (const { familie, hashSchluessel, pfad } of modulPruefungen) {
    if (
      pfad === undefined &&
      !gespeicherteHashes[hashSchluessel] &&
      !hatFreigegebeneFuerFamilie(freigegeben, seitenMeta, familie)
    ) {
      continue;
    }
    if (!pfad || !existsSync(pfad)) {
      meldeStopp(familie, fehlt);
      continue;
    }
    const aktuell = sha256Datei(pfad);
    if (!aktuell) continue;
    aktuelleHashes[hashSchluessel] = aktuell;
    if (!gespeicherteHashes[hashSchluessel]) {
      neueHashes[hashSchluessel] = aktuell;
    } else if (gespeicherteHashes[hashSchluessel] !== aktuell) {
      meldeStopp(familie, 'Quelle geändert, bitte prüfen');
    }
  }

  // Telemedizin-Seiten beziehen Positionen aus den drei Positionsmodulen.
  if (
    !gestoppteFamilien.has('telemedizin') &&
    (pfade?.telemedizin !== undefined ||
      gespeicherteHashes.telemedizin ||
      hatFreigegebeneFuerFamilie(freigegeben, seitenMeta, 'telemedizin')) &&
    ['hpnr_physio', 'hpnr_logo', 'hpnr_ergo'].some(f => gestoppteFamilien.has(f))
  ) {
    meldeStopp('telemedizin', 'Positionsquelle geändert oder fehlt, bitte prüfen');
  }

  return {
    gestoppteFamilien,
    manifestFehler,
    meldungen: [...new Set(meldungen)],
    neueHashes,
    aktuelleHashes,
  };
}

/**
 * Reine Funktion: Wählt die heute neu freizugebenden Seiten gemäß Plan, Rotation und Idempotenz.
 * Vor plan.start wird nichts freigegeben; ein zweiter Lauf am selben Tag gibt nichts Neues frei.
 */
export function waehleTagesfreigabe({ seiten, plan, freigegeben = {}, heute, gestoppteFamilien = new Set() }) {
  const rotation = Array.isArray(plan.rotation) && plan.rotation.length > 0
    ? plan.rotation
    : ['podologie', 'physio', 'ergo', 'logo'];
  const genelProTag = Number(plan.genel_pro_tag) || 0;
  const bereichProTag = Number(plan.bereich_pro_tag) || 0;
  const auffuellen = Boolean(plan.auffuellen);

  const tagIndex = tagIndexSeit(plan.start, heute);
  if (tagIndex < 0) {
    return { neu: [], tagesbereich: null, tagIndex };
  }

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

function extrahiereSeitenMeta(modell) {
  return {
    slug: modell.slug,
    url: modell.url,
    kategorie: modell.kategorie,
    familie: modell.familie,
    datenfamilie: modell.datenfamilie || null,
    prioritaet: modell.prioritaet ?? 999,
    titel: modell.titel,
    h1: modell.h1,
    abgleich_am: modell.abgleich_am || null,
    quellen: Array.isArray(modell.quellen) ? modell.quellen : [],
    ...(modell.code ? { code: modell.code } : {}),
    ...(modell.diagnosegruppen ? { diagnosegruppen: modell.diagnosegruppen } : {}),
    ...(modell.verwandt?.length ? { verwandt: modell.verwandt } : {}),
    ...(modell.ist_deprecated ? { ist_deprecated: true } : {}),
  };
}

function fallbackMetaAusSlug(slug) {
  const teile = String(slug).split('/');
  const ordner = teile[0] || 'allgemein';
  const katEintrag = Object.values(BEREICHE).find(b => b.ordner === ordner) || BEREICHE.genel;
  const datei = teile[teile.length - 1] || slug;
  const familie = datei.startsWith('diagnosegruppe-')
    ? 'diagnosegruppe'
    : datei.startsWith('langfristiger-heilmittelbedarf-')
      ? 'lhb'
      : datei.startsWith('positionsnummer-')
        ? 'hpnr'
        : datei.startsWith('schluessel-')
          ? 'schluessel'
          : datei.startsWith('massnahme-')
            ? 'massnahme'
            : datei === 'verordnung-aendern'
              ? 'vo_aenderung'
              : datei === 'nicht-verordnungsfaehige-heilmittel'
                ? 'nicht_verordnungsfaehig'
                : ordner === 'ergotherapie' && datei.startsWith('blankoverordnung')
                  ? 'blanko_ergo'
                  : datei.includes('blankoverordnung')
                    ? 'blanko'
                    : datei === 'telemedizin' || datei === 'heilmittel-telemedizin'
                      ? 'telemedizin'
                      : datei === 'fristen' || datei === 'heilmittel-fristen'
                        ? 'fristen'
                        : datei === 'leistungsbeschreibung' || datei.startsWith('leistungsbeschreibung-')
                          ? 'leistungsbeschreibung'
                          : datei === 'korrekturverfahren' || datei.startsWith('korrekturverfahren-')
                            ? 'korrekturverfahren'
                            : 'vergleich';
  return {
    slug,
    url: `/daten/${slug}.html`,
    kategorie: katEintrag.schluessel,
    familie,
    datenfamilie: null,
    prioritaet: 999,
    titel: slug,
    h1: slug,
    abgleich_am: null,
    quellen: [],
  };
}

/**
 * Löscht rekursiv nur nicht freigegebene *.html-Dateien in datenDir (daten.css, Hubs und freigegebene bleiben stehen).
 */
function bereinigeFremdeHtmlDateien(datenDir, verzeichnis, erlaubteRelPfade) {
  if (!existsSync(verzeichnis)) return;
  for (const eintrag of readdirSync(verzeichnis)) {
    const vollPfad = join(verzeichnis, eintrag);
    const st = statSync(vollPfad);
    if (st.isDirectory()) {
      bereinigeFremdeHtmlDateien(datenDir, vollPfad, erlaubteRelPfade);
    } else if (eintrag.endsWith('.html')) {
      const relPosix = relative(datenDir, vollPfad).split('\\').join('/');
      if (!erlaubteRelPfade.has(relPosix)) {
        rmSync(vollPfad);
      }
    }
  }
}

function sortiereSeitenStabil(liste) {
  return liste.slice().sort((a, b) => {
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
}

function planeDatenVerzeichnis({
  seiten,
  freigegeben,
  gestoppteFamilien,
  gespeicherteSeitenMeta,
}) {
  const aktuelleBySlug = new Map(seiten.map(s => [s.slug, s]));
  const effektiveFreigegebene = [];
  const zuSchreiben = new Set();
  const neueSeitenMeta = {};

  for (const slug of Object.keys(freigegeben)) {
    const aktuell = aktuelleBySlug.get(slug);
    const gespeichert = gespeicherteSeitenMeta[slug];
    if (!aktuell || gestoppteFamilien.has(aktuell.datenfamilie)) {
      const bewahrt = gespeichert || fallbackMetaAusSlug(slug);
      effektiveFreigegebene.push(bewahrt);
      neueSeitenMeta[slug] = bewahrt;
    } else {
      effektiveFreigegebene.push(aktuell);
      zuSchreiben.add(slug);
    }
  }

  const freigegebeneSeiten = sortiereSeitenStabil(effektiveFreigegebene).map(seite => ({ ...seite }));
  verknuepfeVerwandte(freigegebeneSeiten);
  const aktiveSeiten = freigegebeneSeiten.filter(seite => zuSchreiben.has(seite.slug));
  for (const seite of aktiveSeiten) neueSeitenMeta[seite.slug] = extrahiereSeitenMeta(seite);
  return { freigegebeneSeiten, seitenMeta: neueSeitenMeta, aktiveSeiten };
}

/**
 * Baut die freigegebenen Seiten und Hubs. HTML aus gestoppten Familien bleibt unverändert.
 */
export function baueDatenVerzeichnis({
  datenDir,
  seiten,
  freigegeben,
  gestoppteFamilien = new Set(),
  gespeicherteSeitenMeta = {},
}) {
  const plan = planeDatenVerzeichnis({ seiten, freigegeben, gestoppteFamilien, gespeicherteSeitenMeta });
  const { freigegebeneSeiten: sortierteFreigegebene, seitenMeta, aktiveSeiten } = plan;
  const erlaubteRelPfade = new Set([
    'index.html',
    ...BEREICH_REIHENFOLGE.map(key => `${BEREICHE[key].ordner}/index.html`),
    ...Object.keys(freigegeben).map(slug => `${slug}.html`),
  ]);
  mkdirSync(datenDir, { recursive: true });
  bereinigeFremdeHtmlDateien(datenDir, datenDir, erlaubteRelPfade);

  const freigegebeneMap = new Map(sortierteFreigegebene.map(s => [s.slug, s]));

  // Nur aktive (nicht gestoppte) freigegebene Einzelseiten neu schreiben
  for (const modell of aktiveSeiten) {
    const zielPfad = join(datenDir, ...modell.slug.split('/')) + '.html';
    mkdirSync(dirname(zielPfad), { recursive: true });
    writeFileSync(zielPfad, renderSeite(modell, { freigegebeneMap }), 'utf8');
  }

  // Bereichs-Hubs schreiben (listen alle freigegebenen inkl. bewahrter Seiten)
  for (const key of BEREICH_REIHENFOLGE) {
    const info = BEREICHE[key];
    const hubPfad = join(datenDir, info.ordner, 'index.html');
    mkdirSync(dirname(hubPfad), { recursive: true });
    writeFileSync(hubPfad, renderBereichsHub(key, sortierteFreigegebene), 'utf8');
  }

  // Gesamt-Hub schreiben
  writeFileSync(join(datenDir, 'index.html'), renderGesamtHub(sortierteFreigegebene), 'utf8');

  return {
    freigegebeneSeiten: sortierteFreigegebene,
    seitenMeta,
  };
}

/**
 * Erzeugt den XML-Inhalt für sitemap-daten.xml (lastmod = abgleich_am bzw. Freigabedatum).
 * Escaped alle XML-Werte und nutzt bei 0 freigegebenen Seiten stabil planStart statt heute.
 */
export function baueSitemapXml({ freigegebeneSeiten, freigegeben, heute, planStart = null }) {
  /** @type {Array<{ loc: string, lastmod: string, priority: string }>} */
  const eintraege = [];

  const sicherDatum = (kandidat, fallback) =>
    istIsoDatum(kandidat) ? kandidat : istIsoDatum(fallback) ? fallback : heute;

  const seitenEintraege = freigegebeneSeiten
    .map(s => ({
      loc: `${BASIS_URL}${s.url}`,
      lastmod: sicherDatum(s.abgleich_am, sicherDatum(freigegeben[s.slug], heute)),
      priority: s.familie === 'vergleich' || s.familie === 'blanko' ? '0.8' : '0.7',
      kategorie: s.kategorie,
    }))
    .sort((a, b) => vergleicheStabil(a.loc, b.loc));

  const leerFallback = istIsoDatum(planStart) ? planStart : heute;
  const maxDatum = (liste) => {
    const daten = liste.map(e => e.lastmod).filter(istIsoDatum).sort();
    return daten.length > 0 ? daten[daten.length - 1] : leerFallback;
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
      `  <url><loc>${escapeXml(e.loc)}</loc><lastmod>${escapeXml(e.lastmod)}</lastmod><priority>${escapeXml(e.priority)}</priority></url>`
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
  if (!istIsoDatum(heute)) {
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
  const gespeicherteSeitenMeta = { ...(zustand.seiten_meta || {}) };

  const { rohdaten, pfade: geladenePfade } = await ladeRohdaten({ rootDir, pfade });
  const hashPruefung = pruefeQuellenHashes({
    rootDir,
    rohdaten,
    pfade: geladenePfade,
    gespeicherteHashes,
    freigegeben,
    seitenMeta: gespeicherteSeitenMeta,
  });

  // LHB-Seiten verwenden auch die Zuordnung und Bezeichnungen der Diagnosegruppen.
  if (hashPruefung.gestoppteFamilien.has('diagnosegruppen') && !hashPruefung.gestoppteFamilien.has('katalog')) {
    hashPruefung.gestoppteFamilien.add('katalog');
    hashPruefung.meldungen.push('gestoppt: katalog – Diagnosegruppenquelle bitte prüfen');
  }
  const seiten = erzeugeSeitenModelle(rohdaten, { heute, gestoppteFamilien: hashPruefung.gestoppteFamilien });

  if (quellenBestaetigen) {
    const bestaetigtZustand = {
      freigegeben,
      quellen_hashes: hashPruefung.aktuelleHashes,
      ...(Object.keys(gespeicherteSeitenMeta).length > 0 ? { seiten_meta: gespeicherteSeitenMeta } : {}),
    };
    if (!dry) {
      mkdirSync(dirname(pfadFreigabe), { recursive: true });
      writeFileSync(pfadFreigabe, `${JSON.stringify(bestaetigtZustand, null, 2)}\n`, 'utf8');
    }
    const manifestMeldungen = hashPruefung.meldungen.filter(m =>
      [...hashPruefung.manifestFehler].some(fam => m.includes(`gestoppt: ${fam}`))
    );
    const lauf = {
      datum: heute,
      neu: [],
      gestoppt: manifestMeldungen,
      rest: zaehleRest(seiten, freigegeben),
      gesamt_frei: Object.keys(freigegeben).length,
    };
    const hinweis =
      manifestMeldungen.length > 0
        ? dry
          ? 'dry-run, quellen-bestaetigen (Manifest-Fehler offen)'
          : 'quellen-bestaetigt (Manifest-Fehler offen)'
        : dry
          ? 'dry-run, quellen-bestaetigen'
          : 'quellen-bestaetigt';
    return {
      lauf,
      zusammenfassung: formatiereZusammenfassung(lauf, hinweis),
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

  const bauOptionen = { seiten, freigegeben, gestoppteFamilien: hashPruefung.gestoppteFamilien, gespeicherteSeitenMeta };
  const { freigegebeneSeiten: gebauteSeiten, seitenMeta: finaleSeitenMeta } = dry
    ? planeDatenVerzeichnis(bauOptionen)
    : baueDatenVerzeichnis({ datenDir: zielDatenDir, ...bauOptionen });

  const neuerZustand = {
    freigegeben,
    quellen_hashes: hashPruefung.neueHashes,
    ...(Object.keys(finaleSeitenMeta).length > 0 ? { seiten_meta: finaleSeitenMeta } : {}),
  };

  const lauf = {
    datum: heute,
    neu: neuSeiten.map(s => `${BASIS_URL}${s.url}`),
    gestoppt: hashPruefung.meldungen,
    rest: zaehleRest(seiten, freigegeben),
    gesamt_frei: gebauteSeiten.length,
  };

  if (!dry) {
    if (!nurBauen) {
      mkdirSync(dirname(pfadFreigabe), { recursive: true });
      writeFileSync(pfadFreigabe, `${JSON.stringify(neuerZustand, null, 2)}\n`, 'utf8');
    }
    const sitemapXml = baueSitemapXml({
      freigegebeneSeiten: gebauteSeiten,
      freigegeben,
      heute,
      planStart: plan.start || null,
    });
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
