import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findePatientendaten, namensPhrasen, ladePatientenPhrasen, normalisiere } from './support-phi-sperre.js';

const KARTEI = [
  { first_name: 'Jürgen', last_name: 'Müller-Lüdenscheidt', title: 'Müller-Lüdenscheidt, Jürgen' },
  { first_name: 'Ana', last_name: 'Lo', title: 'Lo Ana' },            // zu kurz: kein Vor-+Nachname-Paar
  { first_name: null, last_name: null, title: 'Petra Schmitz' },
];

test('normalisiere: Umlaute, Satzzeichen, Leerraum', () => {
  assert.equal(normalisiere('  Jürgen   MÜLLER-Lüdenscheidt, '), ' juergen mueller luedenscheidt ');
  assert.equal(normalisiere('Muller'), ' muller ');
});

test('KVNR und markiertes Geburtsdatum werden erkannt, Art ohne Treffertext', () => {
  assert.deepEqual(findePatientendaten(['Problem bei A123456789 im Rezept']), { treffer: true, art: 'kvnr' });
  assert.deepEqual(findePatientendaten(['Patient geb. 03.04.1950 fehlt']), { treffer: true, art: 'geburtsdatum' });
  assert.deepEqual(findePatientendaten(['Geburtsdatum: 1950-04-03']), { treffer: true, art: 'geburtsdatum' });
  assert.deepEqual(findePatientendaten(['* 3.4.50']), { treffer: true, art: 'geburtsdatum' });
});

test('Normale Support-Texte gehen durch (keine Fehlalarme bei Datum, Zahlen, Rechnungsnummern)', () => {
  const p = namensPhrasen(KARTEI);
  for (const t of [
    'Seit dem 03.12.2026 lädt der Kalender nicht.',
    'Rechnung RE-2026-000123 lässt sich nicht drucken, Termin #4711.',
    'Plan erweitern: Wunschplan professional, 3 Standorte.',
    'Fehler 500 bei Version 1.12.3, Ansicht kalender',
    'Frau Doktor hat angerufen wegen der Abrechnung',
  ]) assert.deepEqual(findePatientendaten([t], p), { treffer: false }, t);
});

test('Namen der eigenen Kartei: beide Reihenfolgen, Anrede + Nachname, Titel-Feld, Umlaut-Schreibweisen', () => {
  const p = namensPhrasen(KARTEI);
  for (const t of [
    'Termin von Jürgen Müller-Lüdenscheidt verschwunden',
    'Termin von juergen mueller luedenscheidt verschwunden',
    'Müller-Lüdenscheidt, Jürgen hat doppelte Rechnung',
    'Bei Herrn Müller-Lüdenscheidt fehlt die Verordnung',
    'Akte von Petra Schmitz öffnet nicht',
  ]) assert.deepEqual(findePatientendaten([t], p), { treffer: true, art: 'patientenname' }, t);
  // Kurzer Name (< 3 Zeichen) erzeugt keine Phrase, ein Wort allein auch nicht
  assert.deepEqual(findePatientendaten(['Ana Lo ruft an'], p), { treffer: false });
  assert.deepEqual(findePatientendaten(['Jürgen aus dem Team'], p), { treffer: false });
});

test('Prüft alle übergebenen Texte (Betreff, Text, technischer Kontext)', () => {
  const p = namensPhrasen(KARTEI);
  assert.equal(findePatientendaten(['ok', 'auch ok', 'Petra Schmitz'], p).treffer, true);
  assert.equal(findePatientendaten([null, undefined, 42], p).treffer, false);
});

/** Attrappe: PostgREST mit Seitenbegrenzung `max` je Abfrage. */
function kartei(n, { max = 1000, fehler = false, count = n } = {}) {
  const alle = Array.from({ length: n }, (_, i) => ({ first_name: `Vorname${i}`, last_name: `Nachname${i}`, title: '' }));
  const aufrufe = [];
  return {
    aufrufe,
    from(tabelle) {
      const q = { tabelle, filter: [] };
      const kette = {
        select(_s, opts) { q.opts = opts; return kette; },
        eq(k, v) { q.filter.push([k, v]); return kette; },
        order() { return kette; },
        range(a, b) {
          aufrufe.push({ tabelle, filter: q.filter, a, b });
          if (fehler) return Promise.resolve({ data: null, error: { message: 'x' }, count: null });
          const bis = Math.min(b, a + max - 1);
          return Promise.resolve({ data: alle.slice(a, bis + 1), error: null, count: q.opts?.count ? count : null });
        },
      };
      return kette;
    },
  };
}

test('ladePatientenPhrasen: seitenweise bis zur leeren Seite, nur eigene Praxis', async () => {
  const db = kartei(2500);
  const p = await ladePatientenPhrasen(db, 'owner-1');
  assert.ok(p.includes(' vorname2499 nachname2499 '));
  assert.equal(db.aufrufe.length, 4);   // 0–999, 1000–1999, 2000–2499, leer
  assert.ok(db.aufrufe.every((x) => x.tabelle === 'leads' && x.filter[0][0] === 'owner_id' && x.filter[0][1] === 'owner-1'));
});

test('ladePatientenPhrasen: kleinere Box-Seiten (PGRST_DB_MAX_ROWS) lassen keine Lücke', async () => {
  const db = kartei(1200, { max: 500 });
  const p = await ladePatientenPhrasen(db, 'owner-1');
  assert.ok(p.includes(' vorname1199 nachname1199 '));
});

test('ladePatientenPhrasen: fail-closed bei Fehler, unvollständigem Lesen oder ohne Praxis', async () => {
  await assert.rejects(ladePatientenPhrasen(kartei(10, { fehler: true }), 'owner-1'), /PHI_SPERRE_LESEN/);
  await assert.rejects(ladePatientenPhrasen(kartei(10, { count: 20 }), 'owner-1'), /PHI_SPERRE_UNVOLLSTAENDIG/);
  await assert.rejects(ladePatientenPhrasen(kartei(10), ''), /PHI_SPERRE_OHNE_KONTEXT/);
});
