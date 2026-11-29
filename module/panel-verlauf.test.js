import { test } from 'node:test';
import assert from 'node:assert/strict';
import { panelAusHash, urlFuerPanel, erstellePanelVerlauf } from './panel-verlauf.js';

test('F-08 panelAusHash & urlFuerPanel: #ueberblick, clean overview, ungültige Hashes -> overview', () => {
  const existiert = (id) => ['overview', 'ueberblick', 'calendar', 'team'].includes(id);
  assert.equal(panelAusHash('', { existiert }), 'overview');
  assert.equal(panelAusHash('#overview', { existiert }), 'overview');
  assert.equal(panelAusHash('#ueberblick', { existiert }), 'ueberblick');
  assert.equal(panelAusHash('#CALENDAR', { existiert }), 'calendar');
  assert.equal(panelAusHash('#unbekannt', { existiert }), 'overview');
  assert.equal(panelAusHash('#../evil', { existiert }), 'overview');

  assert.equal(urlFuerPanel('overview', { pathname: '/dashboard.html', search: '' }), '/dashboard.html');
  assert.equal(urlFuerPanel('ueberblick', { pathname: '/dashboard.html', search: '' }), '/dashboard.html#ueberblick');
  assert.equal(urlFuerPanel('team', { pathname: '/dashboard.html', search: '?design=alt' }), '/dashboard.html?design=alt#team');
});

test('F-08 erstellePanelVerlauf: pushState, Reload (#ueberblick) und Zurück (popstate) ohne Endlosschleife', async () => {
  const listeners = new Map();
  const stack = [{ url: '/dashboard.html', state: null }];
  let idx = 0;
  const win = {
    location: {
      pathname: '/dashboard.html',
      search: '',
      get hash() {
        const u = stack[idx].url;
        const p = u.indexOf('#');
        return p >= 0 ? u.slice(p) : '';
      },
    },
    history: {
      pushState(st, _title, url) {
        stack.splice(idx + 1);
        stack.push({ url, state: st });
        idx = stack.length - 1;
      },
    },
    addEventListener(ev, fn) { listeners.set(ev, fn); },
  };

  let aktiv = 'overview';
  const wechsel = [];
  const exist = (id) => ['overview', 'ueberblick', 'team'].includes(id);
  const verlauf = erstellePanelVerlauf({
    win,
    existiert: exist,
    getAktiv: () => aktiv,
    wechslePanel: async (id) => {
      aktiv = id;
      wechsel.push(id);
      verlauf.merkePanel(id);
    },
  });
  verlauf.verdrahte();

  // Einstieg ohne Hash -> bleibt overview, kein pushState
  assert.equal(await verlauf.startPanelAusUrl(), 'overview');
  assert.equal(stack.length, 1);

  // Wechsel zu Überblick -> URL erhält #ueberblick
  aktiv = 'ueberblick';
  verlauf.merkePanel('ueberblick');
  assert.equal(win.location.hash, '#ueberblick');
  assert.equal(stack.length, 2);

  // Browser-Zurück (popstate auf Index 0 -> overview) darf keinen neuen History-Eintrag anlegen
  idx = 0;
  listeners.get('popstate')();
  await Promise.resolve();
  assert.equal(aktiv, 'overview');
  assert.equal(stack.length, 2);

  // Reload auf #ueberblick -> startet direkt im Überblick
  idx = 1;
  aktiv = 'overview';
  assert.equal(await verlauf.startPanelAusUrl(), 'ueberblick');
  assert.equal(aktiv, 'ueberblick');
  assert.equal(stack.length, 2);

  // Bereits aktiv (z. B. nach handleGmailCallback) -> kein Doppelaufruf von wechslePanel
  const anzahlVorher = wechsel.length;
  assert.equal(await verlauf.startPanelAusUrl(), 'ueberblick');
  assert.equal(wechsel.length, anzahlVorher);
});

// Einstellungen-Bereiche als Unterpfad (23.11.2026): #settings/konto → Panel settings, Unterpfad bleibt stehen.
import { panelAusHash as _pah, erstellePanelVerlauf as _epv } from './panel-verlauf.js';
test('panelAusHash: Unterpfad gehört dem Panel', () => {
  assert.equal(_pah('#settings/konto', { existiert: () => true }), 'settings');
  assert.equal(_pah('#settings/<x>', { existiert: () => true }), 'settings');
});
test('merkePanel überschreibt #settings/<bereich> nicht mit #settings', async () => {
  const pushes = [];
  const win = { location: { pathname: '/dashboard.html', search: '', hash: '#settings/konto' }, history: { pushState: (...a) => pushes.push(a) }, addEventListener() {} };
  const v = _epv({ wechslePanel: async () => {}, getAktiv: () => 'overview', existiert: () => true, win });
  v.merkePanel?.('settings');
  assert.deepEqual(pushes, []);
});

test('panel-verlauf: kannZurueck, vorherigesPanel und geheZurueck synchron mit history.back()', async () => {
  const listeners = new Map();
  const stack = [{ url: '/dashboard.html', state: null }];
  let idx = 0;
  let backCalls = 0;
  const win = {
    location: {
      pathname: '/dashboard.html',
      search: '',
      get hash() {
        const u = stack[idx].url;
        const p = u.indexOf('#');
        return p >= 0 ? u.slice(p) : '';
      },
    },
    history: {
      get state() { return stack[idx].state; },
      pushState(st, _title, url) {
        stack.splice(idx + 1);
        stack.push({ url, state: st });
        idx = stack.length - 1;
      },
      back() {
        backCalls += 1;
        if (idx > 0) {
          idx -= 1;
          listeners.get('popstate')?.();
        }
      },
    },
    addEventListener(ev, fn) { listeners.set(ev, fn); },
  };

  let aktiv = 'overview';
  let aenderungen = 0;
  const exist = (id) => ['overview', 'kunden', 'calendar', 'settings'].includes(id);
  const v = erstellePanelVerlauf({
    win,
    existiert: exist,
    getAktiv: () => aktiv,
    wechslePanel: async (id) => {
      aktiv = id;
      v.merkePanel(id);
    },
  });
  v.verdrahte();
  const unsub = v.onAenderung(() => { aenderungen += 1; });

  assert.equal(v.kannZurueck(), false);
  assert.equal(v.vorherigesPanel(), null);

  aktiv = 'kunden';
  v.merkePanel('kunden');
  assert.equal(v.kannZurueck(), true);
  assert.equal(v.vorherigesPanel(), 'overview');

  aktiv = 'calendar';
  v.merkePanel('calendar');
  assert.equal(v.vorherigesPanel(), 'kunden');

  assert.equal(await v.geheZurueck(), true);
  await Promise.resolve();
  assert.equal(backCalls, 1);
  assert.equal(aktiv, 'kunden');
  assert.equal(v.vorherigesPanel(), 'overview');

  assert.equal(await v.geheZurueck(), true);
  await Promise.resolve();
  assert.equal(aktiv, 'overview');
  assert.equal(v.kannZurueck(), false);
  assert.ok(aenderungen >= 4);
  unsub();
});

test('panel-verlauf: Deep-Link ohne Verlauf fällt bei geheZurueck auf overview zurück', async () => {
  const win = {
    location: { pathname: '/dashboard.html', search: '', hash: '#settings' },
    history: { pushState() {}, back() { throw new Error('darf ohne vorherigen Eintrag nicht aufgerufen werden'); } },
    addEventListener() {},
  };
  let aktiv = 'overview';
  const v = erstellePanelVerlauf({
    win,
    existiert: (id) => ['overview', 'settings'].includes(id),
    getAktiv: () => aktiv,
    wechslePanel: async (id) => { aktiv = id; },
  });
  await v.startPanelAusUrl();
  assert.equal(aktiv, 'settings');
  assert.equal(v.kannZurueck(), true);
  assert.equal(v.vorherigesPanel(), 'overview');
  assert.equal(await v.geheZurueck(), true);
  assert.equal(aktiv, 'overview');
  assert.equal(v.kannZurueck(), false);
});
