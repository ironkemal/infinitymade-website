/** V6.F02: Karte „Verordnungen – Handlungsbedarf“ der Startansicht (nur Inhaberin, nur Neu-Design).
 *  Synthetische App ohne Login (redesign-harness), nur lesend. Hart: process.exit(1) bei Abweichung. Eine JSON-Zeile. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe } from '../redesign-harness.mjs';
const server = await starteServer(); const browser = await starteBrowser();
const ORDER = ['Beginn verpasst', 'Pause droht', 'Pause überschritten', 'Beginn ohne Termin', 'Ohne Folgetermin'];
const TABELLEN = ['prescriptions', 'podologie_behandlungen', 'bookings', 'prescription_sessions', 'leads'];
const lauf = async (opt, fn) => {
  const { page, kontext, protokoll } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1440, ...opt });
  await page.waitForFunction(() => !document.querySelector('.px-k-vo')?.textContent.includes('wird geladen'), null, { timeout: 15000 }).catch(() => {});
  await ruhe(page, 600);
  try {
    const stand = await page.evaluate(() => ({
      karte: document.querySelectorAll('.px-handlungsbedarf').length, alles: !!document.querySelector('.px-k-vo .px-karte-zustand--ruhig'),
      kachel: [...document.querySelectorAll('.px-handlungsbedarf .px-mini')].map(m => ({ lbl: m.querySelector('.lbl')?.textContent, zahl: m.querySelector('.zahl')?.textContent, klasse: m.className })),
      voText: document.querySelector('.px-k-vo')?.textContent || '',
      todoText: document.querySelector('.px-k-todo')?.textContent || '', todo: [...document.querySelectorAll('.px-k-todo .px-todo-zeile')].map(z => ({ titel: z.querySelector('b')?.textContent, zahl: z.querySelector('.zahl')?.textContent, breit: z.scrollWidth > z.clientWidth + 1 })), next: !!document.querySelector('.px-k-next'), liste: !!document.querySelector('.px-k-list'),
      voAlt: (() => { const e = document.getElementById('physioRezKpi'); return e ? { sichtbar: !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), inSlot: !!e.closest('[data-start-slot="vo"]'), eltern: e.parentElement?.id } : null; })(),
      therapie: (() => { const e = document.querySelector('#physioRezKpi .rez-kpi-active'); return e ? !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length) : null; })(),
      kartenFolge: [...document.querySelectorAll('.px-start-raster > section, .px-start-raster > .px-start-aufgaben, .px-start-raster [data-start-insel] > section')].map(e => e.className.match(/px-k-\w+|px-start-aufgaben/)?.[0]).filter(Boolean),
      ueberlauf: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      aussen: [...document.querySelectorAll('.px-handlungsbedarf .px-mini, .px-k-vo')].filter(e => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 0.5 || r.left < -0.5; }).length,
      bedarfInDom: !!document.querySelector('[data-start-insel="bedarf"]') }));
    const extra = fn ? await fn(page) : null;
    const reads = await page.evaluate(() => (window.__rsFixture?.reads || []).filter(t => ['prescriptions', 'podologie_behandlungen', 'bookings', 'prescription_sessions', 'leads'].includes(t)));
    const zaehle = {}; for (const t of reads) zaehle[t] = (zaehle[t] || 0) + 1;
    const writes = await page.evaluate(() => (window.__rsFixture?.writes || []).length);
    return { stand, extra, reads: zaehle, writes, fehler: protokoll.seitenfehler };
  } finally { await kontext.close(); }
};
const erg = {};
try {
  const neu = await lauf({ design: 'neu', rolle: 'owner' }, async (page) => {
    // d) Designwechsel neu -> alt im selben Dokument
    await page.evaluate(() => { document.documentElement.dataset.design = 'alt'; }); await ruhe(page, 600);
    return page.evaluate(() => { const e = document.getElementById('physioRezKpi'); return { eltern: e?.parentElement?.id, ersetzt: e?.hasAttribute('data-px-start-ersetzt'),
      sichtbar: !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length)), start: document.getElementById('pxStartseite')?.hidden }; });
  });
  const altLauf = await lauf({ design: 'alt', rolle: 'owner' });
  // a)
  // Drei gültige Zustände (V6.F06, 25.12.2026): nur Kacheln mit Treffer · „Alles im Plan“ · eine Zeile, wenn nichts bekannt ist (nie „0“).
  const kompakt = /konnten gerade nicht geprüft werden/.test(neu.stand.voText || '');
  assert.equal(neu.stand.karte + (neu.stand.alles ? 1 : 0) + (kompakt ? 1 : 0) >= 1, true, 'a) Karte da');
  if (kompakt) assert.ok(!/(^|\D)0(\D|$)/.test(neu.stand.voText.replace(/Erneut prüfen|Alle Verordnungen/g, '')) && !neu.stand.alles, 'a) kompakt ohne 0 und ohne Entwarnung');
  else if (neu.stand.karte) {
    assert.deepEqual(neu.stand.kachel.map(k => k.lbl), ORDER.filter(l => neu.stand.kachel.some(k => k.lbl === l)), 'a) feste Reihenfolge');
    for (const k of neu.stand.kachel) {
      if (k.klasse.includes('px-unbekannt')) assert.match(k.zahl, /^mind\. [1-9]/, 'a) unvollständig = „mind. n“: ' + k.lbl);
      assert.notEqual(k.zahl, '0', 'a) keine Kachel mit 0: ' + k.lbl);
    }
  } else assert.match(neu.stand.voText, /Alles im Plan/);
  assert.equal(neu.stand.voAlt.sichtbar, false, 'a) #physioRezKpi im Neu-Design unsichtbar'); assert.equal(neu.stand.voAlt.inSlot, false, 'a) nicht im Slot');
  assert.ok(neu.stand.kachel.some(k => k.zahl.startsWith('mind.')) ? /Nicht alle Verordnungen konnten geprüft werden|nicht vollständig geprüft werden|Folgetermine werden .* nicht geprüft/.test(neu.stand.voText) : true, 'a) Hinweis bei Unbekanntem');
  assert.ok(neu.stand.next && neu.stand.liste, 'a) andere Karten da');
  // „Zu erledigen“ nennt dieselbe Beginnzahl wie die Karte, auch als Untergrenze (28.12.2026).
  for (const [lbl, titel] of [['Beginn verpasst', 'Beginnfrist überschritten'], ['Beginn ohne Termin', 'Beginnfrist endet']]) {
    assert.equal(neu.stand.todo.find(z => z.titel === titel)?.zahl, neu.stand.kachel.find(k => k.lbl === lbl)?.zahl, `a) Zu erledigen = Karte: ${titel}`);
  }
  assert.ok(!neu.stand.todo.some(z => z.zahl?.startsWith('mind.')) || (/Nicht alle Verordnungsfristen konnten geprüft werden/.test(neu.stand.todoText) && !/Nicht verfügbar: [^.]*Verordnungsfristen/.test(neu.stand.todoText)), 'a) „mind. n“ mit Hinweis statt „nicht verfügbar“');
  // a2) Eine nicht begonnene VO ohne Ausstellungsdatum: bekannte Treffer bleiben als „mind. n“ in „Zu erledigen“ (28.12.2026).
  const ohneDatum = { fixtureAnpassen: f => {
    const neuText = f.replace('leads, services, bookings, prescriptions, podologie_behandlungen,', "leads, services, bookings, prescriptions: [...prescriptions, { ...prescriptions[0], id: uid('5', 990), ausstellungsdatum: null, behandlungsbeginn: null }], podologie_behandlungen,");
    assert.notEqual(neuText, f, 'a2) Fixture angepasst'); return neuText; } };
  for (const breite of [1440, 390]) {
    const m = await lauf({ design: 'neu', rolle: 'owner', breite, ...ohneDatum });
    const z = m.stand.todo.find(x => x.titel === 'Beginnfrist überschritten');
    assert.equal(z?.zahl, `mind. ${neu.stand.todo.find(x => x.titel === 'Beginnfrist überschritten')?.zahl}`, `a2) Untergrenze bei ${breite} px`);
    assert.match(m.stand.todoText, /Nicht alle Verordnungsfristen konnten geprüft werden/); assert.doesNotMatch(m.stand.todoText, /Nicht verfügbar/);
    assert.ok(!m.stand.todo.some(x => x.breit) && m.stand.ueberlauf <= 0, `a2) kein Überlauf bei ${breite} px`); assert.deepEqual(m.fehler, []);
    erg[`mind_${breite}`] = z.zahl;
  }
  // d)
  assert.deepEqual({ eltern: neu.extra.eltern, ersetzt: neu.extra.ersetzt, start: neu.extra.start }, { eltern: 'panel-overview', ersetzt: false, start: true }, 'd) Altknoten an Originalstelle, Neu-Start aus');
  assert.equal(neu.extra.sichtbar, true, 'd) nach dem Umschalten wieder sichtbar (die Tageszentrale ersetzt sie erst beim nächsten Laden)');
  assert.equal(altLauf.stand.karte, 0, 'Alt: keine Karte');
  // b)
  const fehl = await lauf({ design: 'neu', rolle: 'owner', szenario: 'fehler' });
  assert.ok(fehl.stand.karte >= 1 || /nicht verfügbar|nicht geprüft werden|Nicht alle Verordnungen/.test(fehl.stand.voText), 'b) Fehler/ungeklärt sichtbar');
  assert.ok(!fehl.stand.kachel.some(k => k.zahl === '0'), 'b) keine 0 bei Fehler');
  assert.ok(!/Keine Beginnfristen/.test(fehl.stand.todoText), 'b) keine Entwarnung in „Zu erledigen“ bei Fehler');
  assert.ok(fehl.stand.next && fehl.stand.liste, 'b) Als Nächstes und Termine heute bleiben');
  // V9.03 (podoloji 16.11.2026): scheitern die Termine, darf weder Alt-Liste noch Neu-Karte freie Zeit zeigen (Doppelbuchung)
  const ZEITRAUM = /\d{2}:\d{2}\s*[–-]\s*\d{2}:\d{2}/;
  for (const design of ['alt', 'neu']) {
    const f = await lauf({ design, rolle: 'owner', szenario: 'fehler' }, page => page.evaluate(() => ({ gaps: document.getElementById('gapsList')?.textContent || '', karte: document.querySelector('.px-k-frei')?.textContent || '' })));
    assert.ok(!ZEITRAUM.test(f.extra.gaps) && /nicht geladen/.test(f.extra.gaps), `V9.03 ${design}: keine freie Zeit bei Ladefehler (${f.extra.gaps.trim().slice(0, 80)})`);
    if (design === 'neu') assert.ok(!ZEITRAUM.test(f.extra.karte) && /nicht geladen/.test(f.extra.karte), 'V9.03 neu: Karte nennt Ladefehler');
    erg[`freiFehler_${design}`] = f.extra.gaps.trim().slice(0, 60);
  }
  // V9.05: Inhaberin neu lädt den Anfragen-Zähler beim Start (sonst „Zu erledigen“ dauerhaft „nicht verfügbar“); Alt unverändert ohne Abruf.
  const badge = page => page.evaluate(() => document.getElementById('anfragenNavBadge')?.dataset.pxStatus ?? null);
  const anfNeu = await lauf({ design: 'neu', rolle: 'owner' }, badge), anfAlt = await lauf({ design: 'alt', rolle: 'owner' }, badge);
  assert.equal(anfNeu.extra, 'ok', 'V9.05 neu: Anfragen-Zähler geladen'); assert.equal(anfAlt.extra, null, 'V9.05 alt: kein zusätzlicher Abruf');
  assert.ok(!/Nicht verfügbar: Online-Anfragen/.test(anfNeu.stand.voText + ''), 'V9.05 neu: keine Anfragen-Lücke');
  erg.anfragen = { neu: anfNeu.extra, alt: anfAlt.extra };
  // V9.08: Inhaberin sieht bei zwei Behandlern heute den Namen je Zeile; Mitarbeiterin (nur eigene Termine) nicht.
  const zeilen = page => page.evaluate(() => [...document.querySelectorAll('.px-k-list .px-termin .s')].map(e => e.textContent));
  const behO = await lauf({ design: 'neu', rolle: 'owner' }, zeilen), behM = await lauf({ design: 'neu', rolle: 'employee' }, zeilen);
  assert.ok(behO.extra.length > 0 && behO.extra.every(t => / · \S/.test(t)), `V9.08 Inhaberin: Behandler je Zeile (${behO.extra[0]})`);
  assert.ok(behM.extra.every(t => !/ · /.test(t)), 'V9.08 Mitarbeiterin: kein Behandlername');
  erg.behandler = behO.extra.length;
  // c)
  const maNeu = await lauf({ design: 'neu', rolle: 'employee' }), maAlt = await lauf({ design: 'alt', rolle: 'employee' });
  assert.equal(maNeu.stand.karte, 0, 'c) keine Karte'); assert.equal(maNeu.stand.bedarfInDom, false, 'c) keine Insel');
  assert.equal(maNeu.stand.voAlt?.inSlot, true, 'c) Altknoten wie bisher im Slot');
  // Neu liest je Tabelle höchstens so oft wie Alt (keine Handlungsbedarf-Abfrage für Mitarbeiterin). Weniger ist gewollt:
  // Aktivitätsfeed (V6.F05, E8) und Tageszentrale gibt es nur im bisherigen Design.
  for (const t of new Set([...Object.keys(maNeu.reads), ...Object.keys(maAlt.reads)])) {
    const n = maNeu.reads[t] || 0, a = maAlt.reads[t] || 0;
    assert.ok(n <= a, `c) Mitarbeiterin neu liest ${t} nicht öfter als alt (${n} > ${a})`);
  }
  assert.ok((maNeu.reads.prescriptions || 0) <= (maAlt.reads.prescriptions || 0), 'c) prescriptions nicht öfter');
  // V6.F07: Podologie (Fixture) – „in Therapie“ im neuen Design weg; Alt zeigt dort inzwischen die Tageszentrale.
  if (maAlt.stand.therapie !== null) { assert.equal(maNeu.stand.therapie, false, 'c) Podologie neu ohne „in Therapie“'); }
  // V6.F07: DOM-Folge = Telefon-Folge (Verordnungen vor Termine heute), für Inhaberin und Mitarbeiterin.
  for (const [n, l] of Object.entries({ neu, maNeu })) { const f = l.stand.kartenFolge; assert.ok(f.indexOf('px-k-vo') >= 0 && f.indexOf('px-k-vo') < f.indexOf('px-k-list') && f.indexOf('px-k-list') < f.indexOf('px-k-frei'), `V6.F07 ${n}: DOM-Folge ${f.join(',')}`); }
  // e)
  const klein = await lauf({ design: 'neu', rolle: 'owner', breite: 390 });
  assert.ok(!klein.stand.todo.some(z => z.breit), 'e) „Zu erledigen“ ohne Überlauf');
  assert.ok(klein.stand.ueberlauf <= 0, 'e) kein Dokument-Überlauf'); assert.equal(klein.stand.aussen, 0, 'e) Karte vollständig im Viewport');
  assert.ok(klein.stand.karte ? klein.stand.kachel.length >= 1 : (klein.stand.alles || /konnten gerade nicht geprüft werden|nichts zu tun/.test(klein.stand.voText || '')), 'e) Kacheln mit Treffer, Alles im Plan oder Kompaktzeile');
  // f)
  for (const [n, l] of Object.entries({ neu, fehl, maNeu, klein })) { assert.deepEqual(l.fehler, [], `f) ${n}: 0 Seitenfehler`); assert.equal(l.writes, 0, `f) ${n}: 0 Schreibversuche`); }
  erg.ok = true; erg.todo = neu.stand.todo; erg.todoText = neu.stand.todoText.slice(0, 300); erg.kacheln = neu.stand.kachel.map(k => `${k.lbl}=${k.zahl}`); erg.ownerReads = neu.reads; erg.maReads = maNeu.reads; erg.maAltReads = maAlt.reads;
  erg.therapie = { neu: maNeu.stand.therapie, alt: maAlt.stand.therapie }; erg.folge = neu.stand.kartenFolge;
  console.log(JSON.stringify(erg));
} catch (e) { console.error(JSON.stringify({ ok: false, fehler: String(e.message).slice(0, 400) })); process.exitCode = 1; }
finally { await browser.close(); await server.stop(); }
