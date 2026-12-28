import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKER_TYPEN, istInternerBlocker, blockerTitel, blockerTyp, blockerLeistungsId, stelleBlockerLeistungenSicher,
  pruefeBlocker, blockerFelder, blockerFehlerText, plusMinuten, vorgabeBeginn,
} from './kalender-blocker.js';
import { blockerKlasse } from './kalender-blocker-regel.js';
import { eintraegeFuer } from './kalender-kontextmenue.js';
import { blockInhalt } from './kalender-block.js';
import { buchungenFuerTagAufbereiten } from './tageszentrale-logik.js';
import { ladeBetroffene } from './sondertag.js';
import { BLOCKER_CODES } from '../api-backend/lib/kalender-blocker.js';

const OWNER = '10000000-0000-4000-8000-000000000001';
const STANDORT = '10000000-0000-4000-8000-000000000003';
const blocker = (/** @type {object} */ extra = {}) => ({
  id: 'b1', user_id: OWNER, lead_id: null, status: 'confirmed', customer_name: 'Team Runde Montag',
  start_time: '2026-10-23T12:00:00+02:00', end_time: '2026-10-23T13:00:00+02:00',
  services: { title: 'Teamsitzung / Meeting', code: 'INTERN_MEETING', is_internal: true }, ...extra,
});

/** Kleine Tabelle `services` mit Primärschlüssel. @param {any[]} zeilen @param {{ lesefehler?: boolean, vorInsert?: () => void }} [o] */
function sbMit(zeilen, o = {}) {
  /** @type {any[]} */ const inserts = [];
  /** @type {any[]} */ const updates = [];
  const sb = { from: () => ({
    select() { return this; }, eq() { return this; }, in() { return this; },
    order: async () => (o.lesefehler ? { data: null, error: { message: 'x' } } : { data: zeilen.map((z) => ({ ...z })), error: null }),
    insert: async (/** @type {any[]} */ neu) => {
      inserts.push(neu); o.vorInsert?.();
      if (neu.some((n) => zeilen.some((z) => z.id === n.id))) return { error: { code: '23505' } };
      zeilen.push(...neu); return { error: null };
    },
    update: (/** @type {any} */ felder) => ({ eq: async (/** @type {string} */ _s, /** @type {string} */ id) => {
      updates.push(id); Object.assign(zeilen.find((z) => z.id === id), felder); return { error: null };
    } }),
  }) };
  return { sb, inserts, updates };
}
const p = (/** @type {any} */ supabase) => ({ supabase, ownerId: OWNER, userId: OWNER, businessId: STANDORT });

test('Erkennung: nur INTERN_-Codes, nie Blanko-Boni, nie mit Patient oder Verordnung', () => {
  for (const t of BLOCKER_TYPEN) assert.equal(istInternerBlocker(blocker({ services: { code: t.code } })), true, t.code);
  for (const code of ['BLANKO_PD', 'BLANKO_MA']) assert.equal(istInternerBlocker(blocker({ services: { code, is_internal: true } })), false, code);
  assert.equal(istInternerBlocker(blocker({ lead_id: 'p1' })), false);
  assert.equal(istInternerBlocker(blocker({ verordnung_id: 'v1' })), false);
  assert.equal(istInternerBlocker(null), false);
  assert.equal(istInternerBlocker({ id: 'x' }), false);
  assert.equal(blockerKlasse(blocker()), ' kal-intern');
  assert.equal(blockerKlasse({ services: { code: 'X0501' } }), '');
});

test('Codes in Browser und Server sind gleich', () => {
  assert.deepEqual([...BLOCKER_CODES], BLOCKER_TYPEN.map((t) => t.code));
});

test('Titel: eigener Text, sonst Vorgabe der Art', () => {
  assert.equal(blockerTitel(blocker()), 'Team Runde Montag');
  assert.equal(blockerTitel(blocker({ customer_name: ' ' })), 'Teamsitzung');
  assert.equal(blockerTyp('BLANKO_PD'), null);
});

test('Leistungs-Id: gültige UUID, stabil, je Praxis, Standort und Art verschieden', () => {
  const ids = [OWNER, STANDORT].flatMap((o) => [STANDORT, null].flatMap((s) => BLOCKER_TYPEN.map((t) => blockerLeistungsId(o, s, t.code))));
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(blockerLeistungsId(OWNER, STANDORT, 'INTERN_FAHRT'), blockerLeistungsId(OWNER, STANDORT, 'INTERN_FAHRT'));
});

test('Anlage: drei Leistungen, intern, Preis 0, ohne Raumzwang; zweiter Aufruf legt nichts an', async () => {
  /** @type {any[]} */ const zeilen = [];
  const { sb, inserts } = sbMit(zeilen);
  const ids = await stelleBlockerLeistungenSicher(p(sb));
  assert.equal(ids.size, 3);
  for (const z of zeilen) {
    assert.equal(z.is_internal, true); assert.equal(z.price, '0'); assert.equal(z.is_online_meeting, true);
    assert.equal(z.business_id, STANDORT); assert.equal(z.owner_id, OWNER);
  }
  assert.deepEqual(await stelleBlockerLeistungenSicher(p(sb)), ids);
  assert.equal(inserts.length, 1);
});

test('Anlage: gleichzeitige Aufrufe teilen sich einen Lauf', async () => {
  const { sb, inserts } = sbMit([]);
  await Promise.all([stelleBlockerLeistungenSicher(p(sb)), stelleBlockerLeistungenSicher(p(sb))]);
  assert.equal(inserts.length, 1);
});

test('Anlage: legt eine Kollegin im selben Moment an (23505), wird nachgelesen statt verdoppelt', async () => {
  /** @type {any[]} */ const zeilen = [];
  const { sb } = sbMit(zeilen, { vorInsert: () => zeilen.push(...BLOCKER_TYPEN.map((t) => ({
    id: blockerLeistungsId(OWNER, STANDORT, t.code), code: t.code, business_id: STANDORT, is_internal: true, is_online_meeting: true }))) });
  assert.equal((await stelleBlockerLeistungenSicher(p(sb))).size, 3);
  assert.equal(zeilen.length, 3);
});

test('Anlage: Lesefehler legt nichts an; umgestellte Leistung wird wieder intern', async () => {
  const kaputt = sbMit([], { lesefehler: true });
  await assert.rejects(stelleBlockerLeistungenSicher(p(kaputt.sb)));
  assert.equal(kaputt.inserts.length, 0);
  const { sb, updates } = sbMit(BLOCKER_TYPEN.map((t, i) => ({ id: `s${i}`, code: t.code, business_id: STANDORT, is_internal: i !== 0, is_online_meeting: true })));
  await stelleBlockerLeistungenSicher(p(sb));
  assert.deepEqual(updates, ['s0']);
});

const gut = { code: 'INTERN_MEETING', titel: ' Teamrunde ', empId: OWNER, datum: '2026-10-23', von: '12:00', bis: '13:00', raumId: 'r1', notiz: '' };

test('Prüfung: nennt das betroffene Feld', () => {
  assert.equal(pruefeBlocker(gut), null);
  for (const [aenderung, feld] of /** @type {[object, string][]} */ ([
    [{ code: 'BLANKO_PD' }, 'typ'], [{ titel: '  ' }, 'titel'], [{ titel: 'x'.repeat(81) }, 'titel'], [{ empId: '' }, 'person'], [{ datum: '' }, 'datum'],
    [{ von: '' }, 'von'], [{ bis: '' }, 'bis'], [{ bis: '12:00' }, 'bis'], [{ bis: '11:00' }, 'bis'], [{ notiz: 'x'.repeat(501) }, 'notiz'],
  ])) assert.equal(pruefeBlocker({ ...gut, ...aenderung })?.feld, feld);
});

test('Felder: kein Patientenbezug; Raum nur beim Meeting', () => {
  const f = blockerFelder(gut, { serviceId: 's1' });
  assert.equal(f.customer_name, 'Teamrunde');
  assert.equal(f.room_id, 'r1');
  assert.ok(f.end_time && f.end_time > f.start_time);
  for (const k of ['customer_phone', 'customer_email', 'verordnung_id', 'rezeptart', 'hausbesuch']) assert.equal(k in f, false, k);
  for (const code of ['INTERN_FAHRT', 'INTERN_VERWALTUNG']) assert.equal(blockerFelder({ ...gut, code }, { serviceId: 's' }).room_id, null);
});

test('Fehlertexte: Überlappung und geschlossener Tag verständlich, nie roher Datenbanktext', () => {
  assert.match(blockerFehlerText({ code: '23P01', message: 'conflicting key value violates exclusion constraint "no_overlapping_bookings"' }), /schon einen Termin/);
  assert.match(blockerFehlerText({ message: 'TRAEGER_KEIN_BEHANDLER' }), /keinen Kalender/);
  assert.match(blockerFehlerText({ message: 'PRAXIS_NUR_LESEN' }), /Nur Lesen/);
  assert.match(blockerFehlerText({ code: 'PT409' }), /noch einmal speichern/);
});

test('Zeiten: nie über Mitternacht; heute die nächste halbe Stunde', () => {
  assert.equal(plusMinuten('09:30', 60), '10:30');
  assert.equal(plusMinuten('23:30', 60), '23:55');
  const jetzt = new Date(2026, 9, 23, 10, 15);
  assert.equal(vorgabeBeginn('2026-10-23', jetzt), '10:30');
  assert.equal(vorgabeBeginn('2026-10-24', jetzt), '09:00');
});

test('Kontextmenü: Blocker nur bearbeiten, kein Wahrgenommen, Nicht erschienen oder Absagen', () => {
  assert.deepEqual(eintraegeFuer(blocker()), [{ id: 'oeffnen', label: 'Eintrag bearbeiten' }]);
  assert.ok(eintraegeFuer(blocker({ services: { code: 'BLANKO_PD', is_internal: true } })).length > 1);
});

test('Kalenderblock: Titel ungedreht, als intern beschriftet, maskiert', () => {
  const esc = (/** @type {any} */ s) => String(s ?? '').replace(/</g, '&lt;');
  const html = blockInhalt(blocker({ customer_name: 'Team <Runde>' }), [], { escapeHtml: esc, kalender: true });
  assert.match(html, /Team &lt;Runde>/);
  assert.match(html, />Intern</);
});

test('Startseite: Blocker steht im Plan, zählt aber nicht als Patiententermin', () => {
  const patient = { id: 'p', user_id: OWNER, lead_id: 'l1', customer_name: 'Muster, Max', status: 'confirmed', start_time: '2026-10-23T14:00:00+02:00', end_time: '2026-10-23T14:30:00+02:00', services: { title: 'KG', code: 'X0501' } };
  const auf = buchungenFuerTagAufbereiten([blocker(), patient], { jetzt: new Date('2026-10-23T12:30:00+02:00'), teamMap: new Map([[OWNER, 'A']]) });
  assert.equal(auf.alle.length, 2);
  assert.equal(auf.gesamt, 1);
  assert.equal(auf.aktuell, null);
  assert.equal(auf.naechster?.id, 'p');
  assert.equal(auf.behandlerChips[0].count, 1);
});

test('Sondertag: Anrufliste ohne interne Einträge', async () => {
  const zeilen = [blocker(), { id: 'p', lead_id: 'l1', services: { code: 'X0501' } }];
  /** @type {any} */ const q = { select: () => q, eq: () => q, gte: () => q, lte: () => q, then: (/** @type {any} */ ok) => ok({ data: zeilen, error: null }) };
  const liste = /** @type {any[]} */ (await ladeBetroffene({ supabase: { from: () => q }, ownerId: OWNER, von: '2026-10-23' }));
  assert.deepEqual(liste.map((z) => z.id), ['p']);
});
