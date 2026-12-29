import { rechnungsPraxisHinweis } from './rechnung-snapshot.js';
import { setzeDmrzKnopf } from './rechnung-dmrz.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { aggregateInvLines, terminAuswahlLaden, leererEditorZustand, terminLeistungen, terminBeschriftung, terminCheckboxenHtml, gewaehlteTerminpositionen, preisAusService, pruefeZuzahlungsBezug } from './rechnung-editor.js';
import { berechneSteuer, leistungszeitraum } from './rechnung-steuer.js';

test('Speichern und erneutes Zusammenfassen erhalten Steuer, Leistungsdatum und Herkunft', () => {
  const kosmetisch = { title: 'Behandlung', unit_price: 119, ust_satz: 19, ust_grund: null, leistungsdatum: '2026-12-01', service_id: 'svc-a', quantity: 1 };
  const medizinisch = { ...kosmetisch, ust_satz: 0, ust_grund: '4_14a' };
  const zweiterTag = { ...kosmetisch, leistungsdatum: '2026-12-02' };
  const andererService = { ...kosmetisch, service_id: 'svc-b' };
  const wiederholung = Object.fromEntries(Object.entries(kosmetisch).reverse());
  const positionen = [kosmetisch, medizinisch, zweiterTag, andererService, wiederholung];
  const gespeichert = aggregateInvLines(positionen);
  assert.deepEqual(gespeichert, [{ ...kosmetisch, quantity: 2 }, medizinisch, zweiterTag, andererService]);
  assert.equal(kosmetisch.quantity, 1);
  assert.deepEqual(aggregateInvLines(gespeichert), gespeichert);
  assert.deepEqual(berechneSteuer(gespeichert), berechneSteuer(positionen));
  assert.equal(berechneSteuer(gespeichert).steuer, 76);
  assert.deepEqual(leistungszeitraum(gespeichert), { von: '2026-12-01', bis: '2026-12-02', gleich: false });
});

test('#419: Sitzungs-IDs werden je Position gesammelt, trennen gleiche Positionen nicht und bleiben stabil', () => {
  const z = { title: 'KG', unit_price: 20, quantity: 1 };
  const einmal = aggregateInvLines([{ ...z, sitzung_ids: ['s1'] }, { ...z, sitzung_ids: ['s2'] }, { ...z, sitzung_ids: ['s1'] }, z]);
  assert.deepEqual(einmal, [{ title: 'KG', unit_price: 20, quantity: 4, sitzung_ids: ['s1', 's2'] }]);
  const tage = aggregateInvLines([{ ...z, leistungsdaten: ['2026-12-01'] }, { ...z, leistungsdaten: ['2026-12-08'] }]);
  assert.deepEqual(tage, [{ title: 'KG', unit_price: 20, quantity: 2, leistungsdaten: ['2026-12-01', '2026-12-08'] }], 'Behandlungstage trennen die Position nicht');
  assert.deepEqual(leistungszeitraum(tage), { von: '2026-12-01', bis: '2026-12-08', gleich: false });
  assert.deepEqual(aggregateInvLines(einmal), einmal);
  assert.deepEqual(aggregateInvLines([z]), [z]);
});

// Pinnt die Auslassung, die den Versichertentyp-Leck verursacht hat
// (Ops-Meldung, 09.09.2026): nach einer Privatrechnung blieb
// invPatientInsuranceType stehen, weil resetInvEditor() es nicht zurücksetzte.
test('leererEditorZustand() setzt invPatientInsuranceType auf null', () => {
  const zustand = leererEditorZustand();
  assert.deepEqual(zustand, {
    invLines: [], invPatientId: null, invPrescriptionId: null,
    invVerordnungId: null, invBehandlungIds: [], invPatientInsuranceType: null,
  });
});

test('Terminauswahl der Rechnung enthält keine abgesagten Termine', async () => {
  const sb = createClient('https://test.invalid', 'test-key', { auth: { persistSession: false }, global: {
    fetch: async url => {
      const u = new URL(url);
      let data = [];
      if (u.pathname.endsWith('/leads')) data = { title: 'Testpatient' };
      if (u.pathname.endsWith('/bookings')) {
        assert.equal(u.searchParams.get('owner_id'), 'eq.praxis');
        assert.equal(u.searchParams.get('status'), 'neq.cancelled');
        data = [{ id: 'aktiv', status: 'confirmed' }, { id: 'abgesagt', status: 'cancelled' }]
          .filter(b => b.status !== 'cancelled');
      }
      return new Response(JSON.stringify(data));
    },
  } });
  assert.deepEqual(await terminAuswahlLaden(sb, { ownerId: 'praxis', leadId: 'patient' }), [{ id: 'aktiv', status: 'confirmed' }]);
});

test('P5: terminAuswahlLaden sendet keine Namen, Telefonnummern oder E-Mails in GET-URLs und findet Alttermine', async () => {
  const urls = [];
  const sb = createClient('https://test.invalid', 'test-key', { auth: { persistSession: false }, global: {
    fetch: async url => {
      const u = new URL(url);
      urls.push(String(url));
      assert.doesNotMatch(u.search, /Muster|0170|muster@example\.invalid/);
      for (const [k, v] of u.searchParams.entries()) {
        if (k === 'select' || k === 'order') continue;
        assert.doesNotMatch(`${k}=${v}`, /customer_name|customer_phone|customer_email/i);
      }
      if (u.pathname.endsWith('/leads')) {
        return new Response(JSON.stringify({ first_name: 'Erika', last_name: 'Muster', title: 'Erika Muster', phone: '0170-112233', email: 'muster@example.invalid' }));
      }
      if (u.pathname.endsWith('/bookings') && u.searchParams.get('lead_id') === 'eq.patient') {
        return new Response(JSON.stringify([{ id: 'b-direkt', status: 'confirmed', start_time: '2030-01-02T10:00:00Z' }]));
      }
      if (u.pathname.endsWith('/bookings') && u.searchParams.get('lead_id') === 'is.null') {
        return new Response(JSON.stringify([
          { id: 'b-alt', lead_id: null, status: 'confirmed', start_time: '2030-01-01T10:00:00Z', customer_email: 'MUSTER@example.invalid' },
          { id: 'b-fremd', lead_id: null, status: 'confirmed', start_time: '2030-01-03T10:00:00Z', customer_name: 'Anderer Patient' },
        ]));
      }
      return new Response('[]');
    },
  } });
  const erg = await terminAuswahlLaden(sb, { ownerId: 'praxis', leadId: 'patient' });
  assert.deepEqual(erg.map(b => b.id), ['b-direkt', 'b-alt']);
  assert.ok(urls.length >= 3);
});

/* ── Ops 59e8e698: der Kombi-Termin auf der Selbstzahlerrechnung ──────────── */

test('die Abfrage holt booking_leistungen mit — sonst fehlt die zweite Leistung', async () => {
  let gesehen = '';
  const sb = createClient('https://test.invalid', 'test-key', { auth: { persistSession: false }, global: {
    fetch: async url => {
      const u = new URL(url);
      if (u.pathname.endsWith('/bookings')) gesehen = u.searchParams.get('select') || '';
      return new Response(JSON.stringify(u.pathname.endsWith('/leads') ? {} : []));
    },
  } });
  await terminAuswahlLaden(sb, { ownerId: 'praxis', leadId: 'patient' });
  assert.match(gesehen, /booking_leistungen/);
  assert.match(gesehen, /anzahl/);
  assert.match(gesehen, /sort_order/);
});

test('zwei Leistungen an einem Termin werden zwei Zeilen — in sort_order', () => {
  const zeilen = terminLeistungen({
    id: 'b1', service_id: 's1',
    services: { title: 'Behandlung', price: 40 },
    booking_leistungen: [
      { anzahl: 1, sort_order: 1, services: { title: 'Eingangsbefundung', price: 15, duration_minutes: 10 } },
      { anzahl: 1, sort_order: 0, services: { title: 'Behandlung', price: 40, duration_minutes: 30 } },
    ],
  });
  assert.deepEqual(zeilen.map(z => z.title), ['Behandlung', 'Eingangsbefundung']);
  assert.equal(zeilen.reduce((s, z) => s + z.unit_price * z.quantity, 0), 55);
});

test('anzahl wird als Menge übernommen, nicht als zweite Zeile', () => {
  const zeilen = terminLeistungen({
    booking_leistungen: [{ anzahl: 3, sort_order: 0, services: { title: 'Spange', price: 20 } }],
  });
  assert.equal(zeilen.length, 1);
  assert.equal(zeilen[0].quantity, 3);
});

// Termine von ausserhalb der Terminmaske (Backend, Serie, Warteliste,
// Termin-Anfrage) schreiben keine booking_leistungen-Zeile. Ohne Rückfall wäre
// ihre Rechnung leer — schlimmer als die Lücke, die die Karte beschreibt.
test('ohne booking_leistungen zählt die Hauptleistung des Termins', () => {
  const zeilen = terminLeistungen({
    service_id: 's1', services: { title: 'Podologie', price: 0, duration_minutes: 30,
      price_config: { durations: { 30: { active: true, price: 32.5 } } } },
    booking_leistungen: [],
  });
  assert.deepEqual(zeilen, [{ title: 'Podologie', unit_price: 32.5, quantity: 1, duration: 30 }]);
});

test('Termin ganz ohne Leistung liefert keine Zeile statt einer leeren', () => {
  assert.deepEqual(terminLeistungen({ id: 'b1' }), []);
  assert.deepEqual(terminLeistungen(null), []);
});

test('preisAusService: price schlägt price_config, sonst erste aktive Stufe', () => {
  assert.equal(preisAusService({ price: 40, price_config: { durations: { 30: { active: true, price: 99 } } } }), 40);
  assert.equal(preisAusService({ price_config: { durations: { 20: { active: false, price: 10 }, 30: { active: true, price: 25 } } } }), 25);
  assert.equal(preisAusService(null), 0);
});

test('die Beschriftung nennt beide Leistungen und ihre Summe', () => {
  const esc = s => String(s);
  const eur = n => n.toFixed(2) + ' €';
  const txt = terminBeschriftung({
    start_time: '2026-09-16T08:00:00Z',
    booking_leistungen: [
      { anzahl: 1, sort_order: 0, services: { title: 'Behandlung', price: 40, duration_minutes: 30 } },
      { anzahl: 2, sort_order: 1, services: { title: 'Eingangsbefundung', price: 15, duration_minutes: 10 } },
    ],
  }, { escapeHtml: esc, formatEur: eur });
  assert.match(txt, /Behandlung \+ 2× Eingangsbefundung/);
  assert.match(txt, /70\.00 €/);
  assert.match(txt, /40 Min/);
});

/* ── openInvEditor Lifecycle & Race Regression Tests (VM source extraction) ── */

import fs from 'node:fs';
import vm from 'node:vm';

const dashboardSrc = fs.readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');

function extractFunctionDecl(src, fnName) {
  const match = new RegExp(`(?:async\\s+)?function\\s+${fnName}\\s*\\([\\s\\S]*?\\n\\}`).exec(src);
  if (!match) throw new Error(`Function ${fnName} not found in dashboard.js`);
  return match[0];
}

function createEditorHarness({
  delayedCatalog = false,
  delayedPatients = false,
  loadPatientsError = null,
  catalogError = null,
  initialCache = [],
} = {}) {
  const events = [];
  const dom = {
    invPatientSelect: { id: 'invPatientSelect', value: '', disabled: false, focusCalls: 0, focus() { this.focusCalls++; } },
    invEditor: { id: 'invEditor', hidden: true },
    invEditorPraxisHinweis: { hidden: true, textContent: '' },
    invListWrap: { id: 'invListWrap', hidden: false },
    invLineBody: { id: 'invLineBody', innerHTML: '' },
    invEigenPct: { id: 'invEigenPct', value: 10 },
    invKasse: { id: 'invKasse', value: 10 },
    invNotes: { id: 'invNotes', value: '' },
    invPrintBtn: { id: 'invPrintBtn', disabled: true },
    invDmrzBtn: { id: 'invDmrzBtn', disabled: true },
    invSaveBtn: { id: 'invSaveBtn' },
  };

  let resolveCatalog;
  const catalogPromise = new Promise(resolve => { resolveCatalog = resolve; });
  let resolvePatients;
  const patientsPromise = new Promise(resolve => { resolvePatients = resolve; });

  const sandbox = {
    blattgebuehrFuer: () => 10,
    events,
    dom,
    document: {
      getElementById(id) {
        return dom[id] || null;
      },
    },
    window: { _currentInvoiceId: null },
    ownerProfile: { business_name: 'Chrome1911' },
    currentProfile: {},
    rechnungsPraxisHinweis,
    leererEditorZustand,
    leereTerminAuswahl() { events.push('leereTerminAuswahl'); },
    setzeSpeichernText(btn, isUpdate) { events.push(`setzeSpeichernText:${isUpdate}`); },
    calcInvTotals() { events.push('calcInvTotals'); },
    setzeDmrzKnopf,
    zeigeRechnungsModus(modus) {
      events.push(`zeigeRechnungsModus:${modus}`);
      dom.invEditor.hidden = (modus !== 'editor');
      dom.invListWrap.hidden = (modus !== 'liste');
    },
    loadInvPatients: async () => {
      events.push('loadInvPatients:start');
      if (loadPatientsError) throw loadPatientsError;
      if (delayedPatients) await patientsPromise;
      events.push('loadInvPatients:end');
    },
    ensureLeistungskatalog: async () => {
      events.push('ensureLeistungskatalog:start');
      if (catalogError) throw catalogError;
      if (delayedCatalog) await catalogPromise;
      events.push('ensureLeistungskatalog:end');
    },
    invListCache: initialCache,
    loadRechnungen: async () => { events.push('loadRechnungen'); },
    showToast(msg, type) { events.push(`showToast:${type}:${msg}`); },
    renderInvLines() { events.push('renderInvLines'); },
    updateInvForInsuranceType() { events.push('updateInvForInsuranceType'); },
    invLines: [],
    invPatientId: null,
    invPrescriptionId: null,
    invVerordnungId: null,
    invBehandlungIds: [],
    invPatientInsuranceType: null,
    console,
  };

  const context = vm.createContext(sandbox);
  const code = `
    ${extractFunctionDecl(fs.readFileSync(new URL('./rechnung-snapshot.js', import.meta.url), 'utf8'), 'zeigeRechnungsPraxisHinweis')}
    ${extractFunctionDecl(dashboardSrc, 'resetInvEditor')}
    ${extractFunctionDecl(dashboardSrc, 'openInvEditor')}
    ${extractFunctionDecl(dashboardSrc, 'closeInvEditor')}
    globalThis.resetInvEditor = resetInvEditor;
    globalThis.openInvEditor = openInvEditor;
    globalThis.closeInvEditor = closeInvEditor;
  `;
  vm.runInContext(code, context);

  return { context, events, dom, resolveCatalog, resolvePatients };
}

test('openInvEditor: reset erfolgt synchron zuerst, Editor bleibt während Laden verborgen', async () => {
  const { context, events, dom, resolveCatalog } = createEditorHarness({ delayedCatalog: true });
  context.invPatientInsuranceType = 'privat';

  const openPromise = context.openInvEditor();

  // Während Promise.all wartet:
  assert.equal(context.invPatientInsuranceType, null, 'Zustand muss sofort synchron zurückgesetzt sein');
  assert.equal(dom.invEditor.hidden, true, 'Editor muss während der Initialisierung verborgen sein (alle Controls gesperrt)');
  assert.ok(events.indexOf('leereTerminAuswahl') !== -1, 'resetInvEditor() muss vor Laden ausgeführt worden sein');
  assert.ok(events.indexOf('leereTerminAuswahl') < events.indexOf('zeigeRechnungsModus:liste'), 'reset vor liste-Modus');
  assert.ok(events.indexOf('zeigeRechnungsModus:liste') < events.indexOf('loadInvPatients:start'), 'liste-Modus vor asynchronem Laden');

  // Asynchrone Bereitschaft herstellen:
  resolveCatalog();
  await openPromise;

  assert.equal(dom.invEditor.hidden, false, 'Editor wird erst nach Abschluss aller Initialisierungen sichtbar');

  assert.equal(dom.invEditorPraxisHinweis.hidden, false);
  assert.match(dom.invEditorPraxisHinweis.textContent, /Straße/);

  // Benutzer wählt Privatpatient: Zustand darf nach Bereitschaft nicht mehr gelöscht werden
  context.invPatientInsuranceType = 'privat';
  dom.invPatientSelect.value = 'qa-privat-patient';
  assert.equal(context.invPatientInsuranceType, 'privat', 'Privat-Status bleibt nach erreichter Bereitschaft erhalten');
});

test('openInvEditor: bestehende Rechnung wird vollständig geladen BEVOR Editor sichtbar wird', async () => {
  const testInv = {
    id: 'inv-qa-42',
    patient_id: 'pat-123',
    line_items: [{ title: 'Podologische Behandlung', unit_price: 36.10, quantity: 1 }],
    eigenanteil_pct: 0,
    kassenzuzahlung: 0,
    notes: 'QA Test',
    invoice_type: 'privat',
  };
  const { context, dom, resolveCatalog } = createEditorHarness({
    delayedCatalog: true,
    initialCache: [testInv],
  });

  const openPromise = context.openInvEditor('inv-qa-42');
  assert.equal(dom.invEditor.hidden, true, 'Editor bleibt während des Ladens verborgen');

  resolveCatalog();
  await openPromise;

  assert.equal(dom.invEditor.hidden, false);
  assert.equal(context.invPatientInsuranceType, 'privat');
  assert.equal(context.invPatientId, 'pat-123');
  assert.equal(dom.invPatientSelect.value, 'pat-123');
});

test('closeInvEditor während Initialisierung bricht Session ab und verhindert spätere Anzeige', async () => {
  const { context, dom, resolveCatalog } = createEditorHarness({ delayedCatalog: true });

  const openPromise = context.openInvEditor();
  assert.equal(dom.invEditor.hidden, true);

  // Benutzer schließt vor Fertigstellung
  context.closeInvEditor();

  resolveCatalog();
  await openPromise;

  assert.equal(dom.invEditor.hidden, true, 'Editor darf nach Abbruch nicht wieder sichtbar werden');
});

test('Reopen während Initialisierung überschreibt neuere Session nicht', async () => {
  const inv1 = { id: 'inv-1', patient_id: 'pat-1', line_items: [], invoice_type: 'kasse' };
  const inv2 = { id: 'inv-2', patient_id: 'pat-2', line_items: [], invoice_type: 'privat' };
  const { context, dom, resolveCatalog, resolvePatients } = createEditorHarness({
    delayedCatalog: true,
    delayedPatients: true,
    initialCache: [inv1, inv2],
  });

  const p1 = context.openInvEditor('inv-1');
  const p2 = context.openInvEditor('inv-2');

  // Session 1 beendet später als Session 2 Start
  resolveCatalog();
  resolvePatients();

  await Promise.all([p1, p2]);

  assert.equal(context.window._currentInvoiceId, 'inv-2', 'Neuere Session inv-2 muss aktiv bleiben');
  assert.equal(context.invPatientInsuranceType, 'privat');
  assert.equal(context.invPatientId, 'pat-2');
});

test('loadInvPatients wirft Fehler wenn Supabase einen Fehler liefert', async () => {
  const sbMock = {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                order: async () => ({ data: null, error: new Error('PGRST500: internal server error') }),
              };
            },
          };
        },
      };
    },
  };
  const sandbox = {
    getOwnerId: () => 'test-owner',
    bizScope: q => q,   // Phase I: Standortfilter (hier ohne Standort)
    supabase: sbMock,
    document: { getElementById: () => ({ innerHTML: '' }) },
    displayNameWithBirth: l => l.first_name,
    escapeHtml: s => s,
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(extractFunctionDecl(dashboardSrc, 'loadInvPatients') + '\nglobalThis.loadInvPatients = loadInvPatients;', context);

  await assert.rejects(
    async () => { await context.loadInvPatients(); },
    /PGRST500/
  );
});

test('openInvEditor fängt Fehler von loadInvPatients ab, bleibt in liste und zeigt feste deutsche Fehlermeldung', async () => {
  const { context, events, dom } = createEditorHarness({
    loadPatientsError: new Error('PGRST_SENSITIVE_DB_LEAK'),
  });

  await context.openInvEditor();

  assert.equal(dom.invEditor.hidden, true, 'Editor darf bei Fehler nicht gerendert werden');
  assert.equal(dom.invListWrap.hidden, false, 'Modus muss auf liste bleiben');
  const errorToasts = events.filter(e => e.startsWith('showToast:error:'));
  assert.equal(errorToasts.length, 1);
  assert.equal(errorToasts[0], 'showToast:error:Rechnung konnte nicht geladen werden.', 'Feste deutsche Fehlermeldung');
  assert.ok(!events.some(e => e.includes('PGRST_SENSITIVE_DB_LEAK')), 'Keine Rohdaten im Toast');
});

test('openInvEditor fängt Fehler von ensureLeistungskatalog ab und bleibt in liste', async () => {
  const { context, events, dom } = createEditorHarness({
    catalogError: new Error('Catalog fetch failure'),
  });

  await context.openInvEditor();

  assert.equal(dom.invEditor.hidden, true, 'Editor darf bei Katalogfehler nicht gerendert werden');
  const errorToasts = events.filter(e => e.startsWith('showToast:error:'));
  assert.equal(errorToasts.length, 1);
  assert.equal(errorToasts[0], 'showToast:error:Rechnung konnte nicht geladen werden.');
});


test('Echter Leistungskatalog-Ladepfad propagiert Supabase-Fehler', async () => {
  const failure = new Error('catalog unavailable');
  const query = { select() { return this; }, or() { return this; }, then(resolve) { resolve({ data: null, error: failure }); } };
  const sandbox = { servicesCache: [], ownerServices: [], katalogNachladen: () => true, GKV_LEISTUNGSKATALOG: {}, getSector: () => 'privat', getOwnerId: () => 'owner', bizScope: q => q, supabase: { from: () => query }, console };
  const context = vm.createContext(sandbox);
  vm.runInContext(extractFunctionDecl(dashboardSrc, 'loadServices') + '\n' + extractFunctionDecl(dashboardSrc, 'ensureLeistungskatalog') + '\nglobalThis.ensure = ensureLeistungskatalog;', context);
  await assert.rejects(context.ensure(), /catalog unavailable/);
});

test('P2-2b: Zuzahlung nur mit tatsächlich zugeordnetem GKV-Rezept', async()=>{
  const sb=art=>({from:()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{rezeptart:art}})})});
  assert.match(await pruefeZuzahlungsBezug({supabase:sb('gkv'),rezeptId:null,invoiceType:'gkv',betrag:10}),/Verordnung/);
  for(const art of ['privat','selbstzahler','bg']) assert.match(await pruefeZuzahlungsBezug({supabase:sb(art),rezeptId:'rx',invoiceType:'gkv',betrag:10}),/GKV/);
  assert.equal(await pruefeZuzahlungsBezug({supabase:sb('gkv'),rezeptId:'rx',invoiceType:'gkv',betrag:10}),null);
  assert.equal(await pruefeZuzahlungsBezug({supabase:sb('privat'),rezeptId:null,invoiceType:'privat',betrag:10}),null);
});

test('GKV-Entwurf prüft Befreiung, Kassierstempel und hinterlegtes Soll in Cent', async () => {
  const pruefen = (rezept, betrag) => {
    const sb = { from: () => ({ select() { return this; }, eq() { return this; },
      maybeSingle: async () => ({ data: { rezeptart: 'gkv', ...rezept } }) }) };
    return pruefeZuzahlungsBezug({ supabase: sb, rezeptId: 'rx', invoiceType: 'gkv', betrag });
  };
  assert.match(await pruefen({ zuzahlung_befreit: true }, 12), /befreit/);
  assert.equal(await pruefen({ zuzahlung_befreit: true }, 0), null);
  assert.match(await pruefen({ zuzahlung_kassiert_am: '2026-11-30' }, 12), /bereits kassiert/);
  assert.match(await pruefen({ zuzahlung_eur: 0 }, 12), /weicht/);
  assert.match(await pruefen({ zuzahlung_eur: '12.29' }, 12.30), /weicht/);
  assert.equal(await pruefen({ zuzahlung_eur: '12.30' }, 12.2999999999), null);
  assert.equal(await pruefen({ zuzahlung_eur: null }, 12), null);
});

test('B-01 (#419): Verordnungs-Termine sind als verordnung_gebunden markiert, gesperrt und nicht als Selbstzahler übernehmbar', async () => {
  const sb = createClient('https://test.invalid', 'test-key', { auth: { persistSession: false }, global: {
    fetch: async url => {
      const u = new URL(url);
      if (u.pathname.endsWith('/prescription_sessions')) {
        return new Response(JSON.stringify([{ booking_id: 'b-vo-physio' }]));
      }
      if (u.pathname.endsWith('/leads')) return new Response(JSON.stringify({}));
      if (u.pathname.endsWith('/bookings')) {
        return new Response(JSON.stringify([
          { id: 'b-vo-physio', status: 'completed', start_time: '2026-12-02T10:00:00Z', services: { title: 'KG', price: 29.63 } },
          { id: 'b-vo-podo', status: 'completed', start_time: '2026-12-03T10:00:00Z', verordnung_id: 'v-1', services: { title: 'Podo', price: 51.92 } },
          { id: 'b-frei', status: 'completed', start_time: '2026-12-04T10:00:00Z', services: { title: 'Massage', price: 65 } },
        ]));
      }
      return new Response('[]');
    },
  } });
  const termine = await terminAuswahlLaden(sb, { ownerId: 'praxis', leadId: 'patient' });
  const nachId = Object.fromEntries(termine.map(t => [t.id, t]));
  assert.equal(nachId['b-vo-physio'].verordnung_gebunden, true);
  assert.equal(nachId['b-vo-podo'].verordnung_gebunden, true);
  assert.equal(nachId['b-frei'].verordnung_gebunden, undefined);

  const html = terminCheckboxenHtml(termine, {
    escapeHtml: s => String(s),
    formatEur: n => `${Number(n).toFixed(2)} €`,
  });
  assert.match(html, /id="invchk-b-vo-physio"[^>]*disabled/);
  assert.match(html, /id="invchk-b-vo-podo"[^>]*disabled/);
  assert.match(html, /gehört zu Verordnung/);
  assert.doesNotMatch(html, /id="invchk-b-frei"[^>]*disabled/);

  // Defense-in-Depth: selbst wenn alle Checkboxen im Container angehakt wären, bleiben VO-Termine ausgeschlossen
  const fakeContainer = {
    querySelectorAll: () => termine.map(t => ({ dataset: { bid: t.id } })),
  };
  const pos = gewaehlteTerminpositionen(fakeContainer, termine, [], 'selbstzahler', {});
  assert.deepEqual(pos.map(p => p.title), ['Massage']);
});

/* ── B-07 Nachtrag (gkv-302, 13.12.2026): Nichterscheinen + Ladefehler ───── */

function sbTermine({ sitzungen = [], termine = [], sitzungsFehler = false } = {}) {
  return createClient('https://test.invalid', 'test-key', { auth: { persistSession: false }, global: {
    fetch: async url => {
      const u = new URL(url);
      if (u.pathname.endsWith('/prescription_sessions')) {
        if (sitzungsFehler) return new Response(JSON.stringify({ message: 'kaputt' }), { status: 500 });
        return new Response(JSON.stringify(sitzungen));
      }
      if (u.pathname.endsWith('/leads')) return new Response(JSON.stringify({}));
      if (u.pathname.endsWith('/bookings') && u.searchParams.get('lead_id') === 'is.null') return new Response('[]');
      if (u.pathname.endsWith('/bookings')) return new Response(JSON.stringify(termine));
      return new Response('[]');
    },
  } });
}

test('B-07: nicht erschienene Termine sind keine Behandlung — gesperrt, markiert, nie übernommen', async () => {
  // Beim Nichterscheinen werden die Sitzungen der Verordnung freigegeben (no_show_session_links):
  // ohne eigene Sperre stünde der Termin danach als Privatbehandlung in der Liste.
  const sb = sbTermine({ termine: [
    { id: 'b-noshow', status: 'no_show', start_time: '2026-12-03T10:00:00Z', services: { title: 'KG', price: 29.63 } },
    { id: 'b-merker', status: 'confirmed', no_show: true, start_time: '2026-12-02T10:00:00Z', services: { title: 'KG', price: 29.63 } },
    { id: 'b-frei', status: 'completed', start_time: '2026-12-01T10:00:00Z', services: { title: 'Massage', price: 65 } },
  ] });
  const termine = await terminAuswahlLaden(sb, { ownerId: 'praxis', leadId: 'patient' });
  const nachId = Object.fromEntries(termine.map(t => [t.id, t]));
  assert.equal(nachId['b-noshow'].nicht_erschienen, true);
  assert.equal(nachId['b-merker'].nicht_erschienen, true);
  assert.equal(nachId['b-frei'].nicht_erschienen, undefined);

  const html = terminCheckboxenHtml(termine, { escapeHtml: s => String(s), formatEur: n => `${n} €` });
  assert.match(html, /id="invchk-b-noshow"[^>]*disabled/);
  assert.match(html, /id="invchk-b-merker"[^>]*disabled/);
  assert.match(html, /nicht erschienen/);
  assert.doesNotMatch(html, /id="invchk-b-frei"[^>]*disabled/);

  const alle = { querySelectorAll: () => termine.map(t => ({ dataset: { bid: t.id } })) };
  assert.deepEqual(gewaehlteTerminpositionen(alle, termine, [], 'selbstzahler', {}).map(p => p.title), ['Massage']);
});

test('Termine geben ihren Behandlungstag (Berliner Zeit) an die Position weiter, § 14 Abs. 4 Nr. 6 UStG', () => {
  const termine = [{ id: 'a', start_time: '2026-12-13T23:30:00.000Z', services: { title: 'Massage', price: 40 } }];
  const [zeile] = gewaehlteTerminpositionen({ querySelectorAll: () => [{ dataset: { bid: 'a' } }] }, termine, [], 'selbstzahler', {});
  assert.deepEqual(zeile.leistungsdaten, ['2026-12-14']);
});

test('B-07: die Terminabfragen lesen no_show mit', async () => {
  const selects = [];
  const sb = createClient('https://test.invalid', 'test-key', { auth: { persistSession: false }, global: {
    fetch: async url => {
      const u = new URL(url);
      if (u.pathname.endsWith('/bookings')) selects.push(u.searchParams.get('select') || '');
      return new Response(JSON.stringify(u.pathname.endsWith('/leads') ? { title: 'X' } : []));
    },
  } });
  await terminAuswahlLaden(sb, { ownerId: 'praxis', leadId: 'patient' });
  assert.equal(selects.length, 2);
  for (const sel of selects) assert.match(sel, /no_show/);
});

test('B-07: Fehler beim Laden der Verordnungs-Sitzungen → keine Termine statt ungeprüfter Liste', async () => {
  const sb = sbTermine({ sitzungsFehler: true, termine: [
    { id: 'b-vo', status: 'completed', start_time: '2026-12-02T10:00:00Z', services: { title: 'KG', price: 29.63 } },
  ] });
  assert.deepEqual(await terminAuswahlLaden(sb, { ownerId: 'praxis', leadId: 'patient' }), []);
});

test('B1 pruefeZuzahlungsBezug: prüft bei gesetzter apiBase verbindlich gegen E1-Soll', async () => {
  const rxNull = {
    auth: { getSession: async () => ({ data: { session: { access_token: 'tok-1' } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { rezeptart: 'kassen', zuzahlung_befreit: false, zuzahlung_kassiert_am: null, zuzahlung_eur: null }, error: null }) }) }) }),
  };
  const abw = await pruefeZuzahlungsBezug({
    supabase: rxNull, rezeptId: 'rx-1', invoiceType: 'gkv', betrag: 15.92, apiBase: 'https://api.test',
    fetchFn: /** @type {any} */ (async () => ({ ok: true, json: async () => ({ forderung: 27.76 }) })),
  });
  assert.match(String(abw), /27,76 €/, 'Abweichung vom E1-Soll wird gemeldet');
  const ok = await pruefeZuzahlungsBezug({
    supabase: rxNull, rezeptId: 'rx-1', invoiceType: 'gkv', betrag: 27.76, apiBase: 'https://api.test',
    fetchFn: /** @type {any} */ (async () => ({ ok: true, json: async () => ({ forderung: 27.76 }) })),
  });
  assert.equal(ok, null, 'Exaktes E1-Soll geht durch');
});

test('E5: Server-Sperre (422) hält bei Ergo und Logo die Zuzahlungsrechnung an; Physio und Podologie wie bisher', async () => {
  const pruefe = (/** @type {string | null} */ bereich, /** @type {any} */ antwort, extra = {}) => {
    const sb = {
      auth: { getSession: async () => ({ data: { session: { access_token: 'tok-1' } } }) },
      from: () => ({ select: (/** @type {string} */ felder) => { assert.match(felder, /\btherapie_bereich\b/); return { eq: () => ({ maybeSingle: async () => ({ data: { therapie_bereich: bereich, rezeptart: 'kassen', zuzahlung_befreit: false, zuzahlung_kassiert_am: null, zuzahlung_eur: null, ...extra }, error: null }) }) }; } }),
    };
    return pruefeZuzahlungsBezug({ supabase: sb, rezeptId: 'rx-1', invoiceType: 'gkv', betrag: 19.88, apiBase: 'https://api.test',
      fetchFn: /** @type {any} */ (async () => ({ ok: false, status: 422, json: async () => { if (antwort instanceof Error) throw antwort; return antwort; } })) });
  };
  const satz = 'Blankoverordnungen der Ergotherapie können noch nicht abgerechnet werden.';
  const codes = ['ERGO_BLANKO_NICHT_ABRECHENBAR', 'TELEMEDIZIN_NICHT_ABRECHENBAR', 'POSITION_54503_ALTFALL', 'ERGO_VERTRAG_GEMISCHT'];
  for (const code of codes) {
    for (const bereich of ['ergo', 'stimme', null]) assert.equal(await pruefe(bereich, { error: satz, code }), satz, `${bereich} ${code}`);
  }
  assert.equal(await pruefe('ergo', { error: satz }), satz, 'auch ohne Code');
  assert.equal(await pruefe('ergo', { error: satz }, { zuzahlung_eur: 19.88 }), satz, 'ein passender hinterlegter Betrag hebt die Sperre nicht auf');
  assert.match(String(await pruefe('ergo', new Error('kein JSON'))), /nicht berechnet werden/, 'ohne lesbaren Text trotzdem anhalten');
  for (const bereich of ['physio', 'podo']) assert.equal(await pruefe(bereich, { error: 'Andere Meldung', code: 'X' }), null, bereich);
  assert.equal(await pruefe(null, { error: 'Andere Meldung', code: 'HEILMITTEL_INDEX' }), null, 'ohne Bereich zählt nur der Code der Ergo-Sperre');
});

/** @param {string | null} bereich @param {any} antwort  Error = keine Verbindung @param {any} [opts] */
function sollFrage(bereich, antwort, { betrag = 19.88, token = 'tok-1', rx = {}, art = 'gkv' } = {}) {
  let gefragt = 0;
  const sb = {
    auth: { getSession: async () => ({ data: { session: token ? { access_token: token } : null } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { therapie_bereich: bereich, rezeptart: 'kassen', zuzahlung_befreit: false, zuzahlung_kassiert_am: null, zuzahlung_eur: 19.88, ...rx }, error: null }) }) }) }),
  };
  const fetchFn = /** @type {any} */ (async () => { gefragt++; if (antwort instanceof Error) throw antwort; return antwort; });
  return pruefeZuzahlungsBezug({ supabase: sb, rezeptId: 'rx-1', invoiceType: art, betrag, apiBase: 'https://api.test', fetchFn }).then(text => ({ text, gefragt }));
}
const UNGEPRUEFT = 'Die Zuzahlung konnte nicht geprüft werden. Bitte erneut versuchen.';
const http = (/** @type {number} */ status, /** @type {any} */ body = null) => ({ ok: status === 200, status, json: async () => { if (body === null) throw new Error('kein JSON'); return body; } });

test('E5: ohne Serverantwort kein Rückfall auf den hinterlegten Betrag bei Ergo und Logo; Physio und Podologie wie bisher', async () => {
  for (const antwort of [new Error('Netz weg'), http(500, { error: 'x' }), http(503), http(404, { error: 'x' }), http(200), http(200, {})]) {
    for (const bereich of ['ergo', 'stimme']) assert.equal((await sollFrage(bereich, antwort)).text, UNGEPRUEFT, `${bereich} ${JSON.stringify(antwort)}`);
    for (const bereich of ['physio', 'podo', null]) assert.equal((await sollFrage(bereich, antwort)).text, null, `${bereich} ${JSON.stringify(antwort)}`);
  }
  assert.equal((await sollFrage('ergo', http(200, { forderung: 19.88 }), { token: '' })).text, UNGEPRUEFT, 'ohne Anmeldung');
  assert.equal((await sollFrage('physio', http(200, { forderung: 19.88 }), { token: '' })).text, null);
  assert.equal((await sollFrage('ergo', http(200, { forderung: 19.88 }))).text, null, 'geprüft und gleich');
});

test('E5: Zuzahlung 0 auf gesperrter Ergo-Verordnung hält an, weil Zeilen und Zwischensumme als GKV-Betrag in den DMRZ-Export gehen', async () => {
  const satz = 'Telemedizin kann noch nicht abgerechnet werden.';
  const gesperrt = http(422, { error: satz, code: 'TELEMEDIZIN_NICHT_ABRECHENBAR' });
  for (const bereich of ['ergo', null]) assert.equal((await sollFrage(bereich, gesperrt, { betrag: 0 })).text, satz, String(bereich));
  assert.equal((await sollFrage('ergo', new Error('Netz weg'), { betrag: 0 })).text, UNGEPRUEFT);
  assert.equal((await sollFrage('ergo', http(500), { betrag: 0 })).text, UNGEPRUEFT);
  // Erlaubte Verordnung: 0 bleibt möglich (befreit oder Entwurf), auch wenn etwas offen oder schon kassiert ist.
  for (const rx of [{ zuzahlung_befreit: true }, { zuzahlung_kassiert_am: '2026-12-01' }, {}]) {
    assert.equal((await sollFrage('ergo', http(200, { forderung: 19.88 }), { betrag: 0, rx })).text, null);
  }
  assert.equal((await sollFrage('ergo', http(422, { error: 'Preis fehlt', code: 'PREIS' }), { betrag: 0 })).text, null, 'nur die Ergo-Sperre hält bei 0 an');
  assert.equal((await sollFrage(null, new Error('Netz weg'), { betrag: 0 })).text, null);
  for (const bereich of ['physio', 'podo', 'stimme']) assert.deepEqual(await sollFrage(bereich, gesperrt, { betrag: 0 }), { text: null, gefragt: 0 }, bereich);
  for (const art of ['privat', 'selbstzahler', 'bg']) assert.deepEqual(await sollFrage('ergo', gesperrt, { betrag: 0, art }), { text: null, gefragt: 0 }, art);
  assert.deepEqual(await sollFrage('ergo', gesperrt, { betrag: 0, rx: { rezeptart: 'privat' } }), { text: null, gefragt: 0 });
});

test('BG in der Ergotherapie: Terminrechnung übernimmt keinen Kassenpreis, eigene Preise bleiben', () => {
  const termine = [
    { id: 'a', start_time: '2026-10-05T10:00:00Z', services: { title: 'MFB', price: 50, is_gkv: true, gkv_position_nr: '54102' } },
    { id: 'b', start_time: '2026-10-06T10:00:00Z', services: { title: 'Eigene', price: 65 } },
  ];
  const alle = { querySelectorAll: () => termine.map(t => ({ dataset: { bid: t.id } })) };
  const preise = (typ, bereich) => gewaehlteTerminpositionen(alle, termine, [], typ, {}, bereich).map(p => p.unit_price);
  assert.deepEqual(preise('bg', 'ergotherapie'), [0, 65]);
  assert.deepEqual(preise('selbstzahler', 'ergotherapie'), [50, 65]);
  assert.deepEqual(preise('bg', 'physiotherapie'), [50, 65]);
  assert.equal('gkvGesperrt' in gewaehlteTerminpositionen(alle, termine, [], 'bg', {}, 'ergotherapie')[0], false);
});
