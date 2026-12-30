/**
 * kalender-kontextmenue.js — Rechtsklick auf einen Termin im Kalender.
 *
 * Warum es das gibt
 * ─────────────────
 * Eine Statusänderung kostete bisher drei Schritte: Termin anklicken,
 * Seitenbereich rechts aufgehen lassen, dort den Knopf suchen. Am Empfang
 * passiert das den ganzen Tag — „ist gekommen", „ist nicht gekommen",
 * „verschoben". Die Rückmeldung aus der Beta-Praxis (22.08.2026) war deshalb:
 * Schnellauswahl direkt auf dem Termin.
 *
 * Was dieses Modul NICHT tut
 * ──────────────────────────
 * Es ändert keinen Status. Es zeigt nur, was möglich ist, und ruft dann die
 * Funktion, die es schon gibt. Das ist Absicht: dieselbe Handlung zweimal zu
 * schreiben ist in diesem Projekt der teuerste Fehler (siehe
 * `funktionen/README.md` — Fußbefund an zwei Stellen gespeichert, Zuzahlung
 * über vier Wege). Die vier Handlungen leben weiter in `dashboard.js`:
 *
 *   wahrgenommen      → handleTerminStarten()      (Sitzungsnotiz, Sitzung 'done',
 *                                                    danach Anamnese/Notizen)
 *   nicht erschienen  → handlePatientNichtErschienen()
 *   verschieben       → startMoveBooking(b)
 *   abgesagt          → absageTerminMitGrund(b)
 *
 * ⚠️ „Wahrgenommen" heisst hier NICHT `bookings.status = 'completed'`. Was am
 * Ende Geld wird, ist `prescription_sessions.status = 'done'` — daraus baut
 * `api-backend/billing/api/abrechnung.routes.js` die §302-Positionen, und
 * `module/sitzungsfortschritt.js` entscheidet damit, ob die Verordnung
 * abrechnungsbereit wird. `bookings.status` setzt der Seitenbereich nebenbei
 * selbst, wenn der Termin vorbei ist. Wer hier eine Abkürzung nimmt und nur
 * den Terminstatus schreibt, baut einen Kalender, der richtig aussieht, und
 * eine Abrechnung, die nie kommt.
 */

import { abschlussSperrgrund } from './termin-aktionsleiste.js?v=20261230pp1';
import { istInternerBlocker } from './kalender-blocker-regel.js?v=20261228bi1';
import { aufLangenDruck } from './langer-druck.js?v=20260822';
import { verdrahteAuswahl } from './kalender-auswahl.js?v=20261224m1';

/** Behälter der drei Ansichten. Sie bleiben über das Neuzeichnen bestehen. */
const BEHAELTER_IDS = ['dvColsWrap', 'wvColsWrap', 'monthGrid'];

/** Was als „Termin" gilt — in allen drei Ansichten. */
export const TERMIN_SELEKTOR = '.dv-booking-block, .wv-booking-block, .month-event-pill';

/** Direkter 1-Tipp-Auslöser auf einem Terminblock (Phase 2.3a). */
export const AUSLOESER_SELEKTOR = '[data-cal-status-btn]';

/**
 * Die Einträge für einen Termin.
 *
 * Ausgelagert und exportiert, damit die Regeln prüfbar sind, ohne ein DOM zu
 * bauen. `deaktiviert` statt Weglassen: ein Menü, dessen Einträge je nach
 * Termin die Plätze tauschen, trifft man nicht mehr blind.
 */
export function eintraegeFuer(termin, opts = {}) {
  // Interner Eintrag ohne Patient: weder „wahrgenommen“ noch „nicht erschienen“ noch Absage mit Ausfallrechnung.
  if (istInternerBlocker(termin)) return [{ id: 'oeffnen', label: 'Eintrag bearbeiten' }];

  const status = termin?.status || 'confirmed';
  const offen = status === 'confirmed';
  // Reserviert: verschieben und absagen ja, abschließen und „nicht erschienen“ erst nach dem Bestätigen (§302, Ausfallgebühr).
  const reserviert = status === 'pending';
  const sperre = abschlussSperrgrund(termin);

  // Gruppentermine: in der Ergotherapie direkt ins Gruppen-Abschlussfenster; sonst weiter ins Panel.
  if (termin?.is_group && !termin?.group_parent_id) {
    if (opts?.sektor === 'ergotherapie') {
      return [
        { id: 'wahrgenommen', label: sperre || 'Gruppe abschließen', deaktiviert: !offen || Boolean(sperre) },
        { id: 'oeffnen', label: 'Termin öffnen' },
      ];
    }
    return [{ id: 'oeffnen', label: 'Termin öffnen' }];
  }

  return [
    { id: 'wahrgenommen', label: sperre || 'Termin wahrgenommen', deaktiviert: !offen || Boolean(sperre) },
    { id: 'nicht_erschienen', label: 'Patient nicht erschienen', deaktiviert: !offen },
    { id: 'verschieben', label: 'Verschieben', deaktiviert: !offen && !reserviert },
    { id: 'trenner' },
    { id: 'oeffnen', label: 'Termin öffnen' },
    { id: 'absagen', label: 'Absagen / stornieren', gefahr: true },
  ];
}

let menueEl = null;
let offenerTermin = null;
let aktiverAusloeser = null;
/**
 * Zeitpunkt des Öffnens. Scroll-Ereignisse in den ersten Millisekunden danach
 * schliessen das Menü NICHT.
 *
 * Grund (gemessen am 25.08.2026): der Browser holt das angeklickte Element vor
 * dem Klick ins Bild. Dieses Scroll-Ereignis wird erst nach `contextmenu`
 * zugestellt — das Menü ging auf und im selben Wimpernschlag wieder zu, sobald
 * die Seite überhaupt gescrollt war. Im Alltag ist es dasselbe Bild: auf dem
 * Trackpad läuft der Schwung noch nach, während man schon rechtsklickt.
 *
 * Danach bleibt Schliessen-bei-Scroll richtig — scrollt die Praxis weiter,
 * steht das Menü sonst über einem fremden Termin.
 */
let offenSeit = 0;
const SCROLL_SCHONFRIST_MS = 350;
/** Die Zuhörer an `document` und `window` dürfen sich nicht vervielfachen. */
let globalVerdrahtet = false;

function schliesse(fokusZurueck = false) {
  const zurueck = fokusZurueck ? aktiverAusloeser : null;
  if (aktiverAusloeser) {
    aktiverAusloeser.setAttribute('aria-expanded', 'false');
    aktiverAusloeser = null;
  }
  if (!menueEl) return;
  menueEl.remove();
  menueEl = null;
  offenerTermin = null;
  zurueck?.focus?.({ preventScroll: true });
}

function eintraegeElemente() {
  return menueEl ? [...menueEl.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])')] : [];
}

function bewege(schritt) {
  const items = eintraegeElemente();
  if (!items.length) return;
  const jetzt = items.indexOf(document.activeElement);
  const ziel = jetzt === -1
    ? (schritt > 0 ? 0 : items.length - 1)
    : (jetzt + schritt + items.length) % items.length;
  items[ziel].focus();
}

/**
 * Öffnet das Menü an einem Bildschirmpunkt.
 *
 * Die Position wird erst nach dem Einhängen geprüft: vorher kennt niemand die
 * Höhe des Menüs, und am unteren Bildschirmrand stünde es sonst zur Hälfte
 * ausserhalb.
 */
function oeffne(termin, x, y, aktionen, ausloeser = null) {
  schliesse();
  offenerTermin = termin;
  aktiverAusloeser = ausloeser;
  if (ausloeser) ausloeser.setAttribute('aria-expanded', 'true');

  const menue = document.createElement('div');
  menue.className = 'kal-kontextmenue';
  menue.setAttribute('role', 'menu');
  menue.tabIndex = -1;

  for (const eintrag of eintraegeFuer(termin, { sektor: aktionen.getSektor?.() })) {
    if (eintrag.id === 'trenner') {
      const linie = document.createElement('div');
      linie.className = 'kal-kontextmenue-trenner';
      menue.appendChild(linie);
      continue;
    }
    const knopf = document.createElement('button');
    knopf.type = 'button';
    knopf.className = 'kal-kontextmenue-eintrag' + (eintrag.gefahr ? ' kal-kontextmenue-eintrag--gefahr' : '');
    knopf.setAttribute('role', 'menuitem');
    knopf.textContent = eintrag.label;
    if (eintrag.deaktiviert) {
      knopf.disabled = true;
      knopf.setAttribute('aria-disabled', 'true');
    } else {
      knopf.addEventListener('click', () => {
        const t = offenerTermin;
        schliesse();
        fuehreAus(eintrag.id, t, aktionen);
      });
    }
    menue.appendChild(knopf);
  }

  // Erst die Klickposition setzen, DANN einhängen. Ohne das steht das Menü für
  // einen Moment am Seitenanfang — und der Aufruf von focus() weiter unten
  // scrollt die Seite dorthin. Dieser Scroll löste den eigenen
  // „bei Scroll schliessen"-Zuhörer aus: das Menü ging auf und sofort wieder zu,
  // sobald die Seite überhaupt gescrollt war (gemessen am 25.08.2026:
  // scrollY 1026 → 0, Menü weg).
  menue.style.left = x + 'px';
  menue.style.top = y + 'px';
  menue.style.visibility = 'hidden';
  document.body.appendChild(menue);
  menueEl = menue;

  // Jetzt ist die Größe bekannt: am Bildschirmrand nach innen klappen.
  const kasten = menue.getBoundingClientRect();
  const rand = 8;
  menue.style.left = Math.max(rand, Math.min(x, window.innerWidth - kasten.width - rand)) + 'px';
  menue.style.top = Math.max(rand, Math.min(y, window.innerHeight - kasten.height - rand)) + 'px';
  menue.style.visibility = '';
  offenSeit = performance.now();

  // preventScroll, weil das Menü fixiert ist: die Seite muss sich dafür nicht
  // bewegen — und jede Bewegung würde es wieder schliessen.
  const erster = eintraegeElemente()[0];
  (erster || menue).focus({ preventScroll: true });
}

function oeffneAmAusloeser(termin, knopf, aktionen) {
  const k = knopf.getBoundingClientRect();
  oeffne(termin, k.left, k.bottom + 4, aktionen, knopf);
}

function fuehreAus(id, termin, aktionen) {
  if (!termin) return;
  const fn = {
    wahrgenommen: aktionen.wahrgenommen,
    nicht_erschienen: aktionen.nichtErschienen,
    verschieben: aktionen.verschieben,
    absagen: aktionen.absagen,
    oeffnen: aktionen.oeffnen,
  }[id];
  if (fn) fn(termin);
}

/**
 * Hängt das Kontextmenü an alle drei Kalenderansichten.
 *
 * Einmal beim Start aufrufen. Die Zuhörer sitzen an den Behältern, nicht an den
 * Terminblöcken — die werden bei jedem Zeichnen neu gebaut.
 *
 * @param {object} aktionen
 * @param {function} aktionen.wahrgenommen     (booking) => void
 * @param {function} aktionen.nichtErschienen  (booking) => void
 * @param {function} aktionen.verschieben      (booking) => void
 * @param {function} aktionen.absagen          (booking) => void
 * @param {function} aktionen.oeffnen          (booking) => void
 * @param {function} [aktionen.terminAus]      (el) => booking|null
 */
export function verdrahteKontextmenue(aktionen) {
  const terminAus = aktionen.terminAus || ((el) => el?._termin || null);

  for (const id of BEHAELTER_IDS) {
    const behaelter = document.getElementById(id);
    if (!behaelter || behaelter.dataset.kontextmenue) continue;
    behaelter.dataset.kontextmenue = '1';

    // 1-Tipp-Auslöser auf dem Block: Capture-Phase, weil der Block selbst stopPropagation ruft.
    behaelter.addEventListener('click', (ev) => {
      const knopf = ev.target?.closest?.(AUSLOESER_SELEKTOR);
      if (!knopf) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (menueEl && aktiverAusloeser === knopf) { schliesse(true); return; }
      const el = knopf.closest(TERMIN_SELEKTOR);
      const termin = el ? terminAus(el) : null;
      if (!termin) return;
      oeffneAmAusloeser(termin, knopf, aktionen);
    }, true);

    // Tastaturaktivierung für Blöcke mit role="button" (ohne den inneren Trigger abzufangen).
    behaelter.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const el = ev.target?.closest?.(TERMIN_SELEKTOR);
      if (!el || ev.target !== el || el.getAttribute('role') !== 'button') return;
      ev.preventDefault();
      el.click();
    });

    behaelter.addEventListener('contextmenu', (ev) => {
      const el = ev.target?.closest?.(TERMIN_SELEKTOR);
      // Nur auf einem Termin. Auf der freien Fläche bleibt das Menü des
      // Browsers erreichbar — es dem Nutzer überall wegzunehmen wäre
      // übergriffig.
      if (!el) return;
      const termin = terminAus(el);
      if (!termin) return;
      ev.preventDefault();
      oeffne(termin, ev.clientX, ev.clientY, aktionen);
    });

    // Touch: Rechtsklick hat dort kein Gegenstück.
    aufLangenDruck(behaelter, TERMIN_SELEKTOR, (el) => {
      const termin = terminAus(el);
      if (!termin) return;
      const k = el.getBoundingClientRect();
      oeffne(termin, k.left + k.width / 2, k.top + k.height / 2, aktionen);
    });
  }

  // Markierung des geöffneten Termins — hängt hier, weil hier die eine Liste
  // der Behälter und des Termin-Selektors steht (kalender-auswahl.js).
  verdrahteAuswahl({ selektor: TERMIN_SELEKTOR, behaelterIds: BEHAELTER_IDS });

  if (globalVerdrahtet) return;
  globalVerdrahtet = true;

  // Schliessen: alles, was den Bezug zum Termin verliert.
  // Ausnahme aktiverAusloeser: sonst schließt pointerdown vor click und Toggle öffnet sofort neu.
  document.addEventListener('pointerdown', (ev) => {
    if (menueEl && !menueEl.contains(ev.target) && !aktiverAusloeser?.contains(ev.target)) schliesse();
  }, true);
  window.addEventListener('resize', () => schliesse());
  window.addEventListener('blur', () => schliesse());
  // Beim Scrollen wandert der Termin weg, das Menü bliebe stehen.
  window.addEventListener('scroll', () => {
    if (menueEl && performance.now() - offenSeit > SCROLL_SCHONFRIST_MS) schliesse();
  }, true);

  document.addEventListener('keydown', (ev) => {
    if (!menueEl) return;
    if (ev.key === 'Escape') { ev.preventDefault(); schliesse(true); return; }
    if (ev.key === 'ArrowDown') { ev.preventDefault(); bewege(1); return; }
    if (ev.key === 'ArrowUp') { ev.preventDefault(); bewege(-1); }
  });
}

/** Nur für Tests. */
export const _intern = { schliesse, oeffneAmAusloeser, istOffen: () => !!menueEl };
