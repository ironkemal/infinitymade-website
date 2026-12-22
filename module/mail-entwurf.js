/**
 * mail-entwurf.js — „Mail vorbereiten" in der Box: Patientenmail im eigenen Mailprogramm.
 *
 * Herkunft: KHS K2b.15, Entscheidung K-19 e (05.10.2026). In der Box gibt es
 * weder Gmail-OAuth noch (meist) SMTP. Zwei Wege führen deshalb hierher:
 *   1. Termin-Anfrage bestätigen/ablehnen/Gegenangebot/Nachricht — der Server
 *      antwortet dort mit `mailEntwurf {to, subject, text}` statt zu senden
 *      (api-backend/lib/mail-entwurf.js). Aufrufer: module/anfrage-bearbeiten.js,
 *      dashboard.js (Anfragen-Panel) über `window.mailEntwurfOeffnen`.
 *   2. Das Compose-Modal (`openComposeModal`, 6 Aufrufer): `#composeSendBtn`
 *      (Gmail) wird in der Box verborgen, daneben „Mail vorbereiten" (mailto).
 *      Verborgen statt ersetzt: dashboard.js hängt seinen Listener ohne `?.` an
 *      genau diese ID — dieses Modul läuft als Import VOR dem dashboard.js-Rumpf.
 * Direktversand aus dem Praxispostfach: Ops #335 (nach Launch).
 */
import { IST_KUTU } from '../supabase-config.js';
import { einrichtenLink } from './mailversand.js?v=20261221b1';
import { sendeStil } from './sende-animation.js?v=20261222ki1';

export const MAIL_STATUS_TEXTE = Object.freeze({
  angenommen: 'Vom Mailserver angenommen',
  nicht_gesendet: 'Nicht gesendet',
  unklar: 'Versand unklar',
  nicht_eingerichtet: 'Nicht eingerichtet',
  keine_adresse: 'Keine E-Mail-Adresse hinterlegt',
});

/** Einheitlicher ehrlicher Statustext — niemals „zugestellt". */
export function mailStatusText(status) {
  return MAIL_STATUS_TEXTE[String(status || '')] || '';
}

export function mailtoLink({ to, subject, text } = {}) {
  const teile = [];
  if (subject) teile.push(`subject=${encodeURIComponent(subject)}`);
  if (text) teile.push(`body=${encodeURIComponent(String(text).replace(/\r?\n/g, '\r\n'))}`); // RFC 6068: CRLF (Outlook)
  return `mailto:${encodeURIComponent(to || '').replace(/%40/g, '@')}${teile.length ? `?${teile.join('&')}` : ''}`;
}

/** Öffnet den Entwurf im Browser-Dialog (mit Kopieren + mailto) oder direkt per mailto. */
export function mailEntwurfOeffnen(entwurf, win = globalThis, opt = {}) {
  if (!entwurf?.to) return false;
  const { status = 'nicht_eingerichtet', hinweis = '' } = opt || {};
  const doc = win.document;
  const anfragen = doc?.getElementById('panel-anfragen');
  if (anfragen && status === 'nicht_eingerichtet' && !doc.getElementById('anfragenMailEinrichten')) {
    const hinweisEl = doc.createElement('p');
    hinweisEl.id = 'anfragenMailEinrichten';
    hinweisEl.className = 'form-hint';
    const link = einrichtenLink(doc);
    link.style.display = 'inline-block';
    hinweisEl.append('Direkt aus Praxura senden: ', link);
    const liste = doc.getElementById('anfragenList');
    if (liste && anfragen.contains(liste)) liste.before(hinweisEl); else anfragen.append(hinweisEl);
  }

  const linkHref = mailtoLink(entwurf);
  if (typeof win.showHtmlModal === 'function' && doc?.getElementById?.('htmlModal')) {
    // Aufrufer sitzen meist selbst in einem onConfirm von showHtmlModal, das danach
    // den (gleichen) htmlModal schließt und die Knopf-Handler löscht. Ohne Aufschub
    // wäre dieser Dialog sofort wieder zu.
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    let title = 'E-Mail senden (Browser / Mailprogramm)';
    let beschreibung = 'Direktversand ist noch nicht eingerichtet. Sie können die Mail im Mailprogramm öffnen oder direkt für Webmail (z. B. Gmail, IONOS, Outlook im Browser) kopieren.';
    if (status === 'unklar') {
      title = 'Versand unklar — E-Mail-Entwurf';
      beschreibung = `Versand unklar${hinweis ? ` (${hinweis})` : ''}. Bitte prüfen Sie zuerst Ihren Postausgang, bevor Sie die E-Mail erneut senden. Falls sie dort nicht erscheint, können Sie den Text unten kopieren oder im Mailprogramm öffnen.`;
    } else if (status === 'nicht_gesendet') {
      title = 'E-Mail nicht gesendet — Kopiertext';
      beschreibung = `Nicht gesendet${hinweis ? `: ${hinweis}` : '.'} Sie können die E-Mail im Mailprogramm öffnen oder direkt für Webmail kopieren.`;
    }
    const zeige = () => win.showHtmlModal({
      title,
      confirmText: 'Im Mailprogramm öffnen',
      html: `
        <p style="font-size:12.5px;color:var(--text-sub);margin:0 0 10px;line-height:1.45">
          ${esc(beschreibung)}
        </p>
        <div class="form-group" style="margin-bottom:8px">
          <label class="form-label">Empfänger</label>
          <input type="text" class="form-input" readonly value="${esc(entwurf.to)}" />
        </div>
        <div class="form-group" style="margin-bottom:8px">
          <label class="form-label">Betreff</label>
          <input type="text" class="form-input" readonly value="${esc(entwurf.subject || '')}" />
        </div>
        <div class="form-group" style="margin-bottom:10px">
          <label class="form-label">Nachricht</label>
          <textarea class="form-input" id="mailEntwurfCopyText" rows="6" readonly style="width:100%;resize:vertical">${esc(entwurf.text || '')}</textarea>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <button type="button" class="btn-secondary btn-sm" id="mailEntwurfCopyBtn">Text kopieren</button>
          <a href="${esc(linkHref)}" class="btn-ghost btn-sm" style="text-decoration:none">mailto-Link öffnen ↗</a>
        </div>
      `,
      afterRender: () => {
        const copyBtn = doc.getElementById('mailEntwurfCopyBtn');
        copyBtn?.addEventListener('click', async () => {
          const voll = `An: ${entwurf.to}\nBetreff: ${entwurf.subject || ''}\n\n${entwurf.text || ''}`;
          try {
            await win.navigator?.clipboard?.writeText(voll);
            copyBtn.textContent = '✓ Kopiert';
          } catch {
            const ta = doc.getElementById('mailEntwurfCopyText');
            ta?.select?.();
            copyBtn.textContent = 'Markiert — Strg+C / ⌘C';
          }
        });
      },
      onConfirm: () => {
        win.location.href = linkHref;
      },
    });
    (win.setTimeout || setTimeout)(zeige, 0);
    return true;
  }

  win.location.href = linkHref;
  return true;
}

export function composeMailVorbereiten(doc = globalThis.document) {
  const senden = doc?.getElementById('composeSendBtn');
  if (!senden) return false;
  if (doc.getElementById('composeMailtoBtn')) return true;
  const knopf = doc.createElement('button');
  knopf.type = 'button';
  knopf.className = senden.className;
  knopf.id = 'composeMailtoBtn';
  knopf.textContent = 'Mail vorbereiten';
  knopf.addEventListener('click', () => {
    const wert = id => (doc.getElementById(id)?.value || '').trim();
    const offen = mailEntwurfOeffnen({ to: wert('composeToEmail'), subject: wert('composeSubject'), text: [wert('composeBody'), doc.getElementById('mailSignaturCompose')?.dataset?.signaturText || ''].filter(Boolean).join('\n\n') });
    if (!offen) { doc.getElementById('composeToEmail')?.focus(); return; }
    doc.querySelector('.modal-close[data-modal="emailComposeModal"]')?.click();
    const danach = globalThis._composePostFlow;
    if (typeof danach === 'function') { globalThis._composePostFlow = null; danach(); }
  });
  senden.hidden = true;
  const einrichten = einrichtenLink(doc);
  einrichten.addEventListener('click', () => doc.querySelector('.modal-close[data-modal="emailComposeModal"]')?.click(), { capture: true });
  senden.after(knopf, einrichten);
  return true;
}

/** Erzeugt einen eindeutigen Idempotenzschlüssel (ohne PII, entspricht ^[A-Za-z0-9:._-]{8,128}$). */
export function neuerMailSchluessel() {
  const rand = typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID().replace(/-/g, '')
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
  return `mail_${rand}`;
}

/**
 * Bindet den einheitlichen Sendeweg POST /api/mail/senden an `#composeSendBtn` (A4, SaaS & Box).
 * - Box mit SMTP sendet direkt; ohne Postfach öffnet sich der Kopier-/mailto-Entwurf mit Einrichten-Link.
 * - Bei `unklar` (Timeout/Abbruch) kein automatisches Retry: ausdrückliche Postausgang-Warnung + neuer Schlüssel.
 * - Schreibt keine Mailtexte mehr in `email_logs` (Altbestände bleiben lesbar).
 */
export function composeMailEinbinden({
  api,
  getToken,
  getSignatur,
  getSignaturText,
  getSenderName,
  getBezug,
  showToast,
  closeCompose,
  onFeedback,
  onGmailAbgelaufen,
  tErrGeneric = () => 'Bitte Empfänger, Betreff und Nachricht ausfüllen.',
  doc = globalThis.document,
  fetchFn = globalThis.fetch,
}) {
  const btn = doc?.getElementById('composeSendBtn');
  if (!btn) return false;
  // A4: In der Box war #composeSendBtn früher ausgeblendet — jetzt direkt senden über /api/mail/senden.
  btn.hidden = false;
  sendeStil(doc);
  doc.getElementById('composeMailtoBtn')?.remove();

  let aktuellerSchluessel = neuerMailSchluessel();
  let unklarBestaetigungNoetig = false;
  const resetZustand = () => {
    aktuellerSchluessel = neuerMailSchluessel();
    unklarBestaetigungNoetig = false;
    const warn = doc.getElementById('composeUnklarWarn');
    if (warn) warn.hidden = true;
    btn.textContent = '✉ Senden';
  };
  for (const id of ['composeToEmail', 'composeToName', 'composeSubject', 'composeBody']) {
    doc.getElementById(id)?.addEventListener('input', resetZustand);
  }
  doc.getElementById('mailSignaturCompose')?.addEventListener('change', resetZustand);
  doc.getElementById('composeDiscardBtn')?.addEventListener('click', resetZustand);
  doc.querySelector('.modal-close[data-modal="emailComposeModal"]')?.addEventListener('click', resetZustand);
  doc.getElementById('emailComposeModal')?.addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) resetZustand();
  });

  btn.addEventListener('click', async () => {
    const toEmail = (doc.getElementById('composeToEmail')?.value || '').trim();
    const toName = (doc.getElementById('composeToName')?.value || '').trim();
    const subject = (doc.getElementById('composeSubject')?.value || '').trim();
    const body = (doc.getElementById('composeBody')?.value || '').trim();
    if (!toEmail || !subject || !body) { showToast(tErrGeneric(), 'error'); return; }

    if (unklarBestaetigungNoetig) {
      aktuellerSchluessel = neuerMailSchluessel();
      unklarBestaetigungNoetig = false;
    }

    const signatur = typeof getSignatur === 'function' ? getSignatur() : null;
    const feedbackContainer = btn.dataset.feedbackContainer || '';
    const bezug = typeof getBezug === 'function' ? (getBezug() || {}) : {};

    btn.disabled = true;
    btn.dataset.sendet = '1';
    btn.textContent = 'Wird gesendet …';
    try {
      const token = await getToken();
      const res = await fetchFn(`${String(api).replace(/\/+$/, '')}/mail/senden`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          to_email: toEmail,
          to_name: toName,
          subject,
          body,
          signatur,
          sender_name: typeof getSenderName === 'function' ? (getSenderName() || '') : '',
          idempotenz_schluessel: aktuellerSchluessel,
          art: 'frei',
          ...(bezug.bezug_typ && bezug.bezug_id ? { bezug_typ: bezug.bezug_typ, bezug_id: bezug.bezug_id } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));

      if (res.ok && json.mail_status === 'angenommen') {
        resetZustand();
        closeCompose?.();
        if (feedbackContainer) onFeedback?.(`E-Mail an ${toEmail} — ${mailStatusText('angenommen')} ✓`, feedbackContainer);
        showToast(`E-Mail — ${mailStatusText('angenommen')} ✓`, 'success');
        if (typeof globalThis._composePostFlow === 'function') {
          const fn = globalThis._composePostFlow;
          globalThis._composePostFlow = null;
          fn();
        }
        return;
      }

      if (json.code === 'gmail_reauth_required') {
        onGmailAbgelaufen?.();
      }

      if (json.code === 'VERSAND_UNKLAR' || json.mail_status === 'unklar') {
        unklarBestaetigungNoetig = true;
        let warn = doc.getElementById('composeUnklarWarn');
        if (!warn) {
          warn = doc.createElement('p');
          warn.id = 'composeUnklarWarn';
          warn.className = 'form-hint';
          warn.style.cssText = 'color:var(--danger,#b91c1c);margin:8px 0 0;font-size:12.5px;';
          btn.parentElement?.before(warn);
        }
        warn.textContent = 'Versand unklar — bitte prüfen Sie zuerst Ihren Postausgang, bevor Sie erneut senden. Ein erneuter Klick sendet mit neuem Schlüssel.';
        warn.hidden = false;
        showToast('Versand unklar — bitte zuerst im Postausgang prüfen', 'info');
        btn.disabled = false;
        btn.textContent = 'Trotzdem erneut senden';
        return;
      }

      // Eingabe- oder Rate-Limit-Fehler: Dialog offen lassen, damit korrigiert oder kurz gewartet werden kann (Review #4).
      if (res.status === 400 || json.code === 'UNGUELTIGE_EINGABE') {
        showToast(json.error || tErrGeneric(), 'error');
        return;
      }
      if (res.status === 429 || json.code === 'RATE_LIMIT') {
        showToast(json.error || 'Zu viele E-Mails in kurzer Zeit. Bitte kurz warten.', 'error');
        return;
      }
      if (res.status === 409 && json.code === 'IDEMPOTENZ_KONFLIKT') {
        resetZustand();
        showToast('Inhalt wurde geändert — bitte erneut auf Senden klicken.', 'info');
        return;
      }

      // Nicht eingerichtet / nur Inhaber / klarer SMTP-Fehler: Kopierdialog mit ehrlichem Status öffnen.
      const vollerText = [body, typeof getSignaturText === 'function' ? getSignaturText() : ''].filter(Boolean).join('\n\n');
      const status = (
        res.status === 503
        || res.status === 403
        || json.code === 'GMAIL_NICHT_VERBUNDEN'
        || json.code === 'gmail_reauth_required'
        || json.mail_status === 'nicht_eingerichtet'
      )
        ? 'nicht_eingerichtet'
        : 'nicht_gesendet';
      const hinweis = json.error || 'E-Mail konnte nicht direkt gesendet werden.';
      globalThis._composePostFlow = null;
      showToast(`${mailStatusText(status) || 'Nicht gesendet'}: ${hinweis}`, status === 'nicht_eingerichtet' ? 'info' : 'error');
      closeCompose?.();
      mailEntwurfOeffnen({ to: toEmail, subject, text: vollerText }, globalThis, { status, hinweis });
      resetZustand();
    } catch (e) {
      showToast('Fehler: ' + (e?.message || 'Netzwerkfehler'), 'error');
    } finally {
      delete btn.dataset.sendet;
      if (!unklarBestaetigungNoetig) {
        btn.disabled = false;
        btn.textContent = '✉ Senden';
      }
    }
  });
  return { ok: true, reset: resetZustand };
}

// A2/A4: Kopierdialog-Helfer gilt auch im SaaS; #composeSendBtn läuft einheitlich über composeMailEinbinden.
globalThis.mailEntwurfOeffnen = mailEntwurfOeffnen;
