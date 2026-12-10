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

test('panel-verlauf: abgelehnter Wechsel (Rückfrage abgebrochen) stellt die Adresse wieder her', async () => {
  const listeners = new Map();
  const stack = [{ url: '/dashboard.html', state: null }];
  let idx = 0;
  const gos = [];
  const win = {
    location: {
      pathname: '/dashboard.html', search: '',
      get hash() { const u = stack[idx].url; const p = u.indexOf('#'); return p >= 0 ? u.slice(p) : ''; },
    },
    history: {
      get state() { return stack[idx].state; },
      pushState(st, _t, url) { stack.splice(idx + 1); stack.push({ url, state: st }); idx = stack.length - 1; },
      replaceState(st, _t, url) { stack[idx] = { url, state: st }; },
      go(n) { gos.push(n); idx += n; },
    },
    addEventListener(ev, fn) { listeners.set(ev, fn); },
  };
  let aktiv = 'overview';
  let erlaubt = true;
  const verlauf = erstellePanelVerlauf({
    win, existiert: (id) => ['overview', 'team', 'kunden'].includes(id), getAktiv: () => aktiv,
    wechslePanel: async (id) => { if (!erlaubt) return; aktiv = id; verlauf.merkePanel(id); },
  });
  verlauf.verdrahte();
  aktiv = 'team'; verlauf.merkePanel('team');
  assert.equal(win.location.hash, '#team');

  // Browser-Zurück, Rückfrage abgebrochen → Team bleibt, Adresse springt zurück auf #team.
  // Chrome feuert dabei popstate UND hashchange: nur EINE Rückfrage, Rückstellung trotzdem.
  erlaubt = false;
  idx = 0;
  listeners.get('popstate')();
  listeners.get('hashchange')();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(aktiv, 'team');
  assert.deepEqual(gos, [1]);
  assert.equal(win.location.hash, '#team');

  // Adresse von Hand geändert (neuer Eintrag), abgelehnt → Eintrag zeigt wieder #team
  win.history.pushState(null, '', '/dashboard.html#kunden');
  listeners.get('hashchange')();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(aktiv, 'team');
  assert.equal(win.location.hash, '#team');

  // Erlaubt → normaler Wechsel
  erlaubt = true;
  idx = 0;
  listeners.get('popstate')();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(aktiv, 'overview');
});

test('panel-verlauf: Zurück feuert popstate + hashchange → eine Rückfrage, nach Abbrechen wieder #team', async () => {
  const listeners = new Map();
  const stack = [{ url: '/dashboard.html#kunden', state: null }];
  let idx = 0;
  const gos = [];
  const win = {
    location: {
      pathname: '/dashboard.html', search: '',
      get hash() { const u = stack[idx].url; const p = u.indexOf('#'); return p >= 0 ? u.slice(p) : ''; },
    },
    history: {
      get state() { return stack[idx].state; },
      pushState(st, _t, url) { stack.splice(idx + 1); stack.push({ url, state: st }); idx = stack.length - 1; },
      replaceState(st, _t, url) { stack[idx] = { url, state: st }; },
      go(n) { gos.push(n); idx += n; },
    },
    addEventListener(ev, fn) { listeners.set(ev, fn); },
  };
  let aktiv = 'kunden';
  let rueckfragen = 0;
  let antworte = () => {};
  let fragen = false;
  const verlauf = erstellePanelVerlauf({
    win, existiert: (id) => ['overview', 'team', 'kunden'].includes(id), getAktiv: () => aktiv,
    wechslePanel: async (id) => {
      if (fragen) {
        rueckfragen += 1;
        const ok = await new Promise((r) => { antworte = r; });
        if (!ok) return;
      }
      aktiv = id; verlauf.merkePanel(id);
    },
  });
  verlauf.verdrahte();
  await verlauf.startPanelAusUrl();
  aktiv = 'team'; verlauf.merkePanel('team');
  assert.equal(win.location.hash, '#team');

  fragen = true;
  idx = 0; // Browser-Zurück auf #kunden
  listeners.get('popstate')();
  listeners.get('hashchange')();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(rueckfragen, 1, 'nur eine Rückfrage');
  antworte(false); // „Weiter bearbeiten“
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(aktiv, 'team');
  assert.deepEqual(gos, [1]);
  assert.equal(win.location.hash, '#team');

  idx = 0; // nochmal zurück, diesmal verwerfen
  listeners.get('popstate')();
  listeners.get('hashchange')();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(rueckfragen, 2);
  antworte(true);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(aktiv, 'kunden');
  assert.equal(win.location.hash, '#kunden');
  assert.deepEqual(gos, [1]);
});
