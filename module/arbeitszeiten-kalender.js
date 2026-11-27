/**
 * arbeitszeiten-kalender.js — 3-Spalten-Ansicht für Verfügbarkeit & Sondertage (#panel-hours).
 *
 * Aufbau (ohne Fotos, Montags-Start MO–SO, Light & Dark Mode):
 *   Links  : Kontext (Mitarbeiter-Monogramm & Name, aktive Tage / Wochenstunden, Legende)
 *   Mitte  : Monatskalender (#hoursMiniCal) mit Statuspunkten (Geöffnet, Geschlossen, Feiertag, Sondertermin)
 *   Rechts : Tagesdetails für den gewählten Tag + Sondertage-Liste & Formular
 */
'use strict';
import {
  MONATE_DE,
  WOCHENTAGE_KURZ_MO,
  monatsRaster,
  kurzTagKopf,
  monogramm,
} from './termin-picker-karte.js?v=20261127tpk1';

const WOCHENTAGE_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

/**
 * Berechnet die wöchentlichen Arbeitsstunden und aktiven Tage aus `working_hours`-Zeilen.
 * @param {Array<{ day_of_week: number, is_active?: boolean, start_time?: string, end_time?: string }>} whRows
 * @returns {{ aktiveTage: number, stunden: number, text: string }}
 */
export function wochenStundenZusammenfassung(whRows) {
  const aktiv = (whRows || []).filter(w => w.is_active);
  let minuten = 0;
  for (const w of aktiv) {
    if (w.start_time && w.end_time) {
      const [sh, sm] = String(w.start_time).split(':').map(Number);
      const [eh, em] = String(w.end_time).split(':').map(Number);
      if (Number.isFinite(sh) && Number.isFinite(eh)) {
        const diff = (eh * 60 + (em || 0)) - (sh * 60 + (sm || 0));
        if (diff > 0) minuten += diff;
      }
    }
  }
  const stunden = Math.round((minuten / 60) * 10) / 10;
  const text = aktiv.length
    ? `${aktiv.length} Arbeitstag${aktiv.length === 1 ? '' : 'e'}${stunden > 0 ? ` · ${String(stunden).replace('.', ',')} Std./Woche` : ''}`
    : 'Keine regulären Arbeitszeiten hinterlegt';
  return { aktiveTage: aktiv.length, stunden, text };
}

/**
 * Beschreibt den Status eines einzelnen Kalendertags für die rechte Detailspalte.
 * @param {string} dateStr 'YYYY-MM-DD'
 * @param {number} dow 0=So..6=Sa
 * @param {Array<{ day_of_week: number, is_active?: boolean, start_time?: string, end_time?: string }>} whRows
 * @param {{ type?: string, start_time?: string | null, end_time?: string | null, note?: string | null } | null | undefined} customDay
 * @returns {{ status: string, zeiten: string, hinweis: string }}
 */
export function tagesStatusBeschreibung(dateStr, dow, whRows, customDay) {
  if (customDay) {
    const zeit = customDay.start_time && customDay.end_time
      ? `${String(customDay.start_time).slice(0, 5)} – ${String(customDay.end_time).slice(0, 5)} Uhr`
      : 'Ganztägig';
    const label = customDay.type === 'holiday' ? 'Feiertag' : customDay.type === 'special' ? 'Sondertermin' : 'Geschlossen';
    return { status: label, zeiten: zeit, hinweis: customDay.note || '' };
  }
  const tag = (whRows || []).find(w => Number(w.day_of_week) === dow && w.is_active);
  if (tag) {
    const zeit = tag.start_time && tag.end_time
      ? `${String(tag.start_time).slice(0, 5)} – ${String(tag.end_time).slice(0, 5)} Uhr`
      : 'Geöffnet';
    return { status: 'Regulär geöffnet', zeiten: zeit, hinweis: WOCHENTAGE_LANG[dow] || dateStr };
  }
  return { status: 'Geschlossen', zeiten: 'Kein regulärer Arbeitstag', hinweis: WOCHENTAGE_LANG[dow] || dateStr };
}

/**
 * Rendert die 3-Spalten-Verfügbarkeitskarte in #panel-hours.
 * @param {{
 *   whRows: any[],
 *   customDays: any[],
 *   calDate: Date,
 *   empName: string,
 *   standortName?: string,
 * }} opts
 */
export function rendereArbeitszeitenKalender({ whRows, customDays, calDate, empName, standortName = '' }) {
  const openDays = new Set((whRows || []).filter(w => w.is_active).map(w => Number(w.day_of_week)));
  const year = calDate.getFullYear();
  const month = calDate.getMonth();
  const today = new Date();
  const todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  // Spalte 1: Kontext (ohne Fotos)
  const monoEl = document.getElementById('hoursCalInfoMonogram');
  const nameEl = document.getElementById('hoursCalInfoName');
  const sumEl = document.getElementById('hoursCalInfoSummary');
  const ortEl = document.getElementById('hoursCalInfoStandort');
  if (monoEl) monoEl.textContent = monogramm(empName || 'Praxis');
  if (nameEl) nameEl.textContent = empName || 'Mitarbeiter';
  if (sumEl) sumEl.textContent = wochenStundenZusammenfassung(whRows).text;
  if (ortEl) {
    ortEl.textContent = standortName ? `Standort: ${standortName}` : 'Zeitzone: Europe/Berlin';
  }

  // Spalte 2: Monatskalender (MO–SO)
  const titleEl = document.getElementById('hoursCalTitle');
  if (titleEl) {
    titleEl.innerHTML = `${MONATE_DE[month]} <span style="font-weight:400;color:var(--text-muted);">${year}</span>`;
  }

  const grid = document.getElementById('hoursMiniCal');
  if (!grid) return;
  grid.innerHTML = '';

  WOCHENTAGE_KURZ_MO.forEach(d => {
    const el = document.createElement('div');
    el.className = 'cal-weekday';
    el.textContent = d;
    grid.appendChild(el);
  });

  const sdDateEl = /** @type {HTMLInputElement | null} */ (document.getElementById('sdDate'));
  const aktuellesDatum = sdDateEl?.value || '';

  const aktualisiereTagesDetail = (dateStr, dow, custom) => {
    const headEl = document.getElementById('hoursSelectedDayHead');
    const detailEl = document.getElementById('hoursSelectedDayDetail');
    const kopf = kurzTagKopf(dateStr);
    if (headEl) headEl.textContent = kopf ? kopf.voll : dateStr;
    if (detailEl) {
      const info = tagesStatusBeschreibung(dateStr, dow, whRows, custom);
      detailEl.replaceChildren();
      const s = document.createElement('strong');
      s.textContent = `${info.status} · ${info.zeiten}`;
      detailEl.appendChild(s);
      if (info.hinweis) {
        const sub = document.createElement('div');
        sub.style.cssText = 'font-size:12px;color:var(--text-muted);margin-top:2px;';
        sub.textContent = info.hinweis;
        detailEl.appendChild(sub);
      }
    }
  };

  const zellen = monatsRaster(year, month);
  for (const z of zellen) {
    if (z.empty || !z.iso) {
      const empty = document.createElement('div');
      grid.appendChild(empty);
      continue;
    }
    const date = new Date(year, month, /** @type {number} */ (z.day));
    const dow = /** @type {number} */ (z.weekday);
    const isPast = date < todayMid;
    const isToday = z.day === today.getDate() && month === today.getMonth() && year === today.getFullYear();
    const dateStr = z.iso;
    const custom = (customDays || []).find(c => c.date === dateStr);

    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'cal-day'
      + (isPast ? ' past' : '')
      + (isToday ? ' today' : '')
      + (aktuellesDatum === dateStr ? ' selected' : '');
    cell.textContent = String(z.day);

    const dot = document.createElement('span');
    dot.className = 'dot ' + (custom ? custom.type : (openDays.has(dow) ? 'open' : 'closed'));
    cell.appendChild(dot);

    if (!isPast) {
      cell.addEventListener('click', () => {
        document.querySelectorAll('#hoursMiniCal .cal-day').forEach(el => el.classList.remove('selected'));
        cell.classList.add('selected');
        if (sdDateEl) sdDateEl.value = dateStr;
        aktualisiereTagesDetail(dateStr, dow, custom);
      });
    }
    if (aktuellesDatum === dateStr) {
      aktualisiereTagesDetail(dateStr, dow, custom);
    }
    grid.appendChild(cell);
  }
}
