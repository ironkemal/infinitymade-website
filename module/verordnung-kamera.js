// @ts-check
/**
 * verordnung-kamera.js — am Handy: „Verordnung“ antippen, Blatt fotografieren, fertig.
 *
 * Kemal, 26.12.2026: keine zwei Schritte (erst Barcode, dann Blatt) und kein Auswahlmenü davor. Man fotografiert
 * das Blatt wie zum Abheften. Zuschneiden, Barcode und Text laufen danach von selbst; links liegt die
 * Dateiauswahl, rechts das Eintippen von Hand. Am Computer bleibt die Wahl (module/verordnung-anlegen.js).
 *
 * Diese Datei ist nur die Aufnahme. Gelesen wird in rezept-barcode-scan.js, übernommen in rezept-in-maske.js.
 * Bis zum Speichern der Verordnung bleibt das Foto im Arbeitsspeicher (Konsey 30.11.2026).
 */
import { liesBlattfoto, scanneRezeptLokal, seiteAlsLeinwand } from './rezept-barcode-scan.js?v=20261226ks1';
import { richteGerade, sucheInQuelle } from './blatt-erkennung.js?v=20261226ks1';
import { belegAusLeinwand } from './rezept-beleg.js?v=20261225rb1';

/** @typedef {import('./blatt-erkennung.js').Ecken} Ecken */

const SVG = (/** @type {string} */ p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICON = {
  zu: SVG('<path d="M6 6l12 12M18 6 6 18"/>'),
  licht: SVG('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
  datei: SVG('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M12 18v-6M9 14.5l3-3 3 3"/>'),
  hand: SVG('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  neu: SVG('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
};
const TEXT = {
  suchen: 'Ganze Vorderseite ins Bild halten',
  erkannt: 'Blatt erkannt. Jetzt aufnehmen',
  liest: 'Verordnung wird gelesen …',
};
/** So lange darf die Kamera für ein Foto in voller Auflösung brauchen; danach nehmen wir das laufende Bild. */
const FOTO_FRIST = 4000;

/** Reine Hilfe (testbar): Warum ging die Kamera nicht auf, und was hilft? @param {string} name */
export function kameraFehlerText(name) {
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Die Kamera ist für Praxura nicht freigegeben. Bitte in den Einstellungen des Handys unter Apps erlauben und dann erneut versuchen.';
  if (name === 'NotFoundError') return 'An diesem Gerät wurde keine Kamera gefunden.';
  if (name === 'NotReadableError') return 'Die Kamera wird gerade von einer anderen App benutzt. Bitte diese schließen und erneut versuchen.';
  return 'Die Kamera konnte nicht geöffnet werden.';
}

/** Ganzes Bild als „Blatt“, wenn keins sicher erkannt wurde. @returns {Ecken} */
const ganzesBild = (/** @type {number} */ b, /** @type {number} */ h) => [{ x: 0, y: 0 }, { x: b, y: 0 }, { x: b, y: h }, { x: 0, y: h }];

/** Foto in höchster Auflösung; `null`, wenn das Gerät das nicht oder nicht rechtzeitig kann. @param {MediaStreamTrack} spur */
async function vollesFoto(spur) {
  const Klasse = /** @type {any} */ (window).ImageCapture;
  if (typeof Klasse?.prototype?.takePhoto !== 'function') return null;
  const frist = new Promise((ok) => setTimeout(() => ok(null), FOTO_FRIST));
  const foto = (async () => {
    const kamera = new Klasse(spur);
    /** @type {Record<string, unknown>} */ const wunsch = {};
    try {
      const kann = await kamera.getPhotoCapabilities();
      if (kann?.fillLightMode?.includes('off')) wunsch.fillLightMode = 'off';   // Blitz spiegelt auf dem Papier
      if (kann?.imageWidth?.max && kann?.imageHeight?.max) {
        const f = Math.min(1, 4096 / Math.max(kann.imageWidth.max, kann.imageHeight.max));
        wunsch.imageWidth = Math.round(kann.imageWidth.max * f); wunsch.imageHeight = Math.round(kann.imageHeight.max * f);
      }
    } catch { /* ohne Angaben fotografieren */ }
    const blob = await kamera.takePhoto(wunsch).catch(() => kamera.takePhoto());
    return blob?.size ? blob : null;
  })().catch(() => null);
  const blob = /** @type {Blob | null} */ (await Promise.race([foto, frist]));
  return blob ? seiteAlsLeinwand(/** @type {any} */ (blob)).catch(() => null) : null;
}

/** @type {(() => void) | null} */
let offen = null;
/** Offene Kamera schließen (z. B. wenn die Seite wechselt). */
export function schliesseVerordnungKamera() { offen?.(); }

/**
 * @param {{
 *   fertig: (ergebnis: any) => unknown,
 *   nurBild: (o: { dataUri: string, beleg: import('./rezept-beleg.js').Beleg | null }) => unknown,
 *   vonHand: () => unknown,
 * }} k
 */
export function oeffneVerordnungKamera(k) {
  schliesseVerordnungKamera();
  const dialog = document.createElement('dialog');
  dialog.className = 'px-kam';
  dialog.setAttribute('aria-labelledby', 'pxKamTitel');
  dialog.innerHTML = `
    <div class="px-kam-kopf">
      <button type="button" class="px-kam-rund" data-kam="zu" aria-label="Schließen">${ICON.zu}</button>
      <h2 id="pxKamTitel" tabindex="-1">Verordnung</h2>
      <button type="button" class="px-kam-rund" data-kam="licht" aria-label="Licht" aria-pressed="false" hidden>${ICON.licht}</button>
    </div>
    <div class="px-kam-bild">
      <video autoplay playsinline muted aria-hidden="true"></video>
      <svg class="px-kam-rahmen" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><polygon points=""/></svg>
      <img alt="Aufgenommene Verordnung" hidden>
      <span class="px-kam-strahl" aria-hidden="true"></span>
    </div>
    <p class="px-kam-hinweis" role="status"></p>
    <div class="px-kam-wahl"></div>
    <div class="px-kam-fuss">
      <button type="button" class="px-kam-neben" data-kam="datei">${ICON.datei}<span>Datei</span></button>
      <button type="button" class="px-kam-ausloeser" data-kam="foto" aria-label="Foto aufnehmen"><span></span></button>
      <button type="button" class="px-kam-neben" data-kam="hand">${ICON.hand}<span>Von Hand</span></button>
    </div>
    <input type="file" accept="image/*,application/pdf,.pdf" hidden>`;
  const $ = (/** @type {string} */ s) => /** @type {any} */ (dialog.querySelector(s));
  const video = /** @type {HTMLVideoElement} */ ($('video')), rahmen = $('.px-kam-rahmen'), vieleck = $('polygon'), bild = /** @type {HTMLImageElement} */ ($('img'));
  const hinweis = $('.px-kam-hinweis'), wahl = $('.px-kam-wahl'), eingabe = /** @type {HTMLInputElement} */ ($('input')), licht = $('[data-kam="licht"]'), ausloeser = $('[data-kam="foto"]');

  /** @type {MediaStream | null} */ let strom = null;
  /** @type {AbortController} */ let lauf = new AbortController();
  let stufe = 'start', zu = false, uhr = 0, verfehlt = 0;
  const suchLeinwand = document.createElement('canvas');

  const sage = (/** @type {string} */ t) => { if (hinweis.textContent !== t) hinweis.textContent = t; };
  const setze = (/** @type {'start' | 'kamera' | 'liest' | 'fehler'} */ s) => {
    stufe = s; dialog.dataset.stufe = s;
    ausloeser.disabled = s !== 'kamera';
    if (s !== 'fehler') wahl.replaceChildren();
  };
  function stoppe() {
    clearTimeout(uhr);
    strom?.getTracks().forEach((t) => t.stop());
    strom = null; video.srcObject = null; licht.hidden = true; licht.setAttribute('aria-pressed', 'false'); vieleck.setAttribute('points', '');
    delete dialog.dataset.blatt;
  }
  function schliesse(/** @type {(() => unknown) | undefined} */ danach) {
    if (zu) return;
    zu = true; offen = null; lauf.abort(); stoppe();
    suchLeinwand.width = suchLeinwand.height = 0;
    document.removeEventListener('visibilitychange', sichtbarkeit); window.removeEventListener('pagehide', weg);
    if (dialog.open) dialog.close();
    dialog.remove();
    danach?.();
  }
  const weg = () => schliesse();
  /** App im Hintergrund: Kamera aus. Zurück: wieder an, falls noch kein Foto gemacht ist. */
  function sichtbarkeit() {
    if (document.hidden) { if (stufe === 'kamera' || stufe === 'start') { lauf.abort(); stoppe(); setze('start'); } }
    else if (stufe === 'start' && !strom) void starteKamera();
  }
  function knoepfe(/** @type {{ text: string, tun: () => unknown, haupt?: boolean }[]} */ liste) {
    wahl.replaceChildren(...liste.map((o) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = o.text; b.className = o.haupt ? 'px-kam-knopf px-kam-knopf--haupt' : 'px-kam-knopf';
      b.addEventListener('click', () => o.tun());
      return b;
    }));
  }

  // ── Kamera ──
  async function starteKamera() {
    lauf.abort(); lauf = new AbortController(); stoppe();
    const signal = lauf.signal;
    bild.hidden = true; bild.removeAttribute('src');
    setze('start'); sage('Kamera wird geöffnet …');
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'SecurityError');
      const feinFoto = typeof /** @type {any} */ (window).ImageCapture?.prototype?.takePhoto === 'function';
      // Ohne eigenes Foto (iPhone) ist das laufende Bild die Aufnahme: dann so fein wie möglich.
      const groesse = feinFoto ? { width: { ideal: 2560 }, height: { ideal: 1920 } } : { width: { ideal: 3840 }, height: { ideal: 2160 } };
      let neu;
      try { neu = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, ...groesse } }); }
      catch (e) {
        if (!(e instanceof DOMException) || !['OverconstrainedError', 'NotFoundError', 'AbortError'].includes(e.name)) throw e;
        neu = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      }
      if (signal.aborted || zu) { neu.getTracks().forEach((t) => t.stop()); return; }
      strom = neu; video.srcObject = neu;
      await video.play();
      if (signal.aborted) return;
      const spur = neu.getVideoTracks()[0];
      // Nimmt das Betriebssystem die Kamera weg (Anruf), steht das Bild sonst einfach still.
      spur?.addEventListener('ended', () => { if (strom === neu && stufe === 'kamera') { stoppe(); zeigeKameraFehler('NotReadableError'); } });
      licht.hidden = !(/** @type {any} */ (spur?.getCapabilities?.())?.torch);
      setze('kamera'); sage(TEXT.suchen); verfehlt = 0;
      suche(signal);
    } catch (e) {
      if (signal.aborted || zu) return;
      stoppe(); zeigeKameraFehler(e instanceof Error ? e.name : '');
    }
  }
  function zeigeKameraFehler(/** @type {string} */ name) {
    setze('fehler'); sage(kameraFehlerText(name));
    knoepfe([{ text: 'Erneut versuchen', haupt: true, tun: starteKamera }]);
  }
  /** Zeigt laufend, welches Blatt erkannt ist. Nur Anzeige; zugeschnitten wird anhand des fertigen Fotos. */
  function suche(/** @type {AbortSignal} */ signal) {
    if (signal.aborted || stufe !== 'kamera') return;
    const start = performance.now(), b = video.videoWidth, h = video.videoHeight;
    if (b && h) {
      rahmen.setAttribute('viewBox', `0 0 ${b} ${h}`);
      const e = sucheInQuelle(video, b, h, suchLeinwand, 240);
      verfehlt = e ? 0 : verfehlt + 1;
      if (e) vieleck.setAttribute('points', e.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' '));
      if (e || verfehlt > 2) { dialog.toggleAttribute('data-blatt', !!e); sage(e ? TEXT.erkannt : TEXT.suchen); }
    }
    // Langsame Geräte bekommen mindestens doppelt so viel Pause wie Arbeit, damit das Bild flüssig bleibt.
    uhr = window.setTimeout(() => suche(signal), Math.max(180, 2 * (performance.now() - start)));
  }

  // ── Foto → Seite → lesen ──
  async function nimmAuf() {
    const spur = strom?.getVideoTracks()[0];
    if (stufe !== 'kamera' || !spur || !video.videoWidth) return;
    lauf.abort(); lauf = new AbortController();
    const signal = lauf.signal;
    clearTimeout(uhr); setze('liest'); sage('Foto wird aufgenommen …');
    // Das laufende Bild sofort sichern: Es ist Standbild und Ersatz zugleich.
    const standbild = document.createElement('canvas');
    standbild.width = video.videoWidth; standbild.height = video.videoHeight;
    standbild.getContext('2d')?.drawImage(video, 0, 0);
    video.pause();
    const foto = await vollesFoto(spur);
    if (signal.aborted) { standbild.width = 0; return; }
    stoppe();
    if (foto) standbild.width = standbild.height = 0;
    await verarbeite(foto || standbild, signal);
  }
  async function nimmDatei(/** @type {File} */ datei) {
    lauf.abort(); lauf = new AbortController();
    const signal = lauf.signal;
    stoppe(); setze('liest'); sage(TEXT.liest); bild.hidden = true;
    const pdf = datei.type === 'application/pdf' || /\.pdf$/i.test(datei.name);
    try {
      if (pdf) {
        // Kann mehrere Seiten haben; den richtigen Weg kennt der vorhandene Leser.
        const ergebnis = await scanneRezeptLokal(datei, { signal, textFallback: true, mitBeleg: true });
        if (!signal.aborted) schliesse(() => k.fertig(ergebnis));
        return;
      }
      const foto = await seiteAlsLeinwand(datei);
      if (!signal.aborted) await verarbeite(foto, signal);
    } catch (e) {
      if (signal.aborted) return;
      const seite = pdf ? await seiteAlsLeinwand(datei).catch(() => null) : null;
      if (!signal.aborted) await gescheitert(e, seite);
    }
  }
  async function verarbeite(/** @type {HTMLCanvasElement} */ foto, /** @type {AbortSignal} */ signal) {
    /** @type {HTMLCanvasElement | null} */ let seite = null;
    try {
      const ecken = sucheInQuelle(foto, foto.width, foto.height) || ganzesBild(foto.width, foto.height);
      seite = await richteGerade(foto, ecken, { signal });
      zeige(seite); sage(TEXT.liest);
      await new Promise((weiter) => requestAnimationFrame(() => setTimeout(weiter, 0)));   // Seite erst zeigen, dann rechnen
      const ergebnis = await liesBlattfoto(foto, seite, ecken, { signal });
      if (!signal.aborted) schliesse(() => k.fertig(ergebnis));
    } catch (e) {
      if (!signal.aborted) { await gescheitert(e, seite); seite = null; }
    } finally {
      foto.width = foto.height = 0;
      if (seite) seite.width = seite.height = 0;
    }
  }
  function zeige(/** @type {HTMLCanvasElement} */ seite) {
    const f = Math.min(1, 1200 / Math.max(seite.width, seite.height)), klein = document.createElement('canvas');
    klein.width = Math.max(1, Math.round(seite.width * f)); klein.height = Math.max(1, Math.round(seite.height * f));
    klein.getContext('2d')?.drawImage(seite, 0, 0, klein.width, klein.height);
    bild.src = klein.toDataURL('image/jpeg', 0.8); bild.hidden = false;
    klein.width = klein.height = 0;
  }
  /** Nicht lesbar: Das Foto ist trotzdem brauchbar, abgetippt wird dann daneben. */
  async function gescheitert(/** @type {unknown} */ e, /** @type {HTMLCanvasElement | null} */ seite) {
    const signal = lauf.signal;
    const beleg = seite ? await belegAusLeinwand(seite) : null;
    const dataUri = seite ? seite.toDataURL('image/jpeg', 0.85) : '';
    if (seite) { zeige(seite); seite.width = seite.height = 0; }
    if (signal.aborted) return;
    setze('fehler');
    sage(e instanceof Error && e.message ? e.message : 'Die Angaben waren nicht lesbar.');
    knoepfe([
      { text: seite ? 'Neu aufnehmen' : 'Mit Kamera aufnehmen', haupt: true, tun: starteKamera },
      ...(seite ? [{ text: 'Foto behalten, von Hand ausfüllen', tun: () => schliesse(() => k.nurBild({ dataUri, beleg })) }] : []),
    ]);
  }

  // ── Bedienung ──
  dialog.addEventListener('click', (ev) => {
    const b = ev.target instanceof Element ? /** @type {HTMLElement | null} */ (ev.target.closest('[data-kam]')) : null;
    if (!b) return;
    if (b.dataset.kam === 'zu') schliesse();
    else if (b.dataset.kam === 'foto') void nimmAuf();
    else if (b.dataset.kam === 'datei') eingabe.click();
    else if (b.dataset.kam === 'hand') schliesse(() => k.vonHand());
    else if (b.dataset.kam === 'licht') {
      const an = licht.getAttribute('aria-pressed') !== 'true';
      strom?.getVideoTracks()[0]?.applyConstraints(/** @type {any} */ ({ advanced: [{ torch: an }] })).then(() => licht.setAttribute('aria-pressed', String(an)), () => { licht.hidden = true; });
    }
  });
  eingabe.addEventListener('change', () => { const datei = eingabe.files?.[0]; eingabe.value = ''; if (datei) void nimmDatei(datei); });
  dialog.addEventListener('cancel', (ev) => { if (ev.target === dialog) { ev.preventDefault(); schliesse(); } });   // `cancel` meldet auch die Dateiauswahl
  dialog.addEventListener('close', () => schliesse());
  document.addEventListener('visibilitychange', sichtbarkeit);
  window.addEventListener('pagehide', weg);
  document.body.append(dialog);
  offen = weg;
  dialog.showModal();
  $('#pxKamTitel').focus({ preventScroll: true });
  void starteKamera();
}
