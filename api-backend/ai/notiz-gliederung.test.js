// Kürzen und Gliedern: Inhaltsprüfung und zusätzliche Maskierung (guvenlik S-111, 31.12.2026). Nur erfundene Personen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pruefeGliederung, saetze } from './notiz-gliederung.js';
import { klingtWie, koelner, ladeNotizPatient, notizEntitaeten } from './notiz-maske.js';
import { maskPII } from './pii-mask.js';
import { validateTaskPayload } from './ki-schema.js';

const DIKTAT = 'So, hallo zusammen. Wir haben heute Treppensteigen geübt, vier Stufen mit Rollator. Links kein Schmerz, rechts Schmerz bei 90 Grad Flexion. '
  + 'Er war danach etwas müde, aber gut gelaunt. Er möchte wieder allein in den Keller gehen. Nächstes Mal machen wir das Gleichgewicht.';
const p = (abschnitt, text, ...s) => ({ abschnitt, text, saetze: s });
const pruefe = (...punkte) => pruefeGliederung(DIKTAT, { punkte });
const gueltig = (punkt) => pruefe(p('Maßnahmen', 'Treppensteigen', 2), punkt)?.gut.length === 2;

test('Sätze: Abkürzungen und Zählungen trennen nicht', () => {
  assert.equal(saetze(DIKTAT).length, 6);
  assert.equal(saetze('Übungen z. B. Brücke in der 3. Einheit. Danach Pause').length, 2);
});

test('Weglassen ist erlaubt, Reihenfolge und Wortlaut bleiben', () => {
  assert.ok(gueltig(p('Maßnahmen', 'Treppensteigen geübt, vier Stufen mit Rollator', 2)));
  assert.ok(gueltig(p('Ziel', 'wieder allein in den Keller gehen', 5)));
  assert.ok(gueltig(p('Reaktion', 'danach müde', 4)));
  assert.ok(gueltig(p('Beschwerden und Einschränkungen', 'rechts Schmerz bei 90 Grad Flexion', 3)));
  assert.ok(gueltig(p('Beschwerden und Einschränkungen', 'Links kein Schmerz', 3)));
});

test('Erfundenes, Vertauschtes und Verkürztes mit anderem Sinn fällt weg', () => {
  for (const punkt of [
    p('Beschwerden und Einschränkungen', 'Schmerz', 3),                       // ohne Seite und Verneinung
    p('Beschwerden und Einschränkungen', 'links Schmerz', 3),                 // Verneinung verloren
    p('Beschwerden und Einschränkungen', 'rechts kein Schmerz', 3),           // Seite vertauscht
    p('Beschwerden und Einschränkungen', 'rechts Schmerz bei 80 Grad Flexion', 3),
    p('Beschwerden und Einschränkungen', 'rechts Schmerz bei 90 Grad Extension', 3),
    p('Beschwerden und Einschränkungen', 'rechts Schmerz bei Flexion', 3),    // Zahl verloren
    p('Maßnahmen', 'Stufen mit Rollator', 2),                                 // „vier“ verloren
    p('Maßnahmen', 'Treppensteigen und Krankengymnastik', 2),                 // erfunden
    p('Maßnahmen', 'Rollator Treppensteigen vier Stufen', 2),                 // umgestellt
    p('Maßnahmen', 'Gleichgewicht', 2),                                       // falscher Satz
    p('Ziel', 'Gleichgewicht', 6),                                            // kein Ziel genannt
    p('Diagnose', 'Schmerz', 3), p('Maßnahmen', 'Treppensteigen', 9), p('Maßnahmen', 'Treppensteigen')
  ]) assert.equal(gueltig(punkt), false, JSON.stringify(punkt));
});

test('Fehlende kritische Angaben werden genannt; ohne gültigen Punkt keine Antwort; fremde Form verworfen', () => {
  const r = pruefe(p('Maßnahmen', 'Treppensteigen geübt, vier Stufen mit Rollator', 2), p('Beschwerden und Einschränkungen', 'Links kein Schmerz', 3));
  assert.ok(r?.fehlt.some((s) => s.includes('90 Grad')));
  assert.ok(!r?.fehlt.some((s) => s.includes('Rollator')));
  assert.equal(pruefe(p('Maßnahmen', 'Massage', 2)), null);
  for (const a of [null, [], {}, { punkte: [] }, { punkte: [p('Maßnahmen', 'Treppensteigen', 2)], text: 'x' }, { punkte: [{ ...p('Maßnahmen', 'Treppensteigen', 2), quelle: 1 }] }]) assert.equal(pruefeGliederung(DIKTAT, a), null);
});

test('Platzhalter: nur unverändert und aus dem genannten Satz', () => {
  const ph = `⟦NAME_${'a'.repeat(32)}_1⟧`, text = `Übung mit ${ph} an der Treppe gemacht.`;
  assert.ok(pruefeGliederung(text, { punkte: [p('Maßnahmen', `Übung mit ${ph} an der Treppe`, 1)] }));
  assert.ok(pruefeGliederung(text, { punkte: [p('Maßnahmen', 'Übung an der Treppe', 1)] }));
  assert.equal(pruefeGliederung(text, { punkte: [p('Maßnahmen', `Übung mit ${ph.replace('_1⟧', '_2⟧')}`, 1)] }), null);
});

const PATIENT = { first_name: 'Gerda', last_name: 'Schmidtbauer', rufname: null, title: 'Gerda Schmidtbauer', street: 'Lindenstraße 12', city: 'Troisdorf', phone: '02241 998877', geburtsdatum: '1948-03-07', versichertennummer: 'M123456785' };
const maske = (text, patient = PATIENT) => maskPII(text, { entities: notizEntitaeten(text, patient), mandantNamen: ['Gerda', 'Schmidtbauer', 'Gerda Schmidtbauer'], ignoreProtected: true, maskDiagnoseUndKasse: true }).masked;

test('Maske: verhörter Patient, Angehörige, Orte, Nummern und Arbeitgeber gehen nicht hinaus', () => {
  for (const [text, ...geheim] of [
    ['Schmidt bauer hat heute gut mitgemacht', 'Schmidt', 'bauer'],
    ['Die Schmitbauer konnte vier Stufen gehen', 'Schmitbauer'],
    ['Gerta war müde', 'Gerta'],
    ['Ihre Tochter Sabine hat geholfen', 'Sabine'],
    ['Der Mann heißt Karlheinz und kocht', 'Karlheinz'],
    ['Sie wohnt jetzt in Eitorf bei der Schwester', 'Eitorf'],
    ['Sie kommt aus Troisdorff mit dem Bus', 'Troisdorff'],
    ['Geboren am siebten März achtundvierzig', 'März', 'achtundvierzig'],
    ['Telefon null zwei zwei vier eins neun neun acht', 'zwei', 'neun'],
    ['Wohnt Lindenstraße zwölf im zweiten Stock', 'Lindenstraße', 'zwölf'],
    ['Er arbeitet bei der Stadtbäckerei Klum als Fahrer', 'Klum', 'Fahrer'],
    ['Geburtstag 07.03.1948 gefeiert', '1948']
  ]) { const m = maske(text); for (const g of geheim) assert.ok(!m.includes(g), `${text} → ${m}`); }
});

test('Maske: Behandlungswörter bleiben lesbar', () => {
  for (const text of [
    'Lymphdrainage in Rückenlage nach Bobath, danach Treppe mit Handlauf',
    'Manuelle Therapie der Schulter rechts, Extension 10 Grad, keine Schmerzen',
    'Dysarthrie unverändert, Schlucken von Wasser ohne Husten',
    'Fuß links trocken, Nagel am Großzeh abgetragen, Spange sitzt gut',
    'Zwanzig Minuten Gangtraining mit Rollator, drei mal zehn Kniebeugen',
    'Kompressionsbandage angelegt, Patient hat gut vertragen'
  ]) assert.equal(maske(text), text);
});

test('Kölner Phonetik und Ähnlichkeit', () => {
  assert.equal(koelner('Meier'), koelner('Mayr'));
  assert.ok(klingtWie('Schmitbauer', 'Schmidtbauer'));
  assert.ok(!klingtWie('Schmerz', 'Schmitz'));
  assert.ok(!klingtWie('Extension', 'Extension1'));
});

const T = '22222222-2222-4222-8222-222222222222', LEAD = '44444444-4444-4444-8444-444444444444', TERMIN = '55555555-5555-4555-8555-555555555555';
const sb = (tab, abfragen = []) => ({ from: (name) => { const f = {}; const q = { select: () => q, eq: (k, v) => { f[k] = v; return q; }, maybeSingle: async () => { abfragen.push([name, f]); return { data: (tab[name] || []).find((z) => Object.entries(f).every(([k, v]) => z[k] === v)) || null, error: null }; } }; return q; } });

test('Patient: nur eigener Mandant, über Akte oder Termin, Mitarbeitende nur mit Recht „Notizen“', async () => {
  const tab = { leads: [{ id: LEAD, owner_id: T, business_id: 'b1', first_name: 'Gerda' }], bookings: [{ id: TERMIN, owner_id: T, lead_id: LEAD }] };
  const inhaber = { userId: T, tenantId: T, role: 'owner' }, ma = { userId: LEAD, tenantId: T, role: 'employee' };
  assert.equal((await ladeNotizPatient(sb(tab), inhaber, LEAD)).first_name, 'Gerda');
  assert.equal((await ladeNotizPatient(sb(tab), inhaber, TERMIN)).first_name, 'Gerda');
  await assert.rejects(ladeNotizPatient(sb(tab), { userId: LEAD, tenantId: LEAD, role: 'owner' }, LEAD), { code: 'KI_SCHEMA' });
  await assert.rejects(ladeNotizPatient(sb(tab), inhaber, 'x'), { code: 'KI_SCHEMA' });
  const rpc = (ja) => async () => ({ data: [{ module: 'notes', has_access: ja }], error: null });
  await assert.rejects(ladeNotizPatient(sb(tab), ma, LEAD, { token: 't', rpc: rpc(false) }), { status: 403 });
  assert.ok(await ladeNotizPatient(sb(tab), ma, LEAD, { token: 't', rpc: rpc(true) }));
});

test('Schema: Gliedern nur mit Kennung, Korrektur nur ohne', () => {
  const o = { mode: 'direkt', allowFreeText: true };
  validateTaskPayload('notiz-korrektur', { text: 'x', modus: 'gliedern', bezug_id: LEAD }, o);
  for (const falsch of [{ text: 'x', modus: 'gliedern' }, { text: 'x', bezug_id: LEAD }, { text: 'x', modus: 'frei', bezug_id: LEAD }]) assert.throws(() => validateTaskPayload('notiz-korrektur', falsch, o));
});
