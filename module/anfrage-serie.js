/**
 * anfrage-serie.js — Folgetermine in der Bestätigungsmaske: Vorschlag aus den Wunschtagen,
 * einzeln abwählbar, änderbar und ergänzbar; jede Zeile mit Live-Prüfung (frei / Hinweis / Sperre).
 * Das Ergebnis geht als `folgetermine` an /booking-request/approve.
 */
'use strict';

import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { schlageFolgetermine, wunschTageAus, proWocheAus, tageszeitAus, zeitwunschHinweis } from './serien-vorschlag.js?v=20261220p2';
import { pruefeZeitpunkt, FARBE } from './anfrage-pruefung.js?v=20261210b02';

const TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const wochentagKurz = (/** @type {string} */ iso) => TAGE[new Date(iso + 'T12:00:00Z').getUTCDay()];
const plusTage = (/** @type {string} */ iso, /** @type {number} */ n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/**
 * @param {{ host: HTMLElement, req: { notizen?: string | null, frequenz?: string | null },
 *   felder: () => { empId: string, datum: string, zeit: string, serviceId: string, dauer: number, sitzungen: number },
 *   api: string, getToken: () => Promise<string | null | undefined>, fetchFn?: typeof fetch }} o
 */
export function starteSerieAuswahl({ host, req, felder, api, getToken, fetchFn = fetch }) {
  const wunschTage = wunschTageAus(req.notizen);
  const proWoche = proWocheAus(req.frequenz);
  const wunschZeit = tageszeitAus(req.notizen);
  let bearbeitet = false;
  const el = (/** @type {string} */ tag, /** @type {Record<string, any>} */ eig = {}, /** @type {(Node|string)[]} */ kinder = []) => {
    const e = Object.assign(document.createElement(tag), eig);
    e.append(...kinder);
    return e;
  };

  const kopf = el('div', { style: 'font-weight:600;font-size:13px;margin-bottom:2px' }, ['Folgetermine']);
  const info = el('div', { style: 'font-size:12px;color:var(--text-sub);margin-bottom:8px;line-height:1.4' });
  const liste = el('div', { style: 'display:flex;flex-direction:column;gap:6px' });
  const zaehler = el('div', { style: 'font-size:12px;margin-top:8px;color:var(--text-sub)' });
  const plus = el('button', { type: 'button', className: 'btn-ghost btn-sm', textContent: '+ Weiteren Termin hinzufügen' });
  const neu = el('button', { type: 'button', className: 'btn-ghost btn-sm', textContent: 'Vorschläge neu berechnen' });
  host.replaceChildren(kopf, info, liste, el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:6px' }, [plus, neu]), zaehler);

  const zeilen = () => /** @type {HTMLElement[]} */ ([...liste.children]);
  const wert = (/** @type {HTMLElement} */ z, /** @type {string} */ k) => /** @type {HTMLInputElement} */ (z.querySelector('.' + k)).value;

  function zaehlerAktualisieren() {
    const f = felder();
    const gewaehlt = zeilen().filter(z => /** @type {HTMLInputElement} */ (z.querySelector('.anf-serie-ck')).checked).length;
    const soll = Math.max(0, f.sitzungen - 1);
    zaehler.textContent = `Geplant: ${1 + gewaehlt} von ${f.sitzungen}${fb(' Sitzungen')}`
      + (gewaehlt < soll ? ` — ${soll - gewaehlt} Folgetermin(e) später planen.` : gewaehlt > soll ? ' — mehr als die Verordnung vorsieht.' : '.');
    zaehler.style.color = gewaehlt > soll ? FARBE.hinweis : 'var(--text-sub)';
  }

  /** @type {WeakMap<HTMLElement, number>} */
  const laeufe = new WeakMap();
  async function zeileAktualisieren(/** @type {HTMLElement} */ z, erstesMal = false) {
    const status = /** @type {HTMLElement} */ (z.querySelector('.anf-serie-status'));
    const nr = (laeufe.get(z) || 0) + 1; laeufe.set(z, nr);
    const wd = z.querySelector('.anf-serie-tag');
    const datum = wert(z, 'anf-serie-datum');
    if (wd) wd.textContent = /^\d{4}-\d{2}-\d{2}$/.test(datum) ? wochentagKurz(datum) : '';
    const f = felder();
    const a = await pruefeZeitpunkt({ api, getToken, fetchFn }, { ...f, datum, zeit: wert(z, 'anf-serie-zeit') });
    if (laeufe.get(z) !== nr) return;
    const abweichung = zeitwunschHinweis(wert(z, 'anf-serie-zeit'), wunschZeit);
    const wunschEl = /** @type {HTMLElement} */ (z.querySelector('.anf-serie-wunsch'));
    wunschEl.textContent = abweichung ? `Uhrzeit weicht ab: ${abweichung}.` : '';
    wunschEl.hidden = !abweichung;
    status.textContent = a?.text || '';
    status.style.color = a ? FARBE[a.art] : '';
    // Nicht buchbare Vorschläge sind zunächst abgewählt; die Praxis entscheidet.
    if (a?.art === 'sperre' && erstesMal) /** @type {HTMLInputElement} */ (z.querySelector('.anf-serie-ck')).checked = false;
    zaehlerAktualisieren();
  }

  let timers = new WeakMap();
  const verzoegert = (/** @type {HTMLElement} */ z) => { clearTimeout(timers.get(z)); timers.set(z, setTimeout(() => zeileAktualisieren(z), 350)); };

  function zeileHinzu(/** @type {string} */ datum, /** @type {string} */ zeit, erstesMal = true) {
    const ck = el('input', { type: 'checkbox', className: 'anf-serie-ck', checked: true, ariaLabel: 'Termin buchen' });
    const tag = el('span', { className: 'anf-serie-tag', style: 'width:24px;font-size:12px;color:var(--text-sub)' });
    const d = el('input', { type: 'date', className: 'form-input anf-serie-datum', value: datum, style: 'flex:1 1 130px;min-width:0;width:auto' });
    const t = el('input', { type: 'time', className: 'form-input anf-serie-zeit', value: zeit, style: 'flex:0 0 132px;width:132px;margin-left:32px' });
    const status = el('span', { className: 'anf-serie-status', style: 'font-size:12px;flex:1 1 120px;min-width:0;line-height:1.35' });
    const wunsch = el('span', { className: 'anf-serie-wunsch', hidden: true, style: `font-size:12px;flex:1 0 calc(100% - 32px);margin-left:32px;line-height:1.35;color:${FARBE.hinweis}` });
    const weg = el('button', { type: 'button', className: 'btn-ghost btn-sm', textContent: '×', ariaLabel: 'Termin entfernen', style: 'margin-left:0' });
    const z = el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap' }, [ck, tag, d, weg, t, status, wunsch]);
    for (const x of [d, t]) x.addEventListener('change', () => { bearbeitet = true; verzoegert(z); });
    ck.addEventListener('change', () => { bearbeitet = true; zaehlerAktualisieren(); });
    weg.addEventListener('click', () => { bearbeitet = true; z.remove(); zaehlerAktualisieren(); });
    liste.append(z);
    zeileAktualisieren(z, erstesMal);
  }

  function vorschlagen() {
    const f = felder();
    liste.replaceChildren();
    info.textContent = '';
    const sichtbar = f.sitzungen > 1;
    host.hidden = !sichtbar;
    if (!sichtbar) { zaehlerAktualisieren(); return; }
    const wunsch = wunschTage.length ? wunschTage.map(n => TAGE[n]).join(', ') : 'keine Wunschtage angegeben';
    info.textContent = `Wunschtage des Patienten: ${wunsch}${req.frequenz ? ` · ${req.frequenz}` : ''}. Abwählen, ändern oder ergänzen ist jederzeit möglich.`;
    for (const datum of schlageFolgetermine({ startDatum: f.datum, anzahl: f.sitzungen, wunschTage, proWoche })) zeileHinzu(datum, f.zeit);
    zaehlerAktualisieren();
  }

  plus.addEventListener('click', () => {
    const f = felder();
    const zs = zeilen();
    const letzte = zs.length ? wert(zs[zs.length - 1], 'anf-serie-datum') : f.datum;
    bearbeitet = true;
    zeileHinzu(/^\d{4}-\d{2}-\d{2}$/.test(letzte) ? plusTage(letzte, 1) : '', zs.length ? wert(zs[zs.length - 1], 'anf-serie-zeit') : f.zeit);
  });
  neu.addEventListener('click', () => { bearbeitet = false; vorschlagen(); });

  return {
    /** Nach Änderung von Sitzungen / erstem Termin: Vorschläge nur ersetzen, solange nichts von Hand angefasst wurde. */
    aktualisieren() { if (!bearbeitet) vorschlagen(); else { host.hidden = felder().sitzungen <= 1; zeilen().forEach(z => verzoegert(z)); zaehlerAktualisieren(); } },
    vorschlagen,
    /** null = Serienauswahl nicht aktiv (Sitzungen ≤ 1), sonst die gewählten Termine. */
    sammle() {
      if (host.hidden) return null;
      return zeilen()
        .filter(z => /** @type {HTMLInputElement} */ (z.querySelector('.anf-serie-ck')).checked)
        .map(z => ({ date: wert(z, 'anf-serie-datum'), time: wert(z, 'anf-serie-zeit') }));
    },
  };
}
