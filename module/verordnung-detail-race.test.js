import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zeigeVerordnungDetail } from './verordnung-detail.js';

function makeFakeDom() {
  const heim = {
    id: 'rzMaskeHeim',
    children: [],
    appendChild(node) {
      if (node.parentElement && node.parentElement.children) {
        node.parentElement.children = node.parentElement.children.filter(c => c !== node);
      }
      node.parentElement = this;
      this.children.push(node);
      return node;
    },
  };
  const wrap = {
    id: 'rzMaskeWrap',
    dataset: {},
    parentElement: heim,
    querySelectorAll: () => [],
    querySelector: () => null,
    prepend() {},
    insertBefore() {},
    firstChild: null,
    appendChild() {},
    addEventListener() {},
    removeEventListener() {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    style: { setProperty() {} },
  };
  heim.children.push(wrap);

  let host = null;
  let html = '';
  let destroyedMask = false;

  const inhalt = {
    id: 'vordDetailContent',
    dataset: {},
    style: {},
    get innerHTML() { return html; },
    set innerHTML(val) {
      // Wenn #rzMaskeWrap noch im Host innerhalb von `inhalt` hängt, vernichtet
      // innerHTML das einzige Exemplar — genau der F5-Fehler.
      if (host && wrap.parentElement === host) {
        wrap.parentElement = null;
        host.children = [];
        destroyedMask = true;
      }
      html = String(val);
      host = html.includes('id="vordMaskeHost"') ? {
        id: 'vordMaskeHost',
        children: [],
        appendChild(node) {
          if (node.parentElement && node.parentElement.children) {
            node.parentElement.children = node.parentElement.children.filter(c => c !== node);
          }
          node.parentElement = this;
          this.children.push(node);
          return node;
        },
      } : null;
    },
    querySelector(sel) {
      if (sel === '#rzMaskeWrap') return (host && wrap.parentElement === host) ? wrap : null;
      if (sel === '#vordMaskeHost') return host;
      return null;
    },
    querySelectorAll: () => [],
  };

  const doc = {
    getElementById(id) {
      if (id === 'rzMaskeWrap') return destroyedMask ? null : wrap;
      if (id === 'rzMaskeHeim') return heim;
      return null;
    },
    createElement() {
      return {
        id: '', className: '', textContent: '', innerHTML: '', dataset: {},
        style: { setProperty() {} },
        setAttribute() {}, remove() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [],
      };
    },
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  return { doc, heim, wrap, inhalt, wasDestroyed: () => destroyedMask };
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('F5: zwei überlappende zeigeVerordnungDetail-Läufe zerstören #rzMaskeWrap nicht und alter Lauf überschreibt neuen nicht', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const dom = makeFakeDom();
  globalThis.document = dom.doc;
  globalThis.window = { GKV_LEISTUNGSKATALOG: null };

  try {
    const defA = deferred();
    const defB = deferred();
    const mkRx = (id, name) => ({
      id,
      owner_id: 'owner-1',
      status: 'completed',
      therapie_bereich: 'physio',
      ausstellungsdatum: '2026-12-01',
      anzahl_einheiten: 6,
      heilmittel: 'KG',
      icd10: 'M54.5',
      diagnosegruppe: 'WS2',
      verordnungsnummer: 1,
      leads: { id: 'p1', first_name: name, last_name: 'Test', patientennummer: 33 },
      prescription_sessions: [],
    });

    const sb = {
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
      from(table) {
        let eqId = null;
        const q = {
          select() { return q; },
          eq(col, val) { if (col === 'id') eqId = val; return q; },
          order() { return q; },
          maybeSingle() {
            if (table === 'prescriptions') {
              return eqId === 'rx-A' ? defA.promise : defB.promise;
            }
            return Promise.resolve({ data: { role: 'owner' }, error: null });
          },
        };
        return q;
      },
    };

    const laufA = zeigeVerordnungDetail({
      supabase: sb, quelle: 'physio', verordnungId: 'rx-A',
      inhalt: dom.inhalt, escapeHtml: String, bearbeitbar: true, rolle: 'owner',
    });
    const laufB = zeigeVerordnungDetail({
      supabase: sb, quelle: 'physio', verordnungId: 'rx-B',
      inhalt: dom.inhalt, escapeHtml: String, bearbeitbar: true, rolle: 'owner',
    });

    // Lauf B (neuer) wird zuerst fertig und bettet #rzMaskeWrap ein
    defB.resolve({ data: mkRx('rx-B', 'Neu'), error: null });
    const resB = await laufB;
    assert.equal(resB?.id, 'rx-B');
    assert.equal(dom.wrap.parentElement?.id, 'vordMaskeHost');

    // Danach trifft Lauf A (veraltet) ein — darf weder #rzMaskeWrap zerstören noch DOM überschreiben
    defA.resolve({ data: mkRx('rx-A', 'Alt'), error: null });
    const resA = await laufA;
    assert.equal(resA, null);
    assert.equal(dom.wasDestroyed(), false, '#rzMaskeWrap wurde durch veralteten Lauf zerstört');
    assert.ok(dom.doc.getElementById('rzMaskeWrap'), '#rzMaskeWrap muss im Dokument erhalten bleiben');
    assert.match(dom.inhalt.innerHTML, /Neu Test/);
    assert.doesNotMatch(dom.inhalt.innerHTML, /Alt Test/);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('F5: Fehlerpfad eines veralteten Laufs zerstört #rzMaskeWrap nicht', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const dom = makeFakeDom();
  globalThis.document = dom.doc;
  globalThis.window = { GKV_LEISTUNGSKATALOG: null };

  try {
    const defA = deferred();
    const defB = deferred();
    const sb = {
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
      from(table) {
        let eqId = null;
        const q = {
          select() { return q; },
          eq(col, val) { if (col === 'id') eqId = val; return q; },
          order() { return q; },
          maybeSingle() {
            if (table === 'prescriptions') return eqId === 'rx-A' ? defA.promise : defB.promise;
            return Promise.resolve({ data: { role: 'owner' }, error: null });
          },
        };
        return q;
      },
    };

    const laufA = zeigeVerordnungDetail({
      supabase: sb, quelle: 'physio', verordnungId: 'rx-A',
      inhalt: dom.inhalt, escapeHtml: String, bearbeitbar: true, rolle: 'owner',
    });
    const laufB = zeigeVerordnungDetail({
      supabase: sb, quelle: 'physio', verordnungId: 'rx-B',
      inhalt: dom.inhalt, escapeHtml: String, bearbeitbar: true, rolle: 'owner',
    });

    defB.resolve({
      data: {
        id: 'rx-B', owner_id: 'owner-1', status: 'completed', therapie_bereich: 'physio',
        ausstellungsdatum: '2026-12-01', anzahl_einheiten: 6, heilmittel: 'KG',
        leads: { id: 'p1', first_name: 'Bleibt', last_name: 'Da', patientennummer: 33 },
        prescription_sessions: [],
      },
      error: null,
    });
    await laufB;
    assert.equal(dom.wrap.parentElement?.id, 'vordMaskeHost');

    // Veralteter Lauf A schlägt fehl (Supabase-Error)
    defA.resolve({ data: null, error: { message: 'abgebrochen' } });
    await laufA;
    assert.equal(dom.wasDestroyed(), false, '#rzMaskeWrap wurde im Fehlerpfad zerstört');
    assert.match(dom.inhalt.innerHTML, /Bleibt Da/);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});
