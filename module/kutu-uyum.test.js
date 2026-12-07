// K2b.15 — Box-Anpassungen: Route öffnen, Support kontaktieren, Mail vorbereiten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { routeLink, hausbesuchZiel } from './hausbesuch-route.js';
import { supportLink, SUPPORT_ADRESSE } from './support-kontakt.js';
import { mailtoLink, mailEntwurfOeffnen } from './mail-entwurf.js';

const fakeDoc = (els) => ({ getElementById: id => els[id] || null });

test('routeLink: Ziel kodiert, kein Start, keine API', () => {
  const l = routeLink('Hauptstraße 12, 53721 Siegburg');
  assert.ok(l.startsWith('https://www.google.com/maps/dir/?api=1&destination='));
  assert.ok(l.includes(encodeURIComponent('Hauptstraße 12, 53721 Siegburg')));
  assert.ok(!l.includes('origin='));
});

test('hausbesuchZiel: Anzeige vor Eingabefeldern, Platzhalter zählt nicht', () => {
  assert.equal(hausbesuchZiel(fakeDoc({
    bkHbAddrView: { hidden: false }, bkHbAddressText: { textContent: 'Weg 1, 12345 Ort' },
  })), 'Weg 1, 12345 Ort');
  assert.equal(hausbesuchZiel(fakeDoc({
    bkHbAddrView: { hidden: false }, bkHbAddressText: { textContent: '— Patient auswählen —' },
  })), '');
  assert.equal(hausbesuchZiel(fakeDoc({
    bkHbAddrView: { hidden: true }, bkHbAddressText: { textContent: 'alt' },
    bkHbStreet: { value: ' Weg 2 ' }, bkHbPlz: { value: '12345' }, bkHbCity: { value: 'Ort' },
  })), 'Weg 2, 12345 Ort');
});

test('supportLink: Support-Adresse, Hinweis keine Patientendaten', () => {
  const l = supportLink();
  assert.ok(l.startsWith(`mailto:${SUPPORT_ADRESSE}?`));
  assert.ok(decodeURIComponent(l).includes('keine Patientendaten'));
});

test('mailtoLink: Empfänger lesbar, Betreff + Text kodiert', () => {
  const l = mailtoLink({ to: 'a.b@example.de', subject: 'Termin & Zeit', text: 'Zeile 1\nZeile 2' });
  assert.ok(l.startsWith('mailto:a.b@example.de?subject=Termin%20%26%20Zeit&body='));
  assert.ok(l.includes('Zeile%201%0D%0AZeile%202'), 'CRLF nach RFC 6068');
});

test('mailEntwurfOeffnen: ohne Empfänger nichts, sonst mailto', () => {
  const win = { location: { href: '' } };
  assert.equal(mailEntwurfOeffnen(null, win), false);
  assert.equal(mailEntwurfOeffnen({ subject: 'x' }, win), false);
  assert.equal(win.location.href, '');
  assert.equal(mailEntwurfOeffnen({ to: 'p@example.de', subject: 's', text: 't' }, win), true);
  assert.ok(win.location.href.startsWith('mailto:p@example.de?'));
});


test('A2 mailStatusText: ehrliche deutsche Statusanzeige, niemals "zugestellt"', async () => {
  const mod = await import('./mail-entwurf.js');
  assert.equal(typeof mod.mailStatusText, 'function');
  assert.equal(mod.mailStatusText('angenommen'), 'Vom Mailserver angenommen');
  assert.equal(mod.mailStatusText('nicht_gesendet'), 'Nicht gesendet');
  assert.equal(mod.mailStatusText('unklar'), 'Versand unklar');
  assert.equal(mod.mailStatusText('nicht_eingerichtet'), 'Nicht eingerichtet');
  for (const s of ['angenommen', 'nicht_gesendet', 'unklar', 'nicht_eingerichtet']) {
    assert.doesNotMatch(mod.mailStatusText(s), /zugestellt/i);
  }
});

test('A2 mailEntwurfOeffnen: ehrlicher Hinweistext bei nicht_gesendet und unklar (Postausgang-Warnung)', () => {
  let rendered = null;
  const win = {
    location: { href: '' },
    document: { getElementById: (id) => (id === 'htmlModal' ? {} : null) },
    showHtmlModal: (opts) => { rendered = opts; },
    setTimeout: (fn) => fn(),
  };
  mailEntwurfOeffnen({ to: 'p@example.de', subject: 's', text: 't' }, win, { status: 'unklar', hinweis: 'Zeitüberschreitung' });
  assert.ok(rendered);
  assert.match(rendered.html, /Versand unklar/);
  assert.match(rendered.html, /Postausgang/);
  assert.doesNotMatch(rendered.html, /Direktversand ist noch nicht eingerichtet/);

  rendered = null;
  mailEntwurfOeffnen({ to: 'p@example.de', subject: 's', text: 't' }, win, { status: 'nicht_gesendet', hinweis: 'Anmeldung abgelehnt' });
  assert.ok(rendered);
  assert.match(rendered.html, /Nicht gesendet/);
  assert.match(rendered.html, /Anmeldung abgelehnt/);
});

test('A2 dashboard.js bindet window.showHtmlModal (sonst bleibt Kopierdialog toter Code)', () => {
  const src = fs.readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  assert.match(src, /window\.showHtmlModal\s*=\s*showHtmlModal;/);
});

test('A4 composeMailEinbinden: nutzt /api/mail/senden ohne email_logs-Write und zwingt neuen Schluessel nach unklar', async () => {
  const { composeMailEinbinden, neuerMailSchluessel } = await import('./mail-entwurf.js');
  assert.match(neuerMailSchluessel(), /^[A-Za-z0-9:._-]{8,128}$/);

  const dashSrc = fs.readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  assert.doesNotMatch(dashSrc, /from\('email_logs'\)\.insert/, 'Neue Mails ueber /api/mail/senden schreiben keinen Text mehr in email_logs');

  const listeners = new Map();
  const mkEl = (val = '') => ({
    value: val, hidden: false, disabled: false, textContent: '', dataset: {},
    parentElement: { before() {} },
    addEventListener(ev, fn) { listeners.set(this, [...(listeners.get(this) || []), { ev, fn }]); },
    remove() {},
  });
  const btn = mkEl('');
  const warn = { id: 'composeUnklarWarn', hidden: true, textContent: '', style: {} };
  const els = {
    composeSendBtn: btn,
    composeToEmail: mkEl('pat@example.invalid'),
    composeToName: mkEl('Erika'),
    composeSubject: mkEl('Termin'),
    composeBody: mkEl('Hallo'),
    composeUnklarWarn: warn,
  };
  const doc = { getElementById: (id) => els[id] || null, querySelector: () => null };
  const calls = [];
  let mode = 'unklar';
  composeMailEinbinden({
    api: 'https://api.invalid/api',
    getToken: async () => 'tok',
    getSignatur: () => null,
    getSignaturText: () => '',
    getSenderName: () => 'Praxis',
    showToast: () => {},
    closeCompose: () => {},
    doc,
    fetchFn: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url, body });
      if (mode === 'unklar') {
        return { ok: false, status: 502, json: async () => ({ code: 'VERSAND_UNKLAR', mail_status: 'unklar' }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, mail_status: 'angenommen' }) };
    },
  });

  const click = listeners.get(btn).find((l) => l.ev === 'click').fn;
  await click();
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/mail\/senden$/);
  assert.equal(warn.hidden, false, 'Bei unklar muss Postausgang-Warnung sichtbar werden');
  assert.match(btn.textContent, /erneut senden/i);

  mode = 'ok';
  await click();
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].body.idempotenz_schluessel, calls[1].body.idempotenz_schluessel, 'Erneutes Senden nach unklar braucht neuen Schluessel');
});

test('A4 Review-Haertung: 400/429/409 Konflikt lassen Dialog offen; reset() erneuert Schluessel', async () => {
  const { composeMailEinbinden } = await import('./mail-entwurf.js');
  const listeners = new Map();
  const mkEl = (val = '') => ({
    value: val, hidden: false, disabled: false, textContent: '', dataset: {},
    parentElement: { before() {} },
    addEventListener(ev, fn) { listeners.set(this, [...(listeners.get(this) || []), { ev, fn }]); },
    remove() {},
  });
  const btn = mkEl('');
  const els = {
    composeSendBtn: btn,
    composeToEmail: mkEl('pat@example.invalid'),
    composeToName: mkEl('Erika'),
    composeSubject: mkEl('Termin'),
    composeBody: mkEl('Hallo'),
  };
  const doc = { getElementById: (id) => els[id] || null, querySelector: () => null };
  let closed = 0;
  const keys = [];
  let nextResp = { ok: false, status: 400, json: async () => ({ code: 'UNGUELTIGE_EINGABE', error: 'Ungueltig' }) };
  const ctrl = composeMailEinbinden({
    api: 'https://api.invalid/api',
    getToken: async () => 'tok',
    getSignatur: () => null,
    getSignaturText: () => '',
    getSenderName: () => 'Praxis',
    showToast: () => {},
    closeCompose: () => { closed += 1; },
    doc,
    fetchFn: async (_u, init) => { keys.push(JSON.parse(init.body).idempotenz_schluessel); return nextResp; },
  });
  const click = listeners.get(btn).find((l) => l.ev === 'click').fn;

  // 400 -> Dialog bleibt offen
  await click();
  assert.equal(closed, 0, '400 darf Compose-Dialog nicht schliessen');

  // 429 -> Dialog bleibt offen
  nextResp = { ok: false, status: 429, json: async () => ({ code: 'RATE_LIMIT', error: 'Bitte warten' }) };
  await click();
  assert.equal(closed, 0, '429 darf Compose-Dialog nicht schliessen');

  // 409 IDEMPOTENZ_KONFLIKT -> Dialog bleibt offen + neuer Schluessel beim naechsten Klick
  nextResp = { ok: false, status: 409, json: async () => ({ code: 'IDEMPOTENZ_KONFLIKT' }) };
  await click();
  assert.equal(closed, 0, '409 IDEMPOTENZ_KONFLIKT darf Compose-Dialog nicht schliessen');
  nextResp = { ok: true, status: 200, json: async () => ({ ok: true, mail_status: 'angenommen' }) };
  await click();
  assert.notEqual(keys[2], keys[3], '409 IDEMPOTENZ_KONFLIKT muss Schluessel zuruecksetzen');
  assert.equal(closed, 1);

  // reset() fuer neues Entwurfs-Oeffnen erneuert Schluessel
  ctrl.reset();
  await click();
  assert.notEqual(keys[3], keys[4], 'ctrl.reset() muss frischen Schluessel erzeugen');
});
