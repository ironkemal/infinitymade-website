// @ts-check
/**
 * ergo-gruppe-abschluss.js — Scheibe E10: Gruppenbehandlung in der Ergotherapie (3 bis 6 Personen).
 *
 * Reine Prüfregeln (ohne DOM):
 *  - Gruppengröße 3–6 beim Anlegen (Hinweis < 3, Sperre > 6; nur Ergotherapie)
 *  - Fremdnamen-Prüfung (Nachname einer anderen Person in der Notiz → vor dem Speichern anhalten)
 *  - Eingabeprüfung vor dem Gruppenabschluss (Erschienen ja/nein ohne Vorauswahl, kein gleicher Volltext)
 *  - Hinweise V-55/D-32 (Einzel verordnet, Gruppe erbracht) und L-19 (Diagnostik als Einzelbehandlung vor Gruppen-VO)
 *
 * Oberfläche:
 *  - Abschlussfenster für eine Ergo-Gruppe über POST /api/booking/:id/gruppe-abschliessen
 *  - Fehlende Funktion auf alter Praxis-Box (404 / 503 UPDATE_NOETIG): Maske bleibt bedienbar, Hinweis in einem Satz.
 */

const EINZEL_SUFFIXE = new Set(['4102', '4122', '4103', '4123', '4104', '4124', '4105', '4125']);
const GRUPPE_SUFFIXE = new Set(['4209', '4229', '4210', '4230', '4211', '4231', '4212', '4232']);

/** @param {string} s */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

/**
 * Prüft die Gruppengröße beim Anlegen oder Bearbeiten eines Gruppentermins (L-15).
 * Nur Ergotherapie: unter 3 → Hinweis, über 6 → Sperre. Physio, Podologie und Logopädie bleiben unverändert.
 * @param {{ sektor?: string | null, anzahl?: number, kapazitaet?: number }} p
 * @returns {{ ok: boolean, sperre: string, hinweis: string }}
 */
export function pruefeErgoGruppengroesse({ sektor, anzahl = 0, kapazitaet = 0 }) {
  if (sektor !== 'ergotherapie') return { ok: true, sperre: '', hinweis: '' };
  if (anzahl > 6 || kapazitaet > 6) {
    return {
      ok: false,
      sperre: 'Ergotherapie-Gruppen dürfen höchstens 6 Personen umfassen (Vertrag § 125 Anlage 1).',
      hinweis: '',
    };
  }
  if (anzahl < 3) {
    return {
      ok: true,
      sperre: '',
      hinweis: 'Ergotherapie-Gruppe gilt für 3 bis 6 Personen. Bei weniger als 3 Anwesenden ist keine Gruppenabrechnung möglich.',
    };
  }
  return { ok: true, sperre: '', hinweis: '' };
}

/**
 * Extrahiert den Nachnamen aus „Vorname Nachname“ oder „Nachname, Vorname“.
 * @param {string} raw
 * @returns {string}
 */
export function nachnameAusName(raw) {
  const sauber = String(raw || '').split('·')[0].trim();
  if (!sauber) return '';
  if (sauber.includes(',')) return sauber.split(',')[0].trim();
  const teile = sauber.split(/\s+/);
  return teile.length >= 2 ? teile[teile.length - 1] : '';
}

/** @param {string} s */
function regEsc(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Prüft, ob in einer Teilnehmernotiz der Nachname einer anderen teilnehmenden Person steht.
 * Derselbe Nachname (z. B. Geschwister) löst keine Sperre aus.
 * @param {Array<{ booking_id: string, name?: string }>} teilnehmer
 * @param {Record<string, string>} notizenNachId
 * @returns {Array<{ bookingId: string, fremdname: string }>}
 */
export function pruefeFremdnamen(teilnehmer, notizenNachId) {
  const mitNachname = (teilnehmer || []).map((t) => ({
    id: String(t.booking_id),
    nachname: nachnameAusName(t.name || ''),
  }));
  /** @type {Array<{ bookingId: string, fremdname: string }>} */
  const treffer = [];
  for (const aktuell of mitNachname) {
    const text = String(notizenNachId?.[aktuell.id] || '').trim();
    if (!text) continue;
    const eigener = aktuell.nachname.toLowerCase();
    for (const ander of mitNachname) {
      if (ander.id === aktuell.id) continue;
      if (!ander.nachname || ander.nachname.length < 2) continue;
      if (ander.nachname.toLowerCase() === eigener) continue;
      const muster = new RegExp(`(?<![\\p{L}\\p{N}])${regEsc(ander.nachname)}(?![\\p{L}\\p{N}])`, 'iu');
      if (muster.test(text)) {
        treffer.push({ bookingId: aktuell.id, fremdname: ander.nachname });
        break;
      }
    }
  }
  return treffer;
}

/**
 * Verbindet „Was gemacht“ und individuelle „Wirkung“ zu einer Verlaufsnotiz.
 * @param {string} [was]
 * @param {string} [wirkung]
 * @returns {string}
 */
export function baueTeilnehmerNotiz(was = '', wirkung = '') {
  const w = String(was || '').trim();
  const r = String(wirkung || '').trim();
  if (w && r) return `Leistung: ${w}\nWirkung: ${r}`;
  if (w) return `Leistung: ${w}`;
  if (r) return `Wirkung: ${r}`;
  return '';
}

/**
 * Hinweis V-55 / D-32: Einzelbehandlung verordnet, aber als Gruppe erbracht.
 * @param {Array<{ erschienen?: boolean | null, positionCode?: string | null }>} teilnehmer
 * @returns {string}
 */
export function einzelVerordnetHinweis(teilnehmer) {
  const betroffen = (teilnehmer || []).some((t) => {
    if (t.erschienen === false) return false;
    const suffix = String(t.positionCode || '').trim().slice(1);
    return EINZEL_SUFFIXE.has(suffix);
  });
  if (!betroffen) return '';
  return 'Einzelbehandlung verordnet, als Gruppe erbracht (HeilM-RL § 16 Abs. 6): Zustimmung der Patientin oder des Patienten, Einvernehmen mit der Arztpraxis und ein Vermerk auf der Verordnung sind nötig.';
}

/**
 * Hinweis L-19: Bei Gruppen-VO geht eine Diagnostik als Einzelbehandlung voraus (1. Gruppentermin).
 * @param {Array<{ erschienen?: boolean | null, positionCode?: string | null, vorherErbracht?: number }>} teilnehmer
 * @returns {string}
 */
export function erstterminGruppeHinweis(teilnehmer) {
  const betroffen = (teilnehmer || []).some((t) => {
    if (t.erschienen === false) return false;
    const suffix = String(t.positionCode || '').trim().slice(1);
    return GRUPPE_SUFFIXE.has(suffix) && (t.vorherErbracht ?? 0) === 0;
  });
  if (!betroffen) return '';
  return 'Hinweis bei Gruppenverordnung: Vor der ersten Gruppeneinheit ist eine Diagnostik als Einzelbehandlung vorgesehen (sofern zuvor keine Einzelbehandlung stattfand).';
}

/**
 * Beginnt bei jemandem heute die Behandlung? Der Gruppenabschluss kann keine Analyse eintragen, sie ginge sonst still verloren.
 * Zuerst benutzt: oeffneErgoGruppenAbschluss().
 * @param {Array<{ name?: string, erschienen?: boolean | null, ohne_einheit?: boolean, vorherErbracht?: number }>} teilnehmer
 * @returns {string}
 */
export function analyseGruppeHinweis(teilnehmer) {
  const namen = (teilnehmer || []).filter((t) => t.erschienen !== false && !t.ohne_einheit && t.vorherErbracht === 0).map((t) => t.name || 'Teilnehmende Person');
  if (!namen.length) return '';
  return `Erster erbrachter Termin der Verordnung: ${namen.join(', ')}. Die Analyse des ergotherapeutischen Bedarfs lässt sich im Gruppenabschluss nicht eintragen und wird hier nicht abgerechnet.`;
}

/**
 * Prüft alle Teilnehmerangaben vor dem Aufruf von `gruppe_abschliessen`.
 * @param {Array<{ booking_id: string, name?: string, erschienen: boolean | null | undefined, was?: string, wirkung?: string, notiz?: string, grund?: string, ohne_einheit?: boolean }>} teilnehmer
 * @returns {{ ok: boolean, fehler: string, bookingId?: string, anwesend: number, payload: Array<any> }}
 */
export function pruefeGruppenAbschlussEingabe(teilnehmer) {
  if (!Array.isArray(teilnehmer) || !teilnehmer.length) {
    return { ok: false, fehler: 'Keine offenen Teilnehmenden zum Abschließen vorhanden.', anwesend: 0, payload: [] };
  }
  const offen = teilnehmer.find((t) => typeof t.erschienen !== 'boolean');
  if (offen) {
    return {
      ok: false,
      fehler: 'Bitte für jede Person „Erschienen: Ja“ oder „Nein“ wählen.',
      bookingId: offen.booking_id,
      anwesend: 0,
      payload: [],
    };
  }
  /** @type {Record<string, string>} */
  const notizenNachId = {};
  const payload = teilnehmer.map((t) => {
    const notiz = t.erschienen ? (t.notiz != null ? String(t.notiz).trim() : baueTeilnehmerNotiz(t.was, t.wirkung)) : '';
    if (t.erschienen && notiz) notizenNachId[t.booking_id] = notiz;
    return {
      booking_id: t.booking_id,
      erschienen: Boolean(t.erschienen),
      ...(t.erschienen
        ? { ...(notiz ? { notiz } : {}), ...(t.ohne_einheit ? { ohne_einheit: true } : {}) }
        : { ...(t.grund && String(t.grund).trim() ? { grund: String(t.grund).trim() } : {}) }),
    };
  });

  const anwesend = payload.filter((p) => p.erschienen).length;
  const texte = payload.filter((p) => p.erschienen && p.notiz).map((p) => p.notiz);
  if (texte.length > 1 && new Set(texte).size === 1) {
    return {
      ok: false,
      fehler: 'Alle Anwesenden haben denselben Verlaufstext. Bitte bei jeder Person die individuelle Wirkung ergänzen.',
      anwesend,
      payload,
    };
  }

  const fremd = pruefeFremdnamen(teilnehmer, notizenNachId);
  if (fremd.length) {
    const ziel = teilnehmer.find((t) => t.booking_id === fremd[0].bookingId);
    return {
      ok: false,
      fehler: `In der Notiz von ${ziel?.name || 'einer Person'} steht der Nachname einer anderen teilnehmenden Person (${fremd[0].fremdname}). Bitte vor dem Speichern entfernen.`,
      bookingId: fremd[0].bookingId,
      anwesend,
      payload,
    };
  }

  return { ok: true, fehler: '', anwesend, payload };
}

/**
 * Zeigt im Buchungsmodal (#bkGroupParticipantsSection) den Ergo-Größenhinweis (< 3 oder > 6) an.
 * Für andere Fachbereiche wird ein vorhandener Hinweis ausgeblendet.
 * @param {string | null | undefined} sektor
 * @param {number} anzahl
 * @param {number} kapazitaet
 */
export function zeigeErgoGruppenHinweis(sektor, anzahl, kapazitaet) {
  const sec = typeof document !== 'undefined' ? document.getElementById('bkGroupParticipantsSection') : null;
  if (!sec) return pruefeErgoGruppengroesse({ sektor, anzahl, kapazitaet });
  const r = pruefeErgoGruppengroesse({ sektor, anzahl, kapazitaet });
  let box = /** @type {HTMLElement | null} */ (sec.querySelector('[data-eg-groesse-hinweis]'));
  const text = r.sperre || r.hinweis;
  if (!text) { if (box) box.hidden = true; return r; }
  if (!box) {
    box = document.createElement('div');
    box.setAttribute('data-eg-groesse-hinweis', '1');
    box.style.cssText = 'margin-top:8px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-card);font-size:12px;line-height:1.45;';
    sec.appendChild(box);
  }
  box.style.color = r.sperre ? 'var(--danger)' : 'var(--text-main)';
  box.style.borderColor = r.sperre ? 'var(--danger)' : 'var(--border)';
  box.textContent = text;
  box.hidden = false;
  return r;
}

/**
 * Vollständiger Ablauf für „Gruppe abschließen“ aus Kalender, Kontextmenü, Schnellknopf, Tagesansicht oder Startseite.
 * @param {{ supabase: any, apiBase: string, showToast: (m: string, a?: string) => void, closePanel?: () => void, emit?: (ev: string, d?: any) => void }} ctx
 * @param {any} gruppe
 */
export async function schliesseErgoGruppeAb(ctx, gruppe) {
  const kinder = await ladeGruppenKinder(ctx.supabase, gruppe.id);
  if (!kinder.length) {
    ctx.showToast('In dieser Gruppe sind keine offenen Teilnehmenden zum Abschließen.', 'info');
    return null;
  }
  const erg = await oeffneErgoGruppenAbschluss(ctx, { gruppe, kinder });
  if (!erg) return null;
  gruppe.status = erg.anwesend > 0 ? 'completed' : 'no_show';
  ctx.showToast(erg.anwesend > 0
    ? `Gruppe abgeschlossen (${erg.anwesend} anwesend).`
    : 'Gruppe abgeschlossen (niemand erschienen).', 'success');
  ctx.emit?.('bookings:changed');
  if (Array.isArray(erg.verordnungen) && erg.verordnungen.length) ctx.emit?.('verordnungen:changed');
  ctx.closePanel?.();
  return erg;
}

/**
 * Lädt die offenen Kinder eines Gruppentermins samt verknüpfter Verordnung.

 * @param {any} supabase
 * @param {string} gruppeId
 */
export async function ladeGruppenKinder(supabase, gruppeId) {
  const { data, error } = await supabase
    .from('bookings')
    .select('id, customer_name, lead_id, status, start_time, prescription_sessions(id, status, prescription_id, prescriptions(id, heilmittel, heilmittel_position, therapie_bereich, status))')
    .eq('group_parent_id', gruppeId)
    .in('status', ['confirmed', 'pending'])
    .order('id', { ascending: true });
  if (error) throw error;
  const rxIds = [...new Set((data || []).flatMap((/** @type {any} */ k) => (k.prescription_sessions || []).filter((/** @type {any} */ s) => s.status !== 'cancelled').map((/** @type {any} */ s) => s.prescription_id)).filter(Boolean))];
  /** @type {Map<string, number>} */
  const erbracht = new Map();
  if (rxIds.length) {
    const { data: fertig, error: fehler } = await supabase.from('prescription_sessions').select('prescription_id').in('prescription_id', rxIds).eq('status', 'done').limit(1000);
    if (fehler) throw fehler;
    for (const s of fertig || []) erbracht.set(s.prescription_id, (erbracht.get(s.prescription_id) || 0) + 1);
  }
  return (data || []).map((/** @type {any} */ k) => {
    const sessions = Array.isArray(k.prescription_sessions) ? k.prescription_sessions.filter((/** @type {any} */ s) => s.status !== 'cancelled') : [];
    const rx = sessions[0]?.prescriptions || null;
    return {
      booking_id: k.id,
      name: k.customer_name || 'Teilnehmende Person',
      lead_id: k.lead_id || null,
      positionCode: rx?.heilmittel_position || '',
      heilmittel: rx?.heilmittel || '',
      ohne_einheit: sessions.length === 0,
      vorherErbracht: erbracht.get(sessions[0]?.prescription_id) || 0,
    };
  });
}

/**
 * Öffnet das Abschlussfenster für eine Ergotherapie-Gruppe.
 * @param {{ supabase: any, apiBase: string, showToast?: (msg: string, art?: string) => void }} ctx
 * @param {{ gruppe: any, kinder: Array<{ booking_id: string, name: string, positionCode?: string, heilmittel?: string, ohne_einheit?: boolean, vorherErbracht?: number }> }} daten
 * @returns {Promise<{ anwesend: number, verordnungen: string[], abgerechnet_abweichend?: number } | null>}
 */
export function oeffneErgoGruppenAbschluss(ctx, { gruppe, kinder }) {
  return new Promise((resolve) => {
    const vorher = document.getElementById('ergoGruppeAbschlussOverlay');
    if (vorher) vorher.remove();

    /** @type {Array<{ booking_id: string, name: string, positionCode?: string, heilmittel?: string, ohne_einheit?: boolean, vorherErbracht?: number, erschienen: boolean | null, was: string, wirkung: string, grund: string }>} */
    const zustand = (kinder || []).map((k) => ({
      ...k,
      erschienen: null, // bewusst ohne Vorauswahl
      was: '',
      wirkung: '',
      grund: '',
    }));

    const ov = document.createElement('div');
    ov.id = 'ergoGruppeAbschlussOverlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'ergoGruppeTitel');
    ov.style.cssText = 'position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:12px;overflow:auto;';

    const startDatum = gruppe?.start_time
      ? new Date(gruppe.start_time).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      : '';

    const dialog = document.createElement('div');
    dialog.style.cssText = 'background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:12px;width:min(680px,100%);max-height:90vh;overflow:auto;padding:18px;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;';
    dialog.innerHTML = `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;">
        <div>
          <h3 id="ergoGruppeTitel" style="margin:0;font-size:17px;color:var(--text-main);">Ergo-Gruppe abschließen</h3>
          <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${esc(gruppe?.services?.title || 'Gruppenbehandlung')}${startDatum ? ' · ' + esc(startDatum) : ''}</div>
        </div>
        <button type="button" data-eg-zu aria-label="Schließen" style="background:transparent;border:1px solid var(--border);color:var(--text-main);border-radius:8px;min-width:36px;min-height:36px;cursor:pointer;font-size:16px;">✕</button>
      </div>

      <div data-eg-hinweise style="display:flex;flex-direction:column;gap:6px;"></div>

      <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;">
        <label for="egAlleWas" style="font-size:12px;font-weight:600;color:var(--text-main);">Was wurde gemacht? (für alle Anwesenden übernehmbar)</label>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <input id="egAlleWas" type="text" placeholder="z. B. Feinmotorik-Übung mit Therapieknete" style="flex:1 1 220px;min-height:38px;padding:6px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);color:var(--text-main);font-size:13px;" />
          <button type="button" data-eg-uebernehmen class="btn-ghost" style="min-height:38px;padding:6px 12px;font-size:13px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);color:var(--text-main);cursor:pointer;">In alle übernehmen</button>
        </div>
      </div>

      <div data-eg-liste style="display:flex;flex-direction:column;gap:10px;">
        ${zustand.map((k, idx) => `
          <div data-eg-kind="${esc(k.booking_id)}" style="border:1px solid var(--border);border-radius:10px;padding:10px;background:var(--bg-card);display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div>
                <strong style="font-size:14px;color:var(--text-main);">${esc(k.name)}</strong>
                ${k.positionCode ? `<span style="margin-left:6px;font-size:12px;color:var(--text-muted);">${esc(k.positionCode)}</span>` : '<span style="margin-left:6px;font-size:12px;color:var(--text-muted);">ohne Einheit</span>'}
              </div>
              <div role="group" aria-label="Erschienen ${esc(k.name)}" style="display:flex;gap:6px;">
                <button type="button" data-eg-da="${idx}" data-wert="ja" aria-pressed="false" style="min-height:38px;padding:6px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg-card-solid);color:var(--text-main);font-size:13px;cursor:pointer;">Erschienen: Ja</button>
                <button type="button" data-eg-da="${idx}" data-wert="nein" aria-pressed="false" style="min-height:38px;padding:6px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg-card-solid);color:var(--text-main);font-size:13px;cursor:pointer;">Nein</button>
              </div>
            </div>
            <div data-eg-doku="${idx}" hidden style="display:flex;flex-direction:column;gap:6px;">
              <label style="font-size:12px;color:var(--text-muted);">Was gemacht
                <input type="text" data-eg-was="${idx}" style="width:100%;box-sizing:border-box;margin-top:2px;min-height:36px;padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);color:var(--text-main);font-size:13px;" />
              </label>
              <label style="font-size:12px;color:var(--text-muted);">Wirkung (individuell, ohne Namen anderer Personen)
                <textarea data-eg-wirkung="${idx}" rows="2" style="width:100%;box-sizing:border-box;margin-top:2px;padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);color:var(--text-main);font-size:13px;resize:vertical;"></textarea>
              </label>
            </div>
            <div data-eg-grund-wrap="${idx}" hidden>
              <label style="font-size:12px;color:var(--text-muted);">Grund für Nicht-Erscheinen (optional)
                <input type="text" data-eg-grund="${idx}" style="width:100%;box-sizing:border-box;margin-top:2px;min-height:36px;padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);color:var(--text-main);font-size:13px;" />
              </label>
            </div>
          </div>
        `).join('')}
      </div>

      <div data-eg-fehler role="alert" hidden style="padding:10px 12px;border-radius:8px;border:1px solid var(--danger);background:var(--bg-card);color:var(--danger);font-size:13px;line-height:1.45;"></div>

      <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;padding-top:4px;">
        <button type="button" data-eg-abbrechen style="min-height:40px;padding:8px 14px;border-radius:8px;border:1px solid var(--border);background:var(--bg-card-solid);color:var(--text-main);font-size:13px;cursor:pointer;">Abbrechen</button>
        <button type="button" data-eg-speichern style="min-height:40px;padding:8px 16px;border-radius:8px;border:1px solid var(--accent);background:var(--accent);color:var(--text-on-accent, #ffffff);font-size:13px;font-weight:600;cursor:pointer;">Gruppe abschließen</button>
      </div>
    `;
    ov.appendChild(dialog);
    document.body.appendChild(ov);

    const fehlerEl = /** @type {HTMLElement} */ (dialog.querySelector('[data-eg-fehler]'));
    const hinweiseEl = /** @type {HTMLElement} */ (dialog.querySelector('[data-eg-hinweise]'));
    const speichernBtn = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-eg-speichern]'));

    /** @param {string} msg @param {string} [bookingId] */
    const zeigeFehler = (msg, bookingId) => {
      dialog.querySelectorAll('[data-eg-kind]').forEach((el) => {
        /** @type {HTMLElement} */ (el).style.borderColor = 'var(--border)';
      });
      if (bookingId) {
        const ziel = /** @type {HTMLElement | null} */ (dialog.querySelector(`[data-eg-kind="${bookingId}"]`));
        if (ziel) ziel.style.borderColor = 'var(--danger)';
      }
      fehlerEl.textContent = msg;
      fehlerEl.hidden = !msg;
    };

    const zeichneHinweise = () => {
      const meldungen = [];
      const v55 = einzelVerordnetHinweis(zustand);
      if (v55) meldungen.push(v55);
      const l19 = erstterminGruppeHinweis(zustand);
      if (l19) meldungen.push(l19);
      const analyse = analyseGruppeHinweis(zustand);
      if (analyse) meldungen.push(analyse);
      const anwesend = zustand.filter((z) => z.erschienen === true).length;
      const alleGewaehlt = zustand.every((z) => typeof z.erschienen === 'boolean');
      if (alleGewaehlt && anwesend === 2) {
        meldungen.push('Bei 2 Anwesenden liegt eine Parallelbehandlung vor (noch nicht freigeschaltet). Abrechnung als Gruppe ist erst ab 3 Anwesenden möglich.');
      } else if (alleGewaehlt && anwesend === 1) {
        meldungen.push('Bei 1 Anwesendem: Abrechnung als Einzelposition nur mit Begründung auf der Verordnung und Information an die Arztpraxis (HeilM-RL § 16 Abs. 6).');
      } else if (anwesend > 6) {
        meldungen.push('Mehr als 6 Anwesende sind als Ergotherapie-Gruppe nicht abrechenbar.');
      }
      hinweiseEl.innerHTML = meldungen.map((m) =>
        `<div data-eg-hinweis style="padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-card);color:var(--text-main);font-size:12px;line-height:1.45;">${esc(m)}</div>`,
      ).join('');
    };
    zeichneHinweise();

    dialog.querySelectorAll('[data-eg-da]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(/** @type {HTMLElement} */ (btn).dataset.egDa);
        const ja = /** @type {HTMLElement} */ (btn).dataset.wert === 'ja';
        zustand[idx].erschienen = ja;
        const karte = /** @type {HTMLElement} */ (dialog.querySelector(`[data-eg-kind="${zustand[idx].booking_id}"]`));
        karte.querySelectorAll('[data-eg-da]').forEach((b) => {
          const aktiv = (/** @type {HTMLElement} */ (b).dataset.wert === 'ja') === ja;
          b.setAttribute('aria-pressed', aktiv ? 'true' : 'false');
          /** @type {HTMLElement} */ (b).style.background = aktiv ? 'var(--accent)' : 'var(--bg-card-solid)';
          /** @type {HTMLElement} */ (b).style.color = aktiv ? 'var(--text-on-accent, #ffffff)' : 'var(--text-main)';
          /** @type {HTMLElement} */ (b).style.borderColor = aktiv ? 'var(--accent)' : 'var(--border)';
        });
        const doku = /** @type {HTMLElement | null} */ (dialog.querySelector(`[data-eg-doku="${idx}"]`));
        const grund = /** @type {HTMLElement | null} */ (dialog.querySelector(`[data-eg-grund-wrap="${idx}"]`));
        if (doku) doku.hidden = !ja;
        if (grund) grund.hidden = ja;
        zeigeFehler('');
        zeichneHinweise();
      });
    });

    dialog.querySelectorAll('[data-eg-was]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(/** @type {HTMLElement} */ (inp).dataset.egWas);
        zustand[idx].was = /** @type {HTMLInputElement} */ (inp).value;
      });
    });
    dialog.querySelectorAll('[data-eg-wirkung]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(/** @type {HTMLElement} */ (inp).dataset.egWirkung);
        zustand[idx].wirkung = /** @type {HTMLTextAreaElement} */ (inp).value;
      });
    });
    dialog.querySelectorAll('[data-eg-grund]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(/** @type {HTMLElement} */ (inp).dataset.egGrund);
        zustand[idx].grund = /** @type {HTMLInputElement} */ (inp).value;
      });
    });

    dialog.querySelector('[data-eg-uebernehmen]')?.addEventListener('click', () => {
      const text = /** @type {HTMLInputElement | null} */ (dialog.querySelector('#egAlleWas'))?.value.trim() || '';
      if (!text) return;
      zustand.forEach((z, idx) => {
        if (z.erschienen === false) return;
        z.was = text;
        const feld = /** @type {HTMLInputElement | null} */ (dialog.querySelector(`[data-eg-was="${idx}"]`));
        if (feld) feld.value = text;
      });
    });

    const schliesse = (/** @type {any} */ erg) => {
      document.removeEventListener('keydown', onEsc);
      ov.remove();
      resolve(erg);
    };
    const onEsc = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape') schliesse(null); };
    document.addEventListener('keydown', onEsc);
    dialog.querySelector('[data-eg-zu]')?.addEventListener('click', () => schliesse(null));
    dialog.querySelector('[data-eg-abbrechen]')?.addEventListener('click', () => schliesse(null));

    let speichert = false;
    speichernBtn.addEventListener('click', async () => {
      if (speichert) return;
      const pruef = pruefeGruppenAbschlussEingabe(zustand);
      if (!pruef.ok) { zeigeFehler(pruef.fehler, pruef.bookingId); return; }
      speichert = true;
      speichernBtn.disabled = true;
      zeigeFehler('');
      try {
        const { data: { session } } = await ctx.supabase.auth.getSession();
        if (!session?.access_token) { zeigeFehler('Bitte erneut anmelden.'); return; }
        const res = await fetch(`${ctx.apiBase}/booking/${encodeURIComponent(gruppe.id)}/gruppe-abschliessen`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ startzeit: gruppe.start_time, teilnehmer: pruef.payload }),
        });
        const body = await res.json().catch(() => null);
        if (res.status === 404 || body?.code === 'UPDATE_NOETIG') {
          zeigeFehler('Für den Gruppenabschluss ist zuerst das Praxis-Update nötig.');
          return;
        }
        if (!res.ok || !body || typeof body.anwesend !== 'number') {
          zeigeFehler(body?.error || 'Der Gruppenabschluss konnte nicht bestätigt werden. Bitte erneut versuchen.', body?.detail);
          return;
        }
        schliesse(body);
      } catch {
        zeigeFehler('Der Gruppenabschluss konnte nicht bestätigt werden. Ihre Eingaben bleiben erhalten.');
      } finally {
        speichert = false;
        speichernBtn.disabled = false;
      }
    });
  });
}
