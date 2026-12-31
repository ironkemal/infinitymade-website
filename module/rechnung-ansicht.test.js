import { test } from 'node:test';
import assert from 'node:assert/strict';

import { rechnungsModus, zeigeRechnungsModus, renderRezeptBadges, mountRechnungsansicht, renderInvList, openInvView, rechnungsStatus, rechnungsSummen, PARAGRAPH_14C_HINWEIS, entwurfSitzungIds, betragZelleHtml } from './rechnung-ansicht.js';

// Regressionstest für Bug 1 (Ops-Meldung, 09.09.2026): "Rechnung speichern
// schliesst den Editor nicht — es wirkt, als wäre nichts passiert." Die Regel
// muss in JEDEM Modus genau eine der drei Flächen zeigen.

test('rechnungsModus: "liste" zeigt nur die Liste + Neue-Rechnung-Knopf', () => {
  const h = rechnungsModus('liste');
  assert.equal(h.invListWrap, false);
  assert.equal(h.invEditor, true);
  assert.equal(h.invView, true);
  assert.equal(h.invNewBtn, false);
});

test('rechnungsModus: "editor" zeigt nur den Editor', () => {
  const h = rechnungsModus('editor');
  assert.equal(h.invListWrap, true);
  assert.equal(h.invEditor, false);
  assert.equal(h.invView, true);
  assert.equal(h.invNewBtn, true);
});

test('rechnungsModus: "ansicht" zeigt nur die Druckansicht, Neue-Rechnung-Knopf weg', () => {
  const h = rechnungsModus('ansicht');
  assert.equal(h.invListWrap, true);
  assert.equal(h.invEditor, true);
  assert.equal(h.invView, false);
  assert.equal(h.invNewBtn, true);
});

test('in jedem Modus ist genau eine der drei Flächen sichtbar (nicht null, nicht zwei)', () => {
  for (const modus of ['liste', 'editor', 'ansicht']) {
    const h = rechnungsModus(modus);
    const sichtbar = [!h.invListWrap, !h.invEditor, !h.invView].filter(Boolean).length;
    assert.equal(sichtbar, 1, `Modus "${modus}" zeigt ${sichtbar} Flächen statt 1`);
  }
});

test('zeigeRechnungsModus("ansicht") setzt .hidden an allen vier Elementen', () => {
  const gesetzt = {};
  global.document = {
    getElementById: (id) => ({
      set hidden(v) { gesetzt[id] = v; },
      get hidden() { return gesetzt[id]; },
    }),
  };
  zeigeRechnungsModus('ansicht');
  assert.deepEqual(gesetzt, { invListWrap: true, offenePosten: true, invEditor: true, invView: false, invNewBtn: true });
});

test('zeigeRechnungsModus uebersteht ein fehlendes Element (kein Wurf)', () => {
  global.document = { getElementById: () => null };
  assert.doesNotThrow(() => zeigeRechnungsModus('liste'));
});

test('renderRezeptBadges: kein verknuepftes Rezept -> Platzhalter-Badge', () => {
  mountRechnungsansicht({ escapeHtml: (s) => s });
  const html = renderRezeptBadges({ prescriptions: null });
  assert.match(html, /Kein verknüpftes Rezept/);
});

test('renderRezeptBadges: DMRZ exportiert -> "DMRZ ✓"-Badge', () => {
  mountRechnungsansicht({ escapeHtml: (s) => s });
  const html = renderRezeptBadges({ prescriptions: { rezept_typ: 'blanko', dmrz_exported_at: '2026-09-01T10:00:00Z' } });
  assert.match(html, /DMRZ ✓/);
});

test('renderInvList: blendet fuer ZU den Zahlungsknopf aus', () => {
  let innerHTML = '';
  global.document = {
    getElementById: (id) => {
      if (id === 'invListBody') return { set innerHTML(val) { innerHTML = val; }, get innerHTML() { return innerHTML; }, querySelectorAll: () => [] };
      if (id === 'invListEmpty') return { hidden: true };
      return null;
    }
  };
  mountRechnungsansicht({
    escapeHtml: (s) => s,
    formatEur: (n) => `${n} €`,
    liste: () => [
      { id: 'zu-1', invoice_number: 'ZU-2026-0001', invoice_type: 'zuzahlung', status: 'sent', payment_status: 'pending', total_patient: 10 },
      { id: 'gkv-1', invoice_number: 'INV-2026-0001', invoice_type: 'gkv', status: 'sent', payment_status: 'pending', total_patient: 20 },
    ],
  });
  renderInvList();
  assert.ok(!innerHTML.includes('data-id="zu-1" title="Zahlungseingang verbuchen"'), 'ZU darf keinen Zahlungsknopf haben');
  assert.ok(innerHTML.includes('data-id="gkv-1" title="Zahlungseingang verbuchen"'), 'GKV muss Zahlungsknopf haben');
});


test('P2-1: bezahlter Beleg ohne Frist, Bankblock leer ausgeblendet, IK nur Praxis', async () => {
  const nodes = new Map();
  global.document = { getElementById: id => { if (!nodes.has(id)) nodes.set(id, { textContent:'', innerHTML:'', hidden:false, style:{}, parentElement:{style:{}},removeAttribute(){},addEventListener(){} }); return nodes.get(id); } };
  const inv = { id:'inv', patient_id:'patient', invoice_type:'privat', status:'paid', issued_at:'2026-01-03', empfaenger_snapshot:{art:'patient',name:'Test Person',geburtsdatum:'1950-01-03'}, paid_at:'2026-11-17T16:00:00Z', created_at:'2026-11-17', line_items:[], aussteller_snapshot:{name:'Testpraxis',strasse:'Weg 1',plzOrt:'12345 Ort',ik:'123456789',bank:{}} };
  const q = { select(){return this;},eq(){return this;},in(){return this;},maybeSingle:async()=>({data:null}) };
  mountRechnungsansicht({liste:()=>[inv],profile:()=>({}),escapeHtml:s=>s,supabase:{from:()=>q},leistungszeitraum:()=>({}),fuelleBelegPositionen(){},merkeRechnung(){},showToast(){}});
  await openInvView('inv');
  assert.equal(nodes.get('invvDate').textContent,'03.01.2026');
  assert.match(nodes.get('invvPatient').innerHTML,/03.01.1950/);
  assert.equal(nodes.get('invvPaymentTerms').textContent,'Bezahlt am 17.11.2026');
  assert.equal(nodes.get('invvFooterBank').parentElement.style.display,'none');
  assert.doesNotMatch(nodes.get('invvFooterTax').textContent,/IK:/);
  assert.match(nodes.get('invvBizMeta').textContent,/IK: 123456789/);
});


// Klicktest 14.12.2026 (#419, E6): Die Ansicht zeigte nach „Abschließen" „Status: Gesendet",
// die Liste „Offen" — die Rechnung war aber nie versendet. Ansicht und Liste nutzen dieselbe Regel.
test('Ansicht: Status kommt aus rechnungsStatus() wie in der Liste, nie „Gesendet"', async () => {
  const faelle = [
    [{ status: 'sent', payment_status: 'pending', total_patient: 12.5 }, 'Offen'],
    [{ status: 'sent', payment_status: 'partial', total_patient: 12.5 }, 'Teilweise bezahlt'],
    [{ status: 'sent', payment_status: 'paid', total_patient: 12.5 }, 'Bezahlt'],
    [{ status: 'draft', payment_status: 'pending', total_patient: 12.5 }, 'Entwurf'],
    [{ status: 'cancelled', payment_status: 'pending', total_patient: 12.5 }, 'Storniert'],
    [{ status: 'sent', payment_status: 'pending', total_patient: -12.5, storno_von: 'orig' }, 'Stornobeleg'],
  ];
  for (const [teil, erwartet] of faelle) {
    const nodes = new Map();
    global.document = { getElementById: id => { if (!nodes.has(id)) nodes.set(id, { textContent:'', innerHTML:'', hidden:false, style:{}, parentElement:{style:{}},removeAttribute(){},addEventListener(){} }); return nodes.get(id); } };
    const inv = { id:'inv', patient_id:'patient', invoice_type:'selbstzahler', issued_at:'2026-12-14', created_at:'2026-12-14', line_items:[], empfaenger_snapshot:{art:'patient',name:'Test Person'}, aussteller_snapshot:{name:'Testpraxis',strasse:'Weg 1',plzOrt:'12345 Ort',bank:{}}, ...teil };
    const q = { select(){return this;},eq(){return this;},in(){return this;},maybeSingle:async()=>({data:null}) };
    mountRechnungsansicht({liste:()=>[inv],profile:()=>({}),escapeHtml:s=>s,supabase:{from:()=>q},leistungszeitraum:()=>({}),fuelleBelegPositionen(){},merkeRechnung(){},showToast(){}});
    await openInvView('inv');
    assert.equal(nodes.get('invvStatus').textContent, erwartet, JSON.stringify(teil));
  }
});

// Seiten-Feinschliff 06.12.2026: EIN Status je Rechnung statt zwei Pillen.
test('rechnungsStatus: ein Zustand aus Beleg- und Zahlstatus', () => {
  assert.equal(rechnungsStatus({ status: 'draft', payment_status: 'pending' }).key, 'entwurf');
  assert.equal(rechnungsStatus({ status: 'sent', payment_status: 'pending', total_patient: 10 }).key, 'offen');
  assert.equal(rechnungsStatus({ status: 'sent', payment_status: 'partial', total_patient: 10 }).key, 'teilbezahlt');
  assert.equal(rechnungsStatus({ status: 'sent', payment_status: 'paid' }).key, 'bezahlt');
  assert.equal(rechnungsStatus({ status: 'paid', payment_status: 'pending' }).key, 'bezahlt');
  assert.equal(rechnungsStatus({ status: 'cancelled', payment_status: 'pending' }).key, 'storniert');
  // Gegenbelege sind nie eine offene Forderung (canli-test 10.10.2026)
  assert.equal(rechnungsStatus({ status: 'sent', payment_status: 'pending', storno_von: 'x', total_patient: -10 }).key, 'gegenbeleg');
  assert.equal(rechnungsStatus({ status: 'sent', payment_status: 'pending', total_patient: -5 }).key, 'gegenbeleg');
  assert.equal(rechnungsStatus({}).key, 'entwurf');
  // Ohne Zahlstatus kein „Offen" (wie die alte Pille): ausgestellt, zählt nicht in die Summe
  assert.equal(rechnungsStatus({ status: 'sent', payment_status: null, total_patient: 10 }).key, 'ausgestellt');
  assert.equal(rechnungsSummen([{ status: 'sent', payment_status: null, total_patient: 10 }]).offen, 0);
});

test('rechnungsSummen: offen (inkl. teilweise), bezahlt im laufenden Monat, Entwürfe; Storno zählt nicht', () => {
  const jetzt = new Date('2026-10-23T10:00:00Z');
  const s = rechnungsSummen([
    { status: 'sent', payment_status: 'pending', total_patient: 84 },
    { status: 'sent', payment_status: 'partial', total_patient: 126 },
    { status: 'sent', payment_status: 'paid', paid_at: '2026-10-20T09:00:00Z', total_patient: 42 },
    { status: 'paid', payment_status: 'paid', paid_at: '2026-09-30T09:00:00Z', total_patient: 99 },
    { status: 'draft', payment_status: 'pending', total_patient: 65 },
    { status: 'cancelled', payment_status: 'pending', total_patient: 42 },
    { status: 'sent', payment_status: 'pending', storno_von: 'a', total_patient: -84 },
    { status: 'sent', payment_status: 'pending', total_patient: 0.1 },
    { status: 'sent', payment_status: 'pending', total_patient: 0.2 },
  ], jetzt);
  assert.equal(s.offen, 4);
  assert.equal(s.teilbezahlt, 1);
  assert.equal(s.offenBetrag, 210.3); // in Cent gerechnet: kein 210.29999
  assert.equal(s.bezahltMonat, 42);
  assert.equal(s.bezahlt, 1);
  assert.equal(s.entwuerfe, 1);
});

test('renderInvList (Alt-Design): eine Status-Pille je Zeile, Nummer escaped, ZU ohne Zahlungsknopf', () => {
  let innerHTML = '';
  const tbody = { set innerHTML(v) { innerHTML = v; }, get innerHTML() { return innerHTML; }, querySelectorAll: () => [], closest: () => null };
  global.document = {
    documentElement: { dataset: {} },
    createElement: () => ({ set innerHTML(_) {}, querySelector: () => null, querySelectorAll: () => [] }),
    getElementById: (id) => {
      if (id === 'invListBody') return tbody;
      if (id === 'invListEmpty') return { hidden: true };
      return null;
    },
  };
  mountRechnungsansicht({
    escapeHtml: (s) => String(s).replace(/</g, '&lt;'),
    formatEur: (n) => `${n} €`,
    liste: () => [
      { id: 'zu-1', invoice_number: 'ZU-<1>', invoice_type: 'zuzahlung', status: 'sent', payment_status: 'pending', total_patient: 10 },
      { id: 'p-1', invoice_number: 'RE-1', invoice_type: 'privat', status: 'sent', payment_status: 'pending', total_patient: 20 },
      { id: 'p-2', invoice_number: 'RE-2', invoice_type: 'privat', status: 'paid', payment_status: 'paid', total_patient: 30 },
      // Alte Knopfregel: Belegstatus „paid", Zahlstatus noch offen -> Knopf bleibt
      { id: 'p-3', invoice_number: 'RE-3', invoice_type: 'privat', status: 'paid', payment_status: 'pending', total_patient: 40 },
    ],
  });
  renderInvList();
  assert.equal((innerHTML.match(/class="hw-pille/g) || []).length, 4);
  assert.ok(innerHTML.includes('data-id="p-3" title="Zahlungseingang verbuchen"'), 'alte Knopfregel bleibt');
  assert.ok(innerHTML.includes('ZU-&lt;1>'), 'Rechnungsnummer wird escaped');
  assert.ok(!innerHTML.includes('data-id="zu-1" title="Zahlungseingang verbuchen"'));
  assert.ok(innerHTML.includes('data-id="p-1" title="Zahlungseingang verbuchen"'));
  assert.ok(!innerHTML.includes('data-id="p-2" title="Zahlungseingang verbuchen"'), 'Bezahlt: kein Zahlungsknopf');
  assert.doesNotMatch(innerHTML, /Gesendet/);
});

test('rechnungsSummen: mit offenen Posten zählt der Rest, Zuzahlungsrechnungen zählen dort (Ops #419)', () => {
  const s = rechnungsSummen([
    { id: 'a', status: 'sent', payment_status: 'partial', total_patient: 100 },
    { id: 'zu', invoice_type: 'zuzahlung', status: 'sent', payment_status: 'pending', total_patient: 18.88 },
  ], new Date('2026-12-14T10:00:00Z'), new Map([['a', 60]]));
  assert.deepEqual([s.offen, s.offenBetrag, s.teilbezahlt], [1, 60, 1]);
});

test('M-32: fehlende Steuernummer/USt-IdNr. blendet Steuer-Block aus statt STEUER — zu drucken', async () => {
  const nodes = new Map();
  global.document = { getElementById: id => { if (!nodes.has(id)) nodes.set(id, { textContent:'', innerHTML:'', hidden:false, style:{}, parentElement:{style:{}}, removeAttribute(){}, addEventListener(){} }); return nodes.get(id); } };
  const inv = { id:'inv-m32', patient_id:'patient', invoice_type:'privat', status:'sent', issued_at:'2026-12-14', created_at:'2026-12-14', line_items:[], empfaenger_snapshot:{art:'patient',name:'Test Person'}, aussteller_snapshot:{name:'Praxis QA',strasse:'Weg 1',plzOrt:'12345 Ort',bank:{}}, steuernummer_snapshot: null, ust_id_snapshot: null };
  const q = { select(){return this;}, eq(){return this;},in(){return this;}, maybeSingle:async()=>({data:null}) };
  mountRechnungsansicht({ liste:()=>[inv], profile:()=>({ steuernummer: '', ust_id: '' }), escapeHtml:s=>s, supabase:{from:()=>q}, leistungszeitraum:()=>({}), fuelleBelegPositionen(){}, merkeRechnung(){}, showToast(){} });
  await openInvView('inv-m32');
  assert.equal(nodes.get('invvFooterTax').textContent, '');
  assert.equal(nodes.get('invvFooterTax').parentElement.style.display, 'none');
});

test('Schritt 8: Storno nur bei Saldo 0, § 14c-Hinweis + Pflichtgrund, Als neuen Entwurf kopieren, Altentwurf-Hinweis', async () => {
  const nodes = new Map();
  global.document = { getElementById: id => { if (!nodes.has(id)) nodes.set(id, { textContent:'', innerHTML:'', hidden:false, disabled:false, style:{}, parentElement:{style:{}}, removeAttribute(){}, addEventListener(){} }); return nodes.get(id); } };
  const q = { select(){return this;}, eq(){return this;},in(){return this;}, maybeSingle:async()=>({data:null}) };
  const origFetch = globalThis.fetch;
  const fetchCalls = [];
  globalThis.fetch = async (url, init = {}) => {
    fetchCalls.push({ url: String(url), body: init.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ gegenbeleg_nummer: 'INV-2026-0199' }), { status: 201, headers: { 'content-type': 'application/json' } });
  };
  try {
    const basis = { patient_id:'p1', invoice_type:'privat', invoice_number:'INV-2026-0010', issued_at:'2026-12-14', created_at:'2026-12-14', line_items:[], empfaenger_snapshot:{art:'patient',name:'Test Person'}, aussteller_snapshot:{name:'Praxis QA',strasse:'Weg 1',plzOrt:'12345 Ort',bank:{}} };
    const invPaid = { ...basis, id:'inv-paid', status:'paid', payment_status:'paid' };
    const invOpen = { ...basis, id:'inv-open', status:'sent', payment_status:'pending' };
    const invAltDraft = { ...basis, id:'inv-draft', status:'draft', payment_status:'pending', prescription_id:'rx-1', line_items:[{ title:'KG', quantity:1 }] };

    const bestaetigt = [];
    const gefragt = [];
    const kopiert = [];
    const toasts = [];
    let zahlungenGeoeffnet = 0;

    mountRechnungsansicht({
      liste: () => [invPaid, invOpen, invAltDraft],
      profile: () => ({}),
      escapeHtml: s => s,
      supabase: { from: () => q },
      apiBasis: 'https://api.invalid/api',
      token: async () => 'tok-1',
      leistungszeitraum: () => ({}),
      fuelleBelegPositionen() {},
      merkeRechnung() {},
      neuLaden: async () => {},
      showToast: (m, t) => toasts.push([m, t]),
      bestaetige: async (opts) => { bestaetigt.push(opts); return false; },
      frageGrund: async (opts) => { gefragt.push(opts); return 'Falscher Empfänger'; },
      starteZahlungseingang: async () => { zahlungenGeoeffnet++; return false; },
      alsEntwurfKopieren: (id) => kopiert.push(id),
    });

    // 1. Bezahlte Rechnung: Storno verweist auf „Erst Zahlungen stornieren oder erstatten“, kein Server-Storno
    await openInvView('inv-paid');
    assert.equal(nodes.get('invvCopyDraftBtn').hidden, false);
    await nodes.get('invvCopyDraftBtn').onclick();
    assert.match(bestaetigt.pop().message, /zwei Rechnungen für dieselbe Leistung/);
    assert.deepEqual(kopiert, [], 'noch gültige Rechnung nur nach Rückfrage kopieren');
    await nodes.get('invvStornoBtn').onclick();
    assert.match(bestaetigt[0].message, /Erst Zahlungen stornieren oder erstatten/);
    assert.equal(fetchCalls.length, 0);
    assert.equal(zahlungenGeoeffnet, 0);

    // 2. Offene Rechnung (Saldo 0): § 14c-Hinweis im Pflichtgrund-Dialog + Server-Storno
    await openInvView('inv-open');
    await nodes.get('invvStornoBtn').onclick();
    assert.equal(gefragt.length, 1);
    assert.ok(gefragt[0].message.includes(PARAGRAPH_14C_HINWEIS));
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, 'https://api.invalid/api/billing/rechnungen/inv-open/storno');
    assert.deepEqual(fetchCalls[0].body, { grund: 'Falscher Empfänger' });

    assert.match(bestaetigt.pop().title, /Neue Rechnung vorbereiten/, 'nach dem Storno den nächsten Schritt anbieten');

    // 3. Altentwurf ohne sitzung_ids: Hinweis im Abschluss-Dialog, kein Kopieren-Knopf
    await openInvView('inv-draft');
    assert.equal(nodes.get('invvCopyDraftBtn').hidden, true);
    await nodes.get('invvFinalizeBtn').onclick();
    assert.match(bestaetigt[1].message, /ältere Entwurf enthält keine Sitzungsverknüpfung/);
    assert.equal(toasts.some(t => t[1] === 'error'), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('F16 (Abnahme 14.12.2026): Storno-Beleg/Gegenbeleg bietet keinen „Zahlung“-Knopf an', async () => {
  const { zahlungsknopfZeigen } = await import('./rechnung-ansicht.js');
  assert.equal(zahlungsknopfZeigen({ status: 'sent', payment_status: 'pending', invoice_type: 'privat', total_patient: 65 }), true);
  assert.equal(zahlungsknopfZeigen({ status: 'sent', payment_status: 'pending', invoice_type: 'privat', total_patient: -35.59, storno_von: 'x' }), false);
  assert.equal(zahlungsknopfZeigen({ status: 'sent', payment_status: 'pending', invoice_type: 'privat', total_patient: -10 }), false);
  assert.equal(zahlungsknopfZeigen({ status: 'cancelled', payment_status: 'pending', invoice_type: 'privat', total_patient: 65 }), false);
  assert.equal(zahlungsknopfZeigen({ status: 'draft', payment_status: 'pending', invoice_type: 'privat', total_patient: 65 }), false);
  assert.equal(zahlungsknopfZeigen({ status: 'sent', payment_status: 'paid', invoice_type: 'privat', total_patient: 65 }), false);
  assert.equal(zahlungsknopfZeigen({ status: 'sent', payment_status: 'pending', invoice_type: 'zuzahlung', total_patient: 28.21 }), false);
});

// Gesamttest 14.12.2026: „DMRZ offen“ stand an Privatrechnungen und Gegenbelegen, obwohl der
// DMRZ-Export dort gesperrt ist (setzeDmrzKnopf). Kennung nur, wo der Export möglich ist.
test('renderRezeptBadges: DMRZ-Kennung nur bei exportierbarer Rechnung', () => {
  mountRechnungsansicht({ escapeHtml: (s) => s });
  const rx = { rezept_typ: 'standard', dmrz_exported_at: null };
  for (const invoice_type of ['privat', 'selbstzahler', 'bg', 'zuzahlung']) {
    assert.doesNotMatch(renderRezeptBadges({ invoice_type, prescriptions: rx }), /DMRZ/, invoice_type);
  }
  assert.doesNotMatch(renderRezeptBadges({ invoice_type: 'gkv', storno_von: 'orig', total_patient: -10, prescriptions: rx }), /DMRZ/, 'Gegenbeleg');
  assert.match(renderRezeptBadges({ invoice_type: 'gkv', prescriptions: rx }), /DMRZ offen/);
});

test('renderInvList: Privatrechnung ohne „DMRZ offen“, GKV-Rechnung mit', () => {
  let innerHTML = '';
  global.document = {
    getElementById: (id) => {
      if (id === 'invListBody') return { set innerHTML(val) { innerHTML = val; }, get innerHTML() { return innerHTML; }, querySelectorAll: () => [] };
      if (id === 'invListEmpty') return { hidden: true };
      return null;
    }
  };
  mountRechnungsansicht({
    escapeHtml: (s) => s,
    formatEur: (n) => `${n} €`,
    liste: () => [
      { id: 'p-1', invoice_number: 'INV-2026-0001', invoice_type: 'privat', status: 'sent', payment_status: 'pending', total_patient: 10, prescriptions: { rezept_typ: 'standard' } },
    ],
  });
  renderInvList();
  assert.doesNotMatch(innerHTML, /DMRZ/);
});

test('B3 entwurfSitzungIds: sammelt eindeutige Sitzungs-IDs aus Entwurfspositionen', () => {
  assert.deepEqual(entwurfSitzungIds({ line_items: [{ sitzung_ids: ['s1', 's2'] }, { sitzung_ids: ['s2', 's3'] }, {}] }), ['s1', 's2', 's3']);
  assert.deepEqual(entwurfSitzungIds({ line_items: [] }), []);
  assert.deepEqual(entwurfSitzungIds(null), []);
});

test('Prüfbericht 20.12.2026: betragZelleHtml zeigt Gesamtbetrag + Patientenanteil getrennt bei GKV', () => {
  const eur = (n) => `${Number(n).toFixed(2)} €`;
  const gkv = betragZelleHtml({ subtotal: 14.66, total_patient: 0 }, eur);
  assert.match(gkv, /14\.66 €/);
  assert.match(gkv, /Patient: 0\.00 €/);
  const pkv = betragZelleHtml({ subtotal: 60, brutto_gesamt: 60, total_patient: 60 }, eur);
  assert.equal(pkv, '60.00 €');
});
