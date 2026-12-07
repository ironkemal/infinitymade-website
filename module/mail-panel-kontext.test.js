import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { composeMailEinbinden } from './mail-entwurf.js';

test('P3-5a: Patientenpost-Versandstatus bleibt im Ursprungsbereich', async () => {
  const s = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const open = s.slice(s.indexOf('function openComposeModal(draft)'), s.indexOf("document.getElementById('composeDiscardBtn').addEventListener"));
  /** @type {any} */ let click;
  /** @type {any[]} */ const messages = [];
  const nodes = new Map();
  const doc = {
    getElementById: (/** @type {string} */ id) => {
      if (!nodes.has(id)) {
        nodes.set(id, {
          value: '', dataset: {}, textContent: '', hidden: false, disabled: false,
          parentElement: { before() {} }, remove() {},
          addEventListener: (/** @type {string} */ name, /** @type {any} */ fn) => {
            if (id === 'composeSendBtn' && name === 'click') click = fn;
          },
        });
      }
      return nodes.get(id);
    },
    querySelector: () => null,
  };
  const c = vm.createContext({
    activePanel: 'b2c', document: doc, currentDraftContactId: null,
    currentSession: { user: { id: 'owner', email: 'qa@example.invalid' } },
    currentProfile: {}, gmailConnectedEmail: '',
    getMailSignaturen: () => ({ entwurf() {}, auswahl: () => null }),
    openModal() {}, closeModal() {},
  });
  vm.runInContext(open, c);
  composeMailEinbinden({
    api: '/api',
    getToken: async () => 'synthetic',
    getSignatur: () => null,
    getSignaturText: () => '',
    getSenderName: () => 'Praxis',
    getBezug: () => ({}),
    showToast() {},
    closeCompose() {},
    onFeedback: (msg, container) => messages.push([msg, 'ai', container, true]),
    doc,
    fetchFn: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, mail_status: 'angenommen' }) }),
  });
  c.draft = { contact_id: 'contact', to_email: 'qa@example.invalid', to_name: 'Test', subject: 'Test', body: 'Nur synthetisch' };
  vm.runInContext('openComposeModal(draft)', c);
  c.activePanel = 'b2b';
  await click();
  assert.equal(messages.length, 1);
  assert.equal(messages[0][2], 'b2cAiMessages');
});
