/**
 * paket-abo.js — „Paket & Abo" der Box (O-33, Schritt 5/6).
 *
 * Zeigt Paket, Behandler:innen x von y, Standorte, Laufzeit und Prüfstand der Lizenz und bietet
 * „Lizenz aktualisieren". Dazu ein Banner, wenn die Lizenz Aufmerksamkeit braucht.
 * Quelle ist ausschließlich GET /api/entitlements (der Server entscheidet); dieses Modul rechnet nichts nach.
 *
 * Nur die Box zeigt diese Ansicht (SaaS hat sein Stripe-Abo). Daten, Lesen und Export werden hier nie berührt.
 */

const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => (/** @type {Record<string,string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }))[c]);

const PAKET_NAMEN = /** @type {Record<string,string>} */ ({ solo: 'Solo', praxis: 'Praxis', team: 'Team' });

/** @param {unknown} sek Unix-Sekunden */
export function datumDe(sek) {
  const n = Number(sek);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(n * 1000));
}

/** @param {unknown} sek Unix-Sekunden */
export function datumZeitDe(sek) {
  const n = Number(sek);
  if (!Number.isFinite(n) || n <= 0) return 'noch nie';
  return new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(n * 1000)) + ' Uhr';
}

/**
 * Anzeigemodell aus der Server-Antwort.
 * @param {any} ent  Antwort von GET /api/entitlements
 * @returns {{ zeigen: boolean, lizenzVorhanden: boolean, pruefungMoeglich: boolean, paket: string, behandler: { genutzt: number, max: number|null }, standorte: { genutzt: number, max: number|null }, gueltigBis: string, geprueft: string, hinweis: {stufe: string, text: string}|null, voll: boolean }}
 */
export function paketAboModell(ent) {
  const z = ent?.lizenz ?? null;
  const vorhanden = !!(z && z.vorhanden);
  const nutzung = ent?.nutzung || {};
  const maxB = vorhanden ? Number(z.max_behandler) : null;
  const maxS = vorhanden ? Number(z.max_standorte ?? 1) : null;
  const genutztB = Number(nutzung.behandler ?? 0);
  return {
    zeigen: ent?.quelle === 'lizenz' || ent?.quelle === 'ohne_lizenz',
    lizenzVorhanden: vorhanden,
    pruefungMoeglich: z !== null,
    paket: vorhanden ? (PAKET_NAMEN[z.paket] || String(z.paket)) : '—',
    behandler: { genutzt: genutztB, max: maxB },
    standorte: { genutzt: Number(nutzung.standorte ?? 0), max: maxS },
    gueltigBis: vorhanden ? datumDe(z.gueltig_bis) : '—',
    geprueft: vorhanden ? datumZeitDe(z.geprueft_am) : '—',
    hinweis: z?.hinweis ?? null,
    voll: vorhanden && maxB !== null && genutztB >= maxB + (ent?.vertretung?.aktiv ? 1 : 0),
    vertretung: vorhanden ? (ent?.vertretung ?? null) : null,
  };
}

/** Balken „x von y". Farben über CSS-Variablen (Dark Theme). */
function meterHtml(/** @type {number} */ genutzt, /** @type {number|null} */ max) {
  if (!max) return '';
  const prozent = Math.max(0, Math.min(100, Math.round((genutzt / max) * 100)));
  const farbe = genutzt >= max ? 'var(--warning, #f59e0b)' : 'var(--primary)';
  return `<div role="img" aria-label="${genutzt} von ${max} belegt" style="height:6px;border-radius:3px;background:var(--border);margin-top:6px;overflow:hidden;"><div style="height:100%;width:${prozent}%;background:${farbe};"></div></div>`;
}

/**
 * @param {ReturnType<typeof paketAboModell>} m
 * @param {{ istInhaber: boolean }} o
 */
export function paketAboHtml(m, { istInhaber }) {
  if (!m.zeigen) return '';
  const kopf = '<div class="settings-section-title">Lizenz</div>';
  if (!m.lizenzVorhanden) {
    return `<div class="settings-section" id="settingsLizenzSection">${kopf}<div class="settings-section-body">
      <p style="font-size:14px;color:var(--text-main);margin:0 0 6px;">Für diese Box ist derzeit keine Lizenz hinterlegt.</p>
      ${m.hinweis?.text ? `<div class="settings-info-row"><span class="settings-info-label">Behandler:innen</span><span class="settings-info-value">${m.behandler.genutzt} (vorläufig eingefroren)</span></div>` : ''}
      <p style="font-size:13px;color:var(--text-muted);margin:0;">${m.hinweis?.text ? esc(m.hinweis.text) : 'Alle Funktionen stehen Ihnen ohne Begrenzung zur Verfügung. Sobald Ihr Paket eingerichtet ist, erscheinen hier Paket, Laufzeit und die Zahl der Behandler:innen.'}</p>
      ${m.pruefungMoeglich && istInhaber ? aktualisierenHtml() : ''}
    </div></div>`;
  }
  const b = m.behandler; const s = m.standorte;
  const voll = m.voll
    ? '<p style="font-size:13px;color:var(--text-muted);margin:10px 0 0;">Alle Plätze Ihres Pakets sind belegt. Weitere Behandler:innen lassen sich nach einer Paketerweiterung anlegen — Empfang und Verwaltung zählen nicht mit.</p>'
    : '';
  return `<div class="settings-section" id="settingsLizenzSection">${kopf}<div class="settings-section-body">
    <div class="settings-info-row"><span class="settings-info-label">Paket</span><span class="settings-info-value">${esc(m.paket)}</span></div>
    <div class="settings-info-row" style="display:block;"><div style="display:flex;justify-content:space-between;"><span class="settings-info-label">Behandler:innen</span><span class="settings-info-value">${b.genutzt} von ${b.max}</span></div>${meterHtml(b.genutzt, b.max)}</div>
    <div class="settings-info-row"><span class="settings-info-label">Standorte</span><span class="settings-info-value">${s.genutzt} von ${s.max}</span></div>
    <div class="settings-info-row"><span class="settings-info-label">Gültig bis</span><span class="settings-info-value">${esc(m.gueltigBis)}</span></div>
    <div class="settings-info-row"><span class="settings-info-label">Zuletzt geprüft</span><span class="settings-info-value">${esc(m.geprueft)}</span></div>
    ${voll}
    ${vertretungHtml(m.vertretung, istInhaber)}
    <p style="font-size:12px;color:var(--text-muted);margin:12px 0 0;">Als Behandler:in zählt, wer Patient:innen behandelt — einschließlich der Inhaberin bzw. des Inhabers. Empfang und Verwaltung zählen nicht. Ihre Daten bleiben jederzeit les- und exportierbar.</p>
    ${istInhaber ? aktualisierenHtml() : ''}
  </div></div>`;
}

/** Vertretung: +1 Platz für 14 Tage, höchstens zweimal je Kalenderjahr. */
function vertretungHtml(/** @type {any} */ v, /** @type {boolean} */ istInhaber) {
  if (!v) return '';
  const stand = v.aktiv
    ? `Aktiv bis ${esc(datumDe(Date.parse(v.bis) / 1000))}: eine Behandler:in zusätzlich möglich.`
    : 'Für Urlaub oder Krankheit: eine Behandler:in zusätzlich für 14 Tage. Danach erhält dieses Konto keine neuen Termine, solange kein Platz frei ist.';
  const knopf = istInhaber && v.moeglich
    ? '<button type="button" class="btn-ghost" id="vertretungBtn" style="min-height:44px;margin-top:8px;">Vertretung freischalten</button>'
    : '';
  return `<div style="margin-top:14px;font-size:13px;color:var(--text-muted);">
    <div style="color:var(--text-main);font-weight:600;">Vertretung</div>
    <p style="margin:4px 0 0;">${stand} Genutzt: ${Number(v.genutzt)} von ${Number(v.je_jahr)} in diesem Jahr.</p>
    ${knopf}<span id="vertretungMeldung" role="status" aria-live="polite" style="display:block;"></span>
  </div>`;
}

function aktualisierenHtml() {
  return `<div style="margin-top:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
    <button type="button" class="btn-ghost" id="lizenzAktualisierenBtn" style="min-height:44px;">Lizenz aktualisieren</button>
    <span id="lizenzAktualisierenMeldung" role="status" aria-live="polite" style="font-size:13px;color:var(--text-muted);"></span>
  </div>`;
}

/** Einzige Stelle mit dieser Adresse. Sie steht in ausgelieferten Boxen: `/kundenbereich` nie ohne Weiterleitung umziehen (onprem O-291). */
export const KUNDENBEREICH_URL = 'https://praxura.de/kundenbereich';

/** Vertrag, Rechnungen, Kündigung liegen bei Praxura, nicht in der Box. Reiner Link ohne Praxisdaten; der Zugang dort ist getrennt. */
export function kundenbereichHtml(/** @type {{ istInhaber: boolean }} */ { istInhaber }) {
  if (!istInhaber) return '';
  return `<div class="settings-section" id="settingsKundenbereichSection"><div class="settings-section-title">Vertrag und Rechnungen</div><div class="settings-section-body">
    <p style="font-size:14px;color:var(--text-main);margin:0 0 10px;">Vertrag, Rechnungen, Support und Kündigung finden Sie im Kundenbereich auf praxura.de.</p>
    <a class="btn-ghost" href="${KUNDENBEREICH_URL}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;min-height:44px;text-decoration:none;">Kundenbereich öffnen</a>
    <p style="font-size:12px;color:var(--text-muted);margin:10px 0 0;">Der Zugang ist getrennt von Ihrer Anmeldung hier. Sie erhalten ihn von uns per E-Mail. Ohne Zugang erreichen Sie uns unter kontakt@praxura.de.</p>
  </div></div>`;
}

/**
 * Banner über dem Dashboard — nur für Inhaber:innen und nur, wenn die Lizenz Aufmerksamkeit braucht.
 * @param {any} ent
 * @param {{ istInhaber: boolean }} o
 * @returns {{ klasse: string, html: string } | null}
 */
export function lizenzBanner(ent, { istInhaber }) {
  const h = ent?.lizenz?.hinweis;
  if (!istInhaber || !h?.text) return null;
  return {
    klasse: `dash-banner ${h.stufe === 'rot' ? 'pastdue' : 'trial'}`,
    html: `<div class="dash-banner-content"><p style="margin:0;"><strong>Lizenz:</strong> ${esc(h.text)}</p></div>`,
  };
}

/** @param {{ status?: number, error?: string }|null} antwort */
export function aktualisierenMeldung(antwort, ok) {
  if (ok) return 'Lizenz aktualisiert.';
  return antwort?.error || 'Die Lizenz konnte nicht aktualisiert werden.';
}

/**
 * Einhängen: Ansicht in Einstellungen + Banner. Aufruf nach dem Laden der Entitlements.
 * @param {object} o
 * @param {boolean} o.istKutu
 * @param {() => any} o.getEnt
 * @param {() => boolean} o.istInhaber
 * @param {string} o.apiBase
 * @param {() => Promise<string|null>} o.getToken
 * @param {() => Promise<any>} o.neuLaden      lädt entitlements neu und liefert sie
 * @param {Document} [o.doc]
 * @param {typeof fetch} [o.fetchImpl]
 */
export function mountPaketAbo({ istKutu, getEnt, istInhaber, apiBase, getToken, neuLaden, doc = document, fetchImpl = fetch }) {
  if (!istKutu) return;
  const box = doc.getElementById('paketAboLizenz');
  const banner = doc.getElementById('lizenz-banner');

  const zeichne = () => {
    const ent = getEnt();
    const inhaber = istInhaber();
    if (box) {
      const html = paketAboHtml(paketAboModell(ent), { istInhaber: inhaber }) + kundenbereichHtml({ istInhaber: inhaber });
      box.innerHTML = html;
      box.hidden = !html;
      const knopf = /** @type {HTMLButtonElement|null} */ (box.querySelector('#lizenzAktualisierenBtn'));
      knopf?.addEventListener('click', () => aktualisieren(knopf));
      const vertretung = /** @type {HTMLButtonElement|null} */ (box.querySelector('#vertretungBtn'));
      vertretung?.addEventListener('click', () => freischalten(vertretung));
    }
    if (banner) {
      const b = lizenzBanner(ent, { istInhaber: inhaber });
      banner.hidden = !b;
      banner.className = b ? b.klasse : '';
      banner.innerHTML = b ? b.html : '';
    }
  };

  /** Zwei Klicks statt Dialog: die Freischaltung verbraucht eine von zwei je Jahr. */
  async function freischalten(/** @type {HTMLButtonElement} */ knopf) {
    if (knopf.dataset.sicher !== '1') {
      knopf.dataset.sicher = '1';
      knopf.textContent = 'Jetzt 14 Tage freischalten?';
      return;
    }
    knopf.disabled = true;
    try {
      const token = await getToken();
      const r = await fetchImpl(`${apiBase}/lizenz/vertretung`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const j = await r.json().catch(() => null);
      if (r.ok) await neuLaden();
      zeichne();
      const m = box?.querySelector('#vertretungMeldung');
      if (m) m.textContent = r.ok ? 'Vertretung freigeschaltet.' : (j?.error || 'Die Vertretung konnte nicht freigeschaltet werden.');
    } catch {
      const m = box?.querySelector('#vertretungMeldung');
      if (m) m.textContent = 'Keine Verbindung. Bitte erneut versuchen.';
      knopf.disabled = false;
    }
  }

  /** @param {HTMLButtonElement} knopf */
  async function aktualisieren(knopf) {
    const meldung = box?.querySelector('#lizenzAktualisierenMeldung');
    knopf.disabled = true;
    if (meldung) meldung.textContent = 'Wird geprüft …';
    try {
      const token = await getToken();
      const r = await fetchImpl(`${apiBase}/lizenz/aktualisieren`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const j = await r.json().catch(() => null);
      if (r.ok) await neuLaden();
      zeichne();
      const m2 = box?.querySelector('#lizenzAktualisierenMeldung');
      if (m2) m2.textContent = aktualisierenMeldung(j, r.ok);
    } catch {
      if (meldung) meldung.textContent = 'Der Lizenzdienst ist derzeit nicht erreichbar. Bitte später erneut versuchen.';
      knopf.disabled = false;
    }
  }

  zeichne();
}
