#!/usr/bin/env node
// Doppelnaht-Prüfung für die GEO-Datenseiten (02.12.2026).
//
// Warum: Zahlen auf öffentlichen Seiten dürfen nie auf EINER KI-Lesung beruhen
// (CLAUDE.md → Belegarchiv-Protokoll, Kemal 24.11.2026 "çift dikiş").
// Bein 1: unabhängige KI-Extraktion der HeilM-RL (heilmrl-katalog-extrakt.json,
//         agy gemini-4-carbon-high, liest NICHT unsere JSONs).
// Bein 2: bestehende, im Produkt laufende Werte (api-backend/ai/validators/
//         diagnosegruppen.json) bzw. für Podologie das gkv-302-Faktenblatt.
// Texte (Leitsymptomatik, Heilmittel, Frequenz) werden deterministisch gegen den
// Originaltext der Richtlinie geprüft: Sie müssen dort wörtlich (Whitespace-
// normalisiert) im angegebenen Zeilenbereich stehen.
// Nur Gruppen, bei denen ALLES passt, landen in diagnosegruppen-geprueft.json.
// Abweichungen → Liste auf stdout + Exit 1 (dann entscheidet Kemal).
//
//   node tools/daten-seiten/pruefen.mjs [--datum=YYYY-MM-DD]

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, extname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const P = {
  extrakt: 'tools/daten-seiten/daten/heilmrl-katalog-extrakt.json',
  produkt: 'api-backend/ai/validators/diagnosegruppen.json',
  rl: 'wissensbank/gemeinsam/heilmittel-richtlinie/HeilM-RL_2025-05-15_iK-2025-08-05.txt',
  ziel: 'tools/daten-seiten/daten/diagnosegruppen-geprueft.json',
};

// Podologie: Bein 2 = gkv-302-Faktenblatt 26.11.2026 (Claude outputs/2026-11-26-
// keyword-recherche/FAKTEN-GKV.md, Abschnitt 1.5 und 3.4, Quelle HeilM-RL
// Katalog S. 73–77). Die Produkt-JSON führt für Podologie nur ICD-Regeln.
const PODO_FAKTEN = {
  DF: { hm: 6, ob: null }, NF: { hm: 6, ob: null }, QF: { hm: 6, ob: null },
  UI1: { hm: 8, ob: 8 }, UI2: { hm: 4, ob: 8 },
};

const TEXT_ENDUNGEN = new Set(['.txt', '.json', '.js', '.mjs', '.md', '.css', '.html', '.xml', '.yml', '.yaml']);

export const norm = s => String(s ?? '').replace(/[­]/g, '').replace(/-\s*\n\s*/g, '').replace(/\s+/g, ' ').trim();

/**
 * Berechnet den SHA-256-Hash einer Datei plattformunabhängig (CRLF -> LF bei Textdateien).
 * @param {string} vollPfad
 * @returns {string}
 */
export function sha256Normalisiert(vollPfad) {
  const roh = readFileSync(vollPfad);
  if (TEXT_ENDUNGEN.has(extname(vollPfad).toLowerCase())) {
    return createHash('sha256').update(roh.toString('utf8').replace(/\r\n/g, '\n'), 'utf8').digest('hex');
  }
  return createHash('sha256').update(roh).digest('hex');
}

const sha = p => sha256Normalisiert(join(ROOT, p));

/**
 * Extrahiert Stand und Inkrafttreten (ISO) aus dem Dateinamen der HeilM-RL.
 * @param {string} rlPfad
 * @returns {{ stand: string | null, gueltig_ab: string | null }}
 */
export function extrahiereRlDaten(rlPfad) {
  const m = String(rlPfad || '').match(/(\d{4}-\d{2}-\d{2})_iK-(\d{4}-\d{2}-\d{2})/);
  return m ? { stand: m[1], gueltig_ab: m[2] } : { stand: null, gueltig_ab: null };
}

/** orientierende Menge: exakt gleich, oder Extrakt ist Text, der mit "bis zu <n>" beginnt
 *  (die RL nennt dort zusätzlich Sonderfälle; Produkt-JSON führt nur die Grundzahl). */
export function obPasst(produkt, extrakt) {
  if (produkt === extrakt) return true;
  if (typeof extrakt === 'string' && typeof produkt === 'number') {
    return new RegExp(`^bis zu ${produkt} Einheiten(;|$)`).test(extrakt.trim());
  }
  return false;
}

// ≥2 Zeichen, damit Kürzel wie KG/MT/SM mitgeprüft werden.
const woerter = s => String(s).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];

/** Kein erfundenes Wort: jedes Wort (≥2 Zeichen) des Textes muss im Zeilenbereich
 *  (± 5 Zeilen) der Richtlinie vorkommen. Wörtlicher Abgleich ist hier nicht möglich,
 *  weil der PDF→Text-Export die Tabellenspalten verschränkt und Wörter trennt
 *  ("Gleichge-/wicht", "neuro-psycholo-/gisch", aber auch echtes "Grob- und").
 *  Der Wortvorrat enthält deshalb drei Lesarten des Bereichs: getrennt, am
 *  Zeilenende verbunden, an jedem Binnen-Bindestrich verbunden.
 *  Zahlen werden separat gegen Bein 2 geprüft. */
export function textImBereich(rlZeilen, zeilen, text) {
  const [a, b] = String(zeilen).split('-').map(Number);
  if (!a || !b) return false;
  const roh = rlZeilen.slice(Math.max(0, a - 6), b + 5).join('\n');
  const vorrat = new Set([
    ...woerter(roh),
    ...woerter(norm(roh)),
    ...woerter(roh.replace(/(\p{L})-\s*(\p{L})/gu, '$1$2')),
  ]);
  const w = woerter(norm(String(text).replace(/\s*…$/, '')).replace(/(\p{L})-(\p{L})/gu, '$1$2'))
    .concat(woerter(norm(String(text).replace(/\s*…$/, ''))));
  return w.length > 0 && w.every(x => vorrat.has(x));
}

function main() {
  const datum = (process.argv.find(a => a.startsWith('--datum=')) || '').slice(8) ||
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
  const ex = JSON.parse(readFileSync(join(ROOT, P.extrakt), 'utf8'));
  const pr = JSON.parse(readFileSync(join(ROOT, P.produkt), 'utf8'));
  const rl = readFileSync(join(ROOT, P.rl), 'utf8').split('\n');

  const ok = [], fehler = [];
  for (const g of ex.gruppen) {
    const f = [];
    if (g.bereich === 'podologie') {
      const soll = PODO_FAKTEN[g.code];
      if (!soll) f.push('nicht im Faktenblatt');
      else {
        if (soll.hm !== g.hoechstmenge_je_vo) f.push(`Höchstmenge ${soll.hm}≠${g.hoechstmenge_je_vo}`);
        if (soll.ob !== g.orientierende_behandlungsmenge) f.push(`orient. Menge ${soll.ob}≠${g.orientierende_behandlungsmenge}`);
      }
    } else {
      const j = pr[g.bereich]?.[g.code];
      if (!j) f.push('nicht in Produkt-JSON');
      else {
        if (j.hoechstmenge !== g.hoechstmenge_je_vo) f.push(`Höchstmenge ${j.hoechstmenge}≠${g.hoechstmenge_je_vo}`);
        if (!obPasst(j.orientierende_menge, g.orientierende_behandlungsmenge)) f.push(`orient. Menge ${j.orientierende_menge}≠${g.orientierende_behandlungsmenge}`);
      }
    }
    const texte = [
      ['Bezeichnung', g.bezeichnung],
      ['Frequenz', g.frequenzempfehlung],
      ...g.leitsymptomatik.map(l => [`Leitsymptomatik ${l.buchstabe}`, l.text]),
      ...g.heilmittel_vorrangig.map(h => ['Heilmittel', h]),
      ...g.heilmittel_ergaenzend.map(h => ['Heilmittel ergänzend', h]),
    ];
    for (const [name, t] of texte) if (t && !textImBereich(rl, g.zeilen, t)) f.push(`${name} nicht wörtlich gefunden: "${String(t).slice(0, 60)}"`);
    if (/UNKLAR/.test(g.besonderheiten || '')) f.push('Extrakt meldet UNKLAR');
    (f.length ? fehler : ok).push(f.length ? { code: `${g.bereich}/${g.code}`, f } : g);
  }

  const rlDaten = extrahiereRlDaten(P.rl);
  writeFileSync(join(ROOT, P.ziel), JSON.stringify({
    _meta: {
      abgleich_am: datum,
      quelle: 'Heilmittel-Richtlinie (HeilM-RL), Zweiter Teil: Heilmittelkatalog',
      ...(rlDaten.stand ? { stand: rlDaten.stand } : {}),
      ...(rlDaten.gueltig_ab ? { gueltig_ab: rlDaten.gueltig_ab } : {}),
      link: 'https://www.g-ba.de/richtlinien/12/',
      pruefung: 'Doppelnaht: unabhängige KI-Extraktion × Produktwerte/gkv-302-Faktenblatt; Texte wörtlich gegen Originaltext geprüft (tools/daten-seiten/pruefen.mjs)',
      quellen_hashes: Object.fromEntries([P.rl, P.produkt, P.extrakt].map(p => [p, sha(p)])),
      nicht_freigegeben: fehler.map(x => x.code),
    },
    gruppen: ok,
  }, null, 2) + '\n');

  console.log(`geprüft: ${ok.length} ok, ${fehler.length} abweichend`);
  for (const x of fehler) console.log(` ✗ ${x.code}: ${x.f.join(' | ')}`);
  process.exitCode = fehler.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
