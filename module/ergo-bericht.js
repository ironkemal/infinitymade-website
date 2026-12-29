/**
 * ergo-bericht.js — Therapiebericht der Ergotherapie (§ 125) und Blanko-Bericht (§ 125a).
 *
 * Warum eigene Maske:
 *   - Snapshot v:2 mit art:'ergo' (Therapieverlauf, Stand der Ziele aus dem aktuellen
 *     Ergo-Befund, Fortsetzung nötig ja/nein; Prognose und Änderungsvorschläge nur bei ja).
 *   - Blanko-Bericht (is_blanko): Pflichtangaben Ziel, Ergebnis, Heilmittel mit Terminzahl,
 *     Zeitintervalle, Frequenz. Fehlt etwas: „unvollständig“ mit Klartext.
 *   - Nachträgliche Anforderung (D-25): Hinweis auf Einvernehmen + Datum (Migration 0203 folgt).
 *   - Keine Preise, kein Physio-Block, keine Messreihen.
 * Zuerst benutzt: mountTherapiebericht() in module/therapiebericht.js bei therapie_bereich 'ergo'.
 */

'use strict';

const MAX_FELD = 4000;

const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })
)[c]);

const datumDE = (/** @type {unknown} */ iso) => {
  const s = String(iso || '').slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
};

/**
 * Anfrage an POST /dokument/therapiebericht für Ergo (v:2).
 * Bei fortsetzung_noetig !== true werden Prognose und Änderungsvorschläge leer gesendet.
 * @param {{ aktion: string, rxId: string, werte: {
 *   art?: string, verlauf?: string, an_email?: string,
 *   fortsetzung_noetig?: boolean, prognose?: string, aenderungsvorschlaege?: string,
 *   ziel?: string, ergebnis?: string,
 * } }} o
 */
export function baueErgoAnfrage({ aktion, rxId, werte }) {
  const fortsetzung = werte?.fortsetzung_noetig === true;
  return {
    aktion,
    prescription_id: rxId,
    vorlage: 'ergo',
    art: werte?.art === 'abschlussbericht' ? 'abschlussbericht' : 'zwischenbericht',
    verlauf: String(werte?.verlauf || '').slice(0, MAX_FELD),
    an_email: String(werte?.an_email || '').trim(),
    angaben: {
      fortsetzung_noetig: fortsetzung,
      prognose: fortsetzung ? String(werte?.prognose || '').slice(0, MAX_FELD) : '',
      aenderungsvorschlaege: fortsetzung ? String(werte?.aenderungsvorschlaege || '').slice(0, MAX_FELD) : '',
      ziel: String(werte?.ziel || '').slice(0, MAX_FELD),
      ergebnis: String(werte?.ergebnis || '').slice(0, MAX_FELD),
    },
  };
}

/**
 * Formular-HTML für den Ergo-Therapiebericht (Standard und Blanko).
 * Farben ausschließlich über CSS-Variablen; keine Preise.
 * @param {{ patient?: any, arzt?: any, verordnung?: any, behandlungen?: any[], befund_ziele?: any, angaben?: any }} snap
 */
export function ergoBerichtHtml(snap = {}) {
  const pat = snap.patient || {};
  const arzt = snap.arzt || null;
  const v = snap.verordnung || {};
  const beh = Array.isArray(snap.behandlungen) ? snap.behandlungen : [];
  const bz = snap.befund_ziele || null;
  const istBlanko = v.is_blanko === true;
  const bp = snap.angaben?.blanko_pflicht || null;

  const zeitraum = beh.length > 1
    ? `${datumDE(beh[0].datum)} – ${datumDE(beh[beh.length - 1].datum)} (${beh.length} erledigte Termine)`
    : beh.length === 1 ? `${datumDE(beh[0].datum)} (1 erledigter Termin)` : 'Noch kein erledigter Termin';

  const zieleHtml = bz && Array.isArray(bz.ziele) && bz.ziele.length
    ? `<ul style="margin:4px 0 0 18px;padding:0;font-size:13px;">${bz.ziele.map((/** @type {any} */ z) =>
        `<li>${esc(z.text)}${z.stand ? ` <span style="color:var(--text-muted);">(${esc(z.stand)})</span>` : ''}</li>`
      ).join('')}</ul>`
    : '<p style="margin:4px 0 0;font-size:12px;color:var(--text-muted);">Kein aktueller Ergo-Befund mit Zielen hinterlegt.</p>';

  const d25Hinweis = !v.bericht_angefordert
    ? `<div data-eb-d25 style="padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-card-solid,var(--bg-card));margin-bottom:10px;font-size:12px;color:var(--text-main);">
         <strong>Hinweis (nachträgliche Anforderung):</strong> Auf der Verordnung ist kein Therapiebericht angekreuzt. Eine nachträgliche Anforderung erfordert einen Vermerk über das Einvernehmen mit der verordnenden Person und Datum (Speicherung folgt mit Migration 0203).
       </div>`
    : '';

  const hmText = bp && Array.isArray(bp.heilmittel_termine) && bp.heilmittel_termine.length
    ? bp.heilmittel_termine.map((/** @type {any} */ h) => `${h.heilmittel} (${h.termine} ${h.termine === 1 ? 'Termin' : 'Termine'})`).join(', ')
    : '—';

  const blankoHtml = istBlanko
    ? `<fieldset data-eb-blanko style="border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin:0 0 12px;">
         <legend style="font-size:12px;font-weight:600;padding:0 4px;">Blankoverordnung — Pflichtangaben</legend>
         ${bp && !bp.vollstaendig
           ? `<p data-eb-blanko-status role="status" style="margin:0 0 8px;padding:8px 10px;border-radius:6px;border:1px solid var(--warning,#d97706);color:var(--text-main);font-size:12px;">
                <strong>Unvollständig:</strong> ${esc((bp.fehlend || []).join(' · '))}
              </p>`
           : '<p data-eb-blanko-status role="status" style="margin:0 0 8px;font-size:12px;color:var(--text-muted);">Alle Pflichtangaben liegen vor.</p>'}
         <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:6px 12px;font-size:12px;margin-bottom:10px;">
           <div><span style="color:var(--text-muted);">Heilmittel &amp; Termine:</span><br><strong>${esc(hmText)}</strong></div>
           <div><span style="color:var(--text-muted);">Zeitintervalle (ZI):</span><br><strong>${bp?.zeitintervalle != null ? `${esc(bp.zeitintervalle)} ZI` : '—'}</strong></div>
           <div><span style="color:var(--text-muted);">Frequenz:</span><br><strong>${esc(bp?.frequenz || '—')}</strong></div>
         </div>
         <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:8px;">Therapieziel (Blanko)
           <textarea class="form-input" data-eb="ziel" rows="2" maxlength="${MAX_FELD}">${esc(bp?.ziel || '')}</textarea>
         </label>
         <label style="display:block;font-size:12px;color:var(--text-muted);">Ergebnis der Behandlung
           <textarea class="form-input" data-eb="ergebnis" rows="2" maxlength="${MAX_FELD}">${esc(bp?.ergebnis || '')}</textarea>
         </label>
       </fieldset>`
    : '';

  return `
    <p class="text-muted" style="margin:0 0 10px;font-size:13px;">
      An: <strong>${esc(arzt?.name || 'kein Arzt an der Verordnung')}</strong> · Patient/in: <strong>${esc(pat.name || '—')}</strong>${pat.geburtsdatum ? ` (geb. ${esc(datumDE(pat.geburtsdatum))})` : ''}
    </p>
    <p class="text-muted" style="margin:0 0 10px;font-size:12px;">
      Verordnung vom ${esc(datumDE(v.ausstellungsdatum) || '—')}${v.diagnosegruppe ? ` · ${esc(v.diagnosegruppe)}` : ''}${!istBlanko && v.heilmittel ? ` · ${esc(v.heilmittel)}` : ''} · ${esc(zeitraum)}
    </p>
    ${d25Hinweis}
    <div style="padding:8px 10px;border-radius:8px;border:1px solid var(--border);margin-bottom:10px;">
      <div style="font-size:12px;font-weight:600;color:var(--text-muted);">Stand der Therapieziele${bz?.befund_datum ? ` (Ergo-Befund vom ${esc(datumDE(bz.befund_datum))})` : ''}</div>
      ${zieleHtml}
    </div>
    ${blankoHtml}
    <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:10px;">Art
      <select class="form-input" data-eb="art">
        <option value="zwischenbericht">Zwischenbericht</option>
        <option value="abschlussbericht">Abschlussbericht</option>
      </select>
    </label>
    <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:10px;">Therapieverlauf
      <textarea class="form-input" data-eb="verlauf" rows="4" maxlength="${MAX_FELD}"></textarea>
    </label>
    <fieldset style="border:1px solid var(--border);border-radius:8px;padding:8px 10px;margin:0 0 10px;">
      <legend style="font-size:12px;color:var(--text-muted);padding:0 4px;">Fortsetzung nötig?</legend>
      <div style="display:flex;gap:16px;font-size:13px;">
        <label style="display:flex;gap:6px;align-items:center;"><input type="radio" name="ebFortsetzung" value="nein" checked> Nein</label>
        <label style="display:flex;gap:6px;align-items:center;"><input type="radio" name="ebFortsetzung" value="ja"> Ja</label>
      </div>
      <div data-eb-fortsetzung-details hidden style="margin-top:8px;">
        <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:8px;">Prognose
          <textarea class="form-input" data-eb="prognose" rows="2" maxlength="${MAX_FELD}"></textarea>
        </label>
        <label style="display:block;font-size:12px;color:var(--text-muted);">Änderungsvorschläge
          <textarea class="form-input" data-eb="aenderungsvorschlaege" rows="2" maxlength="${MAX_FELD}"></textarea>
        </label>
      </div>
    </fieldset>
    <label style="display:block;font-size:12px;color:var(--text-muted);">E-Mail der Arztpraxis
      <input class="form-input" type="email" data-eb="mail" value="${esc(arzt?.email || '')}">
    </label>
    <p data-eb-fehler role="alert" style="color:var(--danger,#dc2626);font-size:12px;margin:8px 0 0;" hidden></p>
  `;
}

/** @param {ParentNode} ov */
function leseErgoWerte(ov) {
  const val = (/** @type {string} */ sel) => /** @type {HTMLInputElement | null} */ (ov.querySelector(sel))?.value || '';
  const fortsetzung_noetig = val('[name="ebFortsetzung"]:checked') === 'ja';
  return {
    art: val('[data-eb="art"]'),
    verlauf: val('[data-eb="verlauf"]'),
    an_email: val('[data-eb="mail"]'),
    fortsetzung_noetig,
    prognose: fortsetzung_noetig ? val('[data-eb="prognose"]') : '',
    aenderungsvorschlaege: fortsetzung_noetig ? val('[data-eb="aenderungsvorschlaege"]') : '',
    ziel: val('[data-eb="ziel"]'),
    ergebnis: val('[data-eb="ergebnis"]'),
  };
}

/**
 * Öffnet den Ergo-Berichtsdialog (v:2, art:'ergo').
 * Lädt Vorgaben (Ziele aus Ergo-Befund, Blanko-Pflichtprüfung) vom Server.
 * @param {{ supabase: any, rxId: string, frage?: any, nachher?: (() => void) | null,
 *   hilfe: { api: any, zeigeErgebnis: any, schliesseMitRueckfrage: any, pdfBlobUrl: (b: string) => string } }} deps
 */
export async function oeffneErgoBericht({ supabase, rxId, frage = null, nachher = null, hilfe }) {
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `
    <div class="modal doku-fenster tb-fenster" role="dialog" aria-modal="true" aria-labelledby="ebTitel">
      <div class="modal-header">
        <span class="modal-title" id="ebTitel">Therapiebericht Ergotherapie</span>
        <button type="button" class="modal-close" data-tb-zu aria-label="Schließen">✕</button>
      </div>
      <div class="modal-body" data-tb-body>
        <p data-eb-laden role="status" class="text-muted" style="font-size:13px;">Angaben werden geladen …</p>
      </div>
      <div class="modal-footer" style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;" data-tb-fuss hidden>
        <button type="button" class="btn-ghost" data-tb-aktion="vorschau">Vorschau</button>
        <button type="button" class="btn-outline" data-tb-aktion="druck">Drucken</button>
        <button type="button" class="btn-outline" data-tb-aktion="fax">Fax</button>
        <button type="button" class="btn btn-primary" data-tb-aktion="mail">Per E-Mail senden</button>
      </div>
    </div>`;
  document.body.appendChild(ov);

  const q = (/** @type {string} */ s) => /** @type {any} */ (ov.querySelector(s));
  const body = q('[data-tb-body]');
  const fuss = q('[data-tb-fuss]');
  const stand = () => (q('[data-eb="verlauf"]') ? JSON.stringify(leseErgoWerte(ov)) : null);
  /** @type {string | null} */
  let anfang = null;
  let fragt = false;
  const zu = () => { ov.remove(); document.removeEventListener('keydown', esc_); };
  const versucheZu = async () => {
    if (fragt) return;
    fragt = true;
    try {
      await hilfe.schliesseMitRueckfrage({ geaendert: () => stand() !== null && anfang !== null && stand() !== anfang, frage, zu });
    } finally { fragt = false; }
  };
  const esc_ = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape' && !fragt) versucheZu(); };
  document.addEventListener('keydown', esc_);
  q('[data-tb-zu]').onclick = versucheZu;
  ov.addEventListener('click', (e) => { if (e.target === ov) versucheZu(); });

  try {
    const res = await hilfe.api(supabase, '/dokument/therapiebericht', {
      method: 'POST',
      body: { aktion: 'vorgaben', prescription_id: rxId, vorlage: 'ergo' },
    });
    if (!ov.isConnected) return;
    body.innerHTML = ergoBerichtHtml(res.snapshot || {});
    fuss.hidden = false;
    anfang = stand();

    const details = q('[data-eb-fortsetzung-details]');
    for (const r of ov.querySelectorAll('[name="ebFortsetzung"]')) {
      r.addEventListener('change', () => {
        if (details) details.hidden = (/** @type {HTMLInputElement} */ (ov.querySelector('[name="ebFortsetzung"]:checked')))?.value !== 'ja';
      });
    }
  } catch (err) {
    if (!ov.isConnected) return;
    body.innerHTML = `<p role="alert" style="color:var(--danger,#dc2626);font-size:13px;">${esc(/** @type {any} */ (err)?.message || 'Der Bericht konnte nicht geladen werden.')}</p>`;
    return;
  }

  const fehler = (/** @type {string} */ msg) => {
    const f = q('[data-eb-fehler]');
    if (!f) return;
    f.textContent = msg || '';
    f.hidden = !msg;
  };

  fuss.onclick = async (/** @type {MouseEvent} */ e) => {
    const knopf = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-tb-aktion]'));
    if (!knopf) return;
    const aktion = knopf.dataset.tbAktion || '';
    fehler('');
    const fenster = (aktion === 'vorschau' || aktion === 'druck' || aktion === 'fax') ? window.open('', '_blank') : null;
    const knoepfe = ov.querySelectorAll('[data-tb-aktion]');
    knoepfe.forEach((k) => { /** @type {HTMLButtonElement} */ (k).disabled = true; });
    const anfrageDaten = baueErgoAnfrage({ aktion, rxId, werte: leseErgoWerte(ov) });
    try {
      const r = await hilfe.api(supabase, '/dokument/therapiebericht', { method: 'POST', body: anfrageDaten });
      if (r.pdf_base64 && fenster) fenster.location.href = hilfe.pdfBlobUrl(r.pdf_base64);
      if (aktion === 'fax' && r.gesendet && fenster) fenster.close();
      if (aktion === 'vorschau') { knoepfe.forEach((k) => { /** @type {HTMLButtonElement} */ (k).disabled = false; }); return; }
      hilfe.zeigeErgebnis(ov, r, aktion, supabase, { anfrageDaten, nachher });
      if (r.bericht_id && typeof nachher === 'function') nachher();
    } catch (err) {
      if (fenster) fenster.close();
      if (aktion === 'mail' && /** @type {any} */ (err)?.code === 'VERSAND_UNKLAR' && /** @type {any} */ (err)?.daten?.passwort) {
        hilfe.zeigeErgebnis(ov, /** @type {any} */ (err).daten, aktion, supabase, { anfrageDaten, nachher });
        return;
      }
      fehler(/** @type {any} */ (err)?.message || 'Das hat nicht geklappt.');
      knoepfe.forEach((k) => { /** @type {HTMLButtonElement} */ (k).disabled = false; });
    }
  };
}
