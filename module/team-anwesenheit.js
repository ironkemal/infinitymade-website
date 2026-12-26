/**
 * team-anwesenheit.js — Anwesenheit auf der Seite „Team“ (09.12.2026).
 *
 * Vier Stellen, eine Quelle (`attendance`):
 *   oben „Meine Anwesenheit“ (eigener Tag) · je Teamkarte der Tag der anderen (nur Inhaber:in)
 *   · Reiter „Anwesenheit“ im Detail (Verlauf einer Person, Korrektur durch die Inhaber:in)
 *   · „Anwesenheitsbericht Team“ unter der Liste (nur Inhaber:in, mit CSV).
 * Geschrieben wird ausschließlich über /api/attendance/check-in|check-out|korrektur; fremde Personen
 * darf nur die Inhaber:in stempeln (der Server prüft das, siehe api-backend/lib/anwesenheit-ziel.js).
 * Nach dem Auschecken geht „Weiter“: die Zeit dazwischen zählt als Pause (10.12.2026).
 */

import { heuteBerlin } from './anfrage-slots.js?v=20261223kd1';
import { fehlertextAus } from './api-sitzung.js?v=20261118s1';
import { anzeigeName } from './team-ansicht.js?v=20261209team1';
import { csvZelle, csvHerunterladen } from './fahrtenbuch-regeln.js?v=20261210team1';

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

/** Arbeitszeit eines Tages: Ende − Beginn − Pause. @param {{ check_in_at?: string|null, check_out_at?: string|null, pause_minuten?: number|null }} z */
export function nettoMinuten(z) {
  if (!z?.check_in_at || !z?.check_out_at) return 0;
  return Math.max(0, minutenZwischen(z.check_in_at, z.check_out_at) - (Number(z.pause_minuten) || 0));
}

/** @param {number|null|undefined} p */
const pauseText = (p) => (p && p > 0 ? ` · Pause ${p} Min.` : '');

/** @param {number} minuten */
export function dauerText(minuten) {
  return `${Math.floor(minuten / 60)} Std. ${String(minuten % 60).padStart(2, '0')} Min.`;
}

/**
 * Rein: Was zeigt eine Zeile, und welcher Schritt ist als nächster möglich?
 * Nach „Beendet“ geht „Weiter“ (gleicher Tag, die Zeit dazwischen wird Pause).
 * @param {{ check_in_at?: string|null, check_out_at?: string|null, status?: string, pause_minuten?: number|null } | null | undefined} eintrag
 * @returns {{ art: 'offen'|'anwesend'|'beendet', text: string, zeiten: string, aktion: 'check-in'|'check-out'|null }}
 */
export function tagesStatus(eintrag) {
  if (!eintrag) return { art: 'offen', text: 'Nicht gestartet', zeiten: '', aktion: 'check-in' };
  // Ein Tag ohne Beginn (z. B. als abwesend vermerkt): der Server lässt keinen zweiten Eintrag zu.
  if (!eintrag.check_in_at) return { art: 'offen', text: STATUS_TEXT[/** @type {'absent'} */ (eintrag.status)] || 'Kein Beginn', zeiten: '', aktion: null };
  if (eintrag.check_out_at) return { art: 'beendet', text: 'Beendet', zeiten: `${uhrzeit(eintrag.check_in_at)} – ${uhrzeit(eintrag.check_out_at)}${pauseText(eintrag.pause_minuten)}`, aktion: 'check-in' };
  return { art: 'anwesend', text: eintrag.status === 'late' ? 'Anwesend (verspätet)' : 'Anwesend', zeiten: `seit ${uhrzeit(eintrag.check_in_at)}${pauseText(eintrag.pause_minuten)}`, aktion: 'check-out' };
}

/**
 * Rein: Statusmarke und Knopf einer Zeile. `bedienbar: false` zeigt nur den Status.
 * @param {{ eintrag: any, empId: string, name: string, bedienbar?: boolean }} p
 */
export function zeileHtml({ eintrag, empId, name, bedienbar = true }) {
  const s = tagesStatus(eintrag);
  const weiter = s.art === 'beendet';
  const was = s.aktion === 'check-out' ? 'Arbeitsende' : weiter ? 'Weiterarbeiten' : 'Arbeitsbeginn';
  const knopf = s.aktion && bedienbar
    ? `<button type="button" class="btn-sm ${s.aktion === 'check-in' && !weiter ? 'btn-primary' : 'btn-ghost'} anw-knopf" data-aktion="${s.aktion}"${weiter ? ' data-weiter="1"' : ''} data-emp-id="${esc(empId)}" data-emp-name="${esc(name)}" aria-label="${was} für ${esc(name)}">${s.aktion === 'check-out' ? 'Ende' : weiter ? 'Weiter' : 'Start'}</button>`
    : '';
  return `<span class="anw-marke anw-marke--${s.art}">${s.text}</span><span class="anw-zeiten">${s.zeiten}</span>${knopf}`;
}

/** @type {any} */
let deps = null;

/** @param {any} d { supabase, apiBase, getToken, getOwnerId, getUserId, istInhaber, getBusinessId, getStandort?: () => ({ name, anzahl }), showToast, bestaetigen, dialog } */
export function initTeamAnwesenheit(d) { deps = d; }

/** @param {string} pfad @param {RequestInit} [init] */
async function api(pfad, init = {}) {
  const res = await fetch(`${deps.apiBase}${pfad}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await deps.getToken()}` } });
  const daten = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(fehlertextAus(res.status, daten, 'Anwesenheit ist gerade nicht erreichbar.'));
  return daten;
}

let stand = 0;
/** Lädt den Teambericht neu, falls er schon geladen war (nach Stempeln/Korrektur). @type {null | (() => void)} */
let berichtNeu = null;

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
      ? deps.supabase.from('attendance').select('employee_id, check_in_at, check_out_at, status, pause_minuten').eq('owner_id', deps.getOwnerId()).eq('date', heuteBerlin())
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
  if (deps.istInhaber?.()) berichtEinrichten();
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
      const { aktion, empId, empName, weiter } = knopf.dataset;
      const fremd = empId !== deps.getUserId();
      const beginn = aktion === 'check-in';
      const was = !beginn ? 'Arbeitsende' : weiter ? 'Weiterarbeiten' : 'Arbeitsbeginn';
      // Rückfrage, wo ein Fehlklick nicht zurückzunehmen ist: Arbeitsende, und jeder Eintrag für andere.
      if (!beginn || fremd) {
        const ok = await deps.bestaetigen({
          title: `${was} eintragen`,
          message: `${was} ${fremd ? `für ${empName} ` : ''}jetzt (${uhrzeit(new Date().toISOString())} Uhr) speichern?${weiter ? ' Die Zeit seit dem Arbeitsende zählt als Pause.' : ''} Korrigieren kann danach nur die Praxisleitung.`,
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
        deps.showToast(`${was} gespeichert ✓`);
        berichtNeu?.();
      } catch (e) {
        deps.showToast(e instanceof Error ? e.message : String(e), 'error');
      }
      await zeigeAnwesenheit();
    });
  });
}

/** @param {string} d */
const datumText = (d) => new Intl.DateTimeFormat('de-DE', { timeZone: ZONE, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${d}T12:00:00Z`));

/**
 * Verlauf einer Person im Detailreiter. Die Inhaber:in kann jeden Tag korrigieren oder nachtragen.
 * @param {string} empId @param {HTMLElement | null} host
 */
export function zeigeAnwesenheitsVerlauf(empId, host) {
  if (!deps || !host) return;
  const heute = heuteBerlin();
  const korrigierbar = !!deps.istInhaber?.();
  host.dataset.empId = empId;
  host.innerHTML = `
    <div class="anw-filter">
      <label>Von <input type="date" class="form-input anw-von" value="${heute.slice(0, 8)}01"></label>
      <label>Bis <input type="date" class="form-input anw-bis" value="${heute}"></label>
      ${korrigierbar ? '<button type="button" class="btn-sm btn-ghost anw-nachtragen">Tag nachtragen</button>' : ''}
    </div>
    <div class="anw-verlauf" role="status" aria-live="polite"></div>`;
  const von = /** @type {HTMLInputElement} */ (host.querySelector('.anw-von'));
  const bis = /** @type {HTMLInputElement} */ (host.querySelector('.anw-bis'));
  const ziel = /** @type {HTMLElement} */ (host.querySelector('.anw-verlauf'));
  /** @type {any[]} */
  let zeilen = [];
  let lauf = 0;
  const laden = async () => {
    const eigener = ++lauf;
    if (!von.value || !bis.value || von.value > bis.value) { ziel.textContent = 'Bitte einen gültigen Zeitraum wählen.'; return; }
    ziel.textContent = 'Anwesenheit wird geladen …';
    // RLS: Inhaber:in liest das Team (owner_read_team), Mitarbeitende nur sich selbst (employee_read_own).
    const { data, error } = await deps.supabase.from('attendance').select('date, check_in_at, check_out_at, status, pause_minuten, note')
      .eq('employee_id', empId).gte('date', von.value).lte('date', bis.value).order('date', { ascending: false });
    if (eigener !== lauf || host.dataset.empId !== empId) return;
    if (error) { ziel.textContent = 'Anwesenheit konnte nicht geladen werden.'; return; }
    zeilen = data || [];
    ziel.innerHTML = verlaufHtml(zeilen, { korrigierbar });
  };
  const name = () => document.getElementById('empDetailName')?.textContent?.trim() || 'diese Person';
  // „Tag nachtragen“ auf einen Tag, den es schon gibt: vorhandenen Stand zeigen statt blind überschreiben.
  const finde = async (/** @type {string} */ datum) => {
    const geladen = zeilen.find((z) => z.date === datum);
    if (geladen) return geladen;
    const { data, error } = await deps.supabase.from('attendance').select('date, check_in_at, check_out_at, status, pause_minuten, note')
      .eq('employee_id', empId).eq('date', datum).maybeSingle();
    if (error) throw error;
    return data || null;
  };
  ziel.addEventListener('click', (e) => {
    const knopf = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.anw-korrigieren'));
    if (!knopf) return;
    const eintrag = zeilen.find((z) => z.date === knopf.dataset.datum);
    korrekturDialog({ empId, name: name(), datum: knopf.dataset.datum || heute, eintrag, danach: laden });
  });
  host.querySelector('.anw-nachtragen')?.addEventListener('click', () => korrekturDialog({ empId, name: name(), datum: heute, eintrag: null, danach: laden, finde }));
  von.addEventListener('change', laden);
  bis.addEventListener('change', laden);
  void laden();
}

/** @param {string|null|undefined} iso */
const feldZeit = (iso) => (iso ? uhrzeit(iso) : '');

/**
 * Rein. Hinweis, wenn „Tag nachtragen“ auf einen Tag zeigt, der schon einen Eintrag hat.
 * @param {{ check_in_at?: string|null, check_out_at?: string|null, pause_minuten?: number|null } | null | undefined} e
 */
export function vorhandenHinweis(e) {
  if (!e?.check_in_at) return '';
  return `Für diesen Tag gibt es schon einen Eintrag (${uhrzeit(e.check_in_at)}–${e.check_out_at ? uhrzeit(e.check_out_at) : 'offen'}${pauseText(e.pause_minuten)}). Speichern korrigiert ihn, der bisherige Stand wird vermerkt.`;
}

/**
 * Dialog „Anwesenheit korrigieren“ (nur Inhaber:in). Der Server prüft Rolle, Mandant und Zeiten.
 * Beim Nachtragen (`finde` gesetzt) wird ein schon vorhandener Tag erkannt und mit seinem Stand vorbelegt.
 * @param {{ empId: string, name: string, datum: string, eintrag: any, danach: () => any, finde?: (datum: string) => Promise<any> }} p
 */
function korrekturDialog({ empId, name, datum, eintrag, danach, finde }) {
  const heute = heuteBerlin();
  /** @param {string} id */
  const feld = (id) => /** @type {HTMLInputElement | null} */ (document.getElementById(id));
  deps.dialog({
    title: eintrag ? 'Anwesenheit korrigieren' : 'Tag nachtragen',
    confirmText: 'Speichern',
    afterRender: finde ? () => {
      const datumFeld = feld('anwKorDatum');
      const hinweis = /** @type {HTMLElement | null} */ (document.querySelector('.anw-korrektur-vorhanden'));
      let vorbelegt = false;
      const pruefe = async () => {
        const d = datumFeld?.value || '';
        let unklar = false;
        const e = d ? await finde(d).catch(() => { unklar = true; return null; }) : null;
        if (!datumFeld || datumFeld.value !== d || !hinweis) return; // inzwischen anderes Datum gewählt
        const text = vorhandenHinweis(e);
        if (unklar) { hinweis.textContent = 'Es ließ sich nicht prüfen, ob es für diesen Tag schon einen Eintrag gibt. Speichern würde ihn ersetzen.'; hinweis.hidden = false; return; }
        if (text || vorbelegt) {
          /** @type {Array<[string, string]>} */ ([['anwKorBeginn', feldZeit(e?.check_in_at)], ['anwKorEnde', feldZeit(e?.check_out_at)], ['anwKorPause', String(Number(e?.pause_minuten) || 0)]])
            .forEach(([id, wert]) => { const f = feld(id); if (f) f.value = wert; });
        }
        vorbelegt = !!text;
        hinweis.textContent = text;
        hinweis.hidden = !text;
      };
      datumFeld?.addEventListener('change', () => { void pruefe(); });
      void pruefe();
    } : null,
    html: `<div class="anw-korrektur">
      <p class="form-hint">${esc(name)}. ${eintrag ? 'Der bisherige Stand und der Grund werden im Eintrag vermerkt.' : 'Der Grund wird im Eintrag vermerkt.'}</p>
      <p class="form-hint anw-korrektur-vorhanden" role="status" hidden></p>
      <label class="form-label">Datum <input type="date" class="form-input" id="anwKorDatum" value="${esc(datum)}" max="${heute}" ${eintrag ? 'disabled' : ''}></label>
      <div class="anw-korrektur-zeiten">
        <label class="form-label">Beginn <input type="time" class="form-input" id="anwKorBeginn" value="${esc(feldZeit(eintrag?.check_in_at))}" required></label>
        <label class="form-label">Ende <input type="time" class="form-input" id="anwKorEnde" value="${esc(feldZeit(eintrag?.check_out_at))}"></label>
        <label class="form-label">Pause (Min.) <input type="number" class="form-input" id="anwKorPause" min="0" step="5" value="${Number(eintrag?.pause_minuten) || 0}"></label>
      </div>
      <label class="form-label">Grund <input type="text" class="form-input" id="anwKorGrund" maxlength="200" placeholder="z. B. Arbeitsende vergessen" required></label>
      <p class="form-hint anw-korrektur-fehler" role="alert" hidden></p>
    </div>`,
    onConfirm: async () => {
      const wert = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (document.getElementById(id))?.value ?? '';
      const fehler = /** @type {HTMLElement} */ (document.querySelector('.anw-korrektur-fehler'));
      /** @type {any} */
      let antwort;
      try {
        antwort = await api('/attendance/korrektur', {
          method: 'POST',
          body: JSON.stringify({
            ...(empId !== deps.getUserId() ? { employee_id: empId } : {}),
            date: wert('anwKorDatum'), beginn: wert('anwKorBeginn'), ende: wert('anwKorEnde') || null,
            pause_minuten: Number(wert('anwKorPause') || 0), grund: wert('anwKorGrund'),
          }),
        });
      } catch (e) {
        // Dialog bleibt offen, damit die Eingaben nicht verloren gehen.
        if (fehler) { fehler.textContent = e instanceof Error ? e.message : String(e); fehler.hidden = false; }
        return false;
      }
      deps.showToast(antwort?.nachgetragen ? 'Tag nachgetragen ✓' : 'Anwesenheit korrigiert ✓');
      await danach();
      void zeigeAnwesenheit();
      berichtNeu?.();
      return true;
    },
  });
}

/**
 * Rein. Tabelle Verlauf/Bericht. Arbeitszeit = Ende − Beginn − Pause; offene Tage zählen nicht.
 * @param {Array<{date:string, check_in_at?:string|null, check_out_at?:string|null, status:string, pause_minuten?:number|null, note?:string|null, name?:string}>} zeilen
 * @param {{ korrigierbar?: boolean, mitPerson?: boolean }} [o]
 */
export function verlaufHtml(zeilen, { korrigierbar = false, mitPerson = false } = {}) {
  if (!zeilen.length) return '<p class="form-hint">Keine Einträge im gewählten Zeitraum.</p>';
  const summe = zeilen.reduce((n, z) => n + nettoMinuten(z), 0);
  const korrigiert = (/** @type {any} */ z) => (z.note && z.note.includes('[Korrektur') ? ` <span class="anw-korrigiert" title="${esc(z.note)}">korrigiert</span>` : '');
  return `<p class="anw-summe">${zeilen.length} ${zeilen.length === 1 ? 'Eintrag' : 'Einträge'} · ${dauerText(summe)} Arbeitszeit (abgeschlossene Tage, Pausen abgezogen)</p>
    <div class="anw-tabelle"><table><thead><tr>${mitPerson ? '<th>Person</th>' : ''}<th>Datum</th><th>Beginn</th><th>Ende</th><th>Pause</th><th>Arbeitszeit</th><th>Status</th>${korrigierbar ? '<th aria-label="Aktion"></th>' : ''}</tr></thead><tbody>${zeilen.map((z) => `<tr>
      ${mitPerson ? `<td class="anw-t-name">${esc(z.name)}</td>` : ''}<td class="anw-t-datum">${datumText(z.date)}</td><td class="anw-t-von">${uhrzeit(z.check_in_at)}</td><td class="anw-t-bis">${uhrzeit(z.check_out_at)}</td>
      <td class="anw-t-pause">${z.pause_minuten ? `${z.pause_minuten} Min.` : '—'}</td>
      <td class="anw-t-dauer">${z.check_in_at && z.check_out_at ? dauerText(nettoMinuten(z)) : '—'}</td>
      <td class="anw-t-stand">${STATUS_TEXT[/** @type {'present'} */ (z.status)] || esc(z.status)}${korrigiert(z)}</td>${korrigierbar ? `<td class="anw-t-akt"><button type="button" class="btn-sm btn-ghost anw-korrigieren" data-datum="${esc(z.date)}">Korrigieren</button></td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}

/**
 * Rein. Summe je Person für den Teambericht. Gruppiert nach `employee_id`: zwei Personen mit
 * gleichem Namen werden nicht zusammengezählt.
 * @param {Array<{ name: string, employee_id?: string, check_in_at?: string|null, check_out_at?: string|null, pause_minuten?: number|null }>} zeilen
 */
export function summenJePerson(zeilen) {
  /** @type {Map<string, { name: string, tage: number, minuten: number }>} */
  const je = new Map();
  for (const z of zeilen) {
    const schluessel = z.employee_id || z.name;
    const s = je.get(schluessel) || { name: z.name, tage: 0, minuten: 0 };
    s.tage += 1;
    s.minuten += nettoMinuten(z);
    je.set(schluessel, s);
  }
  return [...je.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/**
 * Rein. CSV für die Lohnabrechnung (Semikolon, deutsche Excel-Einstellung).
 * @param {Array<{ name: string, date: string, check_in_at?: string|null, check_out_at?: string|null, pause_minuten?: number|null, status: string }>} zeilen
 */
export function berichtCsv(zeilen) {
  const kopf = ['Person', 'Datum', 'Beginn', 'Ende', 'Pause (Min.)', 'Arbeitszeit (Min.)', 'Status'];
  const zeile = (/** @type {any} */ z) => [z.name, z.date, z.check_in_at ? uhrzeit(z.check_in_at) : '', z.check_out_at ? uhrzeit(z.check_out_at) : '',
    Number(z.pause_minuten) || 0, z.check_in_at && z.check_out_at ? nettoMinuten(z) : '', STATUS_TEXT[/** @type {'present'} */ (z.status)] || z.status];
  return [kopf, ...zeilen.map(zeile)].map((r) => r.map(csvZelle).join(';')).join('\r\n');
}

/**
 * Rein. Welche Standorte der Teambericht zeigt. Ohne Häkchen gilt wie bisher der gewählte Standort
 * (dazu Tage ohne Standort, z. B. nachgetragene); der Satz macht das sichtbar, damit eine CSV für die
 * Lohnabrechnung nicht unbemerkt Tage an anderen Standorten auslässt (Nachprüfung 10.12.2026).
 * @param {string | null | undefined} name @param {boolean} alle
 */
export function berichtStandortText(name, alle) {
  return alle ? 'Alle Standorte.' : `Nur Standort „${name || 'aktuell gewählt'}“, dazu Tage ohne Standort.`;
}

/** Teambericht unter der Liste (nur Inhaber:in): Zeitraum, Summe je Person, Tabelle, CSV. */
function berichtEinrichten() {
  const host = /** @type {HTMLDetailsElement | null} */ (document.getElementById('anwTeamBericht'));
  if (!host) return;
  host.hidden = false;
  if (host.dataset.bereit) return;
  host.dataset.bereit = '1';
  const heute = heuteBerlin();
  const standort = deps.getStandort?.() || { name: null, anzahl: 0 };
  // Wahl nur, wenn es mehrere Standorte gibt und einer gewählt ist; sonst zeigt der Bericht ohnehin alles.
  const mehrere = standort.anzahl > 1 && !!deps.getBusinessId();
  const inhalt = /** @type {HTMLElement} */ (host.querySelector('.anw-bericht-inhalt'));
  inhalt.innerHTML = `
    <div class="anw-filter">
      <label>Von <input type="date" class="form-input anw-von" value="${heute.slice(0, 8)}01"></label>
      <label>Bis <input type="date" class="form-input anw-bis" value="${heute}"></label>
      ${mehrere ? '<label class="anw-alle"><input type="checkbox" class="anw-alle-standorte"> Alle Standorte</label>' : ''}
      <button type="button" class="btn-sm btn-ghost anw-csv" disabled>Als CSV</button>
    </div>
    ${mehrere ? '<p class="form-hint anw-standort-hinweis"></p>' : ''}
    <div class="anw-bericht-ergebnis" role="status" aria-live="polite"></div>`;
  const von = /** @type {HTMLInputElement} */ (inhalt.querySelector('.anw-von'));
  const bis = /** @type {HTMLInputElement} */ (inhalt.querySelector('.anw-bis'));
  const alleEl = /** @type {HTMLInputElement | null} */ (inhalt.querySelector('.anw-alle-standorte'));
  const standortHinweis = /** @type {HTMLElement | null} */ (inhalt.querySelector('.anw-standort-hinweis'));
  const csv = /** @type {HTMLButtonElement} */ (inhalt.querySelector('.anw-csv'));
  const ziel = /** @type {HTMLElement} */ (inhalt.querySelector('.anw-bericht-ergebnis'));
  /** @type {any[]} */
  let zeilen = [];
  let lauf = 0;
  const laden = async () => {
    const eigener = ++lauf;
    csv.disabled = true;
    const alle = !!alleEl?.checked;
    if (standortHinweis) standortHinweis.textContent = berichtStandortText(standort.name, alle);
    if (!von.value || !bis.value || von.value > bis.value) { ziel.textContent = 'Bitte einen gültigen Zeitraum wählen.'; return; }
    ziel.textContent = 'Bericht wird geladen …';
    try {
      const p = new URLSearchParams({ date_from: von.value, date_to: bis.value });
      const biz = deps.getBusinessId();
      if (biz && !alle) p.append('business_id', biz);
      const { records } = await api(`/attendance/report?${p}`);
      if (eigener !== lauf) return;
      zeilen = (records || []).map((/** @type {any} */ r) => ({ ...r, name: anzeigeName(r.profiles) }));
      const summen = summenJePerson(zeilen);
      ziel.innerHTML = (summen.length ? `<ul class="anw-personen">${summen.map((x) => `<li><strong>${esc(x.name)}</strong> · ${x.tage} ${x.tage === 1 ? 'Tag' : 'Tage'} · ${dauerText(x.minuten)}</li>`).join('')}</ul>` : '')
        + verlaufHtml(zeilen, { mitPerson: true });
      csv.disabled = !zeilen.length;
    } catch (e) {
      if (eigener !== lauf) return;
      ziel.textContent = e instanceof Error ? e.message : String(e);
    }
  };
  berichtNeu = () => { if (lauf) void laden(); };
  csv.addEventListener('click', () => csvHerunterladen(berichtCsv(zeilen), `anwesenheit_${von.value}_bis_${bis.value}${alleEl?.checked ? '_alle_standorte' : ''}.csv`));
  von.addEventListener('change', laden);
  bis.addEventListener('change', laden);
  alleEl?.addEventListener('change', laden);
  // Erst beim Aufklappen laden: die Teamseite selbst braucht den Bericht nicht.
  host.addEventListener('toggle', () => { if (host.open && !zeilen.length && !lauf) void laden(); });
}
