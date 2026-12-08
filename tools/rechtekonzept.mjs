#!/usr/bin/env node
// rechtekonzept.mjs — Rechtekonzept (Tabelle × Recht × Personenkreis) aus db/SCHEMA-RLS.sql erzeugen.
//
// Warum (DSGVO-Gesamtaudit 08.12.2026, B-12): Art. 5 Abs. 2 / Art. 32 DSGVO verlangen einen Nachweis, wer
// welche Tabelle lesen und schreiben darf. Eine handgeschriebene Liste veraltet mit jeder Migration; diese
// wird aus der Live-Dokumentation der Policies erzeugt. Maßgeblich bleibt db/SCHEMA-RLS.sql — die
// Einordnung des Personenkreises ist eine Heuristik über den Policy-Text und als solche gekennzeichnet.
//
// Aufruf: node tools/rechtekonzept.mjs [--rls db/SCHEMA-RLS.sql] [--out compliance/RECHTEKONZEPT.md]
// Nach jeder Schema-Aktualisierung (db/SCHEMA-RLS.sql neu) erneut ausführen.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BEFEHLE = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];

/**
 * Personenkreis einer Policy aus ihrem USING/WITH-CHECK-Text (Heuristik).
 * @param {string} text
 * @returns {string[]}
 */
export function kreisAus(text) {
  const t = text.replace(/\s+/g, ' ');
  const k = new Set();
  if (/^\s*\(?\s*true\s*\)?\s*$/i.test(t.replace(/USING|WITH CHECK/gi, '').trim())) k.add('alle der Rolle');
  if (/auth\.uid\(\)( AS uid\))?\)? = owner_id|owner_id = \(?\s*(SELECT )?auth\.uid\(\)/i.test(t)) k.add('Inhaber:in');
  if (/FROM profiles/i.test(t) && /owner_id/i.test(t)) k.add('Team derselben Praxis');
  if (/abrechnungszugriff_erlaubt|modul|has_module|hat_modul/i.test(t)) k.add('nur mit Modulrecht');
  if (/business_id/i.test(t) && /assign|zuordnung|employee_business/i.test(t)) k.add('Standortzuordnung');
  if (/role\)? = 'owner'|role = 'owner'::text/i.test(t)) k.add('nur Inhaber-Rolle');
  if (/= id\b|id = auth\.uid\(\)|auth\.uid\(\) = id/i.test(t) && !k.size) k.add('eigene Zeile');
  if (/service_role/i.test(t)) k.add('Server');
  if (!k.size) k.add('Sonderregel');
  return [...k];
}

/**
 * @param {string} rls  Inhalt von db/SCHEMA-RLS.sql
 */
export function parse(rls) {
  /** @type {Map<string, {rls:boolean, policies:Array<{name:string, befehl:string, rollen:string, kreis:string[]}>, sperren:string[]}>} */
  const tab = new Map();
  const t = (name) => {
    if (!tab.has(name)) tab.set(name, { rls: false, policies: [], sperren: [] });
    return tab.get(name);
  };
  for (const m of rls.matchAll(/^ALTER TABLE (?:ONLY )?public\.("?[\w]+"?) ENABLE ROW LEVEL SECURITY;/gm)) t(m[1].replace(/"/g, '')).rls = true;
  const bloecke = rls.split(/\n(?=CREATE POLICY )/);
  for (const b of bloecke) {
    const kopf = b.match(/^CREATE POLICY ("[^"]+"|\S+) ON public\.("?[\w]+"?)\n\s+AS \w+\n\s+FOR (\w+)\n\s+TO ([^\n]+)/);
    if (!kopf) continue;
    const ende = b.indexOf(';\n');
    const rumpf = b.slice(0, ende < 0 ? undefined : ende);
    t(kopf[2].replace(/"/g, '')).policies.push({
      name: kopf[1].replace(/"/g, ''), befehl: kopf[3].toUpperCase(), rollen: kopf[4].trim(), kreis: kreisAus(rumpf.split(/\n\s+TO [^\n]+/)[1] || ''),
    });
  }
  for (const m of rls.matchAll(/^CREATE TRIGGER (\S+) BEFORE ([A-Z ]+?) ON (\S+) /gm)) {
    const name = m[1];
    if (/schutz|sperre|kein_delete|unveraenderlich|festschreibung|no_truncate|guard|loeschschutz/i.test(name) && /DELETE|UPDATE|TRUNCATE/.test(m[2])) {
      t(m[3].replace(/^public\./, '')).sperren.push(`${name} (${m[2].trim().toLowerCase()})`);
    }
  }
  return tab;
}

/**
 * @param {ReturnType<typeof parse>} tab
 * @param {string} stand
 */
export function markdown(tab, stand) {
  const zeilen = [];
  zeilen.push('# Rechtekonzept — Tabelle × Recht × Personenkreis (erzeugt)', '');
  zeilen.push(`**Erzeugt aus** \`db/SCHEMA-RLS.sql\` (${stand}) mit \`node tools/rechtekonzept.mjs\`. **Nicht von Hand bearbeiten.**`);
  zeilen.push('Quelle: DSGVO-Gesamtaudit B-12 (Art. 5 Abs. 2, Art. 32 DSGVO). Maßgeblich ist `db/SCHEMA-RLS.sql`; die Spalte');
  zeilen.push('„Kreis“ ist eine **Heuristik** über den Policy-Text (Inhaber:in = `auth.uid() = owner_id`; Team = Abgleich über');
  zeilen.push('`profiles.owner_id`; „Sonderregel“ = im Dump nachlesen). Server (`service_role`) umgeht RLS; dort prüft der Code.');
  zeilen.push('Policies wirken nur für Browser-Rollen (`authenticated`, `anon`). „—“ = keine Policy → für Browser-Rollen gesperrt,');
  zeilen.push('sofern RLS an ist. Trigger-Sperren schränken zusätzlich ein, unabhängig von der Policy.', '');
  zeilen.push('| Tabelle | RLS | SELECT | INSERT | UPDATE | DELETE | Trigger-Sperren |', '|---|---|---|---|---|---|---|');
  const zelle = (pol, befehl) => {
    const p = pol.filter((x) => x.befehl === befehl || x.befehl === 'ALL');
    if (!p.length) return '—';
    return p.map((x) => `${x.kreis.join(' / ')} (\`${x.name}\`${/authenticated|anon|public/i.test(x.rollen) && !/^authenticated$/i.test(x.rollen) ? `, ${x.rollen}` : ''})`).join('<br>');
  };
  for (const [name, v] of [...tab.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    zeilen.push(`| \`${name}\` | ${v.rls ? 'an' : '**aus**'} | ${BEFEHLE.map((b) => zelle(v.policies, b)).join(' | ')} | ${v.sperren.join('<br>') || '—'} |`);
  }
  zeilen.push('', `Tabellen: ${tab.size} · Policies: ${[...tab.values()].reduce((s, v) => s + v.policies.length, 0)}`, '');
  return zeilen.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  const rlsPfad = arg('--rls', 'db/SCHEMA-RLS.sql');
  const out = arg('--out', 'compliance/RECHTEKONZEPT.md');
  const rls = readFileSync(rlsPfad, 'utf8');
  const stand = (rls.match(/LAST MIGRATION:\s*([^\n]+)/i) || ['', 'unbekannt'])[1];
  writeFileSync(out, markdown(parse(rls), stand.trim().slice(0, 80)));
  console.log(`[rechtekonzept] ${out} geschrieben`);
}
