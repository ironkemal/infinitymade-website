/**
 * behandlungsdoku-ergo.test.js — Unit- und Logiktests für Scheibe E16 (Ergo: Verlauf je Termin auf behandlungsnotizen).
 * Deckt D-01..D-05, D-20, Paginierung von bookings in ladeDoku und Regression Physio/Podo/Logo ab.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DOKU_OFFEN_TAGE,
  baueEintraege,
  berichtText,
  ergoVerlaufStatus,
  formatiereErgoNotiz,
  formatiereLogoNotiz,
  gruppiere,
  ladeDoku,
  ladeOffeneDoku,
  leistungVorschlagFuerTermin,
  massnahmenAusNotiz,
  offeneDokuAuswerten,
  speichereEintrag,
} from './behandlungsdoku-daten.js';
import { eintragHtml, schliesseSitzungAb, terminIstErgo, terminIstLogo } from './behandlungsdoku.js';
import { dokuOffenAbrechnungHinweis, dokuOffenKarteHtml } from './doku-offen.js';

const OWNER = '10000000-0000-4000-8000-000000000001';
const EMP1 = '10000000-0000-4000-8000-000000000002';

function getPath(obj, path) {
  return String(path).split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
}

function erstelleSbMock(tabellen, { inserts = [], fehlerJeTabelle = {}, zaehler = {} } = {}) {
  return {
    from(tabelle) {
      zaehler[tabelle] = (zaehler[tabelle] || 0) + 1;
      const filters = [];
      let bereich = null;
      let grenze = null;
      const q = {
        select() { return q; },
        eq(col, val) { filters.push((r) => getPath(r, col) === val); return q; },
        neq(col, val) { filters.push((r) => getPath(r, col) !== val); return q; },
        gte(col, val) { filters.push((r) => getPath(r, col) >= val); return q; },
        lte(col, val) { filters.push((r) => getPath(r, col) <= val); return q; },
        is(col, val) { filters.push((r) => (val === null ? getPath(r, col) == null : getPath(r, col) === val)); return q; },
        not(col, op, val) {
          if (op === 'is' && val === null) filters.push((r) => getPath(r, col) != null);
          return q;
        },
        in(col, vals) { const set = new Set(vals); filters.push((r) => set.has(getPath(r, col))); return q; },
        or(ausdruck) {
          const ab = /done_at\.gte\.([^,]+)/.exec(ausdruck)?.[1];
          filters.push((r) => r.done_at == null || r.done_at >= ab);
          return q;
        },
        order() { return q; },
        limit(n) { grenze = n; return q; },
        range(von, bis) { bereich = [von, bis]; return q; },
        maybeSingle() {
          const rows = (tabellen[tabelle] || []).filter((r) => filters.every((f) => f(r)));
          return Promise.resolve({ data: rows[0] || null, error: null });
        },
        insert(zeile) {
          inserts.push({ tabelle, zeile });
          (tabellen[tabelle] ||= []).push(zeile);
          return Promise.resolve({ error: null });
        },
        then(resolve, reject) {
          const err = fehlerJeTabelle[tabelle];
          if (err) return Promise.resolve({ data: null, error: err }).then(resolve, reject);
          let rows = (tabellen[tabelle] || []).filter((r) => filters.every((f) => f(r)));
          if (bereich) rows = rows.slice(bereich[0], bereich[1] + 1);
          if (grenze != null) rows = rows.slice(0, grenze);
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return q;
    },
    auth: { getSession: async () => ({ data: { session: { access_token: 'tok-test' } } }) },
  };
}

const mkErgoRx = (o = {}) => ({
  id: 'rx-ergo-1',
  owner_id: OWNER,
  patient_id: 'lead-1',
  therapie_bereich: 'ergo',
  status: 'in_therapy',
  abrechnung_status: null,
  heilmittel: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)',
  leads: { id: 'lead-1', first_name: 'Karl', last_name: 'Muster' },
  ...o,
});

const mkErgoSitz = (o = {}) => ({
  id: 's-ergo-1',
  prescription_id: 'rx-ergo-1',
  booking_id: 'b-ergo-1',
  session_number: 1,
  status: 'done',
  done_at: '2026-12-29T10:00:00Z',
  notes: null,
  bookings: { id: 'b-ergo-1', start_time: '2026-12-29T09:00:00Z', user_id: EMP1, status: 'completed' },
  prescriptions: mkErgoRx(),
  ...o,
});

test('E16: terminIstErgo trennt Ergo sauber von Physio, Podo und Logo', () => {
  assert.equal(terminIstErgo({ prescription_sessions: [{ prescriptions: { therapie_bereich: 'ergo' } }] }, 'physiotherapy'), true);
  assert.equal(terminIstErgo({ prescription_sessions: [{ prescriptions: { therapie_bereich: 'physio' } }] }, 'ergotherapie'), false);
  assert.equal(terminIstErgo({ prescription_sessions: [{ prescriptions: { therapie_bereich: 'stimme' } }] }, 'ergotherapie'), false);
  assert.equal(terminIstErgo({ prescription_sessions: [{ prescriptions: { therapie_bereich: 'podo' } }] }, 'ergotherapie'), false);
  assert.equal(terminIstErgo({ prescription_sessions: [] }, 'ergotherapie'), true);
  assert.equal(terminIstErgo({ prescription_sessions: [] }, 'physiotherapy'), false);
  assert.equal(terminIstErgo({ prescription_sessions: [] }, 'logopaedie'), false);
  assert.equal(terminIstErgo({ prescription_sessions: [] }, 'podologie'), false);
  // Logo bleibt unverändert
  assert.equal(terminIstLogo({ prescription_sessions: [{ prescriptions: { therapie_bereich: 'ergo' } }] }, 'logopaedie'), false);
  assert.equal(terminIstLogo({ prescription_sessions: [{ prescriptions: { therapie_bereich: 'stimme' } }] }, 'ergotherapie'), true);
});

test('E16: leistungVorschlagFuerTermin nutzt nur das Heilmittel des Termins, nie Diagnose', () => {
  const b1 = {
    services: { title: 'Fallback-Dienst' },
    prescription_sessions: [
      { status: 'cancelled', prescriptions: { heilmittel: 'Storniert' } },
      { status: 'planned', prescriptions: { heilmittel: 'X4102 – Motorisch-funktionelle Behandlung', icd10: 'G35.0', diagnosegruppe: 'EN2' } },
    ],
  };
  assert.equal(leistungVorschlagFuerTermin(b1), 'X4102 – Motorisch-funktionelle Behandlung');
  assert.equal(leistungVorschlagFuerTermin({ services: { title: 'Sensomotorisch-perzeptive Behandlung' }, prescription_sessions: [] }), 'Sensomotorisch-perzeptive Behandlung');
  assert.equal(leistungVorschlagFuerTermin({ prescription_sessions: [{ status: 'planned', prescriptions: { icd10: 'M19.04', diagnosegruppe: 'SB1' } }] }), '');
});

test('E16: formatiereErgoNotiz nutzt gemeinsames Muster, hält Besonderheiten/Umfeld/Eigenübung aus dem Bericht fern', () => {
  assert.equal(formatiereErgoNotiz({ leistung: '  ', wirkung: '', wirkungText: '  ' }), '');
  assert.equal(
    formatiereErgoNotiz({
      leistung: 'MFB Einzel: Feinmotorik- und Greiftraining',
      wirkung: 'besser',
      wirkungText: 'Spitzgriff stabiler, Knöpfen im Alltag gelingt selbstständiger',
      besonderheit: 'DARF NICHT IN BEHANDLUNG',
      umfeldgespraech: 'DARF NICHT IN BEHANDLUNG',
      eigenuebung: 'DARF NICHT IN BEHANDLUNG',
    }),
    'Leistung: MFB Einzel: Feinmotorik- und Greiftraining\nWirkung: besser — Spitzgriff stabiler, Knöpfen im Alltag gelingt selbstständiger',
  );
  assert.equal(formatiereErgoNotiz({ leistung: 'HLT Einzel' }), 'Leistung: HLT Einzel');
  assert.equal(formatiereErgoNotiz({ wirkungText: 'Aufmerksamkeit über 25 Min stabil' }), 'Wirkung: Aufmerksamkeit über 25 Min stabil');
  // Logo bleibt unverändert
  assert.equal(formatiereLogoNotiz({ massnahmen: 'Artikulation', wirkung: 'gleich', wirkungText: 'ruhig' }), 'Maßnahmen: Artikulation\nWirkung: gleich — ruhig');

  const eintraege = baueEintraege([
    { id: 'n1', eintrag_id: 'e1', version: 1, ist_aktuell: true, kategorie: 'behandlung', text: formatiereErgoNotiz({ leistung: 'MFB Einzel', wirkungText: 'Greiffunktion verbessert' }), datum: '2026-12-29', verfasst_von: EMP1, created_at: '2026-12-29T10:00:00Z' },
    { id: 'n2', eintrag_id: 'e2', version: 1, ist_aktuell: true, kategorie: 'besonderheit', text: 'Heute stark ermüdet', datum: '2026-12-29', verfasst_von: EMP1, created_at: '2026-12-29T10:01:00Z' },
    { id: 'n3', eintrag_id: 'e3', version: 1, ist_aktuell: true, kategorie: 'absprache', text: 'Gespräch mit Mutter über Schulalltag', datum: '2026-12-29', verfasst_von: EMP1, created_at: '2026-12-29T10:02:00Z' },
    { id: 'n4', eintrag_id: 'e4', version: 1, ist_aktuell: true, kategorie: 'eigenuebung', text: 'Knetübungen 5 Min täglich', datum: '2026-12-29', verfasst_von: EMP1, created_at: '2026-12-29T10:03:00Z' },
  ]);
  const bericht = berichtText(gruppiere({ eintraege }));
  assert.match(bericht, /Leistung: MFB Einzel/);
  assert.match(bericht, /Greiffunktion verbessert/);
  assert.doesNotMatch(bericht, /stark ermüdet/);
  assert.doesNotMatch(bericht, /Gespräch mit Mutter/);
  assert.doesNotMatch(bericht, /Knetübungen/);
});

test('E16 (D-02, D-03, D-04): ergoVerlaufStatus meldet unvollständig bei leerer Leistung oder leerer Wirkung', () => {
  assert.deepEqual(ergoVerlaufStatus({ leistung: '', wirkung: '', wirkungText: '' }), { unvollstaendig: true, fehlt: ['Leistung', 'Wirkung'] });
  assert.deepEqual(ergoVerlaufStatus({ leistung: 'MFB Einzel', wirkung: '', wirkungText: '' }), { unvollstaendig: true, fehlt: ['Wirkung'] });
  assert.deepEqual(ergoVerlaufStatus({ leistung: '', wirkung: 'besser', wirkungText: '' }), { unvollstaendig: true, fehlt: ['Leistung'] });
  assert.deepEqual(ergoVerlaufStatus({ leistung: 'MFB Einzel', wirkung: '', wirkungText: 'Alltag klappt besser' }), { unvollstaendig: false, fehlt: [] });
  assert.deepEqual(ergoVerlaufStatus({ leistung: 'MFB Einzel', wirkung: 'gleich', wirkungText: '' }), { unvollstaendig: false, fehlt: [] });
});

test('E16: massnahmenAusNotiz übernimmt bei Ergo nur Leistung, NIE Wirkung', () => {
  assert.equal(massnahmenAusNotiz('Leistung: MFB Einzel — Greiftraining\nWirkung: besser — stabiler Griff'), 'MFB Einzel — Greiftraining');
  assert.equal(massnahmenAusNotiz('Wirkung: schlechter — Schmerzen'), '');
  assert.equal(massnahmenAusNotiz('Maßnahmen: Artikulation\nWirkung: gleich'), 'Artikulation');
});

test('E16 (D-01, D-05): ladeOffeneDoku meldet erbrachten Ergo-Termin am selben Tag, kein Abrechnungsblocker, keine erfundene Frist', async () => {
  const heute = '2026-12-29';
  const sitzErgoHeute = mkErgoSitz({ id: 's-heute', booking_id: 'b-heute', done_at: `${heute}T10:00:00Z`, bookings: { id: 'b-heute', start_time: `${heute}T09:00:00Z`, user_id: EMP1, status: 'completed' } });
  const sitzPhysio = mkErgoSitz({ id: 's-physio', booking_id: 'b-physio', prescriptions: mkErgoRx({ id: 'rx-physio', therapie_bereich: 'physio' }) });
  const sitzPodo = mkErgoSitz({ id: 's-podo', booking_id: 'b-podo', prescriptions: mkErgoRx({ id: 'rx-podo', therapie_bereich: 'podo' }) });

  const sb = erstelleSbMock({ prescription_sessions: [sitzErgoHeute, sitzPhysio, sitzPodo], behandlungsnotizen: [] });
  const res = await ladeOffeneDoku(sb, { ownerId: OWNER, heuteIso: heute, bereiche: ['stimme', 'ergo'] });
  assert.equal(res.verfuegbar, true);
  assert.equal(res.fehler, false);
  assert.deepEqual(res.eintraege.map((e) => e.sessionId), ['s-heute']);
  assert.equal(res.eintraege[0].datum, heute);

  // Abrechnungshinweis: immer warn, nie stop, keine erfundene Vertragsfrist
  const hinweis = dokuOffenAbrechnungHinweis(res, 'rx-ergo-1');
  assert.equal(hinweis?.art, 'warn');
  assert.match(String(hinweis?.text), /Abrechnen bleibt möglich/);
  assert.doesNotMatch(String(hinweis?.text), /innerhalb von \d+|Vertragsfrist|abgelaufen/i);

  // Default (Logo-Aufrufer ohne bereiche) bleibt unverändert nur stimme
  const logoDefault = offeneDokuAuswerten({ sitzungen: [sitzErgoHeute], notizen: [], heuteIso: heute });
  assert.deepEqual(logoDefault, []);

  // Karte zeigt Lade-/Fehlerzustand für Ergo wenn bereiche ['stimme', 'ergo'] aktiv sind, aber nicht für Physio
  assert.match(dokuOffenKarteHtml({ laden: true, bereiche: ['stimme', 'ergo'] }, { sektor: 'ergotherapie' }), /wird geprüft/);
  assert.match(dokuOffenKarteHtml({ fehler: true, bereiche: ['stimme', 'ergo'] }, { sektor: 'ergotherapie' }), /konnte nicht geprüft werden/);
  assert.equal(dokuOffenKarteHtml({ laden: true, bereiche: ['stimme', 'ergo'] }, { sektor: 'physiotherapy' }), '');
  assert.equal(dokuOffenKarteHtml({ fehler: true, bereiche: ['stimme', 'ergo'] }, { sektor: 'physiotherapy' }), '');
});

test('E16 (D-20): Korrektur eines Ergo-Eintrags erhält die alte Fassung in der Historie', async () => {
  const alt = {
    id: 'n-ergo-1', eintrag_id: 'e-ergo-1', version: 1, ist_aktuell: true, kategorie: 'behandlung',
    text: 'Leistung: MFB Einzel\nWirkung: gleich — Greifen unsicher', datum: '2026-12-29',
    verfasst_von: EMP1, created_at: '2026-12-29T10:00:00Z', storniert_am: null,
  };
  const [basis] = baueEintraege([alt]);
  const inserts = [];
  const sb = erstelleSbMock({ behandlungsnotizen: [alt] }, { inserts });
  const r = await speichereEintrag(sb, {
    id: 'n-ergo-2', ownerId: OWNER, leadId: 'lead-1', bookingId: 'b-ergo-1', datum: '2026-12-29',
    kategorie: 'behandlung', text: 'Leistung: MFB Einzel\nWirkung: besser — Greifen sicherer', wichtig: false, basis,
  });
  assert.equal(r.ok, true);
  assert.equal(inserts[0].zeile.eintrag_id, 'e-ergo-1');
  assert.equal(inserts[0].zeile.version, 2);

  const [aktuell] = baueEintraege([
    { ...alt, ist_aktuell: false },
    { ...inserts[0].zeile, ist_aktuell: true, verfasst_von: OWNER, created_at: '2026-12-29T11:00:00Z' },
  ]);
  assert.equal(aktuell.version, 2);
  assert.equal(aktuell.fassungen.length, 1);
  assert.match(aktuell.fassungen[0].text, /Greifen unsicher/);
  const html = eintragHtml(aktuell, { namen: { [EMP1]: 'Therapeutin', [OWNER]: 'Leitung' }, datum: '2026-12-29' });
  assert.match(html, /Frühere Fassungen \(1\)/);
  assert.match(html, /Greifen unsicher/);
});

test('E16: ladeDoku blättert bookings über 200 Einträge hinaus (alleSeiten statt limit(200))', async () => {
  const bookings = Array.from({ length: 1050 }, (_, i) => ({
    id: `b-${i + 1}`,
    owner_id: OWNER,
    lead_id: 'lead-1',
    status: 'completed',
    start_time: `2025-01-01T${String(i % 24).padStart(2, '0')}:00:00Z`,
    services: { title: `Termin ${i + 1}` },
  }));
  const notizAlt = {
    id: 'n-alt', eintrag_id: 'e-alt', version: 1, ist_aktuell: true, owner_id: OWNER, lead_id: 'lead-1',
    booking_id: 'b-1050', datum: '2025-01-01', kategorie: 'behandlung', text: 'Leistung: MFB\nWirkung: gleich',
    wichtig: false, verfasst_von: EMP1, created_at: '2025-01-01T10:00:00Z', storniert_am: null,
  };
  const zaehler = {};
  const sb = erstelleSbMock({ behandlungsnotizen: [notizAlt], prescription_sessions: [], bookings, patient_dokumente: [], profiles: [] }, { zaehler });
  const res = await ladeDoku(sb, { ownerId: OWNER, leadId: 'lead-1' });
  assert.equal(res.fehler, false);
  assert.equal(res.termine.length, 1050, 'alle 1050 Termine geladen, nicht bei 200 abgeschnitten');
  assert.ok(zaehler.bookings >= 2, 'bookings wurden seitenweise geblättert');
  assert.equal(res.gruppen[0].titel, 'Termin 1050', 'Titel des 1050. Termins bleibt erhalten');
});

test('E16: kein lokales Speichern von Behandlungstexten im Browser', () => {
  for (const datei of ['./behandlungsdoku.js', './behandlungsdoku-daten.js', './doku-offen.js']) {
    const src = readFileSync(new URL(datei, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\b(localStorage|sessionStorage|indexedDB)\b|document\.cookie/, `${datei} darf keine Behandlungstexte lokal speichern`);
  }
});

/* ── Ergo-Abschlussfenster: Vorbelegung, Wirkung nie kopiert, unvollständig speicherbar ── */

function knoten(tag, doc, attr = {}) {
  const klassen = new Set((attr.class || '').split(' ').filter(Boolean)), hoerer = {};
  const passt = (e, s) => (s.match(/^[a-z]+|\.[\w-]+|\[[^\]]+\]|:checked|\*/g) || []).every((t) => {
    if (t[0] === '.') return e.classList.contains(t.slice(1));
    if (t === '*') return true;
    if (t === ':checked') return e.checked;
    if (t[0] === '[') { const [, n, w] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(t); return n in e.attr && (w === undefined || e.attr[n] === w); }
    return e.tagName === t.toUpperCase();
  });
  const el = {
    tagName: tag.toUpperCase(), ownerDocument: doc, attr, children: [], parentNode: null, style: {}, hidden: 'hidden' in attr, disabled: false, readOnly: false,
    checked: 'checked' in attr, value: attr.value || '', title: '', textContent: '', selectionStart: 0, selectionEnd: 0, dataset: {},
    classList: { add: (...c) => c.forEach((x) => klassen.add(x)), remove: (...c) => c.forEach((x) => klassen.delete(x)), contains: (c) => klassen.has(c) },
    set className(v) { klassen.clear(); v.split(' ').forEach((c) => klassen.add(c)); },
    set innerHTML(html) {
      el.children = [];
      // Textarea-Inhalt und Attribute erfassen
      const re = /<([a-z]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>(?:([^<]*)<\/\1>)?/g;
      for (const [, t, a, inhalt] of html.matchAll(re)) {
        const k = knoten(t, doc, Object.fromEntries([...a.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((m) => [m[1], m[2] || ''])));
        if (inhalt != null) {
          if (t === 'textarea') k.value = inhalt;
          k.textContent = inhalt;
        }
        el.appendChild(k);
      }
    },
    get isConnected() { return el === doc.body || !!el.parentNode?.isConnected; },
    setAttribute: (n, w) => { attr[n] = w; }, hasAttribute: (n) => n in attr,
    addEventListener: (n, f) => { (hoerer[n] ||= []).push(f); },
    dispatchEvent: (e) => { (hoerer[e.type] || []).forEach((f) => f(e)); },
    klick: async () => {
      if (el.onclick) await el.onclick({ target: el, preventDefault() {}, stopPropagation() {} });
      await Promise.all((hoerer.click || []).map((f) => f({ target: el, preventDefault() {}, stopPropagation() {} })));
    },
    appendChild: (k) => { k.remove(); k.parentNode = el; el.children.push(k); return k; }, insertBefore: (k) => el.appendChild(k),
    remove: () => { if (el.parentNode) el.parentNode.children = el.parentNode.children.filter((c) => c !== el); el.parentNode = null; },
    contains: (k) => { for (let n = k; n; n = n.parentNode) if (n === el) return true; return false; },
    closest: (s) => { for (let n = el; n; n = n.parentNode) if (s.split(', ').some((x) => passt(n, x))) return n; return null; },
    querySelectorAll: (s) => el.children.flatMap((c) => [...(s.split(', ').some((x) => passt(c, x)) ? [c] : []), ...c.querySelectorAll(s)]),
    querySelector: (s) => el.querySelectorAll(s)[0] || null, focus() {}, setSelectionRange() {}, getClientRects: () => [],
  };
  return el;
}

async function mitDom(fn) {
  const namen = ['document', 'fetch', 'MutationObserver'];
  const alt = namen.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]);
  const setze = (n, value) => Object.defineProperty(globalThis, n, { configurable: true, writable: true, value });
  const doc = {
    createElement: (t) => knoten(t, doc), addEventListener() {}, removeEventListener() {}, activeElement: null,
    getElementById: (id) => doc.body.querySelectorAll('*').find((e) => e.id === id || e.attr.id === id) || null,
  };
  doc.body = knoten('body', doc);
  setze('document', doc);
  setze('MutationObserver', class { observe() {} disconnect() {} });
  try {
    await fn({ doc, setze });
    await new Promise((r) => setTimeout(r, 60));
  } finally {
    for (const [n, d] of alt) if (d) Object.defineProperty(globalThis, n, d); else delete globalThis[n];
  }
}

test('E16: Ergo-Abschluss schlägt Heilmittel vor, übernimmt NIE Wirkung vom Vortermin und erlaubt unvollständiges Speichern', async () => {
  await mitDom(async ({ doc, setze }) => {
    const gesendet = [];
    setze('fetch', async (_url, opts) => {
      gesendet.push(JSON.parse(opts.body));
      return new Response(JSON.stringify({ prescriptionIds: ['rx-ergo-1'] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const inserts = [];
    const vorNotiz = {
      id: 'n-vor', eintrag_id: 'e-vor', version: 1, ist_aktuell: true, owner_id: OWNER, lead_id: 'lead-1',
      booking_id: 'b-alt', datum: '2026-12-22', kategorie: 'behandlung',
      text: 'Leistung: Greiftraining mit Therapieknete\nWirkung: besser — deutlich weniger Schmerzen',
      wichtig: false, verfasst_von: EMP1, created_at: '2026-12-22T10:00:00Z', storniert_am: null,
    };
    const sb = erstelleSbMock({ behandlungsnotizen: [vorNotiz], prescription_sessions: [], bookings: [], patient_dokumente: [], profiles: [] }, { inserts });
    const ctx = {
      supabase: sb, getOwnerId: () => OWNER, userId: () => EMP1, getBusinessId: () => null,
      showToast() {}, frage: async () => true, frageGrund: null, darf: () => true, sektor: () => 'ergotherapie',
    };
    const booking = {
      id: 'b-neu', start_time: '2026-12-29T09:00:00Z',
      services: { title: 'Motorisch-funktionelle Behandlung' },
      prescription_sessions: [{ status: 'planned', prescriptions: mkErgoRx({ heilmittel: 'X4102 – MFB Einzel' }) }],
    };

    const p = schliesseSitzungAb(ctx, { booking, apiBase: 'https://test.local/api', findeLead: async () => 'lead-1' });
    await new Promise((r) => setTimeout(r, 30));

    const ov = doc.getElementById('dokuFenster');
    assert.ok(ov, 'Fenster geöffnet');
    const leistungFeld = ov.querySelector('[data-text]');
    const wirkungFeld = ov.querySelector('[data-wirkung-text]');
    const umfeldFeld = ov.querySelector('[data-umfeld]');
    const hinweis = ov.querySelector('[data-doku-leer-hinweis]');
    assert.equal(leistungFeld.value, 'X4102 – MFB Einzel', 'Vorschlag aus Heilmittel des Termins');
    assert.equal(wirkungFeld.value, '', 'Wirkung ist leer');
    assert.equal(ov.querySelector('[name="dokuWirkung"]:checked'), null, 'keine Wirkungsrichtung vorgewählt');
    assert.ok(umfeldFeld, 'Feld Gespräch mit dem Umfeld vorhanden');
    assert.equal(hinweis.hidden, false, 'unvollständig sichtbar, da Wirkung leer');
    assert.match(hinweis.textContent, /Unvollständig/i);

    // Letzten Eintrag übernehmen: nur Leistung, NIE Wirkung!
    const platz = ov.querySelector('[data-letzter]');
    const uebernehmenBtn = platz?.querySelector('button');
    assert.ok(uebernehmenBtn, 'Vorlage vom Vortermin sichtbar');
    await uebernehmenBtn.klick();
    assert.match(leistungFeld.value, /Greiftraining mit Therapieknete/);
    assert.doesNotMatch(leistungFeld.value, /Schmerzen|Wirkung/i);
    assert.equal(wirkungFeld.value, '', 'Wirkung bleibt nach Übernahme leer');
    assert.equal(ov.querySelector('[name="dokuWirkung"]:checked'), null, 'Wirkungsrichtung bleibt nach Übernahme leer');

    // Auch mit leerer Wirkung (unvollständig) bleibt Speichern möglich + Umfeldgespräch wird getrennt gespeichert
    umfeldFeld.value = 'Elterngespräch zur Hausaufgabensituation';
    await ov.querySelector('[data-abschliessen]').klick();
    const ergebnis = await p;
    assert.ok(ergebnis, 'unvollständiges Speichern gelingt');
    assert.match(gesendet[0].notiz, /^Leistung:/);
    assert.doesNotMatch(gesendet[0].notiz, /Wirkung:/);
    assert.equal(inserts.length, 1);
    assert.equal(inserts[0].zeile.kategorie, 'absprache');
    assert.match(inserts[0].zeile.text, /Elterngespräch/);
  });
});

test('E16 Regression: Physio- und Logo-Abschlussfenster bleiben unverändert', async () => {
  await mitDom(async ({ doc }) => {
    const sb = erstelleSbMock({ behandlungsnotizen: [], prescription_sessions: [], bookings: [], patient_dokumente: [], profiles: [] });
    const baseCtx = {
      supabase: sb, getOwnerId: () => OWNER, userId: () => EMP1, getBusinessId: () => null,
      showToast() {}, frage: async () => true, frageGrund: null, darf: () => true,
    };

    // Physio: einfaches Textfeld, keine Ergo-/Logo-Strukturfelder
    const pPhysio = schliesseSitzungAb({ ...baseCtx, sektor: () => 'physiotherapy' }, {
      booking: { id: 'b-p', start_time: '2026-12-29T09:00:00Z', prescription_sessions: [{ prescriptions: { therapie_bereich: 'physio' } }] },
      apiBase: 'https://test.local/api', findeLead: async () => null,
    });
    await new Promise((r) => setTimeout(r, 20));
    const ovP = doc.getElementById('dokuFenster');
    assert.ok(doc.getElementById('dokuAbschlussText'), 'Physio behält einfaches Textfeld');
    assert.equal(ovP.querySelector('[data-umfeld]'), null, 'Physio hat kein Umfeld-Feld');
    assert.equal(ovP.querySelector('[data-wirkung-text]'), null, 'Physio hat kein Wirkungs-Feld');
    await ovP.querySelector('[data-zu]').klick();
    await pPhysio;

    // Logo: Maßnahmen + Wirkung + Besonderheiten + Übung, aber KEIN Umfeld-Feld und keine Heilmittel-Vorbelegung
    const pLogo = schliesseSitzungAb({ ...baseCtx, sektor: () => 'logopaedie' }, {
      booking: { id: 'b-l', start_time: '2026-12-29T09:00:00Z', prescription_sessions: [{ prescriptions: { therapie_bereich: 'stimme', heilmittel: 'SP1 45' } }] },
      apiBase: 'https://test.local/api', findeLead: async () => null,
    });
    await new Promise((r) => setTimeout(r, 20));
    const ovL = doc.getElementById('dokuFenster');
    assert.equal(ovL.querySelector('[data-text]').value, '', 'Logo bleibt leer (keine Ergo-Vorbelegung)');
    assert.ok(ovL.querySelector('[data-wirkung-text]'), 'Logo behält Wirkungs-Feld');
    assert.equal(ovL.querySelector('[data-umfeld]'), null, 'Logo hat kein Umfeld-Feld');
    await ovL.querySelector('[data-zu]').klick();
    await pLogo;
  });
});
