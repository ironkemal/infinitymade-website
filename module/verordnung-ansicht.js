/**
 * verordnung-ansicht.js — was eine Verordnung gerade braucht, in einem Satz und mit einem Knopf.
 *
 * Reine Rechnung und Zeichnung für die Seite „Verordnungen" (geteilter Aufbau, 21.12.2026). Laden,
 * Auswahl und Klicks stehen in module/verordnung-liste.js. Hier entsteht keine neue Fachregel:
 * Prüfbefunde, Fristen und Zustände kommen aus den vorhandenen Modulen.
 */
import { datumDe } from './datum.js?v=20261001a';
import { alsBerlinDatum } from './berlin-datum.js';
import { behandlungsbeginnFrist } from './heilmittel-fristen.js?v=20261230uf1';
import { istKasse, rezeptartLabel } from './rezeptart.js?v=20261006a';
import { verordnungStatusInfo, bereichInfo } from './abrechnungsstatus.js?v=20261229e13';
import { zurStartHtml } from './start-ansicht.js?v=20261227st5';
import { esc, eintragHtml, paareHtml, knoepfeHtml, zurueckHtml } from './geteilte-ansicht.js?v=20261223kd1';

/** Ab so vielen Tagen vor Fristende wird der Beginn rot. */
const FRIST_EILT_TAGE = 5;
const RUHT_PHYSIO = ['billed', 'cancelled', 'rejected'];
const RUHT_PODO = ['abgerechnet', 'storniert', 'archiviert'];

/** @typedef {Record<string, any>} Zeile */
/** @typedef {{ satz: string, rot?: boolean, zuTun: boolean, haupt?: { akt: string, text: string } | null, gruende?: string[] }} Lage */

const kurz = (/** @type {string} */ iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const tage = (/** @type {string} */ von, /** @type {string} */ bis) => Math.round((Date.parse(`${bis}T12:00:00Z`) - Date.parse(`${von}T12:00:00Z`)) / 86400000);

/** Termine, nicht Einheiten: bei Doppelbehandlung deckt ein Termin zwei Einheiten. */
const zuBuchen = (/** @type {number} */ n) => (n === 1 ? 'noch 1 Termin zu buchen' : `noch ${n} Termine zu buchen`);

/** @param {string} iso „Di 27.10., 09:20 Uhr" */
export function terminText(iso) {
  const d = new Date(iso);
  const zeit = d.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
  const tag = d.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short' }).replace('.', '');
  return `${tag} ${kurz(alsBerlinDatum(iso))}, ${zeit} Uhr`;
}

/** @param {Zeile} v */
export function statusText(v) {
  return verordnungStatusInfo(v.entwurf ? 'physio' : v.quelle, v.entwurf ? 'parsed' : v.status)?.label || 'Ohne Status';
}

/**
 * Zielseite der Abrechnung (gkv-302, 22.12.2026): Kasse geht für alle Fachbereiche in die §302-Datei.
 * Privat/BG: Podologie-Rechnungen entstehen auf der Seite „Behandlungen", sonst unter „Rechnungen".
 * @param {Zeile} v
 */
export function abrechnungsPanel(v) {
  if (istKasse(v.rezeptart)) return 'abrechnung';
  return v.quelle === 'podologie' ? 'podologie-billing' : 'rechnungen';
}
const ABRECHNEN_TEXT = /** @type {Record<string, string>} */ ({ abrechnung: 'Zur Abrechnung', 'podologie-billing': 'Zu den Behandlungen', rechnungen: 'Rechnung schreiben' });

/**
 * Spätester Beginn — nur bei Kasse und nur, solange nicht begonnen wurde. Auch eine Befundung ist ein
 * Beginn (Podologie-Vertrag § 6 Abs. 2a), deshalb zählt `behandlungsbeginn`, nicht nur die Einheiten.
 * @param {Zeile} v
 */
export function offeneBeginnFrist(v) {
  return !v.erbracht && !v.begonnen && istKasse(v.rezeptart) ? (v.beginnBis || behandlungsbeginnFrist(v.datum, v.dringend)) : null;
}

/**
 * Reihenfolge = Dringlichkeit. `darf(panelId)` sagt, ob die Person die Zielseite öffnen darf.
 * @param {Zeile} v
 * @param {{ heute: string, darf?: (panelId: string) => boolean }} o
 * @returns {Lage}
 */
export function lageVon(v, { heute, darf = () => true }) {
  const podo = v.quelle === 'podologie';
  if (v.status === 'extern_abgerechnet' || (podo ? RUHT_PODO : RUHT_PHYSIO).includes(v.status)) return { satz: statusText(v), zuTun: false };
  if (v.entwurf) return { satz: 'Entwurf, noch nicht geprüft', rot: true, zuTun: true, haupt: { akt: 'oeffnen', text: 'Verordnung prüfen' } };

  const abrechnen = darf(abrechnungsPanel(v));
  const zurAbrechnung = abrechnen ? { akt: 'abrechnung', text: ABRECHNEN_TEXT[abrechnungsPanel(v)] } : null;
  if (v.status === 'abgesetzt' || v.status === 'teilabsetzung') {
    return { satz: v.status === 'abgesetzt' ? 'Von der Kasse abgesetzt' : 'Von der Kasse gekürzt', rot: true, zuTun: abrechnen, haupt: zurAbrechnung };
  }
  const gruende = v.pruefung?.bittePruefen ? (v.pruefung.befunde || []).map((/** @type {any} */ b) => String(b.text)) : [];
  const frist = offeneBeginnFrist(v);
  const pruefen = { akt: 'oeffnen', text: 'Verordnung prüfen' };
  // Vor den übrigen Befunden: der Prüfmotor meldet dasselbe, aber als langer Satz (er steht rechts).
  if (frist && frist < heute) {
    return { satz: `Beginnfrist am ${kurz(frist)} abgelaufen`, rot: true, zuTun: true, haupt: pruefen,
      gruende: gruende.length ? gruende : ['Die Verordnung ist nicht mehr gültig, wenn die Behandlung nicht rechtzeitig begonnen hat.'] };
  }
  if (v.pruefung?.bittePruefen) {
    return { satz: gruende.length > 1 ? `${gruende.length} Angaben prüfen` : gruende[0] || 'Bitte prüfen', rot: true, zuTun: true, gruende, haupt: { akt: 'oeffnen', text: 'Verordnung prüfen' } };
  }
  if (v.status === (podo ? 'abrechenbar' : 'completed')) {
    const rest = (v.verordnet || 0) - (v.erbracht || 0);
    return { satz: rest > 0 ? `Bereit zur Abrechnung, ${rest} von ${v.verordnet} noch offen` : 'Bereit zur Abrechnung', zuTun: abrechnen, haupt: zurAbrechnung };
  }

  if (frist && v.naechsterTermin && alsBerlinDatum(v.naechsterTermin) > frist) {
    return { satz: `Erster Termin liegt nach der Beginnfrist (${kurz(frist)})`, rot: true, zuTun: true, haupt: pruefen, gruende: [`Der erste Termin ist am ${terminText(v.naechsterTermin)}, die Behandlung muss bis ${datumDe(frist)} beginnen.`] };
  }

  if (v.offen > 0) {
    const buchen = darf('calendar') ? { akt: 'termine', text: 'Termine buchen' } : null;
    if (frist && !v.naechsterTermin) {
      return { satz: `Beginn bis ${kurz(frist)}, noch kein Termin`, rot: tage(heute, frist) <= FRIST_EILT_TAGE, zuTun: true, haupt: buchen };
    }
    return { satz: zuBuchen(v.offen).replace('noch', 'Noch'), zuTun: true, haupt: buchen };
  }
  if (v.naechsterTermin) return { satz: `Nächster Termin ${terminText(v.naechsterTermin)}`, zuTun: false };
  if (v.offen === null || v.offen === undefined) return { satz: statusText(v), zuTun: false };
  if (podo && v.verordnet && v.erbracht >= v.verordnet) return { satz: 'Alle Einheiten erbracht', zuTun: true, haupt: { akt: 'status', text: 'Abrechnungsstatus ändern' } };
  return { satz: 'Kein weiterer Termin geplant', zuTun: true, haupt: { akt: 'oeffnen', text: 'Verordnung öffnen' } };
}

/**
 * Zeilen der Startansicht. Titel und Zählweise nach gkv-302 (27.12.2026): Die Frist zählt eigenständig, weil `lageVon`
 * Prüfbefunde vor einer eilenden Frist nennt; eine Verordnung kann darum in mehreren Zeilen stehen.
 */
export const VERORDNUNG_LAGEN = /** @type {Record<string, { titel: string, text: string }>} */ ({
  frist: { titel: 'Beginnfrist kritisch', text: `Abgelaufen, erster Termin zu spät oder höchstens ${FRIST_EILT_TAGE} Tage ohne Termin` },
  pruefen: { titel: 'Angaben prüfen', text: 'Entwürfe und Auffälligkeiten vor der Abrechnung klären' },
  termine: { titel: 'Termine fehlen noch', text: 'Verordnungen mit noch offenen Terminen' },
});

/** Zu welchen Zeilen gehört die Verordnung? `bereit` und `kasse` sind Angaben, keine Zeilen. @param {Zeile} v @param {string} heute @returns {string[]} */
export function lagenVon(v, heute) {
  const podo = v.quelle === 'podologie';
  if (v.status === 'extern_abgerechnet' || (podo ? RUHT_PODO : RUHT_PHYSIO).includes(v.status)) return [];
  if (v.entwurf) return ['pruefen'];
  if (v.status === 'abgesetzt' || v.status === 'teilabsetzung') return ['kasse'];
  const frist = offeneBeginnFrist(v), pruefen = !!v.pruefung?.bittePruefen, bereit = v.status === (podo ? 'abrechenbar' : 'completed');
  const eilt = !!frist && (frist < heute || (v.naechsterTermin ? alsBerlinDatum(v.naechsterTermin) > frist : v.offen > 0 && tage(heute, frist) <= FRIST_EILT_TAGE));
  return [eilt && 'frist', pruefen && 'pruefen', !bereit && v.offen > 0 && 'termine', bereit && !pruefen && !(frist && frist < heute) && 'bereit'].filter((x) => typeof x === 'string');
}

/** @param {Zeile} v */
export const nameVon = (v) => [v.vorname, v.nachname].filter(Boolean).join(' ') || 'Ohne Namen';
/** Suchtext einer Zeile: Name (beide Reihenfolgen), Datum, Nummer, Stand, Verordnetes und was zu tun ist. @param {Zeile} v @param {Lage} [lage] */
export const suchtextVon = (v, lage) => [nameVon(v), v.nachname, v.vorname, v.datum && datumDe(v.datum), v.nummerText, statusText(v), v.behandlung, v.titel, v.diagnose, lage?.satz, lage?.haupt?.text].filter(Boolean).join(' ').toLowerCase();

/** @param {Zeile} v @param {Lage} lage @param {boolean} aktiv */
export function zeileHtml(v, lage, aktiv) {
  return eintragHtml({
    id: v.id, name: nameVon(v), rechts: v.verordnet ? `${v.erbracht} von ${v.verordnet}` : '', unten: lage.satz, rot: lage.rot, aktiv,
    klasse: `vord-row${aktiv ? ' vord-row-gewaehlt' : ''}`, daten: { 'vord-id': v.id, quelle: v.quelle },
  });
}

/** @param {Zeile} v @param {Lage} lage @param {{ darf?: (panelId: string) => boolean }} [o] */
export function kurzHtml(v, lage, { darf = () => true } = {}) {
  const frist = lage.haupt?.akt === 'termine' && !v.naechsterTermin ? offeneBeginnFrist(v) : null;
  const gruende = lage.gruende || [];
  const neben = [
    lage.haupt?.akt !== 'oeffnen' && { akt: 'oeffnen', text: 'Verordnung öffnen' },
    v.leadId && darf('kunden') && { akt: 'akte', text: 'Akte öffnen' },
  ].filter(Boolean);
  return `${zurStartHtml()}${zurueckHtml('Verordnungen')}<h2>${esc(nameVon(v))}</h2><p class="ga-unter">${esc([
    `Verordnung ${v.nummerText || 'ohne Patientenakte'}`, v.datum && `vom ${datumDe(v.datum)}`].filter(Boolean).join(' '))}, ${esc(bereichInfo(v.quelle)?.label || '')}</p>${paareHtml([
    ['Bitte prüfen', [...gruende.slice(0, 4), gruende.length > 4 ? `und ${gruende.length - 4} weitere` : ''].filter(Boolean).join('\n'), true],
    ['Behandlung', v.behandlung || v.titel],
    ['Ergänzend', v.ergaenzend || ''],
    ['Diagnose', v.diagnose],
    ['Einheiten', v.verordnet ? `${v.erbracht} von ${v.verordnet} erbracht${v.offen > 0 ? `, ${zuBuchen(v.offen)}` : ''}` : ''],
    ['Menge', v.mengenAngabe || ''],
    frist ? ['Beginn bis', datumDe(frist), !!lage.rot] : ['Nächster Termin', v.naechsterTermin ? terminText(v.naechsterTermin) : ''],
    ['Verordnet von', v.arztName],
    ['Therapiebericht', v.berichtOffen ? 'Angefordert, noch nicht geschrieben' : '', !!v.berichtOffen && !v.offen],
    ['Stand', [statusText(v), !istKasse(v.rezeptart) && rezeptartLabel(v.rezeptart)].filter(Boolean).join(', ')],
  ])}${knoepfeHtml({ haupt: lage.haupt || undefined, neben: /** @type {any} */ (neben) })}`;
}

/** Seltenes im Menü „Mehr". @param {Zeile} v @param {Lage} lage @param {{ darf?: (panelId: string) => boolean }} [o] @returns {Array<{ akt: string, text: string }>} */
export function mehrVon(v, lage, { darf = () => true } = {}) {
  const buchbar = v.offen > 0 && !v.entwurf && lage.haupt?.akt !== 'termine' && !RUHT_PODO.includes(v.status) && ![...RUHT_PHYSIO, 'completed', 'extern_abgerechnet'].includes(v.status);
  const status = v.quelle === 'podologie' && !v.entwurf && v.status !== 'extern_abgerechnet' && lage.haupt?.akt !== 'status';
  return [
    ...(buchbar && darf('calendar') ? [{ akt: 'termine', text: 'Termine buchen' }] : []),
    ...(status ? [{ akt: 'status', text: 'Abrechnungsstatus ändern' }] : []),
  ];
}
