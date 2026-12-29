import test from 'node:test';
import assert from 'node:assert/strict';
import { filterHtml, ordneZeilen, startHtml } from './start-ansicht.js';

const z = (schluessel, zahl) => ({ schluessel, zahl, titel: `Titel ${schluessel}` });

test('Nullen fallen weg, Unbekanntes wird benannt, höchstens drei Zeilen', () => {
  const r = ordneZeilen([z('a', 2), z('b', 0), z('c', null), z('d', 1), z('e', 4), z('f', 9)]);
  assert.deepEqual(r.offen.map((x) => x.schluessel), ['a', 'd', 'e']);
  assert.deepEqual(r.unbekannt, ['Titel c']);
});

test('„Nichts steht an“ nur, wenn alles bekannt und null ist', () => {
  assert.match(startHtml({ titel: 'T', zeilen: [z('a', 0)] }), /Gerade steht nichts an\./);
  const offen = startHtml({ titel: 'T', zeilen: [z('a', 0), z('b', null)] });
  assert.doesNotMatch(offen, /Gerade steht nichts an/);
  assert.match(offen, /Nicht geladen: Titel b/);
  assert.doesNotMatch(startHtml({ titel: 'T', zeilen: [z('a', 0), z('b', undefined)] }), /Gerade steht|Nicht geladen/, 'lädt noch');
  assert.doesNotMatch(startHtml({ titel: 'T' }), /Gerade steht nichts an/);
});

test('Alle Texte werden escaped', () => {
  const boese = '<img src=x onerror=1>';
  const html = startHtml({ titel: boese, unter: boese, zeilen: [{ schluessel: boese, zahl: 1, titel: boese, text: boese }], schritte: [boese], aktion: { akt: boese, text: boese }, hinweis: boese }) + filterHtml(boese, 1);
  assert.doesNotMatch(html, /<img/);
});
