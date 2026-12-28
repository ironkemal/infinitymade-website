/**
 * akte-warnmarken.js — Warnmarken der Logopädie im Kopf der Patientenakte (S9).
 *
 * Warum es das gibt: Wer die Akte öffnet, soll ohne Blättern sehen, dass ein Kind schlecht hört, ein Dolmetscher
 * nötig ist oder das Schlucken auffällig ist. Podologie hat dafür module/anamnese-rozet.js, Ergotherapie die
 * geöffnete Terminkarte; beide bleiben unverändert.
 *
 * Regeln (akte-warnmarken.test.js):
 *  · Nur feste Auswahlfelder der AKTUELLEN Anamnese, nie Freitext oder Notizen. „unbekannt" ist keine Marke.
 *  · Nur im Aktenkopf: nicht in Kalender, Liste, Mail, Druck oder Export (Art. 9 DSGVO, wie anamnese-rozet.js).
 *  · Das Recht auf die Anamnese prüft der Aufrufer (`akteZugriff`), bevor er hier etwas übergibt.
 *  · „Schlucken auffällig" ist eine Angabe, kein Befund: keine „Aspirationsgefahr" und keine Kostform. Beide kommen
 *    erst mit dem Befund als eigene Quelle: `setzeWarnmarken(host, leadId, 'befund', { marken })`.
 */

import { FORMULARE, anzeigeWert, defFuerRow, istSichtbar } from './anamnese-formulare.js?v=20261228an';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Reihenfolge in der Leiste. */
const QUELLEN = ['anamnese', 'befund'];

/**
 * @param {?object} row  gültige Anamnese (Fassung 1 oder 2)
 * @returns {{text:string, stufe:'orange'|'rot'}[]}
 */
export function warnmarkenAusAnamnese(row) {
  if (row?.fachbereich !== 'logo') return [];
  const felder = row.felder || {}; const def = defFuerRow(FORMULARE.logo, row);
  const wert = (id) => { const f = def.felder.find((x) => x.id === id); return f && istSichtbar(f, felder) ? felder[id] : null; };
  const hilfe = wert('hoerhilfe');
  return [
    wert('hoerstatus') === 'eingeschraenkt' && 'Hören eingeschränkt',
    ['hoergeraet', 'ci'].includes(hilfe) && `Hörhilfe: ${anzeigeWert(def.felder.find((f) => f.id === 'hoerhilfe'), row)}`,
    wert('hoergeraet') === 'ja' && 'Hörhilfe: Hörgerät',                                    // Fassung 1
    wert('dolmetscher') === 'ja' && 'Dolmetscher nötig',
    (wert('schlucken_auffaellig') === 'ja' || [].concat(wert('bereiche') || []).includes('schlucken')) && 'Schlucken auffällig',
  ].filter(Boolean).map((text) => ({ text, stufe: 'orange' }));
}

/** Leiste als HTML. @param {Record<string, ?{marken?:{text:string,stufe:string}[], fehler?:unknown, ungeprueft?:?string}>} quellen */
export function warnmarkenHtml(quellen) {
  const teile = QUELLEN.map((q) => quellen[q]).filter(Boolean).map((q) => {
    if (q.fehler) return '<span class="anam-rozet anam-rozet--fehler" role="status">Warnhinweise konnten nicht geladen werden</span>';
    if (!q.marken?.length) return '';
    return q.marken.map((m) => `<span class="anam-rozet anam-rozet--${m.stufe === 'rot' ? 'rot' : 'orange'}">${esc(m.text)}</span>`).join('')
      + (q.ungeprueft ? `<button type="button" class="anam-rozet-ungeprueft" data-anamnese-pruefen="${esc(q.ungeprueft)}" title="Von der Praxis noch nicht bestätigt. Tippen bestätigt.">ungeprüft</button>` : '');
  }).join('');
  return teile && `<span class="anam-rozets anam-warnleiste" role="group" aria-label="Warnhinweise">${teile}</span>`;
}

let stand = { leadId: null, quellen: {} };

/** Eine Quelle der Leiste setzen (`null` entfernt sie). Bei einem anderen Patienten beginnt die Leiste leer. */
export function setzeWarnmarken(host, leadId, quelle, eintrag) {
  if (stand.leadId !== leadId) stand = { leadId, quellen: {} };
  stand.quellen[quelle] = eintrag;
  if (host) host.innerHTML = warnmarkenHtml(stand.quellen);
}
