// Geprüft wird der rechnende und regelnde Teil von abrechnung-auswahl.js —
// nicht das Zeichnen. Die vier hier getesteten Funktionen sind die, bei denen
// ein Fehler Geld kostet statt nur hässlich auszusehen:
//
//   kassenanteil()  — die alte Podologie-Liste beschriftete eine Spalte
//                     „Kassenanteil" und zeigte darin die PATIENTEN-Zuzahlung.
//   podoSperren()   — Spiegel der Backend-Sperren; weicht sie ab, ist die
//                     Vorschau wertlos.
//   baueGruppen()   — dieselbe Kasse in zwei Fachbereichen sind ZWEI Dateien.
//   auswahlStand()  — die Zahl der Umschläge, die vor dem Klick dasteht.
//
// Dazu fünf Bauart-Tests, die aus `podologie-abrechnung.test.js` MITGEZOGEN
// sind (09.09.2026): die Eigenschaften, die sie schützen, sind mit dem Code
// hierher gewandert. Sie prüfen die Quelle, nicht das Verhalten — begründet
// dort, kurz: der Doppelklick-Schutz ist am heutigen Stand nicht mehr
// unterscheidungsfähig, die Ursache aber schon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kassenanteil, podoSperren, gruppenKey, baueGruppen, auswahlStand, imZeitraum,
         keineDokumentierteBehandlung, podoStrukturBlocker, podoBefundOhneBehandlung,
         preflightGruende, fehlerText, ansichtNachErstellung, zeigeIkKnopf, einstiegText, einstiegZahlen, positionenOhnePreis, frequenzHinweis }
  from './abrechnung-auswahl.js';
import { therapiefrequenzAusText } from '../api-backend/billing/dta/zhe-kennzeichen.js';

const quelle = readFileSync(new URL('./abrechnung-auswahl.js', import.meta.url), 'utf8');

test('kassenanteil zieht die Zuzahlung ab und wird nie negativ', () => {
  assert.equal(kassenanteil(100, 22.5), 77.5);
  assert.equal(kassenanteil(0, 0), 0);
  // Zuzahlung > Brutto kann bei der 10-Euro-Pauschale rechnerisch vorkommen;
  // eine negative Forderung gegen die Kasse gibt es nicht.
  assert.equal(kassenanteil(8, 10), 0);
  assert.equal(kassenanteil('1234.56', '34.56'), 1200);
  assert.equal(kassenanteil(null, undefined), 0);
});

test('podoSperren greift nur bei UI1/UI2', () => {
  assert.deepEqual(podoSperren({ diagnosegruppe: 'DF', icd10: ['E11.4'] }, ['78030']), []);
  assert.deepEqual(podoSperren({ diagnosegruppe: 'NF-a', icd10: [] }, ['78030']), []);
});

test('podoSperren: UI1 laesst nur L60.0 zu', () => {
  const g = podoSperren({ diagnosegruppe: 'UI1', icd10: ['M20.1'] }, []);
  assert.equal(g.length, 1);
  assert.match(g[0], /L60\.0/);
  assert.deepEqual(podoSperren({ diagnosegruppe: 'UI1', icd10: ['L60.0'] }, []), []);
  // Ohne ICD wird nicht geraten — lieber keine Regel als eine falsche.
  assert.deepEqual(podoSperren({ diagnosegruppe: 'UI2', icd10: [] }, []), []);
});

test('podoSperren: Befundpauschale ist bei Nagelspange nicht abrechenbar', () => {
  const g = podoSperren({ diagnosegruppe: 'UI2', icd10: ['L60.0'] }, ['78110', '78030']);
  assert.equal(g.length, 1);
  assert.match(g[0], /78030/);
  // Beide Sperren zugleich
  assert.equal(podoSperren({ diagnosegruppe: 'UI1', icd10: ['M20.1'] }, ['88030']).length, 2);
});

// ── podoBefundOhneBehandlung() — S1.6, Spiegel von
// api-backend/billing/dta/befundpauschale-regeln.js ────────────────────────

test('podoBefundOhneBehandlung greift NICHT bei UI1/UI2 (eigene Sperre)', () => {
  const v = { diagnosegruppe: 'UI1' };
  const behs = [{ behandlungsdatum: '2026-09-01', hpnr_codes: ['78030'] }];
  assert.deepEqual(podoBefundOhneBehandlung(v, behs), { hart: [], uebersteuerbar: [] });
});

test('podoBefundOhneBehandlung: 78030 ohne 78010/78020 am selben Tag ist hart', () => {
  const v = { diagnosegruppe: 'DF' };
  const behs = [{ behandlungsdatum: '2026-09-01', hpnr_codes: ['78030'] }];
  const r = podoBefundOhneBehandlung(v, behs);
  assert.equal(r.hart.length, 1);
  assert.match(r.hart[0], /78030/);
  assert.match(r.hart[0], /01\.09\./);
  assert.equal(r.uebersteuerbar.length, 0);
});

test('podoBefundOhneBehandlung: 78030 mit 78010 am selben Tag ist frei', () => {
  const v = { diagnosegruppe: 'NF-a' };
  const behs = [{ behandlungsdatum: '2026-09-01', hpnr_codes: ['78030', '78010'] }];
  assert.deepEqual(podoBefundOhneBehandlung(v, behs), { hart: [], uebersteuerbar: [] });
});

test('podoBefundOhneBehandlung: 78040 ganz ohne Behandlung ist uebersteuerbar, nicht hart', () => {
  const v = { diagnosegruppe: 'QF' };
  const behs = [{ behandlungsdatum: '2026-09-01', hpnr_codes: ['78040'] }];
  const r = podoBefundOhneBehandlung(v, behs);
  assert.equal(r.hart.length, 0);
  assert.equal(r.uebersteuerbar.length, 1);
});

test('podoBefundOhneBehandlung: 78040 an einem Tag, 78010 an anderem Tag ist frei', () => {
  const v = { diagnosegruppe: 'DF' };
  const behs = [
    { behandlungsdatum: '2026-09-01', hpnr_codes: ['78040'] },
    { behandlungsdatum: '2026-09-08', hpnr_codes: ['78010'] },
  ];
  assert.deepEqual(podoBefundOhneBehandlung(v, behs), { hart: [], uebersteuerbar: [] });
});

test('keineDokumentierteBehandlung: leer oder fehlend heisst blockiert', () => {
  assert.equal(keineDokumentierteBehandlung([]), true);
  assert.equal(keineDokumentierteBehandlung(undefined), true);
  assert.equal(keineDokumentierteBehandlung(['78030']), false);
});

test('podoStrukturBlocker: fehlender Patient, Arzt, Versichertennummer und Behandlung — alle vier gleichzeitig', () => {
  const v = { patient_id: null, arzt_id: null, versichertennummer: null, leads: {} };
  const gruende = podoStrukturBlocker(v, []);
  assert.equal(gruende.length, 4);
});

test('podoStrukturBlocker: vollstaendige Verordnung mit Behandlung ist sauber', () => {
  const v = {
    patient_id: 'p1', arzt_id: 'a1', versichertennummer: 'A123456789',
    leads: { last_name: 'Mustermann' },
  };
  assert.deepEqual(podoStrukturBlocker(v, ['78030']), []);
});

test('podoStrukturBlocker: Versichertennummer darf auch von der Kartei kommen', () => {
  const v = { patient_id: 'p1', arzt_id: 'a1', versichertennummer: null, leads: { last_name: 'X', versichertennummer: 'A1' } };
  assert.deepEqual(podoStrukturBlocker(v, ['78030']), []);
});

test('baueGruppen trennt dieselbe Kasse nach Fachbereich', () => {
  const zeilen = [
    { bereich: 'physio', id: 'a', ik: '101', brutto: 100, zuzahlung: 20 },
    { bereich: 'podo',   id: 'b', ik: '101', brutto: 50,  zuzahlung: 15 },
    { bereich: 'physio', id: 'c', ik: '101', brutto: 40,  zuzahlung: 10 },
  ];
  const g = baueGruppen(zeilen, (ik) => 'Kasse ' + ik);
  assert.equal(g.length, 2, 'zwei Gruppen = zwei Dateien = zwei Umschlaege');
  const phys = g.find(x => x.bereich === 'physio');
  const podo = g.find(x => x.bereich === 'podo');
  assert.equal(phys.key, gruppenKey('physio', '101'));
  assert.equal(phys.granularitaet, 'rezept');
  assert.equal(podo.granularitaet, 'kasse');
  assert.equal(phys.zeilen.length, 2);
  assert.equal(phys.brutto, 140);
  assert.equal(phys.zuzahlung, 30);
  assert.equal(phys.soll, 110);
  assert.equal(podo.soll, 35);
});

test('auswahlStand zaehlt Dateien, Zeilen und das Soll', () => {
  const g = baueGruppen([
    { bereich: 'physio', id: 'a', ik: '101', brutto: 100, zuzahlung: 20 },
    { bereich: 'physio', id: 'c', ik: '101', brutto: 40,  zuzahlung: 10 },
    { bereich: 'podo',   id: 'b', ik: '202', brutto: 50,  zuzahlung: 15 },
  ]);
  const podoKey = gruppenKey('podo', '202');

  assert.deepEqual(auswahlStand(g, new Set()), { gruppen: 0, zeilen: 0, soll: 0, iks: [] });

  // Physio waehlt einzelne Rezepte …
  const nurEins = auswahlStand(g, new Set(['a']));
  assert.equal(nurEins.gruppen, 1);
  assert.equal(nurEins.zeilen, 1);
  assert.equal(nurEins.soll, 80);

  // … die Podologie die ganze Kasse.
  const beides = auswahlStand(g, new Set(['a', 'c', podoKey]));
  assert.equal(beides.gruppen, 2);
  assert.equal(beides.zeilen, 3);
  assert.equal(beides.soll, 145);
  assert.deepEqual([...beides.iks].sort(), ['101', '202']);
});

test('auswahlStand nimmt eine Podologie-Gruppe nur ganz oder gar nicht', () => {
  const g = baueGruppen([
    { bereich: 'podo', id: 'b1', ik: '202', brutto: 50, zuzahlung: 15 },
    { bereich: 'podo', id: 'b2', ik: '202', brutto: 30, zuzahlung: 5 },
  ]);
  // Eine einzelne Zeilen-Id waehlt in der Podologie NICHTS aus — der
  // Gruppenschluessel ist dort der einzige Schalter.
  assert.equal(auswahlStand(g, new Set(['b1'])).gruppen, 0);
  assert.equal(auswahlStand(g, new Set([gruppenKey('podo', '202')])).zeilen, 2);
});

// ── Bauart (Quelltext) — mitgezogen aus podologie-abrechnung.test.js ────────

test('kein Zuhoerer haengt an #abAuswahlContent', () => {
  // Das Element steht statisch in dashboard.html; zeichne() tauscht nur sein
  // innerHTML. Ein hier registrierter Zuhoerer sammelt sich bei jedem
  // Neuzeichnen an — genau der Fehler vom 28.08.2026, der aus einem Klick
  // N Anfragen und N DTA-Dateien gemacht haette.
  const treffer = quelle.match(/getElementById\(\s*['"]abAuswahlContent['"]\s*\)\s*\??\.\s*addEventListener/g);
  assert.equal(treffer, null, 'An `document` haengen, delegiert — nicht an den Container.');
});

test('die Zuhoerer werden genau einmal registriert', () => {
  // Anders als in podologie-abrechnung.js stehen sie NICHT auf Modulebene,
  // sondern hinter einem Einmal-Riegel in _wireEinmal(). Grund: Modulebene
  // hiesse `document.addEventListener` beim Import — dann liesse sich diese
  // Datei in node nicht laden und die rechnenden Teile oben waeren untestbar.
  // Der Riegel gibt dieselbe Garantie.
  assert.ok(/let\s+_wired\s*=\s*false;/.test(quelle), 'Einmal-Riegel `_wired` fehlt.');
  assert.ok(/function\s+_wireEinmal\(\)\s*\{\s*\n\s*if\s*\(_wired\)\s*return;\s*\n\s*_wired\s*=\s*true;/.test(quelle),
    '_wireEinmal() muss beim zweiten Aufruf sofort zurueckkehren.');
  const registrierungen = (quelle.match(/document\.addEventListener\(/g) || []).length;
  assert.equal(registrierungen, 2, `Erwartet: je ein click- und ein change-Zuhoerer. Gefunden: ${registrierungen}.`);
});

test('die Erstellen-Knoepfe haben die zweite disabled-Bremse', () => {
  // Sie faengt einen Doppelklick ab, auch wenn die erste (`_st.busy`) haelt.
  assert.ok(/ab-erstellen-btn'\);\s*\n\s*if\s*\(einzeln\s*&&\s*!einzeln\.disabled\)/.test(quelle),
    'Einzel-Erstellen ohne disabled-Pruefung.');
  assert.ok(/#abSammelBtn'\);\s*\n\s*if\s*\(sammel\s*&&\s*!sammel\.disabled\)/.test(quelle),
    'Der Sammelknopf stoesst N Abrechnungen an — ohne die Bremse werden aus einem Doppelklick 2N Dateien.');
  assert.ok(/ab-fehler-btn'\);\s*\n\s*if\s*\(fehler\s*&&\s*!fehler\.disabled\)/.test(quelle),
    '"Trotzdem uebernehmen" ist ein eigener Netzaufruf und braucht dieselbe Bremse.');
});

test('der Sammellauf laeuft nacheinander, nicht parallel', () => {
  // Jede Anfrage leitet ihre Datennummer aus der Zahl der schon vorhandenen
  // abrechnung-Zeilen ab. Parallel gestartet lesen mehrere denselben Stand und
  // vergeben denselben Dateinamen — die Kasse ordnet dann nichts mehr zu.
  assert.ok(/for\s*\(\s*let\s+i\s*=\s*0;\s*i\s*<\s*gruppen\.length[\s\S]{0,900}?await\s+_sendeGruppe\(/.test(quelle),
    'Die Schleife muss jede Gruppe abwarten (await im Rumpf), kein Promise.all.');
  assert.ok(!/Promise\.all\([\s\S]{0,200}gruppen/.test(quelle),
    'Promise.all ueber die Gruppen wuerde doppelte Datennummern erzeugen.');
});

test('Podologie geht nur ueber create-podologie, Physio nur ueber create', () => {
  // Der Physio-Weg baut mit dem PHYSIO-Mapper (Positionsnummern statt
  // podologischer 78xxx-HPNR). Eine Verwechslung faellt erst als Absetzung auf.
  assert.ok(/g\.bereich === 'podo'\s*\n?\s*\?\s*`\$\{ctx\.apiBase\}\/billing\/abrechnung\/create-podologie`/.test(quelle),
    'Die Endpunktwahl muss am Fachbereich haengen, nicht an etwas anderem.');
});

// ── Die Gründe einer abgewiesenen Abrechnung ───────────────────────────────
//
// Live gefunden am 19.09.2026 (Podologie Nord): „Erstellen" scheiterte, auf
// dem Bildschirm stand „✕ DAV AOK Bayern — Preflight-Fehler." und sonst
// nichts. Die Begründung — fehlende Leitsymptomatik — kam im selben
// Antwortkörper mit, wurde aber nie gelesen.

test('preflightGruende: der Grund aus der 422-Antwort landet in der Liste', () => {
  const g = preflightGruende({
    error: 'Preflight-Fehler.',
    preflight: { ok: false, errors: [{
      code: 'V:01011', severity: 'error',
      where: 'prescription[0].verordnung.patLeitsymptomatik',
      message: 'Keine Leitsymptomatik angekreuzt — dann ist die patientenindividuelle Leitsymptomatik Pflicht.',
    }] },
  });
  assert.equal(g.length, 1);
  assert.match(g[0], /Keine Leitsymptomatik angekreuzt/);
  // Die laufende Nummer trennt zwei Verordnungen mit demselben Mangel.
  assert.match(g[0], /Verordnung 1/);
  assert.match(g[0], /V:01011/);
});

test('preflightGruende: zwei Verordnungen mit demselben Mangel bleiben zwei Zeilen', () => {
  const mangel = (i) => ({ code: 'P:01003', severity: 'error',
    where: `prescription[${i}].patient.nachname`, message: 'Nachname fehlt' });
  const g = preflightGruende({ preflight: { errors: [mangel(0), mangel(1)] } });
  assert.equal(g.length, 2);
  assert.match(g[0], /Verordnung 1/);
  assert.match(g[1], /Verordnung 2/);
});

test('preflightGruende: derselbe Befund doppelt wird einmal gezeigt', () => {
  const b = { code: 'F:01001', severity: 'error', where: 'absender.ik', message: 'Absender-IK fehlt' };
  assert.deepEqual(preflightGruende({ preflight: { errors: [b, { ...b }] } }),
    ['Absender-IK fehlt (absender.ik · F:01001)']);
});

test('preflightGruende: Warnungen nur, wenn es keinen Fehler gibt', () => {
  const fehler  = { code: 'F:01001', severity: 'error',   where: 'absender.ik', message: 'IK fehlt' };
  const warnung = { code: 'W:01', severity: 'warning', where: 'rechnung', message: 'Nur ein Hinweis' };
  // Abgewiesen wird wegen der Fehler — eine gemischte Liste liesse den
  // Anwender das Blockierende suchen.
  assert.deepEqual(preflightGruende({ preflight: { errors: [fehler], warnings: [warnung] } }),
    ['IK fehlt (absender.ik · F:01001)']);
  assert.deepEqual(preflightGruende({ preflight: { errors: [], warnings: [warnung] } }),
    ['Nur ein Hinweis (rechnung · W:01)']);
});

test('preflightGruende: ohne Preflight-Block bleibt es bei der blossen Meldung', () => {
  assert.deepEqual(preflightGruende({ error: 'Nicht angemeldet' }), []);
  assert.deepEqual(preflightGruende(null), []);
  assert.deepEqual(preflightGruende({ preflight: { errors: [{ code: 'X', where: 'y' }] } }), [],
    'ein Befund ohne Text ist keine Zeile');
});

test('fehlerText: nur das nackte „Preflight-Fehler." wird übersetzt', () => {
  assert.equal(fehlerText({ error: 'Preflight-Fehler.', preflight: { ok: false } }, 422),
    'Die Datei hätte die Prüfung der Annahmestelle nicht bestanden.');
  // Der Physio-Weg erklärt sich schon selbst — nicht anfassen.
  const physio = 'Abrechnung enthält Fehler, die vom DMRZ abgelehnt würden.';
  assert.equal(fehlerText({ error: physio, preflight: { ok: false } }, 422), physio);
  // Ohne Preflight-Block ist es ein anderer Fehler und bleibt wörtlich stehen.
  assert.equal(fehlerText({ error: 'Preflight-Fehler.' }, 422), 'Preflight-Fehler.');
  assert.equal(fehlerText({}, 500), 'HTTP 500');
});

test('die Gruende werden am Fehler weitergereicht, nicht verworfen', () => {
  // `throw new Error(json.error)` war die Ursache: der Aufrufer bekam
  // "Preflight-Fehler." und der Rest der Antwort fiel auf den Boden.
  assert.ok(/throw fehlerMitGruenden\(json, res\.status\)/.test(quelle),
    'Beide Netzaufrufe (_sendeGruppe, _uebersteuere) muessen die Gruende mitgeben.');
  assert.equal((quelle.match(/throw fehlerMitGruenden\(/g) || []).length, 2);
  assert.ok(!/throw new Error\(json\.error\s*\|\|/.test(quelle),
    'Kein Pfad darf die Begruendung wieder wegwerfen.');
});

test('imZeitraum: leer heisst alles, ohne Datum heisst raus', () => {
  assert.equal(imZeitraum('2026-03-15', '', ''), true);
  assert.equal(imZeitraum(null, '', ''), true, 'ohne Filter faellt niemand heraus');
  assert.equal(imZeitraum('2026-03-15', '2026-03-01', '2026-03-31'), true);
  assert.equal(imZeitraum('2026-02-28', '2026-03-01', ''), false);
  assert.equal(imZeitraum('2026-04-01', '', '2026-03-31'), false);
  // Ein Rezept ohne Ausstellungsdatum laesst sich keinem Lauf zuordnen —
  // stillschweigend mitzunehmen waere das Falsche (gkv-302, Ops #265).
  assert.equal(imZeitraum(null, '2026-03-01', ''), false);
});

// ── S1.12: Spiegel der zwei neuen harten Sperren ────────────────────────────

test('podoBefundOhneBehandlung: 78040 an zwei Tagen ist hart', () => {
  const v = { diagnosegruppe: 'DF' };
  const behs = [
    { behandlungsdatum: '2026-09-01', hpnr_codes: ['78040', '78010'] },
    { behandlungsdatum: '2026-09-08', hpnr_codes: ['78040', '78010'] },
  ];
  const r = podoBefundOhneBehandlung(v, behs);
  assert.equal(r.hart.length, 1);
  assert.match(r.hart[0], /mehrfach.*einmalig/);
});

test('podoBefundOhneBehandlung: 78040 und 78030 am selben Tag ist hart', () => {
  const v = { diagnosegruppe: 'DF' };
  const behs = [{ behandlungsdatum: '2026-09-01', hpnr_codes: ['78040', '78030', '78010'] }];
  const r = podoBefundOhneBehandlung(v, behs);
  assert.equal(r.hart.length, 1);
  assert.match(r.hart[0], /zusammen/);
});

test('ansichtNachErstellung: nur vollständiger Erfolg wechselt zu Bisherige', () => {
  assert.equal(ansichtNachErstellung(1, 0), 'bisherige');
  assert.equal(ansichtNachErstellung(3, 0), 'bisherige');
  assert.equal(ansichtNachErstellung(2, 1), null);
  assert.equal(ansichtNachErstellung(0, 2), null);
  assert.equal(ansichtNachErstellung(0, 0), null);
});

test('zeigeIkKnopf: nur bei ausdrücklichem Code IK_FEHLT', () => {
  assert.equal(zeigeIkKnopf({ code: 'IK_FEHLT' }), true);
  assert.equal(zeigeIkKnopf({ code: '' }), false);
  assert.equal(zeigeIkKnopf(new Error('Kein IK')), false);
  assert.equal(zeigeIkKnopf(null), false);
});

// ── podoHausbesuchSperren() — S2.6, Spiegel von api-backend/billing/dta/hausbesuch-regeln.js
import { podoHausbesuchSperren } from './abrechnung-auswahl.js';

test('podoHausbesuchSperren: Ja frei, Nein/leer blockiert 79933/79934', () => {
  const behs = [{ behandlungsdatum: '2026-09-10', hpnr_codes: ['78010', '79933'] }];
  assert.deepEqual(podoHausbesuchSperren({ hausbesuch: true }, behs), []);
  for (const hb of [false, null, undefined]) {
    const g = podoHausbesuchSperren({ hausbesuch: hb }, behs);
    assert.equal(g.length, 1);
    assert.match(g[0], /am 10.09.2026 nicht abrechenbar/);
  }
  assert.equal(podoHausbesuchSperren({ hausbesuch: false }, [{ behandlungsdatum: '2026-09-10', hpnr_codes: ['79934'] }]).length, 1);
  assert.deepEqual(podoHausbesuchSperren({ hausbesuch: false }, [{ behandlungsdatum: '2026-09-10', hpnr_codes: ['78010'] }]), []);
});

test('einstiegText: was nicht abgerechnet werden kann, zählt getrennt', () => {
  assert.equal(einstiegText({ zeilen: 0, soll: 0, klaeren: 0 }), 'Keine abrechnungsbereiten Verordnungen');
  assert.equal(einstiegText({ zeilen: 0, soll: 0, klaeren: 2 }), '2 zu klären');
  assert.match(einstiegText({ zeilen: 3, soll: 90, klaeren: 1 }), /^3 bereit · 1 zu klären · 90,00.€$/);
});

test('einstiegZahlen: gesperrte Zeilen und die Gruppe ohne Kostenträger sind nicht „bereit"', () => {
  const z = (/** @type {any} */ o) => ({ brutto: 100, zuzahlung: 10, ...o });
  assert.deepEqual(einstiegZahlen([
    { ik: '101', zeilen: [z({}), z({ blockiert: true })] },
    { ik: '__unknown__', zeilen: [z({})] },
  ]), { zeilen: 1, soll: 90, gesperrt: 2 });
});

test('serverBetraegeUebernehmen: ergänzendes Heilmittel zählt mit, bei Fehler bleibt die Browser-Rechnung', async () => {
  const { serverBetraegeUebernehmen } = await import('./abrechnung-auswahl.js');
  const zeile = (id, positionBekannt = true) => ({ id, positionBekannt, brutto: 177.78, zuzahlung: 27.76, soll: 150.02 });
  const zeilen = [zeile('a'), zeile('b'), zeile('c'), zeile('d', false)];
  const gefragt = [];
  await serverBetraegeUebernehmen(zeilen, async id => { gefragt.push(id); return { a: { brutto: 274.74, soll: 37.48 }, b: { ladefehler: {} }, c: { unbekannt: true, brutto: 1, soll: 1 } }[id]; });
  assert.deepEqual([zeilen[0].brutto, zeilen[0].zuzahlung, zeilen[0].soll], [274.74, 37.48, 237.26]);
  assert.equal(zeilen[1].soll, 150.02); assert.equal(zeilen[2].soll, 150.02);
  assert.deepEqual(gefragt.sort(), ['a', 'b', 'c']);
});

test('positionenOhnePreis: Ergo und Logo halten bei fremder, unbekannter oder preisloser Position an', () => {
  const liste = [{ x: 'X4102', preis: 59.27 }, { x: 'X4405', preis: null }, { x: 'X3103', preis: 76.06 }];
  const p = (bereich, code, sektor = 'physiotherapy', extra = {}) => positionenOhnePreis({ therapie_bereich: bereich, heilmittel_position: code, ...extra }, sektor, liste);
  for (const code of ['X4102', '54102', '64102', '84102']) assert.deepEqual(p('ergo', code), [], code);
  for (const code of ['X3103', '33103', '63103', '83103']) assert.deepEqual(p('stimme', code), [], code);
  for (const code of ['X0501', '24102', 'X4405', '54999']) assert.deepEqual(p('ergo', code), [code], code);
  assert.deepEqual(p('stimme', '54102'), ['54102']);
  // Bereich fehlt an der Verordnung → Sektor der Praxis
  assert.deepEqual(p(null, 'X9999', 'logopaedie'), ['X9999']);
  assert.deepEqual(p('', 'X9999', 'ergotherapie'), ['X9999']);
  // Jede Zeile einer Verordnung mit mehreren Heilmitteln zählt
  assert.deepEqual(p('ergo', 'X4102', undefined, { heilmittel_items: [{ code: 'X4102' }, { code: 'X4999' }] }), ['X4999']);
  // Liste nicht geladen: nichts geht mit 0 € hinaus
  assert.deepEqual(positionenOhnePreis({ therapie_bereich: 'ergo', heilmittel_position: 'X4102' }, 'ergotherapie', []), ['X4102']);
});

test('positionenOhnePreis: Physio, Podologie und Altsektoren bleiben unverändert auswählbar', () => {
  for (const [bereich, sektor] of [['physio', 'ergotherapie'], ['podo', 'podologie'], [null, 'physiotherapy'], [null, 'praxis'], [null, undefined]]) {
    assert.deepEqual(positionenOhnePreis({ therapie_bereich: bereich, heilmittel_position: 'X9999' }, sektor, []), [], `${bereich}/${sektor}`);
  }
  assert.match(quelle, /zz\.erbracht === 0 \|\| ohnePreis\.length > 0/, 'die Sperre hängt an blockiert');
});

test('Fall 29 bis 31 · Frequenz: Auswahl und Server halten bei denselben Texten mit demselben Satz an', () => {
  for (const frequenz of ['2x täglich', 'täglich 2x', 'mehrmals täglich', '2-3x am Tag', 'täglich, bis zu mehreren Einheiten pro Tag', 'Täglich', '1x täglich', '1-3x pro Woche', '', null]) {
    let halt = null, wert = null;
    try { wert = therapiefrequenzAusText(frequenz); } catch (e) { halt = e.message; }
    for (const bereich of ['physio', 'ergo', 'stimme', 'logo', null]) {
      const h = frequenzHinweis({ therapie_bereich: bereich, frequenz }, bereich ? null : 'physiotherapie');
      assert.equal(h?.art === 'stop' ? h.text : null, halt, `${bereich}: ${frequenz}`);
      assert.equal(h?.art === 'warn', wert === '7', `${bereich}: ${frequenz}`);
    }
    for (const [bereich, sektor] of [['podo', 'physiotherapie'], [null, 'podologie']]) assert.equal(frequenzHinweis({ therapie_bereich: bereich, frequenz }, sektor), null);
  }
  assert.equal(frequenzHinweis({ therapie_bereich: null, frequenz: 'täglich' }, 'logopaedie').text,
    '‚Täglich‘ geht als 7 Behandlungen pro Woche in die Kassendatei. Eine amtliche Festlegung dazu gibt es noch nicht.');
});

test('R3: nennt der Server eine Zuzahlung, steht an der Zeile nicht mehr „befreit“', async () => {
  const { serverBetraegeUebernehmen } = await import('./abrechnung-auswahl.js');
  const zeile = (id, fachbereich) => ({ id, fachbereich, positionBekannt: true, befreit: true, brutto: 100, zuzahlung: 0, soll: 100 });
  const zeilen = [zeile('a', 'physio'), zeile('b', 'logo'), zeile('c', 'physio')];
  await serverBetraegeUebernehmen(zeilen, async id => ({ a: { brutto: 100, soll: 20 }, b: { datei: { brutto: 100, zuzahlung: 20 } }, c: { brutto: 100, soll: 0 } }[id]));
  assert.deepEqual(zeilen.map(z => z.befreit), [false, false, true]);
});

test('R1: der Halt zum fehlenden Geburtsdatum steht an der Zeile von „Neue Abrechnung“', async () => {
  const { serverBetraegeUebernehmen } = await import('./abrechnung-auswahl.js');
  const z = { id: 'a', fachbereich: 'logo', positionBekannt: true, brutto: 1, zuzahlung: 1, soll: 1 };
  await serverBetraegeUebernehmen([z], async () => ({ ladefehler: { code: 'LOGO_GEBURTSDATUM_FEHLT', message: 'Geburtsdatum fehlt.' } }));
  assert.equal(z.betragGrund, 'Geburtsdatum fehlt.');
});

test('Gruppe ohne Gruppentermin oder ohne Abschluss: „Neue Abrechnung“ zeigt den Satz statt eines Betrags', async () => {
  const { serverBetraegeUebernehmen, betragFehltHtml } = await import('./abrechnung-auswahl.js');
  for (const code of ['LOGO_GRUPPE_OHNE_TERMIN', 'LOGO_GRUPPE_OHNE_ABSCHLUSS']) {
    const z = { id: 'a', fachbereich: 'logo', positionBekannt: true, brutto: 34.24, zuzahlung: 3.42, soll: 30.82 };
    await serverBetraegeUebernehmen([z], async () => ({ ladefehler: { code, message: 'Gruppentherapie verordnet.' } }));
    assert.deepEqual([z.betragFehlt, z.brutto, z.betragGrund], [true, 0, 'Gruppentherapie verordnet.']);
    assert.match(betragFehltHtml(z, (s) => s), /Gruppentherapie verordnet\./);
  }
});

test('390 px: Hinweis und Halt stehen in einer eigenen Zeile unter der Verordnung, Farbe aus der Variable', async () => {
  const { readFileSync } = await import('node:fs');
  const quelle = readFileSync(new URL('./abrechnung-auswahl.js', import.meta.url), 'utf8');
  assert.match(quelle, /class="ab-zeile-meldung"[\s\S]{0,200}colspan="\$\{spalten\}"[\s\S]{0,200}hinweiseHtml\(z\)\}\$\{betragFehltHtml\(z\)\}/);
  assert.doesNotMatch(quelle, /#b45309[^\n]*\n[^\n]*h\.text|h\.art === 'stop'[^}]*#b45309/);
  assert.match(quelle, /h\.art === 'stop' \? 'var\(--danger\)' : 'var\(--warning-text\)'/);
  const css = readFileSync(new URL('../dashboard.css', import.meta.url), 'utf8');
  assert.match(css, /\.ab-gruppe-detail\s*\{[^}]*container-type:\s*inline-size/);
  assert.match(css, /\.ab-zeile-meldung\s*>\s*td\s*>\s*div\s*\{[^}]*position:\s*sticky[^}]*width:\s*100cqw/);
});
