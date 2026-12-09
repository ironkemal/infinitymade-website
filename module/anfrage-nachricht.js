/**
 * anfrage-nachricht.js — Nachricht an Patienten zu einer Terminanfrage,
 * optional mit KI-Entwurf über das bestehende M4-Gateway (/api/ai/b2c-draft).
 *
 * Datenschutz & Konsey-Rahmen (24.11.2026 Option D):
 * - KI-Aufruf läuft ausschließlich serverseitig über /api/ai/b2c-draft (PII-Maskierung + EU-Region).
 * - Die KI sendet niemals selbst E-Mails — sie füllt lediglich das Textfeld als Entwurf.
 * - Ist KI nicht aktiviert, funktioniert das manuelle Schreiben ohne Einschränkung weiter.
 */
'use strict';

import { zeitwunschAus } from './anfrage-bearbeiten.js?v=20261209c6';
import { mailStatusText } from './mail-entwurf.js?v=20261207a5';
import { requestKiTask, createKiSourceGuard } from './ki-client.js?v=20261207k2';
import { zeigeKiRueckfrageDialog } from './ki-rueckfrage.js?v=20261207k2';
import { bereinigeKiNachricht, baueMailVorschau } from './ki-text.js?v=20261206k1';
import { ladeSlotsFuerAnfrage } from './anfrage-slots.js?v=20261206k1';
import { pruefeGenannteZeiten } from './ki-zeitcheck.js?v=20261206k1';
import { slotLabelAus, baueNachrueckerAnweisung, baueNachrueckerReq, baueMailto } from './nachruecker-ki.js?v=20261207n1';

// DSGVO-Audit B-14 / KI-VO Art. 50 (LEGAL_DECISIONS 24.11.): Kennzeichnung bleibt fest am Entwurf stehen,
// nicht nur als vorübergehender Hinweis nach dem Einfügen.
export const KI_MARKE = '✨ KI-Entwurf — bitte vor Versand prüfen';

const KI_VORLAGEN = [
  { id: 'terminvorschlag', label: 'Terminvorschlag', prompt: 'Schlage dem Patienten freundlich passende Termine aus den geprüften freien Terminen vor und bitte um kurze Bestätigung. Gibt es keine geprüften Termine, bitte stattdessen um Rückmeldung zu passenden Zeiten.' },
  { id: 'rueckfrage', label: 'Rückfrage', prompt: 'Bitte den Patienten höflich um eine kurze Rückmeldung bzw. Rückruf zur Klärung offener Details der Anfrage.' },
  { id: 'rezept', label: 'Rezept mitbringen', prompt: 'Erinnere den Patienten freundlich daran, die gültige Heilmittelverordnung (Rezept) und die Versichertenkarte zum ersten Termin mitzubringen.' },
  { id: 'umformulieren', label: 'Text verbessern', prompt: 'Formuliere den bisherigen Nachrichtentext professionell, freundlich und klar auf Deutsch (Sie-Form) um.' },
];

/**
 * Baut den strukturierten Auftragstext für /api/ai/b2c-draft (rein, testbar).
 */
export function baueAnfrageKiAuftrag({ req, anweisung = '', aktuellerText = '' }) {
  const pat = req?.patients || {};
  const patName = [pat.vorname, pat.nachname].filter(Boolean).join(' ') || 'Patient';
  const leistung = req?.services?.title || req?.behandlungsart || '';
  const wunsch = zeitwunschAus(req?.notizen);
  const zeilen = [
    `Empfänger: ${patName}`,
    leistung ? `Angefragte Leistung: ${leistung}` : '',
    wunsch ? `Zeitwunsch aus Anfrage: ${wunsch.replace(/\n/g, ' | ')}` : '',
    anweisung ? `Gewünschter Inhalt: ${anweisung.trim()}` : 'Verfasse eine freundliche, kurze Antwort auf die Terminanfrage.',
    'Format: Nur der Nachrichtentext. KEINE Anrede, KEINE Grußformel, KEINE Signatur und keinen Namen am Ende — die Praxis setzt Anrede und Gruß automatisch.',
    aktuellerText ? `Bisheriger Entwurf (bitte berücksichtigen/verbessern; darin bereits genannte Termine bleiben unverändert):\n${aktuellerText.trim()}` : '',
  ].filter(Boolean);
  return zeilen.join('\n');
}

/**
 * Liefert die explizite Kontakt-Entität für das M4-PII-Masking (/api/ai/b2c-draft),
 * auch wenn nur Name oder Telefonnummer (ohne E-Mail) vorliegt.
 */
export function baueAnfrageKiKontakte({ requestId, req }) {
  const pat = req?.patients || {};
  const patName = [pat.vorname, pat.nachname].filter(Boolean).join(' ').trim();
  const email = String(pat.email || '').trim();
  const phone = String(pat.telefon || '').trim();
  if (!patName && !email && !phone) return [];
  return [{
    id: String(req?.patient_id || requestId || 'anfrage'),
    name: patName || 'Patient',
    email,
    phone,
    notes: '',
  }];
}

/**
 * Ort und Behandler für den Entwurf — nur wenn eindeutig:
 * - city: nur wenn die Praxis genau EINEN Standort mit Ort hat (die Anfrage ist keinem Standort zugeordnet,
 *   bei mehreren Standorten wäre der Ort geraten).
 * - behandler: nur wenn die Anfrage einen festen Behandler (employee_id) hat.
 * Fehler lesen ist nie ein Grund, den Entwurf zu stoppen: dann fehlen die Angaben einfach.
 * @returns {Promise<{ city: string, behandler: string }>}
 */
export async function ladeAnfrageKontext({ supabase, req }) {
  const aus = { city: '', behandler: '' };
  try {
    if (!supabase || !req?.owner_id) return aus;
    const { data: biz } = await supabase.from('businesses').select('city').eq('owner_id', req.owner_id);
    if (Array.isArray(biz) && biz.length === 1 && typeof biz[0]?.city === 'string') aus.city = biz[0].city.trim();
    if (req.employee_id) {
      const { data: prof } = await supabase.from('profiles').select('owner_first_name, owner_last_name').eq('id', req.employee_id).maybeSingle();
      aus.behandler = [prof?.owner_first_name, prof?.owner_last_name].filter(Boolean).join(' ').trim();
    }
  } catch { /* Angaben fehlen einfach */ }
  return aus;
}

/**
 * Führt den KI-Entwurf über das M4-Client-Gateway (`requestKiTask`) aus —
 * inkl. `getKiConfig()`-Prüfung, `409 KI_RUECKFRAGE`-Bestätigungsdialog und
 * deterministischer PII-Entitätenliste (Befund D).
 */
export async function erstelleAnfrageKiEntwurf({
  requestId,
  req,
  anweisung = '',
  aktuellerText = '',
  slots,
  kontext = null,
  currentProfile = null,
  apiBase,
  getToken,
  isSourceEdited,
  fetchImpl,
  getKiConfig,
  zeigeDialog = zeigeKiRueckfrageDialog,
  kiTaskFn = requestKiTask,
}) {
  const intent = baueAnfrageKiAuftrag({ req, anweisung, aktuellerText });
  const payload = {
    intent,
    contacts: baueAnfrageKiKontakte({ requestId, req }),
    owner_info: {
      business_name: currentProfile?.business_name || '',
      sender_name: [currentProfile?.owner_first_name, currentProfile?.owner_last_name].filter(Boolean).join(' ') || currentProfile?.business_name || '',
      sector: currentProfile?.sector || '',
    },
  };
  // Nur eindeutig ermittelte Angaben (siehe ladeAnfrageKontext), sonst gar nicht senden.
  if (kontext?.city) payload.owner_info.city = String(kontext.city).slice(0, 80);
  if (kontext?.behandler) payload.owner_info.behandler = String(kontext.behandler).slice(0, 80);
  // Geprüfte freie Termine (auch leer): dann darf das Modell keine eigenen Zeiten nennen.
  if (Array.isArray(slots)) payload.slots = slots;
  const result = await kiTaskFn('b2c-draft', payload, {
    apiBase,
    getToken,
    fetchImpl,
    getKiConfig,
    isOwner: () => currentProfile?.role === 'owner',
    getRole: () => currentProfile?.role || 'employee',
    isSourceEdited,
    zeigeKiRueckfrageDialog: zeigeDialog,
  });
  return bereinigeKiNachricht(result?.draft?.body || result?.body || '');
}

/**
 * Öffnet den Nachrichten-Dialog für eine Terminanfrage mit optionaler KI-Entwurfshilfe.
 */
export function oeffneAnfrageNachricht({
  requestId,
  req,
  tl,
  API,
  supabase,
  currentProfile,
  escapeHtml,
  showHtmlModal,
  showToast,
}) {
  const ownerId = currentProfile?.id;
  const pat = req?.patients || {};
  const patName = [pat.vorname, pat.nachname].filter(Boolean).join(' ') || 'Patient';
  const wunsch = zeitwunschAus(req?.notizen);
  // Für die Zeit-Nachprüfung in der Prüfansicht: Quellen, aus denen genannte Zeiten stammen dürfen.
  let kiGenutzt = false;
  /** @type {string[]} */
  const geprueftQuellen = [];

  showHtmlModal({
    title: tl.anfragen_nachricht,
    confirmText: 'Weiter zur Prüfung',
    html: `
      <div id="anfEditView">
      <div style="font-size:13px;color:var(--text-sub);margin-bottom:10px;line-height:1.45">
        <div><strong>An:</strong> ${escapeHtml(patName)}${pat.email ? ` (${escapeHtml(pat.email)})` : ''}</div>
        ${wunsch ? `<div style="margin-top:4px">${escapeHtml(wunsch).replace(/\n/g, ' · ')}</div>` : ''}
      </div>

      <div class="anf-ki-box" style="padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-card-solid,var(--bg-hover,rgba(0,0,0,.03)));margin-bottom:12px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap">
          <span style="font-size:12px;font-weight:600;color:var(--text-main)">✨ KI-Entwurfshilfe</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${KI_VORLAGEN.map(v => `<button type="button" class="btn-ghost btn-sm anf-ki-preset" data-prompt="${escapeHtml(v.prompt)}" style="font-size:11px;padding:3px 8px">${escapeHtml(v.label)}</button>`).join('')}
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <input type="text" id="patNachrichtKiPrompt" class="form-input" placeholder="Stichwort für KI, z. B. Rückfrage zur Leistung…" style="flex:1;font-size:13px" maxlength="300" />
          <button type="button" id="patNachrichtKiBtn" class="btn-secondary btn-sm" style="white-space:nowrap">✨ Mit KI erstellen</button>
        </div>
        <div id="patNachrichtKiHinweis" hidden style="margin-top:6px;font-size:12px;color:var(--text-muted)"></div>
      </div>

      <p style="font-size:12px;color:var(--text-sub);margin-bottom:6px">${tl.anfragen_nachricht_hint}</p>
      <textarea id="patNachrichtInput" class="form-input" maxlength="2000" style="width:100%;height:150px;resize:vertical" placeholder="Ihre Nachricht an den Patienten…"></textarea>
      <div id="patNachrichtKiMarke" hidden style="font-size:11px;font-weight:600;color:var(--text-sub);margin-top:4px">${KI_MARKE}</div>
      </div>
      <div id="anfPruefView" hidden>
        <p style="font-size:13px;margin:0 0 8px"><strong>An:</strong> ${escapeHtml(patName)}${pat.email ? ` (${escapeHtml(pat.email)})` : ''}</p>
 <div id="anfZeitWarnung" hidden role="alert" style="margin:0 0 8px;padding:8px 10px;border:1px solid var(--warning);border-radius:8px;background:var(--warning-dim);color:var(--warning-text);font-size:12.5px;line-height:1.45"></div>
        <div id="anfPruefText" style="white-space:pre-wrap;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-card-solid,var(--bg-hover,rgba(0,0,0,.03)));color:var(--text-main);font-size:13.5px;line-height:1.5;max-height:260px;overflow:auto"></div>
        <p style="font-size:12px;color:var(--text-sub);margin:8px 0 0">Anrede (und je nach Versandweg die Grußformel mit Praxisname) ergänzt das System automatisch. Bitte Text prüfen. Erst nach „Bestätigen“ wird die Nachricht gespeichert und die E-Mail geöffnet.</p>
        <button type="button" id="anfPruefZurueck" class="btn-ghost btn-sm" style="margin-top:8px">← Zurück zum Bearbeiten</button>
      </div>
    `,
    afterRender: () => {
      const promptInput = document.getElementById('patNachrichtKiPrompt');
      const kiBtn = document.getElementById('patNachrichtKiBtn');
      const hinweisEl = document.getElementById('patNachrichtKiHinweis');
      const textEl = document.getElementById('patNachrichtInput');

      const zeigeHinweis = (msg, istFehler = false) => {
        if (!hinweisEl) return;
        hinweisEl.textContent = msg;
        hinweisEl.style.color = istFehler ? 'var(--danger, #b91c1c)' : 'var(--text-muted)';
        hinweisEl.hidden = !msg;
      };

      // Freie Termine einmal pro Dialog laden (beim ersten KI-Klick), nie blockierend.
      /** @type {Promise<Array<{ label: string }>> | null} */
      let slotsPromise = null;
      const holeSlots = () => (slotsPromise ||= ladeSlotsFuerAnfrage({ req, API }).catch(() => []));
      let kontextPromise = null;
      const holeKontext = () => (kontextPromise ||= ladeAnfrageKontext({ supabase, req }));

      async function kiEntwurfLaden(overridePrompt) {
        if (!kiBtn) return;
        const anweisung = (overridePrompt ?? promptInput?.value ?? '').trim();
        const aktuellerText = textEl?.value?.trim() || '';
        const guard = createKiSourceGuard([promptInput, textEl].filter(Boolean));
        kiBtn.disabled = true;
        const altLabel = kiBtn.textContent;
        kiBtn.textContent = 'Entwurf läuft…';
        zeigeHinweis('');
        try {
          const slots = await holeSlots();
          const kontext = await holeKontext();
          const body = await erstelleAnfrageKiEntwurf({
            requestId,
            req,
            anweisung,
            aktuellerText,
            slots,
            kontext,
            currentProfile,
            apiBase: `${API}/ai`,
            getToken: async () => (await supabase.auth.getSession())?.data?.session?.access_token || null,
            isSourceEdited: guard.isSourceEdited,
          });
          if (body && textEl) {
            kiGenutzt = true;
            document.getElementById('patNachrichtKiMarke')?.removeAttribute('hidden');
            geprueftQuellen.push(anweisung, ...slots.map(s => s.label));
            textEl.value = body.slice(0, 2000);
            textEl.focus();
            zeigeHinweis(slots.length
              ? `Entwurf eingefügt (${slots.length} geprüfte freie Termine, Stand ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr) — bitte vor dem Senden prüfen.`
              : 'Entwurf eingefügt (keine freien Termine geprüft, der Text nennt keine Zeiten) — bitte vor dem Senden prüfen.');
          } else {
            zeigeHinweis('KI hat keinen Entwurf geliefert.', true);
          }
        } catch (e) {
          if (e?.canceled) {
            zeigeHinweis('KI-Entwurf abgebrochen.');
          } else if (e?.code === 'AI_MODE_AUS' || e?.code === 'AI_MAIL_NOT_READY') {
            zeigeHinweis('KI ist aktuell nicht aktiv. Status prüfen unter Einstellungen → KI-Assistent.', true);
          } else if (e?.kiClientError === true && typeof e.message === 'string') {
            zeigeHinweis(e.message, true);
          } else {
            zeigeHinweis('KI-Entwurf konnte nicht erstellt werden.', true);
          }
        } finally {
          guard.dispose();
          kiBtn.disabled = false;
          kiBtn.textContent = altLabel;
        }
      }

      kiBtn?.addEventListener('click', () => kiEntwurfLaden());
      promptInput?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); kiEntwurfLaden(); }
      });
      document.querySelectorAll('.anf-ki-preset').forEach(btn => {
        btn.addEventListener('click', () => {
          if (promptInput) promptInput.value = btn.dataset.prompt || '';
          kiEntwurfLaden(btn.dataset.prompt || '');
        });
      });
    },
    onConfirm: async () => {
      const editView = document.getElementById('anfEditView');
      const pruefView = document.getElementById('anfPruefView');
      const okBtn = document.getElementById('htmlModalOk');
      const text = document.getElementById('patNachrichtInput')?.value?.trim() || '';
      if (!text) { showToast(tl.anfragen_nachricht_leer, 'error'); return false; }

      // Schritt 1: Prüfansicht zeigen — noch nichts speichern, nichts öffnen.
      if (pruefView?.hidden) {
        document.getElementById('anfPruefText').textContent = baueMailVorschau({ text, vorname: pat.vorname });
        // Nur Hinweis, kein Sperren: Zeiten, die nicht aus dem Kalender/der Anfrage/der Anweisung stammen.
        const wunschDatum = String(req?.preferred_date || '').slice(0, 10).split('-');
        const unbekannt = kiGenutzt ? pruefeGenannteZeiten({
          text,
          erlaubteQuellen: [...geprueftQuellen, wunsch, wunschDatum.length === 3 ? `${wunschDatum[2]}.${wunschDatum[1]}.` : ''],
        }) : [];
        const warnEl = document.getElementById('anfZeitWarnung');
        if (warnEl) {
          warnEl.hidden = !unbekannt.length;
          warnEl.textContent = unbekannt.length
            ? `Nicht im Kalender geprüft: ${unbekannt.join(', ')}. Bitte Termin prüfen, bevor die Nachricht rausgeht.`
            : '';
        }
        editView.hidden = true;
        pruefView.hidden = false;
        if (okBtn) okBtn.textContent = 'Bestätigen & E-Mail öffnen';
        document.getElementById('anfPruefZurueck')?.addEventListener('click', () => {
          pruefView.hidden = true;
          editView.hidden = false;
          if (okBtn) okBtn.textContent = 'Weiter zur Prüfung';
          document.getElementById('patNachrichtInput')?.focus();
        }, { once: true });
        return false;
      }

      // Schritt 2: bestätigt — jetzt speichern und Mail öffnen.
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        const r = await fetch(`${API}/booking-request/message`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ request_id: requestId, owner_id: ownerId, text }),
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok) {
          if (json?.mailEntwurf && globalThis.mailEntwurfOeffnen?.(json.mailEntwurf, globalThis, {
            status: json.mail_status || (r.status === 503 ? 'nicht_eingerichtet' : 'nicht_gesendet'),
            hinweis: json.mail_hinweis || json.error,
          })) {
            const label = mailStatusText(json.mail_status) || 'Nicht gesendet';
            showToast(`E-Mail: ${label}${json.mail_status === 'unklar' ? ' — bitte zuerst im Postausgang prüfen' : ''}`, json.mail_status === 'unklar' ? 'info' : 'error');
            return;
          }
          throw new Error(json.error || 'Fehler');
        }
        if (json?.mailEntwurf && globalThis.mailEntwurfOeffnen?.(json.mailEntwurf, globalThis, {
          status: json.mail_status || 'nicht_eingerichtet',
          hinweis: json.mail_hinweis,
        })) {
          showToast('E-Mail nicht eingerichtet — Entwurf geöffnet. Direkt versenden: Einstellungen → E-Mail-Versand.', 'info');
        } else {
          showToast(json?.mail_status === 'angenommen' ? `Nachricht — ${mailStatusText('angenommen')} ✓` : tl.anfragen_nachricht_ok, 'success');
        }
      } catch (e) {
        showToast(e.message || 'Fehler beim Senden', 'error');
        return false;
      }
    },
  });
}

/**
 * Auftrag für den Ablehnungsgrund (rein, testbar): aus einem Stichwort ein kurzer, höflicher Satz.
 * Der Server setzt den Grund in die Absage- bzw. Gegenangebot-Mail ein ("Grund: …"), darum nur
 * Fließtext, keine Anrede und keine Gesundheitsangaben.
 */
export function baueGrundAnweisung(stichwort) {
  return `Formuliere aus diesem Stichwort einen kurzen, höflichen Grund (ein bis zwei Sätze), warum der Wunschtermin nicht möglich ist. Keine Gesundheitsangaben zu Personen nennen, keine Termine nennen. Stichwort: ${String(stichwort || '').trim()}`;
}

/**
 * Ergänzt den Ablehnen-Dialog („Anderer Termin“) um eine KI-Hilfe für das Freitextfeld „Grund“.
 * Die KI formuliert nur den Text; Absage/Gegenangebot und Versand laufen unverändert über den Dialog.
 */
export function ergaenzeAblehnenKi({ req, API, supabase, currentProfile, showToast }) {
  const feld = document.getElementById('declineReasonInput');
  if (!feld || document.getElementById('declineKiBtn')) return;
  const zeile = document.createElement('div');
  zeile.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap';
  zeile.innerHTML = '<button type="button" id="declineKiBtn" class="btn-ghost btn-sm" style="font-size:11px;padding:3px 8px">✨ Grund mit KI formulieren</button>'
    + '<span id="declineKiHinweis" style="font-size:12px;color:var(--text-muted)"></span>';
  feld.insertAdjacentElement('afterend', zeile);
  const btn = zeile.querySelector('#declineKiBtn');
  const hinweis = zeile.querySelector('#declineKiHinweis');
  const meldung = (text, fehler = false) => {
    hinweis.textContent = text;
    hinweis.style.color = fehler ? 'var(--danger, #b91c1c)' : 'var(--text-muted)';
  };
  btn.addEventListener('click', async () => {
    const stichwort = feld.value.trim();
    if (!stichwort) { showToast('Bitte zuerst ein Stichwort eintragen, z. B. „Therapeutin im Urlaub“.', 'info'); return; }
    const guard = createKiSourceGuard([feld]);
    btn.disabled = true;
    meldung('Entwurf läuft…');
    try {
      const text = await erstelleAnfrageKiEntwurf({
        requestId: req?.id,
        req,
        anweisung: baueGrundAnweisung(stichwort),
        slots: [],
        currentProfile,
        apiBase: `${API}/ai`,
        getToken: async () => (await supabase.auth.getSession())?.data?.session?.access_token || null,
        isSourceEdited: guard.isSourceEdited,
      });
      if (text) { feld.value = text.slice(0, 400); meldung('Vorschlag eingefügt — bitte prüfen, bevor Sie senden.'); }
      else meldung('KI hat keinen Vorschlag geliefert.', true);
    } catch (e) {
      if (e?.canceled) meldung('Abgebrochen.');
      else if (e?.code === 'AI_MODE_AUS' || e?.code === 'AI_MAIL_NOT_READY') meldung('KI ist aktuell nicht aktiv (Einstellungen → KI-Assistent).', true);
      else if (e?.kiClientError === true && typeof e.message === 'string') meldung(e.message, true);
      else meldung('KI-Vorschlag konnte nicht erstellt werden.', true);
    } finally {
      guard.dispose();
      btn.disabled = false;
    }
  });
}

/**
 * KI-Entwurf für Nachrücker: hängt an jede Karte im offenen Nachrücker-Dialog (`#wlMatchList`) einen KI-Knopf.
 * Nur wenn der frei gewordene Termin bekannt ist und der Eintrag eine E-Mail-Adresse hat.
 */
export function ergaenzeNachrueckerKi({ candidates = [], slot = null, API, supabase, currentProfile, showToast }) {
  const slotLabel = slotLabelAus(slot?.start_time);
  const karten = document.querySelectorAll('#wlMatchList .wl-candidate-card');
  if (!slotLabel || !karten.length) return;
  karten.forEach((karte, i) => {
    const eintrag = candidates[i];
    const email = eintrag?.leads?.email;
    if (!eintrag || !email || karte.querySelector('.wl-ki-btn')) return;
    const box = document.createElement('div');
    box.style.cssText = 'margin-top:8px';
    box.innerHTML = '<button type="button" class="btn-ghost btn-sm wl-ki-btn" style="font-size:11px;padding:3px 8px">✨ Nachricht mit KI</button>'
      + ' <span class="wl-ki-hinweis" style="font-size:12px;color:var(--text-muted)"></span>'
      + '<div class="wl-ki-ergebnis" hidden style="margin-top:6px"></div>';
    karte.appendChild(box);
    const btn = box.querySelector('.wl-ki-btn');
    const hinweis = box.querySelector('.wl-ki-hinweis');
    const ergebnis = box.querySelector('.wl-ki-ergebnis');
    const meldung = (t, fehler = false) => { hinweis.textContent = t; hinweis.style.color = fehler ? 'var(--danger, #b91c1c)' : 'var(--text-muted)'; };
    btn.addEventListener('click', async () => {
      const guard = createKiSourceGuard([]);
      btn.disabled = true;
      meldung('Entwurf läuft…');
      try {
        const text = await erstelleAnfrageKiEntwurf({
          requestId: eintrag.id,
          req: baueNachrueckerReq(eintrag),
          anweisung: baueNachrueckerAnweisung({ slotLabel }),
          slots: [{ label: slotLabel }],
          currentProfile,
          apiBase: `${API}/ai`,
          getToken: async () => (await supabase.auth.getSession())?.data?.session?.access_token || null,
          isSourceEdited: guard.isSourceEdited,
        });
        if (!text) { meldung('KI hat keinen Vorschlag geliefert.', true); return; }
        const vorname = eintrag.leads?.first_name || '';
        ergebnis.hidden = false;
        ergebnis.innerHTML = `<div style="font-size:11px;font-weight:600;color:var(--text-sub);margin-bottom:4px">${KI_MARKE}</div>`
          + '<textarea class="form-input wl-ki-text" rows="5" style="width:100%;font-size:13px"></textarea>'
          + '<div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">'
          + '<a class="btn-secondary btn-sm wl-ki-mail" style="text-decoration:none">✉ Im Mailprogramm öffnen</a>'
          + '<button type="button" class="btn-ghost btn-sm wl-ki-copy">Kopieren</button></div>';
        const ta = ergebnis.querySelector('.wl-ki-text');
        ta.value = text;
        const mail = ergebnis.querySelector('.wl-ki-mail');
        const aktualisiere = () => { mail.href = baueMailto({ email, vorname, text: ta.value, praxis: currentProfile?.business_name || '' }); };
        ta.addEventListener('input', aktualisiere);
        aktualisiere();
        ergebnis.querySelector('.wl-ki-copy').addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(`${baueMailVorschau({ text: ta.value, vorname })}`); showToast('Text kopiert.', 'success'); }
          catch { showToast('Kopieren nicht möglich.', 'error'); }
        });
        meldung('Entwurf eingefügt — bitte prüfen, bevor Sie ihn senden. Der Termin ist erst vergeben, wenn Sie „Diesen Termin geben" klicken.');
      } catch (e) {
        if (e?.canceled) meldung('Abgebrochen.');
        else if (e?.code === 'AI_MODE_AUS' || e?.code === 'AI_MAIL_NOT_READY') meldung('KI ist aktuell nicht aktiv (Einstellungen → KI-Assistent).', true);
        else if (e?.kiClientError === true && typeof e.message === 'string') meldung(e.message, true);
        else meldung('KI-Vorschlag konnte nicht erstellt werden.', true);
      } finally {
        guard.dispose();
        btn.disabled = false;
      }
    });
  });
}
