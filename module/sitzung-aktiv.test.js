import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aktiveSitzungszeilen, istAktiveSitzung } from './sitzung-aktiv.js';
import { gleicheSitzungenAb } from './sitzung-abgleich.js';
import { datenbank } from '../tools/test-supabase-attrappe.js';

const abgesagt = { id: 'bx', status: 'cancelled' };

test('Fall 21: eine Regel für Anzeige und Abgleich', () => {
  assert.equal(istAktiveSitzung({ status: 'planned' }), true);
  assert.equal(istAktiveSitzung({ status: 'planned', bookings: { status: 'confirmed' } }), true);
  assert.equal(istAktiveSitzung({ status: 'planned', bookings: { status: 'cancelled' } }), false, 'Altbestand: Termin abgesagt, Einheit noch geplant');
  assert.equal(istAktiveSitzung({ status: 'cancelled', bookings: null }), false);
  assert.equal(istAktiveSitzung({ status: 'done', bookings: { status: 'cancelled' } }), true, 'erbracht bleibt erbracht');
});

for (const [name, vo] of /** @type {[string, any][]} */ ([
  ['eine Zeile', { anzahlEinheiten: 3 }],
  ['zwei Zeilen', { anzahlEinheiten: 4, items: [{ code: '33102', einheiten: 3 }, { code: '33103', einheiten: 1 }] }],
])) {
  test(`Fall 21: geplante Einheit am abgesagten Termin bekommt Ersatz, die Anzeige zählt genauso (${name})`, async () => {
    const zeilen = [1, 2, 3].map((n) => ({ id: `s${n}`, prescription_id: 'rx', session_number: n, status: 'planned', booking_id: n === 1 ? 'bx' : null, heilmittel_index: 0 }));
    if (vo.items) zeilen.push({ id: 's4', prescription_id: 'rx', session_number: 4, status: 'planned', booking_id: null, heilmittel_index: 1 });
    const db = datenbank({ prescription_sessions: zeilen, bookings: [abgesagt] });
    const ruf = () => gleicheSitzungenAb({ supabase: /** @type {any} */ (db), prescriptionId: 'rx', ...vo });
    assert.deepEqual(await ruf(), { ergaenzt: 1, fehler: null });
    const { data } = await db.from('prescription_sessions').select('*').eq('prescription_id', 'rx');
    assert.equal(aktiveSitzungszeilen(data).length, vo.anzahlEinheiten);
    assert.equal(data.at(-1).heilmittel_index, 0);
    assert.equal((await ruf()).ergaenzt, 0, 'beim zweiten Mal fehlt nichts mehr');
  });
}
