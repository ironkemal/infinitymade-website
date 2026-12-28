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
import { berichtTextFuer } from './behandlungsdoku-daten.js?v=20261227m1';
import { LOGO_VORLAGEN, oeffneLogoBericht } from './logo-bericht.js?v=20261228tb';
import { darfVerwerfen } from './verwerfen-schutz.js?v=20261225bt4';

'use strict';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

export const EMPFEHLUNGEN = [
  ['fortsetzung', 'Fortsetzung empfohlen'],
  ['ziel_erreicht', 'Ziel erreicht'],
  ['abklaerung', 'Ärztliche Abklärung erbeten'],
];

/**
 * Sitzungsnotizen als Zeilen „09.11.2026: Text" für das Feld Verlauf.
 * @param {Array<{done_at?: string|null, notes?: string|null}>|null|undefined} sitzungen
 * @returns {string}
 */
export function notizenText(sitzungen) {
  return (sitzungen || []).filter(s => s.notes?.trim()).map(s => {
    const d = s.done_at ? new Date(s.done_at).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
    return [d, s.notes.trim().replace(/\s*\n\s*/g, ' ')].filter(Boolean).join(': ');
  }).join('\n');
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
 * @param {{supabase:object, rxId:string, arztId?:string|null, frage?:any, mitNotizen?:boolean, logo?:boolean}} deps  logo: eigene Vorlagen (logo-bericht.js)
 */
export async function mountTherapiebericht(el, deps) {
  if (!el || !deps?.rxId) return;
  el.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" data-tb-neu style="font-size:12px;">Bericht erstellen</button>
    <div data-tb-liste style="margin-top:8px;"></div>`;
  el.querySelector('[data-tb-neu]').addEventListener('click', () => {
    const nachher = () => mountTherapiebericht(el, deps);
    if (deps.logo) return oeffneLogoBericht({ ...deps, nachher, hilfe: { api, zeigeErgebnis, schliesseMitRueckfrage, pdfBlobUrl } });
    return oeffneBerichtDialog({ ...deps, nachher });
  });
  await zeichneListe(el.querySelector('[data-tb-liste]'), deps);
}

/** Fehler als Meldung unten rechts statt als Browserfenster. @param {any} err */
function melde(err) {
  /** @type {any} */ (globalThis).showToast?.(err?.message || 'Das hat nicht geklappt. Bitte noch einmal versuchen.', 'error');
}

async function zeichneListe(host, deps) {
  const { data, error } = await deps.supabase.from('therapieberichte')
    .select(`id, art, versand_weg, empfaenger, versendet_am, verschluesselt, passwort_telefonisch${deps.logo ? ', vorlage:inhalt_snapshot->>vorlage' : ''}`)
    .eq('prescription_id', deps.rxId).order('versendet_am', { ascending: false });
  if (error) { host.innerHTML = '<span class="text-muted" style="font-size:12px;">Berichte konnten nicht geladen werden.</span>'; return; }
  if (!data?.length) { host.innerHTML = ''; return; }
  host.innerHTML = data.map(b => `
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;padding:4px 0;border-top:1px solid var(--border);">
      <span>${esc(datumZeit(b.versendet_am))}</span>
      <span class="text-muted">${esc(LOGO_VORLAGEN[b.vorlage] || (b.art === 'abschlussbericht' ? 'Abschlussbericht' : 'Zwischenbericht'))} · ${esc(WEG_LABEL[b.versand_weg] || b.versand_weg)}${b.empfaenger ? ' an ' + esc(b.empfaenger) : ''}</span>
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

/**
 * Der Dialog. Eigenes Overlay (Klassen aus dashboard.css), damit dashboard.html
 * nicht wächst und der Dialog überall aufgehen kann, wo eine Verordnung steht.
 */
export async function oeffneBerichtDialog({ supabase, rxId, arztId = null, nachher = null, frage = null, mitNotizen = false }) {
  let arzt = null;
  if (arztId) {
    const { data } = await supabase.from('aerzte').select('arzt_name, email, fax, telefon').eq('id', arztId).maybeSingle();
    arzt = data || null;
  }

  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `
    <div class="modal" style="max-width:620px;">
      <div class="modal-header">
        <span class="modal-title">Therapiebericht</span>
        <button type="button" class="modal-close" data-tb-zu>✕</button>
      </div>
      <div class="modal-body" data-tb-body>
        <p class="text-muted" style="margin:0 0 10px;font-size:13px;">
          An: <strong>${esc(arzt?.arzt_name || 'kein Arzt an der Verordnung')}</strong>.
          Patient, Verordnung, Behandlungen und Befund werden automatisch übernommen.
        </p>
        <label style="font-size:12px;color:var(--text-muted);">Art
          <select class="form-input" data-tb-art style="display:block;font-size:13px;margin-bottom:10px;">
            <option value="zwischenbericht">Zwischenbericht</option>
            <option value="abschlussbericht">Abschlussbericht</option>
          </select>
        </label>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;" data-tb-chips>
          ${EMPFEHLUNGEN.map(([c, l]) => `<button type="button" class="btn-outline" data-tb-code="${c}" aria-pressed="false" style="font-size:12px;padding:4px 10px;">${esc(l)}</button>`).join('')}
        </div>
        <label style="font-size:12px;color:var(--text-muted);">Verlauf / Besonderheiten
          <textarea class="form-input" data-tb-verlauf rows="3" maxlength="4000" style="display:block;width:100%;font-size:13px;margin-bottom:10px;"></textarea>
        </label>
        <button type="button" class="btn-ghost" data-tb-notizen style="font-size:12px;margin:0 0 10px;" hidden>Dokumentation einfügen</button>
        <label style="font-size:12px;color:var(--text-muted);">Empfehlung (Ergänzung)
          <textarea class="form-input" data-tb-empf rows="2" maxlength="4000" style="display:block;width:100%;font-size:13px;margin-bottom:10px;"></textarea>
        </label>
        <label style="font-size:12px;color:var(--text-muted);">E-Mail des Arztes
          <input class="form-input" type="email" data-tb-mail value="${esc(arzt?.email || '')}" style="display:block;width:100%;font-size:13px;">
        </label>
        <p data-tb-fehler style="color:var(--danger,#dc2626);font-size:12px;margin:8px 0 0;" hidden></p>
      </div>
      <div class="modal-footer" style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;" data-tb-fuss>
        <button type="button" class="btn-ghost" data-tb-aktion="vorschau">Vorschau</button>
        <button type="button" class="btn-outline" data-tb-aktion="druck">Drucken</button>
        <button type="button" class="btn-outline" data-tb-aktion="fax">Fax</button>
        <button type="button" class="btn btn-primary" data-tb-aktion="mail">Per E-Mail senden</button>
      </div>
    </div>`;
  document.body.appendChild(ov);

  // Was beim Abschließen der Sitzungen notiert wurde, muss niemand abtippen. Eingefügt wird nur auf
  // Klick: interne Bemerkungen gehen sonst ungelesen an die Arztpraxis.
  // Nur mit Recht „Notizen“. Fehlt die neue Tabelle noch (Box vor 0190), kommen die alten Sitzungsnotizen.
  const alteNotizen = async () => notizenText((await supabase.from('prescription_sessions').select('done_at, notes').eq('prescription_id', rxId)
    .not('notes', 'is', null).order('session_number', { ascending: true })).data);
  if (mitNotizen) berichtTextFuer(supabase, rxId).then((neu) => neu || alteNotizen()).then((text) => {
    const knopf = ov.querySelector('[data-tb-notizen]');
    if (!text || !knopf) return;
    knopf.hidden = false;
    knopf.onclick = () => {
      const feld = ov.querySelector('[data-tb-verlauf]');
      feld.value = [feld.value.trim(), text].filter(Boolean).join('\n').slice(0, 4000);
      feld.rows = 7; knopf.hidden = true; feld.focus();
    };
  }).catch(() => {});

  // Nach dem Ergebnis sind die Felder weg (zeigeErgebnis) — dann gibt es nichts mehr zu verlieren.
  const stand = () => {
    const f = ['[data-tb-art]', '[data-tb-verlauf]', '[data-tb-empf]', '[data-tb-mail]'].map(s => ov.querySelector(s));
    return f[1] ? JSON.stringify([...f.map(x => x?.value), ov.querySelector('[data-tb-code][aria-pressed="true"]')?.dataset.tbCode]) : null;
  };
  const anfang = stand();
  let fragt = false;
  const zu = () => { ov.remove(); document.removeEventListener('keydown', esc_); };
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

function zeigeErgebnis(ov, r, aktion, supabase, { anfrageDaten = null, nachher = null, wem = 'den Arzt' } = {}) {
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
            ? `<strong>Nicht eingerichtet</strong> — das verschlüsselte PDF wurde heruntergeladen. Der Bericht wurde noch <strong>nicht</strong> als versendet in der Akte vermerkt. Bitte im Mailprogramm an ${wem} anhängen und anschließend hier bestätigen.`
            : `Das verschlüsselte PDF wurde heruntergeladen. Bitte im Mailprogramm an ${wem} anhängen.`)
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
    body.querySelector('[data-mailversand-link]')?.addEventListener('click', () => ov.remove());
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
