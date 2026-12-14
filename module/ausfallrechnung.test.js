import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offerAusfallrechnung } from './ausfallrechnung.js';

function makeDom() {
  /** @type {any} */
  let overlay = null;
  /** @type {Record<string, any>} */
  const nodes = {};
  const makeNode = (id) => ({
    id, value: id === '_afAmount' ? '25.00' : '', textContent: '', innerHTML: '',
    disabled: false, hidden: false, style: {}, onclick: null,
  });

  const makeOverlay = () => {
    let html = '';
    const el = {
      id: '',
      style: {},
      onclick: null,
      removed: false,
      get innerHTML() { return html; },
      set innerHTML(val) {
        html = String(val);
        for (const m of html.matchAll(/id="([^"]+)"/g)) {
          if (!nodes[m[1]]) nodes[m[1]] = makeNode(m[1]);
        }
      },
      querySelector(sel) {
        return sel.startsWith('#') ? (nodes[sel.slice(1)] || null) : null;
      },
      remove() { el.removed = true; overlay = null; },
    };
    return el;
  };

  const doc = {
    getElementById(id) { return overlay && overlay.id === id ? overlay : null; },
    createElement() { return makeOverlay(); },
    body: {
      appendChild(el) { overlay = el; return el; },
    },
  };
  return { doc, getOverlay: () => overlay, nodes };
}

test('M-23: nach Ausfallrechnung-Erstellung kein ungefragtes Druckfenster, erst auf Klick Jetzt drucken', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;

  const dom = makeDom();
  let opened = 0;
  let written = '';
  let printed = 0;
  globalThis.document = /** @type {any} */ (dom.doc);
  globalThis.window = /** @type {any} */ ({
    open() {
      opened++;
      return {
        document: { write(h) { written = h; }, close() {} },
        set onload(fn) { fn(); },
        print() { printed++; },
      };
    },
  });
  globalThis.fetch = /** @type {any} */ (async () => ({
    ok: true,
    text: async () => '<html><body>AF-0009</body></html>',
  }));

  const sb = {
    auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ausfallvereinbarung_am: '2026-11-01' } }) }) }) }),
  };

  try {
    // Fall 1: „Später“ — kein window.open
    const p1 = offerAusfallrechnung({
      supabase: sb, apiBase: 'https://api.invalid/api',
      booking: { id: 'b1', lead_id: 'l1', customer_name: 'Test Patient' },
      reason: 'no_show', config: { ausfall_enabled: true, ausfall_amount_eur: 25 },
      showToast: () => {},
    });
    await dom.nodes._afCreate.onclick();
    assert.equal(opened, 0, 'Darf nicht ungefragt drucken');
    assert.match(dom.getOverlay().innerHTML, /Jetzt drucken\?/);
    dom.nodes._afPrintSkip.onclick();
    assert.equal(await p1, true);
    assert.equal(opened, 0);

    // Fall 2: „Jetzt drucken“ — öffnet Druckfenster
    const p2 = offerAusfallrechnung({
      supabase: sb, apiBase: 'https://api.invalid/api',
      booking: { id: 'b2', lead_id: 'l1', customer_name: 'Test Patient' },
      reason: 'no_show', config: { ausfall_enabled: true, ausfall_amount_eur: 25 },
      showToast: () => {},
    });
    await dom.nodes._afCreate.onclick();
    assert.equal(opened, 0, 'Auch beim zweiten Mal erst nach Bestätigung drucken');
    dom.nodes._afPrintNow.onclick();
    assert.equal(await p2, true);
    assert.equal(opened, 1);
    assert.match(written, /AF-0009/);
    assert.equal(printed, 1);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.fetch = prevFetch;
  }
});
