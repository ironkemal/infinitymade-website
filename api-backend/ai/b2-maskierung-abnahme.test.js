// B2 Abnahme- & Benchmark-Suite:
// 1) Separater Held-out-Testdatensatz (Praxis-E-Mails mit Vorstellungen, Signaturen, ICD-10, GKV/PKV, patients-Namen)
// 2) 100 normale synthetische Praxis-E-Mails: >= 95/100 nicht fälschlich blockiert
// 3) Performance-Benchmark mit 20.000 Mandantennamen im Wörterbuch

import test from 'node:test';
import assert from 'node:assert/strict';
import { createMaskingContext, maskPII, maskMessages, scanneReste, scanOutputPII } from './pii-mask.js';

const HELD_OUT_MAILS = [
  {
    id: 'ho-01',
    dict: ['Sabine Keller'],
    text: 'Hallo, ich bin Mehmet Demirci und möchte meinen Termin am 18.12.2026 verschieben. Rückruf bitte unter 0171 9823412.',
    mustHide: ['Mehmet Demirci', '0171 9823412']
  },
  {
    id: 'ho-02',
    dict: [],
    text: 'Guten Tag, mein Name ist Leyla Kaya. Ich bin bei der AOK Rheinland/Hamburg versichert, Diagnose M54.5.\nViele Grüße\nLeyla Kaya',
    mustHide: ['Leyla Kaya', 'AOK Rheinland/Hamburg', 'M54.5']
  },
  {
    id: 'ho-03',
    dict: ['Tobias Lindner'],
    text: 'Hallo Tobias, wir bestätigen den Termin am 22.01.2027 um 09:30 Uhr.\nMit freundlichen Grüßen\nIhr Praxisteam',
    mustHide: ['Tobias'],
    mustKeep: ['Ihr Praxisteam', '22.01.2027', '09:30']
  },
  {
    id: 'ho-04',
    dict: [],
    text: 'Sehr geehrtes Team, ich heiße Jonas Richter. Meine KVNR ist B987654321, Kasse: Techniker Krankenkasse, Befund E11.90G.',
    mustHide: ['Jonas Richter', 'B987654321', 'Techniker Krankenkasse', 'E11.90G']
  },
  {
    id: 'ho-05',
    dict: [],
    text: 'Bitte Rechnung an Debeka und Beihilfe senden, ICD-10: L60.0 R.\nHerzliche Grüße\nKatrin Brandt',
    mustHide: ['Debeka', 'Beihilfe', 'L60.0 R', 'Katrin Brandt']
  },
  {
    id: 'ho-06',
    dict: ['Nadine Hoffmann'],
    text: 'Nadine Hoffmann wohnt in der Lindenstr. 14, 53721 Siegburg und ist bei der Barmer.',
    mustHide: ['Nadine Hoffmann', 'Lindenstr. 14', '53721 Siegburg', 'Barmer']
  },
  {
    id: 'ho-07',
    dict: [],
    text: 'Rückfrage von Frau Tuğba Aydın, geboren 14.05.1978, E-Mail tugba.aydin@post.example, DAK-Gesundheit.',
    mustHide: ['Tuğba Aydın', '14.05.1978', 'tugba.aydin@post.example', 'DAK-Gesundheit']
  },
  {
    id: 'ho-08',
    dict: [],
    text: 'Hier schreibt Miriam Schulz wegen der Verordnung (ICD-10: I10) bei der IKK classic.',
    mustHide: ['Miriam Schulz', 'I10', 'IKK classic']
  },
  {
    id: 'ho-09',
    dict: [],
    text: 'Überweisung von Dr. med. Carsten Berg für Signal Iduna, IBAN DE89370400440532013000.\nLG\nHeike Sommer',
    mustHide: ['Carsten Berg', 'Signal Iduna', 'DE89370400440532013000', 'Heike Sommer']
  },
  {
    id: 'ho-10',
    dict: ['Marek Zielinski'],
    text: 'Terminanfrage für Marek Zielinski (BKK VBU, Diagnose S83.5). Bitte per Mail an marek.z@example.org antworten.',
    mustHide: ['Marek Zielinski', 'BKK VBU', 'S83.5', 'marek.z@example.org']
  },
  {
    id: 'ho-11',
    dict: [],
    text: 'Guten Tag,\nich bin Claudia Weber-Klein und versichert bei der Allianz Private Krankenversicherung.\nBeste Grüße\nClaudia Weber-Klein',
    mustHide: ['Claudia Weber-Klein', 'Allianz Private Krankenversicherung']
  },
  {
    id: 'ho-12',
    dict: ['Kunde'],
    text: 'Bitte Herrn Kunde für Dienstag eintragen, Kasse HUK-COBURG, Diagnose F32.1.',
    mustHide: ['Kunde', 'HUK-COBURG', 'F32.1']
  },
  {
    id: 'ho-13',
    dict: [],
    text: 'Hallo Sandra, bitte bringen Sie Ihre Karte der Knappschaft mit.\nViele Grüße\nDas Team der Praxis',
    mustHide: ['Sandra', 'Knappschaft'],
    mustKeep: ['Das Team der Praxis']
  },
  {
    id: 'ho-14',
    dict: [],
    text: 'Rechnungsklärung mit der AXA und Barmenia zu M51.2.\nMit besten Grüßen\nStefan Vogel',
    mustHide: ['AXA', 'Barmenia', 'M51.2', 'Stefan Vogel']
  },
  {
    id: 'ho-15',
    dict: ['Elif Arslan'],
    text: 'Falls Sie noch Unterlagen für Elif Arslan (DKV, SVLFG) benötigen, rufen Sie bitte 02241/889900 an.',
    mustHide: ['Elif Arslan', 'DKV', 'SVLFG', '02241/889900'],
    mustKeep: ['Falls Sie']
  }
];

test('B2 Held-out-Set: hohe Maskierungsquote und 0 Roundtrip-Fehler auf ungesehenen Praxis-E-Mails', () => {
  let totalItems = 0;
  let maskedItems = 0;
  for (const c of HELD_OUT_MAILS) {
    const res = maskPII(c.text, { mandantNamen: c.dict, maskDiagnoseUndKasse: true });
    assert.equal(res.unmask(res.masked), c.text, `Roundtrip fehlgeschlagen bei ${c.id}`);
    for (const secret of c.mustHide) {
      totalItems++;
      if (!res.masked.includes(secret)) maskedItems++;
      else assert.fail(`Held-out Leak in ${c.id}: "${secret}" blieb sichtbar in "${res.masked}"`);
    }
    for (const keep of c.mustKeep || []) {
      assert.ok(res.masked.includes(keep), `Falsch maskiert in ${c.id}: "${keep}" fehlt in "${res.masked}"`);
    }
  }
  assert.equal(maskedItems, totalItems);
  assert.ok(totalItems >= 35);
});

test('B2 Fehlalarm-Gate: >= 95 von 100 normalen synthetischen Praxis-E-Mails werden nicht fälschlich blockiert', () => {
  // Realistisches Mandantenwörterbuch inkl. heikler Namen (Kunde, Dieter, Koch, Klein, Wolf, Sommer, Lang, Berg)
  const dict = [
    'Kunde', 'Dieter', 'Koch', 'Klein', 'Wolf', 'Sommer', 'Lang', 'Berg', 'Bauer', 'Weber',
    ...Array.from({ length: 490 }, (_, i) => `Mustervorname${i} Musternachname${i}`)
  ];

  const bausteineAnrede = [
    'Guten Tag,',
    'Sehr geehrte Damen und Herren,',
    'Hallo zusammen,',
    'Liebe Patientinnen und Patienten,',
    'Guten Morgen,'
  ];
  const bausteineText = [
    'vielen Dank für Ihre Anfrage. Falls Sie einen anderen Termin wünschen, melden Sie sich gerne telefonisch.',
    'wir bestätigen Ihren nächsten Behandlungstermin am 18.01.2027 um 10:30 Uhr. Bitte bringen Sie ein Handtuch mit.',
    'für unsere Kunden bieten wir ab nächster Woche auch Termine am frühen Morgen an dieser Stelle an.',
    'leider müssen wir Ihren Termin am 22.02.2027 krankheitsbedingt verschieben. Bitte nennen Sie uns zwei Ausweichtermine.',
    'bitte denken Sie daran, zum nächsten Termin eine gültige Heilmittelverordnung mitzubringen.',
    'unsere Praxis bleibt vom 03.08.2027 bis 14.08.2027 wegen Betriebsurlaub geschlossen.',
    'falls Ihre Verordnung bald endet, sprechen Sie bitte rechtzeitig mit Ihrer Ärztin oder Ihrem Arzt.',
    'wir haben aktuell wieder freie Kapazitäten für Physiotherapie und Podologie am Dienstagnachmittag.',
    'vielen Dank für Ihre pünktliche Rückmeldung. Der Termin am 11.03.2027 um 14:00 Uhr ist fest für Sie reserviert.',
    'bitte beachten Sie, dass Terminabsagen mindestens 24 Stunden vorher erfolgen sollten.',
    'bereits am Montag können wir mit der neuen Behandlungsserie beginnen.',
    'montags vormittag sowie donnerstags nachmittag stehen aktuell noch freie Behandlungszeiten zur Verfügung.',
    'die Rechnung für die letzte Behandlung erhalten Sie wie vereinbart zum Monatsende.',
    'falls Sie Rückfragen zur Zuzahlung oder Befreiung haben, helfen wir am Empfang jederzeit gerne weiter.',
    'unsere telefonischen Sprechzeiten sind werktags von 08:00 bis 13:00 Uhr.',
    'für Neupatienten planen wir beim ersten Termin etwas mehr Zeit für das Aufnahmegespräch ein.',
    'bitte erscheinen Sie fünf Minuten vor Behandlungsbeginn, damit wir pünktlich starten können.',
    'ebenfalls Ihre Versichertenkarte bitten wir beim Ersttermin kurz vorzulegen.',
    'sollten sich Ihre Beschwerden vor dem Termin deutlich verschlechtern, geben Sie uns bitte kurz Bescheid.',
    'wir freuen uns auf Ihren Besuch in unserer Praxis und wünschen bis dahin eine gute Woche.'
  ];
  const bausteineGruss = [
    'Mit freundlichen Grüßen\nIhr Praxisteam',
    'Viele Grüße\nDas Team der Praxis',
    'Herzliche Grüße\nIhre Physiotherapie',
    'Beste Grüße\nIhr Empfangsteam',
    'Freundliche Grüße\nIhre Podologie'
  ];

  let nichtBlockiert = 0;
  let unveraendert = 0;
  const ctx = createMaskingContext({ mandantNamen: dict, maskDiagnoseUndKasse: true });

  for (let i = 0; i < 100; i++) {
    const anrede = bausteineAnrede[i % bausteineAnrede.length];
    const text = bausteineText[i % bausteineText.length];
    const gruss = bausteineGruss[Math.floor(i / 20) % bausteineGruss.length];
    const mail = `${anrede}\n\n${text}\n\n${gruss}`;

    const masked = maskPII(mail, { ctx, maskDiagnoseUndKasse: true });
    const reste = scanneReste(masked.masked, dict);
    const outCheck = scanOutputPII(mail, new Map(), { dictionary: dict });
    if (reste.length === 0 && outCheck.safe) {
      nichtBlockiert++;
    }
    if (masked.masked === mail) {
      unveraendert++;
    }
  }
  ctx.clear();

  assert.ok(nichtBlockiert >= 95, `Erwartet >= 95/100 nicht blockierte normale Mails, erhalten: ${nichtBlockiert}/100`);
  assert.ok(unveraendert >= 95, `Erwartet >= 95/100 unveränderte normale Mails, erhalten: ${unveraendert}/100`);
});

test('B2 Performance-Benchmark: 20.000 echte Umlaut-Mandantennamen (inkl. NFD & scanOutputPII) bleiben schnell und treffsicher', () => {
  const dict20k = Array.from({ length: 20_000 }, (_, i) => `Bärbel${i} Schröder${i}`);
  dict20k[0] = 'Jürgen Müller';
  dict20k[19_999] = 'Tuğba Öztürk';

  const t0 = performance.now();
  const cpu0 = process.cpuUsage();
  const ctx = createMaskingContext({ mandantNamen: dict20k, maskDiagnoseUndKasse: true });
  const sampleMails = Array.from({ length: 10 }, (_, idx) => (
    idx === 0
      // NFD-Eingabetext (z. B. Copy-Paste aus Apple Mail: Mu\u0308ller)
      ? `Guten Tag,\nbitte verschieben Sie den Termin von Ju\u0308rgen Mu\u0308ller (AOK, U07.1, L60.0 G R) auf den 20.01.2027.\nViele Gruesse\n\nIhr Praxisteam`
      : `Guten Tag,\nbitte verschieben Sie den Termin von ${idx % 2 === 0 ? 'Jürgen Müller' : 'Tuğba Öztürk'} (AOK, M54.5) auf den 20.01.2027.\nViele Grüße\nIhr Praxisteam`
  ));

  for (const mail of sampleMails) {
    const r = maskPII(mail, { ctx, maskDiagnoseUndKasse: true });
    assert.ok(!r.masked.includes('Müller'));
    assert.ok(!r.masked.includes('Mu\u0308ller'));
    assert.ok(!r.masked.includes('Öztürk'));
    assert.ok(!r.masked.includes('AOK'));
    assert.ok(!r.masked.includes('M54.5'));
    assert.ok(!r.masked.includes('U07.1'));
    assert.ok(!r.masked.includes('L60.0 G R'));
    assert.ok(r.masked.includes('Ihr Praxisteam'));
    assert.equal(r.unmask(r.masked), mail);
    assert.equal(r.befunde.length, 0);
  }

  const msgRes = maskMessages([{ role: 'user', content: sampleMails[1] }], { ctx });
  assert.ok(!String(msgRes.messages[0].content).includes('Öztürk'));
  assert.equal(msgRes.befunde.length, 0);

  // Auch scanOutputPII auf 20.000 Umlaut-Namen messen (safe + Leak-Erkennung)
  const nameIndex = ctx.getNameIndex ? ctx.getNameIndex() : null;
  const outSafe = scanOutputPII('Ihr Termin am 20.01.2027 ist bestätigt.\n\nViele Grüße\nEmpfangsteam', new Map(), { dictionary: dict20k, nameIndex });
  assert.equal(outSafe.safe, true);
  const outLeak = scanOutputPII('Rückmeldung für Tuğba Öztürk', new Map(), { dictionary: dict20k, nameIndex });
  assert.equal(outLeak.safe, false);

  const cpuDiff = process.cpuUsage(cpu0);
  const cpuMs = (cpuDiff.user + cpuDiff.system) / 1000;
  const elapsedMs = performance.now() - t0;
  ctx.clear();

  // Isoliert ~0,8 s CPU-Zeit; CPU-Budget 5 s erkennt O(N)-Regressionen (> 60 s) zuverlässig ohne Wall-Clock-Flakes unter Parallellast.
  assert.ok(cpuMs < 5000, `20.000-Umlaut-Namen-Benchmark CPU-Zeit zu hoch: ${Math.round(cpuMs)} ms (wall: ${Math.round(elapsedMs)} ms)`);
  assert.ok(elapsedMs < 20000, `20.000-Umlaut-Namen-Benchmark Wall-Clock zu hoch: ${Math.round(elapsedMs)} ms`);
});
