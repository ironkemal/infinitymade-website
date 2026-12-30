/** Verordnung am Handy: ein Foto, alles Weitere im Hintergrund (module/verordnung-kamera.js; Kemal 26.12.2026).
 *  Erfundene Kamera (Leinwand mit Blatt auf dem Tisch), synthetischer Barcode aus fixtures/m3, kein Login, kein Schreibzugriff.
 *  Aufruf: node tools/browser-probe/verordnung-kamera-probe.mjs [--bilder ORDNER]. Eine JSON-Zeile, Exit 1 bei Abweichung. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { oeffneDashboard, starteBrowser, starteServer, ruhe } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18791';
const bi = process.argv.indexOf('--bilder'), bilder = bi > 0 ? process.argv[bi + 1] : null;
const server = await starteServer(), browser = await starteBrowser(), erg = [];

/** Kamera-Attrappe: `art` = barcode | text (Vordruck ohne Barcode) | beides | leer | verboten. Liefert auch ein Einzelfoto in voller Größe, wenn `foto`. */
async function kamera(page, art, { foto = true } = {}) {
  await page.evaluate(async ([a, f]) => {
    window.__spuren = [];
    const code = new Image(); code.src = '/tools/browser-probe/fixtures/m3/muster13.png'; await code.decode();
    const zeichne = (B, H) => {
      const blatt = document.createElement('canvas'); blatt.width = 2480; blatt.height = 3508;
      const c = blatt.getContext('2d'); c.fillStyle = '#f7e4e0'; c.fillRect(0, 0, 2480, 3508);
      if (a === 'barcode') {
        c.fillStyle = '#333'; c.font = '34px Arial';
        for (let i = 0; i < 36; i++) c.fillText(`Synthetische Zeile ${i} ohne Bedeutung`, 150, 200 + i * 72);
        c.fillStyle = '#fff'; c.fillRect(1470, 2970, 770, 240); c.imageSmoothingQuality = 'high'; c.drawImage(code, 1500, 3000, 709, 176);
      }
      if (a === 'text' || a === 'beides') {
        c.fillStyle = '#222'; const t = (s, l, o, f = '26px Arial') => { c.font = f; c.fillText(s, l, o); }, w = (s, l, o) => t(s, l, o, '42px Arial');
        t('Krankenkasse bzw. Kostenträger', 165, 175); w('Musterkasse Rheinland', 165, 235); t('Name, Vorname des Versicherten', 165, 300); w('Müller', 165, 365); w(a === 'beides' ? 'Zoë' : 'Jana', 165, 425);
        t('geb. am', 990, 365); w('08.03.75', 945, 425); w('Lindenallee 17a', 165, 485); w('53721 Siegburg', 165, 545);
        t('Kostenträgerkennung', 165, 625); w('104212059', 165, 680); t('Versicherten-Nr.', 545, 625); w('A123456780', 545, 680); t('Status', 990, 625); w('1000000', 990, 680);
        t('Betriebsstätten-Nr.', 165, 755); w('123456789', 165, 810); t('Arzt-Nr.', 545, 755); w('987654321', 545, 810); t('Datum', 970, 755); w('07.10.26', 970, 810);
        t('Heilmittelverordnung 13', 1360, 220, 'bold 66px Arial'); t('Behandlungsrelevante Diagnose(n)', 165, 990); t('ICD-10 - Code', 165, 1035); w('E11.74', 165, 1110);
        t('Diagnosegruppe', 165, 1290); w('DF', 480, 1290); t('Leitsymptomatik', 700, 1290);
        t('Heilmittel nach Maßgabe des Kataloges', 165, 1510); t('Behandlungseinheiten', 1770, 1510); w('Hornhautabtragung', 165, 1620); w('6', 1840, 1620); t('Ergänzendes Heilmittel', 165, 1890);
        if (a === 'beides') { c.fillStyle = '#fff'; c.fillRect(1470, 2300, 770, 240); c.imageSmoothingQuality = 'high'; c.drawImage(code, 1500, 2330, 709, 176); }
      }
      const t = document.createElement('canvas'); t.width = B; t.height = H; const x = t.getContext('2d');
      x.fillStyle = '#7a5a3c'; x.fillRect(0, 0, B, H); x.imageSmoothingQuality = 'high'; x.filter = `blur(${B / 3000 * 1.4}px)`;
      const k = Math.min(B * 0.84 / 2480, H * 0.84 / 3508); x.translate(B / 2, H / 2); x.rotate(0.05); x.transform(1, 0.02, 0.03, 1, 0, 0);
      x.drawImage(blatt, -1240 * k, -1754 * k, 2480 * k, 3508 * k); blatt.width = 0;
      return t;
    };
    window.__blattfoto = zeichne;
    navigator.mediaDevices.getUserMedia = async () => {
      if (a === 'verboten') throw new DOMException('synthetisch', 'NotAllowedError');
      const bild = zeichne(1440, 1920), lauf = document.createElement('canvas'); lauf.width = 1440; lauf.height = 1920;
      const x = lauf.getContext('2d'), mal = () => x.drawImage(bild, 0, 0); mal(); setInterval(mal, 120);
      const s = lauf.captureStream(10); window.__spuren.push(...s.getTracks()); return s;
    };
    window.ImageCapture = class { getPhotoCapabilities() { return Promise.resolve({ imageWidth: { max: 3000 }, imageHeight: { max: 4000 }, fillLightMode: ['off'] }); }
      takePhoto() { return f ? new Promise((ok) => zeichne(3000, 4000).toBlob(ok, 'image/jpeg', 0.92)) : Promise.reject(new Error('synthetisch')); } };
  }, [art, foto]);
}
async function mit(name, o, fn) {
  const n = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 390, hoehe: 844, rolle: 'owner', design: 'neu', ...o }), p = n.page;
  const konsole = konsoleBeobachten(p);
  if (!o.rechner) await p.evaluate(() => { Object.defineProperty(screen.orientation, 'type', { get: () => (innerHeight > innerWidth ? 'portrait-primary' : 'landscape-primary') }); dispatchEvent(new Event('resize')); });
  await ruhe(p, 300);
  await fn(p, async (s) => { if (bilder) await p.screenshot({ path: join(bilder, `${name}-${s}.png`) }); });
  assert.deepEqual([...n.protokoll.seitenfehler, ...n.protokoll.konsole, ...konsole.fehler], [], name);
  await n.kontext.close(); erg.push(name);
}
const stufe = (p, s) => p.waitForSelector(`.px-kam[data-stufe="${s}"]`, { timeout: 15000 });
const plusVerordnung = async (p) => { await p.locator('[data-ziel=plus]').click(); await p.locator('.px-blatt .px-blatt-zeile', { hasText: 'Verordnung' }).click(); };
const maskeAuf = (p) => p.waitForSelector('#rezeptModal:not([hidden])', { timeout: 30000 });
const spurenAus = (p) => p.evaluate(() => window.__spuren.length > 0 && window.__spuren.every((t) => t.readyState === 'ended'));
const beleg = (p) => p.evaluate(async () => {
  const src = await (await fetch('/dashboard.js')).text();
  const m = await import('/' + src.match(/module\/rezept-beleg\.js\?v=[a-z0-9]+/)[0]), b = m.belegVorgemerkt();
  if (!b) return null;
  const i = await createImageBitmap(b.blob); return { art: b.blob.type, hoehe: i.height, verhaeltnis: Math.round(i.height / i.width * 100) / 100 };
});
const masse = (p) => p.evaluate(() => {
  const k = document.querySelector('.px-kam').getBoundingClientRect();
  return { ganz: [k.left, k.top, k.width, k.height].join() === [0, 0, innerWidth, innerHeight].join(),
    klein: [...document.querySelectorAll('.px-kam button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.width < 44 || r.height < 44 || r.right > innerWidth || r.bottom > innerHeight || r.top < 0); }).map((b) => b.textContent || b.ariaLabel) };
});
const GUT = { ganz: true, klein: [] };
const marken = (p) => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#rzMaskeWrap [data-rz-marke]')].filter((e) => e.id).map((e) => [e.id, e.dataset.rzMarke])));
const wert = (p, id) => p.locator('#' + id).inputValue();
const knoepfe = (p) => p.locator('.px-kam-knopf').allTextContents();

const FAELLE = [
  () => mit('ein-foto', {}, async (p, bild) => {
    await kamera(p, 'barcode');
    await p.locator('[data-ziel=plus]').click();
    assert.deepEqual(await p.locator('.px-blatt .px-blatt-zeile').allTextContents(), ['Termin', 'Patient', 'Verordnung', 'Rechnung schreiben']);
    await p.locator('.px-blatt .px-blatt-zeile', { hasText: 'Verordnung' }).click();
    await stufe(p, 'kamera'); await p.waitForSelector('.px-kam[data-blatt]', { timeout: 8000 }); await ruhe(p, 250); await bild('kamera');
    assert.ok(await p.locator('#rezeptScanModal').isHidden(), 'kein Auswahlmenü davor');
    assert.deepEqual(await masse(p), GUT);
    // Das Lesen kann schneller fertig sein als die nächste Abfrage von außen: in der Seite mitschreiben, dass das Blatt zu sehen war.
    await p.evaluate(() => { new MutationObserver(() => { if (document.querySelector('.px-kam-bild img[src]:not([hidden])')) window.__blattGezeigt = true; }).observe(document.querySelector('.px-kam'), { subtree: true, attributes: true }); });
    await p.locator('[data-kam=foto]').click(); await p.waitForFunction(() => window.__blattGezeigt === true); await bild('liest');
    await maskeAuf(p); await p.waitForFunction(() => document.getElementById('rzPatName').value === 'Müller');
    assert.equal(await p.locator('.px-kam').count(), 0); assert.ok(await spurenAus(p), 'Kamera ist aus');
    assert.deepEqual(await beleg(p), { art: 'image/jpeg', hoehe: 3000, verhaeltnis: 1.41 }, 'zugeschnittene Seite wird der Beleg');
    await p.waitForSelector('#rzAbgleich', { state: 'attached' }); await ruhe(p, 300); await bild('maske');
  }),
  () => mit('ohne-barcode', {}, async (p, bild) => { // Kemal 30.12.2026: ohne Barcode kommt alles aus dem Text, gelb bis zur Bestätigung
    await kamera(p, 'text'); await plusVerordnung(p); await stufe(p, 'kamera'); await ruhe(p, 400);
    await p.locator('[data-kam=foto]').click(); await p.waitForSelector('.px-kam[data-bild][data-stufe="liest"]', { timeout: 15000 });
    assert.deepEqual(await knoepfe(p), ['Neu aufnehmen', 'Rand anpassen']); await ruhe(p, 350); await bild('liest'); assert.deepEqual(await masse(p), GUT);
    await maskeAuf(p); await p.waitForSelector('#rzHm[data-rz-marke]', { timeout: 10000 });
    const w = {}; for (const id of ['rzPatName', 'rzPatVorname', 'rzPatVersNr', 'rzPatOrt', 'rzIcd', 'rzDg', 'rzHm', 'rzAnzahl', 'rzAusstDate', 'rzLanr']) w[id] = await wert(p, id);
    assert.deepEqual(w, { rzPatName: 'Müller', rzPatVorname: 'Jana', rzPatVersNr: 'A123456780', rzPatOrt: '53721 Siegburg', rzIcd: 'E11.74', rzDg: 'DF', rzHm: 'Hornhautabtragung', rzAnzahl: '6', rzAusstDate: '2026-10-07', rzLanr: '987654321' });
    assert.ok(Object.values(await marken(p)).every((m) => m === 'papier')); assert.equal((await beleg(p)).hoehe, 3000);
    await ruhe(p, 300); await bild('maske'); await p.locator('#rzIcd').scrollIntoViewIfNeeded(); await bild('maske-unten');
    await p.locator('#rzIcd').fill('E11.75'); assert.equal((await marken(p)).rzIcd, undefined, 'geändert: keine Marke mehr');
    await p.locator('#rzBarcodeBestaetigt').check(); assert.deepEqual(await marken(p), {}, 'bestätigt: nichts mehr offen');
  }),
  () => mit('beides', { theme: 'dunkel' }, async (p, bild) => { // Barcode und Text: was übereinstimmt, bekommt den grünen Haken
    await kamera(p, 'beides'); await plusVerordnung(p); await stufe(p, 'kamera'); await ruhe(p, 400);
    await p.locator('[data-kam=foto]').click(); await maskeAuf(p); await p.waitForSelector('.rz-marken-erklaerung', { state: 'attached', timeout: 45000 });
    const m = await marken(p); await ruhe(p, 300); await bild('maske'); await p.locator('#rzIcd').scrollIntoViewIfNeeded(); await bild('maske-unten');
    for (const id of ['rzPatName', 'rzPatVersNr', 'rzIcd', 'rzDg', 'rzHm', 'rzAnzahl', 'rzAusstDate']) assert.equal(m[id], 'gleich', id);
    for (const id of ['rzPatStrasse', 'rzPatOrt']) assert.equal(m[id], 'papier', id);
  }),
  () => mit('rand', {}, async (p, bild) => {
    await kamera(p, 'text'); await plusVerordnung(p); await stufe(p, 'kamera'); await ruhe(p, 400);
    await p.locator('[data-kam=foto]').click(); await p.locator('.px-kam-knopf', { hasText: 'Rand anpassen' }).click({ timeout: 15000 }); await stufe(p, 'rand');
    assert.deepEqual(await masse(p), GUT); assert.deepEqual(await knoepfe(p), ['Ganzes Foto', 'Übernehmen']); await ruhe(p, 200); await bild('ecken');
    const ecke = p.locator('.px-kam-rand g').nth(2), k = await ecke.boundingBox(); assert.ok(k.width >= 44 && k.height >= 44, 'Griff groß genug');
    const x = k.x + k.width / 2, y = k.y + k.height / 2;
    await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(60, 160, { steps: 4 }); assert.ok(await p.locator('.px-kam-lupe').isVisible());
    await p.mouse.up(); assert.ok(await p.locator('.px-kam-lupe').isHidden());
    await p.locator('.px-kam-knopf', { hasText: 'Übernehmen' }).click(); assert.match(await p.locator('.px-kam-hinweis').textContent(), /kein Blatt/);
    const n = await ecke.boundingBox(); await p.mouse.move(n.x + n.width / 2, n.y + n.height / 2); await p.mouse.down(); await p.mouse.move(x + 3, y + 3, { steps: 4 }); await bild('ziehen'); await p.mouse.up();
    await p.locator('.px-kam-knopf', { hasText: 'Übernehmen' }).click(); await maskeAuf(p); await p.waitForFunction(() => document.getElementById('rzHm').value === 'Hornhautabtragung');
    assert.ok(await spurenAus(p)); assert.equal(await p.locator('.px-kam').count(), 0);
  }),
  () => mit('ohne-einzelfoto', { theme: 'dunkel' }, async (p) => { // iPhone und Geräte, deren takePhoto scheitert: das laufende Bild zählt
    await kamera(p, 'barcode', { foto: false }); await plusVerordnung(p); await stufe(p, 'kamera'); await ruhe(p, 400);
    await p.locator('[data-kam=foto]').click(); await maskeAuf(p);
    await p.waitForFunction(() => document.getElementById('rzPatName').value === 'Müller');
  }),
  () => mit('unlesbar', {}, async (p, bild) => {
    await kamera(p, 'leer'); await plusVerordnung(p); await stufe(p, 'kamera'); await ruhe(p, 400);
    await p.locator('[data-kam=foto]').click(); await p.waitForSelector('.px-kam[data-stufe="fehler"]', { timeout: 40000 }); await ruhe(p, 200); await bild('fehler');
    assert.deepEqual(await masse(p), GUT);
    assert.deepEqual(await p.locator('.px-kam-knopf').allTextContents(), ['Neu aufnehmen', 'Foto behalten, von Hand ausfüllen', 'Rand anpassen']);
    await p.locator('.px-kam-knopf').first().click(); await stufe(p, 'kamera'); await ruhe(p, 300);
    await p.locator('[data-kam=foto]').click(); await p.waitForSelector('.px-kam[data-stufe="fehler"]', { timeout: 40000 });
    await p.locator('.px-kam-knopf').nth(1).click(); await maskeAuf(p); await p.waitForSelector('#rzScanBeleg:not([hidden])');
    assert.equal((await beleg(p)).verhaeltnis, 1.41); assert.match(await p.locator('#rzBelegAblageText').textContent(), /in der Patientenakte gespeichert/);
    assert.equal(await p.locator('#rzPatName').inputValue(), '');
  }),
  () => mit('keine-erlaubnis', { breite: 360, hoehe: 640 }, async (p, bild) => {
    await kamera(p, 'verboten'); await plusVerordnung(p); await stufe(p, 'fehler'); await bild('fehler');
    assert.match(await p.locator('.px-kam-hinweis').textContent(), /nicht freigegeben/); assert.deepEqual(await masse(p), GUT);
    await p.waitForFunction(() => history.state?.pxWache); await p.goBack(); await p.waitForSelector('.px-kam', { state: 'detached' }); await ruhe(p, 350);
    assert.equal(await p.evaluate(() => document.querySelector('.panel.active').id), 'panel-overview', 'Zurück schließt nur die Kamera');
    await plusVerordnung(p); await stufe(p, 'fehler'); await p.locator('[data-kam=hand]').click(); await maskeAuf(p);
    assert.ok(await p.locator('#rezeptScanModal').isHidden());
  }),
  () => mit('datei-quer', { breite: 844, hoehe: 390 }, async (p, bild) => {
    await kamera(p, 'barcode'); await plusVerordnung(p); await stufe(p, 'kamera'); await ruhe(p, 400); await bild('kamera'); assert.deepEqual(await masse(p), GUT);
    const foto = Buffer.from(await p.evaluate(async () => (await new Promise((ok) => window.__blattfoto(3000, 4000).toBlob(ok, 'image/jpeg', 0.9))).arrayBuffer().then((b) => btoa(Array.from(new Uint8Array(b), (x) => String.fromCharCode(x)).join('')))), 'base64');
    const wahl = p.waitForEvent('filechooser'); await p.locator('[data-kam=datei]').click(); await (await wahl).setFiles({ name: 'blatt.jpg', mimeType: 'image/jpeg', buffer: foto });
    await maskeAuf(p); await p.waitForFunction(() => document.getElementById('rzPatName').value === 'Müller'); assert.ok(await spurenAus(p));
  }),
  () => mit('pdf-tablet', { breite: 800, hoehe: 1200 }, async (p, bild) => {
    await kamera(p, 'barcode'); await plusVerordnung(p); await stufe(p, 'kamera'); await ruhe(p, 400); await bild('kamera'); assert.deepEqual(await masse(p), GUT);
    await p.locator('.px-kam input[type=file]').setInputFiles('tools/browser-probe/fixtures/m3/muster13.pdf');
    await maskeAuf(p); await p.waitForFunction(() => document.getElementById('rzPatName').value === 'Müller');
  }),
  () => mit('rechner', { breite: 1280, hoehe: 900, rechner: true }, async (p, bild) => {
    await p.locator('.px-neu').click(); await p.locator('#pxNeuMenue button, #pxNeuMenue [role=menuitem]').filter({ hasText: 'Verordnung' }).click();
    await p.waitForSelector('#rezeptScanModal:not([hidden])'); await ruhe(p, 250); await bild('wahl');
    assert.equal(await p.locator('.px-kam').count(), 0);
    const legeAb = (n) => p.evaluate(async (anzahl) => {
      const t = new DataTransfer(), b = await (await fetch('/tools/browser-probe/fixtures/m3/muster13.pdf')).blob();
      for (let i = 0; i < anzahl; i++) t.items.add(new File([b], `r${i}.pdf`, { type: 'application/pdf' }));
      document.getElementById('rxScanFileBtn').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: t }));
    }, n);
    await legeAb(2); assert.match(await p.locator('#rxScanError').textContent(), /nur eine Datei/);
    await legeAb(1); await maskeAuf(p); await p.waitForFunction(() => document.getElementById('rzPatName').value === 'Müller');
  }),
  () => mit('rechner-unlesbar', { breite: 1280, hoehe: 900, rechner: true }, async (p, bild) => { // nichts gelesen: Der Scan bleibt trotzdem
    await kamera(p, 'leer');
    await p.locator('.px-neu').click(); await p.locator('#pxNeuMenue button, #pxNeuMenue [role=menuitem]').filter({ hasText: 'Verordnung' }).click(); await p.waitForSelector('#rezeptScanModal:not([hidden])');
    const foto = Buffer.from(await p.evaluate(async () => (await new Promise((ok) => window.__blattfoto(1500, 2000).toBlob(ok, 'image/jpeg', 0.9))).arrayBuffer().then((b) => btoa(Array.from(new Uint8Array(b), (x) => String.fromCharCode(x)).join('')))), 'base64');
    await p.locator('#rxScanFileInput').setInputFiles({ name: 'blatt.jpg', mimeType: 'image/jpeg', buffer: foto });
    await p.locator('#rxScanBehaltenBtn').waitFor({ timeout: 45000 }); await ruhe(p, 200); await bild('fehler');
    await p.locator('#rxScanBehaltenBtn').click(); await maskeAuf(p); await p.waitForSelector('#rzScanBeleg:not([hidden])');
    assert.equal((await beleg(p)).verhaeltnis, 1.41); assert.equal(await wert(p, 'rzPatName'), ''); assert.ok(await p.locator('#rezeptScanModal').isHidden());
    // Verkleinert wird erst für die Akte.
    const akte = await p.evaluate(async () => { const m = await import('/' + (await (await fetch('/dashboard.js')).text()).match(/module\/rezept-beleg\.js\?v=[a-z0-9]+/)[0]), b = m.belegVorgemerkt();
      const c = document.createElement('canvas'); c.width = 2121; c.height = 3000; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 2121, 3000); x.fillStyle = '#222'; x.font = '40px Arial'; for (let i = 0; i < 60; i++) x.fillText(`Synthetische Zeile ${i} ohne Bedeutung`, 80, 60 + i * 48);
      const gross = await m.belegAusLeinwand(c), klein = await m.fuerAkte(gross), i = await createImageBitmap(klein);
      return { hoehe: i.height, kleiner: klein.size < gross.blob.size * 0.6, gleich: await m.fuerAkte(gross) === klein, vorgemerkt: !!b }; });
    assert.deepEqual(akte, { hoehe: 2200, kleiner: true, gleich: true, vorgemerkt: true });
  }),
];
let fehler = 0;
const nur = process.env.FALL ? [FAELLE[+process.env.FALL]] : FAELLE;
// Drei gleichzeitig: schnell genug, ohne dass die Texterkennung sich gegenseitig ausbremst.
await Promise.all([0, 1, 2].map(async (z) => { for (let i = z; i < nur.length; i += 3) { try { await nur[i](); } catch (e) { fehler++; console.error(`Fall ${i}: ${e.message}`); } } }));
await browser.close(); await server.schliesse?.();
console.log(JSON.stringify({ ok: !fehler, erg }));
process.exit(fehler ? 1 : 0);
