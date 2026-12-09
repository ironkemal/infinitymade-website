#!/usr/bin/env node
// Nur-Lesen gekündigter Praxen (0170): Jede public-Tabelle, die angemeldete Konten per permissiver
// Policy beschreiben können (INSERT/UPDATE/DELETE/ALL für authenticated oder PUBLIC), braucht den
// Statement-Trigger nur_lesen_sperre. Sonst könnte eine gekündigte Praxis dort weiter schreiben.
//
// Quellen (onprem O-272, Auflage 5):
//  - db/SCHEMA-RLS.sql: SaaS-Stand bis "LAST MIGRATION"
//  - api-backend/db/migrations/*.sql: neuere Migrationen (für alle Tabellen) und reine Box-Tabellen
//    (in keiner SCHEMA.sql-Definition) über die ganze Kette
// Abgedeckt gilt eine Tabelle, wenn eine Migration sie in `nur_lesen_tabellen text[] := ARRAY[...]`
// nennt, per `CREATE TRIGGER nur_lesen_sperre ... ON public.x` anlegt, oder der Abzug den Trigger zeigt.
//
// Aufruf: node tools/check-nur-lesen-trigger.mjs            → Prüfung (Exit 1 bei Lücke)
//         node tools/check-nur-lesen-trigger.mjs --liste    → benötigte Tabellen ausgeben
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const AUSNAHMEN = Object.freeze({
  profiles: 'Reaktivieren setzt deletion_consent_at (dashboard.js openStripePortal)',
  user_preferences: 'Ansichts-/Standortwechsel beim Lesen (saveUserPref, switchBusiness)',
  email_logs: 'Zuordnung beim Öffnen des Mail-Tabs (dashboard.js), kein Fachinhalt',
});

const SCHREIBEND = new Set(['INSERT', 'UPDATE', 'DELETE', 'ALL']);

/** @param {string} name */
const ohneAnf = (name) => name.replace(/^"|"$/g, '').replace(/^public\./, '').replace(/^"|"$/g, '');

/**
 * @param {string} roles  z. B. 'authenticated' | 'PUBLIC' | 'anon, authenticated'
 */
function trifftAngemeldete(roles) {
  return roles.split(',').map((r) => r.trim().toLowerCase()).some((r) => r === 'authenticated' || r === 'public');
}

/**
 * Policies aus einem SQL-Text in eine Map übernehmen (CREATE und DROP in Reihenfolge).
 * @param {string} sql
 * @param {Map<string, Map<string, { schreibt: boolean }>>} karte  tabelle → policy → Merkmale
 * @param {(tabelle: string) => boolean} filter
 */
export function wendePoliciesAn(sql, karte, filter = () => true) {
  const ohneKommentar = sql.replace(/--[^\n]*/g, '');
  const re = /\b(CREATE|DROP)\s+POLICY\s+(IF\s+EXISTS\s+)?("[^"]+"|[^\s";]+)\s+ON\s+((?:"?[\w$]+"?\.)?(?:"[^"]+"|[^\s;."]+))([^;]*);/gi;
  for (const m of ohneKommentar.matchAll(re)) {
    if (/^"?(?!public\b)[\w$]+"?\./.test(m[4])) continue;   // nur Schema public (storage.objects u. a. eigene Regel)
    const tabelle = ohneAnf(m[4]);
    if (!filter(tabelle)) continue;
    const name = ohneAnf(m[3]);
    if (!karte.has(tabelle)) karte.set(tabelle, new Map());
    const pol = /** @type {Map<string, { schreibt: boolean }>} */ (karte.get(tabelle));
    if (m[1].toUpperCase() === 'DROP') { pol.delete(name); continue; }
    const rest = m[5];
    const restriktiv = /\bAS\s+RESTRICTIVE\b/i.test(rest);
    const cmd = (/\bFOR\s+(ALL|SELECT|INSERT|UPDATE|DELETE)\b/i.exec(rest)?.[1] || 'ALL').toUpperCase();
    const roles = /\bTO\s+([\w\s,"]+?)(?:\s+USING\b|\s+WITH\s+CHECK\b|$)/i.exec(rest)?.[1] || 'PUBLIC';
    pol.set(name, { schreibt: !restriktiv && SCHREIBEND.has(cmd) && trifftAngemeldete(roles) });
  }
}

/**
 * @param {{ schemaRls: string, schemaSql: string, migrationen: Array<{ name: string, sql: string }> }} q
 */
export function pruefe({ schemaRls, schemaSql, migrationen }) {
  const stand = /LAST MIGRATION:\s+\d+\s+(\d{4})_/.exec(schemaRls)?.[1] || '0000';
  const saasTabellen = new Set([...schemaSql.matchAll(/^CREATE TABLE public\.("?[\w$]+"?)\s*\(/gm)].map((m) => ohneAnf(m[1])));

  /** @type {Map<string, Map<string, { schreibt: boolean }>>} */
  const karte = new Map();
  wendePoliciesAn(schemaRls, karte);
  const abgedeckt = new Set([...schemaRls.matchAll(/^CREATE TRIGGER nur_lesen_sperre\b[^\n]*\bON\s+((?:public\.)?(?:"[^"]+"|[^\s"]+))/gm)].map((m) => ohneAnf(m[1])));

  for (const { name, sql } of [...migrationen].sort((a, b) => a.name.localeCompare(b.name))) {
    const nr = name.slice(0, 4);
    const nachAbzug = nr > stand;
    wendePoliciesAn(sql, karte, (t) => nachAbzug || !saasTabellen.has(t));
    for (const m of sql.matchAll(/nur_lesen_tabellen\s+text\[\]\s*:=\s*ARRAY\[([^\]]*)\]/gi)) {
      for (const t of m[1].matchAll(/'([^']+)'/g)) abgedeckt.add(t[1]);
    }
    for (const m of sql.matchAll(/CREATE\s+TRIGGER\s+nur_lesen_sperre\b[^;]*?\bON\s+((?:public\.)?(?:"[^"]+"|[^\s"%;]+))/gi)) abgedeckt.add(ohneAnf(m[1]));
  }

  const benoetigt = [...karte.entries()]
    .filter(([t, pol]) => !(t in AUSNAHMEN) && [...pol.values()].some((p) => p.schreibt))
    .map(([t]) => t)
    .sort();
  const fehlend = benoetigt.filter((t) => !abgedeckt.has(t));
  return { stand, benoetigt, fehlend };
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const dir = join(root, 'api-backend/db/migrations');
  const migrationen = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
  const r = pruefe({
    schemaRls: readFileSync(join(root, 'db/SCHEMA-RLS.sql'), 'utf8'),
    schemaSql: readFileSync(join(root, 'db/SCHEMA.sql'), 'utf8'),
    migrationen,
  });
  if (process.argv.includes('--liste')) {
    console.log(r.benoetigt.map((t) => `'${t}'`).join(', '));
    console.log(`(${r.benoetigt.length} Tabellen, Abzug-Stand ${r.stand})`);
    return;
  }
  if (r.fehlend.length) {
    console.error(`check-nur-lesen-trigger: ${r.fehlend.length} beschreibbare Tabelle(n) ohne nur_lesen_sperre: ${r.fehlend.join(', ')}`);
    console.error('  → in einer neuen Migration in nur_lesen_tabellen aufnehmen (siehe 0170) oder begründet in AUSNAHMEN eintragen.');
    process.exit(1);
  }
  console.log(`check-nur-lesen-trigger: ok (${r.benoetigt.length} Tabellen abgedeckt)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
