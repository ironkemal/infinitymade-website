/**
 * Klärungen in der Verordnungsansicht: „Höchstens X abrechnen“, Erbrachtes, das die Kasse nicht bezahlt, und eine
 * zweite laufende Verordnung derselben Diagnosegruppe.
 *
 * Welche Fachbereiche das betrifft, steht nur in `bereichsRegeln()` (katalog-regeln.js). Wie viele Einheiten
 * abrechenbar sind, rechnet immer der Server; der Knopf ändert nur den Status der Verordnung.
 */
import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { regelnDerVerordnung } from './verordnung-gueltigkeit.js?v=20261230uf1';
import { blankoGueltigBis, entlassEnde, FOLGE_BEGINN, gleicheBlankoDiagnose, gleicheDiagnose, istAusgestellt, istKassenVerordnung, sperrSatz, verordnungsfall } from './ergo-gueltigkeit.js?v=20261230of5';
import { hausbesuchAnPraxis } from './ergo-hausbesuch-praxis.js?v=20261230of5';
import { istErgoBg, bgVerordnungHinweise } from './ergo-bg.js?v=20261229m5';
import { alsBerlinDatum } from './berlin-datum.js';
import { ergoSperre, istErgoVerordnung, SPERR_FELDER, gleicheSitzungenAb, mengeVeraltet, MENGEN_CODES, vorrangigeMengen } from './sitzung-abgleich.js?v=20261230of5';
import { ladeZuzahlungSoll } from './rezeptinfo-geld.js?v=20261230of5';
import { istVeraendert, sendeAnServer } from './verordnung-maske.js?v=20261230of5';
import { rxGeschlossen } from './termin-verordnung.js?v=20261230of5';
import { emit } from './signal.js?v=20260813';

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
  const max = vorrangigeMengen(rx)?.abrechenbar;
  return `<form data-menge-bestaetigen style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-top:12px;">
    <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--text-muted);">Arztpraxis informiert am (freiwillig)
      <input type="date" class="form-input" name="arzt_informiert_am" min="${esc(rx.ausstellungsdatum || '')}" max="${esc(heuteIso())}"
        style="min-height:44px;box-sizing:border-box;">
    </label>
    <button type="submit" class="btn-primary" style="min-height:44px;">${max ? `Höchstens ${esc(String(max))} abrechnen` : 'Nur die zulässige Menge abrechnen'}</button>
    <div data-menge-fehler role="alert" style="flex-basis:100%;font-size:12px;color:var(--danger);" hidden></div>
  </form>`;
}

/**
 * Zulässige Menge vom Server neu rechnen lassen und die Sitzungen nachziehen. Darf beliebig oft laufen.
 * Warum: „Einheiten korrigieren“ ändert in der Datenbank nur die Einheiten, nicht die zulässige Menge (E6e Korrektur 2).
 * Zuerst benutzt: verordnung-detail.js, Dialog „Einheiten korrigieren“.
 * @param {{ supabase: any, apiBase: string, rx: Record<string, any>, beiHinweis?: (text: string) => void }} p
 *   beiHinweis: gerechnet, aber mehr erbracht oder gebucht als abrechenbar
 * @returns {Promise<string>}  '' oder die Ursache
 */
export async function berechneMengeNeu({ supabase, apiBase, rx, beiHinweis }) {
  try {
    const json = await sendeAnServer(supabase, { methode: 'POST', pfad: `/rezept/${rx.id}/menge-neu-rechnen`, rumpf: {}, apiBasis: apiBase });
    const { fehler } = await gleicheSitzungenAb({
      supabase, prescriptionId: rx.id, anzahlEinheiten: json.anzahl_einheiten, status: rx.bearbeitung_status ?? rx.status,
      doppelbehandlung: !!rx.doppelbehandlung, items: json.heilmittel_items, rx,
    });
    // Die Menge stimmt jetzt; fehlende Sitzungen ergänzt jeder Weg, der Termine plant.
    if (fehler) console.warn('[menge-neu-rechnen] Abgleich:', fehler);
    if (json.hinweis) beiHinweis?.(json.hinweis);
    return '';
  } catch (err) {
    return err instanceof Error ? err.message : 'Die zulässige Menge konnte nicht neu berechnet werden.';
  }
}

/**
 * Hinweis mit Knopf, solange nach „Einheiten korrigieren“ noch die alte zulässige Menge gespeichert ist.
 * Warum: Ist das Neurechnen gescheitert, muss es sich auch nach dem Neuladen wiederholen lassen. Zuerst benutzt: verordnung-detail.js `_klaerungBlock()`.
 * @param {Record<string, any>} rx
 */
export function mengeVeraltetHtml(rx) {
  if (!mengeVeraltet(rx) || rx.belegnummer) return '';
  return `<div style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;background:var(--bg-card);margin-top:12px;color:var(--text-main);">
    <div>Die Einheiten wurden korrigiert, die abrechenbare Menge ist aber noch die alte. Bis zum Neuberechnen lassen sich keine Termine planen.</div>
    <button type="button" class="btn-primary" data-menge-neu style="min-height:44px;margin-top:12px;">Neu berechnen</button>
    <div data-menge-neu-fehler role="alert" style="margin-top:8px;font-size:12px;color:var(--danger);" hidden></div>
  </div>`;
}

/**
 * Sätze zu Erbrachtem, das nicht in Kassendatei und Zuzahlung geht. Zuerst benutzt: `mountKlaerung()`.
 * @param {{ done_at?: string | null, einheiten: number, grund: string, sperre?: import('./ergo-gueltigkeit.js').Sperre }[] | null | undefined} nicht  vom Server (GET /zuzahlung/soll/:id)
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
  // Ergotherapie: Pause oder Entlassfrist. Eine Verordnung hat höchstens eine solche Sperre, der Satz nennt Tage und nächsten Schritt.
  const sperre = (Array.isArray(nicht) ? nicht : []).find((n) => n.sperre)?.sperre;
  const warum = sperre?.grund === 'entlassbeginn' ? 'weil der erste Termin nach der Entlassung zu spät war'
    : sperre?.grund === 'entlassung' ? 'weil sie nach der Frist im Entlassmanagement liegen' : 'weil die Pause davor zu lang war';
  return [
    sperre ? `${satz(sperre.grund, warum)} ${sperrSatz(sperre)}` : '',
    satz('menge', 'weil die zulässige Menge erreicht ist'), satz('gueltigkeit', 'weil die Verordnung nicht mehr gültig war'),
  ].filter(Boolean);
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

/**
 * Ergotherapie: Es läuft noch eine Verordnung mit derselben Diagnose und Diagnosegruppe (Vertrag § 7 Abs. 5).
 * Zuerst benutzt: `mountKlaerung()`.
 * @param {Record<string, any>} rx @param {Record<string, any>[] | null | undefined} andere  Ergo-Verordnungen desselben Patienten
 * @param {string} [heute]  JJJJ-MM-TT
 * @returns {string[]}
 */
export function doppelteErgoSaetze(rx, andere, heute = heuteIso()) {
  const laeuft = (/** @type {Record<string, any>} */ a) => {
    if (!istAusgestellt(a) || rxGeschlossen(a) || !istKassenVerordnung(a) || ergoSperre(a)) return false;
    if ((entlassEnde(a) || '9999') < heute) return false;
    if (a.is_blanko === true) {
      const ende = (typeof a.gueltig_bis === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.gueltig_bis) ? a.gueltig_bis : null)
        || blankoGueltigBis(a.ausstellungsdatum);
      if (ende && ende < heute) return false;
    }
    return true;
  };
  if (!istKassenVerordnung(rx)) return [];
  const treffer = (andere || []).filter((a) => {
    if (a.id === rx.id || !laeuft(a)) return false;
    return (rx.is_blanko === true || a.is_blanko === true) ? gleicheBlankoDiagnose(rx, a) : gleicheDiagnose(rx, a);
  });
  if (!treffer.length) return [];
  const blanko = [rx, ...treffer].some((a) => a.is_blanko === true);   // keine Folgeregel (Vertrag § 125a § 2 Abs. 7)
  const vom = treffer.filter((a) => a.ausstellungsdatum).map((a) => deDatum(a.ausstellungsdatum)).join(', ');
  if (blanko) {
    return [`Während einer laufenden Blankoverordnung darf keine zweite Verordnung (§ 125 oder § 125a) mit derselben Diagnose und der Diagnosegruppe ${rx.diagnosegruppe}${vom ? ` (ausgestellt am ${vom})` : ''} durchgeführt werden. `
      + 'Erst nach Ende der vorigen Verordnung beginnen; die neuere Verordnung muss trotzdem ihre eigene Frist für den ersten Termin einhalten.'];
  }
  return [`Es läuft noch eine Verordnung mit derselben Diagnose und der Diagnosegruppe ${rx.diagnosegruppe}${vom ? ` (ausgestellt am ${vom})` : ''}. `
    + 'Bitte zuerst alle Termine der älteren Verordnung beenden und erst dann mit der neueren beginnen. '
    + `Die neuere bleibt gültig, wenn ihr erster Termin höchstens ${FOLGE_BEGINN} Tage nach dem letzten der älteren liegt.`];
}

/**
 * Ergotherapie: der laufende Verordnungsfall (Heilmittel-Richtlinie § 7), erst ab der zweiten Verordnung. Reine Auskunft.
 * Zuerst benutzt: `mountKlaerung()`.
 * @param {Record<string, any>} rx @param {Record<string, any>[] | null | undefined} andere  Ergo-Verordnungen desselben Patienten
 * @returns {string[]}
 */
export function verordnungsfallSaetze(rx, andere) {
  const fall = istKassenVerordnung(rx) ? verordnungsfall(rx, (andere || []).filter(istKassenVerordnung)) : null;
  if (!fall) return [];
  const { seit, nummer, unklar } = fall;
  return [
    nummer > 1 ? `${nummer}. Verordnung derselben Ärztin oder desselben Arztes im laufenden Verordnungsfall, die erste ist vom ${deDatum(seit)}.` : '',
    unklar ? `${unklar === 1 ? 'Eine weitere Verordnung passt' : `${unklar} weitere Verordnungen passen`} zu Diagnose und Diagnosegruppe, ${unklar === 1 ? 'zählt' : 'zählen'} aber nicht mit: Es fehlt der Arzt. Bitte in den Verordnungen ergänzen.` : '',
  ].filter(Boolean);
}

/** @param {any} supabase @param {Record<string, any>} rx @returns {Promise<string[]>} */
async function zweiteVerordnung(supabase, rx) {
  if (istErgoVerordnung(rx) && rx.patient_id && rx.diagnosegruppe && !rxGeschlossen(rx)) {
    const { data, error } = await supabase.from('prescriptions')
      .select(`id, ausstellungsdatum, status, abrechnung_status, extern_abgerechnet_am, icd10, icd10_2, diagnosegruppe, arzt_id, ${SPERR_FELDER}, prescription_sessions(status, done_at)`)
      .eq('patient_id', rx.patient_id).eq('therapie_bereich', 'ergo').eq('diagnosegruppe', rx.diagnosegruppe).neq('id', rx.id);
    if (error) throw new Error(error.message);
    return [...doppelteErgoSaetze(rx, data), ...verordnungsfallSaetze(rx, data)];
  }
  if (!regelnDerVerordnung(rx).vertragsHinweise || !rx.patient_id || !rx.diagnosegruppe || rxGeschlossen(rx)) return [];
  const { data, error } = await supabase.from('prescriptions').select('id, ausstellungsdatum, status, abrechnung_status, extern_abgerechnet_am')
    .eq('patient_id', rx.patient_id).eq('therapie_bereich', rx.therapie_bereich).eq('diagnosegruppe', rx.diagnosegruppe).neq('id', rx.id);
  if (error) throw new Error(error.message);
  return zweiteVerordnungSaetze(rx.diagnosegruppe, (data || []).filter((/** @type {any} */ r) => !rxGeschlossen(r)));
}

/** @param {any} supabase @param {string} apiBase @param {Record<string, any>} rx @returns {Promise<string[]>} */
async function nichtAbrechenbar(supabase, apiBase, rx) {
  if (!istKassenVerordnung(rx)) return [];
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

  const neuKnopf = /** @type {HTMLButtonElement | null} */ (wurzel.querySelector('[data-menge-neu]'));
  neuKnopf?.addEventListener('click', async () => {
    const zeile = /** @type {HTMLElement} */ (wurzel.querySelector('[data-menge-neu-fehler]'));
    const melde = (/** @type {string} */ text) => { zeile.textContent = text; zeile.hidden = !text; };
    if (istVeraendert()) return melde('Bitte zuerst die Änderungen an der Verordnung speichern.');
    if (neuKnopf.disabled) return;
    melde('');
    neuKnopf.disabled = true;
    let hinweis = '';
    const fehler = await berechneMengeNeu({ supabase, apiBase, rx, beiHinweis: (text) => { hinweis = text; } });
    neuKnopf.disabled = false;
    if (fehler) return melde(fehler);
    if (hinweis) toast(`Abrechenbare Menge neu berechnet. ${hinweis}`, 'warning', 15000);
    else toast('Abrechenbare Menge neu berechnet.', 'success');
    emit('verordnungen:changed');
    await neuLaden();
  });

  const ziel = wurzel.querySelector('[data-klaerung-hinweise]');
  if (!ziel) return;
  const bgTexte = istErgoBg(rx)
    ? bgVerordnungHinweise(rx, {
      heute: heuteIso(),
      termine: (rx.prescription_sessions || [])
        .filter((/** @type {any} */ s) => s && (s.status === 'done' || s.status === 'completed') && s.done_at)
        .map((/** @type {any} */ s) => alsBerlinDatum(new Date(s.done_at))),
    }).map((h) => h.msg)
    : [];
  const [nicht, zweite, anPraxis] = await Promise.all([
    nichtAbrechenbar(supabase, apiBase, rx).catch(() => []),
    zweiteVerordnung(supabase, rx).catch((e) => { console.warn('[verordnung-klaerung]', e?.message); return []; }),
    hausbesuchAnPraxis(supabase, rx).catch((e) => { console.warn('[verordnung-klaerung]', e?.message); return []; }),
  ]);
  if (veraltet()) return;
  ziel.innerHTML = zeichne('BG / DGUV', bgTexte.join('\n'))
    + zeichne('Nicht mit der Kasse abrechenbar', nicht.join('\n'))
    + zeichne('Hausbesuch prüfen', anPraxis.join('\n'))
    + zeichne('Weitere Verordnung', zweite.join('\n'));
}
