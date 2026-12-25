// Die untere Haelfte des §302-Archivs. Getestet sind die drei reinen Teile —
// Zeitraum, Faelligkeit und die Wortliste der Zeilen-Rueckmeldung.
//
// Die Faelligkeit ist die einzige Frist auf diesem Bildschirm, an der Geld
// haengt: 4 Wochen ab Eingang der vollstaendigen Unterlagen (Richtlinien-Text
// 20.11.2006 § 7 Abs. 2). Sie darf NICHT auf eine Datei gesetzt werden, die
// noch im Haus liegt — das waere eine erfundene Mahnung gegen die Kasse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zeitraumAusZeilen, faelligkeit, zeilenStatusInfo, leerHinweisText, etikettFuer, schritteFuer } from './abrechnung-detail.js';

// E6f Punkt 6: „Zeitraum" meint die Leistungen. Vorher stand hier das Ausstellungsdatum der Verordnungen.
test('zeitraumAusZeilen: erste und letzte Leistung über alle Belege, nicht das Verordnungsdatum', () => {
  const z = zeitraumAusZeilen([
    { verordnungsdatum: '2027-01-04', leistungen: [{ datum: '2027-01-12' }, { datum: '2027-02-09' }] },
    { verordnungsdatum: '2026-12-30', leistungen: [{ datum: '2027-01-08' }] },
  ]);
  assert.deepEqual(z, { von: '2027-01-08', bis: '2027-02-09' });
});

test('zeitraumAusZeilen: fehlende Leistungsdaten werden ausgelassen, nicht ersetzt', () => {
  // „heute" oder das Verordnungsdatum einzusetzen waere eine Zahl, die auf keinem Beleg steht.
  const z = zeitraumAusZeilen([{ verordnungsdatum: '2026-01-01', leistungen: [{ datum: null }, { datum: '2026-04-01' }] }]);
  assert.deepEqual(z, { von: '2026-04-01', bis: '2026-04-01' });
  for (const ohne of [[{ verordnungsdatum: '2026-01-01' }], [{ verordnungsdatum: '2026-01-01', leistungen: [] }], [], null]) {
    assert.deepEqual(zeitraumAusZeilen(ohne), { von: null, bis: null });
  }
});

test('faelligkeit: Einreichung + 21 Kalendertage (F9, § 18 Vertrag)', () => {
  const heute = new Date('2026-09-09T12:00:00Z');
  const f = faelligkeit({ zaa_uploaded_at: '2026-09-01T08:00:00Z', betriebsart: 'echt', status: 'gesendet' }, heute);
  assert.equal(f.am, '2026-09-22');
  assert.equal(f.ueberfaellig, false);
  assert.equal(f.tageRest, 13);
});

test('faelligkeit: Testdatei, abgelehnte und verworfene Datei haben keine Zahlungsfrist (Live-QA C-6)', () => {
  const heute = new Date('2026-09-09T12:00:00Z');
  assert.equal(faelligkeit({ zaa_uploaded_at: '2026-09-01T08:00:00Z', betriebsart: 'test', status: 'rejected' }, heute), null);
  assert.equal(faelligkeit({ zaa_uploaded_at: '2026-09-01T08:00:00Z', betriebsart: 'echt', status: 'rejected' }, heute), null);
  assert.equal(faelligkeit({ zaa_uploaded_at: '2026-09-01T08:00:00Z', betriebsart: 'echt', status: 'verworfen' }, heute), null);
});

test('faelligkeit: ueberfaellig wird als solches gemeldet', () => {
  const heute = new Date('2026-09-09T12:00:00Z');
  const f = faelligkeit({ zaa_uploaded_at: '2026-07-01T08:00:00Z', betriebsart: 'echt', status: 'gesendet' }, heute);
  assert.equal(f.ueberfaellig, true);
  assert.ok(f.tageRest < 0);
});

test('faelligkeit: nicht eingereicht heisst keine Frist', () => {
  assert.equal(faelligkeit({ zaa_uploaded_at: null }), null);
  assert.equal(faelligkeit(null), null);
});

test('zeilenStatusInfo kennt alle fuenf Datenbankwerte', () => {
  // Genau die Liste aus dem CHECK von abrechnung_zeile.status.
  for (const k of ['eingereicht', 'akzeptiert', 'abgesetzt', 'teilabgesetzt', 'nachgereicht']) {
    const i = zeilenStatusInfo(k);
    assert.ok(i.text, `${k} hat keinen Wortlaut`);
    assert.ok(i.farbe, `${k} hat keine Farbe`);
  }
  // „akzeptiert" heisst auf dem Bildschirm „angenommen" — derselbe Wortwechsel
  // wie auf der Dateiachse (abrechnung-status.js), damit die Anwendung
  // durchgehend dieselben Wörter benutzt.
  assert.equal(zeilenStatusInfo('akzeptiert').text, 'angenommen');
  // Unbekanntes wird gezeigt wie es ist, nicht auf einen bekannten Status
  // geschoent — sonst sieht ein Datenfehler wie ein Normalfall aus.
  assert.equal(zeilenStatusInfo('quatsch').text, 'quatsch');
});

test('leerHinweisText: drei Gründe für fehlende Zeilen', () => {
  // 1. Verworfen in Vorprüfung: keine Datei erzeugt, Grund wird genannt, Datum ist egal
  const verworfenMitGrund = {
    status: 'verworfen',
    verwerfungsgrund: 'Preflight [V:01011] (1 Fehler)',
    created_at: '2026-08-01T00:00:00Z',
  };
  const txt1 = leerHinweisText(verworfenMitGrund);
  assert.match(txt1, /Diese Abrechnung wurde in der Vorprüfung abgelehnt — es wurde keine Datei erzeugt: Preflight \[V:01011\] \(1 Fehler\)/);

  const verworfenOhneGrund = { status: 'verworfen' };
  const txt1b = leerHinweisText(verworfenOhneGrund);
  assert.equal(txt1b, 'Diese Abrechnung wurde in der Vorprüfung abgelehnt — es wurde keine Datei erzeugt.');

  // 2. Vor dem 09.09.2026 entstanden: damalige Altdatei ohne Zeilenspeicherung
  const alt = { created_at: '2026-09-01T10:00:00Z', prescription_count: 5 };
  const txt2 = leerHinweisText(alt);
  assert.equal(txt2, 'Für diese Datei sind keine Zeilen gespeichert. Das betrifft Dateien, die vor dem 09.09.2026 entstanden sind — damals hielt nur der Kopfsatz fest, wie viele Belege drin waren (5).');

  // 3. Neu entstanden (09.09.2026 und danach): keine falsche Altdatei-Behauptung
  const neu = { created_at: '2026-09-20T12:00:00Z', prescription_count: 3 };
  const txt3 = leerHinweisText(neu);
  assert.equal(txt3, 'Für diese Datei sind keine Zeilen gespeichert. Laut Kopfsatz enthält sie 3 Beleg(e).');
  assert.doesNotMatch(txt3, /09\.09\.2026/);
});

test('leerHinweisText: fehlendes oder ungültiges created_at macht keine historische Datumsbehauptung', () => {
  // Ohne verlässliches Erstelldatum darf nicht behauptet werden, die Datei stamme von vor dem 09.09.2026.
  const ohneDatum = { created_at: null, prescription_count: 2 };
  const txtNull = leerHinweisText(ohneDatum);
  assert.equal(txtNull, 'Für diese Datei sind keine Zeilen gespeichert. Laut Kopfsatz enthält sie 2 Beleg(e).');
  assert.doesNotMatch(txtNull, /09\.09\.2026/);

  const ungueltigesDatum = { created_at: 'ungueltig', prescription_count: 0 };
  const txtInvalid = leerHinweisText(ungueltigesDatum);
  assert.equal(txtInvalid, 'Für diese Datei sind keine Zeilen gespeichert. Laut Kopfsatz enthält sie 0 Beleg(e).');
  assert.doesNotMatch(txtInvalid, /09\.09\.2026/);
});

test('etikettFuer: ungesendete Echtdatei sagt "In Datei" und "Uebermittelt: noch nicht"', () => {
  const e = etikettFuer({ status: 'erstellt', betriebsart: 'echt' });
  assert.equal(e.geldLabel, 'In Datei');
  assert.equal(e.datumLabel, 'Übermittelt');
  assert.equal(e.datumNochNicht, true);
  assert.equal(e.istTest, false);
  assert.equal(e.zahlungKnoepfe, true);
});

test('etikettFuer: gesendete Datei behaelt "Eingereicht"', () => {
  const e = etikettFuer({ status: 'gesendet', betriebsart: 'erprobung', zaa_uploaded_at: '2026-09-01' });
  assert.equal(e.geldLabel, 'Eingereicht');
  assert.equal(e.datumLabel, 'Eingereicht');
  assert.equal(e.datumNochNicht, false);
  assert.equal(e.zahlungKnoepfe, true);
});

test('etikettFuer: Testdatei (auch NULL) ist markiert, ohne Zahlungsknoepfe', () => {
  for (const betriebsart of ['test', null, undefined, '']) {
    const e = etikettFuer({ status: 'erstellt', betriebsart });
    assert.equal(e.istTest, true);
    assert.equal(e.geldLabel, 'In Datei (Test)');
    assert.match(e.testHinweis, /löst keine Zahlung aus/);
    assert.equal(e.zahlungKnoepfe, false);
  }
});

test('etikettFuer: verworfen ist kein Test und ohne Zahlungsknoepfe', () => {
  const e = etikettFuer({ status: 'verworfen', betriebsart: null });
  assert.equal(e.istTest, false);
  assert.equal(e.zahlungKnoepfe, false);
});

test('schritteFuer: ein Hauptknopf je Stand, höchstens zwei daneben, nichts geht verloren', () => {
  const basis = { betriebsart: 'echt', storage_path: 'a' };
  const alle = (/** @type {any} */ s) => [s.haupt, ...s.neben, ...s.mehr].filter(Boolean).map((k) => k.akt);
  const faelle = [
    [{ status: 'erstellt' }, 'signieren', ['signieren', 'zahlung-erfassen', 'zaa', 'anleitung', 'versionen']],
    [{ status: 'erstellt', signed_storage_path: 's' }, 'anleitung', ['zahlung-erfassen', 'zaa', 'anleitung', 'versionen']],
    [{ status: 'heruntergeladen', signed_storage_path: 's' }, 'anleitung', ['annahme-bestaetigen', 'zahlung-erfassen', 'zaa', 'anleitung', 'versionen']],
    [{ status: 'accepted', signed_storage_path: 's' }, 'zahlung-erfassen', ['fehler', 'zahlung-erfassen', 'zaa', 'anleitung', 'versionen']],
    [{ status: 'rejected', signed_storage_path: 's' }, 'fehler', ['fehler', 'zahlung-erfassen', 'zaa', 'anleitung', 'versionen']],
    [{ status: 'paid', signed_storage_path: 's' }, undefined, ['zahlung-erfassen', 'zaa', 'anleitung', 'versionen']],
    [{ status: 'verworfen', storage_path: null }, undefined, ['anleitung']],
    [{ status: 'accepted', signed_storage_path: 's', betriebsart: 'test' }, 'fehler', ['fehler', 'anleitung', 'versionen']],
  ];
  for (const [ab, haupt, soll] of faelle) {
    const s = schritteFuer({ ...basis, ...ab });
    assert.equal(s.haupt?.akt, haupt, JSON.stringify(ab));
    assert.ok(s.neben.length <= 2);
    assert.deepEqual(alle(s).sort(), [...soll].sort(), JSON.stringify(ab));
  }
});

test('schritteFuer: „Annahme bestätigt" ist nie der Hauptknopf (startet die Zahlungsfrist)', () => {
  for (const status of ['heruntergeladen', 'gesendet']) for (const betriebsart of ['echt', 'test']) {
    const s = schritteFuer({ status, betriebsart, storage_path: 'a', signed_storage_path: 's' });
    assert.ok(s.neben.some((k) => k.akt === 'annahme-bestaetigen'), status + betriebsart);
  }
});

test('schritteFuer: signieren nur im Entwurf, nach dem Senden kein zweiter Versand als Hauptknopf (gkv-302)', () => {
  const s = (/** @type {any} */ o) => schritteFuer({ betriebsart: 'echt', storage_path: 'a', ...o });
  for (const status of ['gesendet', 'accepted', 'rejected', 'paid']) {
    const k = s({ status }); assert.ok(![k.haupt, ...k.neben, ...k.mehr].some((x) => x?.akt === 'signieren'), status);
  }
  assert.equal(s({ status: 'gesendet', signed_storage_path: 's' }).haupt?.akt, 'zaa');
  const ohne = s({ status: 'heruntergeladen' });
  assert.equal(ohne.haupt?.akt, 'signieren');
  assert.ok(!ohne.neben.some((k) => k.akt === 'annahme-bestaetigen'), 'unsigniert steht die Annahme nicht daneben');
  assert.ok(ohne.mehr.some((k) => k.akt === 'annahme-bestaetigen'), 'aber sie geht nicht verloren');
});
