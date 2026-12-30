import { test } from 'node:test';
import assert from 'node:assert/strict';

import { validateRezept } from '../ai/validators/validate.js';
import {
  heilmittelPositionAufloesen,
  ersatzBereichLaden,
  ergoSperreBeimSpeichern,
  kostentraegerIkAufloesen,
  kartenIkNormalisieren,
  artFelderAusRezept,
  entlassFelderAusRezept,
  rezeptartWechselPruefen,
  bgFelderAusRezept,
  bgAenderungGesperrt,
  bgFehltFuerRechnung,
  nichtGkvAbrechenbarMeldung,
  hatGesetzlicheZuzahlung,
  ermittleGueltigBis,
  behandlungsbeginnFuerPatch,
  entwurfStand,
  pruefungNachArt,
} from './rezept-felder.js';

test('behandlungsbeginnFuerPatch: leeres Feld löscht den Altsystem-Beginn nicht (H2)', () => {
  const alt = { hinweise: 'Aus Altsystem übernommen am 02.01.2027.' };
  assert.deepEqual(behandlungsbeginnFuerPatch({ behandlungsbeginn: null }, alt), {});
  assert.deepEqual(behandlungsbeginnFuerPatch({ behandlungsbeginn: '2026-12-15' }, alt), { behandlungsbeginn: '2026-12-15' });
  assert.deepEqual(behandlungsbeginnFuerPatch({}, { hinweise: null }), { behandlungsbeginn: null });
});

// ── kartenIkNormalisieren ───────────────────────────────────────────────────

test('kartenIkNormalisieren: Leerzeichen entfernen, 9 Ziffern prüfen', () => {
  assert.equal(kartenIkNormalisieren('108 310 400'), '108310400');
  assert.equal(kartenIkNormalisieren('12345'), null);
  assert.equal(kartenIkNormalisieren(null), null);
  assert.equal(kartenIkNormalisieren(undefined), null);
  assert.equal(kartenIkNormalisieren('abc'), null);
});

// ── heilmittelPositionAufloesen ─────────────────────────────────────────────

test('explizite Template-Positionsnummer wird aufgelöst', () => {
  assert.equal(heilmittelPositionAufloesen({ heilmittel_position: 'X0501' }), '20501');
});

test('schon aufgelöste Positionsnummer bleibt stehen', () => {
  assert.equal(heilmittelPositionAufloesen({ heilmittel_position: '20501' }), '20501');
});

test('unbekanntes Format wird nicht verworfen — der Therapeut hat etwas eingetragen', () => {
  assert.equal(heilmittelPositionAufloesen({ heilmittel_position: 'was auch immer' }), 'was auch immer');
});

test('ohne explizite Angabe wird aus dem Heilmittel-Kurzcode geraten', () => {
  assert.equal(heilmittelPositionAufloesen({ heilmittel: 'KG' }), '20501');
});

test('kein Heilmittel und keine Position -> null, nicht geraten', () => {
  assert.equal(heilmittelPositionAufloesen({}), null);
  assert.equal(heilmittelPositionAufloesen(/** @type {Parameters<typeof heilmittelPositionAufloesen>[0]} */ (/** @type {unknown} */ (undefined))), null);
});

test('Podologie-Backend nutzt 78xxx und lehnt fremde oder mehrdeutige Positionen ab', () => {
  assert.equal(heilmittelPositionAufloesen({therapiebereich:'podo',heilmittel:'Hornhautabtragung'}),'78010');
  assert.equal(heilmittelPositionAufloesen({therapiebereich:'podologie',heilmittel:'Podologische Behandlung (groß)'}),'78020');
  assert.equal(heilmittelPositionAufloesen({therapie_bereich:'podo',heilmittel:'Podologische Komplexbehandlung'}),null);
  assert.equal(heilmittelPositionAufloesen({therapiebereich:'podo',heilmittel_position:'20501'}),null);
  assert.equal(heilmittelPositionAufloesen({therapiebereich:'podo',heilmittel_position:'78020',heilmittel:'Hornhautabtragung'}),'78020');
});

test('explizite Position gewinnt gegen den Rate-Zweig', () => {
  assert.equal(heilmittelPositionAufloesen({ heilmittel_position: 'X1201', heilmittel: 'KG' }), '21201');
});

// ── kostentraegerIkAufloesen ────────────────────────────────────────────────

/**
 * @typedef {{
 *   name?: string,
 *   ik: string,
 *   abrechnender_kt_ik?: string | null,
 *   active?: boolean,
 *   datensatz_status?: string,
 *   payer_type?: string,
 *   valid_to?: string,
 *   valid_from?: string,
 * }} StubKkRow
 *
 * @typedef {{
 *   ilike: string | null,
 *   in: string[] | null,
 *   active: boolean | null,
 *   eqIk: string | null,
 *   echt: boolean,
 *   gkv: boolean,
 *   heute: string | null,
 *   heuteVon: string | null,
 * }} StubAbfrage
 */

/**
 * Minimaler Supabase-Stub für die zwei Abfragen, die kostentraegerIkAufloesen benutzt:
 * `select().ilike('name').eq('active')` (Namenssuche) und `select().in('ik').eq('active')`
 * (Verweis-Endpunkte). Wie beim echten Client ist der Builder selbst awaitbar.
 * Zeilen: `{ name, ik, abrechnender_kt_ik?, active? }` — `active` fehlt = aktiv.
 * `optionen.fehler`: jede Abfrage liefert dann `error` statt Daten.
 * @param {StubKkRow[]} [kkRows]
 * @param {{ fehler?: boolean }} [optionen]
 * @returns {Parameters<typeof kostentraegerIkAufloesen>[0]}
 */
function makeSupabaseStub(kkRows = [], optionen = {}) {
  /** @type {StubAbfrage} */
  let abfrage;
  function filterZeilen() {
    assert.equal(abfrage.active, true, 'jede Abfrage muss auf aktive Sätze einschränken');
    assert.equal(abfrage.echt, true, 'nur datensatz_status = echt');
    assert.equal(abfrage.gkv, true, 'nur payer_type = gkv');
    assert.ok(abfrage.heuteVon, 'valid_from-Filter fehlt');
    assert.ok(abfrage.heute, 'abgelaufene Sätze (valid_to < heute) müssen ausgeschlossen werden');
    const heute = abfrage.heute;
    const heuteVon = abfrage.heuteVon;
    let zeilen = kkRows.filter(r => r.active !== false
      && (r.datensatz_status ?? 'echt') === 'echt'
      && (r.payer_type ?? 'gkv') === 'gkv'
      && (!r.valid_to || r.valid_to >= heute)
      && (!r.valid_from || r.valid_from <= heuteVon));
    if (abfrage.eqIk !== null) {
      const eqIk = abfrage.eqIk;
      zeilen = zeilen.filter(r => r.ik === eqIk);
    }
    if (abfrage.ilike !== null) {
      const ilike = abfrage.ilike;
      zeilen = zeilen.filter(r => (r.name || '').toLowerCase().includes(ilike));
    }
    if (abfrage.in) {
      const inListe = abfrage.in;
      zeilen = zeilen.filter(r => inListe.includes(r.ik));
    }
    return zeilen.map(r => ({ ik: r.ik, abrechnender_kt_ik: r.abrechnender_kt_ik ?? null }));
  }

  const api = {
    /** @param {string} table */
    from(table) {
      assert.equal(table, 'kostentraeger');
      abfrage = { ilike: null, in: null, active: null, eqIk: null, echt: false, gkv: false, heute: null, heuteVon: null };
      return api;
    },
    select() { return api; },
    /** @param {string} _col @param {unknown} val */
    ilike(_col, val) { abfrage.ilike = String(val).replace(/%/g, '').toLowerCase(); return api; },
    /** @param {string} col @param {string[]} liste */
    in(col, liste) { assert.equal(col, 'ik'); abfrage.in = liste; return api; },
    /** @param {string} col @param {string | boolean} val */
    eq(col, val) {
      if (col === 'active' && typeof val === 'boolean') {
        assert.equal(val, true);
        abfrage.active = val;
      } else if (col === 'ik' && typeof val === 'string') {
        abfrage.eqIk = val;
      } else if (col === 'datensatz_status') {
        abfrage.echt = val === 'echt';
      } else if (col === 'payer_type') {
        abfrage.gkv = val === 'gkv';
      }
      return api;
    },
    /** @param {string} filter */
    or(filter) {
      const m = /^valid_to\.is\.null,valid_to\.gte\.(\d{4}-\d{2}-\d{2})$/.exec(filter);
      const v = /^valid_from\.is\.null,valid_from\.lte\.(\d{4}-\d{2}-\d{2})$/.exec(filter);
      assert.ok(m || v, `unerwarteter or()-Filter: ${filter}`);
      if (m) abfrage.heute = m[1]; else if (v) abfrage.heuteVon = v[1];
      return api;
    },
    maybeSingle() {
      if (optionen.fehler) return Promise.resolve({ data: null, error: new Error('db down') });
      const zeilen = filterZeilen();
      return Promise.resolve({ data: zeilen[0] || null, error: null });
    },
    /** @param {(res: { data: unknown, error: Error | null }) => unknown} resolve */
    then(resolve) {
      if (optionen.fehler) return resolve({ data: null, error: new Error('db down') });
      const zeilen = filterZeilen();
      return resolve({ data: zeilen, error: null });
    },
  };
  return /** @type {Parameters<typeof kostentraegerIkAufloesen>[0]} */ (/** @type {unknown} */ (api));
}

test('patient.kostentraeger_ik wird ignoriert — stattdessen Namenssuche oder null', async () => {
  const supabase = makeSupabaseStub([{ name: 'AOK Rheinland/Hamburg', ik: '104212505' }]);
  // kostentraeger_ik gegeben, aber kein krankenkasse_ik: kostentraeger_ik wird ignoriert, Kassenname aufgelöst
  const ik1 = await kostentraegerIkAufloesen(supabase, /** @type {Parameters<typeof kostentraegerIkAufloesen>[1]} */ ({ kostentraeger_ik: '999999999', krankenkasse: 'AOK Rheinland/Hamburg' }));
  assert.equal(ik1, '104212505');

  // Nur kostentraeger_ik ohne Kassenname und ohne krankenkasse_ik -> null
  const ik2 = await kostentraegerIkAufloesen(supabase, /** @type {Parameters<typeof kostentraegerIkAufloesen>[1]} */ ({ kostentraeger_ik: '999999999' }));
  assert.equal(ik2, null);
});

test('krankenkasse_ik gegeben: sucht mit ik = Karten-IK und liefert abrechnender_kt_ik (Ersatzkasse-Fall: Karte != Kostenträger)', async () => {
  const supabase = makeSupabaseStub([
    { name: 'Techniker Krankenkasse', ik: '101575519', abrechnender_kt_ik: '104212505' },
    { name: 'Techniker Krankenkasse (Zentrale)', ik: '104212505' },
  ]);
  const ik = await kostentraegerIkAufloesen(supabase, /** @type {Parameters<typeof kostentraegerIkAufloesen>[1]} */ ({
    krankenkasse_ik: '101575519',
    kostentraeger_ik: '111111111', // wird ignoriert
    krankenkasse: 'Techniker Krankenkasse',
  }));
  assert.equal(ik, '104212505');
  assert.notEqual(ik, '101575519');
});

test('krankenkasse_ik gegeben: Verweiskette wird bis zum Endpunkt verfolgt', async () => {
  const supabase = makeSupabaseStub([
    { name: 'BIG direkt gesund (vorm. BKK Victoria D.A.S.)', ik: '109531476', abrechnender_kt_ik: '104229606' },
    { name: 'BIG Zwischenstelle', ik: '104229606', abrechnender_kt_ik: '103501080' },
    { name: 'BIG direkt gesund (Haupt IK)', ik: '103501080' },
  ]);
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse_ik: '109531476' });
  assert.equal(ik, '103501080');
});

test('Karten-IK nicht in kostentraeger -> null (kein Rückfall auf Namenssuche)', async () => {
  const supabase = makeSupabaseStub([
    { name: 'AOK Bayern', ik: '108310400' },
  ]);
  const ik = await kostentraegerIkAufloesen(supabase, {
    krankenkasse_ik: '109999999',
    krankenkasse: 'AOK Bayern',
  });
  assert.equal(ik, null);
});

test('ungültige Karten-IK ("12345", "abc") wird zu null normalisiert -> fällt auf Namenssuche zurück', async () => {
  const supabase = makeSupabaseStub([
    { name: 'AOK Rheinland/Hamburg', ik: '104212505' },
  ]);
  const ik1 = await kostentraegerIkAufloesen(supabase, {
    krankenkasse_ik: '12345',
    krankenkasse: 'AOK Rheinland/Hamburg',
  });
  assert.equal(ik1, '104212505');

  const ik2 = await kostentraegerIkAufloesen(supabase, {
    krankenkasse_ik: 'abc',
    krankenkasse: 'AOK Rheinland/Hamburg',
  });
  assert.equal(ik2, '104212505');
});

test('ohne IK wird über den Kassennamen gesucht', async () => {
  const supabase = makeSupabaseStub([{ name: 'AOK Rheinland/Hamburg', ik: '104212505' }]);
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse: 'AOK Rheinland/Hamburg' });
  assert.equal(ik, '104212505');
});

test('weder IK noch Kassenname -> null, keine Suche', async () => {
  const supabase = makeSupabaseStub([{ name: 'AOK', ik: '999999999' }]);
  const ik = await kostentraegerIkAufloesen(supabase, {});
  assert.equal(ik, null);
});

test('kein Treffer -> null', async () => {
  const supabase = makeSupabaseStub([{ name: 'AOK', ik: '999999999' }]);
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse: 'Unbekannte Kasse' });
  assert.equal(ik, null);
});

test('Kassenname nur aus Leerzeichen -> null, keine Suche', async () => {
  const supabase = makeSupabaseStub([{ name: 'AOK', ik: '999999999' }]);
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse: '   ' });
  assert.equal(ik, null);
});

// ── Ops #301: eindeutig oder gar nicht ──────────────────────────────────────
// Die Beispiele sind echte Fälle aus der Kostenträgerdatei Q3/2026 (IKs
// unverändert), die Namen vereinfacht.

test('mehrere Treffer, die auf VERSCHIEDENE Kostenträger führen -> null (AOK NordWest: zwei Regionen)', async () => {
  const supabase = makeSupabaseStub([
    { name: 'AOK NORDWEST (Region Schleswig-Holstein)', ik: '101317004' },
    { name: 'AOK NORDWEST (Region Westfalen-Lippe)', ik: '103411401' },
  ]);
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse: 'AOK NordWest' });
  assert.equal(ik, null);
});

test('mehrere Treffer, die alle auf EINEN Kostenträger führen -> dessen IK (Mobil)', async () => {
  const supabase = makeSupabaseStub([
    { name: 'Mobil Krankenkasse', ik: '101520078' },
    { name: 'Mobil Krankenkasse', ik: '102120076', abrechnender_kt_ik: '101520078' },
    { name: 'Mobil Krankenkasse Ost', ik: '102192471', abrechnender_kt_ik: '101520078' },
  ]);
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse: 'Mobil Krankenkasse' });
  assert.equal(ik, '101520078');
});

test('trifft die Suche nur Filialen, wird der Kostenträger geliefert, nicht die Filiale', async () => {
  const supabase = makeSupabaseStub([
    { name: 'Filiale Nord', ik: '111111111', abrechnender_kt_ik: '999999999' },
    { name: 'Filiale Süd', ik: '222222222', abrechnender_kt_ik: '999999999' },
    { name: 'Hauptverwaltung', ik: '999999999' },
  ]);
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse: 'Filiale' });
  assert.equal(ik, '999999999');
});

test('Verweiskette wird bis zum Kostenträger verfolgt (BIG direkt gesund)', async () => {
  const supabase = makeSupabaseStub([
    { name: 'BIG direkt gesund (vorm. BKK Victoria D.A.S.)', ik: '109531476', abrechnender_kt_ik: '104229606' },
    { name: 'BIG Zwischenstelle', ik: '104229606', abrechnender_kt_ik: '103501080' },
    { name: 'BIG direkt gesund (Haupt IK)', ik: '103501080' },
  ]);
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse: 'vorm. BKK Victoria' });
  assert.equal(ik, '103501080');
});

test('Verweisschleife -> null statt Endlosschleife', async () => {
  const supabase = makeSupabaseStub([
    { name: 'Kreiskasse', ik: '111111111', abrechnender_kt_ik: '222222222' },
    { name: 'Andere Stelle', ik: '222222222', abrechnender_kt_ik: '111111111' },
  ]);
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse: 'Kreiskasse' });
  assert.equal(ik, null);
});

test('Verweisziel nicht (mehr) aktiv -> null', async () => {
  const supabase = makeSupabaseStub([
    { name: 'Filiale Nord', ik: '111111111', abrechnender_kt_ik: '999999999' },
    { name: 'Hauptverwaltung', ik: '999999999', active: false },
  ]);
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse: 'Filiale' });
  assert.equal(ik, null);
});

test('Verweisziel fehlt in kostentraeger -> null', async () => {
  const supabase = makeSupabaseStub([{ name: 'Filiale Nord', ik: '111111111', abrechnender_kt_ik: '999999999' }]);
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse: 'Filiale' });
  assert.equal(ik, null);
});

test('Datenbankfehler -> null, kein Wurf', async () => {
  const supabase = makeSupabaseStub([{ name: 'AOK', ik: '999999999' }], { fehler: true });
  const ik = await kostentraegerIkAufloesen(supabase, { krankenkasse: 'AOK' });
  assert.equal(ik, null);
});

test('Sätze, die die View kostentraeger_auswahl nicht anbietet, werden nie aufgelöst (abgelaufen, privat, Testsatz)', async () => {
  const supabase = makeSupabaseStub([
    { name: 'Alt', ik: '101111111', valid_to: '2020-01-01' },
    { name: 'Privat', ik: '102222222', payer_type: 'pkv' },
    { name: 'Test', ik: '103333333', datensatz_status: 'test' },
    { name: 'Gueltig', ik: '104444444', valid_to: '2999-12-31' },
  ]);
  assert.equal(await kostentraegerIkAufloesen(supabase, { krankenkasse_ik: '101111111' }), null);
  assert.equal(await kostentraegerIkAufloesen(supabase, { krankenkasse_ik: '102222222' }), null);
  assert.equal(await kostentraegerIkAufloesen(supabase, { krankenkasse_ik: '103333333' }), null);
  assert.equal(await kostentraegerIkAufloesen(supabase, { krankenkasse_ik: '104444444' }), '104444444');
  // auch die Namenssuche und der Verweis-Sprung unterliegen denselben Filtern
  assert.equal(await kostentraegerIkAufloesen(supabase, { krankenkasse: 'Alt' }), null);
  const verweis = makeSupabaseStub([
    { name: 'Karte', ik: '105555555', abrechnender_kt_ik: '101111111' },
    { name: 'Ziel abgelaufen', ik: '101111111', valid_to: '2020-01-01' },
  ]);
  assert.equal(await kostentraegerIkAufloesen(verweis, { krankenkasse_ik: '105555555' }), null);
});

test('valid_from in der Zukunft: Satz wird nicht aufgelöst; valid_from in der Vergangenheit/leer schon', async () => {
  const stub = makeSupabaseStub([
    { name: 'Zukunft', ik: '101111111', valid_from: '2999-01-01' },
    { name: 'Vergangen', ik: '102222222', valid_from: '2020-01-01' },
    { name: 'Ohne', ik: '103333333' },
  ]);
  assert.equal(await kostentraegerIkAufloesen(stub, { krankenkasse_ik: '101111111' }), null);
  assert.equal(await kostentraegerIkAufloesen(stub, { krankenkasse_ik: '102222222' }), '102222222');
  assert.equal(await kostentraegerIkAufloesen(stub, { krankenkasse_ik: '103333333' }), '103333333');
});

// ── Stichtag (O-139): dieselbe Tageslogik wie ladeAnnahmestelle ───────────────

test('kostentraegerIkAufloesen: expliziter Stichtag steuert valid_from/valid_to (30.09. alt, 01.10. neu)', async () => {
  const zeilen = [
    { name: 'Alt-Kasse', ik: '111111111', valid_to: '2026-09-30' },
    { name: 'Neu-Kasse', ik: '222222222', valid_from: '2026-10-01' },
  ];
  const patAlt = { krankenkasse_ik: '111111111' };
  const patNeu = { krankenkasse_ik: '222222222' };
  assert.equal(await kostentraegerIkAufloesen(makeSupabaseStub(zeilen), patAlt, { stichtag: '2026-09-30' }), '111111111');
  assert.equal(await kostentraegerIkAufloesen(makeSupabaseStub(zeilen), patAlt, { stichtag: '2026-10-01' }), null);
  assert.equal(await kostentraegerIkAufloesen(makeSupabaseStub(zeilen), patNeu, { stichtag: '2026-09-30' }), null);
  assert.equal(await kostentraegerIkAufloesen(makeSupabaseStub(zeilen), patNeu, { stichtag: '2026-10-01' }), '222222222');
});

test('kostentraegerIkAufloesen: kaputter Stichtag -> null (kein Raten)', async () => {
  const supabase = makeSupabaseStub([{ name: 'X', ik: '111111111' }]);
  assert.equal(await kostentraegerIkAufloesen(supabase, { krankenkasse_ik: '111111111' }, { stichtag: '2026-13-40' }), null);
});

// ── artFelderAusRezept (KHS M2.1, PE-006 A) ─────────────────────────────────

test('artFelderAusRezept: Neuanlage ohne Wert schreibt ausdrücklich kassen', () => {
  assert.deepEqual(artFelderAusRezept({}, { neu: true }), { rezeptart: 'kassen' });
});

test('artFelderAusRezept: Ändern ohne Wert lässt rezeptart unberührt', () => {
  assert.deepEqual(artFelderAusRezept({}, { neu: false }), {});
});

test('artFelderAusRezept: gkv/pkv werden gemappt, bg bleibt', () => {
  assert.equal(artFelderAusRezept({ rezeptart: 'gkv' }, { neu: true }).rezeptart, 'kassen');
  assert.equal(artFelderAusRezept({ rezeptart: 'pkv' }, { neu: false }).rezeptart, 'privat');
  assert.equal(artFelderAusRezept({ rezeptart: 'bg' }, { neu: false }).rezeptart, 'bg');
});

test('artFelderAusRezept: unbekannter Wert wirft (nie still zu kassen raten)', () => {
  assert.throws(() => artFelderAusRezept({ rezeptart: 'xyz' }, { neu: true }), /rezeptart/);
});

test('artFelderAusRezept: behandlungsanlass/nagel nur wenn der Schlüssel mitkommt', () => {
  assert.deepEqual(artFelderAusRezept({ behandlungsanlass: '  Nagelspange ', nagel: '' }, { neu: false }),
    { behandlungsanlass: 'Nagelspange', nagel: null });
  assert.deepEqual(artFelderAusRezept({ behandlungsanlass: null }, { neu: false }), { behandlungsanlass: null });
  assert.deepEqual(artFelderAusRezept(/** @type {Parameters<typeof artFelderAusRezept>[0]} */ ({ wagner_grad: 'W1' }), { neu: false }), {}, 'wagner_grad wird nie geschrieben');
});

// ── rezeptartWechselPruefen ─────────────────────────────────────────────────

test('Wechsel: gleiche Art ist immer erlaubt (auch mit Rechnung)', () => {
  const r = rezeptartWechselPruefen({ bestehend: null, neu: 'kassen', hatFestgeschriebeneRechnung: true });
  assert.equal(r.ok, true);
  assert.equal(r.statusZuruecksetzen, false);
});

test('Wechsel: mit festgeschriebener Rechnung 409 + Hinweis Storno', () => {
  const r = rezeptartWechselPruefen({ bestehend: 'privat', neu: 'kassen', hatFestgeschriebeneRechnung: true });
  assert.equal(r.ok, false);
  assert.equal(r.status, 409);
  assert.match(r.error, /Rechnung/);
});

test('Wechsel weg von Kasse setzt „bereit“ zurück, Wechsel zu Kasse nicht', () => {
  const r1 = rezeptartWechselPruefen({ bestehend: null, neu: 'privat', hatFestgeschriebeneRechnung: false });
  if (!r1.ok) assert.fail();
  assert.equal(r1.statusZuruecksetzen, true);
  const r2 = rezeptartWechselPruefen({ bestehend: 'privat', neu: 'kassen', hatFestgeschriebeneRechnung: false });
  if (!r2.ok) assert.fail();
  assert.equal(r2.statusZuruecksetzen, false);
});

test('Wechsel: NULL zählt als Kasse (Altzeilen), neu undefined = kein Wechsel', () => {
  assert.equal(rezeptartWechselPruefen({ bestehend: null, neu: undefined, hatFestgeschriebeneRechnung: true }).ok, true);
  assert.equal(rezeptartWechselPruefen({ bestehend: null, neu: 'kassen', hatFestgeschriebeneRechnung: true }).ok, true);
});

// ── BG-Angaben (KHS M2.2, PE-006 B) ─────────────────────────────────────────

const BG = {
  traeger_name: ' BG Holz und Metall ', traeger_anschrift: 'Musterstr. 1\n12345 Musterstadt',
  unfalltag: '2026-09-15', aktenzeichen: ' AZ 123/26 ',
  kostenzusage_datum: '2026-09-20', kostenzusage_zeichen: 'KZ-77', einverstaendnis_am: '2026-09-21',
  einverstaendnis_version: ' bg-einverstaendnis-v1-2026-10-05 ',
};

test('bgFelderAusRezept: bei BG werden die acht Spalten geschrieben, Text getrimmt', () => {
  const c = bgFelderAusRezept({ bg: BG }, { art: 'bg', explicitArt: true });
  assert.deepEqual(c, {
    bg_traeger_name: 'BG Holz und Metall', bg_traeger_anschrift: 'Musterstr. 1\n12345 Musterstadt',
    bg_unfalltag: '2026-09-15', bg_aktenzeichen: 'AZ 123/26',
    bg_kostenzusage_datum: '2026-09-20', bg_kostenzusage_zeichen: 'KZ-77', bg_einverstaendnis_am: '2026-09-21',
    bg_einverstaendnis_version: 'bg-einverstaendnis-v1-2026-10-05',
  });
});

test('bgFelderAusRezept: leere Felder werden null, kein Format wird erfunden', () => {
  const c = bgFelderAusRezept({ bg: { traeger_name: 'BG', unfalltag: '', aktenzeichen: '   ' } }, { art: 'bg' });
  assert.equal(c.bg_unfalltag, null);
  assert.equal(c.bg_aktenzeichen, null);
  assert.equal(c.bg_traeger_name, 'BG');
});

test('bgFelderAusRezept: ohne bg-Objekt bleibt bei BG alles unberührt', () => {
  assert.deepEqual(bgFelderAusRezept({}, { art: 'bg' }), {});
});

test('bgFelderAusRezept: ausdrücklicher Wechsel weg von BG leert alle acht Spalten', () => {
  const c = bgFelderAusRezept({ bg: BG }, { art: 'privat', explicitArt: true });
  assert.equal(Object.keys(c).length, 8);
  assert.ok(Object.values(c).every(v => v === null));
});

test('bgFelderAusRezept: andere Art ohne ausdrücklichen Wechsel schreibt nichts', () => {
  assert.deepEqual(bgFelderAusRezept({ bg: BG }, { art: 'kassen', explicitArt: false }), {});
});

test('bgFelderAusRezept: ungültiges Datum, Zukunft und Überlänge werfen', () => {
  assert.throws(() => bgFelderAusRezept({ bg: { unfalltag: '15.09.2026' } }, { art: 'bg' }), /unfalltag/);
  assert.throws(() => bgFelderAusRezept({ bg: { unfalltag: '2026-02-30' } }, { art: 'bg' }), /unfalltag/);
  assert.throws(() => bgFelderAusRezept({ bg: { unfalltag: '2999-01-01' } }, { art: 'bg' }), /Zukunft/);
  assert.throws(() => bgFelderAusRezept({ bg: { aktenzeichen: 'x'.repeat(81) } }, { art: 'bg' }), /aktenzeichen/);
  assert.throws(() => bgFelderAusRezept({ bg: { traeger_name: 'x'.repeat(201) } }, { art: 'bg' }), /traeger_name/);
});

test('bgAenderungGesperrt: gleiche Werte (auch null/leer) sperren nicht, geänderte schon', () => {
  const alt = { bg_traeger_name: 'BG', bg_unfalltag: '2026-09-15', bg_aktenzeichen: null };
  assert.equal(bgAenderungGesperrt(alt, { bg_traeger_name: 'BG', bg_aktenzeichen: null }), false);
  assert.equal(bgAenderungGesperrt(alt, { bg_aktenzeichen: '' }), false);
  assert.equal(bgAenderungGesperrt(alt, { bg_unfalltag: '2026-09-16' }), true);
  assert.equal(bgAenderungGesperrt(alt, { bg_traeger_name: 'Andere BG' }), true);
  assert.equal(bgAenderungGesperrt(alt, {}), false);
});

test('bgFehltFuerRechnung: Träger (Name+Anschrift) und Unfalltag, sonst nichts', () => {
  assert.deepEqual(bgFehltFuerRechnung({}), ['UV-Träger (Name)', 'UV-Träger (Anschrift)', 'Unfalltag']);
  assert.deepEqual(bgFehltFuerRechnung({ bg_traeger_name: 'BG', bg_traeger_anschrift: 'X', bg_unfalltag: '2026-09-15' }), []);
  assert.deepEqual(bgFehltFuerRechnung({ bg_traeger_name: ' ', bg_traeger_anschrift: 'X', bg_unfalltag: '2026-09-15' }), ['UV-Träger (Name)']);
});

test('nichtGkvAbrechenbarMeldung: Kasse/NULL/gkv ok, privat/selbstzahler/bg gesperrt', () => {
  for (const art of [null, undefined, '', 'kassen', 'gkv', ' KASSEN ']) assert.equal(nichtGkvAbrechenbarMeldung({ id: 'abcdef12-0000', rezeptart: art }), null, String(art));
  for (const art of ['privat', 'selbstzahler', 'bg']) {
    const m = nichtGkvAbrechenbarMeldung({ id: 'abcdef12-0000', rezeptart: art });
    assert.ok(m !== null);
    assert.match(m, /abcdef12/);
    assert.match(m, new RegExp(art));
    assert.match(m, /nicht GKV-abrechenbar/);
  }
});


test('Entlassdaten preserve omission and all three explicit states', () => {
  assert.deepEqual(entlassFelderAusRezept({}), {});
  for (const entlassmanagement of [null, false]) {
    const input = { entlassmanagement, entlassungsdatum: null };
    assert.deepEqual(entlassFelderAusRezept(input), input);
  }
  const input = { entlassmanagement: true, entlassungsdatum: '2024-02-29' };
  assert.deepEqual(entlassFelderAusRezept(input), input);
});

test('Entlassdaten reject coercion, half updates, invalid dates and Blanko', () => {
  const invalid = [
    { entlassmanagement: false }, { entlassungsdatum: null },
    ...['false', 'true', 0, 1, undefined].map(entlassmanagement => ({ entlassmanagement, entlassungsdatum: null })),
    ...[null, '', '2026-02-29', '2026-01-02T00:00:00Z'].map(entlassungsdatum => ({ entlassmanagement: true, entlassungsdatum })),
    { entlassmanagement: false, entlassungsdatum: '2026-01-02' },
    { entlassmanagement: null, entlassungsdatum: '2026-01-02' },
    { entlassmanagement: true, entlassungsdatum: '2026-01-02', is_blanko: true },
  ];
  for (const input of invalid) assert.throws(() => entlassFelderAusRezept(input), { code: 'ENTLASSDATEN_UNGUELTIG' });
});

test('F-01 ermittleGueltigBis: nutzt latest_start_date für Standard/LHB und erhält gueltig_bis bei Blanko', () => {
  assert.equal(ermittleGueltigBis({ latest_start_date: '2026-11-25' }), '2026-11-25');
  assert.equal(ermittleGueltigBis({ gueltig_bis: '2027-02-17', behandlungsbeginn_spaetestens: '2026-11-25' }), '2027-02-17');
  assert.equal(ermittleGueltigBis({ gueltig_bis: null, latest_start_date: '2026-11-25' }), '2026-11-25');
  assert.equal(ermittleGueltigBis({}), null);
  assert.equal(ermittleGueltigBis(null), null);
});

test('hatGesetzlicheZuzahlung: nur Kasse/NULL/gkv, nie privat/selbstzahler/bg (gkv-302 16.12.2026)', () => {
  for (const art of [null, undefined, '', 'kassen', 'gkv', ' KASSEN ']) assert.equal(hatGesetzlicheZuzahlung({ rezeptart: art }), true, String(art));
  for (const art of ['privat', 'selbstzahler', 'bg', 'PRIVAT', ' bg ']) assert.equal(hatGesetzlicheZuzahlung({ rezeptart: art }), false, art);
  assert.equal(hatGesetzlicheZuzahlung(null), true);
  // Dieselbe Regel wie der §302-Riegel: was die Kasse nicht abrechnet, trägt keine gesetzliche Zuzahlung.
  for (const art of [null, 'kassen', 'gkv', 'privat', 'selbstzahler', 'bg']) {
    assert.equal(hatGesetzlicheZuzahlung({ rezeptart: art }), nichtGkvAbrechenbarMeldung({ id: 'abcdef12', rezeptart: art }) === null, String(art));
  }
});

test('entwurfStand: LHB/BVB-Bedingung ist Hinweis, kein Entwurf; echte Warnungen und Lücken bleiben Entwurf', () => {
  const hinweis = { code: 'LHB_BVB_HINWEIS', msg: 'Bedingung …', nur_hinweis: true };
  const menge = { code: 'OVER_HOECHSTMENGE', msg: 'Höchstmenge überschritten.' };
  assert.deepEqual(entwurfStand({ validation: { ok: true, warnings: [hinweis] } }), { entwurf: false, gruende: [] });
  assert.deepEqual(entwurfStand({ validation: { ok: true, warnings: [hinweis, menge] } }), { entwurf: true, gruende: [menge.msg] });
  assert.equal(entwurfStand({ validation: { ok: false, blockers: [{ code: 'X', msg: 'Lücke' }] } }).gruende[0], 'Lücke');
  assert.equal(entwurfStand({ proceedAnyway: true, validation: { ok: true } }).entwurf, true);
  assert.equal(entwurfStand({ validation: { ok: true } }).entwurf, false);
});

test('entwurfStand mit dem echten Validator: Kind, Schulter und Langfristbedarf werden bestätigt', () => {
  const basis = { therapiebereich: 'physio', ausstellungsdatum: '2026-12-21', anzahl_einheiten: 6, frequenz: '1x pro Woche', heilmittel: 'KG' };
  /** @type {Array<[string, string, object]>} */
  const faelle = [
    ['Kind', 'ZUZAHLUNG_BEFREIT', { icd10: 'M54.5', diagnosegruppe: 'WS', patient_geburtsdatum: '2016-05-05' }],
    ['Schulter', 'BLANKO_HINT', { icd10: 'M75.1', diagnosegruppe: 'EX', patient_geburtsdatum: '1970-05-05' }],
    ['Skoliose', 'LHB_BVB_HINWEIS', { icd10: 'M41.12', diagnosegruppe: 'WS', is_lhb_bvb: true, patient_geburtsdatum: '2016-05-05' }],
  ];
  for (const [name, code, extra] of faelle) {
    const validation = validateRezept({ ...basis, ...extra });
    assert.ok(validation.warnings.some(w => w.code === code), `${name}: ${code} erwartet, war ${validation.warnings.map(w => w.code)}`);
    assert.deepEqual(entwurfStand({ validation }), { entwurf: false, gruende: [] }, name);
  }
});

// Praxisprobe 24.12.2026: Privat ohne Diagnosegruppe blieb für immer Entwurf.
test('pruefungNachArt: Kassenregeln machen Privat, Selbstzahler und BG nicht zum Entwurf', () => {
  const roh = { ok: false, warnings: [{ code: 'OVER_HOECHSTMENGE', msg: 'x' }], blockers: [{ code: 'DG_UNKNOWN', msg: 'fehlt' }], computed: { latest_start_date: '2026-11-30', zuzahlung_required: true } };
  for (const rezeptart of ['privat', 'selbstzahler', 'bg']) {
    const v = pruefungNachArt(roh, { rezeptart, anzahl: 6 });
    assert.equal(entwurfStand({ validation: v }).entwurf, false, rezeptart);
    assert.equal(v.computed.zuzahlung_required, false);
    assert.equal(v.computed.latest_start_date, rezeptart === 'bg' ? '2026-11-30' : null);
  }
  for (const rezeptart of ['kassen', null, 'gkv']) assert.equal(pruefungNachArt(roh, { rezeptart, anzahl: 6 }), roh);
});
test('pruefungNachArt: fehlende Menge und Beginn vor Ausstellung bleiben auch bei Privat offen', () => {
  assert.equal(entwurfStand({ validation: pruefungNachArt({ ok: true, blockers: [], warnings: [] }, { rezeptart: 'privat', anzahl: null }) }).entwurf, true);
  const v = pruefungNachArt({ ok: false, blockers: [{ code: 'START_BEFORE_AUSSTELLUNG', msg: 'x' }], warnings: [] }, { rezeptart: 'privat', anzahl: 6 });
  assert.deepEqual([v.ok, v.blockers.length], [false, 1]);
});

test('ermittleGueltigBis: Entlassmanagement zählt 7 Tage ab Entlassung (HeilM-RL § 16a)', () => {
  const c = { latest_start_date: '2027-01-17' };
  const e = { entlassmanagement: true, entlassungsdatum: '2026-12-28' };
  assert.equal(ermittleGueltigBis(c, e), '2027-01-04');
  assert.equal(ermittleGueltigBis(c, { ...e, entlassungsdatum: null }), null);
  for (const m of [false, null, undefined]) assert.equal(ermittleGueltigBis(c, { entlassmanagement: m, entlassungsdatum: null }), '2027-01-17');
  assert.equal(ermittleGueltigBis(c, {}), '2027-01-17');
  assert.equal(ermittleGueltigBis({ latest_start_date: null }, e), null, 'Privat und Selbstzahler haben keine Beginnfrist');
});

test('Ergo und Logo: X-Code bekommt die eigene erste Ziffer, aus Kürzeln wird nie geraten', () => {
  assert.equal(heilmittelPositionAufloesen({ therapiebereich: 'ergo', heilmittel_position: 'X4102' }), '54102');
  assert.equal(heilmittelPositionAufloesen({ therapie_bereich: 'stimme', heilmittel_position: 'X3103' }), '33103');
  assert.equal(heilmittelPositionAufloesen({ therapiebereich: 'ergo', heilmittel_position: '54102' }), '54102');
  assert.equal(heilmittelPositionAufloesen({ therapiebereich: 'ergo', heilmittel: 'E' }), null);
  assert.equal(heilmittelPositionAufloesen({ heilmittel: 'E' }), '21302', 'Physio wie bisher');
  assert.equal(heilmittelPositionAufloesen({ therapiebereich: 'ergo', heilmittel_position: 'abc' }), 'abc', 'Eingabe bleibt stehen');
});

test('Ersatzbereich gilt nur ohne eigenen Bereich und nur für Ergo und Logo', () => {
  assert.equal(heilmittelPositionAufloesen({ heilmittel_position: 'X4102' }, 'ergotherapie'), '54102');
  assert.equal(heilmittelPositionAufloesen({ heilmittel_position: 'X3103' }, 'logopaedie'), '33103');
  assert.equal(heilmittelPositionAufloesen({ therapiebereich: 'physio', heilmittel_position: 'X0501' }, 'ergotherapie'), '20501');
  for (const ersatz of [null, 'physiotherapy', 'podologie', 'praxis']) {
    assert.equal(heilmittelPositionAufloesen({ heilmittel_position: 'X0501' }, ersatz), '20501', String(ersatz));
  }
});

test('ersatzBereichLaden: Maske, gespeicherte Verordnung, Praxis — und nur dann ein DB-Zugriff', async () => {
  let gelesen = 0;
  const q = /** @type {any} */ ({ select: () => q, eq: () => q, maybeSingle: async () => { gelesen++; return { data: { sector: 'ergotherapie' }, error: null }; } });
  const db = { from: () => q };
  assert.equal(await ersatzBereichLaden(db, { tenantId: 't', rezept: { therapiebereich: 'physio', heilmittel: 'KG' } }), null);
  assert.equal(await ersatzBereichLaden(db, { tenantId: 't', rezept: { heilmittel: 'KG' }, gespeichert: 'stimme' }), 'stimme');
  assert.equal(await ersatzBereichLaden(db, { tenantId: 't', rezept: { notiz: 'x' } }), null);
  assert.equal(gelesen, 0);
  assert.equal(await ersatzBereichLaden(db, { tenantId: 't', rezept: { heilmittel_position: 'X4102' } }), 'ergotherapie');
  assert.equal(gelesen, 1);
  const kaputt = /** @type {any} */ ({ select: () => kaputt, eq: () => kaputt, maybeSingle: async () => ({ data: null, error: { message: 'weg' } }) });
  await assert.rejects(ersatzBereichLaden({ from: () => kaputt }, { tenantId: 't', rezept: { heilmittel: 'E' } }), /weg/);
});

test('ergoSperreBeimSpeichern: ohne Bereich zählt der Praxissektor, andere Fachbereiche bleiben frei', async () => {
  let gelesen = 0;
  const db = (/** @type {string} */ sector) => {
    const q = /** @type {any} */ ({ select: () => q, eq: () => q, maybeSingle: async () => { gelesen++; return { data: { sector }, error: null }; } });
    return { from: () => q };
  };
  const rezept = { heilmittel_items: [{ position: 'X4122', einheiten: 1 }] };
  assert.equal((await ergoSperreBeimSpeichern(db('ergotherapie'), { tenantId: 't', rezept }))?.code, 'TELEMEDIZIN_NICHT_ABRECHENBAR');
  assert.equal(await ergoSperreBeimSpeichern(db('physiotherapy'), { tenantId: 't', rezept }), null);
  assert.equal(gelesen, 2);
  for (const therapiebereich of ['physio', 'podo', 'stimme']) assert.equal(await ergoSperreBeimSpeichern(db('ergotherapie'), { tenantId: 't', rezept: { ...rezept, therapiebereich } }), null, therapiebereich);
  for (const r of [{ heilmittel_position: 'X4102' }, { heilmittel_position: 'X0501', is_blanko: true }, { heilmittel_items: ['', null, 'KG'] }, {}, null]) {
    assert.equal(await ergoSperreBeimSpeichern(db('ergotherapie'), { tenantId: 't', rezept: r }), null, JSON.stringify(r));
  }
  assert.equal(gelesen, 2, 'ohne Treffer kein Datenbankzugriff');
});
