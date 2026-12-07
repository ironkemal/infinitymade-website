/**
 * leistungen-feinschliff.js — Seite „Leistungen" im alten Design.
 *
 * Warum (Seiten-Feinschliff 06.12.2026): Der GKV-Standardkatalog (bei
 * Podologie 13 Zeilen plus Regelhinweise) stand immer aufgeklappt über den
 * eigenen Leistungen — wer nur einen Privatpreis ändern wollte, scrollte erst
 * über den ganzen Katalog. Jetzt ist der Katalog ein einklappbarer Abschnitt:
 * offen, solange noch KEINE Position eingerichtet ist (dann ist er die
 * Aufgabe); danach zu — kaum eine Praxis richtet alle Positionen ein (Podologie:
 * 13, davon viele Nagelspange), „offen bis vollständig" hieße „immer offen".
 * Der Kopf zeigt weiter „x von y eingerichtet". Die Wahl der Person gilt bis
 * zum Neuladen der Seite.
 *
 * Bewusst eine eigene Datei statt Änderung in `leistungen-liste.js`: jene
 * hängt über `anfrage-anliegen.js` auch an der öffentlichen Buchungsseite und
 * am Widget — eine neue Cache-Nummer dort zöge eine Kette über die
 * Patientenseite. Diese Datei arbeitet nur auf dem fertig gezeichneten DOM.
 *
 * Erste Verwendung: dashboard.js `renderGkvCatalog()` und `loadServices()`.
 */
import { fehlerHtml, istAltDesign } from './liste-werkzeug.js?v=20261206lw1';

/** `null` = automatisch (zu, wenn alles eingerichtet), sonst Wahl der Person. */
/** @type {boolean|null} */
let _offenGewaehlt = null;

/**
 * Soll der Katalog offen stehen? Rein, damit prüfbar.
 * @param {{ eingerichtet: number, gesamt: number, gewaehlt: boolean|null }} z
 */
export function katalogOffen({ eingerichtet, gesamt, gewaehlt }) {
  if (gewaehlt !== null && gewaehlt !== undefined) return gewaehlt;
  return gesamt > 0 && eingerichtet === 0;
}

/**
 * Macht den Kopf des Katalogs zum Schalter und klappt den Tabellenteil.
 * Wird nach JEDEM `renderGkvKatalog` aufgerufen (der Inhalt ist dann neu).
 * @param {HTMLElement|null} container  `#gkvCatalogSection`
 */
export function gkvKatalogKlappe(container) {
  if (!container || !istAltDesign()) return;
  const kopf = /** @type {HTMLElement|null} */ (container.querySelector(':scope > .srv-gruppe-kopf'));
  const koerper = /** @type {HTMLElement|null} */ (container.querySelector(':scope > .srv-gruppe'));
  if (!kopf || !koerper) return;

  const zeilen = koerper.querySelectorAll('tbody tr:not(.gkv-hinweis-zeile)').length;
  const aktiv = koerper.querySelectorAll('tbody tr.gkv-zeile--aktiv').length;
  const offen = katalogOffen({ eingerichtet: aktiv, gesamt: zeilen, gewaehlt: _offenGewaehlt });

  if (!koerper.id) koerper.id = 'gkvKatalogKoerper';
  kopf.classList.add('gkv-katalog-schalter');
  kopf.setAttribute('role', 'button');
  kopf.setAttribute('tabindex', '0');
  kopf.setAttribute('aria-controls', koerper.id);
  kopf.setAttribute('aria-expanded', String(offen));
  koerper.hidden = !offen;
  if (!kopf.querySelector('.gkv-katalog-pfeil')) {
    kopf.insertAdjacentHTML('afterbegin', '<svg class="gkv-katalog-pfeil" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>');
  }
  if (kopf.dataset.klappe === '1') return;
  kopf.dataset.klappe = '1';
  const umschalten = () => {
    const jetztOffen = kopf.getAttribute('aria-expanded') !== 'true';
    _offenGewaehlt = jetztOffen;
    kopf.setAttribute('aria-expanded', String(jetztOffen));
    const k = /** @type {HTMLElement|null} */ (container.querySelector(':scope > .srv-gruppe'));
    if (k) k.hidden = !jetztOffen;
  };
  kopf.addEventListener('click', umschalten);
  kopf.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault();
    umschalten();
  });
}

/**
 * Ladefehler der Leistungen sichtbar machen (vorher: Konsole, Seite leer).
 * @param {() => unknown} neuLaden
 */
export function zeigeLeistungenLadefehler(neuLaden) {
  const grid = document.getElementById('servicesGrid');
  if (!grid || !istAltDesign()) return;
  grid.innerHTML = fehlerHtml('Leistungen konnten nicht geladen werden. Bitte Verbindung prüfen.');
  grid.querySelector('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => { neuLaden(); });
}

/**
 * Einzahl im Zähler über der Liste: „1 Leistung" statt „1 Leistungen".
 * Rein, damit prüfbar. Alles andere bleibt, wie `leistungen-liste.js` es schreibt.
 * @param {string} text
 */
export function anzahlEinzahl(text) {
  return String(text ?? '').replace(/(^|von )1 Leistungen$/, '$11 Leistung');
}

/**
 * Hält `#srvListeAnzahl` in der Einzahl, auch nach jeder Suche/jedem Filter.
 * Bewusst hier statt in `leistungen-liste.js`: jene Datei hängt über
 * `anfrage-anliegen.js` an Buchungsseite und Widget (siehe Kopf) — für ein Wort
 * keine Cache-Kette über die öffentlichen Seiten.
 * @param {HTMLElement|null} container  `#servicesGrid`
 */
export function leistungenAnzahlEinzahl(container) {
  const el = container?.querySelector('#srvListeAnzahl');
  if (!el) return;
  const richten = () => {
    const neu = anzahlEinzahl(el.textContent || '');
    if (neu !== el.textContent) el.textContent = neu;
  };
  richten();
  if (typeof MutationObserver === 'function') new MutationObserver(richten).observe(el, { childList: true, characterData: true, subtree: true });
}

/**
 * Fehler beim Löschen einer Leistung → verständlicher Satz. Rein, damit prüfbar.
 * Live geprüft 07.12.2026 (db-ustasi, nur lesend): 23503 kommt aus `bookings` und
 * `booking_leistungen` (NO ACTION/RESTRICT) — also „in Terminen verwendet“.
 * Derselbe Code kommt aber auch vom Mandanten-Wächter-Trigger
 * (`PHYSIO_SOURCE_OWNER_MISSING`); der ist kein Terminbezug.
 * @param {{ code?: string, message?: string } | null | undefined} error
 */
export function leistungLoeschFehlerText(error) {
  const code = String(error?.code || '');
  const msg = String(error?.message || '');
  if (code === '23503' && !msg.startsWith('PHYSIO_')) {
    return 'Leistung wird bereits in Terminen verwendet und kann deshalb nicht gelöscht werden.';
  }
  if (code === '40001' || code === 'PT409') return 'Leistung wird gerade bearbeitet. Bitte gleich erneut versuchen.';
  return 'Leistung konnte nicht gelöscht werden.';
}

/**
 * Löscht eine Leistung und meldet jeden Misserfolg.
 * Warum: RLS lässt nur Ersteller/in und Inhaber/in löschen — für alle anderen
 * trifft das Löschen still 0 Zeilen, ohne Fehler (live geprüft 07.12.2026).
 * Deshalb wird die gelöschte Zeile zurückgelesen (Muster wie
 * `loescheAbwesenheit` in abwesenheit-team.js). Zuordnungen in
 * `employee_services` löscht die DB selbst mit (ON DELETE CASCADE); vorab von
 * Hand gelöscht gingen sie verloren, wenn die Leistung danach nicht gelöscht
 * werden darf.
 * Erste Verwendung: dashboard.js — Liste (`onLoeschen`) und GKV-Formular.
 * @param {{ supabase: any, id: string, showToast: (meldung: string, art?: string) => void }} deps
 * @returns {Promise<boolean>}
 */
export async function loescheLeistung({ supabase, id, showToast }) {
  const { data, error } = await supabase.from('services').delete().eq('id', id).select('id');
  if (error) { console.error('[services] löschen', error); showToast(leistungLoeschFehlerText(error), 'error'); return false; }
  if (!data?.length) { showToast('Löschen nicht möglich — keine Berechtigung. Löschen dürfen Inhaber/in und wer die Leistung angelegt hat.', 'error'); return false; }
  return true;
}
