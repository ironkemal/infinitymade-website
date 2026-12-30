/**
 * termin-verordnung.js — Verordnungsauswahl im Termin-Fenster.
 *
 * Warum es das gibt
 * ─────────────────
 * Der Terminkalender ist der Bildschirm, auf dem die Praxis den Tag verbringt
 * (Beta-2, 12.08.2026: „wir sind die meiste Zeit dort"). Die Auswahl der
 * Verordnung im Termin-Fenster stand bis hierher zweimal wortgleich in
 * `dashboard.js` — einmal im Seitenbereich, einmal im Neu-Termin-Fenster.
 * Zwei Kopien heisst: jede Korrektur muss man zweimal machen und vergisst es
 * einmal. Diese Datei ist die eine Stelle.
 *
 * Sie beantwortet drei Fragen:
 *
 *   1. Welche Verordnungen hat der Patient — und welche ist gewählt?
 *   2. Welche Sitzung dieser Verordnung bekommt der Termin?
 *   3. Passt das gewählte Datum zur verordneten Frequenz?
 *
 * Frage 3 beantwortet `module/frequenz-pruefung.js` — mit Zahlen aus dem
 * Fragen-Antworten-Katalog Podologie, nicht mit geschätzten.
 *
 * Konsey 2026-08-13: neuer Code kommt in ein eigenes Modul, `dashboard.js`
 * wächst nicht mehr.
 */

import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { ladePodoTermine, loeseTermin, podoBelegung, ladeVerordnungsBehandlungen } from './verordnung-termine.js?v=20261102a';
import { pruefeTerminVoDatum } from './termin-vo-datum.js?v=20261102a';
import { alsBerlinDatum } from './berlin-datum.js';
import { kuerzelAusKatalog, formatMultiHeilmittelTitel } from './heilmittel-kuerzel.js?v=20261230pp1';
import { ausTopf, statusAusTopf, PODO_ARBEITSLISTE_OR } from './verordnung-topf.js?v=20260930c';
import { RX_FELDER } from './termin-laden.js?v=20261229e8b';
import { altsystemSumme, erbrachteTermine, gesamtMenge, gleicheSitzungenAb, planbareSitzungen, terminZielToplam, verfallenText, zaehlerMenge } from './sitzung-abgleich.js?v=20261230pp1';
import { aktiveSitzungszeilen } from './sitzung-aktiv.js?v=20260914';
import { bindeBlankoAnTermin } from './sitzung-bindung.js?v=20261230pp1';
import { sitzungVonMenge } from './sitzung-nummer.js?v=20261228m3';

const TERMIN_SITZUNGSFELDER = 'id,session_number,heilmittel_index,status,booking_id,done_at';

// ── Frequenz ─────────────────────────────────────────────────────────────

// Die Frequenzprüfung ist nach module/frequenz-pruefung.js umgezogen. Der erste
// Anlauf hier rechnete mit selbst ausgedachten Toleranzen (80 % des Intervalls);
// der Fragen-Antworten-Katalog Podologie Nr. 11 nennt statt dessen 2 WERKTAGE
// und eine 12-Wochen-Grenze für die Unterbrechung. Erfundene Zahlen haben in
// einer Abrechnungswarnung nichts verloren — siehe dort.

// ── Verordnungskarten ──────────────────────────────────────────────────────

/**
 * Der „+" — der Weg zu einer neuen Verordnung.
 *
 * Er sieht in beiden Lagen anders aus, weil er zwei verschiedene Dinge sagt:
 *
 *   leer  — „hier fehlt etwas, fang hier an." Grosse Flaeche, Frage im Text,
 *           der Knopf IST die Antwort.
 *   voll  — „es geht auch noch eine mehr." Eine schmale Zeile unter den
 *           Karten; sie darf die vorhandenen Verordnungen nicht ueberstrahlen.
 *
 * Vorher gab es ihn nur in der leeren Lage. Stand schon eine Verordnung da,
 * fuehrte kein Weg mehr zu einer zweiten — und Folgeverordnungen sind in der
 * Podologie der Normalfall, nicht die Ausnahme.
 */
function anlegenKnopf(onAnlegen, leer) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'bk-vero-anlegen';
  btn.title = 'Neue Verordnung anlegen';
  btn.style.cssText = leer
    ? 'width:100%;padding:14px 12px;border-radius:10px;border:2px dashed var(--accent,#b1891b);'
      + 'background:rgba(177,137,27,0.05);cursor:pointer;display:flex;flex-direction:column;'
      + 'align-items:center;gap:6px;color:var(--accent,#b1891b);'
    : 'width:100%;padding:7px 12px;border-radius:10px;border:1px dashed var(--border-strong,var(--border));'
      + 'background:transparent;cursor:pointer;display:flex;align-items:center;justify-content:center;'
      + 'gap:6px;color:var(--text-muted);font-size:12px;font-weight:600;';
  btn.innerHTML = leer
    ? '<span style="font-size:26px;line-height:1;">＋</span>'
      + '<span style="font-size:12px;font-weight:600;">Für diesen Patienten ist keine aktive Verordnung hinterlegt</span>'
      + '<span style="font-size:12px;font-weight:700;">Jetzt eine anlegen?</span>'
    : '<span style="font-size:15px;line-height:1;">＋</span> Verordnung anlegen';
  btn.addEventListener('click', onAnlegen);
  return btn;
}

/**
 * Zeichnet die Liste der aktiven Verordnungen. Der Knopf zum Anlegen steht —
 * sofern `onAnlegen` gereicht wird — in BEIDEN Lagen: mit und ohne Verordnung.
 *
 * `sb`/`ownerId`/`leadId` (Reform S1.3, 29.09.2026): Podologie führt kein
 * `prescription_sessions`-Hauptbuch (module/verordnung-topf.js,
 * fuehrtSitzungsbuch) — der Zähler zeigte für sie IMMER „0/…", ganz gleich
 * wie oft schon behandelt wurde (das Panel widersprach sich dabei selbst: die
 * Karte „0/3" neben dem Hinweis „keine aktive Verordnung hinterlegt"). Die
 * echte Zahl steht in `bookings.verordnung_id` und wird hier — wie in
 * `verordnung-detail.js` (_terminePodo) — über `ladePodoTermine()` +
 * `podoBelegung()` nachgezählt (seit 10.10.2026 dokumentierte Einheiten, gkv-302). Physio/Ergo/Logo bleiben unverändert: ohne
 * `sb`/`ownerId` (Aufrufer reicht sie nicht) läuft nur der bisherige,
 * synchrone Zweig.
 */
/**
 * Zähler-Text auf einer VO-Karte in der Terminmaske (V-09):
 * Zeigt „N geplant · M erbracht“, sobald Termine verplant sind, statt verwirrend „0/3“.
 *
 * @param {{ erbracht: number, geplant: number, verordnet: number }} stand
 * @returns {string}
 */
export function veroZaehlerText({ erbracht = 0, geplant = 0, verordnet = 0 }) {
  const done = Math.max(0, Number(erbracht) || 0);
  const planned = Math.max(0, Number(geplant) || 0);
  const total = Math.max(0, Number(verordnet) || 0);
  if (planned > 0) {
    const basis = `${planned} geplant · ${done} erbracht`;
    return total > 0 && done + planned < total ? `${basis} (${total} ges.)` : basis;
  }
  return `${done}/${total}`;
}

export function rendereVeroKarten({ container, rxs, onSelect, onAnlegen = null, escapeHtml, sb = null, ownerId = null, leadId = null, katalog = null, entwuerfe = [], onEntwurfOeffnen = null }) {
  if (!container) return;
  container.innerHTML = '';

  if (!rxs?.length) {
    if (Array.isArray(entwuerfe) && entwuerfe.length > 0) {
      const e = entwuerfe[0];
      const datum = e?.ausstellungsdatum
        ? new Date(e.ausstellungsdatum).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
        : '—';
      const total = e?.anzahl_einheiten || 0;
      const hm = formatMultiHeilmittelTitel(e, katalog);
      const box = document.createElement('div');
      box.className = 'bk-vero-entwurf-hinweis';
      box.style.cssText = 'padding:10px 12px;border-radius:10px;border:1px solid var(--warning,#d97706);background:var(--warning-dim,rgba(217,119,6,0.08));display:flex;flex-direction:column;gap:8px;';
      const mehr = entwuerfe.length > 1 ? ` (+${entwuerfe.length - 1} weitere)` : '';
      box.innerHTML = `
        <div style="font-size:12px;font-weight:700;color:var(--text-main);">Entwurf vorhanden (${escapeHtml(datum)} · 0/${total})${escapeHtml(mehr)}</div>
        <div style="font-size:11.5px;color:var(--text-muted);line-height:1.4;">${escapeHtml(hm)} ist als Entwurf gespeichert. Bitte zuerst prüfen und bestätigen, statt eine doppelte Verordnung anzulegen.</div>
      `;
      if (typeof onEntwurfOeffnen === 'function') {
        const oeffnenBtn = document.createElement('button');
        oeffnenBtn.type = 'button';
        oeffnenBtn.className = 'btn btn-primary';
        oeffnenBtn.style.cssText = 'width:100%;justify-content:center;font-size:12px;';
        oeffnenBtn.textContent = 'Entwurf prüfen & bestätigen';
        oeffnenBtn.addEventListener('click', () => onEntwurfOeffnen(e));
        box.appendChild(oeffnenBtn);
      }
      container.appendChild(box);
      if (onAnlegen) {
        const neuBtn = anlegenKnopf(onAnlegen, false);
        neuBtn.style.marginTop = '6px';
        container.appendChild(neuBtn);
      }
      return;
    }
    // Ohne Anlegen-Weg bleibt nur die Feststellung — sonst spricht der Knopf.
    if (!onAnlegen) {
      container.innerHTML = '<div style="font-size:12px;color:var(--text-muted);padding:4px 0 6px;">Keine aktive Verordnung vorhanden.</div>';
      return;
    }
    container.appendChild(anlegenKnopf(onAnlegen, true));
    return;
  }

  rxs.forEach(rx => {
    const sessions = rx.prescription_sessions || [];
    const istPodo = rx.therapie_bereich === 'podo';
    // Podologie: `sessions` ist strukturell leer (kein Hauptbuch) — der Platz
    // wird unten asynchron nachgefüllt, statt hier fälschlich 0 zu behaupten.
    const done = istPodo ? 0 : erbrachteTermine(rx) + altsystemSumme(rx);
    const planned = istPodo ? 0 : sessions.filter(s => !!s.booking_id && s.status !== 'done' && s.status !== 'completed' && s.status !== 'cancelled').length;
    const total = gesamtMenge(rx) || sessions.length || 0;
    const zaehlerText = veroZaehlerText({ erbracht: done, geplant: planned, verordnet: total });
    const issued = rx.ausstellungsdatum
      ? new Date(rx.ausstellungsdatum).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
      : '—';
    const card = document.createElement('button');
    card.type = 'button';
    card.dataset.rxId = rx.id;
    card.className = 'bk-vero-card';
    card.style.cssText = 'width:100%;text-align:left;padding:10px 12px;border-radius:10px;border:2px solid var(--border);background:transparent;cursor:pointer;transition:border-color 0.15s,background 0.15s;';
    const diag = rx.icd10
      ? rx.icd10 + (rx.diagnosegruppe ? ' · ' + rx.diagnosegruppe : '')
      : (rx.diagnosegruppe || '');
    const freq = rx.frequenz ? ` · ${escapeHtml(rx.frequenz)}` : '';
    // Geschlossene (nur als Termin-Bindung sichtbare) Verordnung: markiert und
    // nicht wählbar — sonst bindet man neue Termine an eine abgerechnete VO (podoloji).
    const geschlossen = rx.status === 'parsed' ? 'Entwurf' : rxGeschlossen(rx);
    const hmTitel = formatMultiHeilmittelTitel(rx, katalog);
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;">
        <div style="font-size:13px;font-weight:600;color:var(--text-main);">${escapeHtml(hmTitel)}${geschlossen ? ` <span data-vero-geschlossen style="font-size:10px;font-weight:600;color:var(--text-muted);border:1px solid var(--border);padding:0 6px;border-radius:8px;">${geschlossen}</span>` : ''}</div>
        <span data-vero-zaehler="${escapeHtml(rx.id)}" style="font-size:11px;font-weight:700;color:var(--accent,#b1891b);background:rgba(177,137,27,0.12);padding:1px 7px;border-radius:10px;white-space:nowrap;">${escapeHtml(zaehlerText)}</span>
      </div>
      <div style="font-size:11px;color:var(--text-muted);">${escapeHtml(diag)} · ${escapeHtml(issued)}${freq}</div>${geschlossen ? '<div style="font-size:11px;color:var(--text-muted);margin-top:4px;">Termin gehört zu dieser Verordnung — für neue Behandlungen andere aktive Verordnung wählen.</div>' : ''}`;
    if (geschlossen) {
      card.disabled = true;
      card.style.opacity = '0.6';
      card.style.cursor = 'default';
    } else {
      card.addEventListener('click', () => onSelect(rx, sessions));
    }
    container.appendChild(card);

    if (istPodo && sb && ownerId && rx.id) {
      // Erbrachte (dokumentierte) Einheiten wie die Akte — nicht vergebene Termine (gkv-302, 10.10.2026).
      Promise.all([ladePodoTermine(sb, { ownerId, vordId: rx.id, leadId }), ladeVerordnungsBehandlungen(sb, { ownerId, vordId: rx.id })]).then(([{ vergeben }, behs]) => {
        const { verordnet, erbracht } = podoBelegung(ausTopf(rx).behandlungseinheiten, vergeben, behs, alsBerlinDatum);
        const geplant = Math.max(0, (vergeben?.length || 0) - erbracht);
        const badge = card.querySelector('[data-vero-zaehler]');
        if (badge) badge.textContent = veroZaehlerText({ erbracht, geplant, verordnet: verordnet ?? total });
      }).catch(e => console.error('[rendereVeroKarten] Podo-Zaehler:', e));
    }
  });

  if (onAnlegen) container.appendChild(anlegenKnopf(onAnlegen, false));
}

// ── Sitzungswahl ───────────────────────────────────────────────────────────

/**
 * Farben der Sitzungspunkte.
 *
 * Vorher war „offen" auf `var(--border)` gesetzt — im dunklen Wie im hellen
 * Thema praktisch unsichtbar, und genau darüber ist die Praxis gestolpert
 * (Beta-2, 12.08.2026: die 1/2/3-Anzeige „fällt nicht auf"). Jetzt trägt jeder
 * Zustand eine eigene, im Thema definierte Farbe UND eine eigene Randart, so
 * dass die Unterscheidung auch ohne Farbwahrnehmung trägt.
 * Feste Hex-Werte sind hier verboten (CLAUDE.md, Dark Theme).
 */
const PUNKT_STIL = {
  done:    { rand: 'var(--success)',           fuell: 'var(--success)',      text: 'var(--bg-card-solid)', art: 'solid',  titel: 'Erledigt' },
  planned: { rand: 'var(--accent,#b1891b)',    fuell: 'var(--warning-dim)',  text: 'var(--accent,#b1891b)', art: 'solid', titel: 'Geplant'  },
  offen:   { rand: 'var(--text-muted)',        fuell: 'transparent',         text: 'var(--text-main)',      art: 'dashed', titel: 'Offen'    },
};

/**
 * Die zuletzt gewählte Karte (E6f, 25.12.2026). Lag der Start vor dem Ausstellungsdatum, leerte
 * `waehleVerordnung` die Zuordnung, die Karte blieb aber markiert — nach der Datumskorrektur
 * entstanden zehn Termine ohne Verordnung. Jetzt wird die Karte entmarkiert und hier gemerkt;
 * passt das Datum wieder, verbindet `pruefeVerordnungNachStart` sie ohne neuen Klick.
 * @type {{rx: any, sessions: any[], deps: any, leadId: string, bookingId: string, wartet: boolean, vonHand: boolean}|null}
 */
let _merker = null;
const _startVerdrahtet = new WeakSet();

const maskenWert = (id) => (typeof document !== 'undefined' ? document.getElementById(id)?.value : '') || '';
const terminStart = () => maskenWert('bkStart') || (typeof window !== 'undefined' ? window._bkStartTime : null);

/** Markiert genau eine Karte (oder keine) — Farbe und `aria-pressed` immer zusammen. */
function markiereKarte(rxId = null) {
  if (typeof document === 'undefined') return;
  const setze = (c, an) => {
    if (c?.style) {
      c.style.borderColor = an ? 'var(--accent,#b1891b)' : 'var(--border)';
      c.style.background = an ? 'rgba(177,137,27,0.08)' : 'transparent';
    }
    c?.setAttribute?.('aria-pressed', an ? 'true' : 'false');
  };
  document.querySelectorAll?.('.bk-vero-card')?.forEach(c => setze(c, false));
  const aktiv = rxId ? document.querySelector?.(`.bk-vero-card[data-rx-id="${rxId}"]`) : null;
  if (aktiv) setze(aktiv, true);
}

/** Karte entmarkieren und vergessen: abgewählt, Selbstzahler, anderer Patient, neue Maske. */
export function vergissVerordnungskarte() {
  _merker = null;
  markiereKarte(null);
}

/** Nach einer Datumsänderung: gemerkte Karte lösen (Start zu früh) oder wieder verbinden. */
async function pruefeVerordnungNachStart() {
  const m = _merker;
  const start = terminStart();
  if (!m || (start && Number(String(start).slice(0, 4)) < 2000)) return;   // Jahreszahl noch halb getippt
  if (m.leadId !== maskenWert('bkCustomerId') || m.bookingId !== maskenWert('bk-id') || maskenWert('bkIsSelbstzahler') === '1') return;
  const { ok } = pruefeTerminVoDatum(start, m.rx.ausstellungsdatum);
  const verbunden = maskenWert('bkSelectedRxId');
  if (ok ? !m.wartet || verbunden : verbunden !== m.rx.id || m.bookingId) return;   // bestehender Termin: Feld leeren hieße Bindung lösen
  if (typeof window !== 'undefined') window._bkGewaehlteRx = m.rx;
  // Von Hand gesetzte Serienangaben überschreibt das Wiederverbinden nicht.
  if (ok && !m.vonHand && typeof m.deps.erneut === 'function') await m.deps.erneut(m.rx, m.sessions);
  else await waehleVerordnung(m.rx, m.sessions, { ...m.deps, behalteSerie: m.vonHand });
}

function verdrahteStartPruefung() {
  const start = document.getElementById('bkStart');
  if (!start?.addEventListener || _startVerdrahtet.has(start)) return;
  _startVerdrahtet.add(start);
  for (const art of ['input', 'change']) start.addEventListener(art, () => { pruefeVerordnungNachStart(); });
  const vonHand = (/** @type {any} */ e) => { if (e.isTrusted && _merker) _merker.vonHand = true; };
  for (const id of ['bkAnzahl', 'bkSeriesFields']) {
    for (const art of ['input', 'change']) document.getElementById(id)?.addEventListener?.(art, vonHand);
  }
}

/**
 * Riegel vor dem Anlegen einer Serie: Karte und interne Zuordnung müssen dasselbe sagen.
 * @param {string} rxId  Wert, mit dem die Serie gebunden würde
 * @returns {string} Fehlertext oder '' (auch ohne jede Wahl: Serie ohne Verordnung bleibt erlaubt)
 */
export function serieOhneVerordnung(rxId) {
  if (_merker?.wartet && !rxId && _merker.leadId === maskenWert('bkCustomerId') && maskenWert('bkIsSelbstzahler') !== '1') {
    return 'Verordnung nicht zugeordnet: Der Start liegt vor dem Ausstellungsdatum. Bitte Datum korrigieren oder die Verordnung mit „✕ Abwählen“ lösen.';
  }
  const karte = [...(document.querySelectorAll('.bk-vero-card') || [])].find(c => c.getAttribute?.('aria-pressed') === 'true');
  return karte && karte.dataset.rxId !== rxId
    ? 'Die gewählte Verordnung ist nicht zugeordnet. Bitte die Verordnung noch einmal anklicken.' : '';
}

/**
 * Zeichnet Sitzungspunkte, setzt die verborgenen Felder und meldet über
 * `onDienstleistung` die zur Verordnung passende Leistung nach oben.
 *
 * deps: { escapeHtml, aufDienstleistung(rx), aufAbwahl(), erneut(rx, sessions), behalteSerie }
 */
/** @param {any} rx */
const blankoBuchbar = (rx) => (rx?.is_blanko === true || rx?.rezept_typ === 'blanko') && /^ergo/i.test(String(rx.therapie_bereich || ''))
  && ['confirmed', 'in_therapy'].includes(rx.status);

export async function waehleVerordnung(rx, sessions, deps = {}) {
  const { aufDienstleistung, sb, ownerId, leadId } = deps;

  _merker = { rx, sessions, deps, leadId: maskenWert('bkCustomerId'), bookingId: maskenWert('bk-id'), wartet: false,
    vonHand: _merker?.rx.id === rx.id && _merker.vonHand };
  markiereKarte(rx.id);
  verdrahteStartPruefung();

  const selbstBtn = document.getElementById('bkSelbstzahlerBtn');
  if (selbstBtn) { selbstBtn.style.borderColor = 'var(--border)'; selbstBtn.style.color = 'var(--text-muted)'; }
  setzeWert('bkIsSelbstzahler', '');
  setzeWert('bkSelectedRxId', rx.id);
  const rxFeld = document.getElementById('bkSelectedRxId');
  if (rxFeld?.dataset) delete rxFeld.dataset.offeneEinheiten;
  const serienVorgabe = offen => {
    if (!rxFeld?.dataset || rxFeld.value !== rx.id || !Number.isInteger(offen)) return;
    rxFeld.dataset.offeneEinheiten = String(offen);
    const anzahl = document.getElementById('bkAnzahl');
    if (!deps.behalteSerie && anzahl && document.getElementById('bkSeriesToggle')?.checked) {
      anzahl.value = String(Math.min(offen,52)); anzahl.dispatchEvent(new Event('input'));
    }
  };

  const pickerBlock = document.getElementById('bkSessionPickerBlock');
  const dotsEl = document.getElementById('bkSessionDots');
  const titleEl = document.getElementById('bkSessionPickerTitle');
  const infoEl = document.getElementById('bkSessionPickerInfo');

  const checkDatum = pruefeTerminVoDatum(terminStart(), rx.ausstellungsdatum);
  if (!checkDatum.ok) {
    markiereKarte(null);
    _merker.wartet = true;
    if (infoEl) {
      infoEl.textContent = checkDatum.fehler;
      if (infoEl.style) infoEl.style.color = 'var(--danger,#ef4444)';
    }
    if (pickerBlock) pickerBlock.hidden = false;
    setzeWert('bkSelectedRxId', '');
    setzeWert('bkSelectedSessionId', '');
    if (typeof window !== 'undefined') {
      window._pendingRxSession = null;
      window._bkGewaehlteRx = null;
    }
    return;
  }
  if (infoEl?.style) infoEl.style.color = '';

  if (!pickerBlock || !dotsEl) return;

  const total = rx.anzahl_einheiten || sessions?.length || 0;
  const multiItems = Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.length > 1 ? rx.heilmittel_items : null;
  const hmTitel = formatMultiHeilmittelTitel(rx, deps?.katalog);
  if (titleEl) {
    titleEl.textContent = `${hmTitel}${rx.icd10 ? ' · ' + rx.icd10 : ''} · ${total} Einh.`
      + (rx.frequenz ? ` · ${rx.frequenz}` : '');
  }

  const istPodo = rx?.therapie_bereich === 'podo';

  if (istPodo) {
    dotsEl.innerHTML = '';
    setzeWert('bkSelectedSessionId', '');
    window._pendingRxSession = { prescriptionId: rx.id, podoVordId: rx.id };

    if (sb && ownerId) {
      try {
        const [{ vergeben }, behs] = await Promise.all([ladePodoTermine(sb, { ownerId, vordId: rx.id, leadId }), ladeVerordnungsBehandlungen(sb, { ownerId, vordId: rx.id })]);
        if (rxFeld?.dataset && rxFeld.value !== rx.id) return;   // inzwischen abgewählt oder Start zu früh
        const z = podoBelegung(ausTopf(rx).behandlungseinheiten, vergeben, behs, alsBerlinDatum);
        serienVorgabe(z.offen);
        if (z.offen === 0) {
          if (infoEl) infoEl.textContent = fb('Alle Sitzungen bereits vergeben.');
          window._pendingRxSession = null;
        } else if (z.offen !== null) {
          if (infoEl) infoEl.textContent = `Noch ${z.offen} von ${z.verordnet} Einheiten offen.`;
        } else {
          if (infoEl) infoEl.textContent = 'Termin wird der Verordnung zugeordnet.';
        }
      } catch (e) {
        console.error('[waehleVerordnung] Fehler beim Laden der Podo-Termine:', e);
        if (infoEl) infoEl.textContent = 'Termin wird der Verordnung zugeordnet.';
      }
    } else {
      if (infoEl) infoEl.textContent = 'Termin wird der Verordnung zugeordnet.';
    }
  } else {
    const currentBookingId = deps?.bookingId || (typeof document !== 'undefined' ? document.getElementById('bk-id')?.value : null) || null;
    const verfallen = verfallenText(rx, sessions);
    const sitzungsZiel = verfallen ? 0 : terminZielToplam(rx);
    // Abgesagte belegen keinen Platz: sie verhindern den Ersatz nicht und sind nicht wählbar.
    sessions = planbareSitzungen(rx, aktiveSitzungszeilen(sessions || []));
    let sitzungenFehlen = sessions.length < sitzungsZiel;
    if (sb && !currentBookingId && sitzungenFehlen && !rxGeschlossen(rx) && rx.status !== 'parsed') {
      setzeWert('bkSelectedSessionId', '');
      window._pendingRxSession = null;
      dotsEl.innerHTML = '';
      if (infoEl) infoEl.textContent = fb('Sitzungen werden geladen …');
      pickerBlock.hidden = false;
      const { fehler } = await gleicheSitzungenAb({
        supabase: sb, prescriptionId: rx.id, anzahlEinheiten: rx.anzahl_einheiten,
        status: rx.status, doppelbehandlung: rx.doppelbehandlung, items: rx.heilmittel_items, rx,
      });
      if (!fehler) {
        const { data } = await sb.from('prescription_sessions').select(TERMIN_SITZUNGSFELDER).eq('prescription_id', rx.id);
        sessions = planbareSitzungen(rx, aktiveSitzungszeilen(data || sessions));
        sitzungenFehlen = sessions.length < sitzungsZiel;
      }
      if (document.getElementById('bkSelectedRxId')?.value !== rx.id) return;
    }
    const eigeneSession = currentBookingId
      ? (sessions || []).find(s => s.booking_id && s.booking_id === currentBookingId)
      : null;

    const offeneSessions = (sessions || [])
      .filter(s => (s.status === 'planned' || !s.status) && !s.booking_id)
      .sort((a, b) => a.session_number - b.session_number);
    serienVorgabe(offeneSessions.length);
    const naechste = eigeneSession || offeneSessions[0] || null;

    const hmKuerzelFuerSitzung = (s) => {
      const it = multiItems ? multiItems[s?.heilmittel_index ?? 0] : null;
      return it ? kuerzelAusKatalog(it, deps?.katalog) : (multiItems ? '' : kuerzelAusKatalog(rx, deps?.katalog));
    };

    dotsEl.innerHTML = (sessions || [])
      .slice()
      .sort((a, b) => a.session_number - b.session_number)
      .map(s => {
        const erledigt = s.status === 'done' || s.status === 'completed';
        const geplant = !!s.booking_id && !erledigt;
        const stil = erledigt ? PUNKT_STIL.done : geplant ? PUNKT_STIL.planned : PUNKT_STIL.offen;
        const waehlbar = !erledigt;
        const k = hmKuerzelFuerSitzung(s);
        const kZusatz = k ? ` (${k})` : '';
        return `<button type="button" class="bk-sess-dot" data-sess-id="${s.id}" data-sess-num="${s.session_number}" data-sess-hm="${k}" data-pending="${waehlbar ? '1' : '0'}"
        title="${fb('Sitzung ')}${s.session_number}${kZusatz}: ${stil.titel}"
        style="width:32px;height:32px;border-radius:50%;border:2px ${stil.art} ${stil.rand};background:${stil.fuell};cursor:${waehlbar ? 'pointer' : 'default'};font-size:13px;font-weight:700;color:${stil.text};display:flex;align-items:center;justify-content:center;line-height:1;">
        ${s.session_number}
      </button>`;
      }).join('');

    const waehleSitzung = (s, { istInit = false } = {}) => {
      if (!s) return;
      setzeWert('bkSelectedSessionId', s.id);
      window._pendingRxSession = { sessionId: s.id, prescriptionId: rx.id };
      const k = hmKuerzelFuerSitzung(s);
      const kZusatz = k ? ` (${k})` : '';
      if (infoEl) {
        const nr = sitzungVonMenge(s.session_number, zaehlerMenge(rx) ?? total, ' von ');
        if (istInit && !eigeneSession) {
          infoEl.textContent = `${fb('Nächste: Sitzung ')}${nr}${kZusatz}`;
        } else if (istInit && eigeneSession && s.id === eigeneSession.id) {
          infoEl.textContent = `${fb('Sitzung ')}${nr}${kZusatz}`;
        } else {
          infoEl.textContent = `${fb('Sitzung ')}${nr} ausgewählt${kZusatz}`;
        }
      }
      const punkt = dotsEl.querySelector(`.bk-sess-dot[data-sess-id="${s.id}"]`);
      if (punkt) markiereGewaehltenPunkt(dotsEl, punkt);

      const it = multiItems ? multiItems[s?.heilmittel_index ?? 0] : null;
      const zielObj = it ? {
        ...rx,
        heilmittel: it.bezeichnung || it.code || rx.heilmittel,
        heilmittel_position: it.code || rx.heilmittel_position,
        doppelbehandlung: !!it.doppelbehandlung,
      } : rx;

      if (typeof aufDienstleistung === 'function') {
        aufDienstleistung(zielObj);
      }
    };

    dotsEl.querySelectorAll('.bk-sess-dot').forEach(dot => {
      dot.addEventListener('click', () => {
        if (dot.dataset.pending !== '1') return;
        const targetSess = (sessions || []).find(s => s.id === dot.dataset.sessId);
        if (targetSess) {
          waehleSitzung(targetSess, { istInit: false });
        }
      });
    });

    if (naechste) {
      waehleSitzung(naechste, { istInit: true });
    } else {
      if (infoEl) {
        if (rx.status === 'parsed') infoEl.textContent = 'Die Verordnung ist noch ein Entwurf.';
        else if (verfallen) infoEl.textContent = verfallen;
        else if (sitzungenFehlen || !sessions?.length) infoEl.textContent = fb('Die Sitzungsdaten fehlen. Bitte die Verordnung öffnen und erneut speichern.');
        else infoEl.textContent = fb('Alle Sitzungen bereits vergeben.');
      }
      setzeWert('bkSelectedSessionId', '');
      window._pendingRxSession = null;
      // Blankoverordnung Ergo: keine feste Terminzahl, die Einheit entsteht erst mit diesem Termin (sitzung-bindung.js).
      if (blankoBuchbar(rx) && !verfallen) {
        window._pendingRxSession = { blankoRxId: rx.id };
        if (infoEl) infoEl.textContent = 'Termin wird der Blankoverordnung zugeordnet.';
      }
      if (typeof aufDienstleistung === 'function') aufDienstleistung(rx);
    }
  }

  pickerBlock.hidden = false;
  verdrahteServiceAbweichungWarnung(deps?.toast);
}

export function verdrahteServiceAbweichungWarnung(toastFn) {
  const el = typeof document !== 'undefined' ? document.getElementById('bkService') : null;
  if (!el || el.dataset.abwVerdrahtet === '1') return;
  el.dataset.abwVerdrahtet = '1';
  el.addEventListener('change', (e) => {
    if (typeof window !== 'undefined' && window._pendingRxSession && window._bkErwarteteServiceId && e.target.value !== window._bkErwarteteServiceId) {
      const toast = toastFn || (typeof window !== 'undefined' ? window.showToast : null);
      if (typeof toast === 'function') {
        toast('Achtung: Gewählte Leistung weicht vom Heilmittel der Verordnung ab.', 'warning');
      }
      const hinweis = document.getElementById('bkServiceAusVerordnung');
      if (hinweis) {
        hinweis.textContent = 'Achtung: Gewählte Leistung weicht vom Heilmittel der Verordnung ab.';
        hinweis.hidden = false;
      }
    }
  });
}

function markiereGewaehltenPunkt(dotsEl, dot) {
  dotsEl.querySelectorAll('.bk-sess-dot').forEach(d => { d.style.outline = 'none'; });
  dot.style.outline = '3px solid var(--accent,#b1891b)';
  dot.style.outlineOffset = '2px';
}

function setzeWert(id, wert) {
  const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
  if (el) el.value = wert;
}

/**
 * Blendet die Dienstleistungs-Auswahl aus bzw. wieder ein.
 * Ausgeblendet heisst NICHT „leer": der Wert bleibt gesetzt, weil
 * `bookings.service_id` weiterhin Pflicht ist.
 */
export function zeigeDienstleistungsfeld(sichtbar) {
  const gruppe = typeof document !== 'undefined' ? document.getElementById('bkServiceGroup') : null;
  if (gruppe) gruppe.hidden = !sichtbar;
  const hinweis = typeof document !== 'undefined' ? document.getElementById('bkServiceAusVerordnung') : null;
  if (hinweis) hinweis.hidden = sichtbar;
}

/**
 * Leert die Verordnungsauswahl und verbundene Felder im Termin-Fenster.
 */
export function resetVerordnungFelder() {
  setzeWert('bkSelectedRxId', '');
  setzeWert('bkSelectedSessionId', '');
  if (typeof window !== 'undefined') {
    window._pendingRxSession = null;
    window._bkGewaehlteRx = null;
    window._bkUrspruenglicheVordId = null;
    window._bkErwarteteServiceId = null;
  }
  const pickerBlock = typeof document !== 'undefined' ? document.getElementById('bkSessionPickerBlock') : null;
  if (pickerBlock) pickerBlock.hidden = true;
  vergissVerordnungskarte();
  zeigeDienstleistungsfeld(true);
}

const RX_GESCHLOSSEN = { completed: 'abgeschlossen', billed: 'abgerechnet', cancelled: 'storniert' };
const ABR_GESCHLOSSEN = new Set(['abgerechnet', 'storniert', 'archiviert']);

/**
 * Ist die Verordnung fuer neue Termine/Behandlungen geschlossen? Zwei Achsen:
 * `status` (Physio-Sitzungsbuch) und `abrechnung_status` (Podologie, §302).
 * Eine eingereichte Podo-VO traegt weiter status='confirmed' — nur `status`
 * zu lesen liess sie als aktiv waehlbar (KHS 10.10.2026, 4 Zeilen live).
 * @returns {string|null} Etikett oder null = offen
 */
export function rxGeschlossen(rx) {
  if (!rx) return null;
  if (rx.extern_abgerechnet_am) return 'extern abgerechnet';   // 0181, THEORG o. ä.
  if (RX_GESCHLOSSEN[rx.status]) return RX_GESCHLOSSEN[rx.status];
  const abr = statusAusTopf(rx.abrechnung_status);
  return ABR_GESCHLOSSEN.has(abr) ? abr : null;
}

/**
 * Verordnungen für Termin-Fenster und Termin-Aktionen: die neuesten 5 aktiven,
 * dazu die an den Termin gebundene IMMER als erste — auch wenn sie älter oder
 * schon abgeschlossen ist. Vorher fiel sie aus `.limit(5)` bzw. dem Statusfilter,
 * und man sah nicht, zu welcher Verordnung der Termin gehört (KHS 10.10.2026).
 *
 * @returns {Promise<object[]>}
 */
export async function ladeTerminVerordnungen(sb, { leadId, vordId = null } = {}) {
  if (!sb || !leadId) return [];
  const felder = `${RX_FELDER},doppelbehandlung,prescription_sessions(${TERMIN_SITZUNGSFELDER})`;
  const { data } = await sb
    .from('prescriptions')
    .select(felder)
    .eq('patient_id', leadId)
    .not('status', 'in', '("parsed","completed","billed","cancelled")')
    .is('extern_abgerechnet_am', null)
    .or(PODO_ARBEITSLISTE_OR)   // eingereichte/stornierte nach abrechnung_status auch raus
    .order('created_at', { ascending: false })
    .limit(5);
  const rxs = data || [];
  if (!vordId) return rxs;
  const gebunden = rxs.find(r => r.id === vordId);
  if (gebunden) return [gebunden, ...rxs.filter(r => r !== gebunden)];
  const { data: extra } = await sb
    .from('prescriptions')
    .select(felder)
    .eq('id', vordId)
    .eq('patient_id', leadId)
    .maybeSingle();
  return extra ? [extra, ...rxs] : rxs;
}

/**
 * Lädt unbestätigte Verordnungs-Entwürfe (`status === 'parsed'`) eines Patienten,
 * damit das Termin-Detailpanel auf einen vorhandenen Entwurf hinweist statt zur
 * Doppelanlage aufzufordern (F-11).
 *
 * @returns {Promise<object[]>}
 */
export async function ladePatientenEntwuerfe(sb, { leadId } = {}) {
  if (!sb || !leadId) return [];
  const { data } = await sb
    .from('prescriptions')
    .select('id,status,ausstellungsdatum,anzahl_einheiten,heilmittel,heilmittel_items,diagnosegruppe,therapie_bereich')
    .eq('patient_id', leadId)
    .eq('status', 'parsed')
    .order('created_at', { ascending: false })
    .limit(5);
  return data || [];
}

/**
 * Lädt die aktiven Verordnungen eines Patienten in das Termin-Fenster und
 * wählt bei Bedarf die zum Termin gehörende Verordnung vor.
 *
 * @param {object} sb - Supabase Client
 * @param {object} [params]
 * @param {string|null} [params.leadId] - Patient ID
 * @param {string|null} [params.bookingId] - Termin ID
 * @param {string|null|undefined} [params.bekannteVerordnungId] - Vorab bekannte Verordnungs-ID (z. B. aus Termin)
 * @param {object} [deps] - DOM-Elemente und Callbacks
 */
export async function zeigeVerordnungenFuerTermin(sb, { leadId, bookingId, bekannteVerordnungId } = {}, deps = {}) {
  const veroSection = deps.veroSection ?? (typeof document !== 'undefined' ? document.getElementById('bkVerordnungSection') : null);
  const veroCards = deps.veroCards ?? (typeof document !== 'undefined' ? document.getElementById('bkVeroCards') : null);
  const resetFn = deps.resetFelder || resetVerordnungFelder;

  resetFn?.();

  if (!leadId) {
    if (veroSection) veroSection.hidden = true;
    return;
  }

  let vordId = bekannteVerordnungId;
  if (vordId === undefined && bookingId && sb) {
    const { data } = await sb.from('bookings').select('verordnung_id').eq('id', bookingId).maybeSingle();
    vordId = data?.verordnung_id ?? null;
  }

  // Box-Test 22.11.2026 (Problem 3): Entwürfe (status 'parsed') mitladen. Ohne sie zeigte der
  // Neu-Termin-Dialog „keine aktive Verordnung“, obwohl ein Entwurf existierte — der
  // Entwurfs-Hinweis in rendereVeroKarten gab es bisher nur im Aktionspanel.
  const [rxs, entwuerfe] = await Promise.all([
    ladeTerminVerordnungen(sb, { leadId, vordId }),
    (deps.ladeEntwuerfe || ladePatientenEntwuerfe)(sb, { leadId }).catch(() => []),
  ]);

  const renderFn = deps.rendereVeroKarten || rendereVeroKarten;
  renderFn({
    container: veroCards,
    rxs: rxs || [],
    escapeHtml: deps.escapeHtml || ((s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))),
    onSelect: deps.onSelect,
    onAnlegen: deps.onAnlegen,
    sb, ownerId: deps.ownerId, leadId,
    entwuerfe: entwuerfe || [],
    onEntwurfOeffnen: deps.onEntwurfOeffnen || null,
  });

  if (veroSection) veroSection.hidden = false;

  if (vordId && rxs?.length) {
    const match = rxs.find(r => r.id === vordId);
    if (match && typeof deps.onSelect === 'function') {
      // Nur merken, wenn die Karte sichtbar ist — sonst könnte „Abwählen"
      // eine Bindung lösen, die der Anwender gar nicht gesehen hat.
      if (typeof window !== 'undefined') window._bkUrspruenglicheVordId = vordId;
      await deps.onSelect(match, match.prescription_sessions || []);
    }
    return;
  }

  // Neuer Termin: genau eine offene, passende Verordnung ist vorausgewählt (E6f). Bis dahin kam eine
  // Vorauswahl nur mit bekannter Verordnungs-ID zustande. Einen bestehenden Termin bindet das nie nebenbei.
  if (vordId || bookingId || maskenWert('bk-id') || typeof deps.onSelect !== 'function') return;
  const waehlbar = (rxs || []).filter(r => r.status !== 'parsed' && !rxGeschlossen(r));
  const frei = await Promise.all(waehlbar.map(r => hatFreieEinheit(sb, r, { ownerId: deps.ownerId, leadId })));
  const passend = waehlbar.filter((_, i) => frei[i]);
  if (passend.length !== 1 || maskenWert('bkCustomerId') !== leadId || maskenWert('bkSelectedRxId') || maskenWert('bkIsSelbstzahler') === '1') return;
  await deps.onSelect(passend[0], passend[0].prescription_sessions || []);
}

/** Lässt sich an diese Verordnung noch ein Termin binden? Unklar (Ladefehler) heißt nein. */
async function hatFreieEinheit(sb, rx, { ownerId, leadId }) {
  if (rx.therapie_bereich === 'podo') {
    if (!sb || !ownerId) return false;
    try {
      const [{ vergeben }, behs] = await Promise.all([ladePodoTermine(sb, { ownerId, vordId: rx.id, leadId }), ladeVerordnungsBehandlungen(sb, { ownerId, vordId: rx.id })]);
      return (podoBelegung(ausTopf(rx).behandlungseinheiten, vergeben, behs, alsBerlinDatum).offen ?? 0) > 0;
    } catch (e) { console.warn('[vorauswahl] Podo-Termine:', e); return false; }
  }
  const zeilen = aktiveSitzungszeilen(rx.prescription_sessions || []);
  return zeilen.length < terminZielToplam(rx) || zeilen.some(s => (s.status === 'planned' || !s.status) && !s.booking_id);
}

/**
 * „Abwählen" im Bearbeiten-Fenster. `prefillBookingModal()` verdrahtet den
 * Knopf nur beim Neu-Termin; beim Bearbeiten fehlte der Handler.
 * WeakSet statt Datenattribut: `cloneNode` würde ein Attribut mitkopieren,
 * den Listener aber nicht.
 */
const _abwahlVerdrahtet = new WeakSet();
export function verdrahteAbwahl() {
  const btn = typeof document !== 'undefined' ? document.getElementById('bkVeroDeselect') : null;
  if (!btn || _abwahlVerdrahtet.has(btn)) return;
  _abwahlVerdrahtet.add(btn);
  btn.addEventListener('click', () => {
    setzeWert('bkIsSelbstzahler', '');
    const selbst = document.getElementById('bkSelbstzahlerBtn');
    if (selbst?.style) { selbst.style.borderColor = 'var(--border)'; selbst.style.color = 'var(--text-muted)'; }
    // Ursprüngliche Bindung behalten: sie entscheidet beim Speichern über das Lösen.
    const orig = window._bkUrspruenglicheVordId;
    resetVerordnungFelder();
    window._bkUrspruenglicheVordId = orig;
  });
}

/**
 * Verordnungsbindung beim Speichern eines BESTEHENDEN Termins.
 * Podologie: neu/anders gewählt -> binden; ursprünglich gebunden und jetzt
 * abgewählt -> lösen; unverändert -> nichts schreiben.
 * Physio (Sitzungszeilen) bleibt bewusst unberührt.
 *
 * @param {Function} binde  bindePodoAnTermin (injiziert — vermeidet DOM-Importe)
 * @returns {Promise<null|{ok:boolean, meldung:string}>}
 */
export async function aktualisiereBindungBeimSpeichern(sb, bookingId, { emit, binde } = {}) {
  if (typeof window === 'undefined') return null;
  const pend = window._pendingRxSession;
  if (pend?.blankoRxId) {
    window._pendingRxSession = null;
    return bindeBlankoAnTermin(sb, bookingId, pend.blankoRxId, { emit });
  }
  const gewaehlt = pend?.podoVordId || null;
  const orig = window._bkUrspruenglicheVordId || null;
  const rxFeld = typeof document !== 'undefined' ? document.getElementById('bkSelectedRxId') : null;
  let ergebnis = null;
  if (gewaehlt && gewaehlt !== orig) {
    ergebnis = await binde(sb, bookingId, pend, { emit });
    if (ergebnis.ok) window._bkUrspruenglicheVordId = gewaehlt;
  } else if (!gewaehlt && orig && (rxFeld?.value ?? '') === '') {
    const r = await loeseTermin(sb, { bookingId });
    if (r.ok) {
      window._bkUrspruenglicheVordId = null;
      emit?.('verordnungen:changed');
      ergebnis = { ok: true, meldung: '' };
    } else {
      ergebnis = { ok: false, meldung: `Die Zuordnung zur Verordnung konnte nicht gelöst werden: ${r.fehler}` };
    }
  }
  if (gewaehlt) window._pendingRxSession = null;
  return ergebnis;
}

// ── Rezeptart des Termins ────────────────────────────────────────────────

/**
 * `bookings.rezeptart` haelt fest, WIE ein Termin bezahlt wird:
 * `'selbstzahler'`, `'kassen'` oder leer. Beim Bearbeiten eines bestehenden
 * Termins wurde das Feld bisher bedingungslos geleert und beim Speichern als
 * NULL zurueckgeschrieben — die Markierung ueberlebte also keine einzige
 * Bearbeitung, auch wenn nur die Notiz geaendert wurde.
 *
 * Diese beiden Funktionen sind der Weg hin und zurueck. Sie stehen hier und
 * nicht in `dashboard.js`, weil dort die Verordnungsauswahl ohnehin zu Hause
 * ist und die Datei nicht wachsen darf (tools/check-dashboard-size.sh).
 */

/**
 * Gespeicherte Rezeptart in die Maske uebernehmen.
 *
 * Nur `'selbstzahler'` setzt den Schalter. `'kassen'` haengt an der gewaehlten
 * Verordnung, nicht an diesem Feld — die Karte waehlt `waehleVerordnung()`
 * aus, und die setzt den Schalter selbst wieder zurueck.
 *
 * @param {?string} rezeptart  Wert aus `bookings.rezeptart` (darf fehlen).
 */
export function setzeRezeptartInMaske(rezeptart) {
  setzeWert('bkIsSelbstzahler', rezeptart === 'selbstzahler' ? '1' : '');
}

/**
 * Die Rezeptart, wie sie gerade in der Maske steht — fuer Zwischenschritte,
 * die das Fenster schliessen und wieder oeffnen (Patient neu anlegen).
 *
 * @returns {?string} `'selbstzahler'` oder null.
 */
export function rezeptartAusMaske() {
  const el = typeof document !== 'undefined'
    ? document.getElementById('bkIsSelbstzahler') : null;
  return el?.value === '1' ? 'selbstzahler' : null;
}
