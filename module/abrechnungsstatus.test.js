import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  statusDialogVorgabe, oeffneStatusDialog, DIALOG_WAEHLEN, DIALOG_BEREIT_GESPERRT, DIALOG_KEINE_BEHANDLUNG,
} from './abrechnungsstatus.js';

test('statusDialogVorgabe: nur aktiv mit genau 0 Behandlungen sperrt „Bereit"', () => {
  assert.deepEqual(statusDialogVorgabe('aktiv', 0), { ohneBehandlung: true, gesperrt: ['abrechenbar'] });
  assert.deepEqual(statusDialogVorgabe(undefined, 0), { ohneBehandlung: true, gesperrt: ['abrechenbar'] });
  assert.deepEqual(statusDialogVorgabe('aktiv', 1), { ohneBehandlung: false, gesperrt: [] });
  assert.deepEqual(statusDialogVorgabe('aktiv', undefined), { ohneBehandlung: false, gesperrt: [] });   // unbekannt = wie bisher
  assert.deepEqual(statusDialogVorgabe('abgesetzt', 0), { ohneBehandlung: false, gesperrt: [] });
});

function fakeDom() {
  const els = {};
  const stub = (sel) => (els[sel] ||= { style: {}, textContent: '', disabled: false, value: '', addEventListener() {}, remove() {}, });
  const overlay = { style: {}, addEventListener() {}, remove() {}, html: '',
    set innerHTML(v) { this.html = v; }, get innerHTML() { return this.html; },
    querySelector: stub };
  globalThis.document = { createElement: () => overlay, body: { appendChild() {} } };
  return { overlay, els };
}

test('Dialog: 0 Behandlungen → „Bitte wählen" vorgewählt, „Bereit" disabled, Übernehmen disabled, Hilfetext', () => {
  const { overlay, els } = fakeDom();
  oeffneStatusDialog({ id: 'x', status: 'aktiv' }, { behandlungen: 0 });
  assert.match(overlay.html, new RegExp(`<option value="" selected>${DIALOG_WAEHLEN}</option>`));
  assert.ok(overlay.html.includes(`<option value="abrechenbar" disabled>${DIALOG_BEREIT_GESPERRT}</option>`));
  assert.ok(!/<option value="storniert"[^>]*selected/.test(overlay.html) && !/<option value="archiviert"[^>]*selected/.test(overlay.html));
  // zielEl.value ist im Fake '' (= Platzhalter)
  assert.equal(els['#as-ok'].disabled, true);
  assert.equal(els['#as-hilfe'].textContent, DIALOG_KEINE_BEHANDLUNG);
});

test('Dialog: ab 1 Behandlung oder unbekannt → Verhalten wie bisher (kein Platzhalter, „Bereit" wählbar)', () => {
  for (const behandlungen of [1, 3, undefined]) {
    const { overlay } = fakeDom();
    oeffneStatusDialog({ id: 'x', status: 'aktiv' }, { behandlungen });
    assert.ok(!overlay.html.includes(DIALOG_WAEHLEN));
    assert.ok(!/value="abrechenbar" disabled/.test(overlay.html));
    assert.match(overlay.html, /<option value="abrechenbar">/);
  }
});

// QA TEST-Physio 17.11.2026, Fund 2: Physio-Verordnungen fehlten in der Patientenliste.
test('ladeStatusJePatient: zählt alle Fachbereiche, Statuswechsel-Ziel nur podologisch', async () => {
  const { ladeStatusJePatient } = await import('./abrechnungsstatus.js');
  const aufrufe = [];
  const zeilen = [
    { id: 'p1', patient_id: 'anna', abrechnung_status: null, therapie_bereich: 'physio', status: 'in_therapy' },
    { id: 'p2', patient_id: 'anna', abrechnung_status: 'bereit', therapie_bereich: 'physio', status: 'completed' },
    { id: 'p3', patient_id: 'bernd', abrechnung_status: null, therapie_bereich: 'physio', status: 'cancelled' },
    { id: 'd1', patient_id: 'clara', abrechnung_status: 'bereit', therapie_bereich: 'podo', status: 'confirmed' },
  ];
  const kette = {
    select() { return kette; },
    eq(spalte, wert) { aufrufe.push(['eq', spalte, wert]); return kette; },
    not() { return Promise.resolve({ data: zeilen, error: null }); },
  };
  const karte = await ladeStatusJePatient({ from: () => kette }, 'owner-1');
  assert.ok(!aufrufe.some(([, spalte]) => spalte === 'therapie_bereich'), 'kein Fachbereichsfilter');
  assert.equal(karte.get('anna').status, 'abrechenbar');
  assert.equal(karte.get('anna').verordnungId, null, 'Physio: kein Statuswechsel aus der Liste');
  assert.equal(karte.get('anna').anzahl, 2);
  assert.equal(karte.get('bernd').status, 'storniert');
  assert.equal(karte.get('clara').verordnungId, 'd1');
});

// QA TEST-Physio 17.11.2026, Fund 6: Termin-Seitenfenster zeigte „in_therapy" roh.
test('verordnungStatusInfo: in_therapy und Entwurf werden deutsch', async () => {
  const { verordnungStatusInfo } = await import('./abrechnungsstatus.js');
  assert.equal(verordnungStatusInfo('physio', 'in_therapy').label, 'In Behandlung');
  assert.equal(verordnungStatusInfo('physio', 'confirmed').label, 'Bestätigt');
  assert.equal(verordnungStatusInfo('physio', 'cancelled')?.label !== 'cancelled', true);
});

// SK0, 23.12.2026: Betrag auch bei „Abgesetzt" erfragen, zurück auf „In Behandlung" nur mit Grund Nr. 21/22.
test('Dialog: „Abgesetzt" fragt den Betrag, abgesetzt → aktiv fragt den VKZ-01-Grund', () => {
  for (const [status, ziel, betrag, vkz01, grund] of [
    ['abgerechnet', 'abgesetzt', '', 'none', ''], ['abgerechnet', 'teilabsetzung', '', 'none', ''],
    ['abgesetzt', 'aktiv', 'none', '', 'none'], ['abrechenbar', 'aktiv', 'none', 'none', 'none'],
  ]) {
    const { overlay, els } = fakeDom();
    overlay.querySelector('#as-ziel').value = ziel;
    oeffneStatusDialog({ id: 'x', status }, {});
    assert.equal(els['#as-betrag-feld'].style.display, betrag, `${status} → ${ziel} Betrag`);
    assert.equal(els['#as-vkz01-feld'].style.display, vkz01, `${status} → ${ziel} VKZ 01`);
    assert.equal(els['#as-grund-feld'].style.display, grund, `${status} → ${ziel} Grund`);
  }
});

// SK0 Korrektur 1 (B1): Der Server fragt bei einem womöglich geratenen Altbetrag nach; der Dialog muss antworten können.
test('Dialog: Rückfrage zum Absetzungsbetrag, erst nach „Ja" wird noch einmal mit Bestätigung gesendet', async () => {
  const altesFetch = globalThis.fetch;
  try {
    for (const [antwort, erwartet] of [['.oe-ja', [false, true]], ['.oe-nein', [false]]]) {
      const { overlay, els } = fakeDom();
      const klick = {};
      const mitKlick = (basis, fenster) => ({ style: {}, addEventListener() {}, remove() {}, set innerHTML(v) { fenster.html = v; },
        querySelector: (sel) => Object.assign(basis(sel), { addEventListener: (t, f) => { if (t === 'click') klick[sel] = f; } }) });
      const frageFenster = { html: '' };
      let n = 0;
      globalThis.document = { createElement: () => mitKlick(overlay.querySelector, n++ ? frageFenster : overlay), body: { appendChild() {} } };
      overlay.querySelector('#as-ziel').value = 'aktiv';
      overlay.querySelector('#as-vkz01').value = 'datei_abgewiesen';
      const gesendet = [];
      globalThis.fetch = async (url, o) => {
        const body = JSON.parse(o.body); gesendet.push(body.betragBestaetigt);
        return body.betragBestaetigt ? { ok: true, status: 200, json: async () => ({ ok: true }) }
          : { ok: false, status: 428, json: async () => ({ code: 'ABSETZUNG_BETRAG_BESTAETIGEN', bestaetigungErforderlich: true, error: 'Bitte den Absetzungsbetrag prüfen: Beleg B-1.' }) };
      };
      let fertig = 0;
      oeffneStatusDialog({ id: 'x', status: 'abgesetzt' }, { token: 't', onFertig: () => { fertig++; } });
      const lauf = klick['#as-ok']();
      for (let i = 0; i < 20 && !klick[antwort]; i++) await new Promise(r => setTimeout(r, 0));
      assert.ok(klick[antwort], 'die Rückfrage erscheint');
      assert.match(frageFenster.html, /Hat die Kasse nichts bezahlt\?/);
      assert.match(frageFenster.html, /Beleg B-1/);
      klick[antwort]();
      await lauf;
      assert.deepEqual(gesendet, erwartet);
      assert.equal(fertig, erwartet.length - 1);
      assert.ok(els['#as-ziel']);
    }
  } finally { globalThis.fetch = altesFetch; }
});

// SK0 Korrektur 1 (W5): Aus „teilweise abgesetzt" verlangt der Server den Betrag, der Dialog darf nicht „leer lassen" raten.
test('Dialog: teilweise abgesetzt → abgesetzt sagt, dass der Betrag nötig ist', () => {
  for (const [status, muster] of [['teilabsetzung', /Bitte neu eintragen/], ['abgerechnet', /Dann leer lassen/]]) {
    const { overlay, els } = fakeDom();
    overlay.querySelector('#as-ziel').value = 'abgesetzt';
    oeffneStatusDialog({ id: 'x', status }, {});
    assert.match(overlay.html, muster);
    assert.equal(els['#as-betrag-hilfe'].style.display, '');
  }
});
