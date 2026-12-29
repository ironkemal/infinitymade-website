/**
 * akte-podo.js — die Patientenakte in der Podologie: 11 Reiter → 6 (Reform S4, Paket 3).
 *
 * Warum es das gibt
 * ─────────────────
 * Konsey S0 (30.09.2026): die Akte hatte elf gleichgewichtete Reiter, von denen ein
 * Podologe die Hälfte nie öffnet (Messreihen, Überweisung als eigener Reiter,
 * Mail …). Podologie zeigt jetzt sechs:
 *
 *   Verlauf · Anamnese · Fußbefund · Verordnungen · Dokumente · Rechnungen
 *
 * NICHTS wird gelöscht. Die Reiter, die entfallen, sind ihrem Zweck nach
 * eingezogen — ihre Panels ziehen als aufklappbare Abschnitte um:
 *
 *   Notizen                              → Abschnitt unter dem Verlauf
 *   Termine (inkl. Abgesagte-Schalter)   → Abschnitt unter dem Verlauf
 *   Einwilligungen · Überweisung · Mail  → Reiter „Dokumente"
 *   Rezepte                              → Reiter „Verordnungen" (dasselbe Panel, andere Beschriftung)
 *   Messreihen                           → in der Podologie ausgeblendet (physio-Sache)
 *
 * Das Umziehen ist reines DOM-Verschieben derselben Elemente: ihre `id`s bleiben,
 * die vorhandenen Lader in dashboard.js (`loadPatientDetailNotes` …) füllen sie
 * unverändert. Es gibt keine zweite Lade-Logik.
 *
 * Physio · Ergo · Logo: Verhalten unverändert. Der Plan unten liefert für sie
 * exakt die frühere Sichtbarkeit (Rezepte + Messreihen sichtbar, Fußbefund weg;
 * Dokumente sichtbar für K7 Datei-Uploads).
 *
 * Dazu die zwei Kopf-Knöpfe „+ Termin" / „+ Verordnung" (nur Podologie), die
 * die vorhandenen Abläufe mit vorgewähltem Patienten öffnen.
 */

'use strict';

/** Reiter in der Podologie, in Anzeige-Reihenfolge. */
export const PODO_AKTE_REITER = ['verlauf', 'anamnese', 'fussbefund', 'rezepte', 'dokumente', 'rechnungen'];

/** Alle Reiter der Akte (Werte von `data-tab`). */
const ALLE_REITER = ['verlauf', 'notes', 'anamnese', 'einwilligung', 'ueberweisung', 'rezepte',
  'befund', 'messreihen', 'fussbefund', 'dokumente', 'rechnungen', 'termine', 'mail'];

/**
 * Welche Reiter sind sichtbar, wie heisst „rezepte"?
 * Rein, ohne DOM — die Tabelle, die der Test festnagelt.
 *
 * @param {{isPhysio:boolean, isPodo:boolean, isLogo?:boolean}} f  Fachbereich (`isPhysio` = Praxis-Sektor wie bisher)
 * @returns {{sichtbar: Record<string,boolean>, rezepteText: string}}
 */
export function akteReiterPlan({ isPhysio, isPodo, isLogo }) {
  const sichtbar = /** @type {Record<string, boolean>} */ ({});
  for (const t of ALLE_REITER) sichtbar[t] = true;
  if (isPodo) {
    // Nur die sechs. Alles andere entfällt als Reiter (Panels ziehen um, s. Kopf).
    for (const t of ALLE_REITER) sichtbar[t] = PODO_AKTE_REITER.includes(t);
  } else {
    // Bisheriges Verhalten (dashboard.js vor S4 P3): Rezepte/Messreihen nur Physio, Fußbefund nur Podo.
    // Dokumente-Reiter auch für Physio/Ergo/Logo sichtbar (K7 Uploads).
    sichtbar.rezepte = !!isPhysio;
    // Logopädie: Körperbefund und Messreihen sind Physio-Werkzeuge; Alteinträge holt zeigeLogoAltReiter zurück.
    sichtbar.befund = !!isPhysio && !isLogo;
    sichtbar.messreihen = !!isPhysio && !isLogo;
    sichtbar.fussbefund = false;
    sichtbar.dokumente = true;
  }
  return { sichtbar, rezepteText: 'Verordnungen' };
}

/**
 * Logopädie: Befund und Messreihen nur zeigen, wenn zu diesem Patienten schon etwas erfasst ist. Lässt sich das
 * nicht laden, bleibt der Reiter sichtbar (lieber ein leerer Reiter als verschwundene Einträge).
 * Erste Verwendung: Patientenakte (dashboard.js openPatientDetailModal).
 *
 * @param {{supabase:any, ownerId:string, leadId:string, nochOffen:() => boolean}} d
 * @param {Document} [doc]
 */
export async function zeigeLogoAltReiter({ supabase, ownerId, leadId, nochOffen }, doc = document) {
  await Promise.all([['befund', 'physio_befunde'], ['messreihen', 'messreihen']].map(async ([tab, tabelle]) => {
    let da = true;
    try {
      const { data, error } = await supabase.from(tabelle).select('id').eq('owner_id', ownerId).eq('lead_id', leadId).limit(1);
      da = !!error || !!data?.length;
    } catch { /* bleibt sichtbar */ }
    const knopf = /** @type {HTMLElement|null} */ (doc.querySelector(`.pd-tab[data-tab="${tab}"]`));
    if (da && knopf && nochOffen()) knopf.style.display = '';
  }));
}

/**
 * Wohin zieht welches Panel in der Podologie? [Panel-Id, Ziel-Container-Id].
 * Die Container stehen in dashboard.html (`hidden`, bis sie hier freigegeben werden).
 */
export const PODO_PANEL_UMZUG = [
  ['pdPanelNotes',        'pdVerlaufNotizenHost'],
  ['pdPanelTermine',      'pdVerlaufTermineHost'],
  ['pdPanelEinwilligung', 'pdDokEinwilligungHost'],
  ['pdPanelUeberweisung', 'pdDokUeberweisungHost'],
  ['pdPanelMail',         'pdDokMailHost'],
];
/** Die Abschnitts-Hüllen (`<details hidden>`), die für die Podologie sichtbar werden. */
const PODO_ABSCHNITTE = ['pdVerlaufNotizenBox', 'pdVerlaufTermineBox', 'pdDokEinwilligungBox', 'pdDokUeberweisungBox', 'pdDokMailBox'];

/**
 * Reiter, Beschriftung und Panel-Standorte für den Fachbereich setzen.
 * Idempotent — wird bei jedem Öffnen der Akte gerufen.
 *
 * @param {{isPhysio:boolean, isPodo:boolean, isLogo?:boolean, gesperrt?:string[]}} f  gesperrt: Reiter ohne Recht (mitarbeiter-rechte.js)
 * @param {Document} [doc]
 */
export function setzeAkteReiter(f, doc = document) {
  const plan = akteReiterPlan(f);
  for (const tab of ALLE_REITER) {
    const btn = /** @type {HTMLElement|null} */ (doc.querySelector(`.pd-tab[data-tab="${tab}"]`));
    if (btn) btn.style.display = plan.sichtbar[tab] && !f.gesperrt?.includes(tab) ? '' : 'none';
  }
  const rez = doc.querySelector('.pd-tab[data-tab="rezepte"]');
  if (rez) rez.textContent = plan.rezepteText;
  const doku = doc.querySelector('.pd-tab[data-tab="notes"]');   // Zeitleiste: module/behandlungsdoku.js
  if (doku) doku.textContent = f.isPodo ? 'Notizen' : 'Dokumentation';

  // canli-test P1 30.09: `isPhysio` ist in der Podologie ebenfalls wahr (PRAXIS_SECTORS),
  // `loadPatientDetailRezepte` zeichnete deshalb die Physio-Liste unter die Karten —
  // dieselben Verordnungen doppelt, mit §302-Knöpfen. In der Podologie bleibt sie weg
  // (der Lader setzt nur `hidden`; `display:none !important` hält dagegen).
  for (const id of ['pdRezContent', 'pdRezLoading']) {
    const e = doc.getElementById(id);
    if (typeof e?.style?.setProperty !== 'function') continue;
    if (f.isPodo) e.style.setProperty('display', 'none', 'important');
    else e.style.removeProperty('display');
  }

  if (!f.isPodo) return;

  // Panels einmalig umziehen. `pd-panel` → `pd-unter`: als Abschnitt gibt es kein
  // „aktives Panel", sie sind sichtbar, sobald ihr <details> offen ist.
  for (const [panelId, zielId] of PODO_PANEL_UMZUG) {
    const panel = doc.getElementById(panelId);
    const ziel = doc.getElementById(zielId);
    if (!panel || !ziel || panel.parentElement === ziel) continue;
    panel.classList.remove('pd-panel', 'active');
    panel.classList.add('pd-unter');
    ziel.appendChild(panel);
  }
  for (const id of PODO_ABSCHNITTE) {
    const box = doc.getElementById(id);
    if (box) box.hidden = false;
  }

  // „Verordnungen": das Rezepte-Panel hat für Physio einen Spinner + Liste, die es in
  // der Podologie nicht gibt (`loadPatientDetailRezepte` läuft dort nicht). Spinner weg,
  // Leer-Hinweis frei (er blendet sich per CSS aus, sobald die Übersicht Karten hat).
  const spin = doc.getElementById('pdRezLoading');
  if (spin) spin.hidden = true;
  const leer = doc.getElementById('pdRezLeer');
  if (leer) leer.hidden = false;
}

/**
 * Öffner für „+ Hinzufügen“ in der Akte (module/akte-aktionen.js). Der Patient steht fest, jede Maske öffnet mit ihm.
 * Masken in eigenen Bereichen schließen die Akte; Dokument, Überweisung, Einwilligung und Dokumentation bleiben in ihr.
 *
 * @param {object} deps
 * @param {(id:string)=>void} deps.closeModal
 * @param {(startStr:?string)=>Promise<any>} deps.prefillBookingModal   dashboard.js — öffnet die Terminmaske leer
 * @param {(leadId:?string)=>void} deps.oeffneAnlegenWahl          Rezept-Anlegen-Wahl (Scan / Foto / von Hand)
 * @param {(leadId:string)=>any} deps.rechnung
 * @param {(leadId:string)=>any} deps.anamnese
 * @param {(leadId:string)=>any} deps.fussbefund
 * @param {(leadId:string)=>any} deps.notizen
 * @param {(leadId:string)=>any} [deps.mail]   Mailfenster liegt über der Akte, sie bleibt offen
 * @param {{fuehreAus:(leadId:string,name:string,tun:()=>unknown)=>Promise<void>}} [deps.rueckweg]  module/akte-rueckweg.js
 * @param {()=>string} [deps.name]   Name für „Zurück zur Akte“
 * @param {Document} [doc]
 * @returns {(art:string, leadId:?string|undefined)=>Promise<void>}
 */
export function erstelleAkteOeffner(deps, doc = document) {
  /** Reiter zeigen (Podologie: Überweisung/Einwilligung liegen im Reiter „Dokumente“). @param {string} tab */
  const zeigeReiter = (tab) => {
    for (const t of [tab, 'dokumente']) {
      const btn = /** @type {HTMLElement|null} */ (doc.querySelector(`.pd-tab[data-tab="${t}"]`));
      if (btn && btn.style.display !== 'none') { btn.click(); return; }
    }
  };
  /** Der Knopf entsteht teils erst nach dem Laden des Reiters. @param {string} sel @param {(el:HTMLElement)=>void} tun */
  const sobaldDa = async (sel, tun) => {
    for (let i = 0; i < 40; i++) {
      const el = /** @type {HTMLElement|null} */ (doc.querySelector(sel));
      if (el) { tun(el); return; }
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  /** @type {Record<string, (id:string)=>any>} */
  const inAkte = {
    mail: (id) => deps.mail?.(id),
    doku: () => { zeigeReiter('notes'); return sobaldDa('#pdDokuHost [data-doku="neu"]', (el) => el.click()); },
    dokument: () => { zeigeReiter('dokumente'); return sobaldDa('#pdDokKategorie', (el) => { el.scrollIntoView?.({ block: 'center' }); el.focus({ preventScroll: true }); }); },
    ueberweisung: () => { zeigeReiter('ueberweisung'); doc.getElementById('pdUeberAddBtn')?.click(); },
    einwilligung: () => { zeigeReiter('einwilligung'); return sobaldDa('#pdEinwilligungContent #ewNeuBtn', (el) => el.click()); },
  };
  /** @type {Record<string, (id:string)=>any>} */
  const eigenerBereich = {
    // Dieselbe Terminmaske wie „Neuer Termin" im Kalender; der Patient wird über die
    // vorhandene Bruecke `_bkApplyLead` gesetzt (Name, Telefon, Hausbesuch, Verordnungskarten).
    termin: async (id) => { await deps.prefillBookingModal(null); /** @type {any} */ (globalThis)._bkApplyLead?.(id); },
    verordnung: (id) => deps.oeffneAnlegenWahl(id),
    rechnung: deps.rechnung, anamnese: deps.anamnese, fussbefund: deps.fussbefund, notizen: deps.notizen,
  };
  return async (art, leadId) => {
    if (!leadId) return;
    if (inAkte[art]) { await inAkte[art](leadId); return; }
    if (!eigenerBereich[art]) return;
    deps.closeModal('patientDetailModal');
    const tun = () => eigenerBereich[art](leadId);
    await (deps.rueckweg ? deps.rueckweg.fuehreAus(leadId, deps.name?.() || '', tun) : tun());
  };
}
