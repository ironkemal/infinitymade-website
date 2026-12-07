/**
 * ehemalige-mitarbeiter.js — Urlaubs- und Anstellungsdaten entfernter Mitarbeiter löschen (Physio-Pilot M5).
 *
 * Beim Entfernen bleiben mitarbeiter_anstellung und time_offs stehen, weil der Inhaber beim Austritt den
 * Resturlaub abgelten muss (§ 7 Abs. 4 BUrlG). Löschfrist: 31.12. des dritten Kalenderjahres nach dem
 * Austrittsjahr (§§ 195, 199 BGB; legal-de 01.11.2026). Kein Cron (onprem): der Inhaber löscht hier selbst,
 * früher ist erlaubt. Austrittsdatum setzt POST /team/mitarbeiter/:id/entfernen (mitarbeiter_anstellung.austritt_am, 0098).
 * Profile und Auth-Konten bleiben (GoBD, Sperrmodell) — gelöscht werden nur diese zwei Tabellen.
 */

import { mitarbeiterReaktivieren, zeigeEinrichtungscode } from './mitarbeiter-zugang.js?v=20261207sz1';

const DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;

function escapeHtml(/** @type {any} */ s) {
  return String(s ?? '').replace(/[&<>"']/g, c => /** @type {string} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

/**
 * 31.12. des dritten Kalenderjahres nach dem Austrittsjahr; ohne gültiges Datum null.
 * @param {string | null | undefined} austrittAm
 * @returns {string | null}
 */
export function loeschbarAb(austrittAm) {
  if (typeof austrittAm !== 'string' || !DATUM_RE.test(austrittAm.slice(0, 10))) return null;
  return `${Number(austrittAm.slice(0, 4)) + 3}-12-31`;
}

const datumDe = (/** @type {string | null | undefined} */ tag) => (tag ? new Date(`${tag}T12:00:00Z`).toLocaleDateString('de-DE', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

/**
 * @typedef {{ id: string, name: string, austritt: string | null, loeschbar: string | null, faellig: boolean, abwesenheiten: number, anstellung: boolean }} EhemaligerEintrag
 */

/**
 * Nur Ehemalige mit Daten zum Löschen; sortiert: fällige zuerst, dann nach Austritt.
 * @param {Array<Record<string, any>> | null | undefined} profile
 * @param {Array<Record<string, any>> | null | undefined} anstellungen
 * @param {Array<Record<string, any>> | null | undefined} abwesenheiten
 * @param {string} heute
 * @returns {EhemaligerEintrag[]}
 */
export function ehemaligeListe(profile, anstellungen, abwesenheiten, heute) {
  const anst = new Map((anstellungen || []).map(a => [a.employee_id, a]));
  const zahl = new Map();
  for (const t of abwesenheiten || []) zahl.set(t.employee_id, (zahl.get(t.employee_id) || 0) + 1);
  return (profile || []).map((p) => {
    const a = anst.get(p.id);
    const austritt = a?.austritt_am ? String(a.austritt_am).slice(0, 10) : null;
    const loeschbar = loeschbarAb(austritt);
    return {
      id: p.id,
      name: p.business_name || p.email?.split('@')[0] || 'Ehemaliger Mitarbeiter',
      austritt, loeschbar,
      faellig: !!(loeschbar && heute > loeschbar),
      abwesenheiten: zahl.get(p.id) || 0,
      anstellung: !!a,
    };
  }).filter(e => e.anstellung || e.abwesenheiten)
    .sort((x, y) => Number(y.faellig) - Number(x.faellig) || String(x.austritt || '').localeCompare(String(y.austritt || '')));
}

/**
 * @param {EhemaligerEintrag[]} liste
 * @returns {string}
 */
export function ehemaligeHtml(liste) {
  if (!liste.length) return '';
  const zeilen = liste.map(e => `
    <li class="${e.faellig ? 'ehem-faellig' : ''}">
      <span class="ehem-name">${escapeHtml(e.name)}</span>
      <span>${e.austritt ? `Austritt ${escapeHtml(datumDe(e.austritt))}` : 'Austritt unbekannt'}</span>
      <span>${e.loeschbar ? `${e.faellig ? 'Löschfrist abgelaufen seit' : 'löschbar ab'} ${escapeHtml(datumDe(e.loeschbar))}` : 'Frist: Austrittsdatum fehlt'}</span>
      <span>${e.abwesenheiten} Abwesenheit${e.abwesenheiten === 1 ? '' : 'en'}${e.anstellung ? ', Anstellung' : ''}</span>
      <button type="button" class="btn-ghost-sm ehem-reaktivieren" data-emp="${escapeHtml(e.id)}">Reaktivieren</button>
      <button type="button" class="btn-ghost-sm ehem-loeschen" data-emp="${escapeHtml(e.id)}">Daten löschen</button>
    </li>`).join('');
  return `<section class="card ehemalige">
  <h4>Ehemalige Mitarbeiter</h4>
  <p class="form-hint">Urlaubs- und Anstellungsdaten bleiben nach dem Entfernen für die Resturlaub-Abgeltung erhalten.
    Empfohlene Löschung: 31.12. des dritten Jahres nach dem Austritt. Früheres Löschen ist möglich, wenn nichts mehr offen ist.</p>
  <ul>${zeilen}</ul>
</section>`;
}

/**
 * Hinweis nach dem Reaktivieren: der Einsatzplan wurde beim Austritt gelöscht (Konsey 07.12.2026, Option 1).
 * Nur bei Personen mit mehreren Standorten (Server meldet einsatzplan_pruefen), sonst gibt es keinen Plan.
 * @param {{ einsatzplan_pruefen?: boolean } | null | undefined} antwort
 * @param {string} name
 * @returns {string | null}
 */
export function reaktivierenHinweis(antwort, name) {
  if (!antwort || antwort.einsatzplan_pruefen !== true) return null;
  return `Bitte den Einsatzplan von ${name} prüfen: Er wurde beim Austritt gelöscht. Bis dahin ist die Person an allen zugeordneten Standorten buchbar.`;
}

/**
 * @param {HTMLElement} host
 * @param {any} [deps] supabase, ownerId, showToast, showConfirmModal, heute (für Tests)
 */
export async function mountEhemalige(host, deps = {}) {
  if (!host) return;
  const { supabase, ownerId, showToast = () => {}, showConfirmModal } = deps;
  const heute = deps.heute || new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const { data: profile, error } = await supabase.from('profiles').select('id,business_name,email')
    .eq('owner_id', ownerId).eq('role', 'employee').eq('is_active', false);
  if (error || !profile?.length) { host.innerHTML = ''; return; }
  const ids = profile.map((/** @type {any} */ p) => p.id);
  const [anst, abw] = await Promise.all([
    supabase.from('mitarbeiter_anstellung').select('employee_id,austritt_am').eq('owner_id', ownerId).in('employee_id', ids),
    supabase.from('time_offs').select('employee_id').in('employee_id', ids),
  ]);
  if (anst.error || abw.error) { host.innerHTML = ''; return; }
  const liste = ehemaligeListe(profile, anst.data, abw.data, heute);
  host.innerHTML = ehemaligeHtml(liste);
  host.querySelectorAll('.ehem-reaktivieren').forEach(element => {
    const knopf = /** @type {HTMLButtonElement} */ (element);
    knopf.addEventListener('click', async () => {
      const e = liste.find(x => x.id === knopf.dataset.emp);
      if (!e) return;
      const ok = showConfirmModal ? await showConfirmModal({
        title: 'Mitarbeiter reaktivieren?',
        message: `${e.name} bekommt wieder Zugang und einen neuen Einrichtungscode. Bei Behandler:innen zählt das Konto wieder für das Lizenzpaket. Der Einsatzplan (Standort je Wochentag) wurde beim Austritt gelöscht und muss danach neu gepflegt werden.`,
        confirmText: 'Reaktivieren', cancelText: 'Abbrechen',
      }) : false;
      if (!ok) return;
      knopf.disabled = true;
      try {
        const token = (await supabase.auth.getSession()).data.session?.access_token;
        const r = await mitarbeiterReaktivieren(e.id, { token });
        await zeigeEinrichtungscode(r.einrichtungscode, r.gueltig_bis, e.name);
        const hinweis = reaktivierenHinweis(r, e.name);
        if (hinweis) showToast(hinweis, 'warning');
        await mountEhemalige(host, deps);
      } catch (err) {
        showToast('Fehler: ' + (err instanceof Error ? err.message : String(err)), 'error');
        knopf.disabled = false;
      }
    });
  });
  host.querySelectorAll('.ehem-loeschen').forEach(element => {
    const knopf = /** @type {HTMLButtonElement} */ (element);
    knopf.addEventListener('click', async () => {
      const e = liste.find(x => x.id === knopf.dataset.emp);
      if (!e) return;
      const vorzeitig = e.loeschbar && heute <= e.loeschbar;
      const ok = showConfirmModal ? await showConfirmModal({
        title: 'Daten endgültig löschen?',
        message: `Abwesenheiten und Anstellung von ${e.name} werden gelöscht. Das lässt sich nicht rückgängig machen.${vorzeitig ? ' Die empfohlene Frist läuft noch – nur löschen, wenn Resturlaub abgerechnet ist.' : ''}`,
        confirmText: 'Endgültig löschen', cancelText: 'Abbrechen', variant: 'danger',
      }) : false;
      if (!ok) return;
      knopf.disabled = true;
      const t = await supabase.from('time_offs').delete().eq('employee_id', e.id);
      if (t.error) { showToast('Abwesenheiten konnten nicht gelöscht werden.', 'error'); knopf.disabled = false; return; }
      const a = await supabase.from('mitarbeiter_anstellung').delete().eq('owner_id', ownerId).eq('employee_id', e.id);
      if (a.error) { showToast('Anstellung konnte nicht gelöscht werden.', 'error'); knopf.disabled = false; return; }
      showToast('Daten gelöscht ✓');
      await mountEhemalige(host, deps);
    });
  });
}
