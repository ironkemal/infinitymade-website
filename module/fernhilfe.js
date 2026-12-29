// @ts-check
/**
 * fernhilfe.js — On-Prem-sichere Fernhilfe-Vorbereitung im Support-Bereich (`#panel-feedback`).
 *
 * Warum (28.12.2026, BuchnerFlow-Abgleich, Phase 3d):
 *   Statt eines externen Fernwartungs-Skripts (G8 / Datenschutz: kein Drittanbieter-CDN,
 *   kein Auto-Connect, kein unkontrollierter Zugriff auf Patientendaten) bietet Praxura
 *   eine klare 3-Schritte-Anleitung, eine Datenschutz-Checkliste, eine garantiert
 *   anonyme Technik-Kurzinfo zum Kopieren und einen 1-Klick-Sprung ins Support-Formular
 *   (mit derselben serverseitigen PHI-Sperre wie alle Tickets).
 */
// Gleiche Adresse wie module/support-kontakt.js — kein Zyklus und ohne supabase-config in Node-Tests.
const STANDARD_SUPPORT_ADRESSE = 'support@praxura.de';

/** @param {unknown} s */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c] || c));
}

/**
 * Kürzt die Browser-Kennung auf einen unkritischen Produktnamen (ohne lange Plugin-/Systemstrings).
 * @param {string | null | undefined} ua
 */
function browserKurzname(ua) {
  const s = String(ua || '');
  if (!s) return 'Unbekannt';
  if (/Edg\//.test(s)) return 'Microsoft Edge';
  if (/Firefox\//.test(s)) return 'Mozilla Firefox';
  if (/Chrome\//.test(s) && !/Chromium\//.test(s)) return 'Google Chrome';
  if (/Safari\//.test(s)) return 'Safari';
  return 'Browser';
}

/**
 * Erzeugt eine garantiert PHI-freie Technik-Kurzinfo für den Support.
 * Akzeptiert bewusst keine Benutzer-, Praxis-, E-Mail-, URL- oder Patientendaten.
 * @param {{
 *   istKutu?: boolean,
 *   version?: string,
 *   breite?: number,
 *   hoehe?: number,
 *   design?: string,
 *   theme?: string,
 *   browser?: string,
 * }} [info]
 */
export function erstelleDiagnoseKurzinfo({
  istKutu = false,
  version = 'unbekannt',
  breite = 0,
  hoehe = 0,
  design = 'neu',
  theme = 'hell',
  browser = '',
} = {}) {
  const betrieb = istKutu ? 'Praxura-Box (lokal)' : 'Cloud';
  const sauberVersion = String(version || 'unbekannt').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60) || 'unbekannt';
  const w = Number.isFinite(breite) && breite > 0 ? Math.round(breite) : 0;
  const h = Number.isFinite(hoehe) && hoehe > 0 ? Math.round(hoehe) : 0;
  const ansicht = w && h ? `${w}×${h}` : 'unbekannt';
  const designText = design === 'alt' ? 'Klassisches Design' : 'Neues Design';
  const farbText = theme === 'dunkel' || theme === 'dark' ? 'Dunkel' : 'Hell';
  const browserText = browserKurzname(browser);

  return [
    `Betrieb: ${betrieb}`,
    `Version: ${sauberVersion}`,
    `Ansicht: ${ansicht} (${designText}, ${farbText})`,
    `Browser: ${browserText}`,
  ].join('\n');
}

/**
 * Vorlage für das bestehende Support-Ticket-Formular (läuft weiter durch `phiMeldung`).
 * @param {string} diagnoseText
 */
export function fernhilfeTicketVorlage(diagnoseText) {
  const text = [
    'Ich bitte um eine kurze Fernhilfe-Sitzung.',
    'Wunschzeit: ',
    'Rückrufnummer (Praxis): ',
    'Kurze Beschreibung (bitte ohne Patientendaten): ',
    '',
    '--- Anonyme Systeminfo ---',
    String(diagnoseText || '').trim(),
  ].join('\n');
  return {
    category: 'support',
    subject: 'Fernhilfe anfordern',
    body: text,
  };
}

/**
 * RFC-6068-konformer `mailto:`-Link als Offline-Rückfall.
 * @param {string} diagnoseText
 * @param {string} [adresse]
 */
export function fernhilfeMailtoLink(diagnoseText, adresse = STANDARD_SUPPORT_ADRESSE) {
  const vorlage = fernhilfeTicketVorlage(diagnoseText);
  return `mailto:${adresse}?subject=${encodeURIComponent(vorlage.subject)}&body=${encodeURIComponent(vorlage.body.replace(/\r?\n/g, '\r\n'))}`;
}

/**
 * @param {{ istKutu?: boolean, diagnoseText: string, mailto: string }} args
 */
export function fernhilfeHtml({ istKutu = false, diagnoseText, mailto }) {
  return `<div class="fh-karte card">
      <h3>Fernhilfe mit Praxura</h3>
      <p class="fh-unter">Unterstützung nur auf Ihren Wunsch und ohne dauerhaft installierte Fernwartung im Hintergrund.</p>

      <div class="fh-hinweis" role="note">
        <strong>Datenschutz vor dem Teilen:</strong> Bitte schließen oder verdecken Sie vor einer Bildschirmfreigabe geöffnete Patientenakten, den Kalender mit Patientennamen und Dokumente. Geben Sie keine Patientendaten in die Anfrage ein.
      </div>

      <ol class="fh-schritte">
        <li><strong>Anfrage senden:</strong> Wunschzeit und Thema über „Fernhilfe anfordern“ übermitteln.</li>
        <li><strong>Rückmeldung abwarten:</strong> Der Support meldet sich zum vereinbarten Termin.</li>
        <li><strong>Bewusst freigeben:</strong> Eine Bildschirmfreigabe startet erst, wenn Sie ihr ausdrücklich zustimmen.</li>
      </ol>

      <div class="fh-diagnose-kopf">
        <h4>Anonyme Systeminfo</h4>
        <button type="button" class="btn-ghost btn-sm" id="fhCopyBtn">Systeminfo kopieren</button>
      </div>
      <pre class="fh-diagnose" id="fhDiagnoseText">${esc(diagnoseText)}</pre>
      <p class="fh-status" id="fhCopyStatus" role="status" aria-live="polite"></p>

      <div class="fh-aktionen">
        <button type="button" class="btn-primary" id="fhAnfordernBtn">Fernhilfe anfordern</button>
        <a class="btn-ghost" id="fhMailLink" href="${esc(mailto)}">Per E-Mail anfragen</a>
        ${istKutu ? '<a class="btn-ghost" href="/ueber.html">Über diese Software</a>' : ''}
      </div>
    </div>`;
}

/**
 * @param {HTMLElement | null} container
 * @param {{
 *   istKutu?: boolean,
 *   apiBase?: string,
 *   adresse?: string,
 *   fetchImpl?: typeof fetch,
 *   onAnfordern?: (vorlage: { category: string, subject: string, body: string }) => void,
 *   doc?: Document,
 *   win?: Window,
 * }} [deps]
 */
export function montiereFernhilfe(container, {
  istKutu = false,
  apiBase = '/api',
  adresse = STANDARD_SUPPORT_ADRESSE,
  fetchImpl = globalThis.fetch,
  onAnfordern,
  doc = globalThis.document,
  win = globalThis.window,
} = {}) {
  if (!container) return null;

  let version = doc?.querySelector?.('meta[name="praxura-version"]')?.getAttribute('content')
    || doc?.body?.dataset?.version
    || 'unbekannt';

  const baueText = () => erstelleDiagnoseKurzinfo({
    istKutu,
    version,
    breite: win?.innerWidth || 0,
    hoehe: win?.innerHeight || 0,
    design: doc?.documentElement?.dataset?.design || 'alt',
    theme: doc?.documentElement?.dataset?.theme || 'light',
    browser: win?.navigator?.userAgent || '',
  });

  let diagnoseText = baueText();

  const zeichne = () => {
    diagnoseText = baueText();
    container.innerHTML = fernhilfeHtml({
      istKutu,
      diagnoseText,
      mailto: fernhilfeMailtoLink(diagnoseText, adresse),
    });
  };

  if (container.dataset.fhMounted !== '1') {
    container.dataset.fhMounted = '1';
    container.addEventListener('click', async (ev) => {
      const target = /** @type {HTMLElement | null} */ (ev.target);
      if (target?.closest?.('#fhAnfordernBtn')) {
        onAnfordern?.(fernhilfeTicketVorlage(baueText()));
        return;
      }
      if (target?.closest?.('#fhCopyBtn')) {
        const statusEl = /** @type {HTMLElement | null} */ (container.querySelector('#fhCopyStatus'));
        const aktuell = baueText();
        try {
          if (!win?.navigator?.clipboard?.writeText) throw new Error('clipboard_unavailable');
          await win.navigator.clipboard.writeText(aktuell);
          if (statusEl) {
            statusEl.textContent = 'Systeminfo kopiert.';
            statusEl.dataset.fehler = '0';
          }
        } catch {
          if (statusEl) {
            statusEl.textContent = 'Kopieren nicht möglich — bitte den Text oben markieren.';
            statusEl.dataset.fehler = '1';
          }
        }
      }
    });
  }

  zeichne();

  // Best-effort Versionsabfrage ohne Konsolenfehler bei Offline-Box.
  if (typeof fetchImpl === 'function' && apiBase) {
    const url = `${String(apiBase).replace(/\/+$/, '')}/ueber`;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 3000) : null;
    Promise.resolve()
      .then(() => fetchImpl(url, ctrl ? { signal: ctrl.signal, headers: { Accept: 'application/json' } } : undefined))
      .then((res) => (res?.ok ? res.json() : null))
      .then((json) => {
        if (typeof json?.version === 'string' && json.version.trim()) {
          version = json.version.trim();
          const pre = container.querySelector('#fhDiagnoseText');
          const mail = /** @type {HTMLAnchorElement | null} */ (container.querySelector('#fhMailLink'));
          diagnoseText = baueText();
          if (pre) pre.textContent = diagnoseText;
          if (mail) mail.href = fernhilfeMailtoLink(diagnoseText, adresse);
        }
      })
      .catch(() => { /* Offline/404 bleibt still bei lokalem Fallback. */ })
      .finally(() => { if (timer) clearTimeout(timer); });
  }

  return { zeichne, diagnoseText: () => baueText() };
}
