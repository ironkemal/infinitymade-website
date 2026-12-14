import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alleSeiten, inBloecken, planUeberschreitung, werteNutzungAus, zaehleNutzung, zaehltAlsBehandler } from './praxis-nutzung.js';

test('zaehltAlsBehandler: nur ist_behandler === true und nicht inaktiv (DB 0147)', () => {
  assert.equal(zaehltAlsBehandler({ ist_behandler: true, is_active: null }), true);
  assert.equal(zaehltAlsBehandler({ ist_behandler: null, is_active: true }), false);
  assert.equal(zaehltAlsBehandler({ ist_behandler: true, is_active: false }), false);
  assert.equal(zaehltAlsBehandler(null), false);
});

test('werteNutzungAus: Inhaber:in zählt als Behandler:in, nicht als Mitarbeiter:in; fremde Zeilen ignoriert', () => {
  const m = werteNutzungAus(
    [{ id: 'a', ist_behandler: true }, { id: 'b', ist_behandler: false }],
    [
      { owner_id: 'a', is_active: true, ist_behandler: true },
      { owner_id: 'a', is_active: false, ist_behandler: true },
      { owner_id: 'b', is_active: true, ist_behandler: null },
      { owner_id: 'x', is_active: true, ist_behandler: true },
    ],
    [{ owner_id: 'a' }, { owner_id: 'a' }, { owner_id: 'b' }],
  );
  assert.deepEqual(m.get('a'), { mitarbeiter: 1, behandler: 2, standorte: 2 });
  assert.deepEqual(m.get('b'), { mitarbeiter: 1, behandler: 0, standorte: 1 });
  assert.equal(m.has('x'), false);
});

test('planUeberschreitung: nur echte Überschreitung, Folgen ohne Löschen', () => {
  assert.deepEqual(planUeberschreitung({ max_mitarbeiter: 2, mehrere_standorte: false }, { mitarbeiter: 2, behandler: 3, standorte: 1 }),
    { ueberschreitung: false, punkte: [] });
  const r = planUeberschreitung({ max_mitarbeiter: 2, mehrere_standorte: false }, { mitarbeiter: 5, behandler: 1, standorte: 3 });
  assert.deepEqual(r.punkte.map((p) => [p.art, p.genutzt, p.grenze]), [['mitarbeiter', 5, 2], ['standorte', 3, 1]]);
  assert.ok(r.punkte.every((p) => !/lösch/i.test(p.folge.replace('nie löschen', ''))));
  assert.equal(planUeberschreitung({ max_mitarbeiter: null, mehrere_standorte: true }, { mitarbeiter: 99, behandler: 0, standorte: 9 }).ueberschreitung, false);
});

test('alleSeiten: liest bis zur leeren Seite, auch wenn der Server kleinere Seiten liefert; Fehler wird geworfen', async () => {
  const daten = Array.from({ length: 2300 }, (_, i) => i);
  const aufrufe = [];
  const zeilen = await alleSeiten((von, bis) => {
    aufrufe.push([von, bis]);
    return Promise.resolve({ data: daten.slice(von, Math.min(bis, von + 499) + 1), error: null });   // Server kappt bei 500
  });
  assert.equal(zeilen.length, 2300);
  assert.deepEqual(aufrufe[1], [500, 1499]);
  await assert.rejects(alleSeiten(() => Promise.resolve({ data: null, error: { code: 'X' } })), (e) => e.code === 'X');
  await assert.rejects(alleSeiten(() => Promise.resolve({ data: [1], error: null })), /NUTZUNG_ZU_GROSS/);
});

/** Kopfzählungs-Attrappe: merkt sich Filter, liefert count je Abfrage. */
function kopfDb({ counts, ohneArchivSpalte = false, fehler = null }) {
  const abfragen = [];
  return {
    abfragen,
    from(tabelle) {
      const q = { tabelle, filter: [] };
      abfragen.push(q);
      const k = {
        select(_c, o) { q.head = o?.head === true; return k; },
        not(...a) { q.filter.push(['not', ...a]); return k; },
        eq(...a) { q.filter.push(['eq', ...a]); return k; },
        or(a) { q.filter.push(['or', a]); return k; },
        is(...a) { q.filter.push(['is', ...a]); return k; },
        then(res, rej) {
          const istArchiv = q.filter.some((f) => f[0] === 'is' && f[1] === 'archiviert_am');
          if (fehler && tabelle === fehler) return Promise.resolve({ count: null, error: { code: 'E' } }).then(res, rej);
          if (istArchiv && ohneArchivSpalte) return Promise.resolve({ count: null, error: { code: '42703' } }).then(res, rej);
          const schluessel = tabelle === 'businesses' ? 'std' : q.filter.some((f) => f[0] === 'or') ? 'beh' : 'mit';
          return Promise.resolve({ count: counts[schluessel], error: null }).then(res, rej);
        },
      };
      return k;
    },
  };
}

test('zaehleNutzung: drei Kopfzählungen mit Regel 0147; Archivfilter fällt ohne Spalte zurück; Fehler wird geworfen', async () => {
  const db = kopfDb({ counts: { mit: 3, beh: 2, std: 1 } });
  assert.deepEqual(await zaehleNutzung(db, 'o1'), { mitarbeiter: 3, behandler: 2, standorte: 1 });
  assert.ok(db.abfragen.every((q) => q.head));
  const beh = db.abfragen.find((q) => q.filter.some((f) => f[0] === 'or'));
  assert.deepEqual(beh.filter.filter((f) => f[0] !== 'not'), [['or', 'id.eq.o1,owner_id.eq.o1'], ['eq', 'ist_behandler', true]]);

  const alt = kopfDb({ counts: { mit: 0, beh: 1, std: 4 }, ohneArchivSpalte: true });
  assert.deepEqual(await zaehleNutzung(alt, 'o1'), { mitarbeiter: 0, behandler: 1, standorte: 4 });

  const box = kopfDb({ counts: { mit: 1, beh: 1, std: 2 } });
  await zaehleNutzung(box, 'o1', { archivFilter: false });
  assert.ok(!box.abfragen.some((q) => q.filter.some((f) => f[0] === 'is')));

  await assert.rejects(zaehleNutzung(kopfDb({ counts: {}, fehler: 'profiles' }), 'o1'), (e) => e.code === 'E');
});

test('inBloecken: alle Zeilen in Reihenfolge der IDs, höchstens vier Blöcke zugleich, Lesefehler bricht ab', async () => {
  const ids = Array.from({ length: 950 }, (_, i) => `id${i}`);
  let laufend = 0; let spitze = 0;
  const baue = async (teil, von, bis) => {
    laufend += 1; spitze = Math.max(spitze, laufend);
    await new Promise((r) => { setTimeout(r, teil[0] === 'id0' ? 12 : 1); }); // erster Block wird als letzter fertig
    laufend -= 1;
    return { data: teil.slice(von, bis + 1).map((id) => ({ id })), error: null };
  };
  assert.deepEqual((await inBloecken(ids, baue)).map((z) => z.id), ids);
  assert.ok(spitze > 1 && spitze <= 4, `gleichzeitig: ${spitze}`);
  assert.deepEqual(await inBloecken([], baue), []);
  await assert.rejects(inBloecken(ids, async (teil, von) => (teil[0] === 'id300' ? { data: null, error: { code: 'E' } } : { data: von ? [] : teil, error: null })), (e) => e.code === 'E');
});
