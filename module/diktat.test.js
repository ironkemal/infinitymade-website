import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attachDiktat,
  getPreferredMimeType,
  formatDuration,
  insertTextAtCursor,
  DIKTAT_LEGAL_NOTICE,
  MIME_CANDIDATES
} from './diktat.js';

test('DIKTAT_LEGAL_NOTICE matches exact required German text (B3 Diktat-Ausnahme, legal-de)', () => {
  assert.equal(
    DIKTAT_LEGAL_NOTICE,
    'Ausnahme ohne vorherige Text-Vorschau: Ihre Sprache wird zur Umschrift direkt an Microsoft Azure (EU, Schweden) übertragen und von Praxura nicht gespeichert. Bitte keine Patientennamen, Diagnosen oder sensiblen Personendaten diktieren.'
  );
});

test('getPreferredMimeType: selects highest priority supported mime type', () => {
  // Supports all: picks first candidate
  const supportAll = () => true;
  assert.equal(getPreferredMimeType(supportAll), 'audio/webm;codecs=opus');

  // No webm, only ogg supported
  const supportOnlyOgg = (mime) => mime.startsWith('audio/ogg');
  assert.equal(getPreferredMimeType(supportOnlyOgg), 'audio/ogg;codecs=opus');

  // Only mp4 supported
  const supportOnlyMp4 = (mime) => mime === 'audio/mp4';
  assert.equal(getPreferredMimeType(supportOnlyMp4), 'audio/mp4');

  // Nothing supported: defaults to audio/webm
  const supportNone = () => false;
  assert.equal(getPreferredMimeType(supportNone), 'audio/webm');

  // No checker function: defaults to audio/webm
  assert.equal(getPreferredMimeType(null), 'audio/webm');
});

test('formatDuration: formats seconds accurately as M:SS', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(5), '0:05');
  assert.equal(formatDuration(9), '0:09');
  assert.equal(formatDuration(10), '0:10');
  assert.equal(formatDuration(59), '0:59');
  assert.equal(formatDuration(60), '1:00');
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(119), '1:59');
  assert.equal(formatDuration(120), '2:00');
  assert.equal(formatDuration(180), '3:00');
  // Bounds & non-number handling
  assert.equal(formatDuration(-10), '0:00');
  assert.equal(formatDuration(NaN), '0:00');
  assert.equal(formatDuration('65'), '1:05');
});

test('insertTextAtCursor: inserts text at cursor position and returns selection bounds', () => {
  // 1. Insert in empty text
  const res1 = insertTextAtCursor('', 0, 0, 'Hallo Praxis');
  assert.equal(res1.newText, 'Hallo Praxis');
  assert.equal(res1.selectionStart, 0);
  assert.equal(res1.selectionEnd, 12);

  // 2. Insert at middle cursor
  const original = 'Guten Tag, wie geht es?';
  const insert = 'schönen ';
  const res2 = insertTextAtCursor(original, 6, 6, insert);
  assert.equal(res2.newText, 'Guten schönen Tag, wie geht es?');
  assert.equal(res2.selectionStart, 6);
  assert.equal(res2.selectionEnd, 6 + insert.length);
  assert.equal(res2.newText.slice(res2.selectionStart, res2.selectionEnd), insert);

  // 3. Replace selected text
  const res3 = insertTextAtCursor('Liebe Kollegin', 6, 14, 'Freundin');
  assert.equal(res3.newText, 'Liebe Freundin');
  assert.equal(res3.selectionStart, 6);
  assert.equal(res3.selectionEnd, 14);

  // 4. Undefined/null cursor appends to the end
  const res4 = insertTextAtCursor('Text davor', undefined, undefined, ' und danach');
  assert.equal(res4.newText, 'Text davor und danach');
  assert.equal(res4.selectionStart, 10);
  assert.equal(res4.selectionEnd, 21);
});

function makeMiniDom() {
  const makeEl = (tag) => {
    const listeners = new Map();
    const classes = new Set();
    const attrs = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      children: [],
      parentNode: null,
      style: {},
      hidden: false,
      disabled: false,
      title: '',
      textContent: '',
      value: '',
      selectionStart: 0,
      selectionEnd: 0,
      _innerHTML: '',
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
      classList: {
        add: (...cs) => cs.forEach(c => classes.add(c)),
        remove: (...cs) => cs.forEach(c => classes.delete(c)),
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      dispatchEvent: (ev) => {
        for (const fn of (listeners.get(ev.type) || [])) fn(ev);
      },
      appendChild: (child) => { child.parentNode = el; el.children.push(child); return child; },
      insertBefore: (child) => { child.parentNode = el; el.children.push(child); return child; },
      remove: () => {
        if (el.parentNode) el.parentNode.children = el.parentNode.children.filter(c => c !== el);
      },
      closest: () => null,
      focus: () => {},
      setSelectionRange: () => {},
      querySelector: (sel) => {
        const cls = sel.startsWith('.') ? sel.slice(1) : null;
        const walk = (node) => {
          for (const c of node.children) {
            if (cls && c.classList.contains(cls)) return c;
            const deep = walk(c);
            if (deep) return deep;
          }
          return null;
        };
        return walk(el);
      },
      get innerHTML() { return el._innerHTML; },
      set innerHTML(html) {
        el._innerHTML = String(html);
        // Für den Schließen-Knopf im DSGVO-Hinweis ein echtes Kindelement anlegen
        if (el._innerHTML.includes('diktat-notice-close')) {
          const closeBtn = makeEl('button');
          closeBtn.className = 'diktat-notice-close';
          el.appendChild(closeBtn);
        }
      },
    };
    return el;
  };

  const doc = { createElement: (t) => makeEl(t) };
  const root = makeEl('div');
  const textarea = makeEl('textarea');
  textarea.ownerDocument = doc;
  root.appendChild(textarea);
  return { doc, root, textarea };
}

test('B3 legal-de: Diktat-Ausnahmehinweis erscheint bei jedem Aufnahmestart und wird nicht dauerhaft per localStorage unterdrückt', async () => {
  const { textarea } = makeMiniDom();
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };

  const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const origMR = globalThis.MediaRecorder;
  let lastRecorder = null;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } },
  });
  globalThis.MediaRecorder = class FakeRecorder {
    constructor() { this.state = 'inactive'; lastRecorder = this; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.onstop?.(); }
  };

  try {
    const ctrl = attachDiktat(textarea, {
      diktat_verfuegbar: true,
      localStorageImpl: storage,
      getToken: async () => 'synthetic',
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ text: 'Test' }) }),
    });
    const wrapper = textarea.parentNode;
    const notice = wrapper.children.find(c => c.classList.contains('diktat-notice'));
    assert.equal(notice.hidden, true, 'vor dem ersten Diktat verborgen');

    await ctrl.start();
    assert.equal(notice.hidden, false, 'DSGVO-Ausnahmehinweis muss beim Diktat sichtbar sein');
    assert.equal(storage.getItem('praxura_diktat_hinweis_gesehen'), null, 'nicht dauerhaft in localStorage merken');

    ctrl.cancel();
    const closeBtn = notice.querySelector('.diktat-notice-close');
    closeBtn.dispatchEvent({ type: 'click', stopPropagation() {} });
    assert.equal(notice.hidden, true);
    assert.equal(storage.getItem('praxura_diktat_hinweis_gesehen'), null, 'Schließen darf nicht dauerhaft speichern');

    await ctrl.start();
    assert.equal(notice.hidden, false, 'beim nächsten Aufnahmestart erneut sichtbar');
    ctrl.cancel();
    const btn = wrapper.children.find(c => c.classList.contains('diktat-controls'))?.children.find(c => c.classList.contains('diktat-btn'));
    assert.ok(btn?.title?.includes('Ausnahme ohne Text-Vorschau'), 'resetToIdle muss den Diktat-Ausnahmehinweis am Button erhalten');
    ctrl.dispose();
  } finally {
    if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
    else delete globalThis.navigator;
    if (origMR === undefined) delete globalThis.MediaRecorder;
    else globalThis.MediaRecorder = origMR;
  }
});

test('Befund D: Transkriptionsfehler zeigt sichtbaren Hinweis und wird nicht durch finally überschrieben', async () => {
  const { textarea } = makeMiniDom();
  const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const origMR = globalThis.MediaRecorder;
  const origSetTimeout = globalThis.setTimeout;
  const pendingTimers = [];

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } },
  });
  globalThis.MediaRecorder = class FakeRecorder {
    constructor() { this.state = 'inactive'; }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3])]) });
      this.onstop?.();
    }
  };
  globalThis.setTimeout = (fn) => { pendingTimers.push(fn); return pendingTimers.length; };

  try {
    const ctrl = attachDiktat(textarea, {
      diktat_verfuegbar: true,
      localStorageImpl: { getItem: () => '1', setItem() {} },
      getToken: async () => 'synthetic',
      fetchImpl: async () => ({ ok: false, status: 413, json: async () => ({ error: 'raw-secret' }) }),
    });
    const wrapper = textarea.parentNode;
    const btn = wrapper.querySelector('.diktat-btn');

    await ctrl.start();
    ctrl.stop();
    await new Promise(r => origSetTimeout(r, 20));

    const toast = wrapper.querySelector('.diktat-toast');
    assert.ok(toast, 'Fehler-Toast muss sichtbar bleiben');
    assert.match(toast.textContent, /10 MB/);
    assert.equal(toast.textContent.includes('raw-secret'), false, 'Rohfehler darf nie in die UI');
    assert.equal(btn.disabled, true, 'Unavailable-Zustand darf nicht sofort von finally gelöscht werden');
    assert.equal(btn.classList.contains('is-unavailable'), true);

    pendingTimers.forEach(fn => fn());
    assert.equal(btn.disabled, false, 'nach Ablauf des Timers wieder bedienbar');
    assert.equal(btn.classList.contains('is-unavailable'), false);
    ctrl.dispose();
  } finally {
    globalThis.setTimeout = origSetTimeout;
    if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
    else delete globalThis.navigator;
    if (origMR === undefined) delete globalThis.MediaRecorder;
    else globalThis.MediaRecorder = origMR;
  }
});
