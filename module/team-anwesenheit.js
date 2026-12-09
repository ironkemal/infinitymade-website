/**
 * team-anwesenheit.js — Anwesenheit auf der Seite „Team“ (09.12.2026).
 *
 * Drei Stellen, eine Quelle (`attendance`):
 *   oben „Meine Anwesenheit“ (eigener Tag) · je Teamkarte der Tag der anderen (nur Inhaber:in)
 *   · Reiter „Anwesenheit“ im Detail (Verlauf einer Person).
 * Geschrieben wird ausschließlich über /api/attendance/check-in|check-out; fremde Personen
 * darf nur die Inhaber:in stempeln (der Server prüft das, siehe api-backend/lib/anwesenheit-ziel.js).
 */

import { heuteBerlin } from './anfrage-slots.js?v=20261206k1';
import { fehlertextAus } from './api-sitzung.js?v=20261118s1';

export { heuteBerlin };

const ZONE = 'Europe/Berlin';

const STATUS_TEXT = { present: 'Anwesend', late: 'Verspätet', incomplete: 'Unvollständig', absent: 'Abwesend' };

/** @param {any} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => /** @type {Record<string,string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** @param {string | null | undefined} iso */
export function uhrzeit(iso) {
  return iso ? new Intl.DateTimeFormat('de-DE', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '—';
}

/** @param {string | null | undefined} von @param {string | null | undefined} bis */
export function minutenZwischen(von, bis) {
  if (!von || !bis) return 0;
  return Math.max(0, Math.floor((Date.parse(bis) - Date.parse(von)) / 60000));
}

/** @param {number} minuten */
export function dauerText(minuten) {
  return `${Math.floor(minuten / 60)} Std. ${String(minuten % 60).padStart(2, '0')} Min.`;
}

/**
 * Rein: Was zeigt eine Zeile, und welcher Schritt ist als nächster möglich?
 * @param {{ check_in_at?: string|null, check_out_at?: string|null, status?: string } | null | undefined} eintrag
 * @returns {{ art: 'offen'|'anwesend'|'beendet', text: string, zeiten: string, aktion: 'check-in'|'check-out'|null }}
 */
export function tagesStatus(eintrag) {
  if (!eintrag) return { art: 'offen', text: 'Nicht gestartet', zeiten: '', aktion: 'check-in' };
  // Ein Tag ohne Beginn (z. B. als abwesend vermerkt): der Server lässt keinen zweiten Eintrag zu.
  if (!eintrag.check_in_at) return { art: 'offen', text: STATUS_TEXT[/** @type {'absent'} */ (eintrag.status)] || 'Kein Beginn', zeiten: '', aktion: null };
  if (eintrag.check_out_at) return { art: 'beendet', text: 'Beendet', zeiten: `${uhrzeit(eintrag.check_in_at)} – ${uhrzeit(eintrag.check_out_at)}`, aktion: null };
  return { art: 'anwesend', text: eintrag.status === 'late' ? 'Anwesend (verspätet)' : 'Anwesend', zeiten: `seit ${uhrzeit(eintrag.check_in_at)}`, aktion: 'check-out' };
}

/**
 * Rein: Statusmarke und Knopf einer Zeile. `bedienbar: false` zeigt nur den Status.
 * @param {{ eintrag: any, empId: string, name: string, bedienbar?: boolean }} p
 */
export function zeileHtml({ eintrag, empId, name, bedienbar = true }) {
  const s = tagesStatus(eintrag);
  const knopf = s.aktion && bedienbar
    ? `<button type="button" class="btn-sm ${s.aktion === 'check-in' ? 'btn-primary' : 'btn-ghost'} anw-knopf" data-aktion="${s.aktion}" data-emp-id="${esc(empId)}" data-emp-name="${esc(name)}" aria-label="${s.aktion === 'check-in' ? 'Arbeitsbeginn' : 'Arbeitsende'} für ${esc(name)}">${s.aktion === 'check-in' ? 'Start' : 'Ende'}</button>`
    : '';
  return `<span class="anw-marke anw-marke--${s.art}">${s.text}</span><span class="anw-zeiten">${s.zeiten}</span>${knopf}`;
}

/** @type {any} */
let deps = null;

/** @param {any} d { supabase, apiBase, getToken, getOwnerId, getUserId, istInhaber, getBusinessId, showToast, bestaetigen } */
export function initTeamAnwesenheit(d) { deps = d; }

/** @param {string} pfad @param {RequestInit} [init] */
async function api(pfad, init = {}) {
  const res = await fetch(`${deps.apiBase}${pfad}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await deps.getToken()}` } });
  const daten = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(fehlertextAus(res.status, daten, 'Anwesenheit ist gerade nicht erreichbar.'));
  return daten;
}

let stand = 0;

/** Füllt die Leiste oben und die Statusfelder der Teamkarten. */
export async function zeigeAnwesenheit() {
  if (!deps) return;
  const lauf = ++stand;
  const oben = document.getElementById('anwSelbst');
  const karten = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#employeeList .emp-anw')]);
  const ich = deps.getUserId();
  if (oben && !oben.dataset.geladen) oben.innerHTML = rahmen('<span class="anw-zeiten" role="status">Anwesenheit wird geladen …</span>');
  karten.forEach((k) => { k.innerHTML = '<span class="anw-zeiten" role="status">Anwesenheit wird geladen …</span>'; });

  const [selbst, team] = await Promise.allSettled([
    api('/attendance/today'),
    karten.length
      ? deps.supabase.from('attendance').select('employee_id, check_in_at, check_out_at, status').eq('owner_id', deps.getOwnerId()).eq('date', heuteBerlin())
      : Promise.resolve({ data: [] }),
  ]);
  if (lauf !== stand) return;

  if (oben) {
    oben.dataset.geladen = '1';
    oben.innerHTML = rahmen(selbst.status === 'fulfilled'
      ? zeileHtml({ eintrag: selbst.value.record, empId: ich, name: 'mich' })
      : '<span class="anw-zeiten" role="alert">Anwesenheit ist gerade nicht verfügbar.</span>');
    verdrahte(oben);
  }

  const antwort = team.status === 'fulfilled' ? /** @type {any} */ (team.value) : { error: true };
  const nachPerson = new Map((antwort.data || []).map((/** @type {any} */ r) => [r.employee_id, r]));
  // Nur wenn der Server employee_id kennt; ein älterer würde sonst die Inhaber:in selbst stempeln.
  const fremdErlaubt = selbst.status === 'fulfilled' && selbst.value?.fremd_stempeln === true;
  for (const karte of karten) {
    const empId = karte.dataset.empId || '';
    // Ladefehler ist nicht „nicht gestartet“: dann keinen Knopf anbieten.
    karte.innerHTML = antwort.error
      ? '<span class="anw-zeiten" role="alert">Anwesenheit ist gerade nicht verfügbar.</span>'
      : zeileHtml({ eintrag: nachPerson.get(empId), empId, name: karte.dataset.empName || 'diese Person', bedienbar: fremdErlaubt });
    verdrahte(karte);
  }
}

/** @param {string} inhalt */
function rahmen(inhalt) {
  return `<h3 class="anw-titel">Meine Anwesenheit heute</h3>${inhalt}<a href="/attendance.html" class="anw-link">Ein- und auschecken</a>`;
}

/** @param {HTMLElement} wurzel */
function verdrahte(wurzel) {
  wurzel.querySelectorAll('.anw-knopf').forEach((node) => {
    const knopf = /** @type {HTMLButtonElement} */ (node);
    knopf.addEventListener('click', async (ereignis) => {
      ereignis.stopPropagation();
      const { aktion, empId, empName } = knopf.dataset;
      const fremd = empId !== deps.getUserId();
      const beginn = aktion === 'check-in';
      // Rückfrage, wo ein Fehlklick nicht zurückzunehmen ist: Arbeitsende, und jeder Eintrag für andere.
      if (!beginn || fremd) {
        const ok = await deps.bestaetigen({
          title: beginn ? 'Arbeitsbeginn eintragen' : 'Arbeitsende eintragen',
          message: `${beginn ? 'Arbeitsbeginn' : 'Arbeitsende'} ${fremd ? `für ${empName} ` : ''}jetzt (${uhrzeit(new Date().toISOString())} Uhr) speichern? Der Eintrag lässt sich hier nicht mehr ändern.`,
          confirmText: 'Speichern',
        });
        if (!ok) return;
      }
      knopf.disabled = true;
      try {
        await api(`/attendance/${aktion}`, {
          method: 'POST',
          body: JSON.stringify({ ...(beginn ? { business_id: deps.getBusinessId() } : {}), ...(fremd ? { employee_id: empId } : {}) }),
        });
        deps.showToast(beginn ? 'Arbeitsbeginn gespeichert ✓' : 'Arbeitsende gespeichert ✓');
      } catch (e) {
        deps.showToast(e instanceof Error ? e.message : String(e), 'error');
      }
      await zeigeAnwesenheit();
    });
  });
}

/**
 * Verlauf einer Person im Detailreiter.
 * @param {string} empId @param {HTMLElement | null} host
 */
export function zeigeAnwesenheitsVerlauf(empId, host) {
  if (!deps || !host) return;
  const heute = heuteBerlin();
  host.dataset.empId = empId;
  host.innerHTML = `
    <div class="anw-filter">
      <label>Von <input type="date" class="form-input anw-von" value="${heute.slice(0, 8)}01"></label>
      <label>Bis <input type="date" class="form-input anw-bis" value="${heute}"></label>
    </div>
    <div class="anw-verlauf" role="status" aria-live="polite"></div>`;
  const von = /** @type {HTMLInputElement} */ (host.querySelector('.anw-von'));
  const bis = /** @type {HTMLInputElement} */ (host.querySelector('.anw-bis'));
  const ziel = /** @type {HTMLElement} */ (host.querySelector('.anw-verlauf'));
  let lauf = 0;
  const laden = async () => {
    const eigener = ++lauf;
    if (!von.value || !bis.value || von.value > bis.value) { ziel.textContent = 'Bitte einen gültigen Zeitraum wählen.'; return; }
    ziel.textContent = 'Anwesenheit wird geladen …';
    // RLS: Inhaber:in liest das Team (owner_read_team), Mitarbeitende nur sich selbst (employee_read_own).
    const { data, error } = await deps.supabase.from('attendance').select('date, check_in_at, check_out_at, status')
      .eq('employee_id', empId).gte('date', von.value).lte('date', bis.value).order('date', { ascending: false });
    if (eigener !== lauf || host.dataset.empId !== empId) return;
    if (error) { ziel.textContent = 'Anwesenheit konnte nicht geladen werden.'; return; }
    ziel.innerHTML = verlaufHtml(data || []);
  };
  von.addEventListener('change', laden);
  bis.addEventListener('change', laden);
  void laden();
}

/** Rein. @param {Array<{date:string, check_in_at?:string|null, check_out_at?:string|null, status:string}>} zeilen */
export function verlaufHtml(zeilen) {
  if (!zeilen.length) return '<p class="form-hint">Keine Einträge im gewählten Zeitraum.</p>';
  const summe = zeilen.reduce((n, z) => n + minutenZwischen(z.check_in_at, z.check_out_at), 0);
  const datum = (/** @type {string} */ d) => new Intl.DateTimeFormat('de-DE', { timeZone: ZONE, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${d}T12:00:00Z`));
  return `<p class="anw-summe">${zeilen.length} ${zeilen.length === 1 ? 'Eintrag' : 'Einträge'} · ${dauerText(summe)} (nur abgeschlossene Tage, ohne Pausenabzug)</p>
    <div class="anw-tabelle"><table><thead><tr><th>Datum</th><th>Beginn</th><th>Ende</th><th>Dauer</th><th>Status</th></tr></thead><tbody>${zeilen.map((z) => `<tr>
      <td>${datum(z.date)}</td><td>${uhrzeit(z.check_in_at)}</td><td>${uhrzeit(z.check_out_at)}</td>
      <td>${z.check_in_at && z.check_out_at ? dauerText(minutenZwischen(z.check_in_at, z.check_out_at)) : '—'}</td>
      <td>${STATUS_TEXT[/** @type {'present'} */ (z.status)] || esc(z.status)}</td></tr>`).join('')}</tbody></table></div>`;
}
