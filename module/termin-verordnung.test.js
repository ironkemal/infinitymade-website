// Die Rezeptart des Termins — Weg hin und zurueck.
//
// Hintergrund: `bookings.rezeptart` wurde beim Bearbeiten eines bestehenden
// Termins bedingungslos geleert und beim Speichern als NULL zurueckgeschrieben.
// Ein als Selbstzahler angelegter Termin verlor seine Markierung, sobald
// jemand auch nur die Notiz aenderte. Diese Tests halten beide Richtungen fest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setzeRezeptartInMaske, rezeptartAusMaske, waehleVerordnung, zeigeVerordnungenFuerTermin, ladeTerminVerordnungen, resetVerordnungFelder, aktualisiereBindungBeimSpeichern, rxGeschlossen, rendereVeroKarten, veroZaehlerText, serieOhneVerordnung, vergissVerordnungskarte } from './termin-verordnung.js';
import { bindeSitzungenAnTermin } from './sitzung-bindung.js';
import { verordnungDetailHtml } from './verordnung-detail.js';

/** Minimales DOM: nur das eine versteckte Feld, an dem alles haengt. */
function mitFeld(startwert = '') {
  const feld = { value: startwert };
  globalThis.document = { getElementById: (id) => (id === 'bkIsSelbstzahler' ? feld : null) };
  return feld;
}

test('Selbstzahler-Termin kommt als gesetzter Schalter in die Maske', () => {
  const feld = mitFeld('');
  setzeRezeptartInMaske('selbstzahler');
  assert.equal(feld.value, '1');
});

test('Kassentermin setzt den Schalter NICHT — daran haengt die Verordnungskarte', () => {
  const feld = mitFeld('1');
  setzeRezeptartInMaske('kassen');
  assert.equal(feld.value, '');
});

test('fehlende Rezeptart raeumt den Schalter des vorigen Termins weg', () => {
  const feld = mitFeld('1');
  setzeRezeptartInMaske(null);
  assert.equal(feld.value, '');
  setzeRezeptartInMaske(undefined);
  assert.equal(feld.value, '');
});

test('Rueckweg: gesetzter Schalter ergibt selbstzahler', () => {
  mitFeld('1');
  assert.equal(rezeptartAusMaske(), 'selbstzahler');
});

test('Rueckweg: leerer Schalter ergibt null, nicht den leeren String', () => {
  mitFeld('');
  assert.equal(rezeptartAusMaske(), null);
});

test('hin und zurueck aendert den Wert nicht', () => {
  mitFeld('');
  setzeRezeptartInMaske('selbstzahler');
  assert.equal(rezeptartAusMaske(), 'selbstzahler');
});

test('fehlendes Feld wirft nicht — die Maske kann geschlossen sein', () => {
  globalThis.document = { getElementById: () => null };
  assert.doesNotThrow(() => setzeRezeptartInMaske('selbstzahler'));
  assert.equal(rezeptartAusMaske(), null);
});

// ── waehleVerordnung ────────────────────────────────────────────────────────

function setupWaehleDom() {
  const dotsMap = new Map();
  const elements = {
    bkIsSelbstzahler: { value: '', style: {} },
    bkSelectedRxId: { value: '', style: {} },
    bkSelectedSessionId: { value: '', style: {} },
    bkSelbstzahlerBtn: { style: {} },
    bkSessionPickerBlock: { hidden: true },
    bkSessionDots: {
      get innerHTML() { return this._html || ''; },
      set innerHTML(html) {
        this._html = html;
        dotsMap.clear();
        const matches = [...html.matchAll(/data-sess-id="([^"]+)"\s+data-sess-num="([^"]+)"\s+data-sess-hm="([^"]*)"\s+data-pending="([^"]+)"/g)];
        for (const m of matches) {
          const listeners = {};
          const dot = {
            dataset: { sessId: m[1], sessNum: m[2], sessHm: m[3], pending: m[4] },
            style: {},
            addEventListener: (ev, fn) => { listeners[ev] = fn; },
            click: () => { listeners['click']?.(); }
          };
          dotsMap.set(m[1], dot);
        }
      },
      querySelectorAll: () => Array.from(dotsMap.values()),
      querySelector: (sel) => {
        const idMatch = sel.match(/data-sess-id="([^"]+)"/);
        return idMatch ? (dotsMap.get(idMatch[1]) || null) : (Array.from(dotsMap.values())[0] || null);
      }
    },
    bkSessionPickerTitle: { textContent: '' },
    bkSessionPickerInfo: { textContent: '' },
  };

  globalThis.document = {
    getElementById: (id) => elements[id] || null,
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  globalThis.window = globalThis;
  window._pendingRxSession = null;

  return elements;
}

function mockSupabase(bookings = []) {
  const qb = {
    select: () => qb,
    eq: () => qb,
    neq: () => qb,
    is: () => qb,
    not: () => qb,
    or: () => qb,
    order: () => qb,
    limit: () => qb,
    then: (resolve) => Promise.resolve({ data: bookings, error: null }).then(resolve),
  };
  return { from: () => qb };
}

test('waehleVerordnung: Podologie mit offenen Einheiten setzt _pendingRxSession und Restanzahl', async () => {
  const el = setupWaehleDom();
  const rx = {
    id: 'rx-podo-1',
    therapie_bereich: 'podo',
    anzahl_einheiten: 6,
    heilmittel: 'Podologische Behandlung',
  };
  const mockSb = mockSupabase([
    { id: 'b1', status: 'confirmed' },
    { id: 'b2', status: 'completed' },
  ]);

  await waehleVerordnung(rx, [], {
    sb: mockSb,
    ownerId: 'owner-123',
    leadId: 'lead-456',
  });

  assert.deepEqual(window._pendingRxSession, { prescriptionId: 'rx-podo-1', podoVordId: 'rx-podo-1' });
  assert.equal(el.bkSessionPickerInfo.textContent, 'Noch 4 von 6 Einheiten offen.');
  assert.equal(el.bkSessionDots.innerHTML, '');
  assert.equal(el.bkSessionPickerBlock.hidden, false);
});

test('waehleVerordnung: Podologie voll vergeben blockiert mit Null-Session', async () => {
  const el = setupWaehleDom();
  const rx = {
    id: 'rx-podo-full',
    therapie_bereich: 'podo',
    anzahl_einheiten: 2,
    heilmittel: 'Podologische Behandlung',
  };
  const mockSb = mockSupabase([
    { id: 'b1', status: 'confirmed' },
    { id: 'b2', status: 'confirmed' },
  ]);

  await waehleVerordnung(rx, [], {
    sb: mockSb,
    ownerId: 'owner-123',
  });

  assert.equal(window._pendingRxSession, null);
  assert.equal(el.bkSessionPickerInfo.textContent, 'Alle Sitzungen bereits vergeben.');
});

test('waehleVerordnung: Podologie Fallback wenn sb/ownerId fehlen', async () => {
  const el = setupWaehleDom();
  const rx = {
    id: 'rx-podo-fallback',
    therapie_bereich: 'podo',
    anzahl_einheiten: 6,
  };

  await waehleVerordnung(rx, []);

  assert.deepEqual(window._pendingRxSession, { prescriptionId: 'rx-podo-fallback', podoVordId: 'rx-podo-fallback' });
  assert.equal(el.bkSessionPickerInfo.textContent, 'Termin wird der Verordnung zugeordnet.');
});

test('waehleVerordnung: Physio setzt Sitzungspunkte und naechste Session', async () => {
  const el = setupWaehleDom();
  const rx = {
    id: 'rx-physio-1',
    therapie_bereich: 'physio',
    anzahl_einheiten: 6,
    heilmittel: 'Krankengymnastik',
  };
  const sessions = [
    { id: 'sess-1', session_number: 1, status: 'planned', booking_id: null },
    { id: 'sess-2', session_number: 2, status: 'planned', booking_id: null },
  ];

  await waehleVerordnung(rx, sessions);

  assert.deepEqual(window._pendingRxSession, { sessionId: 'sess-1', prescriptionId: 'rx-physio-1' });
  assert.equal(el.bkSessionPickerInfo.textContent, 'Nächste: Sitzung 1 von 6');
  assert.equal(el.bkSelectedSessionId.value, 'sess-1');
});

test('waehleVerordnung: Physio kennzeichnet fehlende Sitzungsdaten', async () => {
  const el = setupWaehleDom();
  const rx = {
    id: 'rx-physio-leer',
    therapie_bereich: 'physio',
    anzahl_einheiten: 6,
  };

  await waehleVerordnung(rx, []);

  assert.equal(window._pendingRxSession, null);
  assert.match(el.bkSessionPickerInfo.textContent, /Sitzungsdaten fehlen/);
});

test('waehleVerordnung: Physio ergänzt 6 fehlende Sitzungszeilen und wählt die erste aus', async () => {
  const el = setupWaehleDom();
  const rx = { id: 'rx-physio-alt', therapie_bereich: 'physio', anzahl_einheiten: 6, status: 'confirmed' };
  const sessions = [];
  const sb = {
    from(table) {
      assert.equal(table, 'prescription_sessions');
      return {
        select: () => ({ async eq(col, id) {
          assert.equal(col, 'prescription_id');
          assert.equal(id, rx.id);
          return { data: sessions, error: null };
        } }),
        async upsert(rows) {
          sessions.push(...rows.map(row => ({ ...row, id: `s-${row.session_number}`, booking_id: null })));
          return { error: null };
        },
      };
    },
  };

  await waehleVerordnung(rx, [], { sb });

  assert.equal(sessions.length, 6);
  assert.equal(el.bkSessionPickerInfo.textContent, 'Nächste: Sitzung 1 von 6');
  assert.deepEqual(window._pendingRxSession, { sessionId: 's-1', prescriptionId: rx.id });
});

test('waehleVerordnung: Physio meldet tatsächlich vollständig verplante Sitzungen', async () => {
  const el = setupWaehleDom();
  const rx = { id: 'rx-physio-voll', therapie_bereich: 'physio', anzahl_einheiten: 2, status: 'confirmed' };
  const sessions = [
    { id: 's-1', session_number: 1, status: 'planned', booking_id: 'b-1' },
    { id: 's-2', session_number: 2, status: 'planned', booking_id: 'b-2' },
  ];

  await waehleVerordnung(rx, sessions);

  assert.equal(el.bkSessionPickerInfo.textContent, 'Alle Sitzungen bereits vergeben.');
  assert.equal(window._pendingRxSession, null);
});

// ── zeigeVerordnungenFuerTermin & resetVerordnungFelder ────────────────────

function erstelleSbMock({ bookingVerordnungId = null, rxs = [], gebundeneRx = null } = {}) {
  let bookingAbfrage = 0;
  let rxAbfrage = 0;

  const sb = {
    from(table) {
      if (table === 'bookings') {
        return {
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    bookingAbfrage++;
                    return { data: bookingVerordnungId ? { verordnung_id: bookingVerordnungId } : null, error: null };
                  },
                };
              },
            };
          },
        };
      }
      if (table === 'prescriptions') {
        return {
          select() {
            return {
              eq() {
                return {
                  eq() {
                    return {
                      async maybeSingle() {
                        return { data: gebundeneRx, error: null };
                      },
                    };
                  },
                  not() {
                    const kette = {
                      or() { return kette; },
                      is(k, v) { assert.deepEqual([k, v], ['extern_abgerechnet_am', null]); return kette; },
                      order() {
                        return {
                          async limit() {
                            rxAbfrage++;
                            return { data: rxs, error: null };
                          },
                        };
                      },
                    };
                    return kette;
                  },
                };
              },
            };
          },
        };
        return qb;
      }
      throw new Error('Unbekannte Tabelle in Mock: ' + table);
    },
    get bookingAbfrage() { return bookingAbfrage; },
    get rxAbfrage() { return rxAbfrage; },
  };
  return sb;
}

test('resetVerordnungFelder: leert Felder, Pending-Session und blendet Picker aus', () => {
  const el = setupWaehleDom();
  el.bkSelectedRxId.value = 'rx-alt';
  el.bkSelectedSessionId.value = 'sess-alt';
  el.bkSessionPickerBlock.hidden = false;
  window._pendingRxSession = { prescriptionId: 'rx-alt' };
  window._bkGewaehlteRx = { id: 'rx-alt' };

  resetVerordnungFelder();

  assert.equal(el.bkSelectedRxId.value, '');
  assert.equal(el.bkSelectedSessionId.value, '');
  assert.equal(el.bkSessionPickerBlock.hidden, true);
  assert.equal(window._pendingRxSession, null);
  assert.equal(window._bkGewaehlteRx, null);
});

test('zeigeVerordnungenFuerTermin: ohne leadId wird Verordnung-Bereich ausgeblendet und reset ausgefuehrt', async () => {
  let resetAufgerufen = false;
  const veroSection = { hidden: false };
  const sb = erstelleSbMock();

  await zeigeVerordnungenFuerTermin(sb, { leadId: null }, {
    veroSection,
    resetFelder: () => { resetAufgerufen = true; },
  });

  assert.equal(veroSection.hidden, true);
  assert.equal(resetAufgerufen, true);
  assert.equal(sb.rxAbfrage, 0);
  assert.equal(sb.bookingAbfrage, 0);
});

test('zeigeVerordnungenFuerTermin: bekannteVerordnungId === null ueberspringt bookings-Abfrage', async () => {
  const veroSection = { hidden: true };
  const rxs = [{ id: 'rx-1', therapie_bereich: 'podo' }];
  const sb = erstelleSbMock({ bookingVerordnungId: 'rx-aus-db', rxs });
  let gerendert = false;

  await zeigeVerordnungenFuerTermin(sb, { leadId: 'lead-1', bookingId: 'b-1', bekannteVerordnungId: null }, {
    veroSection,
    rendereVeroKarten: () => { gerendert = true; },
  });

  assert.equal(sb.bookingAbfrage, 0, 'bookings darf bei bekannteVerordnungId === null nicht abgefragt werden');
  assert.equal(sb.rxAbfrage, 1);
  assert.equal(veroSection.hidden, false);
  assert.equal(gerendert, true);
});

test('zeigeVerordnungenFuerTermin: reicht sb/ownerId/leadId an renderFn weiter (Reform S1.11a, Podo-Zaehler)', async () => {
  const veroSection = { hidden: true };
  const rxs = [{ id: 'rx-1', therapie_bereich: 'podo' }];
  const sb = erstelleSbMock({ rxs });
  let empfangen = null;

  await zeigeVerordnungenFuerTermin(sb, { leadId: 'lead-9', bookingId: 'b-1', bekannteVerordnungId: null }, {
    veroSection,
    ownerId: 'owner-9',
    rendereVeroKarten: (args) => { empfangen = args; },
  });

  assert.equal(empfangen?.sb, sb, 'sb muss an rendereVeroKarten durchgereicht werden, sonst bleibt der Podo-Zaehler bei 0/x');
  assert.equal(empfangen?.ownerId, 'owner-9');
  assert.equal(empfangen?.leadId, 'lead-9');
});

test('zeigeVerordnungenFuerTermin: bekannteVerordnungId undefined mit bookingId laedt verordnung_id und waehlt Match vor', async () => {
  const veroSection = { hidden: true };
  const rx1 = { id: 'rx-1', therapie_bereich: 'podo' };
  const rx2 = { id: 'rx-2', therapie_bereich: 'podo', prescription_sessions: [] };
  const sb = erstelleSbMock({ bookingVerordnungId: 'rx-2', rxs: [rx1, rx2] });

  let gewaehltRx = null;
  await zeigeVerordnungenFuerTermin(sb, { leadId: 'lead-1', bookingId: 'b-1', bekannteVerordnungId: undefined }, {
    veroSection,
    rendereVeroKarten: () => {},
    onSelect: (rx) => { gewaehltRx = rx; },
  });

  assert.equal(sb.bookingAbfrage, 1, 'bookings muss abgefragt werden, wenn bekannteVerordnungId undefined ist');
  assert.equal(veroSection.hidden, false);
  assert.equal(gewaehltRx?.id, 'rx-2', 'Gefundene Verordnung muss per onSelect vorgewählt werden');
});

test('zeigeVerordnungenFuerTermin: bekannteVerordnungId direkt uebergeben waehlt Match ohne DB-Terminabfrage', async () => {
  const veroSection = { hidden: true };
  const rx1 = { id: 'rx-1', therapie_bereich: 'podo', prescription_sessions: [{ id: 's-1' }] };
  const sb = erstelleSbMock({ rxs: [rx1] });

  let gewaehltRx = null;
  let gewaehlteSessions = null;
  await zeigeVerordnungenFuerTermin(sb, { leadId: 'lead-1', bookingId: 'b-1', bekannteVerordnungId: 'rx-1' }, {
    veroSection,
    rendereVeroKarten: () => {},
    onSelect: (rx, sessions) => {
      gewaehltRx = rx;
      gewaehlteSessions = sessions;
    },
  });

  assert.equal(sb.bookingAbfrage, 0);
  assert.equal(gewaehltRx?.id, 'rx-1');
  assert.deepEqual(gewaehlteSessions, [{ id: 's-1' }]);
});

test('zeigeVerordnungenFuerTermin: unbekannte oder archivierte Verordnungs-ID wirft nicht und ruft kein onSelect', async () => {
  const veroSection = { hidden: true };
  const rx1 = { id: 'rx-aktiv', therapie_bereich: 'podo' };
  const sb = erstelleSbMock({ bookingVerordnungId: 'rx-archiviert-oder-abgerechnet', rxs: [rx1] });

  let selectAufgerufen = false;
  await assert.doesNotReject(async () => {
    await zeigeVerordnungenFuerTermin(sb, { leadId: 'lead-1', bookingId: 'b-1' }, {
      veroSection,
      rendereVeroKarten: () => {},
      onSelect: () => { selectAufgerufen = true; },
    });
  });

  assert.equal(veroSection.hidden, false);
  assert.equal(selectAufgerufen, false, 'Nicht mehr vorhandene Verordnung darf kein onSelect ausloesen');
});


// 10.10.2026 (KHS 10. Runde): die gebundene Verordnung fiel aus `.limit(5)` / dem Statusfilter.
test('ladeTerminVerordnungen: gebundene VO ausserhalb der 5 aktiven wird nachgeladen und steht vorn', async () => {
  const sb = erstelleSbMock({ rxs: [{ id: 'rx-a' }, { id: 'rx-b' }], gebundeneRx: { id: 'rx-alt', status: 'billed' } });
  const rxs = await ladeTerminVerordnungen(sb, { leadId: 'lead-1', vordId: 'rx-alt' });
  assert.deepEqual(rxs.map(r => r.id), ['rx-alt', 'rx-a', 'rx-b']);
});

test('ladeTerminVerordnungen: gebundene VO unter den aktiven wird nach vorn geschoben, nichts doppelt', async () => {
  const sb = erstelleSbMock({ rxs: [{ id: 'rx-a' }, { id: 'rx-b' }] });
  const rxs = await ladeTerminVerordnungen(sb, { leadId: 'lead-1', vordId: 'rx-b' });
  assert.deepEqual(rxs.map(r => r.id), ['rx-b', 'rx-a']);
});

test('ladeTerminVerordnungen: ohne Patient leer, ohne Bindung unveraendert', async () => {
  const sb = erstelleSbMock({ rxs: [{ id: 'rx-a' }] });
  assert.deepEqual(await ladeTerminVerordnungen(sb, { leadId: null }), []);
  assert.deepEqual((await ladeTerminVerordnungen(sb, { leadId: 'l' })).map(r => r.id), ['rx-a']);
});

// ── aktualisiereBindungBeimSpeichern (S1.2) ────────────────────────────────

function sbMitUpdates(protokoll) {
  return {
    from(t) {
      return {
        update(werte) {
          return { eq(_c, id) { return { async select() { protokoll.push({ t, werte, id }); return { data: [{ id }], error: null }; } }; } };
        },
      };
    },
  };
}

test('aktualisiereBindung: unveraenderte Bindung schreibt nichts', async () => {
  const el = setupWaehleDom();
  el.bkSelectedRxId.value = 'rx-1';
  window._bkUrspruenglicheVordId = 'rx-1';
  window._pendingRxSession = { prescriptionId: 'rx-1', podoVordId: 'rx-1' };
  const log = []; let gebunden = 0;
  const r = await aktualisiereBindungBeimSpeichern(sbMitUpdates(log), 'b-1', { binde: async () => { gebunden++; return { ok: true }; } });
  assert.equal(r, null);
  assert.equal(gebunden, 0);
  assert.equal(log.length, 0);
});

test('aktualisiereBindung: neue Verordnung wird gebunden', async () => {
  setupWaehleDom();
  window._bkUrspruenglicheVordId = null;
  window._pendingRxSession = { prescriptionId: 'rx-2', podoVordId: 'rx-2' };
  let arg = null;
  const r = await aktualisiereBindungBeimSpeichern(sbMitUpdates([]), 'b-1', { binde: async (_sb, id, pend) => { arg = [id, pend.podoVordId]; return { ok: true }; } });
  assert.deepEqual(arg, ['b-1', 'rx-2']);
  assert.equal(r.ok, true);
  assert.equal(window._pendingRxSession, null);
});

test('aktualisiereBindung: Abwaehlen einer gebundenen Verordnung loest die Bindung', async () => {
  const el = setupWaehleDom();
  el.bkSelectedRxId.value = '';
  window._bkUrspruenglicheVordId = 'rx-1';
  window._pendingRxSession = null;
  const log = [];
  const r = await aktualisiereBindungBeimSpeichern(sbMitUpdates(log), 'b-1', { binde: async () => { throw new Error('nicht erwartet'); } });
  assert.deepEqual(log, [{ t: 'bookings', werte: { verordnung_id: null }, id: 'b-1' }]);
  assert.equal(r.ok, true);
});

test('aktualisiereBindung: Physio-Auswahl (keine podoVordId) bleibt unberuehrt', async () => {
  const el = setupWaehleDom();
  el.bkSelectedRxId.value = 'rx-physio';
  window._bkUrspruenglicheVordId = null;
  window._pendingRxSession = { sessionId: 's-1', prescriptionId: 'rx-physio' };
  const log = [];
  const r = await aktualisiereBindungBeimSpeichern(sbMitUpdates(log), 'b-1', { binde: async () => { throw new Error('nicht erwartet'); } });
  assert.equal(r, null);
  assert.equal(log.length, 0);
});

test('rxGeschlossen: Podo-VO mit status=confirmed, aber eingereicht/storniert, ist geschlossen (KHS 10.10.2026)', () => {
  assert.equal(rxGeschlossen({ status: 'confirmed', abrechnung_status: 'gesendet' }), 'abgerechnet');
  assert.equal(rxGeschlossen({ status: 'confirmed', abrechnung_status: 'in_abrechnung' }), 'abgerechnet');
  assert.equal(rxGeschlossen({ status: 'confirmed', abrechnung_status: 'storniert' }), 'storniert');
  assert.equal(rxGeschlossen({ status: 'billed', abrechnung_status: null }), 'abgerechnet');
  assert.equal(rxGeschlossen({ status: 'confirmed', abrechnung_status: 'bereit' }), null);
  assert.equal(rxGeschlossen({ status: 'confirmed', abrechnung_status: null }), null);
  assert.equal(rxGeschlossen(null), null);
  assert.equal(rxGeschlossen({ status: 'parsed' }), null);
});

test('waehleVerordnung #339: Termin vor Ausstellungsdatum blockiert Auswahl mit Fehlermeldung', async () => {
  const el = setupWaehleDom();
  el.bkStart = { value: '2026-10-05T09:00' };
  const origGetElementById = document.getElementById;
  document.getElementById = (id) => (id === 'bkStart' ? el.bkStart : origGetElementById(id));

  const rx = {
    id: 'rx-podo-1',
    therapie_bereich: 'podo',
    ausstellungsdatum: '2026-10-10',
    anzahl_einheiten: 6,
    heilmittel: 'Podologische Behandlung',
  };

  await waehleVerordnung(rx, [], {});

  assert.equal(el.bkSessionPickerInfo.textContent, 'Dieser Termin liegt vor dem Ausstellungsdatum der Verordnung und ist nicht abrechenbar.');
  assert.equal(el.bkSelectedRxId.value, '');
  assert.equal(window._pendingRxSession, null);

  document.getElementById = origGetElementById;
});

test('rendereVeroKarten: multi-Heilmittel zeigt alle Kurznamen und Einheiten (KG 5 · MT 5)', () => {
  const origCreate = document.createElement;
  document.createElement = () => ({ innerHTML: '', style: {}, dataset: {}, addEventListener: () => {} });

  const rx = {
    id: 'rx-multi-1',
    therapie_bereich: 'physio',
    ausstellungsdatum: '2026-10-10',
    anzahl_einheiten: 10,
    heilmittel: 'Krankengymnastik',
    heilmittel_items: [
      { code: 'X0501', einheiten: 5 },
      { code: 'X1201', einheiten: 5 },
    ],
  };

  const mockKatalog = {
    physiotherapy: [
      { code: 'X0501', kuerzel: 'KG' },
      { code: 'X1201', kuerzel: 'MT' },
    ],
  };

  let renderedHtml = '';
  rendereVeroKarten({
    container: { appendChild: (c) => { renderedHtml = c.innerHTML; } },
    rxs: [rx],
    onSelect: () => {},
    escapeHtml: (s) => s,
    katalog: mockKatalog,
  });

  assert.match(renderedHtml, /KG 5 · MT 5/);
  document.createElement = origCreate;
});

test('waehleVerordnung: zeigt gewähltes Heilmittel in infoEl und auf Dots', async () => {
  const el = setupWaehleDom();
  const rx = {
    id: 'rx-multi-1',
    therapie_bereich: 'physio',
    anzahl_einheiten: 10,
    heilmittel: 'Krankengymnastik',
    heilmittel_items: [
      { code: 'X0501', einheiten: 5 },
      { code: 'X1201', einheiten: 5 },
    ],
  };
  const sessions = [
    { id: 's1', session_number: 1, status: 'planned', booking_id: null, heilmittel_index: 0 },
    { id: 's2', session_number: 2, status: 'planned', booking_id: null, heilmittel_index: 1 },
  ];
  const mockKatalog = {
    physiotherapy: [
      { code: 'X0501', kuerzel: 'KG' },
      { code: 'X1201', kuerzel: 'MT' },
    ],
  };

  await waehleVerordnung(rx, sessions, { katalog: mockKatalog });

  assert.equal(el.bkSessionPickerInfo.textContent, 'Nächste: Sitzung 1 von 10 (KG)');
  assert.equal(el.bkSelectedSessionId.value, 's1');
});

test('waehleVerordnung P1: S1 an anderen Termin gebunden, S2 frei -> S2 wird als naechste gewaehlt', async () => {
  const el = setupWaehleDom();
  const rx = {
    id: 'rx-physio-p1',
    therapie_bereich: 'physio',
    anzahl_einheiten: 6,
    heilmittel: 'Krankengymnastik',
  };
  const sessions = [
    { id: 'sess-1', session_number: 1, status: 'planned', booking_id: 'bk-other' },
    { id: 'sess-2', session_number: 2, status: 'planned', booking_id: null },
  ];

  await waehleVerordnung(rx, sessions);

  assert.deepEqual(window._pendingRxSession, { sessionId: 'sess-2', prescriptionId: 'rx-physio-p1' });
  assert.equal(el.bkSelectedSessionId.value, 'sess-2');
  assert.equal(el.bkSessionPickerInfo.textContent, 'Nächste: Sitzung 2 von 6');
});

test('waehleVerordnung P1: Bearbeiten eines gebundenen Termins zeigt eigene Sitzung', async () => {
  const el = setupWaehleDom();
  const rx = {
    id: 'rx-physio-eigen',
    therapie_bereich: 'physio',
    anzahl_einheiten: 6,
    heilmittel: 'Krankengymnastik',
  };
  const sessions = [
    { id: 'sess-1', session_number: 1, status: 'planned', booking_id: 'bk-cur' },
    { id: 'sess-2', session_number: 2, status: 'planned', booking_id: null },
  ];

  await waehleVerordnung(rx, sessions, { bookingId: 'bk-cur' });

  assert.deepEqual(window._pendingRxSession, { sessionId: 'sess-1', prescriptionId: 'rx-physio-eigen' });
  assert.equal(el.bkSelectedSessionId.value, 'sess-1');
  assert.equal(el.bkSessionPickerInfo.textContent, 'Sitzung 1 von 6');
});

test('waehleVerordnung P1: MT-Sitzung (index 1) Auswahl setzt Leistung auf MT und Etikett auf MT', async () => {
  const el = setupWaehleDom();
  const rx = {
    id: 'rx-multi-p1',
    therapie_bereich: 'physio',
    anzahl_einheiten: 12,
    heilmittel_items: [
      { code: 'X0501', bezeichnung: 'Krankengymnastik', einheiten: 6 },
      { code: 'X1201', bezeichnung: 'Manuelle Therapie', einheiten: 6 },
    ],
  };
  const sessions = [
    { id: 's1', session_number: 1, status: 'planned', booking_id: null, heilmittel_index: 0 },
    { id: 's2', session_number: 2, status: 'planned', booking_id: null, heilmittel_index: 1 },
  ];
  const mockKatalog = {
    physiotherapy: [
      { code: 'X0501', kuerzel: 'KG' },
      { code: 'X1201', kuerzel: 'MT' },
    ],
  };

  let serviceSetRx = null;
  await waehleVerordnung(rx, sessions, {
    katalog: mockKatalog,
    aufDienstleistung: (itemRx) => { serviceSetRx = itemRx; },
  });

  // Initiale Auswahl ist s1 (KG)
  assert.equal(serviceSetRx.heilmittel_position, 'X0501');

  // Klick auf Dot 2 (MT, heilmittel_index: 1)
  const dot2 = el.bkSessionDots.querySelector('.bk-sess-dot[data-sess-id="s2"]');
  assert.ok(dot2);
  assert.equal(dot2.dataset.sessHm, 'MT');
  dot2.click();

  assert.equal(el.bkSelectedSessionId.value, 's2');
  assert.equal(serviceSetRx.heilmittel_position, 'X1201');
  assert.equal(serviceSetRx.heilmittel, 'Manuelle Therapie');
  assert.equal(el.bkSessionPickerInfo.textContent, 'Sitzung 2 von 12 ausgewählt (MT)');
});

test('F-11 rendereVeroKarten: nennt vorhandenen Entwurf statt zur Doppelanlage aufzufordern', () => {
  const children = [];
  const mkEl = (tag) => {
    const node = {
      tagName: tag.toUpperCase(), className: '', style: { cssText: '' }, innerHTML: '', textContent: '',
      children: [], listeners: {},
      appendChild(c) { this.children.push(c); return c; },
      addEventListener(ev, fn) { this.listeners[ev] = fn; },
    };
    return node;
  };
  globalThis.document = { createElement: mkEl };
  try {
    const container = { innerHTML: '', appendChild(c) { children.push(c); return c; } };
    let geoeffnet = null;
    rendereVeroKarten({
      container,
      rxs: [],
      entwuerfe: [{ id: 'rx-draft-1', status: 'parsed', ausstellungsdatum: '2026-11-19', anzahl_einheiten: 6, heilmittel: 'KG' }],
      escapeHtml: (s) => String(s ?? ''),
      onAnlegen: () => {},
      onEntwurfOeffnen: (e) => { geoeffnet = e.id; },
    });
    assert.equal(children[0].className, 'bk-vero-entwurf-hinweis');
    assert.match(children[0].innerHTML, /Entwurf vorhanden \(19\.11\.2026 · 0\/6\)/);
    assert.doesNotMatch(children[0].innerHTML, /keine aktive Verordnung hinterlegt/i);
    const btn = children[0].children.find(c => c.tagName === 'BUTTON');
    assert.ok(btn, 'Entwurf-prüfen-Button vorhanden');
    btn.listeners.click();
    assert.equal(geoeffnet, 'rx-draft-1');
  } finally {
    delete globalThis.document;
  }
});

// Box-Test 22.11.2026 (Problem 3): „keine aktive Verordnung“ trotz Entwurf im Neu-Termin-Dialog.
test('zeigeVerordnungenFuerTermin: nur Entwurf → Entwurf und Öffnen-Handler gehen an die Karten', async () => {
  const sb = erstelleSbMock({ rxs: [] });
  const entwurf = { id: 'rx-entwurf', status: 'parsed', ausstellungsdatum: '2026-11-22', anzahl_einheiten: 6 };
  const geoeffnet = () => {};
  let empfangen = null;
  await zeigeVerordnungenFuerTermin(sb, { leadId: 'lead-1', bookingId: null, bekannteVerordnungId: null }, {
    veroSection: { hidden: true },
    ladeEntwuerfe: async (_sb, { leadId }) => (leadId === 'lead-1' ? [entwurf] : []),
    onEntwurfOeffnen: geoeffnet,
    rendereVeroKarten: (args) => { empfangen = args; },
  });
  assert.deepEqual(empfangen.rxs, []);
  assert.deepEqual(empfangen.entwuerfe, [entwurf]);
  assert.equal(empfangen.onEntwurfOeffnen, geoeffnet);
});

test('rendereVeroKarten: Entwurf zeigt „Entwurf vorhanden“ statt „keine aktive Verordnung“, aktive Verordnung hat Vorrang', () => {
  const kinder = [];
  const container = { innerHTML: 'alt', appendChild: (k) => kinder.push(k) };
  const doc = globalThis.document;
  globalThis.document = { createElement: () => ({ style: {}, addEventListener() {}, appendChild() {}, set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h || ''; } }) };
  try {
    rendereVeroKarten({ container, rxs: [], entwuerfe: [{ id: 'e', ausstellungsdatum: '2026-11-22', anzahl_einheiten: 6 }], escapeHtml: String, onEntwurfOeffnen: () => {} });
    const html = kinder.map(k => k.innerHTML || k.textContent || '').join(' ');
    assert.match(html, /Entwurf vorhanden/);
    assert.doesNotMatch(html, /keine aktive Verordnung/);
  } finally { globalThis.document = doc; }
});

test('V-09: VO-Karte zeigt „3 geplant · 0 erbracht“ statt „0/3“, wenn Sitzungen verplant sind', () => {
  assert.equal(veroZaehlerText({ erbracht: 0, geplant: 3, verordnet: 3 }), '3 geplant · 0 erbracht');
  assert.equal(veroZaehlerText({ erbracht: 1, geplant: 2, verordnet: 6 }), '2 geplant · 1 erbracht (6 ges.)');
  assert.equal(veroZaehlerText({ erbracht: 2, geplant: 0, verordnet: 6 }), '2/6');

  const kinder = [];
  const container = { innerHTML: '', appendChild: (k) => kinder.push(k) };
  const doc = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      dataset: {}, style: {}, addEventListener() {}, appendChild() {},
      set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h || ''; },
    }),
  };
  try {
    rendereVeroKarten({
      container,
      rxs: [{
        id: 'rx-v09', therapie_bereich: 'physio', anzahl_einheiten: 3, heilmittel: 'KG',
        ausstellungsdatum: '2026-12-01',
        prescription_sessions: [
          { id: 's1', status: 'planned', booking_id: 'b1' },
          { id: 's2', status: 'planned', booking_id: 'b2' },
          { id: 's3', status: 'planned', booking_id: 'b3' },
        ],
      }],
      onSelect: () => {},
      escapeHtml: String,
    });
    assert.match(kinder[0].innerHTML, /3 geplant · 0 erbracht/);
    assert.doesNotMatch(kinder[0].innerHTML, />0\/3</);
  } finally { globalThis.document = doc; }
});

// ── Durchgehend: Maske → gleicheSitzungenAb → Bindung → Detailansicht ───────

/** Eine kleine Tabelle im Speicher, die alle vier Schritte gemeinsam lesen und schreiben. */
function sbMitSitzungen(/** @type {any} */ rx, /** @type {any[]} */ sitzungen) {
  const stand = { angelegt: 0 };
  const from = (/** @type {string} */ tabelle) => {
    /** @type {Array<(z: any) => boolean>} */
    const filter = [];
    /** @type {any} */
    let werte = null;
    const treffer = () => (tabelle === 'prescriptions' ? [rx] : sitzungen).filter(z => filter.every(f => f(z)));
    /** @type {any} */
    const q = {
      select: () => q,
      eq(/** @type {string} */ spalte, /** @type {any} */ wert) { filter.push(z => z[spalte] === wert); return q; },
      in(/** @type {string} */ spalte, /** @type {any[]} */ liste) { filter.push(z => liste.includes(z[spalte])); return q; },
      update(/** @type {any} */ w) { werte = w; return q; },
      maybeSingle: async () => ({ data: treffer()[0] || null, error: null }),
      async upsert(/** @type {any[]} */ zeilen) {
        for (const z of zeilen) {
          if (sitzungen.some(s => s.session_number === z.session_number)) continue;
          sitzungen.push({ id: `s${z.session_number}`, booking_id: null, ...z });
          stand.angelegt++;
        }
        return { error: null };
      },
      then(/** @type {any} */ ok, /** @type {any} */ fehler) {
        if (werte) for (const z of treffer()) Object.assign(z, werte);
        return Promise.resolve({ data: treffer().map(z => ({ ...z })), error: null }).then(ok, fehler);
      },
    };
    return q;
  };
  return { sb: { from }, stand };
}

test('nach einer Absage: Maske legt den Ersatz einmal an, bietet ihn an, er wird gebunden und gilt nicht als überzählig', async () => {
  const kg = { code: 'X0501', einheiten: 5 };
  for (const [was, heilmittel_items] of /** @type {Array<[string, any]>} */ ([
    ['ein Heilmittel, items leer (Maske)', null],
    ['ein Heilmittel mit items (Import)', [kg]],
    ['zwei Heilmittel 5 + 5', [kg, { code: 'X1201', einheiten: 5 }]],
  ])) {
    const menge = heilmittel_items?.length === 2 ? 10 : 5;
    const rx = {
      id: 'rx-ersatz', therapie_bereich: 'physio', status: 'in_therapy', anzahl_einheiten: menge, ausstellungsdatum: '2026-10-05',
      heilmittel: 'Krankengymnastik', heilmittel_position: 'X0501', heilmittel_items,
    };
    // Die letzte Einheit ist abgesagt und ohne Termin, wie es `einheiten_korrigieren` hinterlässt.
    const sitzungen = Array.from({ length: menge }, (_, i) => ({
      id: `s${i + 1}`, prescription_id: rx.id, session_number: i + 1, heilmittel_index: i < 5 ? 0 : 1,
      status: i + 1 === menge ? 'cancelled' : 'planned', booking_id: i + 1 === menge ? null : `b${i + 1}`,
    }));
    const { sb, stand } = sbMitSitzungen(rx, sitzungen);
    const oeffne = async () => {
      const el = setupWaehleDom();
      await waehleVerordnung(rx, sitzungen.map(s => ({ ...s })), { sb });
      return el;
    };

    const ersatzId = `s${menge + 1}`;
    let el = await oeffne();
    assert.equal(stand.angelegt, 1, `${was}: Ersatz angelegt`);
    assert.deepEqual(window._pendingRxSession, { sessionId: ersatzId, prescriptionId: rx.id }, `${was}: Ersatz angeboten`);
    assert.doesNotMatch(el.bkSessionDots.innerHTML, new RegExp(`data-sess-id="s${menge}"`), `${was}: die abgesagte ist nicht wählbar`);
    assert.match(el.bkSessionPickerInfo.textContent, new RegExp(`^Nächste: Sitzung Nr\\. ${menge + 1}(?! von)`), was);
    await oeffne();
    assert.equal(stand.angelegt, 1, `${was}: zweites Öffnen legt nichts an`);

    const r = await bindeSitzungenAnTermin(sb, 'b-neu', [ersatzId], { terminZeit: '2026-10-12T09:00:00Z', ausstellungsdatum: rx.ausstellungsdatum });
    assert.equal(r.meldung, '', was);

    for (let i = 0; i < 2; i++) {
      el = await oeffne();
      assert.equal(el.bkSessionPickerInfo.textContent, 'Alle Sitzungen bereits vergeben.', was);
      assert.equal(window._pendingRxSession, null, was);
      assert.equal(stand.angelegt, 1, `${was}: alles vergeben, nichts Neues`);
    }

    const html = verordnungDetailHtml({ ...rx, prescription_sessions: sitzungen }, { escapeHtml: String, quelle: 'physio' });
    assert.match(html, /vergeben/, was);
    assert.doesNotMatch(html, /überzählig/, was);
  }
});

test('Menge bewusst gesenkt: die abgesagte Einheit bekommt in der Maske keinen Ersatz', async () => {
  const rx = { id: 'rx-weniger', therapie_bereich: 'physio', status: 'in_therapy', anzahl_einheiten: 4, heilmittel: 'Krankengymnastik' };
  const sitzungen = [1, 2, 3, 4, 5].map(n => ({ id: `s${n}`, prescription_id: rx.id, session_number: n, heilmittel_index: 0,
    status: n === 5 ? 'cancelled' : 'planned', booking_id: n === 5 ? null : `b${n}` }));
  const { sb, stand } = sbMitSitzungen(rx, sitzungen);
  const el = setupWaehleDom();
  await waehleVerordnung(rx, sitzungen, { sb });
  assert.equal(stand.angelegt, 0);
  assert.equal(el.bkSessionPickerInfo.textContent, 'Alle Sitzungen bereits vergeben.');
});

test('Terminmaske: ein Ersatz Nr. 6 von 5 steht überall nur als „Nr. 6“', async () => {
  const rx = { id: 'rx-nr', therapie_bereich: 'physio', status: 'in_therapy', anzahl_einheiten: 5, heilmittel: 'Krankengymnastik' };
  const sitzungen = [1, 2, 3, 4, 5, 6].map(n => ({ id: `s${n}`, session_number: n, heilmittel_index: 0,
    status: n === 5 ? 'cancelled' : 'planned', booking_id: n < 5 ? `b${n}` : null }));

  let el = setupWaehleDom();
  await waehleVerordnung(rx, sitzungen);
  assert.match(el.bkSessionPickerInfo.textContent, /^Nächste: Sitzung Nr\. 6(?! von)/);

  // Von Hand gewählt, erst Nr. 6, dann eine im Rahmen der Menge.
  const klicke = (/** @type {number} */ n) => el.bkSessionDots.querySelectorAll('.bk-sess-dot').find((/** @type {any} */ d) => d.dataset.sessId === `s${n}`).click();
  klicke(6);
  assert.match(el.bkSessionPickerInfo.textContent, /^Sitzung Nr\. 6 ausgewählt/);
  klicke(4);
  assert.match(el.bkSessionPickerInfo.textContent, /^Sitzung 4 von 5 ausgewählt/);

  // Beim Bearbeiten des Termins, an dem der Ersatz hängt.
  el = setupWaehleDom();
  sitzungen[5].booking_id = 'b6';
  await waehleVerordnung(rx, sitzungen, { bookingId: 'b6' });
  assert.match(el.bkSessionPickerInfo.textContent, /^Sitzung Nr\. 6(?! von)/);
});

// ── E6f Punkt 3: Die Serie verliert die Verordnung nie still ────────────────

/** Maske mit Karten, Startfeld samt Ereignissen und Serienfeldern. */
function setupSerienDom(karten = ['rx-ergo']) {
  const el = setupWaehleDom();
  const cards = karten.map(id => ({ dataset: { rxId: id }, style: {}, attr: {}, setAttribute(n, w) { this.attr[n] = w; }, getAttribute(n) { return this.attr[n] ?? null; } }));
  const feld = (value = '') => {
    const hoerer = {};
    return { value, style: {}, dataset: {}, defaultValue: '1', hoerer,
      addEventListener(art, fn) { (hoerer[art] ||= []).push(fn); },
      dispatchEvent(ev) { (hoerer[ev.type] || []).forEach(fn => fn(ev)); return true; } };
  };
  Object.assign(el, {
    'bk-id': { value: '' }, bkCustomerId: { value: 'lead-1' }, bkStart: feld('2027-01-03T09:00'),
    bkAnzahl: feld('1'), bkSeriesToggle: { checked: true }, bkSeriesFields: feld(), bkVeroDeselect: feld(),
  });
  el.bkSelectedRxId.dataset = {};
  document.querySelectorAll = (sel) => (sel === '.bk-vero-card' ? cards : []);
  document.querySelector = (sel) => cards.find(c => sel === `.bk-vero-card[data-rx-id="${c.dataset.rxId}"]`) || null;
  window._bkGewaehlteRx = null;
  window._bkStartTime = null;
  resetVerordnungFelder();
  const setzeStart = async (wert) => {
    el.bkStart.value = wert;
    el.bkStart.dispatchEvent({ type: 'change' });
    await new Promise(r => setTimeout(r, 5));
  };
  const gewaehlt = () => cards.filter(c => c.attr['aria-pressed'] === 'true').map(c => c.dataset.rxId);
  return { el, cards, setzeStart, gewaehlt };
}

const ERGO_RX = { id: 'rx-ergo', status: 'confirmed', therapie_bereich: 'ergo', ausstellungsdatum: '2027-01-04', anzahl_einheiten: 10, heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: 'X4102' };
const zehnSitzungen = (rxId = 'rx-ergo') => Array.from({ length: 10 }, (_, i) => ({ id: `${rxId}-s${i + 1}`, session_number: i + 1, status: 'planned', booking_id: null, heilmittel_index: 0 }));

test('E6f: Start vor Ausstellungsdatum — Karte sichtbar nicht gewählt, Grund steht da', async () => {
  const { el, cards, gewaehlt } = setupSerienDom();
  await waehleVerordnung(ERGO_RX, zehnSitzungen(), { leadId: 'lead-1' });
  assert.equal(el.bkSelectedRxId.value, '');
  assert.deepEqual(gewaehlt(), []);
  assert.equal(cards[0].style.borderColor, 'var(--border)');
  assert.match(el.bkSessionPickerInfo.textContent, /vor dem Ausstellungsdatum/);
  assert.equal(el.bkSessionPickerBlock.hidden, false);
});

test('E6f: Datum korrigiert — dieselbe Karte ist ohne neuen Klick wieder verbunden, 10 Termine offen', async () => {
  const { el, setzeStart, gewaehlt } = setupSerienDom();
  await waehleVerordnung(ERGO_RX, zehnSitzungen(), { leadId: 'lead-1' });
  await setzeStart('2027-01-12T09:00');
  assert.equal(el.bkSelectedRxId.value, 'rx-ergo');
  assert.deepEqual(gewaehlt(), ['rx-ergo']);
  assert.equal(el.bkAnzahl.value, '10');
  assert.equal(window._bkGewaehlteRx?.id, 'rx-ergo');
  assert.deepEqual(window._pendingRxSession, { sessionId: 'rx-ergo-s1', prescriptionId: 'rx-ergo' });
  assert.equal(serieOhneVerordnung(el.bkSelectedRxId.value), '');
});

test('E6f: Start wandert nach der Wahl vor das Ausstellungsdatum und zurück', async () => {
  const { el, setzeStart, gewaehlt } = setupSerienDom();
  el.bkStart.value = '2027-01-12T09:00';
  await waehleVerordnung(ERGO_RX, zehnSitzungen(), { leadId: 'lead-1' });
  assert.deepEqual(gewaehlt(), ['rx-ergo']);
  await setzeStart('2027-01-03T09:00');
  assert.equal(el.bkSelectedRxId.value, '');
  assert.deepEqual(gewaehlt(), []);
  await setzeStart('2027-01-05T09:00');
  assert.equal(el.bkSelectedRxId.value, 'rx-ergo');
  assert.deepEqual(gewaehlt(), ['rx-ergo']);
});

test('E6f: halb getippte Jahreszahl löst nichts aus, bestehender Termin verliert seine VO nicht', async () => {
  const { el, setzeStart } = setupSerienDom();
  el.bkStart.value = '2027-01-12T09:00';
  await waehleVerordnung(ERGO_RX, zehnSitzungen(), { leadId: 'lead-1' });
  await setzeStart('0002-01-12T09:00');
  assert.equal(el.bkSelectedRxId.value, 'rx-ergo');
  // Bearbeiten: das Leeren des Feldes würde beim Speichern die Bindung lösen.
  el['bk-id'].value = 'b-1';
  el.bkStart.value = '2027-01-12T09:00';
  await waehleVerordnung(ERGO_RX, zehnSitzungen(), { leadId: 'lead-1' });
  await setzeStart('2027-01-03T09:00');
  assert.equal(el.bkSelectedRxId.value, 'rx-ergo');
});

test('E6f: wieder verbunden wird nur, solange niemand etwas anderes gewählt hat', async () => {
  const faelle = {
    abgewaehlt: () => vergissVerordnungskarte(),
    zurueckgesetzt: () => resetVerordnungFelder(),
    selbstzahler: (el) => { el.bkIsSelbstzahler.value = '1'; },
    'anderer Patient': (el) => { el.bkCustomerId.value = 'lead-2'; },
    'anderer Termin': (el) => { el['bk-id'].value = 'b-9'; },
  };
  for (const [was, tue] of Object.entries(faelle)) {
    const { el, setzeStart, gewaehlt } = setupSerienDom();
    await waehleVerordnung(ERGO_RX, zehnSitzungen(), { leadId: 'lead-1' });
    tue(el);
    await setzeStart('2027-01-12T09:00');
    assert.equal(el.bkSelectedRxId.value, '', was);
    assert.deepEqual(gewaehlt(), [], was);
  }
  const { el, setzeStart } = setupSerienDom(['rx-ergo', 'rx-zwei']);
  await waehleVerordnung(ERGO_RX, zehnSitzungen(), { leadId: 'lead-1' });
  await waehleVerordnung({ ...ERGO_RX, id: 'rx-zwei', ausstellungsdatum: '2027-01-02' }, zehnSitzungen('rx-zwei'), { leadId: 'lead-1' });
  await setzeStart('2027-01-12T09:00');
  assert.equal(el.bkSelectedRxId.value, 'rx-zwei');
});

test('E6f: von Hand gesetzte Terminzahl bleibt beim Wiederverbinden stehen, sonst läuft die normale Wahl', async () => {
  const { el, setzeStart } = setupSerienDom();
  let normal = 0;
  const deps = { leadId: 'lead-1', erneut: (rx, s) => { normal++; return waehleVerordnung(rx, s, deps); } };
  await waehleVerordnung(ERGO_RX, zehnSitzungen(), deps);
  await setzeStart('2027-01-12T09:00');
  assert.equal(normal, 1);
  await setzeStart('2027-01-03T09:00');
  el.bkAnzahl.value = '4';
  el.bkAnzahl.dispatchEvent({ type: 'input', isTrusted: true });
  await setzeStart('2027-01-12T09:00');
  assert.equal(normal, 1);
  assert.equal(el.bkSelectedRxId.value, 'rx-ergo');
  assert.equal(el.bkAnzahl.value, '4');
});

test('E6f: Serie speichern hält an, wenn die Karte gewählt aussieht, die Zuordnung aber fehlt', async () => {
  const { el, cards } = setupSerienDom();
  assert.equal(serieOhneVerordnung(''), '');                       // nichts gewählt: Serie ohne VO bleibt erlaubt
  el.bkStart.value = '2027-01-12T09:00';
  await waehleVerordnung(ERGO_RX, zehnSitzungen(), { leadId: 'lead-1' });
  assert.equal(serieOhneVerordnung('rx-ergo'), '');
  assert.match(serieOhneVerordnung(''), /nicht zugeordnet/);
  assert.match(serieOhneVerordnung('rx-fremd'), /nicht zugeordnet/);
  // Noch vor dem Ausstellungsdatum: Grund und Ausweg statt zehn Terminen ohne Verordnung.
  el.bkStart.value = '2027-01-03T09:00';
  await waehleVerordnung(ERGO_RX, zehnSitzungen(), { leadId: 'lead-1' });
  assert.match(serieOhneVerordnung(''), /Ausstellungsdatum.*Abwählen/s);
  vergissVerordnungskarte();
  assert.equal(serieOhneVerordnung(''), '');
  assert.equal(cards[0].attr['aria-pressed'], 'false');
});

test('E6f: genau eine offene, passende Verordnung ist beim neuen Termin vorausgewählt', async () => {
  const lauf = async (rxs, { bkId = '', params = {} } = {}) => {
    const { el } = setupSerienDom();
    el['bk-id'].value = bkId;
    const gewaehlt = [];
    await zeigeVerordnungenFuerTermin(erstelleSbMock({ rxs }), { leadId: 'lead-1', bookingId: null, bekannteVerordnungId: null, ...params }, {
      veroSection: { hidden: true }, rendereVeroKarten: () => {}, ladeEntwuerfe: async () => [], onSelect: (rx) => { gewaehlt.push(rx.id); },
    });
    return gewaehlt;
  };
  const offen = { ...ERGO_RX, prescription_sessions: zehnSitzungen() };
  const voll = { ...ERGO_RX, id: 'rx-voll', prescription_sessions: zehnSitzungen('rx-voll').map((s, i) => ({ ...s, booking_id: `b${i}` })) };
  assert.deepEqual(await lauf([offen]), ['rx-ergo']);
  assert.deepEqual(await lauf([voll, offen]), ['rx-ergo'], 'ausgeschöpfte VO zählt nicht als passend');
  assert.deepEqual(await lauf([{ ...ERGO_RX, prescription_sessions: [] }]), ['rx-ergo'], 'Sitzungszeilen entstehen erst bei der Wahl');
  assert.deepEqual(await lauf([offen, { ...offen, id: 'rx-zwei' }]), [], 'zwei offene: die Praxis entscheidet');
  assert.deepEqual(await lauf([voll]), []);
  assert.deepEqual(await lauf([{ ...offen, status: 'parsed' }]), []);
  assert.deepEqual(await lauf([{ ...offen, status: 'billed' }]), []);
  assert.deepEqual(await lauf([offen], { bkId: 'b-1' }), [], 'bestehender Termin wird nicht nebenbei gebunden');
  assert.deepEqual(await lauf([offen], { params: { bookingId: 'b-1' } }), []);
});

test('E6f: Patient während des Ladens gewechselt — die alte Verordnung wird nicht vorausgewählt', async () => {
  const { el } = setupSerienDom();
  let gewaehlt = 0;
  await zeigeVerordnungenFuerTermin(erstelleSbMock({ rxs: [{ ...ERGO_RX, prescription_sessions: zehnSitzungen() }] }), { leadId: 'lead-1', bekannteVerordnungId: null }, {
    veroSection: { hidden: true }, rendereVeroKarten: () => { el.bkCustomerId.value = 'lead-2'; }, ladeEntwuerfe: async () => [], onSelect: () => { gewaehlt++; },
  });
  assert.equal(gewaehlt, 0);
});

test('E6f: dashboard.js hält die Serie vor dem Anlegen an und reicht den Wiederweg durch', () => {
  const d = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const serie = d.slice(d.indexOf('if (isSeries) {'), d.indexOf("/booking/batch-create-explicit"));
  assert.match(serie, /serieOhneVerordnung\(rxId\)/);
  assert.match(d, /erneut: selectVerordnung/);
  // Selbstzahler und „✕ Abwählen“ vergessen die wartende Karte.
  const maske = d.slice(d.indexOf('async function prefillBookingModal'), d.indexOf('// Die Datumsrechnung steht seit dem 16.09.2026'));
  assert.equal(maske.match(/vergissVerordnungskarte\(\)/g)?.length, 3);
});
