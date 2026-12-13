import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { baueAnfrageKiAuftrag, baueAnfrageKiKontakte, erstelleAnfrageKiEntwurf, baueGrundAnweisung } from './anfrage-nachricht.js';

test('baueAnfrageKiAuftrag enthaelt Patient, Leistung, Zeitwunsch und Anweisung', () => {
  const intent = baueAnfrageKiAuftrag({
    req: {
      patients: { vorname: 'Erika', nachname: 'Muster' },
      services: { title: 'Podologische Komplexbehandlung' },
      notizen: 'Zeit: Mo, Mi · Vormittag\nWie bald: So bald wie möglich\nFreitext',
    },
    anweisung: 'Dienstag 10 Uhr vorschlagen',
    aktuellerText: '',
  });
  assert.match(intent, /Erika Muster/);
  assert.match(intent, /Podologische Komplexbehandlung/);
  assert.match(intent, /Zeit: Mo, Mi · Vormittag/);
  assert.match(intent, /Dienstag 10 Uhr vorschlagen/);
});

test('booking-request.html fragt bevorzugte Wochentage statt Kalenderdatum', () => {
  const html = readFileSync(new URL('../booking-request.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="prefDaysGrid"'), 'Wochentags-Auswahl muss vorhanden sein');
  assert.ok(html.includes('id="prefDaytimeGrid"'), 'Tageszeit-Auswahl muss vorhanden sein');
  assert.equal(html.includes('id="calGrid"'), false, 'Kalender-Datumswahl soll entfernt sein');
});

test('dashboard.js benennt Ablehnen in Anderer Termin um', () => {
  const js = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  assert.ok(js.includes("anfragen_ablehnen: 'Anderer Termin'"));
});

test('Befund D: baueAnfrageKiKontakte liefert Name und Telefon auch ohne E-Mail für deterministisches PII-Masking', () => {
  const nurTel = baueAnfrageKiKontakte({
    requestId: 'req-1',
    req: { patients: { vorname: 'Erika', nachname: 'Muster', telefon: '0170 1234567' } },
  });
  assert.deepEqual(nurTel, [{
    id: 'req-1',
    name: 'Erika Muster',
    email: '',
    phone: '0170 1234567',
    notes: '',
  }]);
  assert.deepEqual(baueAnfrageKiKontakte({ requestId: 'req-2', req: { patients: {} } }), []);
});

test('Befund D: erstelleAnfrageKiEntwurf nutzt requestKiTask inkl. 409 KI_RUECKFRAGE-Dialog und Retry', async () => {
  const expiresAt = Date.now() + 120000;
  const challengeId = `${'a'.repeat(64)}.${expiresAt}`;
  let fetchCalls = 0;
  let dialogCalls = 0;
  const fetchImpl = async (_url, opts) => {
    fetchCalls++;
    const body = JSON.parse(opts.body);
    assert.equal(body.contacts[0].name, 'Erika Muster');
    assert.equal(body.contacts[0].phone, '0170 1234567');
    if (fetchCalls === 1) {
      return {
        ok: false,
        status: 409,
        json: async () => ({
          success: false,
          code: 'KI_RUECKFRAGE',
          challengeId,
          expiresAt,
          candidates: [{ id: 'c1', text: 'Muster', type: 'NAME' }],
        }),
      };
    }
    assert.deepEqual(body.ki_confirmation, {
      challengeId,
      choices: [{ id: 'c1', action: 'maskieren' }],
    });
    return {
      ok: true,
      status: 200,
      json: async () => ({ success: true, draft: { body: 'Sehr geehrte Frau Muster, wir schlagen Dienstag 10 Uhr vor.' } }),
    };
  };

  const text = await erstelleAnfrageKiEntwurf({
    requestId: 'req-1',
    req: { patients: { vorname: 'Erika', nachname: 'Muster', telefon: '0170 1234567' } },
    anweisung: 'Dienstag 10 Uhr vorschlagen',
    currentProfile: { role: 'owner', business_name: 'Praxis Test', sector: 'podologie' },
    apiBase: '/api/ai',
    getToken: async () => 'synthetic-token',
    getKiConfig: async () => ({
      effective: true,
      mode: 'direkt',
      capabilities: { freeText: true, mailDraft: true, appointmentDraft: true },
    }),
    fetchImpl,
    zeigeDialog: async () => {
      dialogCalls++;
      return { choices: [{ id: 'c1', action: 'maskieren' }] };
    },
  });

  assert.equal(fetchCalls, 2);
  assert.equal(dialogCalls, 1);
  assert.match(text, /Dienstag 10 Uhr/);
});

test('Nachricht an Anfrage: erst Prüfansicht, Speichern/Mail-Öffnen erst nach Bestätigung', () => {
  const js = readFileSync(new URL('./anfrage-nachricht.js', import.meta.url), 'utf8');
  const confirm = js.slice(js.indexOf('onConfirm: async'));
  const pruef = confirm.indexOf('pruefView?.hidden');
  assert.ok(pruef > 0, 'Prüfschritt fehlt');
  assert.ok(confirm.indexOf('return false', pruef) < confirm.indexOf('/booking-request/message'), 'POST darf erst nach dem Prüfschritt kommen');
  assert.ok(confirm.indexOf('/booking-request/message') < confirm.indexOf('mailEntwurfOeffnen'), 'Mail erst nach dem Speichern öffnen');
  assert.match(js, /Bestätigen & E-Mail öffnen/);
});

test('Bestätigen zeigt Warnungen des Servers (weiche Konflikte) statt sie zu verschweigen', () => {
  const js = readFileSync(new URL('./anfrage-bearbeiten.js', import.meta.url), 'utf8');
  assert.match(js, /json\.warnungen/);
  assert.match(js, /bitte beachten/);
});

test('KI-Auftrag verbietet Anrede/Gruß/Signatur, weil der Server sie ergänzt', () => {
  const intent = baueAnfrageKiAuftrag({ req: { patients: { vorname: 'Erika', nachname: 'Muster' } }, anweisung: 'Termin vorschlagen' });
  assert.match(intent, /KEINE Anrede, KEINE Grußformel, KEINE Signatur/);
});

test('erstelleAnfrageKiEntwurf entfernt Anrede und Gruß, die das Modell trotzdem schreibt', async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ success: true, draft: { body: 'Sehr geehrte/r Erika Muster,\n\nwir bieten Ihnen Dienstag an.\n\nMit freundlichen Grüßen\nIhr Praxisteam' } }),
  });
  const text = await erstelleAnfrageKiEntwurf({
    requestId: 'req-9',
    req: { patients: { vorname: 'Erika', nachname: 'Muster' } },
    currentProfile: { role: 'owner', business_name: 'Praxis Test' },
    apiBase: '/api/ai',
    getToken: async () => 't',
    getKiConfig: async () => ({ effective: true, mode: 'direkt', capabilities: { freeText: true, mailDraft: true } }),
    fetchImpl,
  });
  assert.equal(text, 'wir bieten Ihnen Dienstag an.');
});

test('Prüfansicht zeigt die Server-Anrede (baueMailVorschau) statt des rohen Textes', () => {
  const js = readFileSync(new URL('./anfrage-nachricht.js', import.meta.url), 'utf8');
  assert.match(js, /anfPruefText'\)\.textContent = baueMailVorschau\(\{ text, vorname: pat\.vorname \}\)/);
});

test('erstelleAnfrageKiEntwurf gibt geprüfte Slots (auch leer) im Payload mit, ohne slots bleibt das Feld weg', async () => {
  const bodies = [];
  const fetchImpl = async (_url, opts) => {
    bodies.push(JSON.parse(opts.body));
    return { ok: true, status: 200, json: async () => ({ success: true, draft: { body: 'Text' } }) };
  };
  const basis = {
    requestId: 'r', req: { patients: { vorname: 'Erika', nachname: 'Muster' } },
    currentProfile: { role: 'owner', business_name: 'P' }, apiBase: '/api/ai', getToken: async () => 't', fetchImpl,
    getKiConfig: async () => ({ effective: true, mode: 'direkt', capabilities: { freeText: true, mailDraft: true } }),
  };
  await erstelleAnfrageKiEntwurf({ ...basis, slots: [{ label: 'Dienstag, 08.12., 09:30 Uhr' }] });
  await erstelleAnfrageKiEntwurf({ ...basis, slots: [] });
  await erstelleAnfrageKiEntwurf({ ...basis });
  assert.deepEqual(bodies[0].slots, [{ label: 'Dienstag, 08.12., 09:30 Uhr' }]);
  assert.deepEqual(bodies[1].slots, []);
  assert.equal('slots' in bodies[2], false);
});

test('KI-Klick lädt die Slots über ladeSlotsFuerAnfrage und fängt Fehler ab', () => {
  const js = readFileSync(new URL('./anfrage-nachricht.js', import.meta.url), 'utf8');
  assert.match(js, /ladeSlotsFuerAnfrage\(\{ req, API \}\)\.catch\(\(\) => \[\]\)/);
  assert.match(js, /const slots = await holeSlots\(\);/);
});

test('Prüfansicht warnt (ohne zu sperren) vor Zeiten, die nicht aus geprüften Quellen stammen', () => {
  const js = readFileSync(new URL('./anfrage-nachricht.js', import.meta.url), 'utf8');
  assert.match(js, /id="anfZeitWarnung"/);
  assert.match(js, /pruefeGenannteZeiten\(\{/);
  assert.match(js, /Nicht im Kalender geprüft/);
  const confirm = js.slice(js.indexOf('onConfirm: async'));
  const warnPos = confirm.indexOf('Nicht im Kalender geprüft');
  const pruefReturn = confirm.indexOf('return false;', warnPos);
  const speichern = confirm.indexOf('/booking-request/message');
  assert.ok(warnPos > 0 && pruefReturn > warnPos && pruefReturn < speichern, 'Warnung steht in Schritt 1 vor dem Speichern, kein Abbruch vor return');
  assert.ok(!/unbekannt\.length\)\s*return false/.test(confirm), 'Warnung darf das Senden nicht blockieren');
});

test('Ablehnen-Grund: Anweisung verlangt kurzen höflichen Grund ohne Gesundheitsangaben und ohne Termine', () => {
  const a = baueGrundAnweisung('  Therapeutin im Urlaub ');
  assert.match(a, /Stichwort: Therapeutin im Urlaub$/);
  assert.match(a, /Keine Gesundheitsangaben/);
  assert.match(a, /keine Termine nennen/);
});

test('Ablehnen-Dialog bindet mountMailKi (verbessern, kuerzen) direkt in anfrage-bearbeiten.js ein, ohne dass dashboard.js wächst', () => {
  const js = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const decline = js.slice(js.indexOf('async function declineAnfrage'), js.indexOf('function initAnfragenPanel'));
  assert.match(decline, /await oeffneAnfrageAblehnen\(\{ requestId, req, tl: T\.de \}\)/);
  const ab = readFileSync(new URL('./anfrage-bearbeiten.js', import.meta.url), 'utf8');
  assert.match(ab, /mountMailKi\([\s\S]*aktionen: \['verbessern', 'kuerzen'\]/);
});

test('Ablehnen-Grund: KI-Aufruf mit leerer Slot-Liste (keine erfundenen Termine) und Zeichenlimit', () => {
  const js = readFileSync(new URL('./anfrage-nachricht.js', import.meta.url), 'utf8');
  const fn = js.slice(js.indexOf('export function ergaenzeAblehnenKi'));
  assert.match(fn, /slots: \[\],/);
  assert.match(fn, /text\.slice\(0, 400\)/);
  assert.match(fn, /Stichwort eintragen/);
});

test('ladeAnfrageKontext: Ort nur bei genau einem Standort, Behandler nur mit employee_id, Fehler → leer', async () => {
  const { ladeAnfrageKontext } = await import('./anfrage-nachricht.js');
  const mk = (biz, prof, wirf = false) => ({
    from: (t) => ({
      select: () => ({
        eq: () => (t === 'businesses'
          ? (wirf ? Promise.reject(new Error('x')) : Promise.resolve({ data: biz }))
          : { maybeSingle: async () => ({ data: prof }) }),
      }),
    }),
  });
  const req = { owner_id: 'o1', employee_id: 'e1' };
  assert.deepEqual(await ladeAnfrageKontext({ supabase: mk([{ city: 'Siegburg' }], { owner_first_name: 'Erika', owner_last_name: 'Beispiel' }), req }), { city: 'Siegburg', behandler: 'Erika Beispiel' });
  assert.equal((await ladeAnfrageKontext({ supabase: mk([{ city: 'A' }, { city: 'B' }], null), req: { owner_id: 'o1' } })).city, '');
  assert.deepEqual(await ladeAnfrageKontext({ supabase: mk(null, null, true), req }), { city: '', behandler: '' });
  assert.deepEqual(await ladeAnfrageKontext({ supabase: null, req }), { city: '', behandler: '' });
});

test('B-14: KI-Kennzeichnung steht fest am Entwurf (Anfrage-Nachricht und Nachrücker)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./anfrage-nachricht.js', import.meta.url), 'utf8');
  const { KI_MARKE } = await import('./anfrage-nachricht.js');
  assert.match(KI_MARKE, /KI-Entwurf/);
  assert.match(src, /id="patNachrichtKiMarke" hidden[^>]*>\$\{KI_MARKE\}/);
  assert.match(src, /kiGenutzt = true;\n\s+document\.getElementById\('patNachrichtKiMarke'\)\?\.removeAttribute\('hidden'\);/);
  assert.match(src, /\$\{KI_MARKE\}<\/div>`\n\s+\+ '<textarea class="form-input wl-ki-text"/);
});
