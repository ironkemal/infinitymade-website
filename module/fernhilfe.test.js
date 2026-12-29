import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  erstelleDiagnoseKurzinfo,
  fernhilfeHtml,
  fernhilfeMailtoLink,
  fernhilfeTicketVorlage,
} from './fernhilfe.js';

test('erstelleDiagnoseKurzinfo: Box vs. Cloud, niemals PHI/E-Mail/URL', () => {
  const box = erstelleDiagnoseKurzinfo({
    istKutu: true,
    version: '2026.12.28',
    breite: 1440,
    hoehe: 900,
    design: 'neu',
    theme: 'dark',
    browser: 'Mozilla/5.0 Chrome/131.0 Safari/537.36',
    // @ts-ignore — absichtlich fremde Felder mitgeben, dürfen nie erscheinen
    email: 'secret@example.invalid',
    patient: 'Max Mustermann',
    url: 'https://example.invalid/secret',
  });
  assert.match(box, /Betrieb: Praxura-Box \(lokal\)/);
  assert.match(box, /Version: 2026\.12\.28/);
  assert.match(box, /Ansicht: 1440×900 \(Neues Design, Dunkel\)/);
  assert.match(box, /Browser: Google Chrome/);
  assert.doesNotMatch(box, /secret@example\.invalid|Max Mustermann|https:\/\//);

  const cloud = erstelleDiagnoseKurzinfo({ istKutu: false, breite: 390, hoehe: 844, design: 'alt', theme: 'light', browser: '' });
  assert.match(cloud, /Betrieb: Cloud/);
  assert.match(cloud, /Klassisches Design, Hell/);
  assert.match(cloud, /Browser: Unbekannt/);
});

test('fernhilfeTicketVorlage & mailto-Link (CRLF nach RFC 6068)', () => {
  const diag = 'Betrieb: Cloud\nVersion: test';
  const v = fernhilfeTicketVorlage(diag);
  assert.equal(v.category, 'support');
  assert.equal(v.subject, 'Fernhilfe anfordern');
  assert.match(v.body, /ohne Patientendaten/);
  assert.match(v.body, /Version: test/);

  const mailto = fernhilfeMailtoLink(diag, 'support@praxura.de');
  assert.ok(mailto.startsWith('mailto:support@praxura.de?subject='));
  assert.match(mailto, /%0D%0A/);
});

test('fernhilfeHtml: Box zeigt Link zu ueber.html, Cloud nicht, Text wird maskiert', () => {
  const boxHtml = fernhilfeHtml({ istKutu: true, diagnoseText: '<script>x</script>', mailto: 'mailto:support@praxura.de' });
  assert.doesNotMatch(boxHtml, /<script>x<\/script>/);
  assert.match(boxHtml, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.match(boxHtml, /href="\/ueber\.html"/);

  const cloudHtml = fernhilfeHtml({ istKutu: false, diagnoseText: 'ok', mailto: 'mailto:support@praxura.de' });
  assert.doesNotMatch(cloudHtml, /ueber\.html/);
});
