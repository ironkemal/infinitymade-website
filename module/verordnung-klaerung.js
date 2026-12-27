/**
 * Klärungen in der Verordnungsansicht: „Höchstens X abrechnen“, Erbrachtes, das die Kasse nicht bezahlt, und eine
 * zweite laufende Verordnung derselben Diagnosegruppe.
 *
 * Welche Fachbereiche das betrifft, steht nur in `bereichsRegeln()` (katalog-regeln.js). Wie viele Einheiten
 * abrechenbar sind, rechnet immer der Server; der Knopf ändert nur den Status der Verordnung.
 */
import { fb } from './fachbereich-begriffe.js?v=20261226m2';
import { regelnDerVerordnung } from './verordnung-gueltigkeit.js?v=20261226m2';
import { gleicheSitzungenAb, istGedeckelt, zeilenMenge } from './sitzung-abgleich.js?v=20261226e11';
import { ladeZuzahlungSoll } from './rezeptinfo-geld.js?v=20261226e11';
import { istVeraendert, sendeAnServer } from './verordnung-maske.js?v=20261226e11';
import { rxGeschlossen } from './termin-verordnung.js?v=20261226e11';
import { emit } from './signal.js?v=20260813';

/** Dieselben Codes wie MENGEN_CODES in api-backend/lib/mengen-klaerung.js. */
const MENGEN_CODES = ['OVER_HOECHSTMENGE', 'OVER_12_WEEKS_HEURISTIC', 'LHB_BVB_ALTER'];

const deDatum = (/** @type {unknown} */ d) => new Date(String(d)).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });

/** Heutiger Kalendertag in Berlin, JJJJ-MM-TT. */
const heuteIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

/**
 * Lässt sich eine offene Mengenklärung hier bestätigen? Warum: Sonst bleibt eine Verordnung mit zu hoher Menge für
 * immer Entwurf. Zuerst benutzt: `mengenKnopfHtml()`.
 * @param {Record<string, any>} rx
 */
export function mengeOffen(rx) {
  return regelnDerVerordnung(rx).mengeBestaetigen && rx.status === 'parsed' && !rx.belegnummer
    && (Array.isArray(rx.warnings) ? rx.warnings : []).some((/** @type {any} */ w) => w?.art === 'klaerung' && MENGEN_CODES.includes(w.code) && !w.kreuz_fehlt);
}

/**
 * Knopf und freiwilliges Datum unter „Noch zu klären“. Zuerst benutzt: verordnung-detail.js `_klaerungBlock()`.
 * @param {Record<string, any>} rx @param {(s: unknown) => string} esc
 */
export function mengenKnopfHtml(rx, esc) {
  if (!mengeOffen(rx)) return '';
  const max = istGedeckelt(rx) ? rx.heilmittel_items.reduce((/** @type {number} */ a, /** @type {any} */ it) => a + (Number(zeilenMenge(it)) || 0), 0) : null;
  return `<form data-menge-bestaetigen style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-top:12px;">
    <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--text-muted);">Arztpraxis informiert am (freiwillig)
      <input type="date" class="form-input" name="arzt_informiert_am" min="${esc(rx.ausstellungsdatum || '')}" max="${esc(heuteIso())}"
        style="min-height:44px;box-sizing:border-box;">
    </label>
    <button type="submit" class="btn-primary" style="min-height:44px;">${max ? `Höchstens ${esc(max)} abrechnen` : 'Nur die zulässige Menge abrechnen'}</button>
    <div data-menge-fehler role="alert" style="flex-basis:100%;font-size:12px;color:var(--danger);" hidden></div>
  </form>`;
}

/**
 * Sätze zu Erbrachtem, das nicht in Kassendatei und Zuzahlung geht. Zuerst benutzt: `mountKlaerung()`.
 * @param {{ done_at?: string | null, einheiten: number, grund: string }[] | null | undefined} nicht  vom Server (GET /zuzahlung/soll/:id)
 * @returns {string[]}
 */
export function nichtAbrechenbarSaetze(nicht) {
  const satz = (/** @type {string} */ grund, /** @type {string} */ warum) => {
    const liste = (Array.isArray(nicht) ? nicht : []).filter((n) => n.grund === grund);
    if (!liste.length) return '';
    const einheiten = liste.reduce((a, n) => a + n.einheiten, 0);
    const tage = [...new Set(liste.filter((n) => n.done_at).map((n) => deDatum(n.done_at)))].join(', ');
    return `${einheiten} erbrachte ${einheiten === 1 ? 'Einheit ist' : 'Einheiten sind'} nicht mit der Kasse abrechenbar, ${warum}${tage ? `: ${tage}` : ''}.`;
  };
  return [satz('menge', 'weil die zulässige Menge erreicht ist'), satz('gueltigkeit', 'weil die Verordnung nicht mehr gültig war')].filter(Boolean);
}

/**
 * Hinweis auf weitere laufende Verordnungen derselben Diagnosegruppe (Vertrag Logopädie § 3 Abs. 9 und 12).
 * Zuerst benutzt: `mountKlaerung()`.
 * @param {string} dg @param {{ ausstellungsdatum?: string | null }[] | null | undefined} andere
 * @returns {string[]}
 */
export function zweiteVerordnungSaetze(dg, andere) {
  if (!andere?.length) return [];
  const vom = andere.filter((a) => a.ausstellungsdatum).map((a) => deDatum(a.ausstellungsdatum)).join(', ');
  return [`Es läuft noch eine Verordnung mit der Diagnosegruppe ${dg}${vom ? ` (ausgestellt am ${vom})` : ''}. `
    + 'Zwei Verordnungen derselben Gruppe mit demselben Therapieziel sind nicht vorgesehen. Bitte prüfen, ob die ältere beendet ist. '
    + 'Behandlungen während eines Krankenhausaufenthalts sind nicht abrechenbar, außer am Aufnahme- und Entlasstag.'];
}

/** @param {any} supabase @param {Record<string, any>} rx @returns {Promise<string[]>} */
async function zweiteVerordnung(supabase, rx) {
  if (!regelnDerVerordnung(rx).vertragsHinweise || !rx.patient_id || !rx.diagnosegruppe || rxGeschlossen(rx)) return [];
  const { data, error } = await supabase.from('prescriptions').select('id, ausstellungsdatum, status, abrechnung_status, extern_abgerechnet_am')
    .eq('patient_id', rx.patient_id).eq('therapie_bereich', rx.therapie_bereich).eq('diagnosegruppe', rx.diagnosegruppe).neq('id', rx.id);
  if (error) throw new Error(error.message);
  return zweiteVerordnungSaetze(rx.diagnosegruppe, (data || []).filter((/** @type {any} */ r) => !rxGeschlossen(r)));
}

/** @param {any} supabase @param {string} apiBase @param {Record<string, any>} rx @returns {Promise<string[]>} */
async function nichtAbrechenbar(supabase, apiBase, rx) {
  if (!regelnDerVerordnung(rx).mengendeckel || !(rx.prescription_sessions || []).some((/** @type {any} */ s) => s.status === 'done')) return [];
  const soll = await ladeZuzahlungSoll({ sb: supabase, apiBase, rxId: rx.id });
  if (soll.ladefehler) return ['Ob alle erbrachten Einheiten mit der Kasse abrechenbar sind, ließ sich gerade nicht prüfen. Bitte die Verordnung neu öffnen.'];
  return nichtAbrechenbarSaetze(soll.nicht_abrechenbar);
}

/**
 * Knopf verdrahten und die nachgeladenen Hinweise einsetzen. Wirft nie: Die Verordnung steht schon da.
 * Zuerst benutzt: verordnung-detail.js `zeigeVerordnungDetail()`.
 * @param {HTMLElement} wurzel
 * @param {{ supabase: any, apiBase: string, rx: Record<string, any>, toast: (text: string, art?: string) => void, neuLaden: () => unknown,
 *   zeichne: (titel: string, text: string) => string, veraltet?: () => boolean }} p
 */
export async function mountKlaerung(wurzel, { supabase, apiBase, rx, toast, neuLaden, zeichne, veraltet = () => false }) {
  const form = /** @type {HTMLFormElement | null} */ (wurzel.querySelector('[data-menge-bestaetigen]'));
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const knopf = /** @type {HTMLButtonElement} */ (form.querySelector('button'));
    const fehler = /** @type {HTMLElement} */ (form.querySelector('[data-menge-fehler]'));
    const melde = (/** @type {string} */ text) => { fehler.textContent = text; fehler.hidden = !text; };
    // Das Neuladen danach überschriebe, was in der Maske noch nicht gespeichert ist.
    if (istVeraendert()) return melde('Bitte zuerst die Änderungen an der Verordnung speichern.');
    if (knopf.disabled) return;
    melde('');
    knopf.disabled = true;
    try {
      const datum = /** @type {HTMLInputElement} */ (form.querySelector('input')).value;
      const json = await sendeAnServer(supabase, { methode: 'POST', pfad: `/rezept/${rx.id}/menge-bestaetigen`, rumpf: { arzt_informiert_am: datum || null, expected_updated_at: rx.updated_at || null }, apiBasis: apiBase });
      const { fehler: abgleich } = await gleicheSitzungenAb({
        supabase, prescriptionId: rx.id, anzahlEinheiten: rx.anzahl_einheiten, status: json.status,
        doppelbehandlung: !!rx.doppelbehandlung, items: json.heilmittel_items ?? rx.heilmittel_items, rx,
      });
      if (abgleich) toast(fb('Menge bestätigt, aber die Sitzungen fehlen noch. Bitte die Verordnung einmal öffnen und speichern.'), 'warning');
      else if (json.status === 'parsed') toast(`Menge bestätigt. Noch offen: ${(json.entwurf_gruende || []).join(' ') || 'bitte die Verordnung öffnen und speichern.'}`, 'warning');
      else toast(`Bestätigt. Höchstens ${json.hoechstens} Einheiten werden abgerechnet.`, 'success');
      emit('verordnungen:changed');
      await neuLaden();
    } catch (err) {
      melde(err instanceof Error ? err.message : 'Die Bestätigung konnte nicht gespeichert werden.');
      knopf.disabled = false;
    }
  });

  const ziel = wurzel.querySelector('[data-klaerung-hinweise]');
  if (!ziel) return;
  const [nicht, zweite] = await Promise.all([
    nichtAbrechenbar(supabase, apiBase, rx).catch(() => []),
    zweiteVerordnung(supabase, rx).catch((e) => { console.warn('[verordnung-klaerung]', e?.message); return []; }),
  ]);
  if (veraltet()) return;
  ziel.innerHTML = zeichne('Nicht mit der Kasse abrechenbar', nicht.join('\n')) + zeichne('Weitere Verordnung', zweite.join('\n'));
}
