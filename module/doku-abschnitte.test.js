import test from 'node:test';
import assert from 'node:assert/strict';
import { ABSCHNITTE, alsVorlage, berichtTeil, fuegeEin, gliedere, kategorienImText, loeseKuerzelAuf, nichtImBericht, textHtml, zerlege } from './doku-abschnitte.js';
import { berichtText, darfInBericht, filtere, gruppiere, mitLeerenTerminen, baueEintraege } from './behandlungsdoku-daten.js';
import { ablaufHtml } from './behandlungsdoku.js';
import { aufnahmeHtml, aufnahmeZeilen } from './doku-aufnahme.js';

const NOTIZ = 'Maßnahmen: Treppensteigen hoch und runter\nmit Anleitung\nHilfsmittel: Handlauf\nZiel: selbstständige Treppe\nBesonderheiten: braucht viel Motivation';

test('Kürzel und Namen sind eindeutig; MT und B bleiben frei', () => {
  const k = ABSCHNITTE.map((a) => a.kuerzel);
  assert.equal(new Set(k).size, k.length);
  assert.ok(!k.includes('MT') && !k.includes('B'));
  const n = ABSCHNITTE.flatMap((a) => [a.name, ...(a.auch || [])]);
  assert.equal(new Set(n).size, n.length);
});

test('zerlege: mehrzeilig, Unbekanntes bleibt Text, alte Notiz ohne Abschnitte', () => {
  assert.deepEqual(zerlege(NOTIZ).map((t) => [t.abschnitt?.kuerzel, t.text]), [['M', 'Treppensteigen hoch und runter\nmit Anleitung'], ['H', 'Handlauf'], ['Z', 'selbstständige Treppe'], ['BS', 'braucht viel Motivation']]);
  assert.equal(zerlege('Knie: 90°\nLWS frei').length, 1);
  assert.deepEqual(zerlege('Leistung: Handtherapie\nWirkung: besser').map((t) => [t.abschnitt.kuerzel, t.name]), [['M', 'Leistung'], ['R', 'Wirkung']]);
});

test('Arztbericht: Besonderheiten im Behandlungstext gehen nicht hinaus', () => {
  assert.doesNotMatch(berichtTeil(NOTIZ), /Motivation/);
  assert.deepEqual(nichtImBericht(NOTIZ), ['Besonderheiten']);
  const z = (o) => ({ id: 'n1', eintrag_id: 'e1', version: 1, ist_aktuell: true, kategorie: 'behandlung', text: NOTIZ, datum: '2026-12-01', created_at: '2026-12-01T09:00:00Z', ...o });
  const g = gruppiere({ eintraege: baueEintraege([z({}), z({ id: 'n2', eintrag_id: 'e2', text: 'Medikation: Marcumar' })]) });
  assert.equal(berichtText(g), '01.12.2026: Maßnahmen: Treppensteigen hoch und runter mit Anleitung Hilfsmittel: Handlauf Ziel: selbstständige Treppe');
  assert.equal(darfInBericht(g[0].eintraege.find((e) => e.id === 'n2')), false);
  assert.equal(filtere(g, { filter: 'besonderheit' })[0].eintraege.length, 1);
  assert.equal(berichtTeil('Ohne Abschnitte\n\n Text'), 'Ohne Abschnitte\n\n Text');
});

test('Eintippen: nur am Zeilenanfang, nur mit Doppelpunkt', () => {
  assert.deepEqual(loeseKuerzelAuf('M:', 2), { text: 'Maßnahmen: ', cursor: 11 });
  assert.equal(loeseKuerzelAuf('Text\nEÜ:', 8).text, 'Text\nEigenübungen: ');
  assert.equal(loeseKuerzelAuf('R Schulter:', 11), null);
  assert.equal(loeseKuerzelAuf('MT:', 3), null);
  assert.equal(loeseKuerzelAuf('B:', 2), null);
});

test('Knopf: neuer Abschnitt ans Ende, vorhandener wird angesprungen', () => {
  assert.equal(fuegeEin('', 'M').text, 'Maßnahmen: ');
  assert.equal(fuegeEin('MT LWS\n', 'Z').text, 'MT LWS\nZiel: ');
  const r = fuegeEin(NOTIZ, 'M');
  assert.equal(r.text, NOTIZ);
  assert.ok(NOTIZ.slice(0, r.cursor).endsWith('mit Anleitung'));
});

test('Gesprochene Überschriften: nur am Satzanfang, kein Wort geht verloren', () => {
  const roh = 'Maßnahmen Treppensteigen vier Stufen mit Rollator. Ziel sicherer Gang. Besonderheiten, braucht Motivation.';
  assert.equal(gliedere(roh), 'Maßnahmen: Treppensteigen vier Stufen mit Rollator.\nZiel: sicherer Gang.\nBesonderheiten: braucht Motivation.');
  const worte = (s) => s.match(/\p{L}+/gu).join(' ');
  assert.equal(worte(gliedere(roh)), worte(roh));
  for (const s of ['Das Ziel ist erreicht.', 'Ziel ist die Treppe.', 'Kein Befund heute', 'Keine Reaktion auf Druck.', 'Befund war unauffällig', gliedere(roh), NOTIZ]) assert.equal(gliedere(s), s);
});

test('Vorlage: Reaktion und Besonderheiten von damals kommen nicht mit', () => {
  assert.equal(alsVorlage(`${NOTIZ}\nReaktion: müde`), 'Maßnahmen: Treppensteigen hoch und runter\nmit Anleitung\nHilfsmittel: Handlauf\nZiel: selbstständige Treppe');
  assert.equal(alsVorlage('MT LWS'), 'MT LWS');
});

test('HTML ist maskiert', () => {
  for (const t of ['Ziel: <img src=x>', '<img src=x>']) assert.doesNotMatch(textHtml(t), /<img/);
  assert.ok(kategorienImText('Ziel: x').has('ziel'));
  assert.ok(!kategorienImText('Ziel:').has('ziel'));
});

test('Ablauf: leere Termine an ihrem Platz, lange Lücken als eine Zeile, nicht erschienen ohne Knopf', () => {
  const termine = [1, 2, 3, 4, 5].map((n) => ({ id: `b${n}`, start_time: `2026-12-0${n}T09:00:00Z`, status: 'confirmed', services: { title: 'KG' } }));
  termine.push({ id: 'b6', start_time: '2026-12-06T09:00:00Z', status: 'no_show', services: { title: 'KG' } });
  const o = { namen: {}, wer: { userId: null, ownerId: null }, heute: '2026-12-31' };
  const p = mitLeerenTerminen({ gruppen: [], termine, sitzungen: [] });
  assert.deepEqual(p.map((x) => x.bookingId), ['b6', 'b5', 'b4', 'b3', 'b2', 'b1']);
  const html = ablaufHtml(p, o);
  assert.match(html, /5 Termine ohne Dokumentation/);
  assert.equal((html.match(/Nicht erschienen/g) || []).length, 1);
  assert.equal((html.match(/data-doku="neu"/g) || []).length, 5);
  assert.doesNotMatch(ablaufHtml(p.slice(0, 3), o), /Termine ohne Dokumentation/);
});

test('Aufnahme: leere Angaben fehlen, Allergien nie als „keine“, Fehler nie als „nicht erfasst“', () => {
  const zeilen = aufnahmeZeilen({ verordnung: { icd10: 'G35.9' }, anamnese: { hauptbeschwerde: 'Gang <b>', klinisch: true }, befunde: [{ befundart: 'erst', befund_datum: '2026-12-01', kurzNrs: 6, daten: { bericht: { regionen: ['Knie'], ziele: [{ text: 'Treppe' }] } } }] });
  assert.deepEqual(zeilen.map((z) => [z.label, z.text]), [['Diagnose', 'G35.9'], ['Anamnese', 'Gang <b>'], ['Allergien', 'nicht erfasst'], ['Aufnahmebefund', 'Knie · NRS 6'], ['Ziel', 'Treppe']]);
  const darf = { anamnese: true, befund: true, rezepte: true };
  assert.doesNotMatch(aufnahmeHtml({ darf, fehler: false, zeilen, punkte: [] }), /<b>/);
  assert.match(aufnahmeHtml({ darf, fehler: false, zeilen: [], punkte: [] }), /Noch nicht erfasst: Anamnese und Aufnahmebefund/);
  assert.doesNotMatch(aufnahmeHtml({ darf, fehler: true, zeilen: [], punkte: [] }), /Noch nicht erfasst/);
  assert.equal(aufnahmeHtml({ darf: { anamnese: false, befund: false, rezepte: true }, fehler: false, zeilen: [], punkte: [] }), '');
});
