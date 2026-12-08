// Plan-Anfragen im Ops-Ticket-Drawer (ops/plan-anfrage.js, Plan „Pläne extern“ A-2).
// ops/* läuft nur im Browser (app.js greift beim Import auf document zu) → Quelltextprüfung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lies = (/** @type {string} */ p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ops = lies('ops/plan-anfrage.js');
const tickets = lies('ops/tickets.js');
const kunde = lies('module/plan-anfrage.js');

test('Marker und Plan-Format stimmen zwischen Dashboard und Ops überein', () => {
  const marker = /PLAN_ANFRAGE_PANEL = '([a-z-]+)'/;
  assert.equal(ops.match(marker)?.[1], kunde.match(marker)?.[1]);
  assert.match(kunde, /mode: `plan=\$\{ziel\.wert\}`/);
  assert.match(ops, /\^plan=\(\[a-z\]\+\)\$/);
});

test('Ops schreibt nur über die vorhandene /plan-Route, nur founder, nie für Box-Tickets', () => {
  assert.equal((ops.match(/method:\s*'(POST|PUT|PATCH|DELETE)'/g) || []).length, 1);
  assert.match(ops, /\/api\/cockpit\/praxen\/\$\{encodeURIComponent\(tkt\.tenant_id\)\}\/plan`, \{ method: 'POST'/);
  assert.match(ops, /tkt\.source === 'box'\) aktion = `<p class="hint"/);
  assert.match(ops, /role !== 'founder'\) aktion = `<p class="hint"/);
  assert.doesNotMatch(ops, /\.from\(/, 'kein direkter DB-Zugriff');
});

test('Ticket-Drawer bindet die Plan-Anfrage ein; Versionen gezogen', () => {
  assert.match(tickets, /import \{ planAnfrageHtml, bindePlanAnfrage \} from '\.\/plan-anfrage\.js\?v=\d+[a-z0-9]*';/);
  assert.match(tickets, /\$\{planAnfrageHtml\(tkt, role\)\}/);
  assert.match(tickets, /bindePlanAnfrage\(back, tkt,/);
  assert.match(lies('ops/app.js'), /\['tickets',\s+'\.\/tickets\.js\?v=20261208pa1'/);
});
