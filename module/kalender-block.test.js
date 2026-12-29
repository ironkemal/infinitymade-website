import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anzeigeName, therapiezeitEtikett, blockInhalt, statusTriggerHtml } from './kalender-block.js';

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

test('anzeigeName: Vorname Nachname wird umgedreht, Komma und Einzelwort bleiben', () => {
  assert.equal(anzeigeName('Ingrid Baumann'), 'Baumann, Ingrid');
  assert.equal(anzeigeName('Anna Maria Vogel'), 'Vogel, Anna Maria');
  assert.equal(anzeigeName('Baumann, Ingrid'), 'Baumann, Ingrid');
  assert.equal(anzeigeName('Teamsitzung'), 'Teamsitzung');
});

const KATALOG = [{ code: '78010', therapiezeit: 20 }, { code: '78020', therapiezeit: 35 }, { code: 'X0501' }];

test('therapiezeitEtikett: liest die Minuten aus dem Katalog', () => {
  assert.equal(therapiezeitEtikett('78010', KATALOG), 'davon 20 Min am Patienten');
  assert.equal(therapiezeitEtikett('78020', KATALOG), 'davon 35 Min am Patienten');
  assert.equal(therapiezeitEtikett('X0501', KATALOG), '');
  assert.equal(therapiezeitEtikett(undefined, KATALOG), '');
  assert.equal(therapiezeitEtikett('78010'), '');
});

test('blockInhalt: Name, Leistung, Zeit, Therapiezeit, DG und Zähler', () => {
  const html = blockInhalt({
    customer_name: 'Ingrid Baumann · 1951-03-14',
    start_time: '2026-10-20T09:30:00', end_time: '2026-10-20T10:20:00',
    services: { title: 'Komplexbehandlung groß', code: '78020' },
    prescription_sessions: [{ session_number: 4, prescriptions: { diagnosegruppe: 'DF', anzahl_einheiten: 6 } }],
  }, [], { escapeHtml, katalog: KATALOG });
  assert.match(html, /Baumann, Ingrid/);
  assert.match(html, /Komplexbehandlung groß/);
  assert.match(html, /davon 35 Min am Patienten/);
  assert.match(html, /DF/);
  assert.match(html, /4\/6/);
  assert.doesNotMatch(html, /1951/);
});

test('blockInhalt: Ersatz über der verordneten Menge zeigt nur die Nummer', () => {
  const zaehler = (nr, menge) => blockInhalt({
    customer_name: 'Erika Muster', start_time: '2026-10-20T09:30:00', end_time: '2026-10-20T10:20:00', services: { title: 'KG' },
    prescription_sessions: [{ session_number: nr, prescriptions: { anzahl_einheiten: menge } }],
  }, [], { escapeHtml }).match(/class="kb-zaehler">([^<]*)</)?.[1];
  assert.equal(zaehler(5, 5), '5/5');
  assert.equal(zaehler(6, 5), 'Nr. 6');
  assert.equal(zaehler(6, null), undefined, 'ohne Menge weiterhin kein Zähler');
});

test('blockInhalt: Namen werden maskiert', () => {
  const html = blockInhalt({ customer_name: '<b>x</b> y', services: { title: 'T' } }, [], { escapeHtml });
  assert.doesNotMatch(html, /<b>x/);
});

test('blockInhalt: nicht erschienen ist markiert, Gruppe zeigt Plätze', () => {
  assert.match(blockInhalt({ customer_name: 'A B', status: 'no_show', services: {} }, [], { escapeHtml }), /kb-nicht-erschienen/);
  const g = blockInhalt({ is_group: true, group_capacity: 4, services: { title: 'Gruppe' } }, [{ customer_name: 'X, Y' }], { escapeHtml });
  assert.match(g, /1\/4/);
  assert.match(g, /X/);
});

test('blockInhalt: kurze Kalenderkarte nutzt das Kürzel und zeigt Nichterscheinen als Text', () => {
  const termin = {
    customer_name: 'Erika Musterfrau',
    status: 'no_show',
    start_time: '2026-10-20T08:00:00',
    end_time: '2026-10-20T08:15:00',
    services: { title: 'Krankengymnastik', code: 'X0501' },
  };
  const html = blockInhalt(termin, [], { escapeHtml, kalender: true });
  assert.match(html, /class="kb-leistung" title="Krankengymnastik">KG<\/span>/);
  assert.match(html, /class="kb-status">Nicht erschienen<\/span>/);
  assert.equal((html.match(/class="dv-booking-time"/g) || []).length, 1);
  assert.doesNotMatch(blockInhalt(termin, [], { escapeHtml }), /kb-status/);
});

test('statusTriggerHtml: nur normale, nicht abgesagte Termine bekommen den 1-Tipp-Knopf', () => {
  assert.match(statusTriggerHtml({ id: '1', status: 'confirmed' }), /data-cal-status-btn/);
  assert.match(statusTriggerHtml({ id: '2', status: 'completed' }), /aria-haspopup="menu"/);
  assert.equal(statusTriggerHtml({ id: '3', status: 'confirmed', is_group: true }), '');
  assert.equal(statusTriggerHtml({ id: '4', status: 'cancelled' }), '');
  assert.equal(statusTriggerHtml(null), '');
});

test('blockInhalt: kalender=true rendert Trigger in .kb-rechts-leiste, kalender=false nicht', () => {
  const normal = { customer_name: 'Erika Musterfrau', status: 'confirmed', start_time: '2026-10-20T09:00:00', end_time: '2026-10-20T09:30:00', services: { title: 'KG', code: 'X0501' } };
  const htmlKal = blockInhalt(normal, [], { escapeHtml, kalender: true });
  assert.match(htmlKal, /class="kb-rechts-leiste"/);
  assert.match(htmlKal, /data-cal-status-btn/);
  assert.doesNotMatch(blockInhalt(normal, [], { escapeHtml, kalender: false }), /data-cal-status-btn/);
  assert.doesNotMatch(blockInhalt({ ...normal, is_group: true }, [], { escapeHtml, kalender: true }), /data-cal-status-btn/);
  assert.doesNotMatch(blockInhalt({ ...normal, status: 'cancelled' }, [], { escapeHtml, kalender: true }), /data-cal-status-btn/);
});

test('reservierter Termin trägt im Kalender das Wort „Reserviert“, ein zugesagter nicht', () => {
  const b = (status) => ({ id: '1', status, customer_name: 'Test Person', start_time: '2026-12-30T09:00:00', end_time: '2026-12-30T09:30:00' });
  const html = (status) => blockInhalt(b(status), [], { escapeHtml, kalender: true });
  assert.match(html('pending'), /kb-status">Reserviert</);
  assert.doesNotMatch(html('confirmed'), /kb-status"/);
});
