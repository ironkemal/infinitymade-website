// Brücken-Tor: gebaut, aber von nirgends erreichbar? (Kemal, 31.12.2026)
//   1. Datei in module/ oder api-backend/, die keine Produktivdatei einbindet
//   2. Export in module/, den niemand benutzt
//   3. HTTP-Route im Backend, deren Pfad sonst nirgends vorkommt (kein Knopf, kein Aufrufer)
// Bekanntes steht mit Grund in tools/.bruecken-bekannt.json. Neues ohne Grund stoppt den Commit.
// Grund „OFFEN: …“ = echte Lücke, wird bei jedem Lauf gezählt. Grenze: Das Tor sieht nur Code ohne Aufrufer. Ob ein Mensch
// den Weg findet und das Ergebnis ankommt, prüft canli-test/AKIS-KURALLARI.md.
//   node tools/check-bruecken.mjs            prüfen
//   node tools/check-bruecken.mjs --alle     auch Bekanntes zeigen
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const TEST = /\.test\.|(^|\/)(tests?|fixtures)\/|^tools\/|^canli-test\//;
const FREMD = /^(archive|vendor|funktionen|marketing|Claude outputs)\//;

/** @param {Map<string, string>} dateien Pfad → Inhalt, ohne Tests @returns {string[]} */
export function findeLose(dateien) {
  /** @type {Map<string, number>} Wort → Zahl der Dateien */ const inDateien = new Map();
  /** @type {Map<string, Map<string, number>>} */ const jeDatei = new Map();
  for (const [f, t] of dateien) {
    const m = new Map();
    for (const w of t.match(/[A-Za-z_$][\w$]*/g) || []) m.set(w, (m.get(w) || 0) + 1);
    jeDatei.set(f, m);
    for (const w of m.keys()) inDateien.set(w, (inDateien.get(w) || 0) + 1);
  }
  /** @type {Map<string, Set<string>>} Dateiname → Dateien, die ihn nennen */ const genannt = new Map();
  for (const [f, t] of dateien) for (const n of t.match(/[\w.-]+\.(?:mjs|cjs|js)\b/g) || []) (genannt.get(n) || genannt.set(n, new Set()).get(n))?.add(f);
  /** @type {Map<string, Set<string>>} Pfadstück → Dateien */ const stuecke = new Map();
  for (const [f, t] of dateien) for (const s of [...(t.match(/\/[a-z][\w-]*/g) || []), ...[...t.matchAll(/['"`]([a-z]+(?:-[a-z]+)+)['"`]/g)].map((x) => `/${x[1]}`)]) (stuecke.get(s) || stuecke.set(s, new Set()).get(s))?.add(f);

  const lose = [];
  for (const [f, t] of dateien) {
    if (/^(module|api-backend\/(lib|routes|billing|ai|dsgvo|middleware))\/.*\.js$/.test(f)
      && ![...(genannt.get(basename(f)) || [])].some((g) => g !== f)) { lose.push(`datei ${f}`); continue; }
    if (f.startsWith('module/')) for (const [, e] of t.matchAll(/^export (?:async )?(?:function\*?|const|let|class) ([\w$]+)/gm)) {
      if ((jeDatei.get(f)?.get(e) || 0) === 1 && inDateien.get(e) === 1) lose.push(`export ${f} ${e}`);
    }
    if (f.startsWith('api-backend/')) for (const [, methode, pfad] of t.matchAll(/\b(?:router|app)\.(get|post|put|patch|delete)\(\s*['"`](\/[^'"`]*)['"`]/g)) {
      const fest = (pfad.match(/\/[a-z][\w-]*/g) || []);
      if (fest.length && fest.some((s) => ![...(stuecke.get(s) || [])].some((g) => g !== f))) lose.push(`route ${f} ${methode.toUpperCase()} ${pfad}`);
    }
  }
  return lose.sort();
}

/** @param {string[]} lose @param {Record<string, string>} bekannt */
export function vergleiche(lose, bekannt) {
  return { neu: lose.filter((l) => !bekannt[l]), erledigt: Object.keys(bekannt).filter((b) => !lose.includes(b)) };
}

export function liesDepot() {
  const pfade = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0')
    .filter((f) => /\.(m?js|cjs|html|sh|py|yml|json|ts)$/.test(f) && !TEST.test(f) && !FREMD.test(f) && !/package-lock|\.d\.ts$|^db\/|jsconfig/.test(f));
  const m = new Map();
  for (const f of pfade) { try { m.set(f, readFileSync(f, 'utf8')); } catch { /* gelöscht, noch im Index */ } }
  return m;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const bekannt = JSON.parse(readFileSync('tools/.bruecken-bekannt.json', 'utf8'));
  const lose = findeLose(liesDepot());
  const { neu, erledigt } = vergleiche(lose, bekannt);
  if (process.argv.includes('--alle')) for (const l of lose) console.log(l, '—', bekannt[l] || 'NEU');
  for (const e of erledigt) console.log(`check-bruecken: „${e}“ ist angebunden oder weg, bitte aus tools/.bruecken-bekannt.json streichen.`);
  if (neu.length) {
    console.error(`check-bruecken: ${neu.length} Teil(e) gebaut, aber von nirgends erreichbar:`);
    for (const n of neu) console.error('  ✗ ' + n);
    console.error('Anbinden (Knopf, Menü, Aufrufer), entfernen oder mit Grund in tools/.bruecken-bekannt.json eintragen.');
    process.exit(1);
  }
  const offen = lose.filter((l) => bekannt[l].startsWith('OFFEN'));
  console.log(`check-bruecken: ok (${lose.length} bekannte Ausnahmen, davon ${offen.length} offene Lücken)`);
}
