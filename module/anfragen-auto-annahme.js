/**
 * anfragen-auto-annahme.js — Schalter „Automatisch akzeptieren“ im Panel Termin-Anfragen.
 *
 * Befund A4 (01.12.2026): Im Standard-Design war der Schalter unsichtbar (`.slider` statt
 * `.toggle-slider`), die Kostenträger-Auswahl immer sichtbar (`.hidden` gibt es dort nicht),
 * Speicherfehler blieben stumm und der Untertitel versprach „sofort bestätigt“, auch wenn
 * keine Zahlungsart gewählt war (dann nimmt der Server nichts automatisch an).
 * Aus dashboard.js hierher gezogen (Kuşatma), Verhalten beim Speichern unverändert:
 * Einschalten übernimmt nur die angehakten Arten, nichts wird von selbst angehakt.
 *
 * GKV und BG sind hier nicht wählbar UND der Server filtert sie (server.js, booking-request/create).
 */

export const AUTO_ARTEN = Object.freeze({ selbstzahler: 'Selbstzahler', pkv: 'Privatpatienten (PKV)' });

/** Rein: gespeicherter Zustand -> Anzeige.
 * @param {boolean} an
 * @param {string[]} arten
 */
export function autoAnnahmeAnzeige(an, arten) {
  const gueltig = (arten || []).filter((a) => Object.hasOwn(AUTO_ARTEN, a));
  if (!an) return { text: 'Aus – jede Anfrage wird manuell bestätigt', auswahlSichtbar: false, arten: gueltig };
  if (!gueltig.length) {
    return { text: 'An, aber keine Zahlungsart gewählt – Anfragen werden weiter manuell bestätigt', auswahlSichtbar: true, arten: gueltig };
  }
  const namen = gueltig.map((a) => AUTO_ARTEN[/** @type {keyof typeof AUTO_ARTEN} */ (a)]).join(' und ');
  return { text: `An für ${namen} – GKV und BG werden immer manuell bestätigt`, auswahlSichtbar: true, arten: gueltig };
}

/**
 * @param {{ supabase: any, ownerId: string | null | undefined, showToast: (text: string, typ?: string) => void, doc?: Document }} deps
 */
export function mountAutoAnnahme({ supabase, ownerId, showToast, doc = document }) {
  const schalter = /** @type {HTMLInputElement | null} */ (doc.getElementById('autoAcceptToggle'));
  const auswahl = doc.getElementById('autoAcceptTypes');
  const status = doc.getElementById('autoAcceptStatus');
  if (!schalter || !auswahl || !ownerId) return;
  const kaestchen = () => /** @type {HTMLInputElement[]} */ ([...auswahl.querySelectorAll('input[type="checkbox"]')]);
  const gewaehlt = () => kaestchen().filter((cb) => cb.checked).map((cb) => cb.value);

  const zeige = () => {
    const a = autoAnnahmeAnzeige(schalter.checked, gewaehlt());
    auswahl.hidden = !a.auswahlSichtbar;
    if (status) status.textContent = a.text;
  };
  /** @param {Record<string, unknown>} patch */
  const speichere = async (patch) => {
    const { error } = await supabase.from('profiles').update(patch).eq('id', ownerId);
    if (error) throw error;
  };

  schalter.disabled = true;
  if (status) status.textContent = 'Wird geladen …';
  supabase.from('profiles').select('booking_auto_approve, booking_auto_approve_types').eq('id', ownerId).maybeSingle()
    .then((/** @type {{ data: any, error: any }} */ { data, error }) => {
      if (error) throw error;
      const a = autoAnnahmeAnzeige(!!data?.booking_auto_approve, data?.booking_auto_approve_types || []);
      schalter.checked = !!data?.booking_auto_approve;
      kaestchen().forEach((cb) => { cb.checked = a.arten.includes(cb.value); });
      schalter.disabled = false;
      zeige();
    })
    .catch(() => { if (status) status.textContent = 'Einstellung konnte nicht geladen werden. Bitte Seite neu laden.'; });

  schalter.addEventListener('change', async () => {
    const an = schalter.checked;
    try {
      await speichere({ booking_auto_approve: an, booking_auto_approve_types: an ? gewaehlt() : [] });
      zeige();
      showToast(an ? 'Automatisches Akzeptieren eingeschaltet' : 'Automatisches Akzeptieren ausgeschaltet', 'info');
    } catch {
      schalter.checked = !an;
      zeige();
      showToast('Einstellung konnte nicht gespeichert werden.', 'error');
    }
  });

  kaestchen().forEach((cb) => cb.addEventListener('change', async () => {
    if (!schalter.checked) return;
    try { await speichere({ booking_auto_approve_types: gewaehlt() }); zeige(); }
    catch { cb.checked = !cb.checked; zeige(); showToast('Einstellung konnte nicht gespeichert werden.', 'error'); }
  }));
}
