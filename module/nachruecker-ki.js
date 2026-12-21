/**
 * nachruecker-ki.js — KI-Entwurf für die Nachricht an einen Nachrücker von der Warteliste.
 *
 * Reine Bausteine (Termin-Label, Auftrag, Mailto). Der Knopf selbst (ergaenzeNachrueckerKi) steht in
 * anfrage-nachricht.js neben dem übrigen KI-Entwurfsweg. Der Entwurf nennt ausschließlich den frei gewordenen Termin (aus dem
 * Kalender, nicht von der KI erfunden) und erscheint zur Prüfung. Gesendet wird nichts von hier:
 * Die Praxis übernimmt den Text per Mailprogramm oder Zwischenablage.
 */
'use strict';

import { baueMailVorschau } from './ki-text.js?v=20261206k1';
import { formatTerminLabel } from './anfrage-slots.js?v=20261222ga5';

const WOCHENTAGE_KURZ = /^(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag), \d{2}\.\d{2}\., (?:[01]\d|2[0-3]):[0-5]\d Uhr$/;

/**
 * „Dienstag, 08.12., 09:30 Uhr" aus dem Start des frei gewordenen Termins (Europe/Berlin).
 * @param {string | null | undefined} startIso
 * @returns {string | null} null, wenn kein gültiger Zeitpunkt vorliegt
 */
export function slotLabelAus(startIso) {
  const d = startIso ? new Date(startIso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  const teile = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map(t => [t.type, t.value]));
  const label = formatTerminLabel(`${teile.year}-${teile.month}-${teile.day}`, `${teile.hour}:${teile.minute}`);
  return WOCHENTAGE_KURZ.test(label) ? label : null;
}

/** Auftrag an die KI (rein, testbar). Nur Fließtext, Anrede und Gruß setzt die Praxis. */
export function baueNachrueckerAnweisung({ slotLabel }) {
  return `Der Patient steht auf der Warteliste. Es ist kurzfristig ein Termin frei geworden: ${slotLabel}. `
    + 'Biete ihm genau diesen Termin freundlich an und bitte um eine kurze Rückmeldung, ob er ihn wahrnehmen möchte. '
    + 'Erwähne, dass der Termin nur kurz reserviert werden kann. Keine Gesundheitsangaben, keine weiteren Termine.';
}

/** Pseudo-Anfrage, damit der bestehende Entwurfsweg (Kontakt-Maskierung, Auftrag) wiederverwendet wird. */
export function baueNachrueckerReq(eintrag, leistung = '') {
  const l = eintrag?.leads || {};
  return {
    id: eintrag?.id || null,
    patients: { vorname: l.first_name || '', nachname: l.last_name || '', email: l.email || '', telefon: l.phone || '' },
    services: { title: leistung },
    notizen: '',
  };
}

/** mailto-Link mit der geprüften Vorschau (Anrede wie im Anfragen-Dialog: „Hallo Vorname,"). */
export function baueMailto({ email, vorname, text, praxis = '' }) {
  const body = `${baueMailVorschau({ text, vorname })}\n\nFreundliche Grüße\n${praxis}`.trim();
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('Freier Termin')}&body=${encodeURIComponent(body)}`;
}
