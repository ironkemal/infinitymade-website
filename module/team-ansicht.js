/**
 * team-ansicht.js — kleine Regeln der Teamseite: Anzeigename, Bedienbarkeit der Karten,
 * Ladezustand der Detailreiter, Nur-Lesen bei Kolleg:innen (09.12.2026).
 */

/**
 * Ein Name für Liste, Detail, Avatar und Dialoge. Bei der Inhaber:in ist `business_name`
 * der Praxisname, deshalb zählt dort die Person.
 * @param {{ role?: string, owner_first_name?: string|null, owner_last_name?: string|null, business_name?: string|null, email?: string|null } | null | undefined} m
 */
export function anzeigeName(m) {
  const person = [m?.owner_first_name, m?.owner_last_name].filter(Boolean).join(' ');
  return (m?.role === 'owner' && person) || m?.business_name || person || m?.email?.split('@')[0] || '—';
}

/** Bereiche der Karte, deren Klicks nicht die Person öffnen. */
export const KARTE_EIGENE_BEDIENUNG = '.emp-link-row, .emp-aktionen, .emp-urlaub-body, .emp-anw';

/**
 * Karte öffnet per Klick; der Name ist zusätzlich ein echter Tastaturziel.
 * @param {Element} liste @param {(empId: string) => void} oeffne
 */
export function verdrahteTeamKarten(liste, oeffne) {
  liste.querySelectorAll('.emp-card').forEach((node) => {
    const karte = /** @type {HTMLElement} */ (node);
    const id = karte.dataset.empId || '';
    karte.addEventListener('click', (e) => {
      if (/** @type {Element} */ (e.target).closest(KARTE_EIGENE_BEDIENUNG)) return;
      oeffne(id);
    });
    const ident = /** @type {HTMLElement | null} */ (karte.querySelector('.emp-ident'));
    ident?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      oeffne(id);
    });
  });
}

/**
 * Vor dem Laden eines Reiters: Inhalt der vorher geöffneten Person weg, Speichern gesperrt.
 * @param {HTMLElement | null} liste Container, dessen Inhalt neu aufgebaut wird
 * @param {HTMLButtonElement | null} [speichern]
 */
export function reiterLaedt(liste, speichern) {
  if (liste) liste.innerHTML = '<p class="form-hint" role="status">Wird geladen …</p>';
  if (speichern) { speichern.disabled = true; speichern.onclick = null; }
}

/**
 * Mitarbeitende sehen bei Kolleg:innen Verfügbarkeit, Leistungen und Zertifikate, ändern aber nichts.
 * @param {Element} reiter @param {boolean} darfAendern
 */
export function setzeNurLesen(reiter, darfAendern) {
  reiter.querySelectorAll('input, select, button').forEach((el) => { /** @type {HTMLInputElement} */ (el).disabled = !darfAendern; });
  reiter.querySelectorAll('button').forEach((b) => { b.hidden = !darfAendern; });
  reiter.querySelector('.emp-nur-lesen')?.remove();
  if (!darfAendern) reiter.insertAdjacentHTML('afterbegin', '<p class="form-hint emp-nur-lesen">Nur zur Ansicht. Änderungen nimmt die Praxisleitung vor.</p>');
}

/**
 * Prüft die sieben Tage vor dem Speichern.
 * @param {Array<{ day_of_week: number, start_time: string, end_time: string, is_active: boolean }>} tage
 * @param {string[]} namen Wochentage, Index = day_of_week
 * @returns {string | null} Meldung oder null
 */
export function pruefeArbeitszeiten(tage, namen) {
  for (const t of tage) {
    if (!t.is_active) continue;
    const von = t.start_time.slice(0, 5);
    const bis = t.end_time.slice(0, 5);
    if (!/^\d\d:\d\d$/.test(von) || !/^\d\d:\d\d$/.test(bis)) return `${namen[t.day_of_week]}: Beginn und Ende eintragen.`;
    if (von >= bis) return `${namen[t.day_of_week]}: Das Ende muss nach dem Beginn liegen.`;
  }
  return null;
}
