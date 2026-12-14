import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initExternBetrieb, kasseExtern, zuzahlungExtern, anzeigeStatus } from './extern-betrieb.js?v=20261214c1';
import { tabelleHtml } from './extern-abgerechnet.js';
import { euroZustand } from './rezeptinfo-geld.js';
import { terminHinweise } from './termin-hinweise.js';
import { setzeDmrzKnopf } from './rechnung-dmrz.js';
import { rxGeschlossen } from './termin-verordnung.js';
import { verordnungStatusInfo } from './abrechnungsstatus.js';
import { korrekturErlaubt } from './zuzahlung-rechnen.js';
import { schreibRiegel } from './verordnung-maske.js';

/** @type {any} */
let profil = null;
beforeEach(() => { profil = null; initExternBetrieb(() => profil); });

const rx = { id: 'r1', rezeptart: 'kassen', abrechnung_status: 'bereit', status: 'completed' };
const stand = { zahler: 'gkv', gesamt: 20, kassiert: null };

test('Vorgabe: alles in Praxura, auch ohne geladenes Profil', () => {
  for (const p of [null, {}, { kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura' }]) {
    profil = p;
    assert.deepEqual([kasseExtern(), zuzahlungExtern()], [false, false]);
    assert.equal(euroZustand(rx, stand, {}).aktion, 'kassieren');
    const k = /** @type {any} */ ({});
    setzeDmrzKnopf(k, { invoice_type: 'gkv', prescription_id: 'r1' });
    assert.equal(k.disabled, false);
  }
});

test('Zuzahlung extern: nirgends kassieren, früher Kassiertes bleibt sichtbar, Privat unberührt', () => {
  profil = { zuzahlung_kasse: 'extern' };
  assert.equal(euroZustand(rx, stand, {}).aktion, 'keine');
  const alt = euroZustand({ ...rx, zuzahlung_kassiert_am: '2026-12-01' }, { ...stand, kassiert: 18.88 }, {});
  assert.equal(alt.aktion, 'keine');
  assert.match(alt.text, /18,88/);
  assert.equal(euroZustand(rx, { zahler: 'privat', gesamt: 90 }, {}).aktion, 'rechnung');
  const termin = { prescription_sessions: [{ prescriptions: { zuzahlung_befreit: false } }] };
  assert.equal(terminHinweise(termin).some((h) => h.key === 'zuzahlung'), false);
  profil = null;
  assert.equal(terminHinweise(termin).some((h) => h.key === 'zuzahlung'), true);
});

test('Kassenabrechnung extern: DMRZ-Export gesperrt', () => {
  profil = { kassenabrechnung_extern: true };
  const k = /** @type {any} */ ({});
  setzeDmrzKnopf(k, { invoice_type: 'gkv', prescription_id: 'r1' });
  assert.equal(k.disabled, true);
  assert.match(k.title, /THEORG/);
});

test('markierte Verordnung: geschlossen, nicht änderbar, eigener Status', () => {
  const m = { ...rx, status: 'in_therapy', extern_abgerechnet_am: '2026-12-10' };
  assert.equal(rxGeschlossen(m), 'extern abgerechnet');
  assert.match(String(schreibRiegel(m)), /extern abgerechnet/);
  assert.equal(korrekturErlaubt(m).erlaubt, false);
  assert.equal(verordnungStatusInfo('physio', anzeigeStatus(m, m.status))?.label, 'Extern abgerechnet');
  assert.equal(anzeigeStatus(rx, 'completed'), 'completed');
});

test('Tabelle: Namen werden maskiert, Abbruch gekennzeichnet', () => {
  const z = { id: 'x', patient: '<img src=x>', nummer: null, heilmittel: 'KG', ausstellungsdatum: '2026-11-01', erbracht: 1, verordnet: 6, letzte_behandlung: '2026-12-01', abbruch: true, extern_abgerechnet_am: null };
  const html = tabelleHtml([z], 'offen');
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /data-abbruch="1"/);
  assert.match(tabelleHtml([], 'markiert'), /Noch nichts markiert/);
});

test('Kassieren im Kern gesperrt, BEVOR die Verordnung als kassiert markiert wird', () => {
  const d = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const kern = d.slice(d.indexOf('async function kassiereZuzahlung('));
  assert.ok(kern.indexOf('zuzahlungExtern()') > 0 && kern.indexOf('zuzahlungExtern()') < kern.indexOf('zuzahlung_kassiert_am: new Date()'));
});

// F16 Rest (Abnahme 14.12.2026): drei Anzeigen sprachen im Extern-Modus noch von Praxura-Abrechnung.
test('F16: Terminkarte zeigt im Kopf den Extern-Status, nicht „Bereit zur Abrechnung“', () => {
  const d = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const block = d.slice(d.indexOf("getElementById('bkRxStatusBadge')"), d.indexOf('statusBadge.textContent'));
  assert.match(block, /verordnungStatusInfo\('physio', anzeigeStatus\(rx, rx\.status\)\)/);
  assert.match(d, /escapeHtml\(statusLabel\(anzeigeStatus\(rx, rx\.status\)\)\)/);   // Patientenakte, Kopf der Verordnung
  assert.doesNotMatch(d, /statusLabel\(rx\.status\)/);
});

test('F16: gelbe Zeile „Zuzahlung offen · Kassieren“ entfällt bei „Zuzahlung extern“', () => {
  const d = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const block = d.slice(d.indexOf("getElementById('bkRxZuzahlungWarn')"), d.indexOf("rzgWarnEl.hidden = false"));
  assert.match(block, /if \(!ohneZuzahlung && \(befreit \|\| \(betrag != null && \(bezahlt \|\| !zuzahlungExtern\(\)\)\)\)\)/);
});

test('F16: Hinweis „Je Kasse entsteht eine eigene Datei“ nur ohne Extern-Modus', () => {
  const h = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
  assert.match(h, /<p id="abAuswahlHinweis"[^>]*>\s*Je Kasse entsteht/);
  const a = readFileSync(new URL('./abrechnung-auswahl.js', import.meta.url), 'utf8');
  const lade = a.slice(a.indexOf('export async function ladeAbrechnungAuswahl'));
  const setzen = lade.indexOf("getElementById('abAuswahlHinweis')");
  assert.ok(setzen > 0 && setzen < lade.indexOf('if (kasseExtern()) { await zeigeExternAbrechnung'));
  assert.match(lade.slice(setzen, setzen + 120), /hidden = kasseExtern\(\)/);
});
