/**
 * mitarbeiter-rechte.js — Katalog, Anzeige und Speicherlogik der Mitarbeiter-Berechtigungen (Melih 21.12.2026:
 * „mehr Auswahlmöglichkeiten für Mitarbeiter“, B2B/B2C heißen wie in der Seitenleiste).
 *
 * Unterrechte (`unter`) verfeinern ein Hauptrecht und können es NUR einschränken:
 *   - kein Eintrag in der Datenbank = folgt dem Hauptrecht (niemand verliert etwas, keine Migration nötig),
 *   - Hauptrecht aus = Unterrecht aus, auch wenn eine Zeile etwas anderes sagt.
 * `standardAn`: Bereich ohne Hauptrecht, der bisher für alle offen war und offen bleibt, bis er abgewählt wird.
 * Gespeichert wird für beide nur ein ausdrückliches „aus“ (employee_scope_overrides.module ist Freitext).
 *
 * Steuert nur die Anzeige. Die Datenbank prüft weiterhin allein das Hauptrecht 'abrechnung' (0121).
 */

// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { fb, istErgo } from './fachbereich-begriffe.js?v=20261229e13';

/**
 * @typedef {{ id: string, label: string, text?: string, unter?: string, standardAn?: boolean, einzelfreigabe?: boolean }} Recht
 * @typedef {{ titel: string, rechte: readonly Recht[] }} RechteGruppe
 */

/** @type {readonly RechteGruppe[]} */
export const RECHTE_GRUPPEN = Object.freeze([
  { titel: 'Termine', rechte: [
    { id: 'dashboard', label: 'Überblick', text: 'Startseite mit dem heutigen Tag' },
    { id: 'calendar', label: 'Terminkalender', text: 'Termine ansehen und planen' },
    { id: 'warteliste', label: 'Warteliste', text: 'Wartende Patienten und Nachrücker', unter: 'calendar' },
  ] },
  { titel: 'Patienten & Behandlung', rechte: [
    { id: 'customers', label: 'Patienten', text: 'Patientenliste und Akte' },
    { id: 'notes', label: 'Notizen', text: 'Notizen und Dokumentation' },
    { id: 'anamnese', label: 'Anamnese', text: 'Anamnesebögen ausfüllen und lesen' },
    { id: 'fussbefund', label: 'Fußbefund', text: 'Nur in der Podologie', unter: 'anamnese' },
    { id: 'prescriptions', label: 'Verordnungen', get text() { return fb('Rezepte erfassen und prüfen'); } },
    { id: 'aerzte', label: 'Ärzte', text: 'Verzeichnis der verordnenden Ärzte', unter: 'prescriptions' },
    { id: 'anatomiekarten', label: 'Anatomiekarten', text: 'Lernkarten zum Nachschlagen', standardAn: true },
  ] },
  { titel: 'Abrechnung', rechte: [
    { id: 'services', label: 'Leistungen', text: 'Leistungen und Preise' },
    { id: 'abrechnung', label: 'Abrechnung & Zuzahlung', text: 'Zuzahlung kassieren, Ausfall berechnen' },
    { id: 'rechnungen', label: 'Rechnungen', text: 'Rechnungsliste öffnen und bearbeiten', unter: 'abrechnung' },
  ] },
  { titel: 'Team & Praxis', rechte: [
    { id: 'hours', label: 'Verfügbarkeit', text: 'Arbeitszeiten und Räume' },
    { id: 'team', label: 'Team', text: 'Kollegen, Urlaub und Anwesenheit' },
    { id: 'fahrtenbuch', label: 'Fahrtenbuch', text: 'Fahrten zu Hausbesuchen' },
    { id: 'ausfall_melden', label: 'Abwesenheit eintragen (Ausfall, Einzelfreigabe)', einzelfreigabe: true },
  ] },
  { titel: 'Kommunikation', rechte: [
    { id: 'b2c', label: 'Patientenpost', text: 'E-Mails an Patienten' },
    { id: 'b2b', label: 'Zuweiser', text: 'Kontakte zu Ärzten und Partnern' },
    { id: 'feedback', label: 'Feedback & Support', text: 'Fragen und Rückmeldung an Praxura' },
  ] },
]);

/** Flache Liste in Anzeigereihenfolge. @type {readonly Recht[]} */
export const RBAC_MODULES = Object.freeze(RECHTE_GRUPPEN.flatMap((g) => [...g.rechte]));

/** @type {Map<string, Recht>} */
const NACH_ID = new Map(RBAC_MODULES.map((m) => [m.id, m]));

/** Folgt ohne eigene Zeile einem Hauptrecht bzw. ist offen — gespeichert wird nur „aus“. @param {Recht | undefined} m */
const nurAusZaehlt = (m) => !!(m?.unter || m?.standardAn);

/**
 * Hat die Person das Recht? Einzige Auswertung der Unterrechte.
 * @param {Record<string, boolean> | null | undefined} rechte  Modul → Zugriff (Antwort von get_my_permissions)
 * @param {string} id
 * @returns {boolean}
 */
export function hatRecht(rechte, id) {
  if (!rechte) return false;
  const m = NACH_ID.get(id);
  if (!nurAusZaehlt(m)) return rechte[id] === true;
  if (m?.unter && !hatRecht(rechte, m.unter)) return false;
  return rechte[id] !== false;
}

/**
 * Reiter der Patientenakte, die ein fehlendes Recht ausblendet. Bei Unterrechten nur das ausdrückliche „aus“:
 * Wer nie angepasst wurde, sieht sie unverändert.
 * @param {Record<string, boolean> | null | undefined} rechte
 * @returns {string[]}
 */
export function gesperrteAkteReiter(rechte) {
  const gesperrt = ['rechnungen', 'fussbefund'].filter((id) => rechte?.[id] === false);
  // Behandlungsdokumentation: Ohne Recht „Notizen“ liefert die Datenbank nichts (0190); ein leerer Reiter wäre irreführend.
  return rechte && !hatRecht(rechte, 'notes') ? [...gesperrt, 'notes'] : gesperrt;
}

/** Vorgabe der Gruppe für die Checkbox. @param {Recht} m @param {Record<string, boolean>} groupAccess */
function gruppenStandard(m, groupAccess) {
  if (m.einzelfreigabe) return false;
  return nurAusZaehlt(m) ? groupAccess[m.id] !== false : groupAccess[m.id] === true;
}

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c] || c));

/**
 * Formular des Rechte-Reiters: Gruppen mit Checkboxen, Unterrechte nennen ihr Hauptrecht.
 * Einzelfreigaben erben nie vom Gruppen-Standard; `ausfall_melden` erscheint erst, wenn der Server es
 * freigeschaltet meldet (ein bereits vergebenes Recht bleibt zum Entziehen sichtbar).
 * @param {Record<string, boolean>} [overrideMap]
 * @param {Record<string, boolean>} [groupAccess]
 * @param {{ ausfallFrei?: boolean }} [o]
 */
export function renderRbacModulZeilen(overrideMap = {}, groupAccess = {}, { ausfallFrei = false } = {}) {
  /** @param {Recht} m */
  const zeile = (m) => {
    const standard = gruppenStandard(m, groupAccess);
    const an = overrideMap[m.id] !== undefined ? !!overrideMap[m.id] : standard;
    const text = [m.unter ? `Gehört zu „${NACH_ID.get(m.unter)?.label}“` : '', m.text || ''].filter(Boolean).join(' · ');
    const weg = istErgo() && ['anatomiekarten', 'fussbefund'].includes(m.id);   // nur ausblenden, der gespeicherte Wert bleibt
    return `<label class="perm-item"${weg ? ' style="display:none"' : ''}>
      <input type="checkbox" data-perm="${esc(m.id)}" ${an ? 'checked' : ''} data-standard="${standard ? '1' : '0'}"${m.unter ? ` data-unter="${esc(m.unter)}"` : ''} />
      <span class="perm-item-text"><span>${esc(m.label)}</span>${text ? `<small>${esc(text)}</small>` : ''}</span>
      <span class="perm-item-override" ${an === standard ? 'hidden' : ''}>Angepasst</span>
    </label>`;
  };
  const gruppen = RECHTE_GRUPPEN.map((g) => {
    const zeilen = g.rechte.filter((m) => m.id !== 'ausfall_melden' || ausfallFrei || overrideMap[m.id] === true);
    return `<fieldset class="perm-gruppe"><legend>${esc(g.titel)}</legend>${zeilen.map(zeile).join('')}</fieldset>`;
  }).join('');
  return `<div class="perm-werkzeuge">
      <button type="button" class="btn-ghost btn-sm" data-perm-alle="an">Alle auswählen</button>
      <button type="button" class="btn-ghost btn-sm" data-perm-alle="aus">Alle abwählen</button>
      <button type="button" class="btn-ghost btn-sm" data-perm-alle="standard">Auf Gruppe zurücksetzen</button>
    </div>${gruppen}`;
}

/** Kennzeichen und gesperrte Unterrechte an den Stand der Checkboxen angleichen. @param {ParentNode} grid */
function abgleichen(grid) {
  const felder = /** @type {HTMLInputElement[]} */ ([...grid.querySelectorAll('input[data-perm]')]);
  const nachId = new Map(felder.map((f) => [f.dataset.perm, f]));
  for (const f of felder) {
    const haupt = f.dataset.unter ? nachId.get(f.dataset.unter) : null;
    // Haken bleibt stehen: wird das Hauptrecht wieder vergeben, gilt die frühere Wahl.
    f.disabled = !!haupt && !haupt.checked;
    const zeile = f.closest('.perm-item');
    zeile?.classList.toggle('perm-item--gesperrt', f.disabled);
    const marke = /** @type {HTMLElement | null} */ (zeile?.querySelector('.perm-item-override') || null);
    if (marke) marke.hidden = f.checked === (f.dataset.standard === '1');
  }
}

const verdrahtet = new WeakSet();

/**
 * Formular einsetzen und bedienbar machen.
 * @param {HTMLElement} grid
 * @param {Record<string, boolean>} overrideMap
 * @param {Record<string, boolean>} groupAccess
 * @param {{ ausfallFrei?: boolean }} [o]
 */
export function zeigeRechteFormular(grid, overrideMap, groupAccess, o = {}) {
  grid.innerHTML = renderRbacModulZeilen(overrideMap, groupAccess, o);
  abgleichen(grid);
  if (verdrahtet.has(grid)) return;
  verdrahtet.add(grid);
  grid.addEventListener('change', () => abgleichen(grid));
  grid.addEventListener('click', (e) => {
    const knopf = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-perm-alle]'));
    if (!knopf) return;
    const art = knopf.dataset.permAlle;
    for (const f of /** @type {NodeListOf<HTMLInputElement>} */ (grid.querySelectorAll('input[data-perm]'))) {
      // Eine Einzelfreigabe wird bewusst einzeln vergeben, nie über „Alle auswählen“.
      if (art === 'an' && NACH_ID.get(f.dataset.perm || '')?.einzelfreigabe) continue;
      f.checked = art === 'standard' ? f.dataset.standard === '1' : art === 'an';
    }
    abgleichen(grid);
  });
}

/**
 * Zu speichernde `employee_scope_overrides`-Zeilen: nur Abweichungen vom Gruppen-Standard.
 * `ausfall_melden` (einzelfreigabe) wird immer ausdrücklich gespeichert und hängt nie an der Gruppe.
 *
 * @param {object} p
 * @param {Record<string, boolean>} p.checkedMap  moduleId -> checkbox checked
 * @param {Record<string, boolean>} [p.groupAccess]
 * @param {string} p.employeeId
 * @param {string} p.businessId
 * @returns {Array<{ employee_id: string, business_id: string, module: string, has_access: boolean }>}
 */
export function berechneScopeOverrides({ checkedMap, groupAccess = {}, employeeId, businessId }) {
  const overrides = [];
  for (const m of RBAC_MODULES) {
    // Nicht angezeigtes Unterrecht (alte Ansicht im Speicher) nicht versehentlich sperren.
    if (nurAusZaehlt(m) && checkedMap[m.id] === undefined) continue;
    const an = !!checkedMap[m.id];
    if (an !== gruppenStandard(m, groupAccess)) {
      overrides.push({ employee_id: employeeId, business_id: businessId, module: m.id, has_access: an });
    }
  }
  return overrides;
}
