/**
 * doku-offen.js — Darstellung für „Dokumentation offen“ (Logopädie, S9b Teil A).
 *
 * Eine Datenquelle (`ladeOffeneDoku` in module/behandlungsdoku-daten.js), genutzt an drei Stellen:
 *   1. Überblick (altes Design)
 *   2. Startseite (neues Design, auch für Mitarbeitende mit Recht „Notizen“ — nur eigene Termine)
 *   3. Abrechnungsauswahl (`dokuOffenAbrechnungHinweis`: immer `warn`, nie `stop`)
 *
 * Ohne Emojis, nur CSS-Variablen, alle Werte maskiert.
 */
'use strict';

import { DOKU_OFFEN_TAGE } from './behandlungsdoku-daten.js?v=20261230of5';
import { escapeHtml } from './sondertag.js?v=20261228bi1';   // leicht: die Startseite soll keine Akte-Module nachladen

/** @param {number} [tage] */
export const dokuOffenZeitraumText = (tage = DOKU_OFFEN_TAGE) => `letzte ${tage} Tage`;

/** Zeilen, die ohne Aufklappen sichtbar sind. */
const SICHTBAR = 25;

/**
 * Karte / Liste für Überblick und Startseite. „Wird geprüft“ und Ladefehler sehen nur Praxen, die Logopädie anbieten können
 * (oder schon Lücken gezeigt bekamen): Eine reine Physio- oder Ergo-Praxis hat nichts zu prüfen und sieht nichts Neues.
 * @param {{ verfuegbar?: boolean, fehler?: boolean, laden?: boolean, bekannt?: boolean, eintraege?: any[], tage?: number, bereiche?: string[] } | null | undefined} zustand
 * @param {{ kontext?: 'neu'|'alt', nurEigene?: boolean, sektor?: string, esc?: (s: any) => string }} [opts]
 */
export function dokuOffenKarteHtml(zustand, { kontext = 'neu', nurEigene = false, sektor = 'logopaedie', esc = escapeHtml } = {}) {
  if (!zustand || zustand.verfuegbar === false) return '';
  const eintraege = Array.isArray(zustand.eintraege) ? zustand.eintraege : [];
  const ergoAktiv = Array.isArray(zustand.bereiche) && zustand.bereiche.includes('ergo');
  const aktiveSektoren = ergoAktiv ? ['logopaedie', 'ergotherapie'] : ['logopaedie'];
  const meldet = [...aktiveSektoren, 'praxis'].includes(sektor) || eintraege.length > 0 || !!zustand.bekannt;
  if (zustand.laden && !eintraege.length) {
    if (!aktiveSektoren.includes(sektor)) return '';
    return kontext === 'neu'
      ? '<section class="px-karte px-k-doku-offen" aria-label="Dokumentation offen"><div class="px-karte-kopf"><div><h2>Dokumentation offen</h2></div></div><div class="px-karte-zustand"><p>Dokumentation wird geprüft …</p></div></section>'
      : '<div class="doku-offen-box"><p class="doku-meta">Dokumentation wird geprüft …</p></div>';
  }
  if (zustand.fehler) {
    if (!meldet) return '';
    const fehlerInhalt = '<p class="doku-offen-fehler">Dokumentation offen konnte nicht geprüft werden.</p><button type="button" class="btn-ghost btn-sm doku-offen-btn" data-doku-offen-neu>Erneut prüfen</button>';
    return kontext === 'neu'
      ? `<section class="px-karte px-k-doku-offen" aria-label="Dokumentation offen"><div class="px-karte-kopf"><div><h2>Dokumentation offen</h2></div></div><div class="px-karte-zustand">${fehlerInhalt}</div></section>`
      : `<div class="doku-offen-box">${fehlerInhalt}</div>`;
  }
  if (!eintraege.length) return '';

  const tage = Number(zustand.tage) > 0 ? Number(zustand.tage) : DOKU_OFFEN_TAGE;
  const untertitel = `${dokuOffenZeitraumText(tage)}${nurEigene ? ' · nur Ihre Termine' : ''}`;
  const alleZeilen = eintraege.map((e) => {
    const nameHtml = e.leadId
      ? `<button type="button" class="doku-offen-btn doku-offen-name" data-doku-offen-lead="${esc(e.leadId)}">${esc(e.patientName)}</button>`
      : `<span class="doku-offen-name">${esc(e.patientName)}</span>`;
    const meta = [e.datumDe, e.heilmittel, e.abgerechnet ? 'abgerechnet' : ''].filter(Boolean).map(esc).join(' · ');
    return `<li class="doku-offen-zeile"><span class="doku-offen-haupt">${nameHtml}<span class="doku-meta">${meta}</span></span>${e.leadId ? `<button type="button" class="btn-ghost btn-sm doku-offen-btn" data-doku-offen-lead="${esc(e.leadId)}">Akte</button>` : ''}</li>`;
  });
  const zeilen = alleZeilen.slice(0, SICHTBAR).join('');
  const rest = alleZeilen.length > SICHTBAR
    ? `<details class="doku-offen-rest"><summary>Weitere ${alleZeilen.length - SICHTBAR} anzeigen</summary><ul class="doku-offen-liste">${alleZeilen.slice(SICHTBAR).join('')}</ul></details>` : '';

  if (kontext === 'alt') {
    return `<div class="doku-offen-box" aria-label="Dokumentation offen">
      <div class="doku-offen-kopf"><strong>Dokumentation offen (${eintraege.length})</strong><span class="doku-meta">${esc(untertitel)}</span></div>
      <ul class="doku-offen-liste">${zeilen}</ul>${rest}
    </div>`;
  }
  return `<section class="px-karte px-k-doku-offen" aria-label="Dokumentation offen">
    <div class="px-karte-kopf"><div><h2>Dokumentation offen (${eintraege.length})</h2><p>${esc(untertitel)}</p></div></div>
    <ul class="doku-offen-liste px-doku-offen-liste">${zeilen}</ul>${rest}
  </section>`;
}

/**
 * Hinweis für eine Zeile in `module/abrechnung-auswahl.js`.
 * Immer `art: 'warn'` (nie `stop` — kein Halt der Abrechnung).
 * @param {{ verfuegbar?: boolean, fehler?: boolean, eintraege?: any[] } | null | undefined} offenZustand
 * @param {string} rxId
 * @returns {{ art: 'warn', text: string } | null}
 */
export function dokuOffenAbrechnungHinweis(offenZustand, rxId) {
  if (!offenZustand || offenZustand.verfuegbar === false) return null;
  if (offenZustand.fehler) {
    return { art: 'warn', text: 'Dokumentationsstand konnte nicht geprüft werden — Abrechnen bleibt möglich.' };
  }
  const treffer = (offenZustand.eintraege || []).filter((e) => e.prescriptionId === rxId);
  if (!treffer.length) return null;
  const daten = [...new Set(treffer.map((e) => e.datumDe).filter(Boolean))];
  const datenText = daten.slice(0, 4).join(', ') + (daten.length > 4 ? ', …' : '');
  return {
    art: 'warn',
    text: `Dokumentation offen: ${treffer.length === 1 ? '1 erbrachte Einheit' : `${treffer.length} erbrachte Einheiten`} ohne Behandlungseintrag${datenText ? ` (${datenText})` : ''} — Abrechnen bleibt möglich.`,
  };
}
