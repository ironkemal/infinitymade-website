import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leseCsv, ordneSpaltenZu, leseDatum, zeileZuPatient, pruefeImport, insertDatensatz, fehlendePflicht, VORLAGE_CSV, dekodiereDateiText, oeffnePatientenImport } from './patienten-import.js';
import { findePatientDublette } from './patient-dublette.js';

test('leseCsv: Semikolon, Anführungszeichen, BOM, CRLF, Umbruch im Feld', () => {
  const z = leseCsv('﻿Name;Bemerkung\r\n"Müller; Anna";"sagt ""hallo""\nzweite Zeile"\r\n\r\n');
  assert.deepEqual(z, [['Name', 'Bemerkung'], ['Müller; Anna', 'sagt "hallo"\nzweite Zeile']]);
});

test('leseCsv: Komma und Tab werden erkannt', () => {
  assert.deepEqual(leseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(leseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
});

test('ordneSpaltenZu: deutsche Überschriften mit Umlaut/Leerzeichen', () => {
  const z = ordneSpaltenZu(['Nachname', 'Vorname', 'Geb.-Datum', 'Straße', 'E-Mail', 'Pat.-Nr.']);
  assert.equal(z.nachname, 0); assert.equal(z.vorname, 1); assert.equal(z.geburtsdatum, 2);
  assert.equal(z.strasse, 3); assert.equal(z.email, 4); assert.equal(z.altsystem_nr, 5);
});

test('leseDatum: Formate und Unsinn', () => {
  assert.equal(leseDatum('01.02.1950'), '1950-02-01');
  assert.equal(leseDatum('1.2.1950'), '1950-02-01');
  assert.equal(leseDatum('1950-02-01'), '1950-02-01');
  assert.equal(leseDatum('01.02.50'), '1950-02-01');
  assert.equal(leseDatum('31.02.1950'), null);
  assert.equal(leseDatum('morgen'), null);
  assert.equal(leseDatum('01.01.2999'), null);
});

test('zeileZuPatient: Vollname „Nachname, Vorname", PLZ+Ort in einer Spalte, Geschlecht w', () => {
  const zuo = ordneSpaltenZu(['Patient', 'Geburtsdatum', 'Ort', 'Geschlecht', 'IK']);
  const { patient, fehler, hinweise } = zeileZuPatient(['Muster, Erika', '01.02.1950', '53721 Siegburg', 'w', '104212505'], zuo);
  assert.deepEqual(fehler, []);
  assert.equal(patient.last_name, 'Muster'); assert.equal(patient.first_name, 'Erika');
  assert.equal(patient.title, 'Erika Muster');
  assert.equal(patient.plz, '53721'); assert.equal(patient.city, 'Siegburg');
  assert.equal(patient.geschlecht, 'f');
  assert.equal(patient.krankenkasse_ik, '104212505');
  assert.equal(patient.insurance_type, 'gkv');
  assert.deepEqual(hinweise, []);
});

test('zeileZuPatient: fehlendes Geburtsdatum ist Fehler, kaputte IK nur Hinweis', () => {
  const zuo = ordneSpaltenZu(['Nachname', 'Vorname', 'Geburtsdatum', 'IK', 'E-Mail']);
  const r = zeileZuPatient(['Muster', 'Erika', '', '12', 'keine-mail'], zuo);
  assert.deepEqual(r.fehler, ['Geburtsdatum fehlt']);
  assert.equal(r.patient.krankenkasse_ik, null);
  assert.equal(r.patient.email, null);
  assert.equal(r.hinweise.length, 2);
});

test('pruefeImport: neu / vorhanden / doppelt in Datei / fehlerhaft', () => {
  const bestehende = [{ first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-01' }];
  const csv = 'Nachname;Vorname;Geburtsdatum\nMuster;Erika;01.02.1950\nNeu;Hans;03.04.1960\nneu;hans;1960-04-03\nOhne;Datum;\n';
  const e = pruefeImport(csv, bestehende);
  assert.deepEqual(e.fehltSpalte, []);
  assert.equal(e.neu, 1); assert.equal(e.dubletten, 2); assert.equal(e.fehlerhaft, 1);
  assert.equal(e.zeilen[0].dublette, 'vorhanden');
  assert.match(e.zeilen[2].dublette, /Zeile 3/);
});

test('pruefeImport: fehlende Pflichtspalte wird gemeldet', () => {
  assert.deepEqual(pruefeImport('Nachname;Vorname\nA;B', []).fehltSpalte, ['Geburtsdatum']);
});

test('Vorlage lässt sich selbst fehlerfrei importieren', () => {
  const e = pruefeImport(VORLAGE_CSV, []);
  assert.equal(e.neu, 1);
  assert.deepEqual(e.zeilen[0].hinweise, []);
});

test('insertDatensatz: Altsystem-Nr in metadata, nie in patientennummer', () => {
  const zuo = ordneSpaltenZu(['Nachname', 'Vorname', 'Geburtsdatum', 'Patientennummer']);
  const d = insertDatensatz(zeileZuPatient(['A', 'B', '01.01.1970', '4711'], zuo), 'owner-1', 'batch-1');
  assert.equal(d.owner_id, 'owner-1');
  assert.equal(d.metadata.altsystem_nr, '4711');
  assert.equal(d.metadata.import_batch, 'batch-1');
  assert.equal('patientennummer' in d, false);
});

test('findePatientDublette: KVNR schlägt Name', () => {
  const b = [{ id: 1, first_name: 'X', last_name: 'Y', versichertennummer: 'A123456780' }];
  assert.equal(findePatientDublette({ first_name: 'Erika', last_name: 'Muster', versichertennummer: 'a123456780' }, b)?.id, 1);
  assert.equal(findePatientDublette({ first_name: 'Erika', last_name: 'Muster' }, b), null);
});

test('Zuordnung von Hand: abweichende Überschriften, Hausnummer getrennt', () => {
  const csv = 'Pat-Name;Geb.;Str.;Hausnr;Kuerzel\nMuster, Erika;01.02.1950;Hauptstraße;1;XY\n';
  const auto = ordneSpaltenZu(leseCsv(csv)[0]);
  assert.equal(auto.vollname, 0); assert.equal(auto.geburtsdatum, 1);
  const e = pruefeImport(csv, [], { vollname: 0, geburtsdatum: 1, strasse: 2, hausnummer: 3, notizen: 4 });
  assert.equal(e.neu, 1);
  assert.equal(e.zeilen[0].patient.street, 'Hauptstraße 1');
  assert.equal(e.zeilen[0].patient.notes, 'XY');
});

test('fehlendePflicht: Name komplett ersetzt Vor- und Nachname', () => {
  assert.deepEqual(fehlendePflicht({ vollname: 0, geburtsdatum: 1 }), []);
  assert.deepEqual(fehlendePflicht({ nachname: 0 }), ['Geburtsdatum']);
  assert.deepEqual(fehlendePflicht({}), ['Nachname', 'Vorname', 'Geburtsdatum']);
});

test('Vorgeschichte-Spalten (0086) landen geprüft im Datensatz', () => {
  const zuo = ordneSpaltenZu(['Nachname', 'Vorname', 'Geburtsdatum', 'Eingangsbefundung 78040 am', 'Erste Behandlung']);
  const z = zeileZuPatient(['A', 'B', '01.01.1950', '05.03.2024', '01.03.2024'], zuo);
  const d = insertDatensatz(z, 'o', 'b');
  assert.equal(d.podo_vorgeschichte_78040_am, '2024-03-05');
  assert.equal(d.podo_vorgeschichte_erste_beh_am, '2024-03-01');
  assert.ok(d.podo_vorgeschichte_erfasst_am);
});

test('dekodiereDateiText: UTF-8 mit BOM und Umlauten ä/ö/ü dekodiert sauber ohne BOM', async () => {
  const utf8MitBom = Buffer.concat([
    Buffer.from([0xEF, 0xBB, 0xBF]),
    Buffer.from('Nachname;Vorname\nMüller;Bärbel\nJäger;Jörg', 'utf8')
  ]);
  const text = await dekodiereDateiText(utf8MitBom);
  assert.ok(!text.startsWith('\uFEFF'));
  assert.ok(!text.includes('ï»¿'));
  assert.ok(text.includes('Müller;Bärbel'));
  assert.ok(text.includes('Jäger;Jörg'));
});

test('dekodiereDateiText: Windows-1252 Datei mit Umlauten ä/ö/ü/ß dekodiert sauber', async () => {
  // In Windows-1252:
  // ä = 0xE4, ö = 0xF6, ü = 0xFC, ß = 0xDF
  // "Nachname;Müller;Bärbel;Groß"
  const bytes = [
    0x4E, 0x61, 0x63, 0x68, 0x6E, 0x61, 0x6D, 0x65, 0x3B, // Nachname;
    0x4D, 0xFC, 0x6C, 0x6C, 0x65, 0x72, 0x3B,             // Müller;
    0x42, 0xE4, 0x72, 0x62, 0x65, 0x6C, 0x3B,             // Bärbel;
    0x47, 0x72, 0x6F, 0xDF                                 // Groß
  ];
  const w1252Buf = Buffer.from(bytes);
  const text = await dekodiereDateiText(w1252Buf);
  assert.ok(!text.includes('\uFFFD'));
  assert.equal(text, 'Nachname;Müller;Bärbel;Groß');
});

test('W15 P3: oeffnePatientenImport Link „Offene Verordnungen importieren (Bereich)" abhaengig vom Fachbereich', () => {
  const origDoc = globalThis.document;
  let inhaltHtml = '';
  let fussHtml = '';
  const makeElem = () => ({
    addEventListener() {},
    removeEventListener() {},
    remove() {},
    click() {},
    style: {},
    querySelector(sel) {
      if (sel === '[data-pi="vo"]') {
        const m = inhaltHtml.match(/<a[^>]+data-pi="vo"[^>]*>(.*?)<\/a>/);
        return m ? { textContent: m[1], addEventListener() {} } : null;
      }
      return makeElem();
    },
  });
  const inhalt = makeElem();
  Object.defineProperty(inhalt, 'innerHTML', { set(v) { inhaltHtml = v; }, get() { return inhaltHtml; } });
  const fuss = makeElem();
  Object.defineProperty(fuss, 'innerHTML', { set(v) { fussHtml = v; }, get() { return fussHtml; } });

  const modal = makeElem();
  modal.querySelector = (sel) => {
    if (sel === '[data-pi="inhalt"]') return inhalt;
    if (sel === '[data-pi="fuss"]') return fuss;
    if (sel === '[data-pi="vo"]') {
      const m = inhaltHtml.match(/<a[^>]+data-pi="vo"[^>]*>(.*?)<\/a>/);
      return m ? { textContent: m[1], addEventListener() {} } : null;
    }
    return makeElem();
  };

  globalThis.document = {
    getElementById: (id) => (id === 'patientenImportModal' ? modal : null),
    createElement: () => modal,
    body: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {},
  };

  try {
    // 1. Physio
    oeffnePatientenImport({ bereich: 'physio', zuVerordnungen: () => {} });
    let link = inhalt.querySelector('[data-pi="vo"]');
    assert.ok(link);
    assert.equal(link.textContent.trim(), 'Offene Verordnungen importieren (Physiotherapie) →');

    // 2. Ergo
    oeffnePatientenImport({ bereich: 'ergo', zuVerordnungen: () => {} });
    link = inhalt.querySelector('[data-pi="vo"]');
    assert.equal(link.textContent.trim(), 'Offene Verordnungen importieren (Ergotherapie) →');

    // 3. Podologie (Standard / Fallback)
    oeffnePatientenImport({ bereich: 'podo', zuVerordnungen: () => {} });
    link = inhalt.querySelector('[data-pi="vo"]');
    assert.equal(link.textContent.trim(), 'Offene Verordnungen importieren (Podologie) →');
  } finally {
    globalThis.document = origDoc;
  }
});


test('P1-7: CSV-Geburtsdatum in Zukunft oder vor 1900 wird nicht importierbar', () => {
  const zuo = ordneSpaltenZu(['Vorname', 'Nachname', 'Geburtsdatum']);
  for (const datum of ['01.01.2030', '01.01.2031', '31.12.1899']) {
    const r = zeileZuPatient(['Test', 'Person', datum], zuo);
    assert.ok(r.fehler.some(f => /Geburtsdatum/.test(f)), datum);
  }
  assert.deepEqual(zeileZuPatient(['Test', 'Person', '01.01.1900'], zuo).fehler, []);
});

test('leseCsv: offenes Anführungszeichen wird gemeldet, das Ergebnis bleibt gleich', () => {
  /** @type {Array<[string, number | null]>} */
  const faelle = [
    ['a;b\n1;2', null], ['a;b\n"x; ""y""";"z\nw"\n1;2', null], ['a;b\n"x" ;2', null], ['a;b\n1;"x"', null],
    ['a;b\n1;"x', 2], ['a;b\r\n"x\r\ny";2\r\n3;"offen\r\n4;5', 4],
    ['a;b\n1;"x\n2;3\n4;"y"', 2],   // das nächste öffnende schließt scheinbar: Schuld ist die erste Zeile
  ];
  for (const [csv, zeile] of faelle) {
    const hinweis = { offeneZeile: null };
    assert.deepEqual(leseCsv(csv, hinweis), leseCsv(csv), csv);
    assert.equal(hinweis.offeneZeile, zeile, JSON.stringify(csv));
  }
});
