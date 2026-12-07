// Praxen-Ansicht im Ops-Dashboard: Einbindung, berechtigte Schreibaktionen, geschützte Rohwerte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const app = lies('ops/app.js');
const praxen = lies('ops/praxen.js');

test('praxen ist in Rollen, Titeln, Gruppe, Modulliste, Navigation und View eingehängt', () => {
  assert.match(app, /praxen:\s+\['founder', 'tech', 'support', 'sales'\]/);
  assert.match(app, /praxen:\s+'nav\.praxen'/);
  assert.match(app, /\['praxen',\s+'\.\/praxen\.js\?v=\d+[a-z]?',\s+'mountPraxen'\]/);
  assert.match(lies('ops/index.html'), /data-view="praxen"/);
  assert.match(lies('ops/index.html'), /id="view-praxen"/);
  assert.match(lies('ops/cmdk.js'), /\['praxen'/);
  for (const sprache of ['Praxen', 'Pratikler', 'Practices']) assert.ok(lies('ops/i18n-ext.js').includes(`'nav.praxen': '${sprache}'`));
});

test('praxen.js schreibt über Paket-, Ausnahme- und Standortendpunkte als founder', () => {
  assert.doesNotMatch(praxen, /method:\s*['"](PATCH|DELETE)/);
  assert.equal((praxen.match(/method:\s*'POST'/g) || []).length, 2);
  assert.equal((praxen.match(/method:\s*'PUT'/g) || []).length, 1);
  assert.match(praxen, /\/ausnahme`, \{ method: 'PUT'/);
  assert.match(praxen, /\/plan`, \{ method: 'POST'/);
  assert.match(praxen, /\/standorte\$\{pfad\}`, \{ method: 'POST'/);
  assert.match(praxen, /standortverwaltung === true && myRole\(\) === 'founder'/);
  assert.match(praxen, /myRole\(\) === 'founder'/);
  assert.match(praxen, /myRole\(\) !== 'founder'\) return/);
  assert.match(praxen, /\/api\/cockpit\/praxen/);
});

test('Cache-Version: app.js lädt die aktualisierte Praxisansicht', () => {
  assert.match(app, /i18n-ext\.js\?v=20261207b/);
  assert.match(app, /praxen\.js\?v=20261207e/);
});

test('admin: praxis_detail nur lesend, protokolliert zuerst, ohne Rohwerte sensibler Spalten', () => {
  const data = lies('api/admin/data.js');
  const teil = data.slice(data.indexOf("type === 'praxis_detail'"), data.indexOf('// type=bookings entfernt'));
  assert.ok(teil.length > 500, 'Block fehlt');
  assert.ok(teil.indexOf("'/data_access_log'") < teil.indexOf('/profiles?select=is_active'), 'Protokoll muss vor den Nutzungsdaten stehen');
  assert.match(teil, /if \(!logged\.ok\) return json\(res, 503/);
  assert.doesNotMatch(teil, /select=\*/);
  // Sensible Spalten dürfen nur in set(...) auftauchen, nie als Wert in der Antwort.
  for (const spalte of ['iban', 'steuernummer', 'ust_id', 'kim_adresse', 'telematik_id', 'stripe_subscription_id']) {
    const treffer = teil.match(new RegExp(`row\\.${spalte}\\b`, 'g')) || [];
    const gesetzt = teil.match(new RegExp(`set\\(row\\.${spalte}\\)`, 'g')) || [];
    assert.equal(treffer.length, gesetzt.length, `${spalte} wird als Rohwert verwendet`);
  }
  assert.match(lies('admin.html'), /admin\.js\?v=20261207a/);
});
