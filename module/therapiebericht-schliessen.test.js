import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schliesseMitRueckfrage } from './therapiebericht.js';

// F12 (Abnahme 14.12.2026): Esc oder Klick daneben schloss den Therapiebericht ohne Rückfrage,
// der Verlaufstext war weg.
test('ohne Änderung: schließt sofort, ohne Frage', async () => {
  let zu = 0, gefragt = 0;
  await schliesseMitRueckfrage({ geaendert: () => false, frage: async () => { gefragt++; return true; }, zu: () => { zu++; } });
  assert.deepEqual([zu, gefragt], [1, 0]);
});

test('mit Änderung: „Weiter bearbeiten“ lässt offen, „Verwerfen“ schließt', async () => {
  let zu = 0; /** @type {any[]} */ const fragen = [];
  await schliesseMitRueckfrage({ geaendert: () => true, frage: async (o) => { fragen.push(o); return false; }, zu: () => { zu++; } });
  assert.equal(zu, 0);
  assert.equal(fragen[0].title, 'Eingaben verwerfen?');
  assert.match(fragen[0].message, /Therapiebericht/);
  await schliesseMitRueckfrage({ geaendert: () => true, frage: async () => true, zu: () => { zu++; } });
  assert.equal(zu, 1);
});

test('ohne Rückfrage-Dialog (andere Aufrufer): schließt wie bisher', async () => {
  let zu = 0;
  await schliesseMitRueckfrage({ geaendert: () => true, frage: null, zu: () => { zu++; } });
  assert.equal(zu, 1);
});

test('notizenText: eine Zeile je Sitzung mit deutschem Datum, leere Notizen fallen weg', async () => {
  const { notizenText } = await import('./therapiebericht.js');
  assert.equal(notizenText([{ done_at: '2026-11-09T23:30:00Z', notes: ' NRS 6.\n Übung gezeigt ' }, { done_at: '2026-11-16T08:00:00Z', notes: '  ' }, { notes: 'ohne Datum' }]),
    '10.11.2026: NRS 6. Übung gezeigt\nohne Datum');
  assert.equal(notizenText(null), '');
});
