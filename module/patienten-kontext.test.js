import test from 'node:test';
import assert from 'node:assert/strict';
import { initAnamnese, bindAnamneseEvents, loadAnamnese, setzeAnamneseVorwahl, oeffneAnamneseFuer, ladePatientenAnamnese } from './anamnese.js';
import { mountEinwilligung, renderEinwilligungListe, openEinwilligungFlow } from './patienten-einwilligung.js';

function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

function element() {
  return { value: '', checked: false, disabled: false, hidden: false, textContent: '', innerHTML: '',
    style: {}, dataset: {}, querySelectorAll: () => [], addEventListener() {} };
}

function fehlendeTabelle() {
  const q = { select: () => q, eq: () => q, order: () => q, range: async () => ({ data: null, error: { code: 'PGRST205' } }) };
  return q;
}

/** Nachbau der Tabelle: nur Einfügen, gleiche id = 23505, Kiosk ungeprüft. `stoerung` läuft je INSERT einmal. */
function beschwerdenTabelle(start = []) {
  const t = { rows: [], stoerung: [], lesefehler: false, nachlesefehler: false };
  t.einfuegen = (neu) => {
    if (neu.some(n => t.rows.some(r => r.id === n.id))) return { error: { code: '23505', message: 'duplicate key' } };
    for (const n of neu) {
      t.rows.push({ ...n, lfd: t.rows.length + 1, created_at: '2026-11-30T10:00:00Z', created_by: null,
        geprueft_am: n.quelle === 'kiosk' ? null : '2026-11-30T10:00:00Z' });
    }
    return { error: null };
  };
  t.einfuegen(start);
  t.from = () => {
    const f = []; const passt = r => f.every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v));
    const q = {
      select: () => q, order: () => q, eq(k, v) { f.push([k, v]); return q; },
      range: async () => (t.lesefehler ? { data: null, error: { code: 'XX000' } } : { data: t.rows.filter(passt), error: null }),
      in: async (k, v) => { f.push([k, v]); return t.nachlesefehler ? { data: null, error: { code: 'XX000' } } : { data: t.rows.filter(passt), error: null }; },
      insert: async (rows) => { const st = t.stoerung.shift(); return st ? st(() => t.einfuegen(rows)) : t.einfuegen(rows); },
    };
    return q;
  };
  return t;
}

function anamneseFixture({ read, insert, aerzte = [{}], loadAerzte, frage, leads, alle, switchPanel, beschwerden } = {}) {
  const dokument = {}; const bogenEreignis = {}; const akte = {};
  const nodes = new Map();
  for (const id of ['anamPatientSelect', 'anamAufnahme', 'anamSaveBtn', 'anamPrintBtn',
    'anamBeschwerdeSeit', 'anamSchmerzSkala', 'anamSkalaVal', 'anamRaucher', 'anamArztName',
    'anamArztNummer', 'anamRezeptSitzungen', 'anamHausbesuch', 'anamWuensche', 'anamNotizen',
    'anamSchmerzArtOther', 'anamHauptbeschwerde', 'anamVorerkrankungen', 'anamOperationen',
    'anamMedikamente', 'anamAllergien', 'anamBeruf', 'anamSport', 'anamDiagnose',
    'anamNeuBtn', 'anamKorrekturBtn', 'anamAbgleich',
    'anamNeuLeerBtn', 'anamZurueckBtn', 'anamBogen', 'anamPrintFields', 'panel-anamnese', 'kioskOverlay',
    'pdAnamContent', 'pdAnamBestaetigenBtn', 'anamListe', 'anamBeschwerdeKarte', 'anamGeteilt']) nodes.set(id, element());
  globalThis.document = { getElementById: id => nodes.get(id) || null, querySelector: () => null, createElement: () => ({ ...element(), contains: () => false, remove() {} }),
    querySelectorAll: () => [], addEventListener(art, fn) { dokument[art] = fn; } };
  nodes.get('kioskOverlay').hidden = true;
  nodes.get('anamListe').addEventListener = (art, fn) => { akte.liste = fn; };
  Object.assign(nodes.get('anamGeteilt'), { classList: { contains: () => false, toggle() {} }, querySelector: () => null, addEventListener(art, fn) { akte[art] = fn; } });
  nodes.get('pdAnamBestaetigenBtn').addEventListener = (art, fn) => { akte.bestaetigen = fn; };
  nodes.get('anamBogen').addEventListener = (art, fn) => { bogenEreignis[art] = fn; };
  const headCallbacks = {};
  const head = element(); head.querySelector = selector => ({ addEventListener(event, fn) { headCallbacks[selector] = fn; } });
  nodes.set('anamKopfBox', head);
  const inserted = [];
  const toasts = [];
  let completed = 0;
  const sb = { from(tabelle) {
    if (tabelle === 'leads') {
      const l = { select: () => l, eq: () => l, order: () => l, then: (ok, nein) => Promise.resolve(leads()).then(ok, nein) };
      return l;
    }
    // Ohne `beschwerden` fehlt die Tabelle wie auf einer Box ohne Migration 0138: alles läuft wie davor.
    if (tabelle === 'anamnese_beschwerden') return beschwerden ? beschwerden.from() : fehlendeTabelle();
    let id;
    const q = { select: () => q, eq(k, v) { if (k === 'patient_id') id = v; return q; },
      order: () => q, limit: () => q,
      insert(payload) { inserted.push(payload); return q; },
      single: () => insert ? insert() : Promise.resolve({ data: { id: 'saved' }, error: null }),
      maybeSingle: () => read(id) };
    if (alle) q.then = (ok, nein) => Promise.resolve(alle(id)).then(ok, nein);   // Listenabfragen (Akte, Verlauf)
    return q;
  } };
  initAnamnese({ supabase: sb, getOwnerId: () => 'QA-owner', getUserId: () => 'QA-user',
    getSector: () => 'physiotherapie', getAerzte: () => aerzte, loadAerzte,
    showToast: m => toasts.push(m), frage, switchPanel, displayNameWithBirth: l => l.first_name, nachSpeichern: () => { completed++; } });
  bindAnamneseEvents();
  return { nodes, inserted, toasts, akte, headCallbacks, completed: () => completed,
    select(id) { const sel = nodes.get('anamPatientSelect'); sel.value = id; return sel.onchange({ target: sel }); },
    // Seit 29.11.2026 zeigt die Auswahl nur die Übersicht; Werte stehen erst im geöffneten Bogen.
    korrigiere: () => nodes.get('anamKorrekturBtn').onclick(), neu: () => nodes.get('anamNeuBtn').onclick(),
    leer: () => nodes.get('anamNeuLeerBtn').onclick(), zurueck: () => nodes.get('anamZurueckBtn').onclick(),
    tippe(id, wert) { nodes.get(id).value = wert; bogenEreignis.input(); },
    kiosk(an) { nodes.get('kioskOverlay').hidden = !an; dokument['praxura:kiosk']({ detail: { aktiv: an, modus: 'anamnese' } }); },
    waehle: id => akte.click({ target: { closest: s => (s === '.ga-e' ? { dataset: { anamAuswahl: id } } : null) } }),
    /** Klick in der Beschwerde-Karte; `felder` sind die Werte im offenen Bogen. */
    async be(anamBe, felder = {}) {
      nodes.get('anamBeschwerdeKarte').querySelector = s => {
        const id = s.slice(1);
        return s.startsWith('#') && (id in felder || id === 'anamBe_rezept_sitzungen') ? { value: felder[id] ?? '' } : null;
      };
      akte.liste({ target: { closest: () => ({ dataset: { anamBe } }) } });
      for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
    },
    save: () => nodes.get('anamSaveBtn').onclick() };
}

const anamRow = (id, extra = {}) => ({ data: { id: 'anam-' + id, patient_id: id, notizen: id + ' ONLY', version: 1, ist_aktuell: true,
  aufnahmedatum: '2026-01-10', created_at: '2026-01-10T09:00:00Z', geprueft_am: '2026-01-10T09:00:00Z', ...extra }, error: null });
const naechsterTakt = () => new Promise(r => setImmediate(r));

test('Anamnese: Wechsel sperrt Save sofort und leert alte Antworten bis Laden abgeschlossen', async () => {
  const pending = deferred();
  const f = anamneseFixture({ read: id => id === 'QA-B' ? pending.promise : Promise.resolve(anamRow(id)) });
  await f.select('QA-A');
  assert.equal(f.nodes.get('anamNotizen').value, '', 'Übersicht: noch keine Werte im Bogen');
  assert.equal(f.nodes.get('anamSaveBtn').disabled, true, 'Übersicht: nichts zu speichern');
  f.korrigiere();
  assert.equal(f.nodes.get('anamNotizen').value, 'QA-A ONLY');
  const loading = f.select('QA-B');
  assert.equal(f.nodes.get('anamSaveBtn').disabled, true);
  assert.equal(f.nodes.get('anamNotizen').value, '');
  f.korrigiere(); f.neu();
  assert.equal(f.nodes.get('anamSaveBtn').disabled, true, 'während des Ladens öffnet kein Bogen');
  await f.save();
  assert.equal(f.inserted.length, 0);
  pending.resolve(anamRow('QA-B')); await loading;
  f.korrigiere();
  assert.equal(f.nodes.get('anamSaveBtn').disabled, false);
  await f.save();
  assert.equal(f.inserted[0].patient_id, 'QA-B');
  assert.equal(f.inserted[0].notizen, 'QA-B ONLY');
});

test('Anamnese: Arzt-Vorladen und Lesefehler geben alten Patientenkontext nicht frei', async () => {
  const doctors = deferred();
  const f = anamneseFixture({ aerzte: [], loadAerzte: () => doctors.promise,
    read: () => Promise.resolve({ data: null, error: { message: 'QA read failure' } }) });
  const loading = f.select('QA-A');
  await f.save();
  assert.equal(f.inserted.length, 0);
  doctors.resolve(); await loading; await f.save();
  assert.equal(f.nodes.get('anamSaveBtn').disabled, true);
  assert.equal(f.inserted.length, 0);
  assert.match(f.toasts.at(-1), /nicht geladen/);
});

test('Anamnese: spätes Save-Ergebnis verändert neuen Patientenkontext nicht', async () => {
  const pending = deferred();
  const reads = [];
  const f = anamneseFixture({ read: id => { reads.push(id); return Promise.resolve(anamRow(id)); },
    insert: () => pending.promise });
  await f.select('QA-A');
  f.korrigiere();
  f.nodes.get('anamNotizen').value = 'QA-A snapshot';
  const saving = f.save();
  await f.select('QA-B');
  assert.equal(f.nodes.get('anamPatientSelect').value, 'QA-A', 'Wechsel während des Speicherns wird abgelehnt');
  assert.match(f.toasts.at(-1), /gerade gespeichert/);
  assert.equal(f.nodes.get('anamBogen').inert, true);
  await f.zurueck(); await f.save();
  assert.equal(f.inserted.length, 1, 'kein zweiter Insert, kein Verwerfen');
  pending.resolve({ data: { id: 'saved-A' }, error: null }); await saving;
  assert.equal(f.nodes.get('anamBogen').inert, false);
  await f.select('QA-B');
  f.korrigiere();
  assert.equal(f.inserted[0].patient_id, 'QA-A');
  assert.equal(f.inserted[0].notizen, 'QA-A snapshot');
  assert.equal(f.nodes.get('anamNotizen').value, 'QA-B ONLY');
  assert.deepEqual(reads, ['QA-A', 'QA-A', 'QA-A', 'QA-B']);   // Laden, Prüfung, Nachladen A, dann erst B
  assert.equal(f.completed(), 1);
});

test('Anamnese: spätes Nachladen nach Save setzt neuen Kontext nicht zurück', async () => {
  const reload = deferred(); let aReads = 0;
  const f = anamneseFixture({ read: id => id === 'QA-A' && ++aReads > 2 ? reload.promise : Promise.resolve(anamRow(id)) });
  await f.select('QA-A');
  f.korrigiere();
  const saving = f.save();
  await naechsterTakt();
  assert.equal(aReads, 3, 'Nachladen nach dem Speichern läuft');
  await f.select('QA-B');
  f.korrigiere();
  reload.resolve(anamRow('QA-A')); await saving;
  assert.equal(f.nodes.get('anamNotizen').value, 'QA-B ONLY');
  assert.equal(f.nodes.get('anamSaveBtn').disabled, false);
  assert.equal(f.completed(), 0);
});

test('Anamnese: inzwischen gespeicherte Fassung eines Kollegen wird nicht still abgelöst', async () => {
  for (const antwort of [false, true]) {
    let reads = 0; const fragen = [];
    const f = anamneseFixture({ frage: async o => { fragen.push(o); return antwort; },
      read: id => Promise.resolve(anamRow(id, ++reads > 1 ? { id: 'kollege', version: 2 } : {})) });
    await f.select('QA-A');
    f.korrigiere();
    f.nodes.get('anamNotizen').value = 'mein Entwurf';
    await f.save();
    assert.equal(fragen.length, 1);
    assert.equal(f.inserted.length, antwort ? 1 : 0);
    if (!antwort) {
      assert.equal(f.nodes.get('anamNotizen').value, 'mein Entwurf');
      assert.equal(f.nodes.get('anamSaveBtn').disabled, false);
    }
  }
});

test('Anamnese: schlägt die Prüfung vor dem Speichern fehl, wird nichts geschrieben', async () => {
  let reads = 0;
  const f = anamneseFixture({ read: id => Promise.resolve(++reads > 1 ? { data: null, error: { message: 'QA offline' } } : anamRow(id)) });
  await f.select('QA-A'); f.korrigiere(); await f.save();
  assert.equal(f.inserted.length, 0);
  assert.equal(f.nodes.get('anamSaveBtn').disabled, false);
});

test('Anamnese neu: Befund leer, Stammangaben übernommen, Abgleich Pflicht, Schmerz nicht als 0 erfunden', async () => {
  const f = anamneseFixture({ read: id => Promise.resolve(anamRow(id, { schmerz_skala: 6, beschwerde_seit: 'alt', besondere_wuensche: 'nicht am Hals' })) });
  await f.select('QA-A');
  f.neu();
  assert.equal(f.nodes.get('anamBeschwerdeSeit').value, '');
  assert.equal(f.nodes.get('anamSkalaVal').textContent, '–');
  assert.equal(f.nodes.get('anamWuensche').value, 'nicht am Hals');
  await f.save();
  assert.equal(f.inserted.length, 0);
  assert.match(f.toasts.at(-1), /abgeglichen/);
  f.nodes.get('anamAbgleich').checked = true;
  f.nodes.get('anamAufnahme').value = '2026-02-03';
  await f.save();
  assert.equal(f.inserted.length, 1);
  assert.equal(f.inserted[0].schmerz_skala, null);
  assert.equal(f.inserted[0].aufnahmedatum, '2026-02-03');
  assert.equal(f.inserted[0].besondere_wuensche, 'nicht am Hals');
});

test('Anamnese: bewusst eingestellte 0 bleibt 0; Datum vor dem gültigen Stand öffnet und speichert nicht', async () => {
  const f = anamneseFixture({ read: id => Promise.resolve(anamRow(id)) });
  await f.select('QA-A');
  f.nodes.get('anamAufnahme').value = '2025-12-31';
  f.neu();
  assert.equal(f.nodes.get('anamSaveBtn').disabled, true);
  f.korrigiere();
  f.nodes.get('anamSchmerzSkala').value = '0';
  f.nodes.get('anamSchmerzSkala').onpointerup();
  f.nodes.get('anamAufnahme').value = '2999-01-01';
  await f.save();
  assert.equal(f.inserted.length, 0);
  f.nodes.get('anamAufnahme').value = '2026-01-10';
  await f.save();
  assert.equal(f.inserted[0].schmerz_skala, 0);
});

const zweiLeads = () => ({ data: [{ id: 'QA-A', first_name: 'A' }, { id: 'QA-B', first_name: 'B' }], error: null });

test('P1-1: Sprung zu B entfernt A sofort, auch wenn die Patientenliste nicht lädt', async () => {
  const f = anamneseFixture({ read: id => Promise.resolve(anamRow(id)), leads: () => ({ data: null, error: { message: 'QA' } }) });
  await f.select('QA-A'); f.korrigiere();
  setzeAnamneseVorwahl('QA-B');
  const lauf = loadAnamnese();
  assert.equal(f.nodes.get('anamSaveBtn').disabled, true);
  assert.equal(f.nodes.get('anamNotizen').value, '');
  await lauf;
  assert.equal(f.nodes.get('anamPatientSelect').value, '');
  f.korrigiere(); await f.save();
  assert.equal(f.inserted.length, 0);
});

test('P1-1: Antworten in falscher Reihenfolge — der zuletzt gewünschte Patient gewinnt', async () => {
  const erste = deferred(); const zweite = deferred(); const antworten = [erste.promise, zweite.promise];
  const f = anamneseFixture({ read: id => Promise.resolve(anamRow(id)), leads: () => antworten.shift() });
  setzeAnamneseVorwahl('QA-A'); const a = loadAnamnese();
  setzeAnamneseVorwahl('QA-B'); const b = loadAnamnese();
  zweite.resolve(zweiLeads()); await b;
  erste.resolve(zweiLeads()); await a;
  f.korrigiere();
  assert.equal(f.nodes.get('anamPatientSelect').value, 'QA-B');
  assert.equal(f.nodes.get('anamNotizen').value, 'QA-B ONLY');
});

test('P1-1: offener Entwurf — Sprung fragt nach; „Weiter bearbeiten" behält Patient und Eingabe', async () => {
  for (const verwerfen of [false, true]) {
    const f = anamneseFixture({ frage: async () => verwerfen, read: id => Promise.resolve(anamRow(id)), leads: zweiLeads });
    await f.select('QA-A'); f.korrigiere();
    f.tippe('anamNotizen', 'Entwurf A');
    setzeAnamneseVorwahl('QA-B');
    await loadAnamnese();
    assert.equal(f.nodes.get('anamPatientSelect').value, verwerfen ? 'QA-B' : 'QA-A');
    assert.equal(f.nodes.get('anamNotizen').value, verwerfen ? '' : 'Entwurf A');
  }
});

test('P1-3: Kiosk aus einer Korrektur — nach Abbruch Abgleich Pflicht, Häkchen leer, Datum heute', async () => {
  const f = anamneseFixture({ read: id => Promise.resolve(anamRow(id)) });
  await f.select('QA-A'); f.korrigiere();
  f.nodes.get('anamAbgleich').checked = true;
  assert.equal(f.nodes.get('panel-anamnese').dataset.anamBereit, '1');
  f.kiosk(true);
  assert.equal(f.nodes.get('anamNotizen').value, '', 'interne Notiz nicht im Kiosk-DOM');
  f.tippe('anamWuensche', 'vom Patienten');
  f.kiosk(false);
  assert.equal(f.nodes.get('anamNotizen').value, 'QA-A ONLY');
  assert.equal(f.nodes.get('panel-anamnese').dataset.anamIntern, '');
  assert.equal(f.nodes.get('anamAbgleich').checked, false);
  assert.notEqual(f.nodes.get('anamAufnahme').value, '2026-01-10');
  await f.save();
  assert.equal(f.inserted.length, 0);
  assert.match(f.toasts.at(-1), /abgeglichen/);
});

test('P1-4: Kiosk-Speichern behält gespeicherte interne Notiz samt Herkunft und leert danach das Tablet', async () => {
  const f = anamneseFixture({ read: id => Promise.resolve(anamRow(id)) });
  await f.select('QA-A');
  f.nodes.get('anamPrintFields').textContent = 'Druck A';
  f.kiosk(true);
  assert.equal(f.nodes.get('anamPrintFields').textContent, '');
  f.tippe('anamWuensche', 'vom Patienten');
  await f.save();
  assert.equal(f.inserted[0].quelle, 'kiosk');
  assert.equal(f.inserted[0].notizen, 'QA-A ONLY');
  assert.equal(f.inserted[0].uebernommen_von, 'anam-QA-A');
  assert.equal(f.nodes.get('anamWuensche').value, '');
  await f.save();
  assert.equal(f.inserted.length, 1, 'kein zweites Speichern durch den Patienten');
  assert.equal(f.completed(), 0);
  f.kiosk(false); await naechsterTakt();
  assert.equal(f.completed(), 1);
});

test('P1-4: abweichende interne Notiz im Entwurf meldet dem Kiosk „noch nicht übergeben"', async () => {
  const f = anamneseFixture({ read: id => Promise.resolve(anamRow(id)) });
  await f.select('QA-A'); f.korrigiere();
  assert.equal(f.nodes.get('panel-anamnese').dataset.anamIntern, '');
  f.tippe('anamNotizen', 'neu und ungespeichert');
  assert.equal(f.nodes.get('panel-anamnese').dataset.anamIntern, '1');
});

test('P1-5: späteres Datum eines Kollegen sperrt ohne „Trotzdem"; am Kiosk entscheidet nie der Patient', async () => {
  for (const kiosk of [false, true]) {
    let reads = 0; const fragen = [];
    const f = anamneseFixture({ frage: async o => { fragen.push(o.title); return true; },
      read: id => Promise.resolve(anamRow(id, ++reads > 1 ? { id: 'kollege', version: 2, aufnahmedatum: '2026-01-20' } : {})) });
    await f.select('QA-A');
    if (kiosk) f.kiosk(true); else f.korrigiere();
    f.tippe('anamWuensche', 'Eingabe');
    await f.save();
    assert.equal(f.inserted.length, 0);
    // Der offene Entwurf aus dem ersten Durchlauf darf nach dem Verwerfen fragen, der Konflikt nie.
    assert.equal(fragen.includes('Neuere Anamnese vorhanden'), false);
    assert.equal(f.nodes.get('anamWuensche').value, 'Eingabe');
    assert.match(f.toasts.at(-1), kiosk ? /Praxisteam/ : /Datum ab diesem Tag/);
  }
});

test('P1-5: „Unverändert bestätigen" kopiert keinen inzwischen abgelösten Stand', async () => {
  let reads = 0;
  const f = anamneseFixture({ read: id => Promise.resolve(anamRow(id, ++reads > 1 ? { id: 'kollege', version: 2 } : {})) });
  await f.select('QA-A');
  await f.headCallbacks['[data-anam-aktion="bestaetigen"]']();
  assert.equal(f.inserted.length, 0);
  assert.match(f.toasts.join('|'), /neuere Fassung/);
});

test('P1-6: „Leer beginnen" fragt nach und verlangt vor dem Speichern das Häkchen', async () => {
  let antwort = false;
  const f = anamneseFixture({ frage: async () => antwort, read: id => Promise.resolve(anamRow(id, { allergien: 'Latex' })) });
  await f.select('QA-A');
  await f.leer();
  assert.equal(f.nodes.get('anamSaveBtn').disabled, true, 'abgelehnt: kein Bogen');
  antwort = true;
  await f.leer();
  await f.save();
  assert.equal(f.inserted.length, 0);
  f.nodes.get('anamAbgleich').checked = true;
  await f.save();
  assert.equal(f.inserted.length, 1);
});

test('P1-1: Sprung bei langsamer Seitenleiste — A ist sofort weg, nicht erst mit loadAnamnese', async () => {
  const f = anamneseFixture({ read: id => Promise.resolve(anamRow(id)), leads: zweiLeads, switchPanel: () => {} });
  await f.select('QA-A'); f.korrigiere();
  oeffneAnamneseFuer('QA-B');                      // Seitenleiste lädt noch, loadAnamnese kommt später
  assert.equal(f.nodes.get('anamSaveBtn').disabled, true);
  assert.equal(f.nodes.get('anamNotizen').value, '');
  await f.save();
  assert.equal(f.inserted.length, 0);
  await loadAnamnese();
  assert.equal(f.nodes.get('anamPatientSelect').value, 'QA-B');
});

test('P1-1: ein noch laufender Panel-Aufruf verbraucht die neue Vorwahl nicht; Entwurf fragt nach', async () => {
  for (const entwurf of [false, true]) {
    const liste = deferred(); let erste = true; const fragen = [];
    const f = anamneseFixture({ frage: async o => { fragen.push(o.title); return true; }, read: id => Promise.resolve(anamRow(id)),
      leads: () => { if (!erste) return zweiLeads(); erste = false; return liste.promise; }, switchPanel: () => {} });
    await f.select('QA-A');
    if (entwurf) { f.korrigiere(); f.tippe('anamNotizen', 'Entwurf A'); }
    fragen.length = 0;
    const alt = loadAnamnese();
    oeffneAnamneseFuer('QA-B');
    liste.resolve(zweiLeads()); await alt;
    assert.notEqual(f.nodes.get('anamPatientSelect').value, 'QA-B', 'der alte Aufruf öffnet B nicht');
    await loadAnamnese();
    assert.equal(f.nodes.get('anamPatientSelect').value, 'QA-B');
    assert.deepEqual(fragen, entwurf ? ['Eingaben verwerfen?'] : []);
  }
});

test('Akte: späte Bestätigung von A zeichnet A nicht in die inzwischen geöffnete Akte C', async () => {
  for (const fehler of [null, { message: 'QA' }]) {
    const pending = deferred();
    const f = anamneseFixture({ read: id => Promise.resolve(anamRow(id)), insert: () => pending.promise,
      alle: id => ({ data: [{ ...anamRow(id).data, fachbereich: 'physio' }], error: null }) });
    await ladePatientenAnamnese('QA-A');
    const lauf = f.akte.bestaetigen();
    await naechsterTakt();
    await ladePatientenAnamnese('QA-C');
    pending.resolve({ data: fehler ? null : { id: 'neu' }, error: fehler }); await lauf;
    assert.match(f.nodes.get('pdAnamContent').innerHTML, /QA-C ONLY/);
    assert.doesNotMatch(f.nodes.get('pdAnamContent').innerHTML, /QA-A ONLY/);
    if (fehler) assert.match(f.toasts.at(-1), /vorherigen Patienten wurde NICHT bestätigt/);
  }
});

test('Kiosk: PIN-Ausstieg während des Inserts ohne eigene Eingabe — danach neuer Stand und Ablauf läuft weiter', async () => {
  const pending = deferred(); let reads = 0;
  const f = anamneseFixture({ read: id => { reads++; return Promise.resolve(anamRow(id)); }, insert: () => pending.promise });
  await f.select('QA-A');
  f.kiosk(true);
  const saving = f.save();
  await naechsterTakt();
  assert.equal(f.inserted.length, 1);
  f.kiosk(false);
  await naechsterTakt();
  assert.equal(reads, 2, 'kein Neuladen, bevor der Insert fertig ist');
  pending.resolve({ data: { id: 'neu' }, error: null }); await saving;
  assert.equal(reads, 3, 'nach dem Insert wird neu geladen');
  assert.equal(f.completed(), 1);
  assert.equal(f.nodes.get('anamBogen').inert, false);
});

test('Schreibvorgang wirft: Sperre löst sich, Eingabe bleibt und Speichern ist wieder möglich', async () => {
  let wirft = true;
  const f = anamneseFixture({ frage: async () => { if (wirft) throw new Error('QA'); return true; },
    read: (() => { let n = 0; return id => Promise.resolve(anamRow(id, ++n > 1 ? { id: 'kollege', version: 2 } : {})); })() });
  wirft = false; await f.select('QA-A'); wirft = true;
  f.korrigiere(); f.tippe('anamWuensche', 'bleibt');
  await f.save();
  assert.equal(f.inserted.length, 0);
  assert.equal(f.nodes.get('anamBogen').inert, false);
  assert.equal(f.nodes.get('anamSaveBtn').disabled, false);
  assert.equal(f.nodes.get('anamWuensche').value, 'bleibt');
});

// ── Beschwerden einzeln (eigene Tabelle, 30.11.2026) ─────────────────────────

const knie = (patient = 'QA-A') => [
  { id: 'kz', owner_id: 'QA-owner', lead_id: patient, beschwerde_id: 'knie', art: 'zuordnung', datum: '2026-01-10', daten: { region: 'Knie', seite: 'links', bezeichnung: '' }, quelle: 'praxis', ersetzt: null },
  { id: 'k1', owner_id: 'QA-owner', lead_id: patient, beschwerde_id: 'knie', art: 'angaben', datum: '2026-01-10', daten: { hauptbeschwerde: 'Treppe' }, quelle: 'praxis', ersetzt: null }];

test('Beschwerden: jeder Weg für allgemeine Angaben lässt sie unberührt und schreibt keine Altspalten', async () => {
  for (const weg of ['neu', 'korrigiere', 'leer', 'kiosk', 'bestaetigen']) {
    const tab = beschwerdenTabelle(knie());
    const f = anamneseFixture({ frage: async () => true, beschwerden: tab, read: id => Promise.resolve(anamRow(id, { allergien: 'Latex' })) });
    await f.select('QA-A');
    assert.match(f.nodes.get('anamListe').innerHTML, /Knie links/, weg);
    assert.match(f.nodes.get('anamListe').innerHTML, /Latex/, 'Allergie steht neben jeder Beschwerde');
    f.waehle('allgemein');
    if (weg === 'bestaetigen') await f.headCallbacks['[data-anam-aktion="bestaetigen"]']();
    else {
      if (weg === 'kiosk') f.kiosk(true); else await f[weg]();
      f.nodes.get('anamAbgleich').checked = true;
      await f.save();
    }
    assert.equal(f.inserted.length, 1, weg);
    assert.equal(f.inserted[0].hauptbeschwerde ?? null, null, weg);
    if (weg !== 'bestaetigen') assert.equal(f.inserted[0].form_version, 2, weg + ': als Fassung ohne Beschwerden erkennbar');
    assert.deepEqual(tab.rows.map(r => r.id), ['kz', 'k1'], weg);
    if (weg === 'kiosk') { f.kiosk(false); await naechsterTakt(); }
  }
});

test('Beschwerden nicht lesbar: Hinweis, kein „Neue Beschwerde", keine Übergabe an den Kiosk', async () => {
  const tab = beschwerdenTabelle(knie()); tab.lesefehler = true;
  const f = anamneseFixture({ beschwerden: tab, read: id => Promise.resolve(anamRow(id, { allergien: 'Latex' })) });
  await f.select('QA-A');
  const html = f.nodes.get('anamListe').innerHTML;
  assert.match(html, /konnten nicht geladen werden/);
  assert.doesNotMatch(html, /Noch keine aktive Beschwerde|data-anam-be="neu"/);
  assert.match(html, /Latex/);
  assert.equal(f.nodes.get('panel-anamnese').dataset.anamBereit, '');
});

test('Beschwerden nicht lesbar: weder Korrektur noch neue Anamnese — auf älteren Boxen leerte sie sonst Beschwerden', async () => {
  const tab = beschwerdenTabelle(); tab.lesefehler = true;
  const f = anamneseFixture({ beschwerden: tab, read: id => Promise.resolve(anamRow(id, { hauptbeschwerde: 'Knie', diagnose: 'D' })) });
  await f.select('QA-A');
  for (const weg of ['korrigiere', 'neu', 'leer']) {
    await f[weg](); f.nodes.get('anamAbgleich').checked = true; await f.save();
    assert.equal(f.inserted.length, 0, weg);
    assert.equal(f.nodes.get('anamSaveBtn').disabled, true, weg);
  }
  assert.match(f.toasts.at(-1), /konnten nicht geladen werden/);
});

test('Beschwerde-Bogen: Rückfall nimmt eine abgeschlossene Beschwerde im selben INSERT wieder auf', async () => {
  const tab = beschwerdenTabelle([...knie(), { ...knie()[0], id: 'ks', art: 'status', daten: { status: 'abgeschlossen' } }]);
  let gemeinsam; const einfuegen = tab.einfuegen; tab.einfuegen = rows => { gemeinsam = rows; return einfuegen(rows); };
  const f = anamneseFixture({ frage: async () => true, beschwerden: tab, read: id => Promise.resolve(anamRow(id)) });
  await f.select('QA-A'); f.waehle('knie');
  await f.be('eintrag'); await f.be('speichern', { anamBeDatum: '2026-11-01', anamBe_hauptbeschwerde: 'wieder akut', anamBe_schmerz_skala: '9' });
  assert.deepEqual(gemeinsam.map(r => r.art).sort(), ['angaben', 'status']);
  assert.equal(gemeinsam.find(r => r.art === 'status').daten.status, 'aktiv');
  assert.equal(f.inserted.length, 0, 'anamnese bleibt unberührt');
  assert.doesNotMatch(f.nodes.get('anamListe').innerHTML, /Abgeschlossen \(/);
});

test('„Bisherige Beschwerde" abschließen schreibt nur eine Statuszeile; geht die Antwort verloren, heißt es nicht „nicht gespeichert"', async () => {
  const tab = beschwerdenTabelle(); tab.stoerung.push(async (los) => { los(); throw new Error('Antwort weg'); });
  const f = anamneseFixture({ beschwerden: tab, read: id => Promise.resolve(anamRow(id, { hauptbeschwerde: 'Knie' })),
    alle: id => ({ data: [{ ...anamRow(id).data, form_version: 1, hauptbeschwerde: 'Knie' }], error: null }) });
  await f.select('QA-A'); f.waehle('anam-QA-A');
  await f.be('eintrag'); await f.be('korrektur'); await f.be('zuordnung');
  assert.equal(tab.rows.length, 0, 'ihr Inhalt ist schreibgeschützt');
  await f.be('status');
  assert.deepEqual(tab.rows.map(r => [r.beschwerde_id, r.art, r.daten.status]), [['anam-QA-A', 'status', 'abgeschlossen']]);
  assert.match(f.toasts.at(-1), /nicht bestätigt/); assert.doesNotMatch(f.toasts.at(-1), /NICHT gespeichert|Nicht gespeichert/);
  assert.match(f.nodes.get('anamListe').innerHTML, /Abgeschlossen \(1\)/, 'neu geladen: der gespeicherte Stand');
  assert.equal(f.inserted.length, 0, 'anamnese bleibt unberührt');
});

test('Beschwerde-Bogen: Antwort verloren und abgebrochen — die gespeicherte Beschwerde erscheint und wird nicht doppelt angelegt', async () => {
  const tab = beschwerdenTabelle(); tab.stoerung.push(async (los) => { los(); throw new Error('Antwort weg'); });
  const f = anamneseFixture({ frage: async () => true, beschwerden: tab, read: id => Promise.resolve(anamRow(id)) });
  const werte = { anamBeRegion: 'Knie', anamBeSeite: 'links', anamBeBezeichnung: '', anamBeDatum: '2026-11-01', anamBe_hauptbeschwerde: 'Treppe' };
  await f.select('QA-A');
  await f.be('neu'); await f.be('speichern', werte);
  await f.be('abbrechen');
  assert.match(f.nodes.get('anamListe').innerHTML, /Knie links/);
  await f.be('neu'); await f.be('speichern', werte);
  assert.equal(new Set(tab.rows.map(r => r.beschwerde_id)).size, 1);
});

test('Kiosk: nach unklarem oder erfolgtem Speichern geleerte Beschwerde wird nie still gültig', async () => {
  const tab = beschwerdenTabelle(); let versuche = 0;
  const f = anamneseFixture({ beschwerden: tab, read: id => Promise.resolve(anamRow(id)),
    insert: () => Promise.resolve(++versuche === 1 ? { data: null, error: { message: 'QA' } } : { data: { id: 'neu' }, error: null }) });
  await f.select('QA-A'); f.kiosk(true); f.tippe('anamHauptbeschwerde', 'Irrtum'); await f.save();
  f.tippe('anamHauptbeschwerde', ''); await f.save();
  assert.match(f.toasts.at(-1), /Tablet an das Praxisteam/);
  f.kiosk(false); await naechsterTakt();
  f.nodes.get('anamAbgleich').checked = true; await f.save();
  assert.match(f.toasts.at(-1), /vielleicht schon gespeichert/);
  assert.equal(f.inserted.length, 1, 'nur der erste, gescheiterte Versuch');
});

test('Kiosk: ungültige Beschwerde wird nicht gesendet; eine eindeutige Ablehnung sperrt die Anamnese nicht', async () => {
  const tab = beschwerdenTabelle(); let gesendet = 0;
  const einfuegen = tab.einfuegen; tab.einfuegen = rows => { gesendet++; return einfuegen(rows); };
  const f = anamneseFixture({ beschwerden: tab, read: id => Promise.resolve(anamRow(id)) });
  await f.select('QA-A'); f.kiosk(true);
  f.tippe('anamHauptbeschwerde', 'Nacken'); f.tippe('anamRezeptSitzungen', '1000'); await f.save();
  assert.match(f.toasts.at(-1), /0 bis 999/); assert.equal(gesendet, 0); assert.equal(f.inserted.length, 0);
  f.tippe('anamRezeptSitzungen', ''); tab.stoerung.push(async () => ({ error: { code: '23514', message: 'QA' } })); await f.save();
  f.tippe('anamHauptbeschwerde', ''); await f.save();
  assert.equal(f.inserted.length, 1);
  f.kiosk(false); await naechsterTakt();
});

test('Kiosk: eigene, ungeprüfte Beschwerde; Anamnese-Fehler und geänderter Text verlieren und doppeln nichts', async () => {
  const tab = beschwerdenTabelle(knie()); let versuche = 0;
  const f = anamneseFixture({ beschwerden: tab, read: id => Promise.resolve(anamRow(id)),
    insert: () => Promise.resolve(++versuche === 1 ? { data: null, error: { message: 'QA' } } : { data: { id: 'neu' }, error: null }) });
  await f.select('QA-A');
  f.kiosk(true);
  assert.equal(f.nodes.get('anamHauptbeschwerde').value, '', 'frühere Beschwerde steht nicht im Kiosk');
  f.tippe('anamHauptbeschwerde', 'Nacken');
  await f.save();
  assert.match(f.toasts.at(-1), /Noch nicht alles gespeichert/);
  f.tippe('anamHauptbeschwerde', 'Nacken und Kopf');
  await f.save();
  const neu = tab.rows.filter(r => !['kz', 'k1'].includes(r.id));
  assert.deepEqual(neu.map(r => r.daten.hauptbeschwerde), ['Nacken', 'Nacken und Kopf']);
  assert.equal(neu[1].ersetzt, neu[0].id, 'der geänderte Text berichtigt den ersten');
  assert.equal(new Set(neu.map(r => r.beschwerde_id)).size, 1);
  assert.ok(neu.every(r => r.quelle === 'kiosk' && r.geprueft_am === null));
  assert.equal(f.inserted.at(-1).hauptbeschwerde, null);
  assert.equal(f.nodes.get('anamListe').innerHTML, '', 'keine Beschwerden im Kiosk-DOM');
  f.kiosk(false); await naechsterTakt();
});

test('Kiosk: scheitert die Beschwerde, wird die Anamnese nicht geschrieben', async () => {
  const tab = beschwerdenTabelle(); tab.stoerung.push(async () => ({ error: { message: 'QA' } }));
  const f = anamneseFixture({ beschwerden: tab, read: id => Promise.resolve(anamRow(id)) });
  await f.select('QA-A'); f.kiosk(true); f.tippe('anamHauptbeschwerde', 'Nacken');
  await f.save();
  assert.equal(f.inserted.length, 0); assert.equal(tab.rows.length, 0);
  assert.equal(f.nodes.get('anamHauptbeschwerde').value, 'Nacken');
  f.kiosk(false); await naechsterTakt();
});

test('Ohne Tabelle (ältere Box): Physio speichert die Beschwerdefelder wie zuvor', async () => {
  const f = anamneseFixture({ read: id => Promise.resolve(anamRow(id, { beschwerde_seit: '3 Wochen', schmerz_skala: 6 })) });
  await f.select('QA-A'); f.korrigiere();
  await f.save();
  assert.equal(f.inserted[0].beschwerde_seit, '3 Wochen');
  assert.equal(f.inserted[0].schmerz_skala, 6);
  assert.equal(f.nodes.get('anamListe').hidden, true);
});

test('Akte: Beschwerden A erscheinen nie in der inzwischen geöffneten Akte C', async () => {
  const tab = beschwerdenTabelle([...knie('QA-A')]);
  const f = anamneseFixture({ beschwerden: tab, read: id => Promise.resolve(anamRow(id)),
    alle: id => ({ data: [{ ...anamRow(id).data, fachbereich: 'physio' }], error: null }) });
  const a = ladePatientenAnamnese('QA-A'); const c = ladePatientenAnamnese('QA-C');
  await Promise.all([a, c]);
  assert.match(f.nodes.get('pdAnamContent').innerHTML, /QA-C ONLY/);
  assert.doesNotMatch(f.nodes.get('pdAnamContent').innerHTML, /Knie links/);
  await ladePatientenAnamnese('QA-A');
  assert.match(f.nodes.get('pdAnamContent').innerHTML, /Knie links/);
});

function consentFixture({ detail, update, patient } = {}) {
  globalThis.document = { getElementById: () => null, createElement: element, body: { contains: () => true, appendChild() {} } };
  const queue = new Map(); const writes = []; const queries = []; const toasts = [];
  const list = element(); const host = element(); const controls = new Map(); let callbacks = {};
  for (const id of ['#ewSuche', '#ewTypFilter', '#ewNeuBtn']) {
    const control = element(); control.addEventListener = (event, fn) => { control[event] = fn; }; controls.set(id, control);
  }
  list.querySelector = sel => sel === '#ewListe' ? host : controls.get(sel);
  host.querySelectorAll = selector => {
    const css = selector.slice(1);
    const ids = [...host.innerHTML.matchAll(new RegExp('class="btn-ghost ' + css + '" data-id="([^"]+)"', 'g'))];
    return ids.map(m => ({ dataset: { id: m[1] }, addEventListener(event, fn) { callbacks[css] = fn; } }));
  };
  mountEinwilligung({ showToast: m => toasts.push(m), isKiActive: async () => false,
    supabase: { from(table) {
      let id; let patch;
      const q = { select: () => q, update(v) { patch = v; return q; },
        eq(k, v) { id = v; if (patch) { writes.push({ id, patch }); return update ? update() : Promise.resolve({ error: null }); } return q; },
        order() { if (!queue.has(id)) queue.set(id, deferred()); return queue.get(id).promise; },
        maybeSingle() { queries.push({ table, id }); return table === 'leads' ? patient() : detail(); } };
      return q;
    } } });
  return { list, host, queue, writes, queries, toasts, controls,
    render(id) { callbacks = {}; return renderEinwilligungListe(list, id); },
    callbacks: () => ({ ...callbacks }) };
}
const consentRow = id => ({ id: 'consent-' + id, consent_type: 'datenschutz', text_version: 'QA-v1',
  text_sha256: 'a'.repeat(64), consented_at: '2026-10-16T09:00:00Z', signed_name: id });

test('Einwilligung: verspätete Antworten und Fehler überschreiben neuen Patienten nicht', async () => {
  for (const failed of [false, true]) {
    const f = consentFixture();
    const a = f.render('QA-A'); const b = f.render('QA-B');
    f.queue.get('QA-B').resolve({ data: [consentRow('QA-B')], error: null }); await b;
    f.queue.get('QA-A').resolve(failed ? { data: null, error: { message: 'QA failure' } } : { data: [consentRow('QA-A')], error: null }); await a;
    assert.match(f.host.innerHTML, /consent-QA-B/);
    assert.doesNotMatch(f.host.innerHTML, /consent-QA-A/);
    assert.doesNotMatch(f.list.innerHTML, /QA failure/);
  }
});

test('Einwilligung: alte Widerruf-, PDF- und Neu-Callbacks bleiben nach Wechsel wirkungslos', async () => {
  const f = consentFixture(); const a = f.render('QA-A');
  f.queue.get('QA-A').resolve({ data: [consentRow('QA-A')], error: null }); await a;
  const old = f.callbacks(); const oldNew = f.controls.get('#ewNeuBtn').click;
  const b = f.render('QA-B');
  await old['ew-widerruf'](); await old['ew-pdf'](); await oldNew();
  assert.equal(f.writes.length, 0); assert.equal(f.queries.length, 0);
  f.queue.get('QA-B').resolve({ data: [], error: null }); await b;
});

test('Einwilligung: laufender Widerruf lädt nach Patientwechsel keine alte Liste nach', async () => {
  const pending = deferred(); const f = consentFixture({ update: () => pending.promise });
  globalThis.window = { prompt: () => 'QA synthetic revocation' };
  const a = f.render('QA-A'); f.queue.get('QA-A').resolve({ data: [consentRow('QA-A')], error: null }); await a;
  const revoking = f.callbacks()['ew-widerruf']();
  const b = f.render('QA-B'); f.queue.get('QA-B').resolve({ data: [consentRow('QA-B')], error: null }); await b;
  pending.resolve({ error: null }); await revoking;
  assert.equal(f.writes[0].id, 'consent-QA-A');
  assert.match(f.host.innerHTML, /consent-QA-B/);
  assert.equal(f.toasts.length, 0);
});

test('Einwilligung: verspätete PDF- oder Neu-Daten öffnen keinen alten Patientenkontext', async () => {
  for (const action of ['ew-pdf', 'new']) {
    const pending = deferred(); const f = consentFixture({ detail: () => pending.promise, patient: () => pending.promise });
    globalThis.window = { open() { assert.fail('Alten Patientenkontext geöffnet'); } };
    const a = f.render('QA-A'); f.queue.get('QA-A').resolve({ data: [consentRow('QA-A')], error: null }); await a;
    const opening = action === 'new' ? f.controls.get('#ewNeuBtn').click() : f.callbacks()[action]();
    const b = f.render('QA-B'); f.queue.get('QA-B').resolve({ data: [], error: null }); await b;
    pending.resolve({ data: { id: 'QA-A', text_snapshot: 'QA old content' }, error: null }); await opening;
    assert.equal(f.toasts.length, 0);
  }
});


test('Anamnese: verspätete Bestätigung darf laufenden Patientenwechsel nicht invalidieren', async () => {
  const confirmation = deferred(); const bLoad = deferred();
  const f = anamneseFixture({ read: id => id === 'QA-B' ? bLoad.promise : Promise.resolve(anamRow(id)),
    insert: () => confirmation.promise });
  await f.select('QA-A');
  const confirming = f.headCallbacks['[data-anam-aktion="bestaetigen"]']();
  await f.select('QA-B');
  assert.equal(f.nodes.get('anamPatientSelect').value, 'QA-A', 'Wechsel während der Bestätigung wird abgelehnt');
  confirmation.resolve({ data: { id: 'confirmed-A' }, error: null }); await confirming;
  const loading = f.select('QA-B');
  bLoad.resolve(anamRow('QA-B')); await loading;
  f.korrigiere();
  assert.equal(f.nodes.get('anamNotizen').value, 'QA-B ONLY');
  assert.equal(f.nodes.get('anamSaveBtn').disabled, false);
});

test('Einwilligung: laufender Signatur-Save aktualisiert nach Wechsel keine alte Patientenliste', async () => {
  const pending = deferred(); const reachedUpload = deferred(); const queries = []; const inserted = []; const nodes = new Map();
  const body = { contains: () => true, appendChild() {}, style: {} };
  globalThis.document = { body, getElementById: id => nodes.get(id) || null, createElement: element };
  globalThis.window = { addEventListener() {}, screen: { width: 100, height: 100 } };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#111' });
  for (const id of ['ewVolltext', 'ewCanvas', 'ewHinweis', 'ewLoeschen', 'ewAbbrechen', 'ewWeiter', 'ewFehler']) {
    const el = element(); el.addEventListener = (event, fn) => { el[event] = fn; }; nodes.set(id, el);
  }
  const canvas = nodes.get('ewCanvas');
  canvas.getBoundingClientRect = () => ({ width: 100, height: 50, left: 0, top: 0 });
  canvas.getContext = () => ({ setTransform() {}, beginPath() {}, arc() {}, fill() {} });
  canvas.toBlob = cb => cb(new Blob(['QA synthetic signature']));
  let current = true;
  mountEinwilligung({ getOwnerId: () => 'QA-owner', showToast() {}, supabase: {
    storage: { from: () => ({ upload() { reachedUpload.resolve(); return pending.promise; } }) },
    from(table) { queries.push(table); return { insert(row) { inserted.push(row); return Promise.resolve({ error: null }); } }; }
  } });
  await openEinwilligungFlow({ patientId: 'QA-A', patient: { id: 'QA-A', first_name: 'QA A' },
    kiAktiv: false, types: ['datenschutz'], istAktuell: () => current });
  canvas.pointerdown({ preventDefault() {}, clientX: 1, clientY: 1 });
  const saving = nodes.get('ewWeiter').click();
  // Wait until hashing and PNG conversion have reached the actual deferred storage write.
  await reachedUpload.promise;
  current = false;
  const bList = element(); bList.innerHTML = 'QA-B current'; nodes.set('pdEinwilligungContent', bList);
  pending.resolve({ error: null }); await saving;
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].patient_id, 'QA-A');
  assert.equal(bList.innerHTML, 'QA-B current');
  assert.deepEqual(queries, ['patient_consents']);
});
