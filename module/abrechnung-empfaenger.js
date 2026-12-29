/**
 * module/abrechnung-empfaenger.js — Empfänger-Prüfung am Übermittlungstag (Frontend)
 *
 * Gegenstück zu api-backend/billing/kostentraeger/stichtag-pruefung.js (37b8f51, Oturum B).
 * Das Backend blockiert dta-bytes / upload-signed mit HTTP 409
 * (EMPFAENGER_GEAENDERT, PAPIERANNAHMESTELLE_GEAENDERT, KEINE_DATENANNAHMESTELLE), wenn
 * sich die Annahmestelle seit dem Erstellen geändert hat, und meldet Warnungen
 * (z. B. QUARTALSWECHSEL) als `stichtagWarnung` in upload-signed / mark-sent.
 *
 * Der Header X-Praxura-Stichtag-Warnung von dta-bytes ist cross-origin nicht lesbar
 * (kein Access-Control-Expose-Headers) — deshalb fragt das Frontend die Warnungen VOR dem
 * Signieren über GET /empfaenger-pruefung ab, mit Klartext statt Codes.
 */

// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { fb } from './fachbereich-begriffe.js?v=20261229e13';

const NEU_ERZEUGEN = 'Bitte die Abrechnung neu erzeugen (Storno + neue Abrechnung).';

/**
 * Meldungstexte einer Stufe, zu einem Satzblock verbunden.
 * @param {Array<Record<string, any>> | null | undefined} meldungen
 * @param {string} [stufe]
 * @returns {string}
 */
export function meldungsText(meldungen, stufe) {
  return (Array.isArray(meldungen) ? meldungen : [])
    .filter(m => m && (!stufe || m.stufe === stufe) && m.text)
    .map(m => m.text)
    .join(' ');
}

/**
 * Fehlertext aus einer Backend-Antwort; bei Empfänger-Blocks mit Hinweis auf Neu-Erzeugen.
 * @param {Record<string, any> | null | undefined} json
 * @param {number} status
 * @returns {string}
 */
export function empfaengerFehlerText(json, status) {
  const basis = json?.error || ('HTTP ' + status);
  const istEmpfaenger = status === 409 && /GEAENDERT|DATENANNAHMESTELLE|STICHTAG/.test(json?.code || '');
  if (!istEmpfaenger || /neu erzeugen/i.test(basis)) return basis;
  return basis + ' ' + NEU_ERZEUGEN;
}

/**
 * Wirft bei !res.ok mit lesbarem Text; zeigt `stichtagWarnung` (nur Warnung, kein Block)
 * als Toast. Gibt das JSON zurück.
 * @param {any} res
 * @param {any} json
 * @param {((msg: string, typ?: string) => void) | null | undefined} [showToast]
 * @returns {any}
 */
export function pruefeAntwort(res, json, showToast) {
  if (!res.ok) throw new Error(empfaengerFehlerText(json, res.status));
  const warnung = meldungsText(json?.stichtagWarnung, 'warnung');
  if (warnung && typeof showToast === 'function') showToast('Hinweis: ' + warnung, 'warning');
  return json;
}

/**
 * Vorab-Prüfung vor Download/Signieren. Block → Error; Warnungen → Toast.
 * Fällt die Prüfung selbst aus (Netz, 500), wird nicht blockiert — dta-bytes prüft
 * serverseitig ohnehin noch einmal.
 * @param {{
 *   apiBase: string,
 *   token: string,
 *   abrechnungId: string,
 *   showToast?: (msg: string, typ?: string) => void,
 *   fetchFn?: typeof fetch | ((url: string, init?: any) => Promise<any>)
 * }} params
 * @returns {Promise<any>}
 */
export async function empfaengerVorabPruefen({ apiBase, token, abrechnungId, showToast, fetchFn = fetch }) {
  let json;
  try {
    const res = await fetchFn(`${apiBase}/billing/abrechnung/${abrechnungId}/empfaenger-pruefung`, {
      headers: { 'Authorization': 'Bearer ' + token },
    });
    if (!res.ok) return null;
    json = await res.json();
  } catch {
    return null;
  }
  if (json?.blockiert) {
    const block = meldungsText(json.meldungen, 'block') || 'Abrechnung heute nicht übermittelbar.';
    throw new Error(/neu erzeugen/i.test(block) ? block : block + ' ' + NEU_ERZEUGEN);
  }
  const warnung = meldungsText(json?.meldungen, 'warnung');
  if (warnung && typeof showToast === 'function') showToast('Hinweis: ' + warnung, 'warning');
  return json;
}

/**
 * B: Zertifikatsablauf-Warnung für den Inhaber (30-Tage-Grenze).
 * Aus dashboard.js:1059-1081 extrahiert (Konsey-Umzingelung / Dashboard-Größenlimit).
 * @param {{
 *   currentProfile?: Record<string, any> | null,
 *   supabase?: any,
 *   doc?: any,
 *   now?: number
 * }} [options]
 */
export async function renderOwnerCertExpiryBanner({
  currentProfile,
  supabase,
  doc = typeof document !== 'undefined' ? document : null,
  now = Date.now(),
} = {}) {
  const el = doc?.getElementById('cert-expiry-banner');
  if (el) el.hidden = true; // Vor dem Laden sicherheitshalber verstecken

  if (!currentProfile || currentProfile.role !== 'owner') return;
  const ownerId = currentProfile.id;
  if (!ownerId || !supabase) return;

  const { data: cert } = await supabase
    .from('terapeut_zertifikat')
    .select('cert_valid_to')
    .eq('owner_id', ownerId)
    .maybeSingle();

  if (!cert?.cert_valid_to) return;
  const validTo = new Date(cert.cert_valid_to);
  if (isNaN(validTo.getTime())) return; // Ungültiges Datum abfangen

  const daysLeft = Math.ceil((validTo.getTime() - now) / 86400000);
  // F10: Frühzeitige Warnung ab 45 Tagen (Stufen: <=45 Hinweis, <=30 Warnung, <=14/<=0 dringend)
  if (daysLeft > 45) return;

  if (!el) return;
  const formatted = validTo.toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' });
  const isDanger = daysLeft <= 14;
  const color = isDanger ? 'var(--danger)' : 'var(--warning-text)';
  const bg = isDanger ? 'var(--danger-dim)' : 'var(--warning-dim)';
  const border = isDanger ? 'var(--danger)' : 'var(--warning)';
  el.innerHTML = `
    <div style="margin:8px 0;padding:12px 14px;border-radius:8px;background:${bg};border:1px solid ${border};font-size:13px;line-height:1.5;color:var(--text-main);">
      <strong style="color:${color};">⚠ ITSG-Zertifikat</strong> — ${daysLeft <= 0 ? `<strong>abgelaufen (${formatted})</strong>` : `läuft am <strong>${formatted}</strong> ab (${daysLeft} Tag${daysLeft === 1 ? '' : 'e'})`}.
      Bitte frühzeitig über die ITSG erneuern (Bearbeitungszeit ca. 1–2 Wochen).
    </div>`;
  el.hidden = false;
}

// ---------------------------------------------------------------------------
// DAS-Guide Generation & Lebenszyklus-Controller
// ---------------------------------------------------------------------------

// F6: Vollständige, deterministisch aus den Q4/2026-Kostenträgerdateien (DFU Protokoll 070,
// inkl. BN050526_KE0 Knappschaft 109905003 & LK05Q226_KE0 BITMARCK/SVLFG 102109128)
// erzeugte DAS-E-Mail-Zuordnung (37 Einträge; DB-Spalte `kostentraeger.dfu_email` hat Vorrang).
/** @type {Record<string, string>} */
const DAS_DFU_EMAIL_FALLBACK = {
  '100295017': 'da@dta.aok.de',
  '100395611': 'da@dta.aok.de',
  '100696012': 'da@dta.aok.de',
  '100696023': 'da@dta.aok.de',
  '101097008': 'da@dta.aok.de',
  '101317004': 'da@dta.aok.de',
  '101519213': 'da@dta.aok.de',
  '101575519': 'dav001@vdek-dav.de',
  '102109128': 'le@bitmarck-daten.de',
  '102110939': 'da@dta.aok.de',
  '102193212': 'dav@mobil-isc.de',
  '103119199': 'da@dta.aok.de',
  '103411401': 'da@dta.aok.de',
  '103511264': 'da@dta.aok.de',
  '104027544': 'le@bitmarck-daten.de',
  '104212516': 'da@dta.aok.de',
  '104593971': 'le-ek@bitmarck-daten.de',
  '104940005': 'dav-le@vdek-dav.de',
  '105810615': 'da@dta.aok.de',
  '106198626': 'da@dta.aok.de',
  '107299005': 'da@dta.aok.de',
  '107310373': 'da@dta.aok.de',
  '107436557': 'inbox@tp5.arz-emmendingen.de',
  '108018007': 'da@dta.aok.de',
  '108310400': 'da@dta.aok.de',
  '109519005': 'da@dta.aok.de',
  '109900019': 'le@bitmarck-daten.de',
  '109905003': 'le@bitmarck-daten.de',
  '590301867': 'dta302@convema.com',
  '590311426': 'dta@kv-service-plus-gmbh.de',
  '660510336': 'dta302@ddg-online.de',
  '661400051': 'da302@iqvia-hss.de',
  '661400073': 'dta302@condatesta.de',
  '661400233': 'edi302@iqvia-hss.de',
  '661420011': 'datenservice@gfs-web.de',
  '661430035': 'edi302@iqvia-hss.de',
  '661430046': 'da302@iqvia-hss.de',
};

const DFU_EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/**
 * Ermittelt die DFU-E-Mail-Adresse (Protokoll 070) einer Datenannahmestelle (DAS).
 * Liest bevorzugt dynamisch aus `public.kostentraeger.dfu_email` (Migration 0135)
 * und fällt bei fehlender Spalte (ältere On-Prem-Box ohne 0135), leerem/ungültigem
 * Wert oder DB-Fehler sauber auf `DAS_DFU_EMAIL_FALLBACK` zurück.
 *
 * @param {string | number | null | undefined} empfaengerIk
 * @param {{ supabase?: any }} [opts]
 * @returns {Promise<string | null>}
 */
export async function ermittleDasDfuEmail(empfaengerIk, { supabase } = {}) {
  const ik = String(empfaengerIk ?? '').replace(/\D/g, '');
  if (!ik) return null;

  if (supabase && typeof supabase.from === 'function') {
    try {
      const { data, error } = await supabase
        .from('kostentraeger')
        .select('dfu_email')
        .eq('ik', ik)
        .maybeSingle();
      if (!error && typeof data?.dfu_email === 'string') {
        const clean = data.dfu_email.trim();
        if (DFU_EMAIL_PATTERN.test(clean)) {
          return clean;
        }
      }
    } catch {
      // Ältere Box ohne Spalte dfu_email (PG 42703) oder Netzwerkfehler -> Fallback
    }
  }

  return DAS_DFU_EMAIL_FALLBACK[ik] || null;
}

let _activeGuideGen = 0;
let _isGuideModalOpen = false;

/** Wird beim Schließen des DAS-Guide-Modals aufgerufen, um asynchrone Antworten zu verwerfen. */
export function onDasGuideModalClosed() {
  _isGuideModalOpen = false;
  _activeGuideGen++;
}

/** Liefert den aktuellen internen Generationen- und Öffnungszustand (für Tests). */
export function getDasGuideModalState() {
  return { gen: _activeGuideGen, open: _isGuideModalOpen };
}

/** Setzt den Zustand zurück (für Tests). */
export function resetDasGuideModalStateForTest() {
  _activeGuideGen = 0;
  _isGuideModalOpen = false;
}

/**
 * Rendert den Empfängerzertifikats-Metadatenblock sicher (textContent statt injected HTML).
 * Positiv NUR bei serverStatus === 'geprueft'.
 * @param {any} containerEl
 * @param {Record<string, any> | null | undefined} empfCert
 * @param {{
 *   isLoading?: boolean,
 *   errorMsg?: string | null,
 *   blockiert?: boolean,
 *   meldungen?: Array<Record<string, any>>
 * }} [options]
 */
export function renderEmpfaengerCertMetadata(containerEl, empfCert, { isLoading = false, errorMsg = null, blockiert = false, meldungen = [] } = {}) {
  if (!containerEl) return;
  containerEl.replaceChildren();

  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;

  const wrap = doc.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:6px;';

  // 1. Titelzeile + Status-Badge
  const topRow = doc.createElement('div');
  topRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;';

  const titleEl = doc.createElement('strong');
  titleEl.style.cssText = 'font-size:12px;color:var(--text-main);';
  titleEl.textContent = 'Empfängerzertifikat (§ 302 Verschlüsselung)';
  topRow.appendChild(titleEl);

  const badgeEl = doc.createElement('span');
  badgeEl.className = 'dg-cert-status-badge';
  badgeEl.style.cssText = 'font-size:11px;font-weight:600;padding:2px 8px;border-radius:4px;display:inline-block;';

  const status = empfCert?.status;

  if (isLoading) {
    badgeEl.textContent = 'Wird geladen…';
    badgeEl.style.background = 'var(--bg-hover)';
    badgeEl.style.color = 'var(--text-muted)';
    badgeEl.style.border = '1px solid var(--border)';
  } else if (errorMsg) {
    badgeEl.textContent = 'Nicht geprüft';
    badgeEl.style.background = 'var(--danger-dim)';
    badgeEl.style.color = 'var(--danger)';
    badgeEl.style.border = '1px solid var(--danger)';
  } else if (status === 'geprueft') {
    badgeEl.textContent = 'Geprüft (PKI gültig)';
    badgeEl.style.background = 'var(--success-dim)';
    badgeEl.style.color = 'var(--success)';
    badgeEl.style.border = '1px solid var(--success)';
  } else if (status === 'ungueltig') {
    badgeEl.textContent = 'Ungültig';
    badgeEl.style.background = 'var(--danger-dim)';
    badgeEl.style.color = 'var(--danger)';
    badgeEl.style.border = '1px solid var(--danger)';
  } else if (status === 'nicht_pruefbar') {
    badgeEl.textContent = 'Nicht prüfbar';
    badgeEl.style.background = 'var(--warning-dim)';
    badgeEl.style.color = 'var(--warning-text)';
    badgeEl.style.border = '1px solid var(--warning)';
  } else if (status === 'fehlend') {
    badgeEl.textContent = 'Zertifikat fehlt';
    badgeEl.style.background = 'var(--bg-hover)';
    badgeEl.style.color = 'var(--text-muted)';
    badgeEl.style.border = '1px solid var(--border)';
  } else {
    badgeEl.textContent = 'Nicht geprüft';
    badgeEl.style.background = 'var(--bg-hover)';
    badgeEl.style.color = 'var(--text-muted)';
    badgeEl.style.border = '1px solid var(--border)';
  }
  topRow.appendChild(badgeEl);
  wrap.appendChild(topRow);

  // 2. Metadaten-Felder
  const grid = doc.createElement('div');
  grid.style.cssText = 'display:grid;grid-template-columns:auto 1fr;column-gap:10px;row-gap:3px;font-size:11.5px;color:var(--text-muted);margin-top:2px;';

  /**
   * @param {string} label
   * @param {any} value
   */
  function addField(label, value) {
    const lblEl = doc.createElement('span');
    lblEl.style.fontWeight = '600';
    lblEl.style.color = 'var(--text-main)';
    lblEl.textContent = label + ':';

    const valEl = doc.createElement('span');
    valEl.style.fontFamily = label.includes('SHA') ? 'var(--mono, monospace)' : 'inherit';
    valEl.style.wordBreak = 'break-all';
    valEl.textContent = value || '—';

    grid.appendChild(lblEl);
    grid.appendChild(valEl);
  }

  const rawValidTo = empfCert?.validTo;
  let formattedValidTo = '—';
  if (rawValidTo) {
    const vtDate = new Date(rawValidTo);
    formattedValidTo = !isNaN(vtDate.getTime())
      ? vtDate.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' })
      : String(rawValidTo);
  }

  const rawGeprueftAm = empfCert?.geprueftAm;
  let formattedGeprueftAm = '—';
  if (rawGeprueftAm) {
    const gaDate = new Date(rawGeprueftAm);
    formattedGeprueftAm = !isNaN(gaDate.getTime())
      ? gaDate.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })
      : String(rawGeprueftAm);
  }

  addField('Empfänger-IK', empfCert?.ik);
  addField('Zertifikatsinhaber', empfCert?.subject);
  addField('Gültig bis', formattedValidTo);
  addField('SHA-256 (Fingerprint)', empfCert?.fingerprintSha256);
  addField('Geprüft am', formattedGeprueftAm);

  wrap.appendChild(grid);

  // 3. Hinweiszeile bei Fehlern / Warnungen / Übermittlungsblockaden
  const blockMeldung = blockiert
    ? (meldungsText(meldungen, 'block') || 'Versand für diese Abrechnung blockiert (z. B. Stichtagswechsel).')
    : null;
  const hinweisText = errorMsg || blockMeldung || empfCert?.hinweis;
  if (hinweisText) {
    const hinweisEl = containerEl.ownerDocument.createElement('div');
    hinweisEl.style.cssText = 'margin-top:4px;padding:6px 8px;border-radius:4px;font-size:11px;line-height:1.4;';
    if (status === 'ungueltig' || errorMsg || blockiert) {
      hinweisEl.style.background = 'var(--danger-dim)';
      hinweisEl.style.color = 'var(--danger)';
      hinweisEl.style.border = '1px solid var(--danger)';
    } else if (status === 'nicht_pruefbar') {
      hinweisEl.style.background = 'var(--warning-dim)';
      hinweisEl.style.color = 'var(--warning-text)';
      hinweisEl.style.border = '1px solid var(--warning)';
    } else {
      hinweisEl.style.background = 'var(--bg-hover)';
      hinweisEl.style.color = 'var(--text-muted)';
      hinweisEl.style.border = '1px solid var(--border)';
    }
    hinweisEl.textContent = hinweisText;
    wrap.appendChild(hinweisEl);
  }

  containerEl.appendChild(wrap);
}

/**
 * Controller zum Öffnen des DAS-Guide-Modals mit Rennschutz (Generation Tracking)
 * und sauberem Sofort-Reset vor asynchronen Ladevorgängen.
 * @param {{
 *   abrechnungId: string,
 *   forceStep?: number,
 *   supabase?: any,
 *   apiBase?: string,
 *   state?: Record<string, any>,
 *   kkMap?: any,
 *   profile?: any,
 *   escapeHtml?: (s: any) => string,
 *   dgStatusToStep?: (ab: any) => number,
 *   dgRender?: (step: number) => void,
 *   openModal?: (id: string) => void,
 *   fetchFn?: typeof fetch | ((url: string, init?: any) => Promise<any>) | null,
 *   doc?: any
 * }} options
 */
export async function openDasGuideModalController({
  abrechnungId,
  forceStep,
  supabase,
  apiBase,
  state,
  kkMap,
  profile,
  escapeHtml,
  dgStatusToStep,
  dgRender,
  openModal,
  fetchFn = typeof fetch !== 'undefined' ? fetch : null,
  doc = typeof document !== 'undefined' ? document : null,
}) {
  if (!abrechnungId) return;

  _isGuideModalOpen = true;
  const currentGen = ++_activeGuideGen;

  // 1. Sofort-Reset VOR jedem await: kein alter Rechnungs-/Zertifikatsstand sichtbar
  if (state) {
    state.abrechnungId = abrechnungId;
    state.abrechnung = null;
  }

  const header = doc?.getElementById('dasGuideHeader');
  if (header) {
    header.textContent = 'Laden…';
  }

  const emailEl = doc?.getElementById('dgEmailTarget');
  const subjEl = doc?.getElementById('dgEmailSubject');
  const mailtoEl = doc?.getElementById('dgMailtoLink');
  const copyEmailBtn = doc?.getElementById('dgCopyEmailBtn');
  if (emailEl) emailEl.textContent = 'Laden…';
  if (subjEl) subjEl.textContent = '—';
  if (mailtoEl?.style) mailtoEl.style.display = 'none';
  if (copyEmailBtn) {
    copyEmailBtn.disabled = true;
    copyEmailBtn.onclick = null;
  }

  const certMetaEl = doc?.getElementById('dasGuideCertMeta');
  if (certMetaEl) {
    renderEmpfaengerCertMetadata(certMetaEl, null, { isLoading: true });
  }

  if (typeof dgRender === 'function') {
    dgRender(1);
  }

  if (typeof openModal === 'function') {
    openModal('dasGuideModal');
  }

  // 2. Abrechnungszeile laden
  let ab = null;
  try {
    const { data, error } = await supabase
      .from('abrechnung')
      .select('id, dateiname, status, storage_path, auftragsdatei_path, signed_storage_path, signed_sha256, signed_at, encrypted_storage_path, encrypted_sha256, verschluesselt_am, verschluesselung_hinweis, zaa_uploaded_at, kostentraeger_ik, empfaenger_ik, prescription_count')
      .eq('id', abrechnungId)
      .maybeSingle();
    if (error) throw error;
    ab = data;
  } catch {
    if (currentGen !== _activeGuideGen || !_isGuideModalOpen) return;
    if (header) header.textContent = 'Fehler beim Laden der Abrechnung.';
    if (emailEl) emailEl.textContent = '—';
    if (certMetaEl) renderEmpfaengerCertMetadata(certMetaEl, null, { errorMsg: 'Abrechnung konnte nicht geladen werden.' });
    return;
  }

  // Generation & Schließschutz prüfen
  if (currentGen !== _activeGuideGen || !_isGuideModalOpen) return;

  if (!ab) {
    if (header) header.textContent = 'Abrechnung nicht gefunden.';
    if (emailEl) emailEl.textContent = '—';
    if (certMetaEl) renderEmpfaengerCertMetadata(certMetaEl, null, { errorMsg: 'Abrechnung existiert nicht.' });
    return;
  }

  if (state) {
    state.abrechnung = ab;
  }

  if (header) {
    const ik = ab.kostentraeger_ik || '—';
    const kk = kkMap?.get(ik)?.name || ik;
    const esc = typeof escapeHtml === 'function' ? escapeHtml : (/** @type {any} */ s) => String(s || '');
    header.innerHTML = `<strong>${esc(ab.dateiname || abrechnungId)}</strong> · ${esc(kk)} · ${ab.prescription_count || 0}${fb(' Rezepte')}`;
  }

  // F6: E-Mail-Zieladresse der DAS (DFU Protokoll 070, DB vor Fallback) + Betreff (9-stellige Absender-IK) befüllen
  const absenderIk = String((typeof profile === 'function' ? profile()?.ik_number : profile?.ik_number) || '').replace(/\D/g, '');
  if (subjEl) subjEl.textContent = absenderIk || 'Ihre 9-stellige Praxis-IK';

  const dasEmail = ab.empfaenger_ik ? await ermittleDasDfuEmail(ab.empfaenger_ik, { supabase }) : null;
  if (currentGen !== _activeGuideGen || !_isGuideModalOpen) return;

  if (emailEl) {
    emailEl.textContent = dasEmail || `Adresse der DAS (IK ${ab.empfaenger_ik || '—'}) bitte Kostenträgerdatei entnehmen`;
    if (mailtoEl) {
      if (dasEmail) {
        const href = `mailto:${encodeURIComponent(dasEmail)}?subject=${encodeURIComponent(absenderIk)}`;
        if (typeof mailtoEl.setAttribute === 'function') mailtoEl.setAttribute('href', href);
        else mailtoEl.href = href;
        if (mailtoEl.style) mailtoEl.style.display = 'inline-flex';
      } else if (mailtoEl.style) {
        mailtoEl.style.display = 'none';
      }
    }
  }
  const bindCopy = (/** @type {string} */ btnId, /** @type {string} */ valueToCopy) => {
    const b = doc?.getElementById(btnId);
    if (!b) return;
    b.disabled = !valueToCopy;
    b.onclick = valueToCopy
      ? () => {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(valueToCopy).catch(() => {});
        }
      }
      : null;
  };
  bindCopy('dgCopyEmailBtn', dasEmail || '');
  bindCopy('dgCopySubjectBtn', absenderIk || '');

  const step = forceStep || (typeof dgStatusToStep === 'function' ? dgStatusToStep(ab) : 1);
  if (typeof dgRender === 'function') {
    dgRender(step);
  }

  // 3. Empfänger-Zertifikatsprüfung abrufen
  let token = null;
  try {
    const { data: sData } = await supabase.auth.getSession();
    token = sData?.session?.access_token || null;
  } catch {
    token = null;
  }

  if (currentGen !== _activeGuideGen || !_isGuideModalOpen) return;

  if (!token || !fetchFn) {
    if (certMetaEl) {
      renderEmpfaengerCertMetadata(certMetaEl, { ik: ab.empfaenger_ik }, { errorMsg: 'Nicht angemeldet — Empfängerzertifikat konnte nicht geprüft werden.' });
    }
    return;
  }

  let certJson = null;
  let certFetchFailed = false;
  try {
    const res = await fetchFn(`${apiBase}/billing/abrechnung/${abrechnungId}/empfaenger-pruefung`, {
      headers: { 'Authorization': 'Bearer ' + token },
    });
    if (!res.ok) {
      certFetchFailed = true;
    } else {
      certJson = await res.json();
    }
  } catch {
    certFetchFailed = true;
  }

  if (currentGen !== _activeGuideGen || !_isGuideModalOpen) return;

  if (certFetchFailed || !certJson) {
    if (certMetaEl) {
      renderEmpfaengerCertMetadata(certMetaEl, { ik: ab.empfaenger_ik }, { errorMsg: 'Empfängerprüfung konnte nicht geladen werden.' });
    }
    return;
  }

  if (certMetaEl) {
    renderEmpfaengerCertMetadata(certMetaEl, certJson.empfCert || null, {
      blockiert: Boolean(certJson.blockiert),
      meldungen: certJson.meldungen || [],
    });
  }
}
