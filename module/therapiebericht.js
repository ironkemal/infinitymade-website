/**
 * therapiebericht.js — Therapiebericht an den verordnenden Arzt: erstellen, senden, Archiv.
 *
 * Warum es das gibt
 * ─────────────────
 * Kemal 22.10.2026: Dokumente per Mail versenden, „podologlara da lazım". Bisher
 * gab es an der Verordnung nur das Flag „Therapiebericht angefordert", aber keinen
 * Bericht. Inhalt nach podoloji (22.10.2026): der automatische Teil (Patient,
 * Arzt, VO, Behandlungen, Befund) kommt vom Server, die Therapeutin schreibt nur
 * Verlauf und Empfehlung — plus drei Schnellwahl-Empfehlungen.
 *
 * Versandwege (legal-de 22.10.2026, compliance/LEGAL_DECISIONS.md):
 *   - Mail: PDF mit Zufallspasswort (AES-256). Das Passwort steht nach dem Senden
 *     groß auf dem Schirm, daneben der Anruf beim Arzt — es wird NIRGENDS
 *     gespeichert. Kann die Instanz nicht selbst mailen (SaaS, Box ohne SMTP —
 *     onprem O-216), wird das verschlüsselte PDF heruntergeladen und ein
 *     Mail-Entwurf geöffnet; die Praxis hängt es an.
 *   - Fax / Druck: offenes PDF zum Drucken, beim Fax mit Deckblatt
 *     (module/fax-deckblatt.js).
 * Geschrieben wird nur über das Backend (api-backend/routes/dokument-mail.js);
 * die Tabelle `therapieberichte` (Migration 0087) ist für den Browser nur lesbar.
 */
import { API_BASE } from '../supabase-config.js';
import { mailtoLink } from './mail-entwurf.js?v=20261223ha2';
import { einrichtenLinkHtml } from './mailversand.js?v=20261221b1';
import { druckeFaxDeckblatt } from './fax-deckblatt.js?v=20261031a';
import { nichtImBericht } from './doku-abschnitte.js?v=20261231k3';
import { eintragHtml } from './behandlungsdoku.js?v=20261231k3';
import { berichtText, darfInBericht, filtere, ladeBerichtDoku } from './behandlungsdoku-daten.js?v=20261231k3';
import { darfVerwerfen } from './verwerfen-schutz.js?v=20261229e13';
import { oeffneErgoBericht } from './ergo-bericht.js?v=20261229m5';

'use strict';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

export const EMPFEHLUNGEN = [
  ['fortsetzung', 'Fortsetzung empfohlen'],
  ['ziel_erreicht', 'Ziel erreicht'],
  ['abklaerung', 'Ärztliche Abklärung erbeten'],
];

const MAX_FELD = 4000;   // wie MAX_TEXT in api-backend/routes/dokument-mail.js

/**
 * Dokumentation an das Berichtsfeld anhängen. Getipptes bleibt stehen, schon vorhandene Zeilen kommen nicht doppelt.
 * Passt nicht alles hinein, bleibt das Feld unverändert: Ein abgeschnittener Satz ginge sonst unbemerkt an die Arztpraxis.
 * @param {string} feld @param {string} doku  eine Zeile je Eintrag (berichtText)
 * @returns {{ text: string, neu: number, zuViel: number }}  zuViel: Zeichen über der Feldgrenze
 */
export function haengeDokuAn(feld, doku, max = MAX_FELD) {
  const da = new Set(feld.split('\n').map((z) => z.trim()));
  const neu = doku.split('\n').filter((z) => z.trim() && !da.has(z.trim()));
  if (!neu.length) return { text: feld, neu: 0, zuViel: 0 };
  const text = [feld.trim(), ...neu].filter(Boolean).join('\n');
  return text.length > max ? { text: feld, neu: 0, zuViel: text.length - max } : { text, neu: neu.length, zuViel: 0 };
}

const WEG_LABEL = { mail: 'E-Mail', fax: 'Fax', druck: 'Druck' };

const datumZeit = (iso) => {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** base64 → Blob-URL (PDF). */
export function pdfBlobUrl(base64, win = globalThis) {
  const bin = win.atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return win.URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
}

/** Text des Mail-Entwurfs, wenn die Praxis das PDF selbst anhängt. Kein Passwort darin. */
export function entwurfText(praxis = {}) {
  return [
    '[Bitte das heruntergeladene PDF anhängen, dann diese Zeile löschen.]',
    '',
    'Sehr geehrte Damen und Herren,',
    '',
    'anbei erhalten Sie unseren Therapiebericht. Das PDF ist passwortgeschützt; das Passwort teilen wir Ihnen telefonisch mit.',
    '',
    'Mit freundlichen kollegialen Grüßen',
    praxis.name || '',
    praxis.telefon ? `Tel. ${praxis.telefon}` : '',
  ].join('\n').trim();
}

async function api(supabase, pfad, { method = 'GET', body } = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('Bitte erneut anmelden.');
  const res = await fetch(`${API_BASE.replace(/\/+$/, '')}${pfad}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(json.error || `Fehler ${res.status}`); e.code = json.code; e.daten = json; throw e; }
  return json;
}

/**
 * Block an der Verordnung: Knopf + Liste der versandten Berichte.
 * @param {HTMLElement} el
 * @param {{supabase:object, rxId:string, arztId?:string|null, frage?:any, therapieBereich?:string|null}} deps
 */
export async function mountTherapiebericht(el, deps) {
  if (!el || !deps?.rxId) return;
  el.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" data-tb-neu style="font-size:12px;">Bericht erstellen</button>
    <div data-tb-liste style="margin-top:8px;"></div>`;
  const istErgo = ['ergo', 'ergotherapie'].includes(String(deps.therapieBereich || '').toLowerCase());
  el.querySelector('[data-tb-neu]').addEventListener('click', () => {
    const nachher = () => mountTherapiebericht(el, deps);
    if (istErgo) {
      oeffneErgoBericht({ ...deps, nachher, hilfe: { api, zeigeErgebnis, schliesseMitRueckfrage, pdfBlobUrl } });
    } else {
      oeffneBerichtDialog({ ...deps, nachher });
    }
  });
  await zeichneListe(el.querySelector('[data-tb-liste]'), deps);
}

/** Fehler als Meldung unten rechts statt als Browserfenster. @param {any} err */
function melde(err) {
  /** @type {any} */ (globalThis).showToast?.(err?.message || 'Das hat nicht geklappt. Bitte noch einmal versuchen.', 'error');
}

async function zeichneListe(host, deps) {
  const { data, error } = await deps.supabase.from('therapieberichte')
    .select('id, art, versand_weg, empfaenger, versendet_am, verschluesselt, passwort_telefonisch')
    .eq('prescription_id', deps.rxId).order('versendet_am', { ascending: false });
  if (error) { host.innerHTML = '<span class="text-muted" style="font-size:12px;">Berichte konnten nicht geladen werden.</span>'; return; }
  if (!data?.length) { host.innerHTML = ''; return; }
  host.innerHTML = data.map(b => `
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;padding:4px 0;border-top:1px solid var(--border);">
      <span>${esc(datumZeit(b.versendet_am))}</span>
      <span class="text-muted">${b.art === 'abschlussbericht' ? 'Abschlussbericht' : 'Zwischenbericht'} · ${esc(WEG_LABEL[b.versand_weg] || b.versand_weg)}${b.empfaenger ? ' an ' + esc(b.empfaenger) : ''}</span>
      <button type="button" class="btn-outline" data-tb-pdf="${esc(b.id)}" style="font-size:11px;padding:2px 8px;">PDF</button>
      ${b.verschluesselt && !b.passwort_telefonisch
        ? `<button type="button" class="btn-outline" data-tb-tel="${esc(b.id)}" style="font-size:11px;padding:2px 8px;" title="Vermerk setzen">Passwort telefonisch übermittelt?</button>`
        : (b.verschluesselt ? '<span class="text-muted">Passwort übermittelt ✓</span>' : '')}
    </div>`).join('');
  host.onclick = async (e) => {
    const pdf = e.target.closest('[data-tb-pdf]');
    if (pdf) {
      const w = window.open('', '_blank');
      try {
        const r = await api(deps.supabase, `/dokument/therapiebericht/${encodeURIComponent(pdf.dataset.tbPdf)}/pdf`);
        if (w) w.location.href = pdfBlobUrl(r.pdf_base64);
      } catch (err) { if (w) w.close(); melde(err); }
      return;
    }
    const tel = e.target.closest('[data-tb-tel]');
    if (tel) {
      tel.disabled = true;
      try { await api(deps.supabase, `/dokument/therapiebericht/${encodeURIComponent(tel.dataset.tbTel)}/passwort-telefonisch`, { method: 'POST', body: {} }); }
      catch (err) { melde(err); }
      await zeichneListe(host, deps);
    }
  };
}

/**
 * F12 (14.12.2026): Esc, ✕ und Klick daneben fragen vor dem Verwerfen. Ohne Rückfrage-Dialog
 * (Aufrufer ohne `frage`) bleibt es beim Schließen wie bisher.
 * @param {{ geaendert: () => boolean, frage: any, zu: () => void }} o
 */
export async function schliesseMitRueckfrage({ geaendert, frage, zu }) {
  if (!geaendert() || typeof frage !== 'function' || await darfVerwerfen(frage, 'Der Therapiebericht')) zu();
}

const anzahl = (/** @type {number} */ n) => (n === 1 ? '1 Eintrag' : `${n} Einträge`);
const DOKU_HTML = `
  <details class="tb-doku" data-tb-doku hidden>
    <summary>Behandlungsdokumentation <span class="doku-meta" data-tb-zahl></span></summary>
    <div data-tb-werkzeug hidden>
      <div class="tb-zeitraum" role="group" aria-label="Zeitraum der Dokumentation">
        <label>Von<input type="date" class="form-input" data-tb-von></label>
        <label>Bis<input type="date" class="form-input" data-tb-bis></label>
        <button type="button" class="btn-ghost" data-tb-alle hidden>Zeitraum zurücksetzen</button>
      </div>
      <button type="button" class="btn-ghost" data-tb-notizen>Dokumentation einfügen</button>
      <p class="doku-meta" data-tb-meldung role="status"></p>
    </div>
    <div class="tb-liste" data-tb-eintraege tabindex="0" role="region" aria-label="Einträge zu dieser Verordnung"></div>
  </details>`;

/**
 * Spalte neben dem Bericht: Dokumentation der Verordnung nachlesen, auf einen Zeitraum eingrenzen, übernehmen. Eingefügt wird
 * nur auf Klick: Interne Bemerkungen gingen sonst ungelesen an die Arztpraxis. Der Zeitraum gilt für Liste und Übernahme.
 * @param {HTMLElement} ov  Overlay des Dialogs, enthält DOKU_HTML
 * @param {{ supabase: any, rxId: string, nurMitInhalt: boolean }} o
 *   nurMitInhalt: Podologie dokumentiert im Fußbefund, eine leere Spalte sähe dort nach fehlender Dokumentation aus
 * @returns {() => void}  beim Schließen aufrufen
 */
function verdrahteDokuSpalte(ov, { supabase, rxId, nurMitInhalt }) {
  const el = (/** @type {string} */ s) => /** @type {any} */ (ov.querySelector(s));
  const spalte = el('[data-tb-doku]'), liste = el('[data-tb-eintraege]'), werkzeug = el('[data-tb-werkzeug]'), meldung = el('[data-tb-meldung]');
  const von = el('[data-tb-von]'), bis = el('[data-tb-bis]'), einfuegen = el('[data-tb-notizen]'), alle = el('[data-tb-alle]');
  /** @type {Awaited<ReturnType<typeof ladeBerichtDoku>>} */
  let doku = { fehler: false, gruppen: [], namen: {} };
  const zeige = (/** @type {boolean} */ an) => { spalte.hidden = !an; el('.modal')?.classList.toggle('tb-mit-doku', an); };
  const zaehle = (/** @type {typeof doku.gruppen} */ g) => g.reduce((n, x) => n + x.eintraege.length, 0);
  const hinweis = (/** @type {string} */ text) => `<p class="tb-leer">${text}</p>`;

  /** Was der Zeitraum trifft; `fehler`, solange er nicht stimmt. */
  const auswahl = () => {
    const fehler = von.validity.badInput || bis.validity.badInput ? 'Bitte das Datum vollständig eingeben.'
      : von.value && bis.value && von.value > bis.value ? '„Von“ liegt nach „Bis“. Bitte den Zeitraum ändern.' : '';
    return { fehler, gruppen: fehler ? [] : filtere(doku.gruppen, { von: von.value, bis: bis.value }) };
  };
  const zeichne = () => {
    const { fehler, gruppen } = auswahl(), gesamt = zaehle(doku.gruppen), treffer = zaehle(gruppen);
    const begrenzt = !!(von.value || bis.value || fehler);
    alle.hidden = !begrenzt;
    meldung.textContent = '';
    el('[data-tb-zahl]').textContent = begrenzt ? `${treffer} von ${gesamt} ${gesamt === 1 ? 'Eintrag' : 'Einträgen'}` : anzahl(gesamt);
    einfuegen.disabled = !gruppen.some((g) => g.eintraege.some(darfInBericht));
    liste.innerHTML = fehler ? hinweis(fehler)
      : !treffer ? hinweis('Im gewählten Zeitraum gibt es keine Einträge.')
        : gruppen.map((g) => g.eintraege.map((e) => eintragHtml(e, { namen: doku.namen, datum: g.datum, knapp: true, zusatz: !darfInBericht(e) ? 'wird nicht eingefügt' : nichtImBericht(e.text).length ? `ohne ${nichtImBericht(e.text).join(', ')}` : '' })).join('')).join('');
    liste.scrollTop = 0;
  };
  const lade = async () => {
    werkzeug.hidden = true;
    el('[data-tb-zahl]').textContent = 'wird geladen';
    liste.innerHTML = hinweis('Wird geladen …');
    zeige(!nurMitInhalt);
    const neu = await ladeBerichtDoku(supabase, rxId);
    if (!spalte.isConnected) return;   // geschlossen oder schon versendet
    doku = neu;
    if (doku.fehler) {
      zeige(true);
      spalte.open = true;   // sonst bleibt der Fehler am Handy unbemerkt
      el('[data-tb-zahl]').textContent = 'nicht geladen';
      liste.innerHTML = `${hinweis('Dokumentation konnte nicht geladen werden.')}<button type="button" class="btn-ghost" data-tb-nochmal>Erneut versuchen</button>`;
      el('[data-tb-nochmal]').onclick = async () => { await lade(); if (spalte.isConnected) liste.focus(); };
    } else if (!doku.gruppen.length) {
      zeige(!nurMitInhalt);
      el('[data-tb-zahl]').textContent = 'keine Einträge';
      liste.innerHTML = hinweis('Zu dieser Verordnung ist noch nichts dokumentiert.');
    } else {
      zeige(true);
      werkzeug.hidden = false;
      zeichne();
    }
  };

  // blur: Ein halb getipptes Datum löst kein `input` aus.
  for (const f of [von, bis]) for (const art of ['input', 'blur']) f.addEventListener(art, zeichne);
  alle.onclick = () => { von.value = ''; bis.value = ''; zeichne(); von.focus(); };
  einfuegen.onclick = () => {
    const feld = el('[data-tb-verlauf]');
    const { fehler, gruppen } = auswahl();
    if (fehler) { zeichne(); return; }
    const r = haengeDokuAn(feld.value, berichtText(gruppen));
    if (r.zuViel) { meldung.textContent = `Nicht eingefügt: ${r.zuViel} Zeichen zu viel für das Feld. Bitte den Zeitraum eingrenzen oder Passendes aus der Liste kopieren.`; return; }
    if (!r.neu) { meldung.textContent = 'Steht schon alles im Bericht.'; return; }
    feld.value = r.text;
    feld.rows = 7;
    meldung.textContent = `${anzahl(r.neu)} eingefügt.`;
    feld.focus();
    feld.setSelectionRange(feld.value.length, feld.value.length);
    feld.scrollTop = feld.scrollHeight;
  };
  // Neben dem Bericht offen, darunter (schmales Fenster) eingeklappt; auch beim Drehen des Tablets.
  const breit = globalThis.matchMedia('(min-width: 900px)');
  const stelle = () => { spalte.open = breit.matches; };
  breit.addEventListener('change', stelle);
  stelle();
  lade();
  return () => breit.removeEventListener('change', stelle);
}

/**
 * Der Dialog. Eigenes Overlay (Klassen aus dashboard.css), damit dashboard.html
 * nicht wächst und der Dialog überall aufgehen kann, wo eine Verordnung steht.
 */
export async function oeffneBerichtDialog({ supabase, rxId, arztId = null, nachher = null, frage = null, mitNotizen = false, podologie = false }) {
  let arzt = null;
  if (arztId) {
    const { data } = await supabase.from('aerzte').select('arzt_name, email, fax, telefon').eq('id', arztId).maybeSingle();
    arzt = data || null;
  }

  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `
    <div class="modal doku-fenster tb-fenster">
      <div class="modal-header">
        <span class="modal-title">Therapiebericht</span>
        <button type="button" class="modal-close" data-tb-zu aria-label="Schließen">✕</button>
      </div>
      <div class="modal-body" data-tb-body>
       <div>
        <p class="text-muted" style="margin:0 0 10px;font-size:13px;">
          An: <strong>${esc(arzt?.arzt_name || 'kein Arzt an der Verordnung')}</strong>.
          Patient, Verordnung, Behandlungen und Befund werden automatisch übernommen.
        </p>
        <label style="font-size:12px;color:var(--text-muted);">Art
          <select class="form-input" data-tb-art style="margin-bottom:10px;">
            <option value="zwischenbericht">Zwischenbericht</option>
            <option value="abschlussbericht">Abschlussbericht</option>
          </select>
        </label>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;" data-tb-chips>
          ${EMPFEHLUNGEN.map(([c, l]) => `<button type="button" class="btn-outline" data-tb-code="${c}" aria-pressed="false" style="font-size:12px;padding:4px 10px;">${esc(l)}</button>`).join('')}
        </div>
        <label style="font-size:12px;color:var(--text-muted);">Verlauf / Besonderheiten
          <textarea class="form-input" data-tb-verlauf rows="3" maxlength="${MAX_FELD}" style="margin-bottom:10px;"></textarea>
        </label>
       </div>${mitNotizen ? DOKU_HTML : ''}
       <div>
        <label style="font-size:12px;color:var(--text-muted);">Empfehlung (Ergänzung)
          <textarea class="form-input" data-tb-empf rows="2" maxlength="${MAX_FELD}" style="margin-bottom:10px;"></textarea>
        </label>
        <label style="font-size:12px;color:var(--text-muted);">E-Mail des Arztes
          <input class="form-input" type="email" data-tb-mail value="${esc(arzt?.email || '')}">
        </label>
        <p data-tb-fehler role="alert" style="color:var(--danger,#dc2626);font-size:12px;margin:8px 0 0;" hidden></p>
       </div>
      </div>
      <div class="modal-footer" style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;" data-tb-fuss>
        <button type="button" class="btn-ghost" data-tb-aktion="vorschau" style="flex-basis:auto;">Vorschau</button>
        <button type="button" class="btn-outline" data-tb-aktion="druck">Drucken</button>
        <button type="button" class="btn-outline" data-tb-aktion="fax">Fax</button>
        <button type="button" class="btn btn-primary" data-tb-aktion="mail" style="flex-basis:auto;">Per E-Mail senden</button>
      </div>
    </div>`;
  document.body.appendChild(ov);

  // Was beim Abschließen der Sitzungen notiert wurde, muss niemand abtippen. Nur mit Recht „Notizen“.
  const loeseSpalte = mitNotizen ? verdrahteDokuSpalte(ov, { supabase, rxId, nurMitInhalt: podologie }) : () => {};

  // Nach dem Ergebnis sind die Felder weg (zeigeErgebnis) — dann gibt es nichts mehr zu verlieren.
  const stand = () => {
    const f = ['[data-tb-art]', '[data-tb-verlauf]', '[data-tb-empf]', '[data-tb-mail]'].map(s => ov.querySelector(s));
    return f[1] ? JSON.stringify([...f.map(x => x?.value), ov.querySelector('[data-tb-code][aria-pressed="true"]')?.dataset.tbCode]) : null;
  };
  const anfang = stand();
  let fragt = false;
  const zu = () => { loeseSpalte(); ov.remove(); document.removeEventListener('keydown', esc_); };
  const versucheZu = async () => {
    if (fragt) return;
    fragt = true;
    try { await schliesseMitRueckfrage({ geaendert: () => stand() !== null && stand() !== anfang, frage, zu }); } finally { fragt = false; }
  };
  const esc_ = (e) => { if (e.key === 'Escape' && !fragt) versucheZu(); };
  document.addEventListener('keydown', esc_);
  ov.querySelector('[data-tb-zu]').onclick = versucheZu;
  ov.addEventListener('click', (e) => { if (e.target === ov) versucheZu(); });

  let code = null;
  ov.querySelector('[data-tb-chips]').onclick = (e) => {
    const b = e.target.closest('[data-tb-code]');
    if (!b) return;
    code = code === b.dataset.tbCode ? null : b.dataset.tbCode;
    ov.querySelectorAll('[data-tb-code]').forEach(x => {
      const an = x.dataset.tbCode === code;
      x.setAttribute('aria-pressed', String(an));
      // Theme-Klassen statt fester Farben (Dark-Theme-Regel).
      x.className = an ? 'btn btn-primary' : 'btn-outline';
    });
  };

  const fehler = (t) => { const f = ov.querySelector('[data-tb-fehler]'); f.textContent = t || ''; f.hidden = !t; };

  ov.querySelector('[data-tb-fuss]').onclick = async (e) => {
    const knopf = e.target.closest('[data-tb-aktion]');
    if (!knopf) return;
    const aktion = knopf.dataset.tbAktion;
    fehler('');
    // Fenster SOFORT im Klick öffnen — nach dem await blockt der Popup-Blocker.
    const fenster = (aktion === 'vorschau' || aktion === 'druck' || aktion === 'fax') ? window.open('', '_blank') : null;
    const knoepfe = ov.querySelectorAll('[data-tb-aktion]');
    knoepfe.forEach(k => { k.disabled = true; });
    try {
      const anfrageDaten = {
        aktion, prescription_id: rxId,
        art: ov.querySelector('[data-tb-art]').value,
        empfehlung_code: code,
        verlauf: ov.querySelector('[data-tb-verlauf]').value,
        empfehlung: ov.querySelector('[data-tb-empf]').value,
        an_email: ov.querySelector('[data-tb-mail]').value.trim(),
      };
      const r = await api(supabase, '/dokument/therapiebericht', {
        method: 'POST',
        body: anfrageDaten,
      });
      if (r.pdf_base64 && fenster) fenster.location.href = pdfBlobUrl(r.pdf_base64);
      if (aktion === 'fax' && r.gesendet && fenster) fenster.close();
      if (aktion === 'vorschau') { knoepfe.forEach(k => { k.disabled = false; }); return; }
      zeigeErgebnis(ov, r, aktion, supabase, { anfrageDaten, nachher });
      if (r.bericht_id && typeof nachher === 'function') nachher();
    } catch (err) {
      if (fenster) fenster.close();
      if (aktion === 'mail' && err?.code === 'VERSAND_UNKLAR' && err?.daten?.passwort) {
        zeigeErgebnis(ov, err.daten, aktion, supabase, { anfrageDaten, nachher });
        return;
      }
      fehler(err.message);
      knoepfe.forEach(k => { k.disabled = false; });
    }
  };
}

function zeigeErgebnis(ov, r, aktion, supabase, { anfrageDaten = null, nachher = null } = {}) {
  ov.querySelector('.modal').classList.remove('tb-mit-doku');
  const body = ov.querySelector('[data-tb-body]');
  const fuss = ov.querySelector('[data-tb-fuss]');
  const tel = r.arzt?.telefon ? `<a href="tel:${esc(r.arzt.telefon.replace(/[^\d+]/g, ''))}" class="btn btn-secondary btn-sm">Arzt anrufen: ${esc(r.arzt.telefon)}</a>` : '';
  let berichtId = r.bericht_id || null;

  if (aktion === 'mail') {
    const selbst = !r.gesendet;
    const istUnklar = r.code === 'VERSAND_UNKLAR' || r.mail_status === 'unklar';
    const nochNichtVermerkt = selbst && !berichtId;
    body.innerHTML = `
      <p data-tb-kopf style="margin:0 0 8px;">${selbst
        ? (istUnklar
          ? '<strong>Versand unklar</strong> — bitte prüfen Sie zuerst Ihren Postausgang, bevor Sie erneut senden. Das einmalige PDF-Passwort sehen Sie unten; der Bericht wurde noch <strong>nicht</strong> als versendet in der Akte vermerkt.'
          : nochNichtVermerkt
            ? '<strong>Nicht eingerichtet</strong> — das verschlüsselte PDF wurde heruntergeladen. Der Bericht wurde noch <strong>nicht</strong> als versendet in der Akte vermerkt. Bitte im Mailprogramm an den Arzt anhängen und anschließend hier bestätigen.'
            : 'Das verschlüsselte PDF wurde heruntergeladen. Bitte im Mailprogramm an den Arzt anhängen.')
        : `Bericht an <strong>${esc(r.empfaenger || '')}</strong> — <strong>Vom Mailserver angenommen</strong>.`}</p>
      <p style="margin:0 0 4px;font-size:12px;color:var(--text-muted);">Passwort — bitte telefonisch durchgeben, nicht per Mail. Es wird nicht gespeichert.</p>
      <div style="font:600 28px/1.3 ui-monospace,Consolas,monospace;letter-spacing:.12em;padding:10px 14px;border:2px dashed var(--border);border-radius:8px;margin-bottom:12px;user-select:all;">${esc(r.passwort || '')}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        ${tel}
        ${selbst ? '<button type="button" class="btn btn-secondary btn-sm" data-tb-entwurf>Mail-Entwurf öffnen</button>' : ''}
        ${nochNichtVermerkt ? `<button type="button" class="btn btn-primary btn-sm" data-tb-vermerken>${istUnklar ? 'Versand im Postausgang bestätigt — in Akte vermerken' : 'Selbst versendet — in Akte vermerken'}</button>` : ''}
        <label style="font-size:13px;display:flex;gap:6px;align-items:center;"><input type="checkbox" data-tb-telok${nochNichtVermerkt ? ' disabled title="Erst nach dem Vermerken in der Akte möglich"' : ''}> Passwort telefonisch übermittelt</label>
      </div>
      <p data-tb-vermerk-status style="margin:8px 0 0;font-size:12px;color:var(--text-muted);" hidden></p>
      ${r.code === 'SMTP_FEHLT' ? `<p style="margin:10px 0 0;font-size:13px;">Kein Postfach verbunden — ${einrichtenLinkHtml()}</p>` : ''}`;
    body.querySelector('[data-mailversand-link]')?.addEventListener('click', () => ov.querySelector('[data-tb-zu]').click());
    if (selbst && !istUnklar && r.pdf_base64) {
      const a = document.createElement('a');
      a.href = pdfBlobUrl(r.pdf_base64); a.download = r.dateiname || 'Therapiebericht.pdf';
      document.body.appendChild(a); a.click(); a.remove();
    }
    body.querySelector('[data-tb-entwurf]')?.addEventListener('click', () => {
      globalThis.location.href = mailtoLink({ to: r.empfaenger || '', subject: 'Therapiebericht', text: entwurfText(r.praxis) });
    });
    const kopfEl = body.querySelector('[data-tb-kopf]');
    const telCb = body.querySelector('[data-tb-telok]');
    const vermerkBtn = body.querySelector('[data-tb-vermerken]');
    const vermerkInfo = body.querySelector('[data-tb-vermerk-status]');
    vermerkBtn?.addEventListener('click', async () => {
      if (!anfrageDaten) return;
      vermerkBtn.disabled = true;
      vermerkBtn.textContent = 'Wird vermerkt…';
      try {
        const res = await api(supabase, '/dokument/therapiebericht', {
          method: 'POST',
          body: { ...anfrageDaten, manuell_vermerken: true },
        });
        berichtId = res.bericht_id;
        vermerkBtn.remove();
        if (kopfEl) kopfEl.innerHTML = 'Bericht in der Akte als manuell versendet vermerkt ✓';
        if (telCb) { telCb.disabled = false; telCb.title = ''; }
        if (vermerkInfo) { vermerkInfo.textContent = 'Sie können jetzt auch die telefonische Passwort-Übermittlung vermerken.'; vermerkInfo.hidden = false; }
        if (typeof nachher === 'function') nachher();
      } catch (err) {
        vermerkBtn.disabled = false;
        vermerkBtn.textContent = istUnklar ? 'Versand im Postausgang bestätigt — in Akte vermerken' : 'Selbst versendet — in Akte vermerken';
        melde(err);
      }
    });
    telCb.addEventListener('change', async (e) => {
      if (!e.target.checked || !berichtId) return;
      e.target.disabled = true;
      try { await api(supabase, `/dokument/therapiebericht/${encodeURIComponent(berichtId)}/passwort-telefonisch`, { method: 'POST', body: {} }); }
      catch (err) { e.target.checked = false; e.target.disabled = false; melde(err); }
    });
  } else if (aktion === 'fax') {
    if (r.gesendet) {
      body.innerHTML = `
        <p style="margin:0 0 8px;">Bericht erstellt und in der Akte vermerkt.</p>
        <p style="margin:0 0 8px;font-size:13px;">Vom Mailserver an Ihren Fax-Dienst übergeben (Empfang bitte prüfen).</p>
        ${r.empfaenger ? `<p style="margin:0 0 8px;font-size:12px;color:var(--text-muted);">Empfänger: <strong>${esc(r.empfaenger)}</strong></p>` : ''}`;
    } else {
      const nochNichtVermerkt = !berichtId;
      const hinweise = {
        SAAS: 'In der Cloud-Version versendet Praxura keine Faxe. Drucken Sie das PDF und faxen Sie es mit Ihrem Gerät.',
        KEIN_SMTP: 'Kein Postfach verbunden. Drucken Sie das PDF und faxen Sie es mit Ihrem Gerät oder verbinden Sie unter Einstellungen → E-Mail-Versand ein Postfach.',
        KEIN_MUSTER: 'Hinterlegen Sie unter Einstellungen das Adressmuster Ihres Fax-Dienstes.',
        KEINE_FAXNUMMER: 'Beim Arzt ist keine Faxnummer hinterlegt.',
      };
      const hinweis = hinweise[r.fax_hinweis] || 'Das Fax konnte nicht automatisch versendet werden.';
      const faxKopfLabel = r.mail_status === 'keine_adresse' ? 'Keine Faxnummer hinterlegt' : 'Nicht eingerichtet';
      body.innerHTML = `
        <p data-tb-kopf style="margin:0 0 8px;">${nochNichtVermerkt
          ? `<strong>${faxKopfLabel}</strong> — das PDF ist in einem neuen Fenster geöffnet. Der Bericht wurde noch <strong>nicht</strong> als versendet in der Akte vermerkt.`
          : 'Bericht erstellt und in der Akte vermerkt. Das PDF ist in einem neuen Fenster geöffnet — dort drucken.'}</p>
        <p style="margin:0 0 8px;font-size:13px;color:var(--text-muted);">${esc(hinweis)}</p>
        ${r.empfaenger ? `<p style="margin:0 0 8px;font-size:13px;">Fax an: <strong>${esc(r.empfaenger)}</strong></p>` : ''}
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="btn btn-secondary btn-sm" data-tb-deckblatt>Fax-Deckblatt drucken</button>
          ${nochNichtVermerkt ? '<button type="button" class="btn btn-primary btn-sm" data-tb-vermerken>Selbst gefaxt — in Akte vermerken</button>' : ''}
        </div>
        <p data-tb-vermerk-status style="margin:8px 0 0;font-size:12px;color:var(--text-muted);" hidden></p>`;
      body.querySelector('[data-tb-deckblatt]')?.addEventListener('click', () => {
        druckeFaxDeckblatt({ praxis: r.praxis || {}, empfaenger: { name: r.arzt?.name || '', fax: r.arzt?.fax || '', telefon: r.arzt?.telefon || '' }, betreff: 'Therapiebericht' });
      });
      const kopfEl = body.querySelector('[data-tb-kopf]');
      const vermerkBtn = body.querySelector('[data-tb-vermerken]');
      const vermerkInfo = body.querySelector('[data-tb-vermerk-status]');
      vermerkBtn?.addEventListener('click', async () => {
        if (!anfrageDaten) return;
        vermerkBtn.disabled = true;
        vermerkBtn.textContent = 'Wird vermerkt…';
        try {
          const res = await api(supabase, '/dokument/therapiebericht', {
            method: 'POST',
            body: { ...anfrageDaten, manuell_vermerken: true },
          });
          berichtId = res.bericht_id;
          vermerkBtn.remove();
          if (kopfEl) kopfEl.innerHTML = 'Bericht in der Akte als manuell gefaxt vermerkt ✓';
          if (vermerkInfo) { vermerkInfo.textContent = ''; vermerkInfo.hidden = true; }
          if (typeof nachher === 'function') nachher();
        } catch (err) {
          vermerkBtn.disabled = false;
          vermerkBtn.textContent = 'Selbst gefaxt — in Akte vermerken';
          melde(err);
        }
      });
    }
  } else {
    body.innerHTML = `
      <p style="margin:0 0 8px;">Bericht erstellt und in der Akte vermerkt. Das PDF ist in einem neuen Fenster geöffnet — dort drucken.</p>`;
  }
  fuss.innerHTML = '<button type="button" class="btn btn-primary" data-tb-fertig>Fertig</button>';
  fuss.onclick = (e) => { if (e.target.closest('[data-tb-fertig]')) ov.querySelector('[data-tb-zu]').click(); };
}
