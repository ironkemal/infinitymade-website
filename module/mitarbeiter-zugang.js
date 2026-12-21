import { API_BASE } from '../supabase-config.js';
import { fehlertextAus } from './api-sitzung.js?v=20261118s1';
import { PLAY_STORE_URL } from './praxura-app-bruecke.js?v=20261221pa1';

const AMBIGUOUS_OR_INVALID_CHARS = /[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/;

/**
 * Normalisiert einen Einrichtungscode: entfernt Leerzeichen und Bindestriche,
 * wandelt Kleinbuchstaben in Großbuchstaben um.
 *
 * @param {string} code
 * @returns {string}
 */
export function normalizeCode(code) {
  if (typeof code !== 'string') return '';
  return code.toUpperCase().replace(/[\s\-_]/g, '').trim();
}

/**
 * Formatiert einen Einrichtungscode ins Anzeigeformat XXXXX-XXXXX.
 *
 * @param {string} code
 * @returns {string}
 */
export function formatCode(code) {
  const norm = normalizeCode(code);
  if (norm.length === 10) {
    return `${norm.slice(0, 5)}-${norm.slice(5)}`;
  }
  return norm;
}

/**
 * Prüft, ob ein Einrichtungscode gültig strukturiert ist:
 * Genau 10 Zeichen aus dem Alphabet ABCDEFGHJKLMNPQRSTUVWXYZ23456789.
 *
 * @param {string} code
 * @returns {boolean}
 */
export function isValidCodeFormat(code) {
  const norm = normalizeCode(code);
  if (norm.length !== 10) return false;
  return !AMBIGUOUS_OR_INVALID_CHARS.test(norm);
}

/**
 * Hilfsfunktion zum Auslesen des Bearer-Tokens und der Fetch-Optionen.
 * @param {any} opts
 * @returns {{ token: string | null, apiBase: string, fetchImpl: any }}
 */
function resolveOptions(opts) {
  let token = null;
  let apiBase = API_BASE;
  /** @type {any} */
  let fetchImpl = typeof fetch !== 'undefined' ? fetch : null;

  if (typeof opts === 'string') {
    token = opts;
  } else if (opts && typeof opts === 'object') {
    token = opts.token || null;
    if (opts.apiBase) apiBase = opts.apiBase;
    if (opts.fetchImpl) fetchImpl = opts.fetchImpl;
  }
  return { token, apiBase, fetchImpl };
}

/**
 * Legt einen Mitarbeiter an (Backend-Aufruf POST /api/team/mitarbeiter).
 *
 * @param {{ vorname?: string, nachname?: string, email?: string, anrede?: string, telefon?: string, istBehandler?: boolean }} param0
 * @param {any} [options] { token, apiBase, fetchImpl } oder token
 * @returns {Promise<{ id: string, email: string, einrichtungscode: string, gueltig_bis: string }>}
 */
export async function mitarbeiterAnlegen({ vorname, nachname, email, anrede, telefon, istBehandler }, options = {}) {
  const { token, apiBase, fetchImpl } = resolveOptions(options);

  if (!token) {
    throw new Error('Keine aktive Sitzung gefunden. Bitte erneut anmelden.');
  }

  const res = await fetchImpl(`${apiBase}/team/mitarbeiter`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ vorname, nachname, email, anrede, telefon, ist_behandler: istBehandler }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(fehlertextAus(res.status, data, 'Mitarbeiter konnte nicht angelegt werden.'));
  }
  return data;
}

/**
 * Erzeugt einen neuen Einrichtungscode für einen bestehenden Mitarbeiter
 * (Backend-Aufruf POST /api/team/mitarbeiter/:id/einrichtungscode).
 *
 * @param {string | undefined} mitarbeiterId
 * @param {any} [options] { token, apiBase, fetchImpl } oder token
 * @returns {Promise<{ einrichtungscode: string, gueltig_bis: string }>}
 */
export async function neuerEinrichtungscode(mitarbeiterId, options = {}) {
  if (!mitarbeiterId) {
    throw new Error('Mitarbeiter-ID fehlt.');
  }

  const { token, apiBase, fetchImpl } = resolveOptions(options);
  if (!token) {
    throw new Error('Keine aktive Sitzung gefunden. Bitte erneut anmelden.');
  }

  const res = await fetchImpl(`${apiBase}/team/mitarbeiter/${encodeURIComponent(mitarbeiterId)}/einrichtungscode`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(fehlertextAus(res.status, data, 'Einrichtungscode konnte nicht erzeugt werden.'));
  }
  return data;
}

/**
 * Entfernt bzw. sperrt einen bestehenden Mitarbeiter
 * (Backend-Aufruf POST /api/team/mitarbeiter/:id/entfernen).
 *
 * @param {string | undefined} mitarbeiterId
 * @param {any} [options] { token, apiBase, fetchImpl } oder token
 * @returns {Promise<{ ok: boolean, bereits_entfernt?: boolean }>}
 */
export async function mitarbeiterEntfernen(mitarbeiterId, options = {}) {
  if (!mitarbeiterId) {
    throw new Error('Mitarbeiter-ID fehlt.');
  }

  const { token, apiBase, fetchImpl } = resolveOptions(options);
  if (!token) {
    throw new Error('Keine aktive Sitzung gefunden. Bitte erneut anmelden.');
  }

  const res = await fetchImpl(`${apiBase}/team/mitarbeiter/${encodeURIComponent(mitarbeiterId)}/entfernen`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(fehlertextAus(res.status, data, 'Mitarbeiter konnte nicht entfernt werden.'));
  }
  return data;
}

/**
 * QR + Kopieren/Teilen für den App-Einladungslink im Einrichtungscode-Fenster
 * (21.12.2026: Inhaber fand den Link unter Einstellungen nicht). QR-Schreiber erst hier laden.
 * @param {string} link
 */
async function einladungVerdrahten(link) {
  const kopierKnopf = document.getElementById('ecAppKopieren');
  kopierKnopf?.addEventListener('click', async () => {
    try {
      if (!navigator.clipboard || !window.isSecureContext) throw new Error('kein Clipboard');
      await navigator.clipboard.writeText(link);
      kopierKnopf.textContent = 'Kopiert ✓';
      setTimeout(() => { kopierKnopf.textContent = 'Link kopieren'; }, 2000);
    } catch {
      window.prompt('Link kopieren:', link);
    }
  });
  const teilen = document.getElementById('ecAppTeilen');
  if (teilen && navigator.share) {
    teilen.hidden = false;
    teilen.addEventListener('click', () => {
      navigator.share({ title: 'Praxura-App', text: 'In der Praxura-App einfügen oder öffnen:', url: link }).catch(() => {});
    });
  }
  const qr = document.getElementById('ecAppQr');
  if (!qr) return;
  try {
    const { qrSvg } = await import('./qr-svg.js?v=20261022');
    qr.innerHTML = qrSvg(link, { titel: 'QR-Code: Praxura-App' });
  } catch (e) {
    console.error('[einrichtungscode] QR', e);
    qr.textContent = 'QR-Code nicht verfügbar';
  }
}

/**
 * Zeigt ein Modal mit dem Einrichtungscode, Kopierknopf und Erläuterung an.
 * Nutzt ausschließlich CSS-Variablen.
 *
 * @param {string} code
 * @param {string} gueltigBis ISO-Datumsstring
 * @param {string} [name] Name des Mitarbeiters
 * @param {{ standortFehlt?: boolean }} [hinweise] standortFehlt: Backend konnte keinem Standort
 *   zuordnen (O-251) — der Code funktioniert, die Anmeldung aber erst nach dem ersten Standort.
 * @returns {Promise<void>}
 */
export function zeigeEinrichtungscode(code, gueltigBis, name = '', hinweise = {}) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve();
      return;
    }

    const existing = document.getElementById('einrichtungscodeModal');
    if (existing) existing.remove();

    const formattedCode = formatCode(code);

    let dateStr = gueltigBis || '7 Tage';
    try {
      if (gueltigBis) {
        const d = new Date(gueltigBis);
        if (!isNaN(d.getTime())) {
          dateStr = d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
        }
      }
    } catch (_) {}

    const loginHost = (typeof window !== 'undefined' && window.location && window.location.host)
      ? window.location.host
      : 'app.praxura.de';

    // Einladungslink = derselbe Inhalt wie der QR unter „App für Mitarbeiter" (<origin>/app.html,
    // O-214-Vertrag). Bewusst OHNE Einrichtungscode — Code und Link gehen getrennt weiter.
    const einladungslink = (typeof window !== 'undefined' && window.location && window.location.origin)
      ? window.location.origin.replace(/\/+$/, '') + '/app.html'
      : '/app.html';

    const modal = document.createElement('div');
    modal.id = 'einrichtungscodeModal';
    modal.className = 'modal-overlay';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;';

    // Name ist Eingabe des Inhabers → maskieren, bevor er in innerHTML landet (Review 23.11.2026, XSS).
    const nameSicher = String(name || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
    const titleText = nameSicher
      ? `Einrichtungscode für ${nameSicher}`
      : 'Einrichtungscode';

    modal.innerHTML = `
      <div class="modal" style="background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:12px;max-width:520px;width:100%;max-height:calc(100vh - 32px);overflow-y:auto;padding:24px;box-shadow:0 12px 36px rgba(0,0,0,0.35);box-sizing:border-box;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
          <h3 style="margin:0;font-size:18px;font-weight:600;color:var(--text-main);">${titleText}</h3>
          <button class="modal-close" id="ecCloseX" type="button" aria-label="Schließen" style="background:none;border:none;font-size:22px;color:var(--text-muted);cursor:pointer;padding:0 4px;line-height:1;">✕</button>
        </div>
        <div style="background:var(--bg-main, rgba(0,0,0,0.04));border:1px solid var(--border);border-radius:8px;padding:16px;display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;gap:12px;">
          <div style="font-family:var(--mono, monospace);font-size:26px;font-weight:700;letter-spacing:0.12em;color:var(--text-main);word-break:break-all;" id="ecCodeDisplay">${formattedCode}</div>
          <button class="btn-ghost btn-sm" id="ecCopyBtn" type="button" style="flex-shrink:0;padding:8px 14px;font-size:13px;border:1px solid var(--border);border-radius:6px;background:var(--bg-card-solid);color:var(--text-main);cursor:pointer;">Kopieren</button>
        </div>
        <p style="font-size:14px;line-height:1.55;color:var(--text-main);margin:0 0 12px 0;">
          Geben Sie diesen Code persönlich weiter. Ihre Mitarbeiterin/Ihr Mitarbeiter meldet sich unter <strong>${loginHost}/login.html</strong> → „Erstanmeldung mit Einrichtungscode" an und vergibt dort ein eigenes Passwort.
        </p>
        <div id="ecAppBlock" style="border:1px solid var(--border);border-radius:8px;padding:14px;margin:0 0 14px 0;">
          <div style="font-size:14px;font-weight:600;color:var(--text-main);margin:0 0 6px 0;">Einladung für die Praxura-App (Handy)</div>
          <ol style="font-size:13px;line-height:1.5;color:var(--text-main);margin:0 0 10px 0;padding-left:18px;">
            <li><strong>Android:</strong> App „Praxura" aus dem <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener" style="color:inherit;">Play Store</a> laden und diesen QR-Code in der App scannen. <strong>iPhone:</strong> QR-Code mit der Kamera scannen und den Schritten folgen.</li>
            <li>„Ja, ich bin neu" bzw. „Erstanmeldung mit Einrichtungscode" wählen, dann E-Mail-Adresse, den Einrichtungscode oben und ein eigenes Passwort eingeben.</li>
          </ol>
          <p style="font-size:13px;line-height:1.5;color:var(--text-muted);margin:0 0 12px 0;">
            Kein Scannen möglich? Link kopieren und schicken — die App hat ein Feld zum Einfügen. Der Link enthält den Einrichtungscode nicht; geben Sie den Code persönlich weiter.
          </p>
          <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;">
            <div id="ecAppQr" style="width:120px;height:120px;flex:none;border-radius:8px;overflow:hidden;background:#fff;border:1px solid var(--border);"></div>
            <div style="flex:1;min-width:180px;display:flex;flex-direction:column;gap:8px;">
              <code id="ecAppLink" style="font-size:12px;color:var(--text-muted);word-break:break-all;">${einladungslink}</code>
              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                <button class="btn-ghost btn-sm" id="ecAppKopieren" type="button" style="padding:8px 14px;font-size:13px;border:1px solid var(--border);border-radius:6px;background:var(--bg-card-solid);color:var(--text-main);cursor:pointer;">Link kopieren</button>
                <button class="btn-ghost btn-sm" id="ecAppTeilen" type="button" hidden style="padding:8px 14px;font-size:13px;border:1px solid var(--border);border-radius:6px;background:var(--bg-card-solid);color:var(--text-main);cursor:pointer;">Teilen</button>
              </div>
            </div>
          </div>
        </div>
        <p style="font-size:13px;color:var(--text-muted);margin:0 0 20px 0;">
          Gültig bis ${dateStr}.
        </p>
        ${hinweise.standortFehlt ? `<p id="ecStandortFehlt" style="font-size:13px;line-height:1.5;color:var(--text-main);background:var(--warning-dim, rgba(217,119,6,0.08));border:1px solid var(--warning, #d97706);border-radius:8px;padding:10px 12px;margin:0 0 20px 0;">
          Ihre Praxis hat noch keinen Standort. Die Anmeldung klappt erst, wenn Sie unter Einstellungen → Geschäfte einen Standort angelegt und danach in der Mitarbeiterkarte unter „Berechtigungen“ einmal gespeichert haben.
        </p>` : ''}
        <div style="display:flex;justify-content:flex-end;">
          <button class="btn-primary" id="ecCloseBtn" type="button" style="padding:10px 20px;font-size:14px;font-weight:600;border-radius:6px;cursor:pointer;">Schließen</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const closeHandler = () => {
      modal.remove();
      resolve();
    };

    document.getElementById('ecCloseX')?.addEventListener('click', closeHandler);
    document.getElementById('ecCloseBtn')?.addEventListener('click', closeHandler);

    einladungVerdrahten(einladungslink);

    document.getElementById('ecCopyBtn')?.addEventListener('click', () => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(formattedCode).then(() => {
          const btn = document.getElementById('ecCopyBtn');
          if (btn) {
            btn.textContent = 'Kopiert ✓';
            setTimeout(() => {
              if (btn) btn.textContent = 'Kopieren';
            }, 2000);
          }
        }).catch(() => {});
      }
    });
  });
}

/**
 * HTML des Knopfes "Neuer Einrichtungscode" für eine Mitarbeiterkarte.
 * Leer, wenn der Aufrufer kein Inhaber ist oder die Karte kein Mitarbeiter.
 * @param {any} m
 * @param {boolean} istOwner
 * @returns {string}
 */
export function einrichtungscodeKnopfHtml(m, istOwner) {
  if (!istOwner || !m || m.role !== 'employee') return '';
  return `<button class="btn-ghost btn-sm emp-neuer-code" type="button" data-emp-id="${m.id}" data-emp-name="${String(m.business_name || '').replace(/"/g, '&quot;')}" title="Erzeugt einen neuen Einrichtungscode für die Mitarbeiterin">Passwort zurücksetzen</button>`;
}

/**
 * Verdrahtet die "Neuer Einrichtungscode"-Knöpfe in der Mitarbeiterliste.
 * @param {HTMLElement} liste
 * @param {{ getToken: () => Promise<string|null>, confirm: (opts: any) => Promise<boolean>, toast: (msg: string, type?: string) => void }} deps
 */
export function verdrahteEinrichtungscodeKnoepfe(liste, { getToken, confirm, toast }) {
  liste.querySelectorAll('.emp-neuer-code').forEach((node) => {
    const btn = /** @type {HTMLButtonElement} */ (node);
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      e.preventDefault();
      const name = btn.dataset.empName || '';
      const ok = await confirm({
        title: 'Passwort zurücksetzen',
        message: `Für ${name || 'diese Person'} wird ein neuer Einrichtungscode erzeugt. Das bisherige Passwort wird ungültig; die Person muss sich über „Erstanmeldung mit Einrichtungscode" ein neues Passwort vergeben.`,
        confirmText: 'Code erzeugen',
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        const token = await getToken();
        const r = await neuerEinrichtungscode(btn.dataset.empId, { token });
        await zeigeEinrichtungscode(r.einrichtungscode, r.gueltig_bis, name);
      } catch (err) {
        toast('Fehler: ' + (err instanceof Error ? err.message : String(err)), 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });
}

/**
 * Auswahl "Behandelt diese Person Patient:innen?" im Anlege-Dialog (O-33).
 * Liefert true/false oder null, solange nichts gewaehlt ist (dann darf nicht gespeichert werden).
 * @param {{ querySelector: (sel: string) => any } | null | undefined} wurzel  document oder Dialog-Element
 * @returns {boolean | null}
 */
export function behandlerAuswahlLesen(wurzel) {
  const gewaehlt = wurzel?.querySelector('input[name="ae-behandler"]:checked');
  if (!gewaehlt) return null;
  return gewaehlt.value === 'ja';
}

/**
 * Merkmal "Behandler:in" eines Mitarbeiters umstellen (Backend: POST /api/team/mitarbeiter/:id/behandler).
 * @param {string | undefined} mitarbeiterId
 * @param {boolean} istBehandler
 * @param {any} [options] { token, apiBase, fetchImpl } oder token
 * @returns {Promise<{ ok: boolean, ist_behandler: boolean }>}
 */
export async function behandlerMerkmalSetzen(mitarbeiterId, istBehandler, options = {}) {
  if (!mitarbeiterId) throw new Error('Mitarbeiter-ID fehlt.');
  const { token, apiBase, fetchImpl } = resolveOptions(options);
  if (!token) throw new Error('Keine aktive Sitzung gefunden. Bitte erneut anmelden.');

  const res = await fetchImpl(`${apiBase}/team/mitarbeiter/${encodeURIComponent(mitarbeiterId)}/behandler`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ ist_behandler: istBehandler }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(fehlertextAus(res.status, data, 'Behandler-Merkmal konnte nicht geändert werden.'));
  return data;
}

/**
 * Knopf "Behandler:in: Ja/Nein" in der Mitarbeiterkarte (nur die Inhaber:in sieht ihn; Mitarbeitende und eigene Karte).
 * @param {{ id?: string, role?: string, ist_behandler?: boolean | null, business_name?: string, azubi?: boolean | null, azubi_bis?: string | null }} m
 * @param {boolean} istOwner
 */
export function behandlerKnopfHtml(m, istOwner, ent = null) {
  // Auch die eigene Karte der Inhaber:in: wer nicht behandelt, zählt nicht (0175, gleiche Regeln wie für alle).
  if (!istOwner || !m || (m.role !== 'employee' && m.role !== 'owner')) return '';
  const ja = m.ist_behandler !== false;
  const name = String(m.business_name || '').replace(/"/g, '&quot;');
  return `${azubiKnopfHtml(m, istOwner, ent)}<button class="btn-ghost btn-sm emp-behandler" type="button" data-emp-id="${m.id}" data-emp-name="${name}" data-ist="${ja ? '1' : '0'}" title="Zählt für das Lizenzpaket, wenn die Person Patient:innen behandelt">Behandler:in: ${ja ? 'Ja' : 'Nein'}</button>`;
}

/**
 * Azubi-Knopf (0176): nur auf der Box mit Lizenz, nur Mitarbeiterkarten. Nach Ablauf der 90 Tage ohne Merkmal
 * verschwindet er (keine neue Frist).
 * @param {{ id?: string, role?: string, business_name?: string, azubi?: boolean|null, azubi_bis?: string|null }} m
 * @param {boolean} istOwner
 * @param {{ lizenz?: { vorhanden?: boolean } | null } | null} [ent]
 */
export function azubiKnopfHtml(m, istOwner, ent = null) {
  if (!istOwner || m?.role !== 'employee' || !ent?.lizenz?.vorhanden) return '';
  const bis = m.azubi_bis ? Date.parse(m.azubi_bis) : null;
  if (bis !== null && bis <= Date.now()) return '';   // abgelaufen: nichts mehr zu schalten (0176)
  const name = String(m.business_name || '').replace(/"/g, '&quot;');
  const stand = m.azubi && bis !== null ? `bis ${new Date(bis).toLocaleDateString('de-DE')}` : 'Nein';
  return `<button class="btn-ghost btn-sm emp-azubi" type="button" data-emp-id="${m.id}" data-emp-name="${name}" data-azubi="${m.azubi ? '1' : '0'}" title="Azubi oder Praktikant:in: zählt höchstens 90 Tage nicht für das Lizenzpaket">Azubi: ${stand}</button>`;
}

/** @param {string} id @param {boolean} wert @param {any} [options] */
export async function azubiSetzen(id, wert, options = {}) {
  const { token, apiBase, fetchImpl } = resolveOptions(options);
  if (!token) throw new Error('Keine aktive Sitzung gefunden. Bitte erneut anmelden.');
  const res = await fetchImpl(`${apiBase}/lizenz/azubi`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ mitarbeiter_id: id, azubi: wert }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(fehlertextAus(res.status, data, 'Das Azubi-Merkmal konnte nicht geändert werden.'));
  return data;
}

/**
 * Verdrahtet die Behandler-Knöpfe.
 * @param {HTMLElement} liste
 * @param {{ getToken: () => Promise<string|null>, confirm: (opts: any) => Promise<boolean>, toast: (msg: string, type?: string) => void, neuLaden: () => Promise<any> | void }} deps
 */
export function verdrahteBehandlerKnoepfe(liste, { getToken, confirm, toast, neuLaden }) {
  liste.querySelectorAll('.emp-azubi').forEach((node) => {
    const btn = /** @type {HTMLButtonElement} */ (node);
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      e.preventDefault();
      const name = btn.dataset.empName || 'diese Person';
      const neu = btn.dataset.azubi !== '1';
      const ok = await confirm({
        title: 'Azubi-Merkmal ändern',
        message: neu
          ? `${name} wird als Azubi bzw. Praktikant:in geführt, darf Termine tragen und zählt höchstens 90 Tage nicht für das Paket. Die Frist beginnt jetzt und lässt sich nicht neu starten. Es ist nur ein Konto gleichzeitig möglich.`
          : `${name} zählt ab sofort wie alle Behandler:innen. Ist kein Platz frei, wird die Änderung abgelehnt.`,
        confirmText: 'Ändern',
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        await azubiSetzen(String(btn.dataset.empId), neu, { token: await getToken() });
        toast(neu ? 'Als Azubi eingetragen.' : 'Azubi-Merkmal beendet.');
        await neuLaden();
      } catch (err) {
        toast('Fehler: ' + (err instanceof Error ? err.message : String(err)), 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });
  liste.querySelectorAll('.emp-behandler').forEach((node) => {
    const btn = /** @type {HTMLButtonElement} */ (node);
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      e.preventDefault();
      const name = btn.dataset.empName || 'diese Person';
      const neu = btn.dataset.ist !== '1';
      const ok = await confirm({
        title: 'Behandler-Merkmal ändern',
        message: neu
          ? `${name} wird als Behandler:in geführt und zählt für das Lizenzpaket.`
          : `${name} wird als Empfang/Verwaltung geführt (kostenlos). Die Person kann dann nicht mehr als Terminträger:in eingetragen werden. Ein Wechsel zurück ist nur möglich, solange das Paket Platz hat.`,
        confirmText: 'Ändern',
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        await behandlerMerkmalSetzen(btn.dataset.empId, neu, { token: await getToken() });
        toast(neu ? 'Als Behandler:in eingetragen.' : 'Als Empfang/Verwaltung eingetragen.');
        await neuLaden();
      } catch (err) {
        toast('Fehler: ' + (err instanceof Error ? err.message : String(err)), 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });
}

/**
 * Reaktiviert einen entfernten Mitarbeiter (Backend: POST /api/team/mitarbeiter/:id/reaktivieren).
 * Liefert einen neuen Einrichtungscode; das Konto zaehlt wieder gegen die Lizenzgrenze.
 * @param {string | undefined} mitarbeiterId
 * @param {any} [options] { token, apiBase, fetchImpl } oder token
 * @returns {Promise<{ ok: boolean, einrichtungscode: string, gueltig_bis: string, aufraeumen_offen?: boolean }>}
 */
export async function mitarbeiterReaktivieren(mitarbeiterId, options = {}) {
  if (!mitarbeiterId) throw new Error('Mitarbeiter-ID fehlt.');
  const { token, apiBase, fetchImpl } = resolveOptions(options);
  if (!token) throw new Error('Keine aktive Sitzung gefunden. Bitte erneut anmelden.');

  const res = await fetchImpl(`${apiBase}/team/mitarbeiter/${encodeURIComponent(mitarbeiterId)}/reaktivieren`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(fehlertextAus(res.status, data, 'Mitarbeiter konnte nicht reaktiviert werden.'));
  return data;
}

/**
 * Ordnet ein neu angelegtes Konto zusaetzlich dem AKTIVEN Standort zu (das Backend kennt nur den Standard-Standort).
 * Nicht blockierend: bei Fehler bleibt es beim Standard-Standort ("aus anderen Standorten" bietet es dort an).
 * @param {any} supabase
 * @param {string | undefined} mitarbeiterId
 * @param {string | undefined} businessId
 * @returns {Promise<boolean>}
 */
export async function standortZuordnen(supabase, mitarbeiterId, businessId) {
  if (!supabase || !mitarbeiterId || !businessId) return false;
  try {
    const { data: g } = await supabase.from('employee_groups').select('id').eq('business_id', businessId).eq('name', 'Mitarbeiter').maybeSingle();
    const { error } = await supabase.from('employee_business_assignments').upsert({ employee_id: mitarbeiterId, business_id: businessId, group_id: g?.id || null }, { onConflict: 'employee_id,business_id' });
    return !error;
  } catch { return false; }
}

/**
 * Löscht die Kiosk-PIN einer angestellten Person (Phase E, 09.12.2026; Backend: POST /api/kiosk/pin/reset).
 * Nur löschen, nie eine fremde PIN setzen (guvenlik W-E-KIOSK-1): die Person legt nach ihrer Anmeldung selbst eine neue fest.
 * @param {string | undefined} mitarbeiterId
 * @param {any} [options] { token, apiBase, fetchImpl } oder token
 * @returns {Promise<{ ok: boolean }>}
 */
export async function kioskPinZuruecksetzen(mitarbeiterId, options = {}) {
  if (!mitarbeiterId) throw new Error('Mitarbeiter-ID fehlt.');
  const { token, apiBase, fetchImpl } = resolveOptions(options);
  if (!token) throw new Error('Keine aktive Sitzung gefunden. Bitte erneut anmelden.');
  const res = await fetchImpl(`${apiBase}/kiosk/pin/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ mitarbeiter_id: mitarbeiterId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(fehlertextAus(res.status, data, 'Kiosk-PIN konnte nicht zurückgesetzt werden.'));
  return data;
}

/**
 * Knopf „Kiosk-PIN zurücksetzen“ für eine Mitarbeiterkarte (nur Inhaber:in, nur angestellte Personen).
 * @param {any} m
 * @param {boolean} istOwner
 * @returns {string}
 */
export function kioskPinResetKnopfHtml(m, istOwner) {
  if (!istOwner || !m || m.role !== 'employee') return '';
  const name = String(m.business_name || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<button class="btn-ghost btn-sm emp-kiosk-pin" type="button" data-emp-id="${m.id}" data-emp-name="${name}" title="Löscht die Kiosk-PIN dieser Person. Sie legt nach der Anmeldung eine neue fest.">Kiosk-PIN zurücksetzen</button>`;
}

/**
 * Verdrahtet die „Kiosk-PIN zurücksetzen“-Knöpfe in der Mitarbeiterliste.
 * @param {HTMLElement} liste
 * @param {{ getToken: () => Promise<string|null|undefined>, confirm: (opts: any) => Promise<boolean>, toast: (msg: string, type?: string) => void }} deps
 */
export function verdrahteKioskPinResetKnoepfe(liste, { getToken, confirm, toast }) {
  liste.querySelectorAll('.emp-kiosk-pin').forEach((node) => {
    const btn = /** @type {HTMLButtonElement} */ (node);
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      e.preventDefault();
      const name = btn.dataset.empName || 'diese Person';
      const ok = await confirm({
        title: 'Kiosk-PIN zurücksetzen',
        message: `Die Kiosk-PIN von ${name} wird gelöscht. Bis ${name} nach der Anmeldung eine neue PIN festlegt, kann dieses Konto den Patientenmodus am Tablet nicht starten.`,
        confirmText: 'PIN löschen',
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        await kioskPinZuruecksetzen(btn.dataset.empId, { token: await getToken() });
        toast(`Kiosk-PIN von ${name} gelöscht.`, 'success');
      } catch (err) {
        toast('Fehler: ' + (err instanceof Error ? err.message : String(err)), 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });
}
