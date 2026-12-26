// Praxen-Ansicht im Ops-Dashboard: Einbindung, berechtigte Schreibaktionen, geschützte Rohwerte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const app = lies('ops/app.js');
const praxen = lies('ops/praxen.js');

test('praxen ist in Rollen, Titeln, Einstellungen, Modulliste und View eingehängt', () => {
  assert.match(app, /praxen:\s+\['founder', 'tech', 'support', 'sales'\]/);
  assert.match(app, /praxen: 'nav\.praxen'/);
  assert.match(app, /\['praxen',\s+'\.\/praxen\.js\?v=\d+[a-z]?',\s+'mountPraxen'\]/);
  assert.match(app, /team: \['team', [^\]]*'praxen'\]/);
  assert.match(lies('ops/index.html'), /id="view-praxen"/);
  assert.match(lies('ops/cmdk.js'), /\['praxen'/);
  for (const sprache of ['Praxiskonten', 'Muayenehane hesapları', 'Practice accounts']) assert.ok(lies('ops/i18n-ext.js').includes(`'${sprache}'`));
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
  assert.match(app, /i18n-ext\.js\?v=\w+/);
  assert.match(app, /praxen\.js\?v=\w+/);
});

test('Paket- und Ausnahme-Dialog prüfen den Grund vor dem Senden (keine 400 INVALID_GRUND-Anfrage)', () => {
  const teile = praxen.split("onClick: async () => {");
  const paket = teile.find((x) => x.includes("/plan`, { method: 'POST'")) || '';
  const ausnahme = teile.find((x) => x.includes("/ausnahme`, { method: 'PUT'")) || '';
  for (const [name, code, feld] of [['Paket', paket, 'prxEGrund'], ['Ausnahme', ausnahme, 'prxXGrund']]) {
    const pruefung = code.indexOf('grundText.length < 5 || grundText.length > 300');
    const anfrage = code.indexOf('cockpitFetch(');
    assert.ok(code.includes(`#${feld}`), name);
    assert.ok(pruefung >= 0 && pruefung < anfrage, `${name}: Prüfung vor cockpitFetch`);
    assert.match(code.slice(pruefung, anfrage), /prx\.edit\.badReason[\s\S]*return false/);
  }
  assert.match(praxen, /'prx\.edit\.badReason': 'Gib einen Grund mit 5 bis 300 Zeichen ein\.'/);
  assert.match(praxen, /'prx\.edit\.badReason': 'Enter a reason of 5 to 300 characters\.'/);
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
  assert.match(lies('admin.html'), /admin\.js\?v=20261226e3/);   // E3: nav-registry.js geändert, Importeur zieht mit
});

test('A5: Paketdialog zeigt Downgrade-Vorschau und sendet die Bestätigung nur per Häkchen', () => {
  assert.match(praxen, /\/plan-vorschau`, \{ query: \{ plan: planSel\.value, plan_status: st\.value \} \}/);
  assert.match(praxen, /ueberschreitung_bestaetigt: \$\('#prxEUeber'\)\?\.checked === true/);
  assert.match(praxen, /<label id="prxEUeberWrap" hidden>/);
  for (const k of ['prx.edit.ueber.keine', 'prx.edit.ueber.mitarbeiter', 'prx.edit.ueber.standorte', 'prx.edit.ueber.ok', 'prx.edit.ueber.fehler']) {
    assert.equal((praxen.match(new RegExp(`'${k.replace(/\./g, '\\.')}':`, 'g')) || []).length, 3, k);   // de + en + tr
  }
});

test('A8: Admin-Detail zählt Behandler:innen wie DB 0147 (Inhaber:in zählt, nur ist_behandler === true)', () => {
  const data = lies('api/admin/data.js');
  assert.match(data, /e\.ist_behandler === true/);
  assert.match(data, /row\.ist_behandler === true && row\.is_active !== false/);
  assert.doesNotMatch(data, /ist_behandler !== false/);
});
