/** Verordnung am Handy: ein Foto, alles Weitere im Hintergrund (module/verordnung-kamera.js; Kemal 26.12.2026).
 *  Erfundene Kamera (Leinwand mit Blatt auf dem Tisch), synthetischer Barcode aus fixtures/m3, kein Login, kein Schreibzugriff.
 *  Aufruf: node tools/browser-probe/verordnung-kamera-probe.mjs [--bilder ORDNER]. Eine JSON-Zeile, Exit 1 bei Abweichung. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { konsoleBeobachten } from './konsole.mjs';
import { oeffneDashboard, starteBrowser, starteServer, ruhe } from '../redesign-harness.mjs';
process.env.REDESIGN_PORT ||= '18791';
const bi = process.argv.indexOf('--bilder'), bilder = bi > 0 ? process.argv[bi + 1] : null;
const server = await starteServer(), browser = await starteBrowser(), erg = [];

/** Kamera-Attrappe: `art` = barcode | leer | verboten. Liefert auch ein Einzelfoto in voller Größe, wenn `foto`. */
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
  assert.deepEqual(n.protokoll.seitenfehler, [], name);
  assert.deepEqual([...n.protokoll.konsole, ...konsole.fehler], [], name);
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
  () => mit('ohne-einzelfoto', { theme: 'dunkel' }, async (p) => { // iPhone und Geräte, deren takePhoto scheitert: das laufende Bild zählt
    await kamera(p, 'barcode', { foto: false }); await plusVerordnung(p); await stufe(p, 'kamera'); await ruhe(p, 400);
    await p.locator('[data-kam=foto]').click(); await maskeAuf(p);
    await p.waitForFunction(() => document.getElementById('rzPatName').value === 'Müller');
  }),
  () => mit('unlesbar', {}, async (p, bild) => {
    await kamera(p, 'leer'); await plusVerordnung(p); await stufe(p, 'kamera'); await ruhe(p, 400);
    await p.locator('[data-kam=foto]').click(); await p.waitForSelector('.px-kam[data-stufe="fehler"]', { timeout: 40000 }); await ruhe(p, 200); await bild('fehler');
    assert.deepEqual(await masse(p), GUT);
    assert.deepEqual(await p.locator('.px-kam-knopf').allTextContents(), ['Neu aufnehmen', 'Foto behalten, von Hand ausfüllen']);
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
];
let fehler = 0;
const nur = process.env.FALL ? [FAELLE[+process.env.FALL]] : FAELLE;
// Drei gleichzeitig: schnell genug, ohne dass die Texterkennung sich gegenseitig ausbremst.
await Promise.all([0, 1, 2].map(async (z) => { for (let i = z; i < nur.length; i += 3) { try { await nur[i](); } catch (e) { fehler++; console.error(`Fall ${i}: ${e.message}`); } } }));
await browser.close(); await server.schliesse?.();
console.log(JSON.stringify({ ok: !fehler, erg }));
process.exit(fehler ? 1 : 0);
