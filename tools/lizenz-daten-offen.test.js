// Gate "Daten nie gesperrt" (O-33 Punkt 6): Lizenzmodus (nur_lesen/ohne_neue) darf Lesen und Export nie berühren.
// Statisch: nur eine feste Liste von Dateien darf den Lizenzmodus kennen; keine Daten-/Export-/Rechnungsroute dabei;
// in SQL darf box_lizenz_status nur in den drei Grenz-Triggern (INSERT/UPDATE auf profiles/businesses/Behandlungsträger) stehen,
// nie in Policies, Views oder SELECT-Pfaden.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const W = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const lies = (p) => fs.readFileSync(path.join(W, p), 'utf8');
function dateien(dir, ext, out = []) {
  for (const e of fs.readdirSync(path.join(W, dir), { withFileTypes: true })) {
    if (e.name === 'node_modules') continue;
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) dateien(rel, ext, out); else if (ext.some((x) => e.name.endsWith(x)) && !e.name.endsWith('.test.js')) out.push(rel);
  }
  return out;
}
const ERLAUBT_JS = new Set([
  'api-backend/server.js', 'api-backend/merkez-istemci/lizenz.js', 'api-backend/merkez-istemci/lizenz-schluessel.js',
  'api-backend/lib/entitlements.js', 'api-backend/routes/entitlements.js', 'api-backend/routes/lizenz.js',
  'api-backend/routes/mitarbeiter-zugang.js', 'module/entitlements.js', 'module/paket-abo.js',
  // 0176: schreibt nur Uhr-Stand und Vertretungs-/Azubi-Zähler im stündlichen Lauf, kein Lese-/Exportpfad.
  'api-backend/merkez-istemci/lizenz-zaehler.js',
  // 0189 (Konsey 21.12.2026): HTTP-Schreibtor für Lesemodus; GET/HEAD/OPTIONS bleiben immer offen.
  'api-backend/lib/nur-lesen.js',
]);

// 0176 + 0189 (Konsey 21.12.2026): Funktionen ohne Trigger, die box_lizenz_status lesen dürfen.
// Standard: nur service_role (clientOk: false), Uhr/Zähler lesen nie den Modus (modus: false).
// 0189: mandant_schreibbar (Write-Trigger + Storage-RESTRICTIVE) und services_oeffentlich_buchbar
// (nur Boolean für öffentliche Online-Buchung) dürfen von Clients ausgeführt werden.
const ERLAUBT_SQL = new Map([
  ['public.lizenz_jetzt', { modus: false, clientOk: false }],
  ['public.behandler_zahl', { modus: false, clientOk: false }],
  ['public.azubi_setzen', { modus: false, clientOk: false }],
  ['public.vertretung_aktivieren', { modus: true, clientOk: false }],
  ['public.mandant_schreibbar', { modus: true, clientOk: true }],
  ['public.services_oeffentlich_buchbar', { modus: true, clientOk: true }],
]);

test('Lizenzmodus ist nur in der festen Dateiliste bekannt (keine Export-/Daten-/Rechnungsroute)', () => {
  const treffer = dateien('api-backend', ['.js', '.mjs']).concat(dateien('module', ['.js']), ['dashboard.js'])
    .filter((p) => /box_lizenz_status|LIZENZ_GESPERRT|['"`]nur_lesen['"`]|lizenzZustand/.test(lies(p)));
  const fremd = treffer.filter((p) => !ERLAUBT_JS.has(p.split(path.sep).join('/')));
  assert.deepEqual(fremd, [], 'Diese Dateien kennen den Lizenzmodus, ohne auf der Liste zu stehen: ' + fremd.join(', '));
});

test('mitarbeiter-zugang: Modus nur in Anlegen-/Reaktivieren-Pfaden, nie in GET-Routen', () => {
  const s = lies('api-backend/routes/mitarbeiter-zugang.js');
  for (const m of s.matchAll(/router\.get\([^]*?\n\}\);/g)) {
    assert.ok(!/nur_lesen|ohne_neue|box_lizenz_status|LIZENZ_GESPERRT/.test(m[0]), 'GET-Route kennt Lizenzmodus');
  }
});

test('SQL: box_lizenz_status nur in Trigger-Funktionen, nie in Policy/View/SELECT-Pfaden', () => {
  const dir = 'api-backend/db/migrations';
  for (const f of fs.readdirSync(path.join(W, dir)).filter((n) => n.endsWith('.sql'))) {
    const s = lies(path.join(dir, f));
    if (!s.includes('box_lizenz_status')) continue;
    assert.ok(!/CREATE\s+POLICY[^;]*box_lizenz_status/i.test(s), f + ': Policy bezieht Lizenzstatus ein');
    assert.ok(!/CREATE\s+(OR REPLACE\s+)?VIEW[^;]*box_lizenz_status/i.test(s), f + ': View bezieht Lizenzstatus ein');
    // jede Funktion, die die Tabelle liest, muss ein Trigger sein (RETURNS trigger)
    for (const fn of s.matchAll(/CREATE OR REPLACE FUNCTION\s+([\w.]+)\([^]*?\$function\$([^]*?)\$function\$/g)) {
      if (!fn[2].includes('box_lizenz_status') && !/lizenz_jetzt\(\)/.test(fn[2])) continue;
      if (/RETURNS\s+trigger/i.test(fn[0]) || fn[1] === 'public.lizenz_jetzt' && !fn[2].includes('box_lizenz_status')) continue;
      assert.ok(ERLAUBT_SQL.has(fn[1]), `${f}: ${fn[1]} liest den Lizenzstatus, ist aber kein Trigger`);
      const regel = ERLAUBT_SQL.get(fn[1]);
      if (!regel.modus) assert.ok(!/modus|nur_lesen|ohne_neue/.test(fn[2]), `${f}: ${fn[1]} liest den Lizenzmodus`);
      const name = fn[1].replace('.', '\\.');
      assert.match(s, new RegExp(`REVOKE ALL ON FUNCTION ${name}\\([^)]*\\) FROM [^;]*authenticated`), `${f}: ${fn[1]} nicht für Clients gesperrt`);
      if (!regel.clientOk) {
        assert.ok(!new RegExp(`GRANT (EXECUTE|ALL)( PRIVILEGES)? ON FUNCTION ${name}\\([^)]*\\) TO [^;]*(anon|authenticated)`).test(s), `${f}: ${fn[1]} für Clients freigegeben`);
      }
    }
  }
});

test('SQL: Lizenz-Trigger feuern nur auf INSERT/UPDATE, nie auf SELECT/DELETE', () => {
  for (const f of ['0147_behandler_grenze.sql', '0149_standort_grenze.sql', '0150_behandelt_von_trennung.sql']) {
    const s = lies('api-backend/db/migrations/' + f);
    for (const t of s.matchAll(/CREATE TRIGGER[^;]*;/g)) {
      assert.match(t[0], /BEFORE\s+(INSERT|UPDATE)/i, f);
      assert.ok(!/\bDELETE\b/i.test(t[0]), f + ': Trigger auf DELETE (Löschen/Export-Aufräumen darf nie blockieren)');
    }
  }
});
