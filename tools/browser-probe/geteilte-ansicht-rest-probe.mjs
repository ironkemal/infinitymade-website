/**
 * Klickwege der übrigen geteilten Seiten (Notizen, …) an der echten dashboard.html mit erfundenen Daten:
 * node tools/browser-probe/geteilte-ansicht-rest-probe.mjs [Seite]
 */
import assert from 'node:assert/strict';
process.env.REDESIGN_PORT ||= '0';
const { konsoleBeobachten } = await import('./konsole.mjs');
const { starteServer, starteBrowser, oeffneDashboard, wechsle } = await import('../redesign-harness.mjs');

const server = await starteServer(), browser = await starteBrowser();
const ok = (/** @type {string} */ t) => console.log(`OK ${t}`);
const lauf = async (/** @type {any} */ o, /** @type {(page: any) => Promise<void>} */ tun) => {
  const { page, kontext, protokoll } = await oeffneDashboard(browser, { basis: server.basis, hoehe: 900, theme: 'hell', design: 'alt', ...o });
  page.setDefaultTimeout(15000);
  const konsole = konsoleBeobachten(page);
  await tun(page);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${tun.name}: kein waagrechter Überlauf`);
  // Im Szenario „fehler“ antwortet jede Abfrage absichtlich mit 503: dort zählen nur Skriptfehler.
  assert.deepEqual([...protokoll.seitenfehler, ...(o.szenario === 'fehler' ? [] : [...protokoll.konsole, ...konsole.fehler])], [], `${tun.name}: keine Seiten- oder Konsolenfehler`);
  await kontext.close();
};
const log = (/** @type {any} */ page) => page.evaluate(() => JSON.parse(JSON.stringify(/** @type {any} */ (window).__rsFixture)));

/** Schreiben gelingt (die Fixture lehnt sonst jedes Schreiben ab); Mitschrift in window.__geschrieben. */
const schreibenErlauben = (/** @type {any} */ page) => page.evaluate(() => {
  const w = /** @type {any} */ (window); w.__geschrieben = [];
  w.__rsAntwort = (/** @type {any} */ q) => { if (!q.schreib) return undefined; w.__geschrieben.push({ tabelle: q.tabelle, art: q.schreib, daten: q.daten }); return { data: [{ id: 'neu' }], error: null }; };
});
const geschrieben = (/** @type {any} */ page) => page.evaluate(() => /** @type {any} */ (window).__geschrieben);

async function notizenInhaber(page) {
  await wechsle(page, 'notizen');
  const zeilen = page.locator('#notesPatientList .ga-e'), titel = page.locator('#notizenPatientenTitel');
  await zeilen.first().waitFor();
  assert.equal(await titel.isVisible(), false, 'beim Öffnen ist niemand gewählt');
  assert.equal(await page.locator('#notesPatientWrap .ga-start h2').innerText(), 'Notizen');
  assert.equal(await page.locator('#notesDetail').isVisible(), false);
  await page.locator('#notesPatientList .ga-e-unten', { hasText: 'Keine Notiz' }).first().waitFor();
  const vorher = (await log(page)).reads.filter((/** @type {string} */ t) => t === 'patient_notes').length;
  await zeilen.first().focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  assert.equal((await log(page)).reads.filter((/** @type {string} */ t) => t === 'patient_notes').length, vorher, 'Pfeiltasten laden keinen Inhalt');
  const mit = page.locator('#notesPatientList .ga-e', { hasText: 'Geändert am' }).first(), name = await mit.locator('.ga-e-name').innerText();
  await mit.click();
  await page.waitForFunction(() => /** @type {any} */ (document.getElementById('notesTherapist')).value.length > 5);
  assert.equal(await titel.innerText(), name);
  ok('Notizen: Inhalt erst nach Klick, Liste zeigt nur den Zeitpunkt');

  await page.locator('#notesTherapist').fill('Noch nicht gespeichert');
  const ohne = page.locator('#notesPatientList .ga-e', { hasText: 'Keine Notiz' }).first();
  await ohne.click();
  await page.getByRole('button', { name: 'Zurück zur Notiz' }).click();
  assert.equal(await titel.innerText(), name); assert.equal(await page.locator('#notesTherapist').inputValue(), 'Noch nicht gespeichert');
  await ohne.click(); await page.getByRole('button', { name: 'Verwerfen' }).click();
  await page.waitForFunction((n) => document.getElementById('notizenPatientenTitel')?.textContent !== n, name);
  await page.waitForFunction(() => !(/** @type {any} */ (document.getElementById('notesSaveBtn')).disabled));
  assert.equal(await page.locator('#notesTherapist').inputValue(), '');
  ok('Notizen: ungespeicherter Text wird erst nach Rückfrage verworfen');

  await page.locator('#notesDetail [data-ga-start]').click();
  await page.locator('#notesPatientWrap .ga-start').waitFor();
  assert.equal(await page.locator('#notesPatientList [aria-current="true"]').count(), 0);
  await ohne.click(); await page.locator('#notesDetail').waitFor();
  await page.locator('#notizenMehr, .ga-kopf .ga-mehr').locator('visible=true').first().click();
  await page.getByText('Formulare und Legende').click();
  assert.ok(await page.locator('#notizenDokumentation #settingsFormulareSection').isVisible());
  await page.locator('#notesDokuZu').click();
  assert.ok(await page.locator('#notesDetail').isVisible());
  assert.equal((await log(page)).writes.length, 0);
  ok('Notizen: Formulare und Legende über „Mehr", zurück zur Notiz');
}

async function notizenHandy(page) {
  await wechsle(page, 'notizen');
  const zeile = page.locator('#notesPatientList .ga-e').nth(1);
  await zeile.click();
  await page.locator('#notesSaveBtn').waitFor();
  assert.equal(await page.locator('#notesPatientInput').isVisible(), false);
  await page.locator('#pxGlobalBackBtn').click();
  assert.ok(await zeile.isVisible());
  ok('Notizen Handy: Liste, Person, zurück');
}

async function notizenFehler(page) {
  await wechsle(page, 'notizen');
  await page.locator('#notesPatientList', { hasText: 'konnten nicht geladen werden' }).waitFor();
  ok('Notizen: Ladefehler steht in der Liste, nicht „Noch keine Patienten"');
}

async function verfuegbarkeitInhaber(page) {
  await wechsle(page, 'hours');
  const zeilen = page.locator('#hoursListe .ga-e');
  await page.locator('#wh-start-1').waitFor();
  await page.locator('#hoursListe', { hasText: 'Std./Woche' }).waitFor();
  assert.equal(await page.locator('.wz-tag').count(), 7);
  assert.equal(await page.locator('.wz-tag').first().locator('.wz-name').innerText(), 'Montag');
  // Pause anlegen darf ungespeicherte Zeiten nicht verwerfen.
  await page.locator('#wh-start-1').fill('07:30');
  await page.locator('[data-wz-neu="2"]').click();
  await schreibenErlauben(page);
  await page.locator('#break-start-2').fill('12:00'); await page.locator('#break-end-2').fill('12:30');
  await page.locator('[data-wz-ok="2"]').click();
  await page.waitForFunction(() => document.getElementById('break-form-2')?.hidden);
  assert.equal(await page.locator('#wh-start-1').inputValue(), '07:30');
  assert.deepEqual((await geschrieben(page)).map((/** @type {any} */ w) => [w.tabelle, w.daten.start_time, w.daten.day_of_week]), [['breaks', '12:00:00', 2]]);
  await zeilen.filter({ hasText: 'Räume' }).click();
  await page.getByRole('button', { name: 'Zurück zu den Zeiten' }).click();
  assert.ok(await page.locator('#hoursWoche').isVisible());
  await page.locator('#hoursSaveBtn').click();
  await page.waitForFunction(() => /** @type {any} */ (window).__geschrieben.length === 2);
  const woche = (await geschrieben(page))[1];
  assert.deepEqual([woche.tabelle, woche.art, woche.daten.length, woche.daten[0].day_of_week, woche.daten[0].start_time], ['working_hours', 'upsert', 7, 1, '07:30:00']);
  ok('Verfügbarkeit: Pause behält ungespeicherte Zeiten, Wechsel fragt nach, Speichern schreibt die Woche');

  await zeilen.filter({ hasText: 'Räume' }).click();
  assert.ok(await page.locator('#raumVerwaltung').isVisible());
  await zeilen.filter({ hasText: 'Sondertage' }).click();
  await page.locator('#hoursMiniCal .cal-day:not(.past)').last().click();
  assert.ok(await page.locator('#sdDate').inputValue());
  assert.ok(await page.locator('#sdAddBtn').isVisible());
  ok('Verfügbarkeit: Sondertage und Räume je eigene Ansicht');
}

async function verfuegbarkeitTeam(page) {
  await wechsle(page, 'hours');
  await page.locator('#hoursListe .ga-e').first().waitFor();
  assert.deepEqual(await page.locator('#hoursListe .ga-e-name').allInnerTexts().then((/** @type {string[]} */ l) => l.slice(1)), ['Räume'], 'ohne Inhaberrolle keine Praxiszeilen');
  await page.locator('#hoursListe .ga-e').first().click();
  await page.locator('#pxGlobalBackBtn').click();
  assert.ok(await page.locator('#hoursListe').isVisible());
  ok('Verfügbarkeit Mitarbeitende: nur eigene Woche und Räume');
}

async function vorlagen(page) {
  // Fixture kennt die Tabelle nicht: zwei Fassungen derselben Art plus eine zweite Art.
  await page.evaluate(() => {
    const w = /** @type {any} */ (window), art = ['quittung_zuzahlung', 'rechnung_bg', 'rechnung_privat', 'rechnung_eigenanteil', 'rechnung_ausfall', 'rechnung_selbstzahler', 'rechnung_sonder', 'rezeptvorderseite', 'rzg_quittung'];
    const zeilen = art.map((t, i) => ({ id: `v${i}`, name: t === 'rechnung_bg' ? 'Rechnung BG' : t, vorlage_type: t, is_default: true, content_json: {} }));
    zeilen.push({ id: 'v9', name: 'Rechnung BG lang', vorlage_type: 'rechnung_bg', is_default: false, content_json: {} });
    w.__geschrieben = [];
    w.__rsAntwort = (/** @type {any} */ q) => {
      if (q.tabelle !== 'document_vorlagen') return undefined;
      if (q.schreib) w.__geschrieben.push([q.schreib, q.daten]);
      return { data: q.schreib ? [{ id: 'v1' }] : zeilen, error: null };
    };
  });
  await wechsle(page, 'vorlagen');
  const zeilen = page.locator('#vorlagenPanelGrid .ga-e');
  await zeilen.nth(9).waitFor();
  assert.equal(await page.locator('#vorlagenPanelGrid [aria-current="true"]').count(), 0, 'keine Vorlage vorgeschlagen');
  assert.match(await page.locator('#vorlagenGeteilt .ga-start').innerText(), /Jede Dokumentart hat eine Standardvorlage/);
  await zeilen.filter({ hasText: 'Rechnung BG lang' }).click();
  assert.equal(await page.locator('#vorlagenDetail h2').innerText(), 'Rechnung BG lang');
  await page.waitForFunction(() => /** @type {any} */ (document.querySelector('.va-vorschau iframe'))?.contentDocument?.body?.innerText.length > 50);
  await page.locator('#vorlagenDetail .ga-mehr').click();
  await page.getByText('Als Standard setzen').click();
  await page.waitForFunction(() => /** @type {any} */ (window).__geschrieben.length === 2);
  assert.deepEqual(await geschrieben(page), [['update', { is_default: false }], ['update', { is_default: true }]]);
  ok('Vorlagen: Auswahl zeigt die Vorschau, „Als Standard" löst erst den bisherigen');
  await page.locator('#vorlagenDetail [data-ga-akt="dokument"]').click();
  assert.ok(await page.locator('#vorlagenAnsichtSaveBtn').isVisible());
  await page.locator('#vorlagenAnsichtCancelEditBtn').click(); await page.locator('#vorlagenAnsichtCloseBtn').click();
  await page.locator('#vorlagenPanelNewBtn').click();
  assert.ok(await page.locator('#vorlagenModal').isVisible());
  ok('Vorlagen: Ändern im Dokument und neue Vorlage öffnen');
}

/** Mailversand eingerichtet, sonst zeigen beide Seiten nur die Einrichtung. */
const mitPostfach = (/** @type {string} */ f) => f.replace("is_active: true, business_name: 'Podologie Musterpraxis',", (a) => `${a} b2b_setup_done: true, b2b_sender_name: 'Musterpraxis', b2b_from_email: 'praxis@example.invalid',`);

async function patientenpost(page) {
  await wechsle(page, 'b2c');
  const zeilen = page.locator('#b2cTableBody .ga-e');
  await zeilen.first().waitFor();
  assert.ok(await page.locator('#b2cAssistent').isVisible(), 'zuerst der Assistent, niemand vorausgewählt');
  const name = await zeilen.first().locator('.ga-e-name').innerText();
  await zeilen.first().click();
  assert.equal(await page.locator('#b2cPerson h2').innerText(), name);
  await page.locator('#b2cPerson [data-ga-akt="schreiben"]').click();
  assert.equal(await page.locator('#composeToName').inputValue(), name);
  await page.locator('#composeDiscardBtn').click();
  await page.locator('#b2cSearch').fill('gibt es nicht');
  assert.equal(await page.locator('#b2cEmpty').innerText(), 'Niemand passt zur Suche.');
  ok('Patientenpost: Assistent zuerst, Person wählen, Schreiben übernimmt den Namen');
}

async function zuweiser(page) {
  await page.evaluate(() => {
    const w = /** @type {any} */ (window); let da = [{ id: 'z1', company_name: 'Praxis Beispiel', contact_name: 'Frau Muster', email: null, phone: '0', status: 'partner' }]; w.__geschrieben = [];
    w.__rsAntwort = (/** @type {any} */ q) => {
      if (q.tabelle !== 'b2b_contacts') return undefined;
      if (q.schreib) { w.__geschrieben.push(q.schreib); if (q.schreib === 'delete') da = []; }
      return { data: q.schreib ? [{ id: 'z1' }] : da, error: null };
    };
  });
  await wechsle(page, 'b2b');
  await page.locator('#b2bTableBody .ga-e').click();
  assert.equal(await page.locator('#b2bPerson .ga-btn-haupt').innerText(), 'Bearbeiten');
  await page.locator('#b2bPerson .ga-btn-haupt').click();
  assert.equal(await page.locator('#b2b-company').inputValue(), 'Praxis Beispiel');
  await page.locator('#b2bModal .modal-close').first().click();
  await page.locator('#b2bPerson .ga-mehr').click();
  await page.locator('#b2bPerson').getByText('Löschen').click();
  await page.locator('.modal-overlay:not([hidden]) button, dialog button').filter({ hasText: /^Löschen$/ }).last().click();
  await page.locator('#b2bEmpty').waitFor();
  assert.ok(await page.locator('#b2bAssistent').isVisible());
  assert.deepEqual(await geschrieben(page), ['delete']);
  ok('Zuweiser: Bearbeiten, Löschen nach Rückfrage, danach wieder der Assistent');
}

async function leistungen(page) {
  await wechsle(page, 'services');
  const zeilen = page.locator('#panel-services .ga-e');
  await zeilen.first().waitFor();
  const alle = await zeilen.count();
  assert.ok(alle >= 13, `Katalog vollständig in der Liste (${alle})`);
  assert.equal(await page.locator('#panel-services [aria-current="true"]').count(), 0, 'keine Leistung vorgeschlagen');
  assert.equal(await page.locator('#leistungenGeteilt .ga-start h2').innerText(), 'Leistungen');
  await page.locator('#leistungenSuche').fill('78010');
  assert.equal(await zeilen.count(), 1);
  await zeilen.first().click();
  assert.match(await page.locator('#leistungDetail').innerText(), /Position 78010/);
  await page.locator('#leistungDetail [data-ga-akt="bearbeiten"]').click();
  assert.ok(await page.locator('#gkvServiceForm').isVisible());
  assert.ok(!await page.locator('#leistungDetail').isVisible(), 'Angaben stehen nicht unter dem Formular');
  assert.equal(await page.locator('#gkvFormPrice').getAttribute('readonly'), '', 'bundesweiter Preis bleibt gesperrt');
  await page.locator('#gkvFormCancel').click();
  ok('Leistungen: Suche nach Position, GKV-Formular öffnet statt der Angaben');

  await page.locator('#leistungenSuche').fill('');
  await page.locator('#panelServicesNeuBtn').click();
  await page.locator('#srvTitle').fill('Probe');
  await zeilen.nth(1).click();
  await page.getByRole('button', { name: 'Zurück zum Formular' }).click();
  assert.equal(await page.locator('#srvTitle').inputValue(), 'Probe');
  await schreibenErlauben(page);
  await page.locator('.srv-dur-card .dur-cb').first().check();
  await page.locator('#srvSaveBtn').click();
  await page.locator('#addServiceForm').waitFor({ state: 'hidden' });
  const neu = (await geschrieben(page)).find((/** @type {any} */ w) => w.tabelle === 'services' && w.daten.title === 'Probe');
  assert.equal(neu?.art, 'insert');
  assert.ok(await page.locator('#leistungDetail').isVisible());
  ok('Leistungen: neue Leistung, Wechsel fragt nach, Speichern schließt das Formular');
}

/** Drei Fahrten, zwei Fahrzeuge, zwei Monate. @param {any} page */
async function fahrtenDaten(page) {
  await page.evaluate(() => {
    const f = (/** @type {string} */ id, /** @type {any} */ mehr) => ({ id, user_id: 'x', booking_id: '0a1b2c3d-0000-4000-8000-000000000001', lead_id: 'l1', kennzeichen_snapshot: 'M-PX 12', kind_snapshot: 'gewerblich',
      start_km: 100, end_km: 112, distance_km: 12, fahrt_started_at: '2026-10-22T08:15:00Z', fahrt_ended_at: '2026-10-22T08:40:00Z', zweck: 'Hausbesuch Erika Geheim', zielort: 'Geheimweg 1', ...mehr });
    const tabellen = /** @type {Record<string, any[]>} */ ({
      fahrten: [f('f1', {}), f('f2', { fahrt_started_at: '2026-10-20T08:15:00Z', fahrt_ended_at: null, end_km: null, distance_km: null }), f('f3', { fahrt_started_at: '2026-10-19T08:15:00Z', fahrt_ended_at: '2026-10-19T09:00:00Z' })],
      vehicles: [{ id: 'v1', kind: 'gewerblich', kennzeichen: 'M-PX 12', label: 'Praxiswagen', is_default: true, is_active: true }, { id: 'v2', kind: 'privat', kennzeichen: 'M-AB 3', is_active: false, created_by: 'fremd' }],
      fahrten_monthly_summary: ['2026-10', '2026-09'].map((m) => ({ user_id: 'x', vehicle_id: 'v1', kennzeichen_snapshot: 'M-PX 12', kind_snapshot: 'gewerblich', trips: 2, total_km: 24, total_minutes: 70, month: `${m}-01T00:00:00+00:00` })),
    });
    /** @type {any} */ (window).__leer = false;
    /** @type {any} */ (window).__rsAntwort = (/** @type {any} */ q) => {
      const t = q.schreib ? null : tabellen[q.tabelle];
      if (!t) return undefined;
      return { data: /** @type {any} */ (window).__leer || q.ab ? [] : t, error: null };
    };
  });
}

/** @param {any} page */
async function fahrtenbuch(page) {
  await fahrtenDaten(page);
  await wechsle(page, 'fahrtenbuch');
  const zeilen = page.locator('#panel-fahrtenbuch .ga-e:visible');
  await zeilen.first().waitFor();
  assert.equal(await zeilen.count(), 3);
  assert.doesNotMatch(await page.locator('#panel-fahrtenbuch').innerText(), /Geheim/, 'kein Patientenname, keine Anschrift');
  assert.match(await zeilen.nth(1).innerText(), /Fahrt nicht beendet/);
  assert.equal(await page.locator('#panel-fahrtenbuch [aria-current="true"]:visible').count(), 0, 'keine Fahrt vorgeschlagen');
  await page.locator('#fahrtenbuchGeteilt .ga-start [data-ga-filter="offen"]').click();
  assert.equal(await zeilen.count(), 1);
  await page.locator('#fahrtenbuchGeteilt [data-ga-filter-aus]').click();
  await zeilen.nth(2).click();
  await page.locator('#fbDetail [data-ga-akt="fahrt"]').click();
  assert.equal(await page.locator('#fbEditFahrtId').inputValue(), 'f3');
  await page.keyboard.press('Escape');
  ok('Fahrtenbuch: Patienten bleiben anonym, offene Fahrt fällt auf, Bearbeiten öffnet die gewählte');

  await page.evaluate(() => { /** @type {any} */ (window).__leer = true; });
  await page.locator('#fbFahrtenTo').fill('2026-10-21');
  await page.locator('#fbFahrtenEmpty').waitFor();
  assert.equal(await page.evaluate(() => /** @type {any} */ (window)._fbFahrtenCache.length), 0, 'Export enthält nichts aus dem alten Zeitraum');
  await page.evaluate(() => { /** @type {any} */ (window).__leer = false; });
  ok('Fahrtenbuch: leerer Zeitraum leert auch den Export');

  await page.locator('[data-fb-tab="vehicles"]').click();
  await zeilen.nth(1).waitFor();
  assert.ok(await page.locator('#fbVehicleAddBtn').isVisible());
  assert.match(await page.locator('#fahrtenbuchGeteilt .ga-start').innerText(), /1 von 2/);
  await zeilen.first().click();
  assert.match(await page.locator('#fbDetail').innerText(), /Praxiswagen/);
  await page.locator('[data-fb-tab="reports"]').click();
  await page.locator('#fahrtenbuchGeteilt .ga-start h2', { hasText: 'Zwölf Monate' }).waitFor();
  await zeilen.first().click();
  await page.locator('#fbMonat').waitFor();
  assert.match(await page.locator('#fbMonat').innerText(), /Oktober 2026[\s\S]*24 km, 2 Fahrten, 70 Min[\s\S]*M-PX 12/);
  ok('Fahrtenbuch: Fahrzeuge und Monate');
}

/** @param {any} f */
const alsPhysio = (f) => (typeof f === 'string' ? f.replace("sector: 'podologie'", "sector: 'physiotherapy'") : f);

/** Der Ablauf selbst steht in anamnese-ablauf-probe.mjs; hier nur, was der geteilte Aufbau neu mitbringt. */
async function anamnese(page) {
  await wechsle(page, 'anamnese');
  assert.equal(await page.locator('#anamGeteilt .ga-start h2').innerText(), 'Anamnese');
  const feld = page.locator('#anamPatientSuche');
  await feld.fill('e');
  await page.locator('.patient-search-list li[data-id]:visible').first().click();
  await page.locator('#anamNeuBtn').click();
  const abschnitte = page.locator('#anamAbschnitte .ga-e:visible');
  await abschnitte.first().waitFor();
  // Soll: eine Zeile je sichtbarer Karte des Bogens (die Beschwerde-Karten fehlen, wenn Beschwerden einzeln gespeichert werden).
  const karten = await page.locator('#anamPhysioForm > .card:visible h3').allInnerTexts();
  assert.ok(karten.length >= 3, karten.join('|'));
  assert.deepEqual((await abschnitte.locator('.ga-e-name').allInnerTexts()), karten.map((/** @type {string} */ k) => k.replace(/ — .*/, '')));
  await abschnitte.filter({ hasText: 'Lebensstil' }).click();
  const lage = await page.evaluate(() => {
    const t = document.activeElement; return { text: t?.textContent, oben: t?.getBoundingClientRect().top, h: innerHeight };
  });
  assert.match(String(lage.text), /Lebensstil/);
  assert.ok(Number(lage.oben) >= 0 && Number(lage.oben) < lage.h, JSON.stringify(lage));
  assert.equal(await page.locator('#panel-anamnese').getAttribute('data-anam-ansicht'), 'formular');
  await page.locator('#anamZurueckBtn').click();
  assert.equal(await page.locator('#anamAbschnitte').isVisible(), false);
  ok('Anamnese: Abschnitte springen im Bogen und verschwinden mit ihm');
}

/** Vier Dateien in vier Ständen; `/zeilen` kommt sonst vom Server. @param {any} page */
async function abrechnungsDaten(page, a1 = {}) {
  const d = (/** @type {string} */ id, /** @type {any} */ o) => ({ id, kostentraeger_ik: '109905003', dateiname: `ESOL000${id.slice(1)}`, rechnungsnummer: `R-${id}`, betriebsart: 'echt', status: 'erstellt', total_eur: 100, zuzahlung_total: 10,
    prescription_count: 2, rejected_count: 0, storage_path: 'x/a', auftragsdatei_path: 'x/b', begleitzettel_path: 'x/c', empfaenger_ik: '1', created_at: `2026-10-1${id.slice(1)}T08:00:00Z`, ...o });
  const dateien = [
    d('a1', a1),
    d('a2', { status: 'accepted', signed_storage_path: 'x/s', encrypted_storage_path: 'x/e', zaa_uploaded_at: '2026-09-20T08:00:00Z' }),
    d('a3', { status: 'rejected', rejected_count: 1, signed_storage_path: 'x/s', encrypted_storage_path: 'x/e', zaa_uploaded_at: '2026-10-10T08:00:00Z' }),
    d('a4', { status: 'verworfen', dateiname: null, storage_path: null, auftragsdatei_path: null, begleitzettel_path: null, verwerfungsgrund: 'Testgrund' }),
  ];
  await page.route('**/billing/abrechnung/*/zeilen', async (/** @type {any} */ route) => {
    const id = route.request().url().split('/').at(-2);
    const ab = dateien.find((x) => x.id === id);
    if (id === 'a1') await new Promise((r) => setTimeout(r, 700));   // langsam: darf die später gewählte Datei nicht überschreiben
    const zeilen = id === 'a4' ? [] : [1, 2].map((n) => ({ id: `${id}z${n}`, belegnummer: `B${n}`, einzel_rechnungsnummer: '1', prescription_id: `p${n}`, patient_name: `Person ${n}`, verordnungsdatum: '2026-09-01', netto_eur: 45, therapie_bereich: 'physio',
      status: id === 'a3' && n === 1 ? 'abgesetzt' : 'eingereicht', leistungen: [] }));
    await route.fulfill({ json: { ok: true, abrechnung: ab, zeilen, gruppen: zeilen.length ? [{ einzel_rechnungsnummer: '1', zeilen, brutto_eur: 100, zuzahlung_eur: 10, netto_eur: 90, absetzung_eur: 0 }] : [], geld: { eingereicht: 90, abgesetzt: 0, bezahlt: 0, offen: 90 } } });
  });
  await page.evaluate((/** @type {any} */ t) => {
    /** @type {any} */ (window).__rsAntwort = (/** @type {any} */ q) => (!q.schreib && t[q.tabelle] ? { data: q.ab ? [] : t[q.tabelle], error: null } : undefined);
  }, { abrechnung: dateien, abrechnung_zeile: dateien.slice(0, 3).map((x) => ({ abrechnung_id: x.id, netto_eur: 90, absetzung_eur: 0 })), abrechnung_zahlung: [] });
}

async function abrechnung(page) {
  await abrechnungsDaten(page);
  await wechsle(page, 'abrechnung');
  const zeilen = page.locator('#abVerlaufTbody .ab-verlauf-row'), detail = page.locator('#abDetailContent');
  await zeilen.first().waitFor();
  assert.equal(await page.locator('#abGeteilt [aria-current="true"]').count(), 0, 'beim Öffnen ist nichts gewählt');
  assert.match(await zeilen.nth(0).innerText(), /Teilweise/, 'was zu tun ist, steht oben');
  assert.match(await zeilen.nth(3).innerText(), /Verworfen/);
  ok('Abrechnung: beide Wege sichtbar, nichts vorausgewählt, Dringendes oben');

  // Langsame Datei a1, sofort danach a3: rechts muss a3 stehen bleiben.
  await page.locator('[data-ga-id="a1"]').click(); await page.locator('[data-ga-id="a3"]').click();
  await detail.getByText('ESOL0003').first().waitFor(); await page.waitForTimeout(900);
  assert.match(await detail.innerText(), /ESOL0003/);
  assert.equal(await detail.evaluate((/** @type {any} */ e) => e.inert), false);
  assert.ok(await page.locator('[data-ab-akt="korrektur"]').isVisible() && await page.locator('[data-ab-akt="vkz01-ausnahme"]').isVisible());
  assert.equal(await page.locator('.ga-btn-haupt:visible').innerText(), 'ZAA-Fehler');
  ok('Abrechnung: späte Antwort überschreibt nichts, Korrektur und VKZ-01-Ausnahme da');

  await page.locator('[data-ga-id="a2"]').click(); await detail.getByText('ESOL0002').first().waitFor();
  assert.match(await detail.innerText(), /überfällig seit/);
  await page.locator('[data-ab-akt="zahlung-erfassen"]').click();
  await page.locator('#abZahlBetrag').waitFor(); await page.keyboard.press('Escape');
  await page.locator('#abMehr').evaluate((/** @type {any} */ e) => e.previousElementSibling.click());
  assert.deepEqual(await page.locator('#abMehr [role="menuitem"]').allInnerTexts(), ['E-Mail-Versand', 'Dateiversionen']);
  await page.keyboard.press('Escape');
  assert.match(await detail.innerText(), /Zahlungsfrist ab\s+20\.9\.2026/);
  ok('Abrechnung: Zahlung ist Hauptknopf nach der Annahme, Rest unter „Mehr“');

  await page.selectOption('#abVerlaufSort', 'datum');
  assert.equal(await zeilen.first().getAttribute('data-ga-id'), 'a4');
  await page.locator('#abVerlaufRichtung').click();
  assert.equal(await zeilen.first().getAttribute('data-ga-id'), 'a1');
  await page.locator('[data-ga-id="neu"]').click();
  assert.ok(await page.locator('#abAuswahlContent').isVisible());
  assert.deepEqual(await page.locator('#abGeteilt [aria-current="true"]').evaluateAll((/** @type {any[]} */ e) => e.map((x) => x.dataset.gaId)), ['neu']);
  ok('Abrechnung: Sortieren in beide Richtungen, Neue Abrechnung');
}

/** Unsignierte, heruntergeladene Datei: „Annahme bestätigt" liegt unter „Mehr" und muss von dort wirklich senden. */
async function abrechnungAnnahme(page) {
  await abrechnungsDaten(page, { status: 'heruntergeladen' });
  const gesendet = /** @type {string[]} */ ([]);
  await page.route('**/annahme-bestaetigen', async (/** @type {any} */ r) => { gesendet.push(`${r.request().url().split('/').at(-2)} ${r.request().postData()}`); await r.fulfill({ json: { ok: true } }); });
  await wechsle(page, 'abrechnung');
  await page.locator('[data-ga-id="a1"]').click(); await page.locator('#abDetailContent').getByText('ESOL0001').first().waitFor();
  assert.equal(await page.locator('#abDetailContent .ga-btn-haupt').innerText(), 'Signieren');
  await page.locator('#abMehr').evaluate((/** @type {any} */ e) => e.previousElementSibling.click());
  await page.locator('#abMehr [role="menuitem"]', { hasText: 'Annahme bestätigt' }).click();
  const feld = page.locator('#abEingangAm'), bestaetigen = page.locator('#htmlModalOk');
  await feld.waitFor(); assert.equal(await feld.inputValue(), '', 'nichts vorbelegt');
  await bestaetigen.click(); await page.waitForTimeout(300);
  assert.deepEqual(gesendet, []); assert.ok(await feld.isVisible(), 'ohne Datum bleibt der Dialog offen');
  await feld.fill('2026-10-10'); await bestaetigen.click(); await page.waitForTimeout(300);
  assert.deepEqual(gesendet, [], 'vor dem Erstelltag 11.10. wird nichts gesendet');
  await feld.fill('2026-10-12'); await bestaetigen.click(); await feld.waitFor({ state: 'hidden' });
  assert.deepEqual(gesendet, ['a1 {"eingangAm":"2026-10-12"}']);
  ok('Abrechnung: „Annahme bestätigt“ fragt nach dem Eingangsdatum und sendet es');
}

async function abrechnungViele(page) {
  await abrechnungsDaten(page);
  await page.evaluate(() => {
    const alle = Array.from({ length: 130 }, (_, i) => ({ id: `v${i}`, kostentraeger_ik: '109905003', dateiname: `ESOL${i}`, rechnungsnummer: `R${i}`, betriebsart: 'echt', status: 'gesendet', total_eur: 10, zuzahlung_total: 0, prescription_count: 1, rejected_count: 0, created_at: '2026-10-01T08:00:00Z' }));
    /** @type {any} */ (window).__rsAntwort = (/** @type {any} */ q) => (!q.schreib && q.tabelle === 'abrechnung' ? { data: alle.slice(q.ab, q.ab + (q.max ?? 1000)), error: null } : !q.schreib && /^abrechnung_z/.test(q.tabelle) ? { data: [], error: null } : undefined);
  });
  await wechsle(page, 'abrechnung');
  await page.locator('[data-ga-id="v129"]').waitFor();
  assert.equal(await page.locator('#abVerlaufTbody .ab-verlauf-row').count(), 130);
  assert.match(await page.locator('#abEinstiegAltInfo').innerText(), /130 Dateien · 130 offen · 1\.300,00/);
  ok('Abrechnung: 130 Dateien stehen alle in der Liste und in der Summe');
}

async function postVorEinrichtung(page) {
  for (const [seite, karte, dialog] of [['b2b', '#b2bSetupCard', '#b2bModal'], ['b2c', '#b2cSetupCard', '#emailComposeModal']]) {
    await wechsle(page, seite);
    await page.locator(`${karte} [data-post-vorab]`).click();
    await page.locator(dialog).waitFor(); await page.keyboard.press('Escape');
    await page.locator(dialog).waitFor({ state: 'hidden' });
  }
  ok('Zuweiser und Patientenpost: Anlegen und Schreiben auch vor der Einrichtung');
}

async function abrechnungHandy(page) {
  await abrechnungsDaten(page);
  await wechsle(page, 'abrechnung');
  await page.locator('[data-ga-id="a2"]').click();
  await page.locator('#abDetailTitel').waitFor(); assert.equal(await page.locator('#abVerlaufTbody').isVisible(), false);
  await page.locator('#abDetailContent').getByText('ESOL0002').first().waitFor();
  await page.locator(await page.locator('.px-mobil-leiste').isVisible() ? '#pxGlobalBackBtn' : '#abDetailClose').click(); await page.locator('#abVerlaufTbody').waitFor();
  await page.locator('[data-ga-id="neu"]').click(); await page.locator('#abAuswahlContent').waitFor();
  await page.locator(await page.locator('.px-mobil-leiste').isVisible() ? '#pxGlobalBackBtn' : '[data-ab-ansicht="neu"] .ga-zurueck').click(); await page.locator('#abVerlaufTbody').waitFor();
  ok('Abrechnung Handy: Liste, Datei, zurück, Neue Abrechnung, zurück');
}

try {
  const nur = process.argv[2] || '';
  /** @type {Array<[any, (page: any) => Promise<void>]>} */
  const alle = [
    [{ breite: 1440, design: 'neu' }, notizenInhaber],
    [{ breite: 390 }, notizenHandy],
    [{ breite: 1440, szenario: 'fehler' }, notizenFehler],
    [{ breite: 1440 }, verfuegbarkeitInhaber],
    [{ breite: 390, design: 'neu', rolle: 'employee' }, verfuegbarkeitTeam],
    [{ breite: 1440, design: 'neu' }, vorlagen],
    [{ breite: 1440, fixtureAnpassen: mitPostfach }, patientenpost],
    [{ breite: 1440 }, leistungen],
    [{ breite: 1440 }, fahrtenbuch],
    [{ breite: 1440, fixtureAnpassen: alsPhysio }, anamnese],
    [{ breite: 1440 }, abrechnung],
    [{ breite: 1440 }, abrechnungAnnahme],
    [{ breite: 390, design: 'neu' }, abrechnungViele],
    [{ breite: 1440 }, postVorEinrichtung],
    [{ breite: 390, design: 'neu' }, abrechnungHandy],
    [{ breite: 1440, design: 'neu', fixtureAnpassen: mitPostfach }, zuweiser],
  ];
  const laeufe = alle.filter(([, f]) => f.name.startsWith(nur)).map(([o, f]) => () => lauf(o, f));
  // Höchstens vier Seiten zugleich, sonst läuft der Rechner in Zeitüberschreitungen.
  await Promise.all(Array.from({ length: 4 }, async () => { for (let l = laeufe.shift(); l; l = laeufe.shift()) await l(); }));
} finally { await browser.close(); await server.stop(); }
