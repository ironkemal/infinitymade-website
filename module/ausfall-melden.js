/**
 * module/ausfall-melden.js — Kurzfristige Ausfallmeldung (Konsey 29.11.2026, Option B klein)
 * sowie zentrale RBAC-Modulliste (aus dashboard.js ausgelagert).
 *
 * Rechtliche & technische Leitplanken (konsey/tutanak/2026-11-29-ausfall-melden.md):
 *   - Modulrecht `ausfall_melden` ist ausschließlich eine Einzelfreigabe (standardmäßig AUS,
 *     niemals Gruppenfreigabe).
 *   - Ausgeschaltet ausgeliefert bis zur RLS-Schließungs-Migration (DB-Funktion blockiert
 *     sonst mit 503; kein Direktschreiben in `time_offs` als Rückfall).
 *   - Wortlaut strikt nach legal-de (§9): „Abwesenheit eintragen“, „Für Termine gesperrt“,
 *     „Ersetzt keine Krankmeldung. Bitte keine Gründe erfassen.“, „Abwesenheit prüfen“,
 *     „Als geprüft markieren“.
 *   - Anrufliste nach Meldung: nur Termine ab jetzt, laufende markiert; keine automatische
 *     Absage, kein Vertretungsvorschlag für Nicht-Inhaber.
 *   - Null Emojis, Dark-Mode-Variablen (--bg-card-solid, --text-main, --border).
 */
import { erstelleAnruflisteHtml } from './abwesenheit-termine.js?v=20261214e1';
import { emit } from './signal.js?v=20260813';

/**
 * Zentrale RBAC-Modulliste für den Berechtigungs-Tab (aus dashboard.js ausgelagert).
 * Einträge mit `einzelfreigabe: true` erben niemals vom Gruppen-Default.
 * @type {ReadonlyArray<{ id: string, label: string, einzelfreigabe?: boolean }>}
 */
/**
 * Meldet der Server die Funktion als freigeschaltet (Berechtigungsantwort `aktiv: true`)? Bis dahin bietet der
 * Rechte-Tab das Einzelrecht nicht zum Vergeben an (Konsey: Recht zuletzt vergeben); schon vergebene Rechte
 * bleiben zum Entziehen sichtbar. Unbekannt = aus.
 */
let ausfallFreigeschaltet = false;
/** Schließt einen noch offenen Dialog samt Escape-Listener, bevor ein neuer geöffnet wird. @type {(() => void) | null} */
let schliesseOffenenDialog = null;
/** @param {unknown} wert */
export function merkeAusfallFreigeschaltet(wert) { ausfallFreigeschaltet = wert === true; }

export const RBAC_MODULES = Object.freeze([
  { id: 'dashboard',      label: 'Übersicht' },
  { id: 'calendar',       label: 'Termine' },
  { id: 'customers',      label: 'Kunden' },
  { id: 'services',       label: 'Leistungen' },
  { id: 'hours',          label: 'Arbeitszeiten' },
  { id: 'team',           label: 'Personal' },
  { id: 'notes',          label: 'Notizen' },
  { id: 'anamnese',       label: 'Anamnese' },
  { id: 'prescriptions',  label: 'Rezepte' },
  { id: 'abrechnung',     label: 'Abrechnung' },
  { id: 'fahrtenbuch',    label: 'Fahrtenbuch' },
  { id: 'b2b',            label: 'B2B' },
  { id: 'b2c',            label: 'B2C' },
  { id: 'feedback',       label: 'Feedback' },
  { id: 'ausfall_melden', label: 'Abwesenheit eintragen (Ausfall, Einzelfreigabe)', einzelfreigabe: true },
]);

/** Verbindlicher Wortlaut nach Konsey 29.11.2026 §7 & §9 (legal-de). */
export const AUSFALL_TEXTE = Object.freeze({
  titel: 'Abwesenheit eintragen',
  gesperrt: 'Für Termine gesperrt',
  pflichtHinweis: 'Ersetzt keine Krankmeldung. Bitte keine Gründe erfassen.',
  pruefTitel: 'Abwesenheit prüfen',
  pruefButton: 'Als geprüft markieren',
  pruefErfolg: 'Als geprüft markiert.',
  laufendBadge: 'Läuft gerade',
  fehlerStandard: 'Nicht gespeichert, Leitung anrufen.',
  pruefNichtLadbar: 'Abwesenheit prüfen: Hinweise konnten gerade nicht geladen werden. Bitte die Seite später neu laden.',
  anruflisteFehlt: 'Eingetragen. Die Termine dieses Tages konnten nicht geladen werden — bitte im Kalender nachsehen und die Patient:innen anrufen.',
});

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c] || c));

/**
 * Rendert die Checkbox-Zeilen für den RBAC-Berechtigungs-Tab.
 * Einzelfreigabe-Module erben niemals vom Gruppen-Default (`groupAccess`).
 *
 * @param {Record<string, boolean>} overrideMap
 * @param {Record<string, boolean>} groupAccess
 * @returns {string}
 */
export function renderRbacModulZeilen(overrideMap = {}, groupAccess = {}) {
  return RBAC_MODULES.filter((m) => m.id !== 'ausfall_melden' || ausfallFreigeschaltet || overrideMap[m.id] === true).map((m) => {
    const gruppenStandard = m.einzelfreigabe ? false : groupAccess[m.id] === true;
    const effective = overrideMap[m.id] !== undefined ? !!overrideMap[m.id] : gruppenStandard;
    const isOverride = overrideMap[m.id] !== undefined;
    return `<label class="perm-item">
      <input type="checkbox" data-perm="${esc(m.id)}" ${effective ? 'checked' : ''} />
      <span>${esc(m.label)}</span>
      ${isOverride ? '<span class="perm-item-override">OVERRIDE</span>' : ''}
    </label>`;
  }).join('');
}

/**
 * Berechnet die zu speichernden `employee_scope_overrides`-Zeilen.
 * Garantiert, dass `ausfall_melden` (einzelfreigabe: true) immer als expliziter
 * `has_access: true`-Override gespeichert wird und niemals vom Gruppen-Default abhängt.
 *
 * @param {object} p
 * @param {Record<string, boolean>} p.checkedMap  moduleId -> checkbox checked
 * @param {Record<string, boolean>} [p.groupAccess]
 * @param {string} p.employeeId
 * @param {string} p.businessId
 * @returns {Array<{ employee_id: string, business_id: string, module: string, has_access: boolean }>}
 */
export function berechneScopeOverrides({ checkedMap, groupAccess = {}, employeeId, businessId }) {
  /** @type {Array<{ employee_id: string, business_id: string, module: string, has_access: boolean }>} */
  const overrides = [];
  for (const m of RBAC_MODULES) {
    const userChecked = !!checkedMap[m.id];
    const groupDefault = m.einzelfreigabe ? false : groupAccess[m.id] === true;
    if (userChecked !== groupDefault) {
      overrides.push({
        employee_id: employeeId,
        business_id: businessId,
        module: m.id,
        has_access: userChecked,
      });
    }
  }
  return overrides;
}

/** @param {string | null | undefined} iso */
function zeitDe(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Berlin',
  }).format(d);
}

/** @param {string | null | undefined} isoDatum */
function datumDe(isoDatum) {
  if (!isoDatum || !/^\d{4}-\d{2}-\d{2}$/.test(isoDatum)) return String(isoDatum || '—');
  const [y, m, d] = isoDatum.split('-');
  return `${d}.${m}.${y}`;
}

/** @param {string | null | undefined} nummer */
function telHref(nummer) {
  const sauber = String(nummer || '').replace(/[^\d+]/g, '');
  return sauber.length >= 4 ? `tel:${sauber}` : '';
}

/**
 * Rendert die datensparsame Anrufliste nach einer kurzfristigen Ausfallmeldung (Konsey §6).
 * Nur Termine ab jetzt, laufende klar markiert; kein Absage- oder Vertretungs-Knopf.
 *
 * @param {Array<{ id?: string, start_time: string, end_time?: string|null, patientName: string, telefon?: string, leistung?: string, laufend?: boolean }> | null} termine  null = Liste nicht ladbar
 * @param {{ zielName?: string, datum?: string }} [meta]
 * @returns {string}
 */
export function renderAusfallAnruflisteHtml(termine = [], meta = {}) {
  const kopf = `${AUSFALL_TEXTE.gesperrt}${meta.zielName ? ` · ${meta.zielName}` : ''}${meta.datum ? ` (${datumDe(meta.datum)})` : ''}`;
  if (termine === null) {
    // Gespeichert, aber die Termine ließen sich nicht laden: NIE „keine Termine“ behaupten.
    return `
      <div role="alert" style="padding:12px 14px;border:1px solid var(--warning, #d97706);border-radius:8px;background:var(--bg-card-solid);color:var(--text-main);">
        <div style="font-weight:600;margin-bottom:4px;">${esc(kopf)}</div>
        <div style="font-size:13px;">${esc(AUSFALL_TEXTE.anruflisteFehlt)}</div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:6px;">${esc(AUSFALL_TEXTE.pflichtHinweis)}</div>
      </div>`;
  }
  if (!termine.length) {
    return `
      <div style="padding:12px 14px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);color:var(--text-main);">
        <div style="font-weight:600;margin-bottom:4px;">${esc(kopf)}</div>
        <div style="font-size:13px;color:var(--text-muted);">Keine offenen Termine ab jetzt an diesem Tag.</div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:6px;">${esc(AUSFALL_TEXTE.pflichtHinweis)}</div>
      </div>`;
  }

  const zeilen = termine.map((t) => {
    const tel = telHref(t.telefon);
    const laufendTag = t.laufend
      ? `<span style="display:inline-block;margin-left:6px;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:600;border:1px solid var(--warning, #d97706);color:var(--warning, #d97706);">${esc(AUSFALL_TEXTE.laufendBadge)}</span>`
      : '';
    return `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--border);font-size:13px;">
        <div style="min-width:0;flex:1;">
          <div><strong>${esc(t.patientName || 'Ohne Name')}</strong> · <span style="font-variant-numeric:tabular-nums;">${esc(zeitDe(t.start_time))}</span>${laufendTag}</div>
          <div style="font-size:12px;color:var(--text-muted);">${esc(t.leistung || 'Termin')}</div>
        </div>
        <div style="white-space:nowrap;font-size:12px;">
          ${tel ? `<a href="${esc(tel)}" style="color:var(--text-main);font-weight:600;text-decoration:underline;">${esc(t.telefon)}</a>` : '<span style="color:var(--text-muted);">Keine Nummer</span>'}
        </div>
      </div>`;
  }).join('');

  return `
    <div style="padding:12px 14px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);color:var(--text-main);">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
        <div>
          <div style="font-weight:600;">${esc(kopf)}</div>
          <div style="font-size:12px;color:var(--text-muted);">${termine.length} ${termine.length === 1 ? 'Termin' : 'Termine'} ab jetzt · bitte telefonisch informieren.</div>
        </div>
        <button type="button" class="btn-secondary btn-sm" id="_ausfallPrintBtn">Anrufliste drucken</button>
      </div>
      <div>${zeilen}</div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:8px;">${esc(AUSFALL_TEXTE.pflichtHinweis)}</div>
    </div>`;
}

/**
 * Rendert den Inhaber-Prüfhinweis „Abwesenheit prüfen“ für unbestätigte Meldungen (Konsey §7).
 *
 * @param {Array<{ id: string, personName: string, melderName?: string, datum: string, gemeldet_am?: string }>} eintraege
 * @returns {string}
 */
export function renderPruefHinweisBannerHtml(eintraege = []) {
  if (!eintraege.length) return '';
  const zeilen = eintraege.map((e) => `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--border);flex-wrap:wrap;">
      <div style="font-size:13px;">
        <strong>${esc(e.personName)}</strong> · ${esc(datumDe(e.datum))}
        <span style="color:var(--text-muted);margin-left:6px;">Gemeldet von ${esc(e.melderName || 'Mitarbeiter:in')} (${esc(zeitDe(e.gemeldet_am))})</span>
      </div>
      <button type="button" class="btn-secondary btn-sm" data-ausfall-pruefen="${esc(e.id)}">${esc(AUSFALL_TEXTE.pruefButton)}</button>
    </div>`).join('');

  return `
    <div role="region" aria-label="${esc(AUSFALL_TEXTE.pruefTitel)}"
      style="padding:12px 14px;border:1px solid var(--warning, #d97706);border-radius:8px;background:var(--bg-card-solid);color:var(--text-main);">
      <div style="font-weight:600;font-size:13px;margin-bottom:4px;">${esc(AUSFALL_TEXTE.pruefTitel)} (${eintraege.length})</div>
      <div style="font-size:12px;color:var(--text-muted);margin-bottom:6px;">Kurzfristig gemeldete Abwesenheiten — nach Prüfung markieren. Korrektur und Löschung erfolgen im Team-Bereich.</div>
      ${zeilen}
    </div>`;
}

/**
 * Öffnet den Dialog „Abwesenheit eintragen“ für freigegebene Mitarbeitende.
 *
 * @param {object} deps
 * @param {string} deps.apiBase
 * @param {() => Promise<string>} deps.getToken
 * @param {(msg: string, typ?: string) => void} [deps.showToast]
 * @param {Array<{ id: string, name: string, standorte: Array<{ id: string, name: string }> }>} [deps.ziele]
 * @param {() => void} [deps.onGespeichert]
 */
export async function oeffneAusfallMeldenDialog({
  apiBase,
  getToken,
  showToast = () => {},
  ziele = [],
  onGespeichert = () => {},
}) {
  if (typeof document === 'undefined') return;
  const base = String(apiBase || '/api').replace(/\/+$/, '');
  const token = await getToken();
  if (!token) { showToast('Bitte erneut anmelden.', 'error'); return; }

  let zielListe = ziele;
  if (!zielListe.length) {
    try {
      const r = await fetch(`${base}/ausfall-melden/berechtigung`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await r.json().catch(() => ({}));
      zielListe = Array.isArray(body?.ziele) ? body.ziele : [];
    } catch {
      showToast(AUSFALL_TEXTE.fehlerStandard, 'error');
      return;
    }
  }
  if (!zielListe.length) {
    showToast('Keine Berechtigung für kurzfristige Ausfallmeldungen.', 'error');
    return;
  }

  schliesseOffenenDialog?.();
  document.getElementById('_ausfallMeldenModal')?.remove();
  const overlay = document.createElement('div');
  overlay.id = '_ausfallMeldenModal';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.62);z-index:10025;display:flex;align-items:center;justify-content:center;padding:16px;';

  // Während das Speichern läuft, bleibt der Dialog offen und gesperrt: sonst geht die Anrufliste verloren
  // (gespeichert, aber nie gesehen) oder ein Tagwechsel gibt „Speichern“ für einen zweiten POST frei.
  let laeuft = false;
  const schliessenErzwingen = () => {
    document.removeEventListener('keydown', onEsc);
    overlay.remove();
    if (schliesseOffenenDialog === schliessenErzwingen) schliesseOffenenDialog = null;
  };
  const schliessen = () => { if (!laeuft) schliessenErzwingen(); };
  schliesseOffenenDialog = schliessenErzwingen;
  /** @param {KeyboardEvent} e */
  function onEsc(e) { if (e.key === 'Escape') schliessen(); }
  document.addEventListener('keydown', onEsc);
  overlay.onclick = (e) => { if (e.target === overlay) schliessen(); };

  overlay.innerHTML = `
    <div role="dialog" aria-modal="true" aria-labelledby="_ausfallModalTitel"
      style="background:var(--bg-card-solid);border:1px solid var(--border);border-radius:12px;max-width:540px;width:100%;max-height:88vh;overflow-y:auto;padding:20px;color:var(--text-main);font-family:inherit;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px;">
        <h3 id="_ausfallModalTitel" style="margin:0;font-size:17px;">${esc(AUSFALL_TEXTE.titel)}</h3>
        <button type="button" id="_ausfallCloseX" class="btn-ghost btn-sm" aria-label="Schließen">✕</button>
      </div>
      <p style="margin:0 0 14px;font-size:12.5px;color:var(--text-muted);">${esc(AUSFALL_TEXTE.pflichtHinweis)}</p>
      <div id="_ausfallFormBereich">
        <div class="form-group">
          <label class="form-label" for="_ausfallZielSel">Mitarbeiter:in</label>
          <select class="form-select" id="_ausfallZielSel">
            <option value="">Bitte wählen …</option>
            ${zielListe.map((z) => `<option value="${esc(z.id)}">${esc(z.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" id="_ausfallTagWrap" hidden>
          <label class="form-label" for="_ausfallTagSel">Tag</label>
          <select class="form-select" id="_ausfallTagSel"></select>
        </div>
        <div id="_ausfallBestaetigung" hidden style="padding:10px 12px;border:1px solid var(--border);border-radius:8px;margin-bottom:12px;font-size:12.5px;"></div>
        <div id="_ausfallFehler" role="alert" hidden style="padding:10px 12px;border:1px solid var(--danger, #dc2626);border-radius:8px;color:var(--danger, #dc2626);font-size:12.5px;margin-bottom:12px;"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
          <button type="button" id="_ausfallCancelBtn" class="btn-ghost">Abbrechen</button>
          <button type="button" id="_ausfallSubmitBtn" class="btn-primary" disabled>Für Termine sperren</button>
        </div>
      </div>
      <div id="_ausfallErgebnis" hidden></div>
    </div>`;

  document.body.appendChild(overlay);
  const closeX = /** @type {HTMLButtonElement | null} */ (overlay.querySelector('#_ausfallCloseX'));
  const cancelBtn = /** @type {HTMLButtonElement | null} */ (overlay.querySelector('#_ausfallCancelBtn'));
  const zielSel = /** @type {HTMLSelectElement | null} */ (overlay.querySelector('#_ausfallZielSel'));
  const tagWrap = /** @type {HTMLElement | null} */ (overlay.querySelector('#_ausfallTagWrap'));
  const tagSel = /** @type {HTMLSelectElement | null} */ (overlay.querySelector('#_ausfallTagSel'));
  const bestBox = /** @type {HTMLElement | null} */ (overlay.querySelector('#_ausfallBestaetigung'));
  const errBox = /** @type {HTMLElement | null} */ (overlay.querySelector('#_ausfallFehler'));
  const submitBtn = /** @type {HTMLButtonElement | null} */ (overlay.querySelector('#_ausfallSubmitBtn'));
  const formBereich = /** @type {HTMLElement | null} */ (overlay.querySelector('#_ausfallFormBereich'));
  const ergebnisBox = /** @type {HTMLElement | null} */ (overlay.querySelector('#_ausfallErgebnis'));

  if (closeX) closeX.onclick = schliessen;
  if (cancelBtn) cancelBtn.onclick = schliessen;

  /** @type {any} */
  let aktuelleDaten = null;

  /** @param {string} msg */
  const zeigeFehler = (msg) => {
    if (!errBox) return;
    errBox.textContent = msg;
    errBox.hidden = !msg;
  };

  /** @param {boolean} an */
  const setzeLaeuft = (an) => {
    laeuft = an;
    for (const el of [zielSel, tagSel, closeX, cancelBtn]) if (el) el.disabled = an;
    if (submitBtn) submitBtn.disabled = an || !tagSel?.value || !aktuelleDaten;
  };

  const aktualisiereBestaetigung = () => {
    if (laeuft || !bestBox || !submitBtn || !tagSel || !aktuelleDaten) return;
    const gewaehlt = tagSel.value;
    if (!gewaehlt) {
      bestBox.hidden = true;
      submitBtn.disabled = true;
      return;
    }
    const standortNamen = (aktuelleDaten.standorte || []).map((/** @type {any} */ s) => s.name).join(', ');
    bestBox.innerHTML = `
      <div><strong>Bitte prüfen vor dem Speichern:</strong></div>
      <div style="margin-top:4px;">Person: <strong>${esc(aktuelleDaten.ziel?.name)}</strong></div>
      <div>Tag: <strong>${esc(datumDe(gewaehlt))}</strong> (ganztägig, ${esc(AUSFALL_TEXTE.gesperrt)})</div>
      <div>Betroffene Standorte: <strong>${esc(standortNamen || '—')}</strong></div>`;
    bestBox.hidden = false;
    submitBtn.disabled = false;
  };

  // Wechselt die Person, während die Tage noch laden, darf die ältere Antwort nichts mehr anzeigen.
  let tageAnfrageNr = 0;
  if (zielSel) {
    zielSel.onchange = async () => {
      const nr = ++tageAnfrageNr;
      aktuelleDaten = null;
      zeigeFehler('');
      if (tagWrap) tagWrap.hidden = true;
      if (bestBox) bestBox.hidden = true;
      if (submitBtn) submitBtn.disabled = true;
      const zielId = zielSel.value;
      if (!zielId) return;
      try {
        const r = await fetch(`${base}/ausfall-melden/tage?zielId=${encodeURIComponent(zielId)}`, {
          headers: { Authorization: `Bearer ${await getToken()}` },
        });
        const body = await r.json().catch(() => ({}));
        if (nr !== tageAnfrageNr || zielSel.value !== zielId) return;
        if (!r.ok || !Array.isArray(body?.tage) || !body.tage.length) {
          zeigeFehler(body?.error || AUSFALL_TEXTE.fehlerStandard);
          return;
        }
        aktuelleDaten = body;
        if (tagSel) {
          tagSel.innerHTML = body.tage
            .map((/** @type {any} */ t) => `<option value="${esc(t.datum)}">${esc(t.label)} (${esc(datumDe(t.datum))})</option>`)
            .join('');
          tagSel.onchange = aktualisiereBestaetigung;
        }
        if (tagWrap) tagWrap.hidden = false;
        aktualisiereBestaetigung();
      } catch {
        if (nr === tageAnfrageNr) zeigeFehler(AUSFALL_TEXTE.fehlerStandard);
      }
    };
  }

  if (submitBtn) {
    submitBtn.onclick = async () => {
      if (laeuft || !zielSel?.value || !tagSel?.value) return;
      setzeLaeuft(true);
      zeigeFehler('');
      try {
        const r = await fetch(`${base}/ausfall-melden`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${await getToken()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ zielId: zielSel.value, datum: tagSel.value }),
        });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) {
          setzeLaeuft(false);
          zeigeFehler(body?.error || AUSFALL_TEXTE.fehlerStandard);
          return;
        }
        setzeLaeuft(false);
        if (formBereich) formBereich.hidden = true;
        if (ergebnisBox) {
          const liste = body?.anrufliste === null ? null : (Array.isArray(body?.anrufliste) ? body.anrufliste : []);
          ergebnisBox.innerHTML = renderAusfallAnruflisteHtml(liste, {
            zielName: body?.zielName,
            datum: body?.datum,
          }) + '<div style="display:flex;justify-content:flex-end;margin-top:12px;"><button type="button" id="_ausfallDoneBtn" class="btn-primary">Schließen</button></div>';
          ergebnisBox.hidden = false;
          const doneBtn = /** @type {HTMLButtonElement | null} */ (ergebnisBox.querySelector('#_ausfallDoneBtn'));
          if (doneBtn) doneBtn.onclick = schliessen;
          const printBtn = /** @type {HTMLButtonElement | null} */ (ergebnisBox.querySelector('#_ausfallPrintBtn'));
          if (printBtn) {
            printBtn.onclick = () => {
              const html = erstelleAnruflisteHtml({
                therapeutName: body?.zielName || '',
                von: body?.datum || '',
                bis: body?.datum || '',
                termine: (liste || []).map((/** @type {any} */ t) => ({
                  ...t,
                  statusLabel: t.laufend ? AUSFALL_TEXTE.laufendBadge : '',
                })),
              });
              const win = window.open('', '_blank', 'width=860,height=700');
              if (!win) { showToast('Popup-Blocker blockiert das Druckfenster.', 'warning'); return; }
              win.document.open();
              win.document.write(html);
              win.document.close();
            };
          }
        }
        emit('bookings:changed', { source: 'ausfall-melden', action: 'create' });
        showToast(AUSFALL_TEXTE.gesperrt);
        onGespeichert();
      } catch {
        setzeLaeuft(false);
        zeigeFehler(AUSFALL_TEXTE.fehlerStandard);
      }
    };
  }
}

/**
 * Lädt offene Prüfhinweise für den Inhaber und bindet „Als geprüft markieren“.
 *
 * @param {object} deps
 * @param {HTMLElement | null} deps.bannerEl
 * @param {string} deps.apiBase
 * @param {() => Promise<string>} deps.getToken
 * @param {(msg: string, typ?: string) => void} [deps.showToast]
 */
export async function ladeUndZeigePruefHinweise({ bannerEl, apiBase, getToken, showToast = () => {} }) {
  if (!bannerEl) return;
  const base = String(apiBase || '/api').replace(/\/+$/, '');
  const token = await getToken();
  if (!token) { bannerEl.hidden = true; return; }
  try {
    const r = await fetch(`${base}/ausfall-melden/offen`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!r.ok) { zeigeBannerFehler(bannerEl); return; }
    const body = await r.json().catch(() => ({}));
    const eintraege = Array.isArray(body?.eintraege) ? body.eintraege : [];
    if (!eintraege.length) {
      bannerEl.innerHTML = '';
      bannerEl.hidden = true;
      return;
    }
    bannerEl.innerHTML = renderPruefHinweisBannerHtml(eintraege);
    bannerEl.hidden = false;
    bannerEl.querySelectorAll('[data-ausfall-pruefen]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-ausfall-pruefen');
        if (!id) return;
        /** @type {HTMLButtonElement} */ (btn).disabled = true;
        try {
          // Frischer Token je Klick: Das Banner kann Stunden offen stehen (Token läuft nach ~1 h ab).
          const pr = await fetch(`${base}/ausfall-melden/${encodeURIComponent(id)}/pruefen`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${await getToken()}` },
          });
          if (!pr.ok) {
            showToast('Prüfung konnte nicht gespeichert werden.', 'error');
            /** @type {HTMLButtonElement} */ (btn).disabled = false;
            return;
          }
          showToast(AUSFALL_TEXTE.pruefErfolg);
          await ladeUndZeigePruefHinweise({ bannerEl, apiBase, getToken, showToast });
        } catch {
          showToast('Prüfung konnte nicht gespeichert werden.', 'error');
          /** @type {HTMLButtonElement} */ (btn).disabled = false;
        }
      });
    });
  } catch {
    zeigeBannerFehler(bannerEl);
  }
}

/**
 * Prüfhinweise sind Pflicht (Konsey §7): Konnten sie nicht geladen werden, sagt das Banner das, statt still zu
 * verschwinden. Ohne offene Meldungen antwortet der Server 200 mit leerer Liste — dann bleibt es unsichtbar.
 * @param {HTMLElement} bannerEl
 */
function zeigeBannerFehler(bannerEl) {
  bannerEl.innerHTML = `<div role="status" style="padding:8px 12px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);color:var(--text-muted);font-size:12.5px;">${esc(AUSFALL_TEXTE.pruefNichtLadbar)}</div>`;
  bannerEl.hidden = false;
}

/**
 * Fragt nur ab, ob der Server die Funktion freigeschaltet meldet (für den Rechte-Tab des Inhabers).
 * @param {{ apiBase: string, getToken: () => Promise<string> }} p
 */
async function frageFreischaltung({ apiBase, getToken }) {
  try {
    const token = await getToken();
    if (!token) return;
    const r = await fetch(`${String(apiBase || '/api').replace(/\/+$/, '')}/ausfall-melden/berechtigung`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!r.ok) { merkeAusfallFreigeschaltet(false); return; }
    const body = await r.json().catch(() => ({}));
    merkeAusfallFreigeschaltet(body?.aktiv);
  } catch {
    merkeAusfallFreigeschaltet(false);
  }
}

/**
 * Verdrahtet Button (Mitarbeiter mit Einzelfreigabe) und Prüfbanner (Inhaber) im Dashboard.
 *
 * @param {object} deps
 * @param {HTMLElement | null} deps.buttonEl
 * @param {HTMLElement | null} deps.bannerEl
 * @param {boolean} deps.isOwner
 * @param {string} deps.apiBase
 * @param {() => Promise<string>} deps.getToken
 * @param {(msg: string, typ?: string) => void} [deps.showToast]
 * @param {() => void} [deps.onGespeichert]
 */
export async function verbindeAusfallMelden({
  buttonEl,
  bannerEl,
  isOwner,
  apiBase,
  getToken,
  showToast = () => {},
  onGespeichert = () => {},
}) {
  if (isOwner) {
    if (buttonEl) buttonEl.hidden = true;
    await Promise.all([
      ladeUndZeigePruefHinweise({ bannerEl, apiBase, getToken, showToast }),
      frageFreischaltung({ apiBase, getToken }),
    ]);
    return;
  }
  if (bannerEl) { bannerEl.innerHTML = ''; bannerEl.hidden = true; }
  if (!buttonEl) return;
  buttonEl.hidden = true;
  const base = String(apiBase || '/api').replace(/\/+$/, '');
  const token = await getToken();
  if (!token) return;
  try {
    const r = await fetch(`${base}/ausfall-melden/berechtigung`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!r.ok) return;
    const body = await r.json().catch(() => ({}));
    merkeAusfallFreigeschaltet(body?.aktiv);
    const ziele = Array.isArray(body?.ziele) ? body.ziele : [];
    if (!body?.erlaubt || !ziele.length) return;
    buttonEl.hidden = false;
    buttonEl.onclick = () => {
      void oeffneAusfallMeldenDialog({ apiBase, getToken, showToast, ziele, onGespeichert });
    };
  } catch {
    buttonEl.hidden = true;
  }
}
