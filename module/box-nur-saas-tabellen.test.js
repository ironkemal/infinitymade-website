// onprem O-290 (19.12.2026): Die Box hat bewusst keine Tabellen aus NUR_SAAS
// (0000_baseline.sql Kopf). Testbox schnee-strand-29 zeigte: Menü „Zuweiser“ rief
// b2b_contacts ab → 404 PGRST205. Dieser Wächter hält fest, dass jeder Lesezugriff
// des Frontends auf eine solche Tabelle in der Box gar nicht erst losläuft.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { NUR_SAAS } from '../api-backend/dsgvo/klassifikation.js';

const wurzel = new URL('../', import.meta.url);
const dashboard = readFileSync(new URL('dashboard.js', wurzel), 'utf8');

/** Frontend-Dateien: dashboard.js + module/*.js (ohne Tests). */
function frontendDateien() {
  const module = readdirSync(new URL('module/', wurzel))
    .filter((n) => n.endsWith('.js') && !n.endsWith('.test.js'))
    .map((n) => `module/${n}`);
  return ['dashboard.js', ...module];
}

/**
 * Bekannte Stellen: Datei → Tabelle → Anzahl. Jede ist in der Box abgesichert
 * (Begründung je Zeile). Eine neue Stelle lässt den Test rot werden: dann in der
 * Box abfangen (IST_KUTU) und hier mit Grund eintragen.
 */
const BEKANNT = {
  'dashboard.js': {
    // loadB2B (bricht in der Box ab), Löschen/Speichern nur aus dem Zuweiser-Panel,
    // das in der Box nicht im Menü steht und ohne Zeilen bleibt.
    b2b_contacts: 4,
    // loadPatientDetailMails: beide Lesungen mit IST_KUTU umgangen; das Nachtragen
    // läuft nur, wenn Zeilen gelesen wurden.
    email_logs: 3,
  },
};

test('kein neuer Frontend-Zugriff auf Tabellen, die der Box fehlen (NUR_SAAS)', () => {
  /** @type {Record<string, Record<string, number>>} */
  const gefunden = {};
  for (const datei of frontendDateien()) {
    const text = readFileSync(new URL(datei, wurzel), 'utf8');
    for (const tabelle of NUR_SAAS) {
      const n = text.split(`.from('${tabelle}')`).length - 1 + text.split(`.from("${tabelle}")`).length - 1;
      if (n) (gefunden[datei] ??= {})[tabelle] = n;
    }
  }
  assert.deepEqual(gefunden, BEKANNT);
});

test('Box: Menü „Zuweiser“ ausgeblendet, loadB2B fragt nicht ab', () => {
  assert.match(dashboard, /visible && IST_KUTU && item\.id === 'b2b'\) \{ visible = false;/);
  assert.match(dashboard, /async function loadB2B\(\) \{ if \(IST_KUTU\) \{ b2bCache = \[\]; renderB2B\(\); return; \}/);
});

test('Box: Mail-Verlauf der Patientenakte liest email_logs nicht', () => {
  const start = dashboard.indexOf('async function loadPatientDetailMails(');
  const ende = dashboard.indexOf('\n}\n', start);
  const fn = dashboard.slice(start, ende);
  const zeilen = fn.split('\n');
  const leser = zeilen.filter((z) => z.includes(".from('email_logs')") && !z.includes('.update('));
  assert.equal(leser.length, 2);
  assert.match(leser[0], /IST_KUTU \? \{ data: \[\] \} : await supabase\.from\('email_logs'\)/);
  assert.match(fn, /if \(email && !IST_KUTU\) \{/);
});

test('Box: Arztbericht springt ohne B2B-Konto nicht ins ausgeblendete Zuweiser-Panel', () => {
  assert.match(dashboard, /if \(!currentProfile\.b2b_from_email && !IST_KUTU\) \{/);
  assert.match(dashboard, /currentProfile\.b2b_from_email \? ' <' \+ currentProfile\.b2b_from_email \+ '>' : ''/);
});
