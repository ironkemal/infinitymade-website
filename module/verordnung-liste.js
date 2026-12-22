import { datumDe } from './datum.js?v=20261001a';
/**
 * verordnung-liste.js — die obere Hälfte der Seite „Verordnungen".
 *
 * Kommt aus `dashboard.js` (`loadVerordnungen`) hierher, weil dort zwei Dinge
 * dazukommen mussten und die Datei nicht wachsen darf (Konsey 2026-08-13):
 *
 *   1. Die Nummer neben dem Namen. Bisher stand in der Liste nur „Kemal Demir".
 *      Wer aus zwei Metern auf den Bildschirm sieht, konnte nicht erkennen, um
 *      welche Verordnung desselben Patienten es geht. Jetzt steht dort
 *      `Kemal Demir  1-3` — Patient 1, dessen dritte Verordnung. Dieselbe
 *      Nummer steht auf der Rechnung und im DTA-Datensatz (Feld INV-4), also
 *      ist sie auch das, worüber man mit der Kasse spricht.
 *      Zusammensetzung und Vorrangregel: `module/belegnummer.js`.
 *
 *   2. Der Klick auf die Zeile. Eine gespeicherte Verordnung liess sich nicht
 *      mehr aufmachen; was in der Muster-13-Maske eingetragen worden war, war
 *      nach dem Speichern nur noch auf dem Papier zu finden.
 *
 * Umbau in zwei Hälften (Kemal, 31.08.2026)
 * ─────────────────────────────────────────
 *   „Wir brauchen eine ganz große Reform, wir müssen die Seite in zwei Hälften
 *    teilen. Über der Hälfte soll in der Reihe Nachname, Vorname [stehen],
 *    Datum, Rezeptnummer … dann Status bereit"
 *
 * Diese Datei ist die obere Hälfte: eine Zeile je Verordnung mit genau den
 * genannten Feldern. Die untere Hälfte — Verordnungsdaten, Verschreibung,
 * Termine — steht in `module/verordnung-detail.js`; hier wird sie nur
 * angestossen. Die Auswahl bleibt sichtbar markiert, damit oben und unten
 * erkennbar dasselbe gemeint ist.
 *
 * Beide Töpfe, nicht einer
 * ────────────────────────
 * Bis zum Umbau las diese Seite ausschliesslich `prescriptions` (Physio · Ergo
 * · Logopädie). Für einen Podologen war sie damit LEER — seine Verordnungen
 * liegen in `verordnungen` und waren nur über die Podologie-Abrechnung
 * erreichbar. Genau deshalb kannte die Seite auch die Zustände nicht, nach
 * denen gefragt wurde („in Behandlung" / „bereit zur Abrechnung"): das sind
 * Werte des Podologie-Topfes.
 *
 * Geladen wird über `ladeAktiveVerordnungen` (module/verordnung-uebersicht.js),
 * die beide Töpfe schon zusammenführt — hier praxisweit und ohne Filter auf
 * „läuft noch". Eine vierte Ladefunktion wäre die dritte Stelle gewesen, an der
 * dieselbe Zusammenführung steht.
 */

import { ladeAktiveVerordnungen } from './verordnung-uebersicht.js?v=20261214c1';
import { zuschnittAufbereitet } from './standort-zuschnitt.js?v=20261209i1';
import { statusBadgeGross, bereichBadge, BITTE_PRUEFEN_FARBE, oeffneStatusDialogFuer, verordnungStatusInfo } from './abrechnungsstatus.js?v=20261214c1';
import { leerHtml, fehlerHtml, chipsHtml, sucheHtml, zaehleGruppen, trefferText, balkenHtml, istAltDesign, SYMBOL } from './liste-werkzeug.js?v=20261206lw1';
import { mitFehlerMelder } from './kopf-dokumente.js?v=20261123p3';
import { zeigeVerordnungDetail, verwerfeVerordnungDetailLauf } from './verordnung-detail.js?v=20261222ki1';
import { maskeHeimschicken, istVeraendert } from './verordnung-maske.js?v=20261222h1';
import { darfVerwerfen } from './verwerfen-schutz.js?v=20261214b1';
import { on } from './signal.js?v=20260813';

const SPALTEN = 7;

/**
 * Die aktuell aufgeschlagene Verordnung. Modulweit, weil es genau EINE untere
 * Hälfte gibt; nach dem Neuladen der Liste wird sie wieder markiert, damit ein
 * Speichern die Auswahl nicht wegwirft.
 */
let _auswahl = null;   // { quelle, id } | null

/** Der Zuhörer auf `verordnungen:changed` wird genau einmal registriert. */
let _hoertZu = false;

/**
 * Verordnungsliste laden und zeichnen.
 *
 * @param {object} ctx
 * @param {object} ctx.supabase
 * @param {string} ctx.ownerId
 * @param {(s:string)=>string} ctx.escapeHtml
 * @param {() => void} [ctx.onNeu]  Handler für „+ Neue Verordnung".
 * @param {(o:object) => Promise<any>} [ctx.frage]  Rückfrage-Dialog (`showConfirmModal`).
 * @param {() => (string|null)} [ctx.aktiverStandort]  Standort-Id, wenn getrennt gefiltert werden soll (Phase I).
 */
export async function verordnungenListeLaden(ctx) {
  const { supabase, ownerId, escapeHtml } = ctx;
  const tbody = document.getElementById('vordTbody');
  const empty = document.getElementById('vordListEmpty');
  if (!tbody) return;

  // Erstes Laden: "Lädt…". Ein Neuladen (z.B. nach Zuordnen/Lösen eines
  // Termins, das an dieser Tabelle inhaltlich nichts ändert) dimmt die
  // bestehenden Zeilen statt sie zu leeren — sonst blitzt die ganze Tabelle
  // bei jeder Kleinigkeit weiss auf. Kemal, 04.09.2026.
  if (tbody.dataset.geladen === '1') tbody.style.opacity = '0.45';
  else tbody.innerHTML = `<tr><td colspan="${SPALTEN}" style="text-align:center;padding:20px;color:var(--text-muted)">Lädt…</td></tr>`;

  const btn = document.getElementById('vordNeueBtn');
  if (btn && ctx.onNeu) btn.onclick = ctx.onNeu;

  // Wer schreibt, meldet — hier wird zugehört. Ändert jemand die verordnete
  // Menge in der unteren Hälfte oder den Status aus der Patientenliste heraus,
  // zieht die Liste von selbst nach, statt bis zum nächsten Panelwechsel das
  // Alte zu zeigen. Einmal registrieren, nicht bei jedem Laden.
  if (!_hoertZu) {
    _hoertZu = true;
    on('verordnungen:changed', () => {
      if (document.getElementById('vordTbody')?.isConnected) verordnungenListeLaden(ctx);
    });
    // Der Stift in der Termine-Spalte (module/verordnung-detail.js) öffnet den
    // Terminbearbeiten-Dialog aus dashboard.js — der schreibt an `bookings`,
    // nicht an `verordnungen:changed`. Ohne diesen Zuhörer zeigte die
    // aufgeschlagene Verordnung nach dem Speichern weiter den alten Termin,
    // bis man sie manuell neu öffnete.
    on('bookings:changed', () => {
      // Nicht, während jemand in der eingebetteten Maske tippt: das
      // Neuzeichnen holt den Stand aus der Datenbank und würde die noch nicht
      // gespeicherte Eingabe wegwerfen. Das Signal kommt auch aus der
      // Realtime-Verbindung, also durch eine ANDERE Person am Kalender — dann
      // hätte man seine Eingabe ohne eigenes Zutun verloren.
      if (istVeraendert()) return;
      if (_auswahl && document.getElementById('vordDetailContent')?.isConnected) {
        oeffne({ supabase: ctx.supabase, escapeHtml: ctx.escapeHtml, quelle: _auswahl.quelle, id: _auswahl.id, rolle: ctx.rolle, apiBase: ctx.apiBase, frage: ctx.frage });
      }
    });
  }
  // Einmal verdrahten, nicht bei jedem Laden erneut — sonst sammeln sich
  // Handler auf demselben Knopf an.
  const zu = document.getElementById('vordDetailClose');
  if (zu && !zu.dataset.verdrahtet) {
    zu.dataset.verdrahtet = '1';
    zu.addEventListener('click', async () => { if (await darfMaskeVerlassen(ctx.frage)) auswahlAufheben(escapeHtml); });
  }

  // Ladefehler sichtbar machen (Seiten-Feinschliff 06.12.2026): Der gemeinsame
  // Lader macht aus einem Fehler je Topf still `[]` — die Seite sah dann aus wie
  // „keine Verordnungen". Derselbe zählende Client wie in der Kopfsuche.
  const alt = istAltDesign();
  const melder = mitFehlerMelder(supabase);
  // Phase I: Standort-Zuschnitt wie Podologie-Abrechnung/Fristen (KARARLAR 28.08.: praxisweit, getrennt nur auf Wunsch;
  // Zeilen ohne Patient/Standort bleiben überall sichtbar).
  const roh = await ladeAktiveVerordnungen(alt ? melder.client : supabase, { ownerId, nurAktive: false });
  const liste = zuschnittAufbereitet(roh, ctx.aktiverStandort?.());

  const neuLaden = () => verordnungenListeLaden(ctx);
  const ladefehler = melder.fehler();
  ladeHinweis(alt && ladefehler && liste.length ? tbody : null, neuLaden);
  if (alt && ladefehler && !liste.length) {
    ladefehlerZeigen(tbody, empty, neuLaden);
    return;
  }
  kopfZahl(alt && liste.length ? liste.length : null);
  if (alt) {
    // Leere Liste: kein Tabellenkopf ohne Zeilen und keine untere Hälfte ohne
    // etwas zum Aufschlagen — nur der Leerzustand mit dem nächsten Schritt.
    const wrap = /** @type {HTMLElement|null} */ (tbody.closest('.table-wrap'));
    if (wrap) wrap.hidden = !liste.length;
    const detail = document.getElementById('vordDetailPanel');
    if (detail) detail.hidden = !liste.length;
  }

  if (!liste.length) {
    tbody.innerHTML = '';
    tbody.style.opacity = '';
    delete tbody.dataset.geladen;
    werkzeugleisteEntfernen();
    if (empty) {
      // Alt-Design: Leerzustand mit nächstem Schritt statt einer toten Zeile
      // (HANDWERK-LOGIK Regel 7). Der Knopf löst denselben Weg aus wie der Kopf.
      if (alt) {
        empty.innerHTML = leerHtml({ text: 'Noch keine Verordnungen erfasst.', symbol: 'dokument',
          aktion: ctx.onNeu ? { schluessel: 'neu', label: 'Verordnung erfassen' } : undefined });
        empty.querySelector('[data-hw-aktion="neu"]')?.addEventListener('click', () => ctx.onNeu?.());
      }
      empty.hidden = false;
    }
    return;
  }
  if (empty) empty.hidden = true;

  tbody.innerHTML = liste.map(v => (alt ? zeileHtmlAlt(v, escapeHtml) : zeileHtml(v, escapeHtml))).join('');
  tbody.style.opacity = '';
  tbody.dataset.geladen = '1';
  if (alt) werkzeugleisteMontieren(tbody, liste);
  else sucheMontieren(tbody);

  tbody.querySelectorAll('.vord-row').forEach(row => {
    const auf = async () => {
      if (!await darfMaskeVerlassen(ctx.frage)) return;
      await oeffne({ supabase, escapeHtml, quelle: row.dataset.quelle, id: row.dataset.vordId, rolle: ctx.rolle, apiBase: ctx.apiBase, frage: ctx.frage });
      detailInsBild();
    };
    row.addEventListener('click', auf);
    // Tastatur: Zeile ist fokussierbar (tabindex im Alt-Design), Enter/Leertaste öffnet.
    row.addEventListener('keydown', (e) => {
      if (e.target !== row || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      auf();
    });
  });
  // Ops #310: Statuswechsel direkt aus der Zeile, ohne die Verordnung zu
  // öffnen — stopPropagation sonst würde derselbe Klick zusätzlich `oeffne()`
  // auslösen (dieselbe Zeile trägt beide Listener). Kein eigener Reload nötig:
  // `setzeStatus()` sendet `verordnungen:changed`, und diese Seite hört schon
  // darauf (oben, `on('verordnungen:changed', …)`).
  tbody.querySelectorAll('.vord-status-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      oeffneStatusDialogFuer(btn.dataset.vordId, { supabase })
        .catch(err => console.error('[verordnung-liste] Status:', err.message));
    });
  });

  // Nach einem Neuladen die vorherige Auswahl wieder anzeichnen. Ohne das
  // stünde unten weiter eine Verordnung, die oben nicht mehr markiert ist.
  if (_auswahl || istAltDesign()) markiere(_auswahl);
}

function zeileHtml(v, esc) {
  const datum = v.datum ? datumDe(v.datum) : '—';
  const gewaehlt = _auswahl && _auswahl.id === v.id && _auswahl.quelle === v.quelle;
  // Ops-Kart #269: Verordnungen mit offenen „Bitte prüfen"-Befunden (siehe
  // module/verordnung-uebersicht.js `pruefeZeile`) fallen als Zeile auf.
  const bittePruefen = !!v.pruefung?.bittePruefen;

  // Ohne Belegnummer bleibt die Zelle leer statt „—": eine Verordnung ohne
  // Patientenakte hat wirklich keine Nummer (der Trigger vergibt sie erst mit
  // `lead_id`), und ein Platzhalter läse sich wie eine vorhandene.
  const nummer = v.nummerText
    ? `<code style="font-size:12px;color:var(--text-main);">${esc(v.nummerText)}</code>`
    : `<span style="font-size:11px;color:var(--warning,#f59e0b);" title="Diese Verordnung hängt an keiner Patientenakte — deshalb vergibt die Datenbank keine Nummer.">ohne Akte</span>`;

  const zaehler = v.verordnet
    ? `${v.erbracht} / ${v.verordnet}`
    : '—';

  // Das Ausrufezeichen nennt seinen Grund. „Bitte prüfen" allein war die
  // Beschwerde vom 06.09.2026: „sadece hata var deyip bırakması bir işe
  // yaramıyor". Die ausführliche Fassung — mit Quelle und am richtigen Feld —
  // steht in der aufgeschlagenen Verordnung darunter.
  const name = bittePruefen
    ? `<span title="${esc(pruefTitel(v.pruefung))}">⚠ ${esc(v.nachname || '—')}</span>`
    : esc(v.nachname || '—');

  return `<tr class="vord-row${gewaehlt ? ' vord-row-gewaehlt' : ''}"
      data-vord-id="${esc(v.id)}" data-quelle="${esc(v.quelle)}"
      style="cursor:pointer;${bittePruefen ? `border-left:3px solid ${BITTE_PRUEFEN_FARBE};` : ''}${gewaehlt ? 'background:var(--bg-card);' : ''}"
      title="${bittePruefen ? esc(pruefTitel(v.pruefung)) : 'Verordnung öffnen'}">
    <td style="font-weight:600;color:${bittePruefen ? BITTE_PRUEFEN_FARBE : 'var(--text-main)'};">${name}</td>
    <td style="color:var(--text-main);">${esc(v.vorname || '—')}</td>
    <td style="white-space:nowrap;">${datum}</td>
    <td style="white-space:nowrap;">${nummer}</td>
    <td>${bereichBadge(v.quelle)}</td>
    <td style="text-align:center;white-space:nowrap;color:var(--text-muted);">${zaehler}</td>
    <td>${v.entwurf ? statusBadgeGross('physio', 'parsed') : v.quelle === 'podologie' && v.status !== 'extern_abgerechnet'
      ? `<button type="button" class="vord-status-btn" data-vord-id="${esc(v.id)}" title="Abrechnungsstatus ändern"
           style="background:none;border:0;padding:0;cursor:pointer;">${statusBadgeGross(v.quelle, v.status)}</button>`
      : statusBadgeGross(v.quelle, v.status)}</td>
  </tr>`;
}

/**
 * Zeile im alten Design (Seiten-Feinschliff 06.12.2026): dieselben Spalten und
 * Daten wie `zeileHtml`, aber ohne Inline-Stile, mit Einheiten-Balken, einer
 * kompakten Status-Pille (Farbe bleibt die des Zustands — Kemals Farbregel,
 * abrechnungsstatus.js) und Tastaturbedienung. Das neue Design behält
 * `zeileHtml` unverändert.
 */
function zeileHtmlAlt(v, esc) {
  const datum = v.datum ? datumDe(v.datum) : '—';
  const gewaehlt = _auswahl && _auswahl.id === v.id && _auswahl.quelle === v.quelle;
  const bittePruefen = !!v.pruefung?.bittePruefen;
  const nummer = v.nummerText
    ? `<span class="hw-mono">${esc(v.nummerText)}</span>`
    : '<span class="hw-pille hw-pille-bernstein" title="Diese Verordnung hängt an keiner Patientenakte — deshalb vergibt die Datenbank keine Nummer.">ohne Akte</span>';
  const name = bittePruefen
    ? `<span class="vord-pruefen-name">${SYMBOL.warnung}${esc(v.nachname || '—')}</span>`
    : esc(v.nachname || '—');
  const pille = statusPille(v);
  const status = v.entwurf || v.quelle !== 'podologie' || v.status === 'extern_abgerechnet'
    ? pille
    : `<button type="button" class="vord-status-btn hw-pille-knopf" data-vord-id="${esc(v.id)}" title="Abrechnungsstatus ändern">${pille}</button>`;
  const klassen = ['vord-row', gewaehlt ? 'vord-row-gewaehlt' : '', bittePruefen ? 'vord-row-pruefen' : ''].filter(Boolean).join(' ');
  return `<tr class="${klassen}" tabindex="0"
      data-vord-id="${esc(v.id)}" data-quelle="${esc(v.quelle)}"
      data-gruppe="${esc(statusGruppe(v))}" data-pruefen="${bittePruefen ? '1' : ''}"
      title="${bittePruefen ? esc(pruefTitel(v.pruefung)) : 'Verordnung öffnen'}">
    <td class="vord-name">${name}</td>
    <td>${esc(v.vorname || '—')}</td>
    <td class="hw-zahl-links">${datum}</td>
    <td>${nummer}</td>
    <td>${bereichBadge(v.quelle)}</td>
    <td>${balkenHtml(v.erbracht, v.verordnet)}</td>
    <td>${status}</td>
  </tr>`;
}

/** Gruppenname einer Zeile für die Filter-Chips = sichtbarer Statustext. */
function statusGruppe(v) {
  const s = verordnungStatusInfo(v.entwurf ? 'physio' : v.quelle, v.entwurf ? 'parsed' : v.status);
  return s ? s.label : 'Ohne Status';
}

/** Kompakte Status-Pille: 22 px, Farbe des Zustands, kein Rahmen (Regel 5). */
function statusPille(v) {
  const s = verordnungStatusInfo(v.entwurf ? 'physio' : v.quelle, v.entwurf ? 'parsed' : v.status);
  if (!s) return '<span class="hw-leise">—</span>';
  const attr = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<span class="hw-pille" title="${attr(s.hilfe)}" style="color:${attr(s.farbe)};background:${attr(s.bg)};">${attr(s.kurz || s.label)}</span>`;
}

let _chip = 'alle';

/** Zähler neben „Verordnungen" im Seitenkopf (nur Alt-Design; `null` entfernt ihn). */
function kopfZahl(anzahl) {
  const h2 = document.querySelector('#panel-verordnungen .panel-header h2');
  if (!h2) return;
  let z = h2.querySelector('.hw-kopf-zahl');
  if (anzahl === null || anzahl === undefined) { z?.remove(); return; }
  if (!z) {
    z = document.createElement('span');
    z.className = 'hw-kopf-zahl';
    h2.appendChild(z);
  }
  z.textContent = String(anzahl);
}

function werkzeugleisteEntfernen() {
  document.getElementById('vordWerkzeug')?.remove();
}

/**
 * Nichts geladen und ein Fehler: Fehlerzeile mit „Erneut laden" statt des
 * Leerzustands „Noch keine Verordnungen" (das wäre eine falsche Aussage).
 */
function ladefehlerZeigen(tbody, empty, neuLaden) {
  kopfZahl(null);
  werkzeugleisteEntfernen();
  tbody.innerHTML = '';
  tbody.style.opacity = '';
  delete tbody.dataset.geladen;
  const wrap = /** @type {HTMLElement|null} */ (tbody.closest('.table-wrap'));
  if (wrap) wrap.hidden = true;
  const detail = document.getElementById('vordDetailPanel');
  if (detail) detail.hidden = true;
  if (!empty) return;
  empty.innerHTML = fehlerHtml('Verordnungen konnten nicht geladen werden. Bitte Verbindung prüfen.');
  empty.querySelector('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => { neuLaden(); });
  empty.hidden = false;
}

/**
 * Teilweise geladen (ein Topf fehlt): Liste zeigen, aber darüber sagen, dass
 * sie unvollständig ist. `tbody = null` entfernt den Hinweis.
 */
function ladeHinweis(tbody, neuLaden) {
  document.getElementById('vordLadeHinweis')?.remove();
  const wrap = tbody?.closest('.table-wrap');
  if (!wrap) return;
  const box = document.createElement('div');
  box.id = 'vordLadeHinweis';
  box.innerHTML = fehlerHtml('Nicht alle Verordnungen konnten geladen werden. Die Liste ist unvollständig.');
  box.querySelector('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => { neuLaden(); });
  wrap.before(box);
}

/**
 * Werkzeugleiste im alten Design: Suche (dieselbe `#vordSuche`, die das neue
 * Design hat — Proben kennen sie) + Chips „Alle · Bitte prüfen · je Status".
 * Gefiltert werden die gezeichneten Zeilen, keine zweite Laderegel.
 */
function werkzeugleisteMontieren(tbody, liste) {
  const wrap = tbody.closest('.table-wrap');
  if (!wrap) return;
  const pruefen = liste.filter(v => v.pruefung?.bittePruefen).length;
  const gruppen = zaehleGruppen(liste, statusGruppe).sort((a, b) => b.anzahl - a.anzahl);
  const chips = [
    { schluessel: 'alle', label: 'Alle', anzahl: liste.length },
    ...(pruefen ? [{ schluessel: 'pruefen', label: 'Bitte prüfen', anzahl: pruefen, warn: true }] : []),
    ...gruppen.map(g => ({ schluessel: 'g:' + g.schluessel, label: g.schluessel, anzahl: g.anzahl })),
  ];
  if (!chips.some(c => c.schluessel === _chip)) _chip = 'alle';

  let leiste = document.getElementById('vordWerkzeug');
  if (!leiste) {
    leiste = document.createElement('div');
    leiste.id = 'vordWerkzeug';
    leiste.className = 'hw-toolbar';
    leiste.innerHTML = sucheHtml({ id: 'vordSuche', platzhalter: 'Name, Datum oder Nummer', label: 'Verordnungen durchsuchen', wert: _suche })
      + '<div class="hw-chips" role="group" aria-label="Nach Status filtern"></div>'
      + '<span id="vordSucheInfo" class="hw-treffer" aria-live="polite"></span>';
    wrap.before(leiste);
    const feld = /** @type {HTMLInputElement} */ (leiste.querySelector('#vordSuche'));
    feld.addEventListener('input', () => { _suche = feld.value; sucheAnwenden(tbody); });
    leiste.querySelector('.hw-chips')?.addEventListener('click', (e) => {
      const chip = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-chip]'));
      if (!chip) return;
      _chip = chip.dataset.chip || 'alle';
      leiste.querySelectorAll('[data-chip]').forEach(c => c.setAttribute('aria-pressed', String(c === chip)));
      sucheAnwenden(tbody);
    });
  }
  const chipBox = leiste.querySelector('.hw-chips');
  if (chipBox) chipBox.innerHTML = chipsHtml(chips, _chip);
  sucheAnwenden(tbody);
}

/**
 * Der Tooltip der markierten Zeile: WAS nicht stimmt, nicht nur DASS.
 *
 * Höchstens vier Punkte — ein Tooltip mit zehn Zeilen wird nicht gelesen, und
 * die vollständige Liste steht ohnehin unten an den Feldern.
 */
// V9.11 (physio-Bildabnahme 17.11.2026: „Suche und Filter gibt es nicht“): Suche nur im neuen Design.
// Filtert die gezeichneten Zeilen nach ihrem sichtbaren Text (Name, Datum, Belegnummer, Status) —
// keine zweite Suchregel neben der Kopfsuche. Der Begriff überlebt das Neuladen nach `verordnungen:changed`.
let _suche = '';
function sucheAnwenden(tbody) {
  const q = _suche.trim().toLowerCase();
  let treffer = 0;
  const zeilen = tbody.querySelectorAll('tr.vord-row');
  for (const tr of zeilen) {
    const el = /** @type {HTMLElement} */ (tr);
    const chipPasst = _chip === 'alle'
      || (_chip === 'pruefen' && el.dataset.pruefen === '1')
      || (_chip.startsWith('g:') && el.dataset.gruppe === _chip.slice(2));
    const passt = chipPasst && (!q || tr.textContent.toLowerCase().includes(q));
    el.hidden = !passt;
    if (passt) treffer++;
  }
  const info = document.getElementById('vordSucheInfo');
  if (!info) return;
  if (document.getElementById('vordWerkzeug')) info.textContent = trefferText(treffer, zeilen.length, 'Verordnungen');
  else info.textContent = q ? (treffer ? `${treffer} Treffer` : 'Keine Verordnung passt zur Suche.') : '';
}
function sucheMontieren(tbody) {
  if (document.documentElement.dataset.design !== 'neu') return;
  let feld = document.getElementById('vordSuche');
  if (!feld) {
    const wrap = tbody.closest('.table-wrap');
    if (!wrap) return;
    const box = document.createElement('div');
    box.className = 'vord-suche';
    box.innerHTML = '<input type="search" id="vordSuche" placeholder="Suchen: Name, Datum oder Nummer" aria-label="Verordnungen durchsuchen" autocomplete="off"><span id="vordSucheInfo" class="vord-suche-info" aria-live="polite"></span>';
    wrap.before(box);
    feld = /** @type {HTMLInputElement} */ (box.querySelector('input'));
    feld.value = _suche;
    feld.addEventListener('input', () => { _suche = feld.value; sucheAnwenden(tbody); });
  }
  sucheAnwenden(tbody);
}

function pruefTitel(pruefung) {
  const befunde = Array.isArray(pruefung?.befunde) ? pruefung.befunde : [];
  if (!befunde.length) return 'Bitte prüfen — zum Öffnen klicken.';
  const zeilen = befunde.slice(0, 4).map(b => `• ${b.text}`);
  if (befunde.length > 4) zeilen.push(`• … und ${befunde.length - 4} weitere`);
  return ['Bitte prüfen:', ...zeilen, '', 'Zum Öffnen und Korrigieren klicken.'].join('\n');
}

/**
 * M-12 (Live-Gesamttest 10.12.2026): unter der Liste öffnete das Detail oft außerhalb des
 * Bildschirms. Nur nach einem Klick — das Neuladen über Realtime darf die Seite nicht verschieben.
 * Steht das Detail schon sichtbar daneben (Raster ab 1280 px), passiert nichts.
 */
function detailInsBild() {
  const el = document.getElementById('vordDetailPanel');
  if (!el || el.hidden) return;
  const oben = el.getBoundingClientRect().top;
  if (oben >= 0 && oben < window.innerHeight * 0.6) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Eine Verordnung in der unteren Hälfte aufschlagen. */
function oeffne({ supabase, escapeHtml, quelle, id, rolle, apiBase, frage = null }) {
  _auswahl = { quelle, id };
  markiere(_auswahl);
  return zeigeVerordnungDetail({
    supabase,
    quelle,
    verordnungId: id,
    titel: document.getElementById('vordDetailName'),
    inhalt: document.getElementById('vordDetailContent'),
    escapeHtml,
    rolle,
    apiBase,
    frage,   // F12: Rückfrage im Therapiebericht
    // Nur hier: die untere Hälfte trägt die Muster-13-Maske selbst, gefüllt
    // und änderbar (Kemal, 06.09.2026). In der Patientenakte bleibt es bei
    // der Leseansicht — es gibt nur EIN Exemplar der Maske.
    bearbeitbar: true,
  });
}

/**
 * V2.09b (13.11.2026): Sprung aus der Inhaber-Dokumentsuche der Kopfleiste (module/kopf-dokumente.js).
 * Nur eine Hülle um `oeffne` — kein zweiter Detailweg (fonksiyon-ustasi). Rolle/Scope prüft der Aufrufer vorher
 * (guvenlik: kein window-Global). Ungespeicherte Eingaben in der Maske werden nicht verworfen.
 * @returns {boolean} false, wenn nicht geöffnet
 */
export function oeffneVerordnungAusSuche({ supabase, escapeHtml, quelle, id, rolle, apiBase }) {
  if (!['physio', 'podologie'].includes(quelle) || !id || istVeraendert()) return false;
  Promise.resolve(oeffne({ supabase, escapeHtml, quelle, id, rolle, apiBase })).then(detailInsBild);
  return true;
}

/** B-16: ein Klick auf eine andere Zeile verwarf die angefangene Änderung ohne Rückfrage. */
async function darfMaskeVerlassen(frage) {
  return !istVeraendert() || await darfVerwerfen(frage, 'Die Änderung an der geöffneten Verordnung');
}

function auswahlAufheben(esc) {
  _auswahl = null;
  markiere(null);
  const titel = document.getElementById('vordDetailName');
  const inhalt = document.getElementById('vordDetailContent');
  verwerfeVerordnungDetailLauf(inhalt);
  // Die Maske steht in diesem Bereich — sie muss RAUS, bevor `innerHTML` ihn
  // leert, sonst ist das einzige Exemplar weg (siehe verordnung-maske.js).
  if (inhalt?.querySelector('#rzMaskeWrap')) maskeHeimschicken();
  if (titel) titel.textContent = 'Verordnung';
  if (inhalt) {
    inhalt.innerHTML = '<span style="color:var(--text-muted);">Wählen Sie oben eine Verordnung aus.</span>';
    // Sonst dimmt zeigeVerordnungDetail() beim nächsten Öffnen diesen Hinweis-
    // text, statt "Lade…" zu zeigen — er zählt nicht als „schon geladener Inhalt".
    delete inhalt.dataset.geladen;
  }
}

function markiere(auswahl) {
  document.querySelectorAll('#vordTbody .vord-row').forEach(r => {
    const treffer = !!auswahl && r.dataset.vordId === auswahl.id && r.dataset.quelle === auswahl.quelle;
    r.classList.toggle('vord-row-gewaehlt', treffer);
    r.style.background = treffer && !istAltDesign() ? 'var(--bg-card)' : '';
  });
  // „Schließen" ergibt nur Sinn, wenn etwas aufgeschlagen ist (Alt-Design).
  const zu = document.getElementById('vordDetailClose');
  if (zu && istAltDesign()) zu.hidden = !auswahl;
}
