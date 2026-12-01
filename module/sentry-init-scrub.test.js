// Prüft den echten PII-Filter in sentry-init.js (klassisches Skript, kein Export):
// Datei in einer vm-Sandbox mit Fake-Sentry laden und die übergebenen Hooks aufrufen.
// Hintergrund (Befund A1, 01.12.2026): Supabase-Filter stehen in der Query der
// Fetch-URL, z. B. `customer_phone_normalized=in.(...)`. Die drei alten Muster
// (KVNR, IBAN, ICD) fingen Telefonnummern, E-Mails und Namen nicht ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const QUELLE = readFileSync(new URL('../sentry-init.js', import.meta.url), 'utf8');

async function ladeHooks() {
  /** @type {any} */
  let optionen = null;
  /** @type {any} */
  let skript = null;
  const sentry = { onLoad: (/** @type {Function} */ fn) => fn(), init: (/** @type {any} */ o) => { optionen = o; }, setUser() {} };
  const sandbox = {
    window: { location: { hostname: 'app.example.test' }, Sentry: sentry },
    document: { createElement: () => ({}), head: { appendChild: (/** @type {any} */ s) => { skript = s; } } },
    fetch: async () => ({ ok: true, json: async () => ({ telemetryEnabled: true }) }),
    localStorage: { getItem: () => null },
  };
  vm.runInNewContext(QUELLE, sandbox);
  for (let i = 0; i < 10 && !skript; i++) await new Promise(r => setTimeout(r, 0));
  assert.ok(skript, 'Loader-Skript wurde nicht angehängt');
  skript.onload();
  assert.ok(optionen, 'Sentry.init wurde nicht aufgerufen');
  return optionen;
}

const URL_MIT_TELEFON = 'https://db.example.invalid/rest/v1/bookings?select=id&owner_id=eq.1&customer_phone_normalized=in.(%2B491701234567,%2B491519876543)';

test('Fetch-Breadcrumb: Query der URL (Supabase-Filter) wird entfernt, Pfad bleibt', async () => {
  const o = await ladeHooks();
  const crumb = o.beforeBreadcrumb({ category: 'fetch', data: { method: 'GET', url: URL_MIT_TELEFON, status_code: 200 } });
  assert.equal(crumb.data.url, 'https://db.example.invalid/rest/v1/bookings?[gefiltert]');
  assert.equal(crumb.data.status_code, 200);
  assert.doesNotMatch(JSON.stringify(crumb), /4917012345|4915198765/);
});

test('XHR-Breadcrumb und Namen/E-Mail in der Query werden ebenfalls entfernt', async () => {
  const o = await ladeHooks();
  const crumb = o.beforeBreadcrumb({ category: 'xhr', data: { url: '/rest/v1/leads?last_name=eq.Mustermann&email=ilike.max@example.org' } });
  assert.equal(crumb.data.url, '/rest/v1/leads?[gefiltert]');
});

test('Event: Breadcrumbs im beforeSend werden genauso bereinigt', async () => {
  const o = await ladeHooks();
  const ev = o.beforeSend({ breadcrumbs: [{ category: 'fetch', data: { url: URL_MIT_TELEFON } }] });
  assert.doesNotMatch(JSON.stringify(ev), /4917012345/);
});

test('Freitext: Telefonnummern und E-Mail-Adressen werden ersetzt, Statuscodes nicht', async () => {
  const o = await ladeHooks();
  const ev = o.beforeSend({ message: 'Fehler 500 bei max.muster@example.org, Tel. +49 170 1234567 und 0151-9876543, Datum 01/12/2026' });
  assert.doesNotMatch(ev.message, /example\.org|1234567|9876543/);
  assert.match(ev.message, /01\/12\/2026/);
  assert.match(ev.message, /Fehler 500/);
});

test('URL ohne Query bleibt unverändert', async () => {
  const o = await ladeHooks();
  const crumb = o.beforeBreadcrumb({ category: 'fetch', data: { url: 'https://db.example.invalid/rest/v1/bookings' } });
  assert.equal(crumb.data.url, 'https://db.example.invalid/rest/v1/bookings');
});

test('Navigation: Query (z. B. Token) wird aus from/to entfernt', async () => {
  const o = await ladeHooks();
  const crumb = o.beforeBreadcrumb({ category: 'navigation', data: { from: '/booking-request.html?cancel=1&token=abc', to: '/dashboard.html' } });
  assert.equal(crumb.data.from, '/booking-request.html?[gefiltert]');
  assert.equal(crumb.data.to, '/dashboard.html');
});
