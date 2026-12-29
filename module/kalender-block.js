/**
 * kalender-block.js — der Inhalt eines Terminblocks in der Tagesansicht.
 *
 * Warum es das gibt
 * ─────────────────
 * Bis 20.10.2026 stand dieser Inhalt als `renderBookingSlotInner` in
 * dashboard.js. Mit dem freigegebenen Kalender-Entwurf (Kemal, 20.10.2026)
 * änderte sich, WAS ein Block zeigt — und dashboard.js darf nicht wachsen.
 * Also zog die Funktion um (Kuşatma: wer sie anfasst, nimmt sie mit).
 *
 * Was ein Block jetzt zeigt
 * ─────────────────────────
 *   Zeile 1 — Patient (fett) · Leistung
 *   Zeile 2 — 08:00–08:35 · davon 20 Min am Patienten · DG       (3/6)
 *   Symbole — Hausbesuch, Dringend, Blanko, LHB, Notiz (rechts oben)
 *
 * „davon X Min am Patienten" kommt aus der Regelleistungszeit-Entscheidung
 * (Podoloji/PRODUKT-ENTSCHEIDUNGEN.md, 16.08.2026): der Termin blockiert die
 * Regelleistungszeit (35/50 Min), die reine Therapiezeit (20/35) steht nur als
 * Etikett daneben. Die Zahl kommt aus dem Leistungskatalog
 * (`GKV_LEISTUNGSKATALOG` in dashboard.js, Feld `therapiezeit`), der als
 * Parameter hereinkommt — wie bei renderGkvKatalog in leistungen-liste.js.
 * Keine zweite Kopie der Minuten hier.
 *
 * Abhängigkeiten aus dashboard.js (ICON, escapeHtml, katalog) kommen als
 * Parameter — so bleibt das Modul ohne DOM und ohne dashboard.js prüfbar.
 */

import { terminZeitLabel } from './kalender-raster.js?v=20261021p';
import { parseNameMitGeburt } from './termin-patient-bezug.js?v=20261228rv1';
import { istInternerBlocker, blockerTitel } from './kalender-blocker-regel.js?v=20261228bi1';
import { ermittleSitzungKuerzel } from './heilmittel-kuerzel.js?v=20261230of5';
import { zaehlerMenge } from './sitzung-abgleich.js?v=20261230of5';
import { sitzungVonMenge } from './sitzung-nummer.js?v=20261228m3';

/** „Vorname Nachname" → „Nachname, Vorname". Schon mit Komma oder ein Wort: unverändert. */
export function anzeigeName(raw) {
  const s = String(raw || '').trim();
  if (!s || s.includes(',')) return s;
  const teile = s.split(/\s+/);
  if (teile.length < 2) return s;
  return teile[teile.length - 1] + ', ' + teile.slice(0, -1).join(' ');
}

/** Etikett „davon X Min am Patienten" — leer, wenn der Katalog für den Code keine Therapiezeit kennt. */
export function therapiezeitEtikett(code, katalog = []) {
  const c = String(code || '').trim();
  const min = c ? katalog.find((k) => k.code === c)?.therapiezeit : null;
  return min ? `davon ${min} Min am Patienten` : '';
}

/**
 * Ein-Tipp-Aktionsknopf für normale, nicht abgesagte Termine im Kalender.
 * Gruppentermine, interne Einträge und Absagen öffnen weiter direkt das Panel / bleiben unangetastet.
 *
 * @param {object} b
 * @returns {string}
 */
export function statusTriggerHtml(b, opts = {}) {
  if (!b || b.status === 'cancelled' || istInternerBlocker(b)) return '';
  if (b.is_group && opts?.sektor !== 'ergotherapie') return '';
  return '<button type="button" class="kb-status-trigger" data-cal-status-btn aria-haspopup="menu" aria-expanded="false" aria-label="Terminstatus und Aktionen" title="Status &amp; Aktionen">⋮</button>';
}

/**
 * HTML für einen Terminblock.
 *
 * @param {object} b             Termin (bookings-Zeile mit services, prescription_sessions)
 * @param {object[]} kinder      Teilnehmer bei Gruppenterminen
 * @param {object} deps
 * @param {object} deps.ICON
 * @param {function} deps.escapeHtml
 * @param {object[]} [deps.katalog]  Leistungskatalog des Sektors (für die Therapiezeit)
 * @param {boolean} [deps.kalender]  Kompakte Beschriftung im Terminkalender
 */
export function blockInhalt(b, kinder = [], { ICON = {}, escapeHtml, katalog = [], kalender = false, sektor = null }) {
  const esc = escapeHtml;
  const sess = (b.prescription_sessions && b.prescription_sessions[0]) || null;
  const rx = sess?.prescriptions || null;

  const symbole = [
    b.hausbesuch ? `<span title="Hausbesuch" style="width:13px;height:13px;display:inline-flex;">${ICON.car || ''}</span>` : '',
    rx?.is_dringend ? `<span title="Dringend" style="color:#B4532A;width:13px;height:13px;display:inline-flex;">${ICON.warning || ''}</span>` : '',
    rx?.is_blanko ? '<span title="Blankoverordnung" style="font-size:9px;border:1px solid currentColor;padding:0 3px;border-radius:3px;">BL</span>' : '',
    rx?.is_lhb_bvb ? '<span title="LHB/BVB" style="font-size:9px;border:1px solid currentColor;padding:0 3px;border-radius:3px;">LHB</span>' : '',
    b.notes ? `<span title="Notiz" style="opacity:0.85;width:13px;height:13px;display:inline-flex;">${ICON.info || ''}</span>` : '',
  ].filter(Boolean).join(' ');
  const symbolLeiste = symbole
    ? `<span class="bk-icon-strip" style="position:absolute;top:4px;right:6px;display:flex;gap:3px;font-size:11px;line-height:1;pointer-events:none;">${symbole}</span>`
    : '';
  const trigger = kalender ? statusTriggerHtml(b, { sektor }) : '';
  const rechtsLeiste = kalender
    ? ((symbole || trigger)
      ? `<span class="kb-rechts-leiste">${symbole ? `<span class="bk-icon-strip" style="display:flex;gap:3px;font-size:11px;line-height:1;pointer-events:none;">${symbole}</span>` : ''}${trigger}</span>`
      : '')
    : symbolLeiste;

  const leistung = b.services?.title || '';
  const statusWort = { no_show: 'Nicht erschienen', pending: 'Reserviert' }[b.status];
  const status = kalender && statusWort ? `<span class="kb-status">${statusWort}</span>` : '';
  const zeit = terminZeitLabel(status ? { start_time: b.start_time } : b);

  // Interner Eintrag: Titel unverändert (kein „Nachname, Vorname“) und als Wort gekennzeichnet, nicht nur per Farbe.
  if (istInternerBlocker(b)) {
    const min = (new Date(b.end_time) - new Date(b.start_time)) / 60000;
    return `<span class="kb-inhalt kb-inhalt--intern">
      <span class="dv-booking-name kb-zeile1">${min <= 20 && !kalender ? zeit : ''}<span class="kb-name">${esc(blockerTitel(b))}</span><span class="kb-intern">Intern</span></span>
      <span class="dv-booking-subtitle kb-zeile2">${zeit}</span>
      ${symbolLeiste}
    </span>`;
  }

  if (b.is_group) {
    const anzahl = kinder.length;
    const plaetze = b.group_capacity || 5;
    const namen = kinder.map((k) => (k.customer_name || 'Teilnehmer').split(',')[0].trim()).join(', ');
    return `<span class="kb-inhalt">
      <span class="dv-booking-name kb-zeile1">
        <span class="kb-name">${esc(leistung || 'Gruppe')}</span>
        <span class="kb-plaetze">${anzahl}/${plaetze}</span>
      </span>
      <span class="dv-booking-subtitle kb-zeile2">${zeit}${status}<span class="kb-rest">${namen ? esc(namen) : 'Freier Gruppenslot'}</span></span>
      ${rechtsLeiste}
    </span>`;
  }

  const name = anzeigeName(parseNameMitGeburt(b.customer_name).name || leistung || 'Termin');
  const leistungKurz = kalender ? ermittleSitzungKuerzel(sess, rx, b.services?.code) || leistung : leistung;
  const leistungHtml = leistungKurz && leistungKurz !== name
    ? `<span class="kb-leistung" title="${esc(leistung || leistungKurz)}">${kalender ? '' : ' · '}${esc(leistungKurz)}</span>`
    : '';
  const dg = rx?.diagnosegruppe || '';
  const zaehler = (sess?.session_number && rx?.anzahl_einheiten) ? sitzungVonMenge(sess.session_number, zaehlerMenge(rx) ?? rx.anzahl_einheiten) : '';
  const bereit = rx?.abrechnung_status === 'bereit' && !rx.extern_abgerechnet_am ? '<span class="kb-bereit" title="Abrechnungsbereit">●</span>' : '';
  const rest = [therapiezeitEtikett(b.services?.code, katalog), dg].filter(Boolean).map(esc).join(' · ');
  const nichtDa = b.status === 'no_show' ? ' kb-nicht-erschienen' : '';
  // Kurze Termine (≤ 20 Min) zeigen nur Zeile 1 (.dv-booking-block--compact
  // blendet den Untertitel aus) — die Uhrzeit muss dann dort stehen, sonst ist
  // sie weg (Grund in kalender-raster.js bei terminZeitLabel).
  const dauer = (new Date(b.end_time) - new Date(b.start_time)) / 60000;
  const kurz = Number.isFinite(dauer) && dauer <= 20;

  return `<span class="kb-inhalt${nichtDa}">
    <span class="dv-booking-name kb-zeile1">
      ${kurz && !kalender ? zeit : ''}<span class="kb-name">${esc(name)}</span>${leistungHtml}${bereit}
    </span>
    <span class="dv-booking-subtitle kb-zeile2">
      ${zeit}${status}${rest ? `<span class="kb-rest">· ${rest}</span>` : ''}${zaehler ? `<span class="kb-zaehler">${esc(zaehler)}</span>` : ''}
    </span>
    ${rechtsLeiste}
  </span>`;
}
