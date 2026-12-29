// @ts-check
/**
 * kalender-rezepte.js — einklappbare Liste „Zu planende Rezepte“ im Terminkalender (Phase 2.1).
 *
 * Warum (27.12.2026, BuchnerFlow-Abgleich): Verordnungen mit noch unverplanten Einheiten („0/6 verplant“)
 * standen bisher nur auf der Seite „Verordnungen“. Hier sind sie direkt im Kalender abrufbar und öffnen
 * per Klick dieselbe bestehende Serienplanung (`planeOffeneTermine`).
 *
 * Datenschutz (guvenlik, einsehbarer Empfangsbildschirm):
 *   · Beim Öffnen des Kalenders bleibt das Panel eingeklappt (`hidden`), nur der Zähler steht im Knopf.
 *   · Patientennamen werden erst beim bewussten Öffnen des Panels ins DOM gezeichnet.
 *   · Ohne Recht `prescriptions` bleiben Knopf und Panel komplett verborgen und es wird nichts geladen.
 *
 * Keine eigene Fachlogik: Laden über `ladeAktiveVerordnungen`, Standortfilter über `zuschnittAufbereitet`,
 * Frist über `offeneBeginnFrist`, Einplanung über `planeOffeneTermine`.
 */
import { ladeAktiveVerordnungen } from './verordnung-uebersicht.js?v=20261228zm';
import { zuschnittAufbereitet } from './standort-zuschnitt.js?v=20261209i1';
import { offeneBeginnFrist } from './verordnung-ansicht.js?v=20261228zm';
import { planeOffeneTermine } from './verordnung-serie.js?v=20261228zm';
import { mitFehlerMelder } from './kopf-dokumente.js?v=20261228zm';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
import { on } from './signal.js?v=20260813';
import { heuteBerlin } from './anfrage-slots.js?v=20261223kd1';

const RUHT_PHYSIO = ['billed', 'cancelled', 'rejected'];
const RUHT_PODO = ['abgerechnet', 'storniert', 'archiviert'];
const FRIST_EILT_TAGE = 5;

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));

/** @param {string} iso YYYY-MM-DD */
const kurzDe = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/** @param {string} von YYYY-MM-DD @param {string} bis YYYY-MM-DD */
const tageBis = (von, bis) => Math.round((Date.parse(`${bis}T12:00:00Z`) - Date.parse(`${von}T12:00:00Z`)) / 86400000);

/**
 * Filtert aktive Verordnungen auf solche mit noch unverplanten Einheiten und sortiert nach Dringlichkeit.
 * @param {any[]} verordnungen
 * @param {{ heute?: string, standortId?: string | null, suche?: string }} [o]
 * @returns {{ eintraege: any[], gesamt: number }}
 */
export function bereitePlanungsListeAuf(verordnungen, { heute = '', standortId = null, suche = '' } = {}) {
  const basis = Array.isArray(verordnungen) ? verordnungen : [];
  const gefiltert = standortId ? zuschnittAufbereitet(basis, standortId) : basis;

  /** @type {any[]} */
  const offenAlle = [];
  for (const v of gefiltert) {
    if (!v || v.entwurf) continue;
    const podo = v.quelle === 'podologie';
    if (v.status === 'extern_abgerechnet' || (podo ? RUHT_PODO : RUHT_PHYSIO).includes(v.status)) continue;
    // Logopädie: `offen` zählt Termine. Bei Doppelbehandlung deckt ein Termin zwei Einheiten, sonst stünde eine
    // ungeplante Verordnung über 10 Einheiten als „5/10 verplant“ da. Physio und Ergo zählen vorerst wie bisher.
    const verordnet = Number(v.bereich === 'stimme' && v.termineZiel || v.verordnet) || 0;
    const erbracht = Number(v.erbracht) || 0;
    // `offen === null` heißt „Termine nicht geladen“ — dann nichts über offene Einheiten behaupten.
    if (v.offen === null) continue;
    const offen = v.offen !== undefined ? Math.max(0, Number(v.offen) || 0) : Math.max(0, verordnet - erbracht);
    if (verordnet <= 0 || offen <= 0) continue;
    const verplant = Math.max(0, verordnet - offen);
    const frist = offeneBeginnFrist(v);
    const fristTage = frist && heute ? tageBis(heute, frist) : null;
    const eilig = Boolean(v.dringend) || (fristTage !== null && fristTage <= FRIST_EILT_TAGE);
    offenAlle.push({ ...v, verordnet, erbracht, offen, verplant, frist, fristTage, eilig });
  }

  offenAlle.sort((a, b) => {
    if (a.eilig !== b.eilig) return a.eilig ? -1 : 1;
    const aNull = a.verplant === 0, bNull = b.verplant === 0;
    if (aNull !== bNull) return aNull ? -1 : 1;
    if (a.frist && b.frist && a.frist !== b.frist) return a.frist.localeCompare(b.frist);
    if (!!a.frist !== !!b.frist) return a.frist ? -1 : 1;
    const da = String(a.datum || ''), db = String(b.datum || '');
    if (da !== db) return da.localeCompare(db);
    return `${a.nachname || ''} ${a.vorname || ''}`.localeCompare(`${b.nachname || ''} ${b.vorname || ''}`, 'de');
  });

  const q = String(suche || '').trim().toLowerCase();
  const eintraege = !q ? offenAlle : offenAlle.filter((v) => (
    [v.nachname, v.vorname, `${v.vorname || ''} ${v.nachname || ''}`, `${v.nachname || ''}, ${v.vorname || ''}`,
      v.titel, v.behandlung, v.diagnose, v.nummerText]
      .some((t) => String(t || '').toLowerCase().includes(q))
  ));

  return { eintraege, gesamt: offenAlle.length };
}

/**
 * Kurzer Standtext für eine Karte, z. B. „0/6 verplant“.
 * @param {{ verplant: number, verordnet: number }} item
 * @returns {string}
 */
export function verplantText(item) {
  return `${item.verplant}/${item.verordnet} verplant`;
}

/**
 * Formatiert den Hinweis zur Behandlungsbeginn-Frist.
 * @param {{ frist?: string | null, dringend?: boolean }} item
 * @param {string} heute YYYY-MM-DD
 * @returns {{ text: string, eilig: boolean }}
 */
export function fristHinweis(item, heute) {
  if (!item?.frist) return { text: '', eilig: Boolean(item?.dringend) };
  const diff = heute ? tageBis(heute, item.frist) : null;
  if (diff !== null && diff < 0) return { text: 'Beginn überfällig', eilig: true };
  if (diff === 0) return { text: 'Beginn heute', eilig: true };
  return { text: `Beginn bis ${kurzDe(item.frist)}`, eilig: Boolean(item?.dringend) || (diff !== null && diff <= FRIST_EILT_TAGE) };
}

/** @type {null | { aktualisieren: () => Promise<void>, oeffnen: () => void, schliessen: () => void }} */
let instanz = null;

/**
 * Hängt Knopf `#calRezepteBtn` und einklappbares Panel `#calRezeptePanel` einmalig an `#panel-calendar`.
 * @param {{
 *   supabase: any,
 *   getOwnerId: () => string,
 *   aktiverStandort?: () => string | null,
 *   darfVerordnungen: () => boolean,
 *   starteSerienplanung: (preset: any) => Promise<any>,
 *   toast: (text: string, art?: string) => void,
 * }} deps
 */
export function montiereKalenderRezepte(deps) {
  if (instanz) return instanz;
  const panelCal = document.getElementById('panel-calendar');
  const toolbar = panelCal?.querySelector('.cal-view-toolbar');
  if (!panelCal || !toolbar) return null;

  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.id = 'calRezepteBtn';
  knopf.className = 'btn-ghost btn-sm cal-rezepte-btn';
  knopf.setAttribute('aria-expanded', 'false');
  knopf.setAttribute('aria-controls', 'calRezeptePanel');
  knopf.hidden = true;
  knopf.innerHTML = '<span>Zu planen</span>';

  const vor = toolbar.querySelector('#myBookingLink');
  if (vor) vor.before(knopf); else toolbar.append(knopf);

  const panel = document.createElement('aside');
  panel.id = 'calRezeptePanel';
  panel.className = 'cal-rezepte-panel';
  panel.setAttribute('role', 'complementary');
  panel.setAttribute('aria-label', 'Zu planende Rezepte');
  panel.hidden = true;
  panel.innerHTML =
    '<div class="cal-rezepte-kopf">' +
      '<h3 class="cal-rezepte-titel">Zu planen <span id="calRezepteTitelZahl" class="cal-rezepte-titel-zahl"></span></h3>' +
      '<button type="button" class="btn-icon cal-rezepte-zu" id="calRezepteZuBtn" aria-label="Schließen">&times;</button>' +
    '</div>' +
    '<input type="search" id="calRezepteSuche" class="cal-rezepte-suche" placeholder="Patient oder Heilmittel suchen" aria-label="Zu planende Rezepte durchsuchen" autocomplete="off">' +
    '<div id="calRezepteListe" class="cal-rezepte-liste"></div>';
  panelCal.append(panel);

  /** @type {any[]} */
  let rohdaten = [];
  /** @type {'leer' | 'laedt' | 'ok' | 'fehler'} */
  let zustand = 'leer';
  let suche = '';
  let offen = false;
  let lauf = 0;
  let veraltet = true;

  const setzeBadge = (/** @type {number | null} */ n) => {
    knopf.innerHTML = n && n > 0
      ? `<span>Zu planen</span> <span class="cal-rezepte-badge" id="calRezepteBadge">${n}</span>`
      : '<span>Zu planen</span>';
    const titelZahl = document.getElementById('calRezepteTitelZahl');
    if (titelZahl) titelZahl.textContent = n !== null && n > 0 ? `(${n})` : '';
  };

  const zeichneListe = () => {
    const box = document.getElementById('calRezepteListe');
    if (!box) return;
    // Datenschutz: keine Patientennamen im DOM, solange das Panel eingeklappt ist.
    if (!offen) { box.innerHTML = ''; return; }
    if (zustand === 'laedt') {
      box.innerHTML = '<p class="cal-rezepte-hinweis" role="status">Verordnungen werden geladen …</p>';
      return;
    }
    if (zustand === 'fehler') {
      box.innerHTML = fehlerHtml('Die Verordnungen konnten nicht geladen werden. Bitte Verbindung prüfen.');
      return;
    }
    const heute = heuteBerlin();
    const standortId = typeof deps.aktiverStandort === 'function' ? deps.aktiverStandort() : null;
    const { eintraege, gesamt } = bereitePlanungsListeAuf(rohdaten, { heute, standortId, suche });
    setzeBadge(gesamt);
    if (!gesamt) {
      box.innerHTML = '<p class="cal-rezepte-hinweis">Alle laufenden Verordnungen sind verplant.</p>';
      return;
    }
    if (!eintraege.length) {
      box.innerHTML = '<p class="cal-rezepte-hinweis">Keine Verordnung passt zur Suche. <button type="button" class="cal-rezepte-link" data-kr-reset>Suche leeren</button></p>';
      return;
    }
    box.innerHTML = eintraege.map((v) => {
      const name = [v.nachname, v.vorname].filter(Boolean).join(', ') || 'Ohne Name';
      const heilmittel = v.behandlung || v.titel || 'Verordnung';
      const frist = fristHinweis(v, heute);
      const zusatz = [v.hausbesuch ? 'Hausbesuch' : '', v.dringend ? 'Dringend' : '', frist.text].filter(Boolean);
      const standCls = v.verplant === 0 ? 'cal-rezepte-stand cal-rezepte-stand--null' : 'cal-rezepte-stand';
      return `<button type="button" class="cal-rezepte-karte" data-kr-id="${esc(v.id)}">` +
        `<span class="cal-rezepte-zeile1"><span class="cal-rezepte-name">${esc(name)}</span><span class="${standCls}">${esc(verplantText(v))}</span></span>` +
        `<span class="cal-rezepte-heilmittel">${esc(heilmittel)}${v.nummerText ? ` · ${esc(v.nummerText)}` : ''}</span>` +
        (zusatz.length ? `<span class="cal-rezepte-meta${frist.eilig ? ' cal-rezepte-frist--eilig' : ''}">${esc(zusatz.join(' · '))}</span>` : '') +
      `</button>`;
    }).join('');
  };

  const lade = async () => {
    if (!deps.darfVerordnungen()) {
      knopf.hidden = true;
      schliessen(false);
      return;
    }
    knopf.hidden = false;
    const ownerId = deps.getOwnerId();
    if (!ownerId) return;
    const meiner = ++lauf;
    zustand = 'laedt';
    if (offen) zeichneListe();
    const melder = mitFehlerMelder(deps.supabase);
    try {
      const liste = await ladeAktiveVerordnungen(melder.client, { ownerId, nurAktive: true, mitTerminen: true });
      if (meiner !== lauf) return;
      if (melder.fehler()) {
        zustand = 'fehler';
        setzeBadge(null);
      } else {
        rohdaten = Array.isArray(liste) ? liste : [];
        zustand = 'ok';
        veraltet = false;
        const standortId = typeof deps.aktiverStandort === 'function' ? deps.aktiverStandort() : null;
        setzeBadge(bereitePlanungsListeAuf(rohdaten, { heute: heuteBerlin(), standortId }).gesamt);
      }
    } catch (e) {
      if (meiner !== lauf) return;
      console.error('[kalender-rezepte]', e);
      zustand = 'fehler';
      setzeBadge(null);
    }
    if (offen) zeichneListe();
  };

  const oeffnen = () => {
    if (!deps.darfVerordnungen()) return;
    offen = true;
    panel.hidden = false;
    knopf.setAttribute('aria-expanded', 'true');
    if (veraltet || zustand === 'leer' || zustand === 'fehler') void lade();
    else zeichneListe();
    /** @type {HTMLInputElement | null} */ (document.getElementById('calRezepteSuche'))?.focus();
  };

  const schliessen = (fokusZurueck = true) => {
    if (!offen && panel.hidden) return;
    offen = false;
    panel.hidden = true;
    knopf.setAttribute('aria-expanded', 'false');
    const box = document.getElementById('calRezepteListe');
    if (box) box.innerHTML = '';
    if (fokusZurueck) knopf.focus();
  };

  knopf.addEventListener('click', () => (offen ? schliessen(false) : oeffnen()));
  document.getElementById('calRezepteZuBtn')?.addEventListener('click', () => schliessen(true));

  const suchFeld = /** @type {HTMLInputElement | null} */ (document.getElementById('calRezepteSuche'));
  suchFeld?.addEventListener('input', () => { suche = suchFeld.value; zeichneListe(); });

  panel.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.stopPropagation(); schliessen(true); }
  });

  panel.addEventListener('click', async (ev) => {
    const ziel = /** @type {HTMLElement | null} */ (ev.target instanceof Element ? ev.target : null);
    if (!ziel) return;
    if (ziel.closest('[data-hw-aktion="neu-laden"]')) { void lade(); return; }
    if (ziel.closest('[data-kr-reset]') && suchFeld) {
      suchFeld.value = ''; suche = ''; zeichneListe(); suchFeld.focus(); return;
    }
    const karte = /** @type {HTMLButtonElement | null} */ (ziel.closest('.cal-rezepte-karte'));
    if (!karte || karte.disabled) return;
    const id = karte.dataset.krId;
    const v = rohdaten.find((x) => String(x.id) === String(id));
    if (!v) return;
    karte.disabled = true;
    try {
      const ok = await planeOffeneTermine({
        supabase: deps.supabase,
        ownerId: deps.getOwnerId(),
        v,
        starteSerienplanung: deps.starteSerienplanung,
        toast: deps.toast,
      });
      if (ok && typeof matchMedia === 'function' && matchMedia('(max-width: 768px)').matches) {
        schliessen(false);
      } else if (!ok) {
        void lade();
      }
    } finally {
      karte.disabled = false;
    }
  });

  const beiAenderung = () => {
    veraltet = true;
    if (panelCal.classList.contains('active') && deps.darfVerordnungen()) void lade();
  };
  on('verordnungen:changed', beiAenderung);
  on('bookings:changed', beiAenderung);

  instanz = {
    aktualisieren: () => lade(),
    oeffnen,
    schliessen: () => schliessen(true),
  };
  return instanz;
}
