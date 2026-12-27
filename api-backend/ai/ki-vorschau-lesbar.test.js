// Vertrag zwischen Server-Auftragstext und lesbarer Vorschau: echter Task, echtes Gateway, echte Maske.
// Ändert jemand den Text in b2c-draft.js oder b2b-draft.js, fällt der Dialog auf Rohtext zurück. Das meldet dieser Test.
//   node --test api-backend/ai/ki-vorschau-lesbar.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAiConfig } from './ki-config.js';
import { createFakeOwnerDecisionStore } from './ki-einwilligung.js';
import { createVorschauService } from './ki-vorschau.js';
import { run as b2cDraft } from './tasks/b2c-draft.js';
import { run as b2bDraft } from './tasks/b2b-draft.js';
import { leseEntwurfFelder } from '../../module/ki-vorschau-dialog.js';

const TENANT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

/** Text, den der Dialog wirklich bekommt (Schritt 1, 409 KI_VORSCHAU_ERFORDERLICH). @param {typeof b2cDraft} task @param {Record<string, any>} payload */
async function maskierterText(task, payload) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'praxura-lesbar-'));
  /** @type {any} */
  const context = { auth: { userId: TENANT, tenantId: TENANT, role: 'owner' }, dependencies: {
    config: createAiConfig(
      { AI_MODE: 'jeton', AI_PROVIDER: '', AI_ACTIVATION_READY: '1', AI_MAIL_READY: '1', AI_ALLOW_FREETEXT: '1' },
      { allowedHosts: ['test-swedencentral.cognitiveservices.azure.com'] }
    ),
    jetonClient: {}, dictionary: [], ownerDecisionStore: createFakeOwnerDecisionStore({ defaultEnabled: true }),
    vorschauService: createVorschauService({ secret: Buffer.alloc(32, 0x42), directory: dir }),
    confirmationService: { createChallenge: () => ({ challengeId: 'x', expiresAt: 1, candidates: [] }), consumeChallenge: () => { throw new Error('unerwartet'); } },
    transport: async () => { throw new Error('In der Vorschau darf nichts gesendet werden'); }
  } };
  try {
    await task(payload, context);
  } catch (/** @type {any} */ err) {
    assert.equal(err.code, 'KI_VORSCHAU_ERFORDERLICH', err.message);
    return String(err.vorschau.nachrichten.find((/** @type {{ role: string }} */ m) => m.role === 'user').content);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return assert.fail('Schritt 1 muss die Vorschau verlangen');
}

const PRAXIS = { business_name: 'Physio Beispielpraxis', sender_name: 'Petra Beispiel', city: 'Siegburg', sector: 'physiotherapie', extra_context: 'Bitte immer freundlich.\nParkplätze im Hof.' };
const LEER = { business_name: '', sender_name: '', city: '', sector: '', extra_context: '' };
/** @param {number} n @param {Record<string, string>} [mehr] */
const kontakte = (n, mehr = {}) => Array.from({ length: n }, (_, i) => ({
  id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(i).padStart(12, '0')}`, name: `Erika Beispiel${'abcdefghijklmnopqrstuvwxyzäöüß'[i]}`, email: i % 3 ? `k${i}@example.invalid` : '', phone: '', notes: '', ...mehr
}));

/** Jede Zeile ist fester Vorlagentext oder steht im Ergebnis: Nichts verschwindet unbemerkt. @param {string} text @param {any} f */
function nichtsVerborgen(text, f) {
  const sichtbar = [f.auftrag, ...f.termine, ...f.praxis.flat(), f.kontext, ...f.kontakte.flat(2)].join('\n');
  const fest = /^(Auftrag des Nutzers:|Geprüfte freie Termine:|Verfügbare .* \(max\. 30\):|Keine (Kunden|Kontakt)liste mitgegeben\.|Wähle ggf\. den passenden .*|Format: Nur der Nachrichtentext\. .*|)$/;
  for (const zeile of text.split('\n')) {
    if (fest.test(zeile)) continue;
    for (const wert of zeile.replace(/^"""|"""$/g, '').split(/^- id=| name="| email="| firma="| notizen="|"(?= |$)|^- |^(?:Praxis|Absender|Stadt|Behandler|Branche|Kontext): /)) {
      assert.ok(sichtbar.includes(wert.trim()), `nicht sichtbar: ${wert}`);
    }
  }
}

test('Chat Patienten: Auftrag, Praxisangaben, Hinweise und alle 30 Kontakte sind lesbar getrennt', async () => {
  const text = await maskierterText(b2cDraft, { intent: 'Schreib Erika Beispiela bitte,\ndass ihr Termin ausfällt.', contacts: kontakte(30), owner_info: PRAXIS });
  const f = leseEntwurfFelder(text);
  assert.ok(f, 'Servertext wird nicht mehr erkannt');
  assert.match(f.auftrag, /^Schreib ⟦NAME_\w+⟧ bitte,\ndass ihr Termin ausfällt\.$/);
  assert.deepEqual(f.praxis.map(([name]) => name), ['Praxisname', 'Absender', 'Ort', 'Fachbereich']);
  assert.equal(f.kontext, PRAXIS.extra_context);
  assert.equal(f.kontakte.length, 30);
  assert.deepEqual(f.termine, []);
  nichtsVerborgen(text, f);
});

test('Chat Patienten ohne Kontakte und ohne Praxisangaben', async () => {
  for (const owner_info of [LEER, undefined]) {
    const text = await maskierterText(b2cDraft, { intent: 'Vorlage: Praxis geschlossen', contacts: [], owner_info });
    const f = leseEntwurfFelder(text);
    assert.equal(f?.auftrag, 'Vorlage: Praxis geschlossen');
    assert.deepEqual(f?.kontakte, []);
    nichtsVerborgen(text, f);
  }
});

test('Chat Geschäftspartner: Firma und offene Notiz stehen im Ergebnis', async () => {
  const text = await maskierterText(b2bDraft, { intent: 'Bitte Bericht anfordern.', contacts: kontakte(2, { company: 'Labor Beispiel GmbH', notes: 'ruft lieber an' }), owner_info: PRAXIS });
  const f = leseEntwurfFelder(text);
  assert.equal(f?.auftrag, 'Bitte Bericht anfordern.');
  assert.equal(f?.kontakte.length, 2);
  assert.ok(f?.kontakte[0].some(([name, v]) => name === 'Notiz' && v), 'Notiz fehlt');
  assert.ok(f?.kontakte[0].some(([name, v]) => name === 'Firma' && v), 'Firma fehlt');
  nichtsVerborgen(text, f);
});

test('Antwort auf Terminanfrage: geprüfte Termine und Behandler, auch ohne freie Termine', async () => {
  const { extra_context, ...praxis } = PRAXIS;
  for (const slots of [[{ label: 'Dienstag, 12.01., 09:30 Uhr' }, { label: 'Mittwoch, 13.01., 10:00 Uhr' }], []]) {
    const text = await maskierterText(b2cDraft, { intent: 'Gewünschter Inhalt: Termine anbieten', contacts: kontakte(1), owner_info: { ...praxis, behandler: 'Tom Beispiel' }, slots });
    const f = leseEntwurfFelder(text);
    assert.deepEqual(f?.termine, slots.map((s) => s.label));
    assert.ok(f?.praxis.some(([name]) => name === 'Behandler'));
    nichtsVerborgen(text, f);
  }
});
