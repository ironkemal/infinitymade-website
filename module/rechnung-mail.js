/**
 * rechnung-mail.js — Rechnung an den Patienten per E-Mail (P1, K9, 31.10.2026).
 *
 * Warum es das gibt: im Gespräch mit P1 wurde „Rechnung per Mail" zugesagt, es
 * gab nur Drucken. Das PDF entsteht auf dem Server (api-backend/lib/rechnung-pdf.js),
 * immer passwortgeschützt (compliance/LEGAL_DECISIONS.md 2026-10-31). Versand:
 * Box → SMTP der Praxis, SaaS → Gmail-Konto der Praxis (onprem O-233). Klappt
 * der Versand nicht, bekommt die Praxis PDF + Passwort zum selbst Senden.
 *
 * Erste Verwendung: Rechnungsansicht (#invView), Knopf #invvMailBtn —
 * eingehängt von module/rechnung-ansicht.js.
 */

import { einrichtenLinkHtml } from './mailversand.js?v=20261221b1';

let d = null;
let aktuelleRechnung = null;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Ergebnistext nach dem Versuch — ohne DOM, damit prüfbar. */
export function ergebnisText(antwort) {
  if (antwort?.gesendet) {
    return { ok: true, text: `Die Rechnung an ${antwort.empfaenger} wurde vom Mailserver angenommen${antwort.weg === 'gmail' ? ' (über Ihr Gmail-Konto)' : ''}.` };
  }
  if (antwort?.code === 'VERSAND_UNKLAR' || antwort?.mail_status === 'unklar') {
    return {
      ok: false,
      einrichten: false,
      text: 'Versand unklar — bitte prüfen Sie zuerst Ihren Postausgang, bevor Sie erneut senden. Falls die E-Mail dort fehlt, können Sie das PDF herunterladen und selbst senden.',
    };
  }
  const gruende = {
    KEINE_EMAIL: 'Für diesen Empfänger ist keine E-Mail-Adresse hinterlegt.',
    VERSAND_NICHT_EINGERICHTET: 'Der E-Mail-Versand ist nicht eingerichtet (kein Postfach verbunden).',
    GMAIL_NICHT_VERBUNDEN: 'Gmail ist nicht verbunden.',
    gmail_reauth_required: 'Die Gmail-Verbindung ist abgelaufen – bitte neu verbinden.',
  };
  // Bei fehlendem/abgelaufenem Postfach den Weg zur Einstellung zeigen (AUFTRAG-MAILVERSAND).
  const einrichten = ['VERSAND_NICHT_EINGERICHTET', 'GMAIL_NICHT_VERBUNDEN', 'gmail_reauth_required'].includes(antwort?.code);
  return { ok: false, einrichten, text: `${gruende[antwort?.code] || antwort?.error || 'Die E-Mail konnte nicht versendet werden.'} Sie können das PDF herunterladen und selbst senden.` };
}

function pdfLink(base64, dateiname) {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  return `<a class="btn-ghost" href="${url}" download="${esc(dateiname || 'Rechnung.pdf')}" style="text-decoration:none;">PDF herunterladen</a>`;
}

function modal() {
  let el = document.getElementById('rechnungMailModal');
  if (el) return el;
  el = document.createElement('div');
  el.className = 'modal-overlay';
  el.id = 'rechnungMailModal';
  el.hidden = true;
  el.innerHTML = `
    <div class="modal">
      <div class="modal-header"><span class="modal-title">Rechnung per E-Mail senden</span>
        <button class="modal-close" type="button" data-rm-schliessen>✕</button></div>
      <div class="modal-body" id="rmBody"></div>
    </div>`;
  document.body.appendChild(el);
  el.addEventListener('click', ev => { if (ev.target === el || ev.target.closest('[data-rm-schliessen]')) el.hidden = true; });
  return el;
}

async function oeffnen() {
  const inv = aktuelleRechnung;
  if (!inv) return;
  const m = modal();
  const body = m.querySelector('#rmBody');
  // Abweichender Empfänger (0211): nur dessen Adresse, nie ersatzweise die des Patienten.
  const dritter = inv.empfaenger_snapshot?.art === 'dritter' ? inv.empfaenger_snapshot : null;
  let email = dritter?.email || '';
  if (!dritter && inv.patient_id) {
    const { data } = await d.supabase.from('leads').select('email').eq('id', inv.patient_id).maybeSingle();
    email = data?.email || '';
  }
  body.innerHTML = `
    <label style="display:block;font-size:13px;margin-bottom:6px;">An (${dritter ? `E-Mail von ${esc(dritter.name)}` : 'E-Mail des Patienten'})</label>
    <input type="email" id="rmAn" class="input" value="${esc(email)}" placeholder="name@beispiel.de" style="width:100%;">
    <p style="font-size:13px;color:var(--text-muted);margin-top:10px;line-height:1.5;">
      Die Rechnung geht als passwortgeschütztes PDF. Das Passwort sehen Sie nach dem Senden –
      bitte teilen Sie es ${dritter ? 'dem Empfänger' : 'dem Patienten'} persönlich oder telefonisch mit, nicht per E-Mail.<br>
      Bei Versand über Gmail: ein Google-Workspace-Konto mit Auftragsverarbeitungsvertrag ist Pflicht der Praxis.</p>
    <label id="rmBestaetigenFeld" style="display:flex;gap:8px;align-items:center;min-height:44px;font-size:13px;">
      <input type="checkbox" id="rmBestaetigen"> <span>Diese Adresse gehört zu ${esc(dritter?.name || '')} oder zur behandelten Person.</span></label>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">
      <button class="btn-ghost" type="button" data-rm-schliessen>Abbrechen</button>
      <button class="btn-primary" type="button" id="rmSenden">Senden</button>
    </div>`;
  // Andere Adresse als in der Akte: vor dem Senden bestätigen.
  const feld = body.querySelector('#rmBestaetigenFeld');
  const abweichend = () => { feld.style.display = dritter && body.querySelector('#rmAn').value.trim() !== email ? 'flex' : 'none'; };
  body.querySelector('#rmAn').addEventListener('input', abweichend);
  abweichend();
  m.hidden = false;
  body.querySelector('#rmSenden').addEventListener('click', () => senden(body));
}

async function senden(body) {
  const knopf = body.querySelector('#rmSenden');
  const an = body.querySelector('#rmAn').value.trim();
  const an_bestaetigt = body.querySelector('#rmBestaetigen').checked;
  knopf.disabled = true; knopf.textContent = 'Wird gesendet…';
  let antwort;
  try {
    const res = await fetch(`${String(d.apiBasis).replace(/\/+$/, '')}/dokument/rechnung`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await d.token()) },
      body: JSON.stringify({ aktion: 'mail', invoice_id: aktuelleRechnung.id, an_email: an, an_bestaetigt }),
    });
    antwort = await res.json().catch(() => ({}));
    if (!res.ok && !antwort.passwort) { d.showToast(antwort.error || 'Senden fehlgeschlagen.', 'error'); knopf.disabled = false; knopf.textContent = 'Senden'; return; }
  } catch {
    d.showToast('Keine Verbindung zum Server.', 'error'); knopf.disabled = false; knopf.textContent = 'Senden'; return;
  }
  const e = ergebnisText(antwort);
  body.innerHTML = `
    <p style="font-size:14px;line-height:1.5;color:var(--text-main);">${esc(e.text)}</p>
    ${e.einrichten ? `<p style="margin:6px 0 0;" data-rm-schliessen>${einrichtenLinkHtml()}</p>` : ''}
    <div style="margin-top:12px;padding:12px;border-radius:8px;background:var(--bg-card-solid);border:1px solid var(--border, rgba(0,0,0,.12));">
      <div style="font-size:12px;color:var(--text-muted);">Passwort für das PDF (nur jetzt sichtbar)</div>
      <div style="font-size:22px;font-weight:700;letter-spacing:2px;font-family:monospace;margin-top:4px;">${esc(antwort.passwort || '')}</div>
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">
      ${antwort.pdf_base64 ? pdfLink(antwort.pdf_base64, antwort.dateiname) : ''}
      <button class="btn-primary" type="button" data-rm-schliessen>Fertig</button>
    </div>`;
  if (e.ok) d.showToast('Rechnung vom Mailserver angenommen.', 'success');
}

/** Einmal aufrufen; danach zeigt jeder Aufruf von merke(inv) den Knopf für diese Rechnung. */
export function mountRechnungMail(deps) {
  d = deps;
  document.getElementById('invvMailBtn')?.addEventListener('click', () => void oeffnen());
}

/** Bei jedem Öffnen der Rechnungsansicht: Knopf nur für abgeschlossene Rechnungen. */
export function merkeRechnungFuerMail(inv) {
  aktuelleRechnung = inv || null;
  const knopf = document.getElementById('invvMailBtn');
  if (!knopf) return;
  const entwurf = !inv || inv.status === 'draft';
  knopf.disabled = entwurf;
  knopf.title = entwurf ? 'Entwürfe werden nicht versendet – bitte zuerst abschließen.' : 'Rechnung als passwortgeschütztes PDF per E-Mail senden';
}
