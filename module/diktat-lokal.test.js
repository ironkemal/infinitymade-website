// Lokales Diktat der Box (24.12.2026): WAV-Wandlung, eigener Hinweis, Notizfelder, Schutz vor falschem Patienten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kodiereWav, mischeMono } from './diktat-wav.js';
import { attachDiktat, setzeDiktatLokal, verdrahteNotizDiktat, DIKTAT_LOKAL_HINWEIS, DIKTAT_LEGAL_NOTICE } from './diktat.js';
import { getKiConfig } from './ki-client.js';

test('kodiereWav: Kopf und Werte stimmen, Übersteuerung wird begrenzt', () => {
  const b = Buffer.from(kodiereWav(new Float32Array([0, 1, -1, 2])));
  assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 16), 'RIFFWAVEfmt ');
  assert.deepEqual([b.readUInt16LE(20), b.readUInt16LE(22), b.readUInt32LE(24), b.readUInt16LE(34), b.readUInt32LE(40)], [1, 1, 16000, 16, 8]);
  assert.deepEqual([44, 46, 48, 50].map((o) => b.readInt16LE(o)), [0, 32767, -32768, 32767]);
  assert.deepEqual([...mischeMono([new Float32Array([1, 0]), new Float32Array([0, 0.5])])], [0.5, 0.25]);
});

/** @param {string} tag @param {any} doc @returns {any} */
function element(tag, doc) {
  const klassen = new Set(); /** @type {Map<string, Function[]>} */ const hoerer = new Map();
  /** @type {any} */ const el = {
    tagName: tag.toUpperCase(), ownerDocument: doc, children: [], parentNode: null, style: {}, hidden: false, disabled: false, readOnly: false,
    isConnected: true, title: '', textContent: '', value: '', selectionStart: 0, selectionEnd: 0, innerHTML: '',
    set className(/** @type {string} */ v) { klassen.clear(); v.split(' ').filter(Boolean).forEach((c) => klassen.add(c)); },
    classList: { add: (/** @type {string[]} */ ...c) => c.forEach((x) => klassen.add(x)), remove: (/** @type {string[]} */ ...c) => c.forEach((x) => klassen.delete(x)), contains: (/** @type {string} */ c) => klassen.has(c) },
    setAttribute() {}, addEventListener(/** @type {string} */ e, /** @type {Function} */ f) { hoerer.set(e, [...(hoerer.get(e) || []), f]); },
    dispatchEvent(/** @type {any} */ e) { (hoerer.get(e.type) || []).forEach((f) => f(e)); },
    appendChild(/** @type {any} */ k) { k.parentNode = el; el.children.push(k); return k; },
    insertBefore(/** @type {any} */ k) { return el.appendChild(k); },
    remove() { if (el.parentNode) el.parentNode.children = el.parentNode.children.filter((/** @type {any} */ c) => c !== el); },
    closest: (/** @type {string} */ s) => (s === '.diktat-wrap' && el.parentNode?.classList.contains('diktat-wrap') ? el.parentNode : null),
    querySelector: () => null, focus() {}, setSelectionRange() {},
    finde(/** @type {string} */ k) { for (const c of el.children) { if (c.classList.contains(k)) return c; const t = c.finde(k); if (t) return t; } return null; },
  };
  return el;
}

/** @param {(h: any) => Promise<void>} fn */
async function mitBrowser(fn) {
  const alt = { nav: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), mr: globalThis.MediaRecorder, oac: globalThis.OfflineAudioContext };
  /** @type {any} */ const felder = {};
  /** @type {any} */ const doc = { createElement: (/** @type {string} */ t) => element(t, doc), getElementById: (/** @type {string} */ id) => felder[id] || null };
  const feld = (/** @type {string} */ id) => { const wurzel = element('div', doc); const t = element('textarea', doc); wurzel.appendChild(t); felder[id] = t; return t; };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } } });
  /** @type {any} */ (globalThis).MediaRecorder = class { state = 'inactive'; start() { this.state = 'recording'; } stop() { this.state = 'inactive'; queueMicrotask(() => { /** @type {any} */ (this).ondataavailable?.({ data: new Blob(['ton']) }); /** @type {any} */ (this).onstop?.(); }); } };
  /** @type {any} */ (globalThis).OfflineAudioContext = class { async decodeAudioData() { return { numberOfChannels: 1, getChannelData: () => new Float32Array(1600) }; } };
  try { await fn({ doc, felder, feld }); } finally {
    if (alt.nav) Object.defineProperty(globalThis, 'navigator', alt.nav);
    globalThis.MediaRecorder = alt.mr; globalThis.OfflineAudioContext = alt.oac;
  }
}
const warte = () => new Promise((r) => setTimeout(r, 30));

test('lokal: sendet WAV, zeigt den eigenen Hinweis und jede angepasste Schreibweise', async () => {
  await mitBrowser(async ({ feld }) => {
    const t = feld('x'); /** @type {any[]} */ const rufe = [];
    const c = attachDiktat(t, { diktat_verfuegbar: true, diktat_lokal: true, getToken: async () => 'synthetisch',
      fetchImpl: async (/** @type {string} */ url, /** @type {any} */ init) => { rufe.push({ url, init }); return Response.json({ text: 'Lasègue positiv', korrekturen: [{ gehoert: 'Lasege', ersetzt: 'Lasègue' }] }); } });
    const wrap = t.parentNode;
    const hinweis = wrap.finde('diktat-notice');
    assert.ok(hinweis.innerHTML.includes(DIKTAT_LOKAL_HINWEIS) && !hinweis.innerHTML.includes('Azure'));
    assert.doesNotMatch(wrap.finde('diktat-btn').title, /Azure/);
    await c.start(); c.stop(); await warte();
    assert.equal(rufe[0].init.headers['Content-Type'], 'audio/wav');
    assert.equal(rufe[0].init.body.size, 44 + 3200);
    assert.equal(t.value, 'Lasègue positiv');
    const k = wrap.finde('diktat-korrekturen');
    assert.equal(k.hidden, false);
    assert.match(k.textContent, /„Lasege“ → „Lasègue“/);
    c.dispose();
  });
});

test('Notizfeld: Knopf nur bei lokalem Diktat; Wechsel auf die Cloud nimmt ihn wieder weg', async () => {
  await mitBrowser(async ({ doc, feld }) => {
    const t = feld('notesTherapist');
    setzeDiktatLokal({ document: doc, diktat_verfuegbar: true, diktat_lokal: false });
    assert.equal(t._diktatAttached, undefined);
    setzeDiktatLokal({ document: doc, diktat_verfuegbar: true, diktat_lokal: true });
    assert.equal(t._diktatAttached, true);
    const spaet = feld('podBehNotizen');
    verdrahteNotizDiktat('podBehNotizen');
    assert.equal(spaet._diktatAttached, true);
    setzeDiktatLokal({ document: doc, diktat_verfuegbar: false, diktat_lokal: false });
    assert.equal(t._diktatAttached, false);
  });
});

test('Patient gewechselt, während umgewandelt wird: Text landet nicht in der fremden Akte', async () => {
  await mitBrowser(async ({ doc, felder, feld }) => {
    const t = feld('notesTherapist'); felder.notesPatient = { value: 'A' };
    /** @type {(r: Response) => void} */ let antworte = () => {};
    setzeDiktatLokal({ document: doc, diktat_verfuegbar: true, diktat_lokal: true, getToken: async () => 's', fetchImpl: () => new Promise((r) => { antworte = r; }) });
    const c = t._diktatController;
    await c.start(); c.stop(); await warte();
    felder.notesPatient.value = 'B'; t.value = 'Notiz von B';
    antworte(Response.json({ text: 'gehört zu A' })); await warte();
    assert.equal(t.value, 'Notiz von B');
    assert.match(t.parentNode.finde('diktat-toast').textContent, /gewechselt/);
  });
});

test('Abbruch: es wird weder gesendet noch später eingefügt', async () => {
  await mitBrowser(async ({ feld }) => {
    const t = feld('x'); let rufe = 0; /** @type {(r: Response) => void} */ let antworte = () => {};
    const c = attachDiktat(t, { diktat_lokal: true, diktat_verfuegbar: true, getToken: async () => 's', fetchImpl: () => { rufe++; return new Promise((r) => { antworte = r; }); } });
    await c.start(); c.cancel(); await warte();
    assert.equal(rufe, 0);
    await c.start(); c.stop(); await warte();
    assert.equal(rufe, 1);
    c.cancel(); antworte(Response.json({ text: 'zu spät' })); await warte();
    assert.equal(t.value, '');
    assert.equal(t.parentNode.finde('diktat-btn').disabled, false);
  });
});

test('Einstellung wechselt Cloud → lokal: Hinweis wird ausgetauscht', async () => {
  await mitBrowser(async ({ feld }) => {
    const t = feld('x');
    attachDiktat(t, { diktat_verfuegbar: true });
    assert.ok(t.parentNode.finde('diktat-notice').innerHTML.includes(DIKTAT_LEGAL_NOTICE));
    attachDiktat(t, { diktat_verfuegbar: true, diktat_lokal: true });
    assert.ok(t.parentNode.finde('diktat-notice').innerHTML.includes(DIKTAT_LOKAL_HINWEIS));
    assert.equal(t.parentNode.children.filter((/** @type {any} */ c) => c.classList.contains('diktat-controls')).length, 1);
  });
});

test('getKiConfig: lokales Diktat ist auch bei ausgeschalteter Cloud-KI verfügbar, ohne sonst etwas freizugeben', async () => {
  const cfg = await getKiConfig({ getToken: async () => 't', isOwner: () => true, fetchImpl: async () => Response.json({ success: true, active: false, mode: 'aus', diktat_verfuegbar: true, diktat_lokal: true, diktat_lokal_eingebaut: true }) });
  assert.equal(cfg.effective, false);
  assert.equal(cfg.diktat_verfuegbar, true);
  assert.equal(cfg.diktat_lokal, true);
  assert.equal(cfg.capabilities.mailDraft, false);
  const cloud = await getKiConfig({ getToken: async () => 't', isOwner: () => true, fetchImpl: async () => Response.json({ success: true, active: false, mode: 'aus', diktat_verfuegbar: true }) });
  assert.equal(cloud.diktat_verfuegbar, false);
});
