/**
 * abwesenheit-team.js — Abwesenheit in der Teamliste und im Reiter „Urlaub“.
 *
 * Inhaber: sehen, eintragen, löschen. Mitarbeiter: nur die eigenen Einträge, nur lesend.
 * Bei Kollegen entfällt der Bereich ganz — Art der Abwesenheit und Saldo sind vertraulich.
 */
import { darfAbwesenheitSehen, darfAbwesenheitVerwalten, ABWESENHEIT_NUR_LEITUNG } from './abwesenheit.js?v=20261129ab1';

const HINWEIS = `<p class="form-hint emp-urlaub-hinweis">${ABWESENHEIT_NUR_LEITUNG}</p>`;

/** Aufklapp-Knopf der Teamkarte. @param {string} empId */
export function abwesenheitKnopfHtml(empId) {
  if (!darfAbwesenheitSehen(empId)) return '';
  return `<button type="button" class="btn-ghost btn-sm emp-urlaub-toggle" data-emp-id="${empId}" aria-expanded="false"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg><span>Abwesenheit</span><span class="emp-urlaub-chevron" aria-hidden="true">›</span></button>`;
}

/** Aufklappbarer Bereich der Teamkarte. @param {string} empId */
export function abwesenheitBereichHtml(empId) {
  if (!darfAbwesenheitSehen(empId)) return '';
  const formular = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
          <input type="date" class="form-input emp-urlaub-from" style="flex:1;font-size:12px;" />
          <input type="date" class="form-input emp-urlaub-to" style="flex:1;font-size:12px;" />
          <select class="form-select emp-urlaub-type" style="flex:1;font-size:12px;">
            <option value="urlaub">Urlaub</option>
            <option value="krank">Krank</option>
            <option value="frei">Frei</option>
            <option value="elternzeit">Elternzeit</option>
          </select>
        </div>
        <button class="btn-primary emp-urlaub-save" data-emp-id="${empId}" style="width:100%;font-size:12px;padding:6px;">Eintragen</button>`;
  return `<div class="emp-urlaub-body" data-emp-id="${empId}" hidden style="padding:0 14px 14px;border-top:1px solid var(--border);">
        <div class="emp-urlaub-kpi" style="display:flex;gap:8px;margin:10px 0;flex-wrap:wrap;"></div>
        ${darfAbwesenheitVerwalten() ? formular : HINWEIS}
        <div class="emp-urlaub-list" data-emp-id="${empId}" style="margin-top:10px;"></div>
      </div>`;
}

/**
 * Vor jedem Öffnen einer Person: Reiter zurücksetzen, alte Angaben entfernen, Rechte anwenden.
 * Ohne das Zurücksetzen blieben Einträge der zuletzt geöffneten Person im Reiter stehen.
 * @param {any} detail Detailansicht (#teamDetailView)
 * @param {string} empId
 */
export function bereiteUrlaubReiterVor(detail, empId) {
  detail.querySelectorAll('.tab-btn, .tab-content').forEach((/** @type {any} */ el) => el.classList.remove('active'));
  const knopf = detail.querySelector('.tab-btn[data-tab="urlaub"]');
  if (knopf) knopf.hidden = !darfAbwesenheitSehen(empId);
  const reiter = detail.querySelector('#tab-urlaub');
  if (!reiter) return;
  reiter.querySelectorAll('.emp-urlaub-kpi, .emp-urlaub-list').forEach((/** @type {any} */ el) => { el.innerHTML = ''; });
  reiter.querySelectorAll('.emp-anstellung, .emp-urlaub-hinweis').forEach((/** @type {any} */ el) => el.remove());
  const verwalten = darfAbwesenheitVerwalten();
  const formular = reiter.querySelector('.emp-urlaub-from')?.parentElement;
  // Die Zeile hat ein Inline-display:flex; die globale [hidden]-Regel ist !important und gewinnt.
  if (formular) formular.hidden = !verwalten;
  const speichern = reiter.querySelector('#empUrlaubSaveBtn');
  if (speichern) speichern.hidden = !verwalten;
  if (!verwalten) reiter.querySelector('.emp-urlaub-list')?.insertAdjacentHTML('beforebegin', HINWEIS);
}

/**
 * Löscht einen Eintrag. RLS lehnt ein Löschen still mit 0 Zeilen ab, deshalb wird die
 * Zeile zurückgelesen: Ohne gelöschte Zeile keine Erfolgsmeldung.
 * @param {{ supabase: any, id: string, showToast: (meldung: string, art?: string) => void }} deps
 * @returns {Promise<boolean>}
 */
export async function loescheAbwesenheit({ supabase, id, showToast }) {
  if (!darfAbwesenheitVerwalten()) { showToast(ABWESENHEIT_NUR_LEITUNG, 'error'); return false; }
  const { data, error } = await supabase.from('time_offs').delete().eq('id', id).select('id');
  if (error) { showToast('Fehler: ' + error.message, 'error'); return false; }
  if (!data?.length) { showToast('Eintrag wurde nicht gelöscht. Bitte Ansicht neu laden.', 'error'); return false; }
  return true;
}
