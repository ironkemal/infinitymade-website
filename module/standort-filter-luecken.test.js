// Phase I (09.12.2026): Standortfilter-Lücken geschlossen. Mitarbeitende eines
// Standorts sahen in diesen Ansichten Patient:innen/Termine anderer Standorte,
// obwohl der Inhaber „getrennt“ eingestellt hatte. Regel überall dieselbe:
// `bizScope` (Teilen-Schalter beachtet, `business_id IS NULL` bleibt sichtbar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const lies = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const dash = lies('../dashboard.js');

test('dashboard.js: Heutige Termine, Konflikte, Patientenpost, Rechnung, Schnellerfassung, Verordnungstabelle gefiltert', () => {
  assert.match(dash, /bookingsError \} = await bizScope\(supabase\.from\('bookings'\)/, 'Heutige Termine');
  assert.match(dash, /const \{ data: conflicts, error: konfliktFehler \} = await bizScope\(supabase/, 'Konfliktliste');
  assert.match(dash, /async function loadB2C\(\) \{\n  const \{ data, error \} = await bizScope\(supabase\.from\('leads'\)/, 'Patientenpost');
  assert.match(dash, /async function loadInvPatients\(\) \{\n  const ownerId = getOwnerId\(\); const \{ data, error \} = await bizScope\(/, 'Rechnung Patientenauswahl');
  assert.match(dash, /const \{ data: freshLeads \} = await bizScope\(supabase/, 'Schnellerfassung');
  assert.match(dash, /\/\/ Leads \+ prescriptions \+ aerzte join\n  const \{ data, error \} = await bizScope\(supabase/, 'Verordnungstabelle');
  assert.match(dash, /loadVerordnungen\(\) \{\n  return verordnungenListeLaden\(\{\n[^\n]*aktiverStandort: \(\) =>/, 'Seite Verordnungen bekommt den aktiven Standort');
});

test('Module: Tagesplan-Druck, Überblick-Woche und -Warteliste, Seite Verordnungen', () => {
  const druck = lies('./tagesplan-druck.js');
  assert.match(druck, /if \(typeof bizScope === 'function'\) abfrage = bizScope\(abfrage, 'activities'\);/);
  const ubl = lies('./ueberblick-ansicht.js');
  assert.match(ubl, /bizScope: aktiverKontext\.bizScope/, 'Druckdialog bekommt den Filter');
  assert.match(ubl, /\.eq\('status', 'waiting'\), 'patients'\)/, 'Warteliste im Überblick');
  const liste = lies('./verordnung-liste.js');
  assert.match(liste, /zuschnittAufbereitet\(roh, ctx\.aktiverStandort\?\.\(\)\)/);
  const loader = lies('./verordnung-uebersicht.js');
  assert.equal((loader.match(/standortId: p\.business_id \?\? null/g) || []).length, 2, 'beide Töpfe liefern standortId');
  assert.equal((loader.match(/versichertennummer, business_id\)/g) || []).length, 2, 'leads.business_id wird mitgeladen');
});

// Ops #411 (09.12.2026): eine Regel statt drei — alle Aufrufer gehen über standort-regel.js.
test('#411: bizScope, Kalender und Warteliste nutzen standort-regel.js', () => {
  assert.match(dash, /function bizScope\(query, cat\) \{ return standortAbfrage\(query, currentBusiness\?\.id, \{ geteilt: !!dataSharing\[cat\] \}\); \}/, 'bizScope delegiert');
  assert.ok(!/business_id\.eq\.\$\{currentBusiness/.test(dash), 'kein eigener .or()-Filter mehr in dashboard.js');
  assert.match(dash, /rows: nachStandort\(entries, currentBusiness\?\.id, \{ geteilt: !!dataSharing\.patients \}\)/, 'Warteliste folgt „Patienten“');
  const plan = lies('./standort-plan-laden.js');
  assert.match(plan, /export function termineDesStandorts\(termine, businessId\) \{\n  return nachStandort\(termine, businessId\);\n\}/, 'Kalender: gemeinsame Regel, immer gewählter Standort (Konsey #403)');
});

test('#372: Tag, Woche und Monat melden ausgeblendete Termine', () => {
  assert.match(dash, /const bookings = termineDesStandorts\(geladeneTermine \|\| \[\], businessId\); zeigeStandortHinweis\(geladeneTermine, bookings\);/, 'Tagesansicht');
  for (const f of ['./kalender-woche.js', './kalender-monat.js']) {
    assert.match(lies(f), /const bookings = termineDesStandorts\(geladeneTermine \|\| \[\], businessId\);\n  zeigeStandortHinweis\(geladeneTermine, bookings\);/, f);
  }
  assert.match(lies('../dashboard.html'), /<div id="calStandortHinweis" class="form-hint" role="status" hidden/);
});
