import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  panelName,
  ermittleZurueckSchritt,
  erstelleBlockVerlauf,
} from './zurueck-navigation.js';

function fakeEl({ id = '', hidden = false, display = '', text = '', onClick = null, selectors = {}, attrs = {} } = {}) {
  return {
    id,
    hidden,
    style: { display },
    textContent: text,
    click() { if (onClick) onClick(); },
    querySelector(sel) { return selectors[sel] || null; },
    querySelectorAll(sel) {
      const v = selectors[sel];
      return Array.isArray(v) ? v : (v ? [v] : []);
    },
    getAttribute(name) { return attrs[name] ?? null; },
  };
}

function fakeDoc({ byId = {}, activePanel = null, modalOverlays = [], selectors = {} } = {}) {
  return {
    getElementById(id) { return byId[id] || null; },
    querySelector(sel) {
      if (sel === '.panel.active') return activePanel;
      return selectors[sel] || null;
    },
    querySelectorAll(sel) {
      if (sel === '.modal-overlay:not([hidden])') return modalOverlays;
      const v = selectors[sel];
      return Array.isArray(v) ? v : (v ? [v] : []);
    },
  };
}

test('panelName liefert lesbare deutsche Namen und Fallback', () => {
  assert.equal(panelName('kunden'), 'Patienten');
  assert.equal(panelName('settings'), 'Einstellungen');
  assert.equal(panelName('overview'), 'Überblick');
  assert.equal(panelName(''), 'Überblick');
  assert.equal(panelName('unbekannt'), 'unbekannt');
});

test('Priorität: oberstes Modal schließt vor Drawer, Detailblock und Panel', () => {
  let closedTop = 0;
  let closedDrawer = 0;
  let panelBack = 0;

  const modal1 = fakeEl({ id: 'leadModal', selectors: { '.modal-title': { textContent: 'Patient' }, '.modal-close': fakeEl() } });
  const modal2Close = fakeEl({ onClick: () => { closedTop += 1; } });
  const modal2 = fakeEl({ id: 'rezeptModal', selectors: { '.modal-title': { textContent: 'Verordnung' }, '.modal-close': modal2Close } });
  const drawer = fakeEl({ id: 'bkActionModal', display: 'flex', selectors: { '.modal-close[data-modal="bkActionModal"]': fakeEl({ onClick: () => { closedDrawer += 1; } }) } });

  const doc = fakeDoc({
    byId: { bkActionModal: drawer },
    modalOverlays: [modal1, modal2],
    selectors: { '.modal-close[data-modal="rezeptModal"]': modal2Close },
  });

  const schritt = ermittleZurueckSchritt({
    doc,
    win: null,
    panelVerlauf: { kannZurueck: () => true, vorherigesPanel: () => 'overview', geheZurueck: () => { panelBack += 1; return true; } },
  });

  assert.equal(schritt?.art, 'modal');
  assert.match(schritt?.label || '', /Verordnung/);
  schritt.ausfuehren();
  assert.equal(closedTop, 1);
  assert.equal(closedDrawer, 0);
  assert.equal(panelBack, 0);
});

test('Kalender-Seitenpanel (#bkActionModal) schließt vor Panel-Wechsel', () => {
  let closed = 0;
  const closeBtn = fakeEl({ onClick: () => { closed += 1; } });
  const drawer = fakeEl({
    id: 'bkActionModal',
    display: 'flex',
    selectors: { '.modal-close[data-modal="bkActionModal"]': closeBtn },
  });
  const doc = fakeDoc({ byId: { bkActionModal: drawer } });

  const schritt = ermittleZurueckSchritt({
    doc,
    win: null,
    panelVerlauf: { kannZurueck: () => true, vorherigesPanel: () => 'overview', geheZurueck: () => true },
  });

  assert.equal(schritt?.art, 'drawer');
  assert.equal(schritt?.label, 'Zurück zum Kalender');
  schritt.ausfuehren();
  assert.equal(closed, 1);
});

test('Detailblöcke: Team-Detail und Rechnungs-Editor werden vor Panel-Verlauf geschlossen', () => {
  let empBack = 0;
  const teamPanel = fakeEl({ id: 'panel-team' });
  const teamDetail = fakeEl({ id: 'teamDetailView', hidden: false });
  const empDetailBack = fakeEl({ id: 'empDetailBack', onClick: () => { empBack += 1; } });

  const teamSchritt = ermittleZurueckSchritt({
    doc: fakeDoc({ activePanel: teamPanel, byId: { teamDetailView: teamDetail, empDetailBack } }),
    win: null,
    panelVerlauf: { kannZurueck: () => true, vorherigesPanel: () => 'overview', geheZurueck: () => true },
  });
  assert.equal(teamSchritt?.art, 'detail');
  teamSchritt.ausfuehren();
  assert.equal(empBack, 1);

  let invCancel = 0;
  const invPanel = fakeEl({ id: 'panel-rechnungen' });
  const invEditor = fakeEl({ id: 'invEditor', hidden: false });
  const invCancelBtn = fakeEl({ id: 'invCancelBtn', onClick: () => { invCancel += 1; } });

  const invSchritt = ermittleZurueckSchritt({
    doc: fakeDoc({ activePanel: invPanel, byId: { invEditor, invCancelBtn } }),
    win: null,
    panelVerlauf: { kannZurueck: () => true, vorherigesPanel: () => 'overview', geheZurueck: () => true },
  });
  assert.equal(invSchritt?.art, 'detail');
  invSchritt.ausfuehren();
  assert.equal(invCancel, 1);
});

test('Abrechnung: permanente #abDetailPanel ohne aktive Zeile fällt auf Einstieg-Zurück weiter', () => {
  let einstiegClicked = 0;
  const einstiegBtn = fakeEl({ onClick: () => { einstiegClicked += 1; } });
  const abPanel = fakeEl({
    id: 'panel-abrechnung',
    selectors: { '[data-ab-goto="einstieg"]': [einstiegBtn] },
  });
  const abDetail = fakeEl({ id: 'abDetailPanel', hidden: false });
  const abDetailClose = fakeEl({ id: 'abDetailClose', hidden: false });

  const schritt = ermittleZurueckSchritt({
    doc: fakeDoc({ activePanel: abPanel, byId: { abDetailPanel: abDetail, abDetailClose } }),
    win: null,
    panelVerlauf: { kannZurueck: () => true, vorherigesPanel: () => 'overview', geheZurueck: () => true },
  });
  assert.equal(schritt?.art, 'detail');
  assert.equal(schritt?.label, 'Zurück zur Abrechnung');
  schritt.ausfuehren();
  assert.equal(einstiegClicked, 1);
});

test('Block-Verlauf: Einstellungen-Kategorien und Überblick-Segmente gehen stufenweise zurück', () => {
  const geklickt = [];
  const praxisBtn = fakeEl({ text: 'Praxis', onClick: () => geklickt.push('praxis') });
  const heuteBtn = fakeEl({ onClick: () => geklickt.push('heute') });

  const doc = fakeDoc({
    selectors: {
      '.einst-nav-eintrag[data-bereich="praxis"]': praxisBtn,
      '#panel-overview button[data-ubl-seg="heute"]': heuteBtn,
    },
  });

  const bv = erstelleBlockVerlauf({ doc });
  bv.merkeEinstellung('praxis');
  bv.merkeEinstellung('konto');

  const einstSchritt = bv.aktuellerSchritt('settings');
  assert.equal(einstSchritt?.label, 'Zurück zu Praxis');
  einstSchritt.ausfuehren();
  assert.deepEqual(geklickt, ['praxis']);
  assert.equal(bv.aktuellerSchritt('settings'), null);

  bv.merkeUeberblickSegment('heute');
  bv.merkeUeberblickSegment('steuerung');
  const ublSchritt = bv.aktuellerSchritt('overview');
  assert.equal(ublSchritt?.label, 'Zurück zu Heute');
  ublSchritt.ausfuehren();
  assert.deepEqual(geklickt, ['praxis', 'heute']);
  assert.equal(bv.aktuellerSchritt('overview'), null);
});

test('Ohne Modals/Detailblöcke/Unterblöcke geht Zurück zum vorherigen Panel', () => {
  let called = 0;
  const doc = fakeDoc({ activePanel: fakeEl({ id: 'panel-calendar' }) });
  const schritt = ermittleZurueckSchritt({
    doc,
    win: null,
    panelVerlauf: {
      kannZurueck: () => true,
      vorherigesPanel: () => 'kunden',
      geheZurueck: () => { called += 1; return true; },
    },
  });
  assert.equal(schritt?.art, 'panel');
  assert.equal(schritt?.label, 'Zurück zu Patienten');
  schritt.ausfuehren();
  assert.equal(called, 1);
});
