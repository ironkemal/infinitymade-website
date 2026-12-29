/**
 * heilmittel-zeilen-ui.js — Dynamische Heilmittelzeilen in Muster 13 (Ops #202).
 *
 * Verwaltet bis zu drei vorrangige Heilmittelzeilen für Physiotherapie und
 * Ergotherapie (HeilM-RL § 12 Abs. 2 S. 1) und Logopädie (§ 12 Abs. 8: verschiedene Zeiten, Einzel und Gruppe).
 *
 * Regeln:
 * - Zeile 1 (#rzHm, #rzAnzahl) bleibt immer bestehen.
 * - Zeilen 2 und 3 werden dynamisch vor der Ergänzendes-Heilmittel-Zeile eingefügt.
 * - Jede Zeile besitzt Heilmittel-Katalogsuche, Anzahl-Feld und Doppelbehandlung-Checkbox.
 * - Bei nur einer Zeile wird die bestehende #rzDoppel-Checkbox in den Optionen genutzt.
 * - Bei >= 2 Zeilen erhält jede Zeile ihre eigene Doppelbehandlung-Option.
 * - Touch-Ziele min. 44px, Tastaturnavigation per Enter.
 */

'use strict';

import { attachHeilmittelSearch } from '../katalog-suche.js?v=20261228za';
import { heilmittelKatalogVorschlaege, heilmittelAuswahlUebernehmen } from './verordnung-podo.js?v=20261228za';
import { normalizeBereich } from './heilmittel-zeilen.js?v=20261228za';
import { istKasse } from './rezeptart.js?v=20261006a';
import { LOGO_TEXT, diagnosetextZaehler, logoDiagnosetext, logoZeile, nurEinzelText, zahnarztGruppe, zahnarztSperrgrund } from './logo-zeilen-regeln.js?v=20261228za';

let _tableEl = null;
let _addBtnEl = null;
let _extraLinesWrap = null;
let _bereichFn = () => 'physio';
let _onAenderung = null;
let _supabase = null;

function $(id) {
  return document.getElementById(id);
}

/** Fachbereich der Praxis. Geht es um Logopädie, gilt das Kreuz auf der Verordnung (auch in Praxen mit mehreren Bereichen). */
function bereichJetzt() {
  const praxis = _bereichFn ? _bereichFn() : '';
  const kreuz = $('rzTherapieBereich')?.value;
  return kreuz && [kreuz, praxis].some((b) => normalizeBereich(b) === 'logo') ? kreuz : praxis;
}

const istLogo = () => normalizeBereich(bereichJetzt()) === 'logo';

/** Warum ein Vorschlag der Heilmittelsuche nicht wählbar ist (SPZ, SCZ, OFZ: keine Gruppe). Zuerst benutzt: Heilmittelfelder der Maske. */
export const heilmittelSperrgrund = (it) => (istLogo() ? zahnarztSperrgrund($('rzDg')?.value, { code: it?.code, bezeichnung: it?.label }) : '');

/** Logopädie: Steht statt eines ICD-Codes ein Diagnosetext da, fehlt nichts. Zuerst benutzt: saveRezept() in dashboard.js. */
export const diagnosetextStattIcd = () => istLogo() && !!logoDiagnosetext([$('rzIcd')?.value, $('rzIcd2')?.value], $('rzDiagnoseText')?.value);

/** Zeichenzähler unter dem Diagnosetext: nur Logopädie, Kasse, ohne ICD. */
function zeigeDiagnosetextZaehler() {
  const feld = $('rzDiagnoseText');
  if (!feld) return;
  const z = istLogo() && istKasse($('rzMaskeWrap')?.dataset?.rezeptart) ? diagnosetextZaehler([$('rzIcd')?.value, $('rzIcd2')?.value], feld.value) : null;
  setzeHinweis(feld, z?.text || '');
}

function istMehrfachErlaubt() {
  return ['physio', 'ergo', 'logo'].includes(normalizeBereich(bereichJetzt()));
}

/** Zeile n: Textfeld und verstecktes Positionsfeld. */
const zeilenFelder = (n) => ({ hm: $(n > 1 ? `rzHm${n}` : 'rzHm'), pos: $(n > 1 ? `rzHmPosition${n}` : 'rzHmPosition') });

/** `minuten_angenommen` merkt sich die Zeile am Positionsfeld: Auf der Verordnung stand keine Zeit, es gelten 30 Minuten. */
function merkeAngenommen(pos, ja) {
  if (!pos?.dataset) return;
  if (ja) pos.dataset.minutenAngenommen = '1';
  else delete pos.dataset.minutenAngenommen;
}
const angenommen = (pos) => istLogo() && pos?.dataset?.minutenAngenommen === '1' && !!pos.value;

/** Text unter ein Heilmittelfeld schreiben; ohne Text verschwindet er. */
function setzeHinweis(feld, text) {
  const zelle = feld?.parentElement;
  if (!zelle?.querySelector) return;
  let el = zelle.querySelector('.m13-hm-hinweis');
  if (!el) {
    if (!text) return;
    el = document.createElement('div');
    el.className = 'm13-hm-hinweis';
    el.setAttribute('role', 'status');
    zelle.appendChild(el);
  }
  el.textContent = text;
  el.hidden = !text;
}

/**
 * Logopädie: an jeder Zeile zeigen, wenn die Behandlungszeit angenommen ist oder geklärt werden muss, und das Feld für
 * ein ergänzendes Heilmittel weglassen (gibt es dort nicht; ein vorhandener Wert bleibt sichtbar und löschbar).
 * Warum: Die Praxis sieht sofort, was in die Kassendatei geht. Zuerst benutzt: aktualisiereAddBtnSichtbarkeit().
 */
function zeigeLogoAngaben() {
  const logo = istLogo();
  const dg = String($('rzDg')?.value || '').trim().toUpperCase();
  zeigeDiagnosetextZaehler();
  for (let n = 1; n <= anzahlZeilen(); n++) {
    const { hm, pos } = zeilenFelder(n);
    const z = logo && hm?.value ? logoZeile({ code: pos?.value, bezeichnung: hm.value, minuten_angenommen: angenommen(pos) }) : null;
    setzeHinweis(hm, !z ? '' : z.gruppe && zahnarztGruppe(dg) ? nurEinzelText(dg) : z.klaerung ? LOGO_TEXT[z.klaerung] : z.angenommen ? LOGO_TEXT.zeitAngenommen : '');
    // Am Handy ist das Ende des Textes abgeschnitten; ohne Zeit in der Überschrift sähen alle Zeilen gleich aus.
    const cap = hm?.parentElement?.querySelector?.('.m13-cap');
    if (cap && (logo || cap.dataset.zeit)) {
      cap.dataset.zeit = z?.minuten ? ` · ${z.gruppe ? 'Gruppe' : 'Einzel'} ${z.minuten} Min` : z?.gruppe ? ' · Gruppe' : '';
      cap.textContent = `${n > 1 ? `${n}. ` : ''}Heilmittel${cap.dataset.zeit}`;
    }
  }
  const erg = $('rzHmErgZeile');
  if (!erg) return;
  const belegt = ['rzHmErg', 'rzHmErgPosition', 'rzAnzahlErg'].some((id) => $(id)?.value);
  erg.hidden = logo && !belegt; // nicht style.display: das setzt die Podologie (verordnung-podo.js) für alle Bereiche zurück
  setzeHinweis($('rzHmErg'), logo && belegt ? LOGO_TEXT.ergaenzend : '');
}

/** Von Hand geänderter Logo-Text: Die Positionsnummer gehörte zum alten Text. */
function beiEingabe(e) {
  const m = /^rzHm(\d?)$/.exec(e.target?.id || '');
  if (!m || !istLogo()) return;
  const { hm, pos } = zeilenFelder(Number(m[1]) || 1);
  if (hm.dataset.hmStand === undefined || hm.value === hm.dataset.hmStand) return;
  hm.dataset.hmStand = hm.value;
  if (pos) pos.value = '';
  merkeAngenommen(pos, false);
}

/** Zeile fertig: weiter zum nächsten Feld. Logopädie hat kein ergänzendes Heilmittel. */
const nachDenZeilen = () => (istLogo() ? $('rzFreq') : $('rzHmErg'))?.focus();

function anzahlZeilen() {
  const extras = _extraLinesWrap ? _extraLinesWrap.querySelectorAll('.m13-hmline-extra').length : 0;
  return 1 + extras;
}

export function aktualisiereAddBtnSichtbarkeit() {
  zeigeLogoAngaben();
  const btnWrap = $('rzHmAddLineWrap');
  if (!btnWrap) return;
  const erlaubt = istMehrfachErlaubt();
  const count = anzahlZeilen();
  btnWrap.style.display = (erlaubt && count < 3) ? 'block' : 'none';

  // Doppelbehandlung-Anzeige für Zeile 1 umschalten
  const d1Wrap = $('rzHmRow1DoppelWrap');
  const d1Placeholder = $('rzHmRow1DelPlaceholder');
  const table = _tableEl || $('rzHmTable');
  const rzDoppelEl = $('rzDoppel');
  const rzDoppelWrap = $('rzDoppelWrap') || rzDoppelEl?.closest('label');

  if (count > 1) {
    if (d1Wrap) d1Wrap.style.display = 'inline-flex';
    if (d1Placeholder) d1Placeholder.style.display = 'inline-block';
    if (table) table.classList.add('is-multi');
    if (table) table.classList[istLogo() ? 'add' : 'remove']('is-logo');
    if (rzDoppelWrap) rzDoppelWrap.style.display = 'none';
  } else {
    if (d1Wrap) d1Wrap.style.display = 'none';
    if (d1Placeholder) d1Placeholder.style.display = 'none';
    if (table) table.classList.remove('is-multi', 'is-logo');
    if (rzDoppelWrap) rzDoppelWrap.style.display = '';
    const d1 = $('rzDoppelRow1');
    if (d1 && rzDoppelEl) rzDoppelEl.checked = !!d1.checked;
  }
}

function baueZeileHtml(index) {
  const numId = index;
  return `
    <div>
      <div class="m13-cap">${numId}. Heilmittel</div>
      <input class="m13-v" id="rzHm${numId}" autocomplete="off" placeholder="">
      <input type="hidden" id="rzHmPosition${numId}">
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
      <input class="m13-v m13-center" id="rzAnzahl${numId}" type="number" min="1" placeholder="" style="flex:1;min-width:0;max-width:54px;">
      <label class="m13-th m13-hm-doppel" id="rzHmRow${numId}DoppelWrap" style="font-size:11px;margin:0;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;min-height:44px;" title="Doppelbehandlung">
        <input type="checkbox" id="rzDoppelRow${numId}" class="m13-cbx"><span class="m13-chk"></span> <span style="font-size:11px;margin-left:2px;">Doppelb.</span>
      </label>
      <button type="button" class="m13-hm-del-btn" data-del-zeile="${numId}" aria-label="Heilmittelzeile entfernen" style="min-width:44px;min-height:44px;border:none;background:transparent;color:var(--danger,#dc2626);cursor:pointer;font-size:20px;display:inline-flex;align-items:center;justify-content:center;padding:0;line-height:1;">×</button>
    </div>
  `;
}

export function fuegeHeilmittelZeileHinzu(vorbelegung = null) {
  if (!istMehrfachErlaubt()) return null;
  if (!_extraLinesWrap) _extraLinesWrap = $('rzHmExtraLines');
  if (!_extraLinesWrap) return null;

  const count = anzahlZeilen();
  if (count >= 3) return null;

  const neueNummer = count + 1; // 2 oder 3
  const zeile = document.createElement('div');
  zeile.className = 'm13-hmline m13-hmline-extra';
  zeile.dataset.zeile = String(neueNummer);
  zeile.innerHTML = baueZeileHtml(neueNummer);

  _extraLinesWrap.appendChild(zeile);

  const hmInput = zeile.querySelector(`#rzHm${neueNummer}`);
  const posInput = zeile.querySelector(`#rzHmPosition${neueNummer}`);
  const anzahlInput = zeile.querySelector(`#rzAnzahl${neueNummer}`);
  const doppelCb = zeile.querySelector(`#rzDoppelRow${neueNummer}`);
  const delBtn = zeile.querySelector('.m13-hm-del-btn');

  // Wenn wir von 1 auf 2 Zeilen gehen, Doppel-Status von Zeile 1 aus #rzDoppel übernehmen
  if (count === 1) {
    const rzDoppel = $('rzDoppel');
    const d1 = $('rzDoppelRow1');
    if (rzDoppel && d1) d1.checked = !!rzDoppel.checked;
  }

  if (vorbelegung) {
    if (hmInput && vorbelegung.bezeichnung) hmInput.value = vorbelegung.bezeichnung;
    if (posInput && vorbelegung.code) posInput.value = vorbelegung.code;
    if (anzahlInput && vorbelegung.einheiten != null) anzahlInput.value = vorbelegung.einheiten;
    if (doppelCb && vorbelegung.doppelbehandlung != null) doppelCb.checked = !!vorbelegung.doppelbehandlung;
    merkeAngenommen(posInput, vorbelegung.minuten_angenommen === true);
  }

  if (_supabase && hmInput) {
    attachHeilmittelSearch(hmInput, _supabase, {
      bereich: bereichJetzt,
      extraItems: heilmittelKatalogVorschlaege,
      sperrgrund: heilmittelSperrgrund,
      onSelect: (it) => heilmittelAuswahlUebernehmen(it, posInput ? posInput.id : null),
    });
  }

  // Tastaturnavigation per Enter
  if (hmInput && anzahlInput) {
    hmInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        anzahlInput.focus();
      }
    });
  }

  if (anzahlInput) {
    anzahlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (neueNummer === 2 && anzahlZeilen() < 3) {
          const z3 = fuegeHeilmittelZeileHinzu();
          if (z3) {
            const nextHm = z3.querySelector('input[id^="rzHm"]');
            if (nextHm) nextHm.focus();
          }
        } else {
          nachDenZeilen();
        }
      }
    });
  }

  if (delBtn) {
    delBtn.addEventListener('click', () => {
      entferneHeilmittelZeile(zeile);
    });
  }

  aktualisiereAddBtnSichtbarkeit();
  if (typeof _onAenderung === 'function') _onAenderung();
  return zeile;
}

export function entferneHeilmittelZeile(zeileEl) {
  if (!zeileEl || !zeileEl.parentElement) return;
  zeileEl.remove();

  // Neunummerierung der Extra-Zeilen falls nötig
  if (_extraLinesWrap) {
    const extras = _extraLinesWrap.querySelectorAll('.m13-hmline-extra');
    extras.forEach((el, idx) => {
      const nummer = idx + 2;
      el.dataset.zeile = String(nummer);
      const cap = el.querySelector('.m13-cap');
      if (cap) cap.textContent = `${nummer}. Heilmittel`;
      const hmInput = el.querySelector('input[id^="rzHm"]');
      if (hmInput) hmInput.id = `rzHm${nummer}`;
      const posInput = el.querySelector('input[id^="rzHmPosition"]');
      if (posInput) posInput.id = `rzHmPosition${nummer}`;
      const anzahlInput = el.querySelector('input[id^="rzAnzahl"]');
      if (anzahlInput) anzahlInput.id = `rzAnzahl${nummer}`;
      const doppelInput = el.querySelector('input[id^="rzDoppelRow"]');
      if (doppelInput) doppelInput.id = `rzDoppelRow${nummer}`;
    });
  }

  // Wenn nur noch Zeile 1 übrig: rzDoppel synchronisieren
  if (anzahlZeilen() === 1) {
    const d1 = $('rzDoppelRow1');
    const rzDoppel = $('rzDoppel');
    if (d1 && rzDoppel) rzDoppel.checked = !!d1.checked;
  }

  aktualisiereAddBtnSichtbarkeit();
  if (typeof _onAenderung === 'function') _onAenderung();
}

export function leereHeilmittelZeilen() {
  const wrap = _extraLinesWrap || $('rzHmExtraLines');
  if (wrap) {
    wrap.innerHTML = '';
  }
  const d1 = $('rzDoppelRow1');
  if (d1) d1.checked = false;
  const d = $('rzDoppel');
  if (d) d.checked = false;
  merkeAngenommen($('rzHmPosition'), false);
  if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
    document.querySelectorAll('[id^="rzDoppelRow"]').forEach(cb => { cb.checked = false; });
  }
  aktualisiereAddBtnSichtbarkeit();
}

export function fuelleHeilmittelZeilen(items) {
  leereHeilmittelZeilen();
  if (!Array.isArray(items) || !items.length) return;

  const hatEinheiten = items.some(it => it && typeof it === 'object' && it.einheiten != null);
  if (!hatEinheiten) return;

  // Zeile 1 füllen
  const item1 = items[0];
  if (item1) {
    const hm1 = $('rzHm');
    const pos1 = $('rzHmPosition');
    const anz1 = $('rzAnzahl');
    const dop1 = $('rzDoppelRow1');
    const dopAll = $('rzDoppel');

    if (hm1 && item1.bezeichnung != null) hm1.value = item1.bezeichnung;
    if (pos1 && item1.code != null) pos1.value = item1.code;
    if (anz1 && item1.einheiten != null) anz1.value = item1.einheiten;
    if (dop1) dop1.checked = !!item1.doppelbehandlung;
    if (dopAll) dopAll.checked = !!item1.doppelbehandlung;
    merkeAngenommen(pos1, item1.minuten_angenommen === true);
  }

  // Zeilen 2 und 3 füllen
  for (let i = 1; i < Math.min(items.length, 3); i++) {
    const it = items[i];
    if (it) {
      fuegeHeilmittelZeileHinzu({
        bezeichnung: it.bezeichnung || it.text || '',
        code: it.code || '',
        einheiten: it.einheiten,
        doppelbehandlung: it.doppelbehandlung,
        minuten_angenommen: it.minuten_angenommen,
      });
    }
  }

  aktualisiereAddBtnSichtbarkeit();
}

export function liesHeilmittelZeilenAusMaske() {
  const g = (id) => $(id);
  const v = (id) => (g(id)?.value || '').trim();
  const c = (id) => !!g(id)?.checked;

  const count = anzahlZeilen();
  const isMulti = count > 1;

  const zeilen = [];

  // Zeile 1
  const t1 = v('rzHm');
  const p1 = v('rzHmPosition');
  const raw1 = v('rzAnzahl');
  const a1 = raw1 !== '' && Number.isFinite(parseInt(raw1, 10)) ? parseInt(raw1, 10) : null;
  const d1 = isMulti ? c('rzDoppelRow1') : c('rzDoppel');

  if (t1 || p1 || a1 != null) {
    zeilen.push({
      bezeichnung: t1,
      code: p1 || t1,
      einheiten: a1,
      doppelbehandlung: d1,
      ...(angenommen(g('rzHmPosition')) ? { minuten_angenommen: true } : {}),
    });
  }

  // Zeilen 2 und 3
  if (_extraLinesWrap) {
    const extras = _extraLinesWrap.querySelectorAll('.m13-hmline-extra');
    extras.forEach((el) => {
      const num = el.dataset.zeile;
      const t = v(`rzHm${num}`);
      const p = v(`rzHmPosition${num}`);
      const rawA = v(`rzAnzahl${num}`);
      const a = rawA !== '' && Number.isFinite(parseInt(rawA, 10)) ? parseInt(rawA, 10) : null;
      const d = c(`rzDoppelRow${num}`);
      if (t || p || a != null) {
        zeilen.push({
          bezeichnung: t,
          code: p || t,
          einheiten: a,
          doppelbehandlung: d,
          ...(angenommen(g(`rzHmPosition${num}`)) ? { minuten_angenommen: true } : {}),
        });
      }
    });
  }

  if (zeilen.length > 1) {
    const sumEinheiten = zeilen.reduce((sum, z) => sum + (Number(z.einheiten) || 0), 0);
    return {
      items: zeilen,
      spiegel: {
        heilmittel: zeilen[0].bezeichnung,
        heilmittel_position: zeilen[0].code,
        vorrangig_einheiten: zeilen[0].einheiten,
        doppelbehandlung: zeilen[0].doppelbehandlung,
        anzahl_einheiten: sumEinheiten,
      },
    };
  }

  return {
    // Eine Zeile braucht `heilmittel_items` nur für die Marke der angenommenen Zeit.
    items: zeilen[0]?.minuten_angenommen && a1 != null ? zeilen : null,
    spiegel: {
      heilmittel: t1 || null,
      heilmittel_position: p1 || null,
      vorrangig_einheiten: a1,
      doppelbehandlung: d1,
      anzahl_einheiten: a1,
    },
  };
}

export function initialisiereHeilmittelZeilen({ tableEl, addBtnEl, bereichFn, onAenderung, supabase }) {
  _tableEl = tableEl || $('rzHmTable');
  _addBtnEl = addBtnEl || $('rzHmAddLine');
  _extraLinesWrap = $('rzHmExtraLines');
  _bereichFn = typeof bereichFn === 'function' ? bereichFn : () => 'physio';
  _onAenderung = onAenderung || null;
  _supabase = supabase || null;

  if (_addBtnEl) {
    _addBtnEl.onclick = (e) => {
      e.preventDefault();
      const z = fuegeHeilmittelZeileHinzu();
      if (z) {
        const input = z.querySelector('input[id^="rzHm"]');
        if (input) input.focus();
      }
    };
  }

  if (_tableEl?.addEventListener) {
    _tableEl.addEventListener('focusin', (e) => {
      if (/^rzHm\d?$/.test(e.target?.id || '')) e.target.dataset.hmStand = e.target.value;
    });
    _tableEl.addEventListener('input', beiEingabe);
    // Die Suche schreibt erst den Text, dann die Position: danach lesen.
    _tableEl.addEventListener('change', () => setTimeout(zeigeLogoAngaben, 0));
    // Diagnosegruppe, ICD und Diagnosetext stehen außerhalb der Heilmitteltabelle.
    for (const art of ['input', 'change']) {
      _tableEl.closest?.('#rzMaskeWrap')?.addEventListener(art, (e) => {
        if (/^rz(?:Dg|Icd2?|DiagnoseText)$/.test(e.target?.id || '')) setTimeout(zeigeLogoAngaben, 0);
      });
    }
    // Anderer Therapiebereich angekreuzt: andere Zeilenregeln.
    _tableEl.closest?.('#rzMaskeWrap')?.addEventListener('click', (e) => {
      if (e.target?.closest?.('.m13-th, .m13-chk[data-th]')) setTimeout(aktualisiereAddBtnSichtbarkeit, 0);
    });
  }

  // Enter-Taste auf Zeile 1 verdrahten
  const hm1 = $('rzHm');
  const anz1 = $('rzAnzahl');
  if (hm1 && anz1) {
    hm1.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        anz1.focus();
      }
    });
    anz1.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (anzahlZeilen() < 3 && istMehrfachErlaubt()) {
          const z2 = fuegeHeilmittelZeileHinzu();
          if (z2) {
            const nextHm = z2.querySelector('input[id^="rzHm"]');
            if (nextHm) nextHm.focus();
          }
        } else {
          nachDenZeilen();
        }
      }
    });
  }

  aktualisiereAddBtnSichtbarkeit();
}
