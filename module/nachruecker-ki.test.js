import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { slotLabelAus, baueNachrueckerAnweisung, baueNachrueckerReq, baueMailto } from './nachruecker-ki.js';

test('slotLabelAus: Winterzeit (UTC+1) im Format des Schemas', () => {
  assert.equal(slotLabelAus('2026-12-08T08:30:00.000Z'), 'Dienstag, 08.12., 09:30 Uhr');
});

test('slotLabelAus: Sommerzeit (UTC+2) und Datumswechsel in Berlin', () => {
  assert.equal(slotLabelAus('2026-07-14T22:30:00Z'), 'Mittwoch, 15.07., 00:30 Uhr');
});

test('slotLabelAus: ungültig oder leer liefert null', () => {
  assert.equal(slotLabelAus(null), null);
  assert.equal(slotLabelAus('kein-datum'), null);
});

test('Anweisung nennt genau den frei gewordenen Termin und keine Gesundheitsangaben', () => {
  const a = baueNachrueckerAnweisung({ slotLabel: 'Dienstag, 08.12., 09:30 Uhr' });
  assert.match(a, /Dienstag, 08\.12\., 09:30 Uhr/);
  assert.match(a, /Keine Gesundheitsangaben/);
});

test('Pseudo-Anfrage trägt Name und E-Mail für die Kontakt-Maskierung', () => {
  const req = baueNachrueckerReq({ id: 'w1', leads: { first_name: 'Ada', last_name: 'Muster', email: 'a@example.invalid', phone: '' } });
  assert.equal(req.patients.vorname, 'Ada');
  assert.equal(req.patients.email, 'a@example.invalid');
  assert.equal(req.id, 'w1');
});

test('mailto: Anrede, Text, Gruß, URL-kodiert', () => {
  const m = baueMailto({ email: 'a@example.invalid', vorname: 'Ada', text: 'Ein Termin ist frei.', praxis: 'Praxis Test' });
  assert.ok(m.startsWith('mailto:a%40example.invalid?subject='));
  const body = decodeURIComponent(m.split('&body=')[1]);
  assert.match(body, /^Hallo Ada,\n\nEin Termin ist frei\.\n\nFreundliche Grüße\nPraxis Test$/);
});

test('Dashboard-Verdrahtung: Nachrücker-KI nach dem Öffnen des Dialogs, dashboard.js nicht gewachsen', () => {
  const d = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  assert.match(d, /ergaenzeNachrueckerKi\(\{ candidates: treffer\.candidates, slot: abgesagt/);
  assert.equal(d.split('\n').length - 1 <= 17090, true);
});

test('Dashboard-Verdrahtung: KI-Knopf auch beim Weg über die freie Lücke', () => {
  const d = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const zeile = d.split('\n').find(z => z.startsWith('planungVerdrahten({')) || '';
  assert.match(zeile, /nachrueckerKi: \(candidates, slot\) => ergaenzeNachrueckerKi\(\{ candidates, slot, API, supabase, currentProfile, showToast \}\)/);
});
