// Podologie Positionsnummern + Preise (§ 125 Abs. 1 SGB V, Anlage 2).
// Source: 20250617_Podologie_Anlage_2.pdf  — gültig ab 01.07.2025.
//
// Prefix-Regel (Abrechnungscode laut Anlage 2 §1):
//   71xxxx = Podologe (ZL – zugelassener Leistungserbringer)  ← unser default
//   72xxxx = Med. Fußpfleger (§10 Abs.4-6 PodG)
//   27xxxx = Krankenhaus
//   28xxxx = Kurbetrieb
//
// Die tatsächlichen Abrechnungsnummern 78xxx / 68xxx / 88xxx enthalten
// den Prefix bereits; hier werden nur die ZL-78xxx-Codes geführt.
//
// Preistabellen:
//   PODOLOGIE_POSITIONS_2025  → ab 01.07.2025
//   PODOLOGIE_POSITIONS_2026  → ab 01.07.2026 (geplant)

// Bis zu welcher GKV-"Heilmittelpreisstammdatei"-Version (Dateiname-Suffix
// `Stand_TT-MM-JJ`) diese Datei geprüft/befüllt ist. `preise_pruefen.mjs`
// vergleicht dagegen und meldet, wenn die GKV-Seite eine neuere Stand-Version
// listet als die hier eingetragene — dann ist es Zeit für die nächste Runde.
export const PREISSTAND = '01-07-26';

// ─── Preise ab 01.07.2025 ────────────────────────────────────────────────────

export const PODOLOGIE_POSITIONS_2025 = Object.freeze([

  // ── a) Diagnosegruppen DF / NF / QF ─────────────────────────────────────
  // `kat` (Ops #302): reiner Such-Anker für heilmittel_katalog.kategorie, KEIN amtlicher Name.
  // „Podologische Komplexbehandlung" ist das VERORDNETE Heilmittel c) (HeilM-RL § 27a Abs. 4
  // Nr. 3), keine Leistung: c) wird mit 78010 (bis 20 Min) ODER 78020 (über 20 Min) abgerechnet
  // (Anlage 1a Teil 1 Nr. 4, FAK Podologie Q25). Deshalb tragen BEIDE Positionen den Anker —
  // „Komplex" darf nie nur 78020 finden. `label` bleibt wortgleich mit Anlage 2 §2/§3.
  { hpnr: '78010', label: 'Podologische Behandlung (klein)',   kat: 'Podologische Komplexbehandlung', diagnosegruppen: ['DF','NF','QF'], preis: 35.16, zuzahlung: 3.52,  dauer: '35', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30' },
  { hpnr: '78020', label: 'Podologische Behandlung (groß)',    kat: 'Podologische Komplexbehandlung', diagnosegruppen: ['DF','NF','QF'], preis: 50.55, zuzahlung: 5.06,  dauer: '50', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30' },
  { hpnr: '78030', label: 'Podologische Befundung',           diagnosegruppen: ['DF','NF','QF'], preis:  3.47, zuzahlung: 0.35,  dauer: null, gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30' },
  { hpnr: '78040', label: 'Eingangsbefundung',                diagnosegruppen: ['DF','NF','QF'], preis: 22.48, zuzahlung: 2.25,  dauer: '20', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30',
    notiz: 'Einmalig bei Erstinanspruchnahme ab 01.11.2023 (Anlage 1a i.d.F. 17.06.2024, Teil 1 Nr. 2 u. Teil 2 Ziff. 4.1) — nicht je Verordnung. Nicht am selben Tag wie 78030; mit 78010/78020 am selben Tag erlaubt. Keine Behandlungseinheit i.S.d. HeilM-RL.' },

  // ── b) UI1/UI2 – alte Nagelspange (Verordnungsdatum bis 30.09.2025, Vertrag § 3a & Anlage 2 § 2 Abs. 2 lit. b)
  // Preisfenster gilt für Behandlungen vom 01.07.2025 bis 30.06.2026 (Behandlungsdatum);
  // die Zulässigkeit der Positionsnummer richtet sich ausschließlich nach dem Verordnungsdatum (vo_gueltig_bis).
  { hpnr: '78210', label: 'Anpassung Ross-Fraser-Spange (einteilig)',   diagnosegruppen: ['UI1','UI2'], preis:  99.04, zuzahlung:  9.90, dauer: '90', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30',
    vo_gueltig_bis: '2025-09-30', deprecated: true },
  { hpnr: '78220', label: 'Fertigung Ross-Fraser-Spange (einteilig)',   diagnosegruppen: ['UI1','UI2'], preis:  54.24, zuzahlung: null,  dauer: '45', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30',
    vo_gueltig_bis: '2025-09-30', deprecated: true },
  { hpnr: '78230', label: 'Nachregulierung Ross-Fraser-Spange',         diagnosegruppen: ['UI1','UI2'], preis:  49.64, zuzahlung:  4.96, dauer: '45', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30',
    vo_gueltig_bis: '2025-09-30', deprecated: true },
  { hpnr: '78300', label: 'Mehrteilige bilaterale Nagelkorrekturspange',diagnosegruppen: ['UI1','UI2'], preis:  97.64, zuzahlung:  9.76, dauer: '75', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30',
    vo_gueltig_bis: '2025-09-30', deprecated: true },
  { hpnr: '78400', label: 'Einteilige Kunststoff-/Metall-Nagelkorrekturspange', diagnosegruppen: ['UI1','UI2'], preis:  53.89, zuzahlung:  5.39, dauer: '45', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30',
    vo_gueltig_bis: '2025-09-30', deprecated: true },

  // ── c) UI1/UI2 – neue Nagelspange (Verordnungsdatum ab 01.10.2025, Vertrag § 3b & Anlage 2 § 2 Abs. 2 lit. c)
  { hpnr: '78610', label: 'Nagelspangenbehandlung',                     diagnosegruppen: ['UI1','UI2'], preis:  55.90, zuzahlung:  5.59, dauer: '45', gueltig_ab: '2025-10-01', gueltig_bis: '2026-06-30',
    vo_gueltig_ab: '2025-10-01', max_pro_tag: 2, notiz: 'Gilt für Verordnungen ab 01.10.2025 (Vertrag § 3b). Darf 2x je Tag abgegeben werden.' },
  { hpnr: '78620', label: 'Aufschlag für besonderen Aufwand',           diagnosegruppen: ['UI1','UI2'], preis:  16.86, zuzahlung:  1.69, dauer: '+15', gueltig_ab: '2025-10-01', gueltig_bis: '2026-06-30',
    vo_gueltig_ab: '2025-10-01', max_pro_termin: 2, notiz: 'Bei Kinder <14 J. oder Nagel Schweregrad UI2/UI3. Max 2x je Behandlungstermin.' },

  // ── d) UI1/UI2 – unabhängig vom Verordnungsdatum ────────────────────────
  { hpnr: '78100', label: 'Erstbefundung groß',                         diagnosegruppen: ['UI1','UI2'], preis:  56.00, zuzahlung:  5.60, dauer: '45', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30',
    notiz: '1x pro Kalenderjahr. Gilt auch bei Wiedervorstellung. Nachtestung nach Heilung möglich.' },
  { hpnr: '78110', label: 'Erstbefundung klein',                        diagnosegruppen: ['UI1','UI2'], preis:  27.90, zuzahlung:  2.79, dauer: '20', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30' },
  { hpnr: '78510', label: 'Kontrolle Sitz- und Passgenauigkeit',        diagnosegruppen: ['UI1','UI2'], preis:  17.21, zuzahlung:  1.72, dauer: '15', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30' },
  { hpnr: '78520', label: 'Behandlungsabschluss / Entfernung Nagelkorrekturspange', diagnosegruppen: ['UI1','UI2'], preis: 25.91, zuzahlung: 2.59, dauer: '25', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30' },
  { hpnr: '78530', label: 'Therapiebericht UI 2',                       diagnosegruppen: ['UI2'],        preis:  16.86, zuzahlung: null,  dauer: '15', gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30' },

  // ── e) Hausbesuche ───────────────────────────────────────────────────────
  { hpnr: '79933', label: 'Hausbesuch (ärztl. verordnet), inkl. Wegegeld',      diagnosegruppen: ['DF','NF','QF','UI1','UI2'], preis: 23.61, zuzahlung: 2.36, dauer: null, gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30',
    notiz: 'Nur abrechenbar wenn Feld "Hausbesuch = Ja" auf Muster 13 angekreuzt.' },
  { hpnr: '79934', label: 'Hausbesuch in soz. Einrichtung, inkl. Wegegeld',     diagnosegruppen: ['DF','NF','QF','UI1','UI2'], preis: 13.60, zuzahlung: 1.36, dauer: null, gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30',
    notiz: 'Nur abrechenbar wenn Feld "Hausbesuch = Ja" auf Muster 13 angekreuzt.' },
]);

// ─── Preise ab 01.07.2026 ────────────────────────────────────────────────────

export const PODOLOGIE_POSITIONS_2026 = Object.freeze([
  { hpnr: '78010', label: 'Podologische Behandlung (klein)',   kat: 'Podologische Komplexbehandlung', diagnosegruppen: ['DF','NF','QF'], preis: 36.10, zuzahlung: 3.61,  dauer: '35', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
  { hpnr: '78020', label: 'Podologische Behandlung (groß)',    kat: 'Podologische Komplexbehandlung', diagnosegruppen: ['DF','NF','QF'], preis: 51.92, zuzahlung: 5.19,  dauer: '50', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
  { hpnr: '78030', label: 'Podologische Befundung',           diagnosegruppen: ['DF','NF','QF'], preis:  3.57, zuzahlung: 0.36,  dauer: null, gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
  { hpnr: '78040', label: 'Eingangsbefundung',                diagnosegruppen: ['DF','NF','QF'], preis: 23.11, zuzahlung: 2.31,  dauer: '20', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31',
    notiz: 'Einmalig bei Erstinanspruchnahme ab 01.11.2023 (Anlage 1a i.d.F. 17.06.2024, Teil 1 Nr. 2 u. Teil 2 Ziff. 4.1) — nicht je Verordnung. Nicht am selben Tag wie 78030; mit 78010/78020 am selben Tag erlaubt. Keine Behandlungseinheit i.S.d. HeilM-RL.' },
  { hpnr: '78210', label: 'Anpassung Ross-Fraser-Spange (einteilig)',   diagnosegruppen: ['UI1','UI2'], preis: 101.65, zuzahlung: 10.17, dauer: '90', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31',
    vo_gueltig_bis: '2025-09-30', deprecated: true },
  { hpnr: '78220', label: 'Fertigung Ross-Fraser-Spange (einteilig)',   diagnosegruppen: ['UI1','UI2'], preis:  55.66, zuzahlung: null,  dauer: '45', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31',
    vo_gueltig_bis: '2025-09-30', deprecated: true },
  { hpnr: '78230', label: 'Nachregulierung Ross-Fraser-Spange',         diagnosegruppen: ['UI1','UI2'], preis:  50.95, zuzahlung:  5.10, dauer: '45', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31',
    vo_gueltig_bis: '2025-09-30', deprecated: true },
  { hpnr: '78300', label: 'Mehrteilige bilaterale Nagelkorrekturspange',diagnosegruppen: ['UI1','UI2'], preis:  99.90, zuzahlung:  9.99, dauer: '75', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31',
    vo_gueltig_bis: '2025-09-30', deprecated: true },
  { hpnr: '78400', label: 'Einteilige Kunststoff-/Metall-Nagelkorrekturspange', diagnosegruppen: ['UI1','UI2'], preis:  55.20, zuzahlung:  5.52, dauer: '45', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31',
    vo_gueltig_bis: '2025-09-30', deprecated: true },
  { hpnr: '78610', label: 'Nagelspangenbehandlung',                     diagnosegruppen: ['UI1','UI2'], preis:  57.20, zuzahlung:  5.72, dauer: '45', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31',
    vo_gueltig_ab: '2025-10-01', max_pro_tag: 2 },
  { hpnr: '78620', label: 'Aufschlag für besonderen Aufwand',           diagnosegruppen: ['UI1','UI2'], preis:  17.33, zuzahlung:  1.73, dauer: '+15', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31',
    vo_gueltig_ab: '2025-10-01', max_pro_termin: 2 },
  { hpnr: '78100', label: 'Erstbefundung groß',                         diagnosegruppen: ['UI1','UI2'], preis:  57.52, zuzahlung:  5.75, dauer: '45', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
  { hpnr: '78110', label: 'Erstbefundung klein',                        diagnosegruppen: ['UI1','UI2'], preis:  28.63, zuzahlung:  2.86, dauer: '20', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
  { hpnr: '78510', label: 'Kontrolle Sitz- und Passgenauigkeit',        diagnosegruppen: ['UI1','UI2'], preis:  17.64, zuzahlung:  1.76, dauer: '15', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
  { hpnr: '78520', label: 'Behandlungsabschluss / Entfernung Nagelkorrekturspange', diagnosegruppen: ['UI1','UI2'], preis: 26.59, zuzahlung: 2.66, dauer: '25', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
  { hpnr: '78530', label: 'Therapiebericht UI 2',                       diagnosegruppen: ['UI2'],        preis:  17.33, zuzahlung: null,  dauer: '15', gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
  { hpnr: '79933', label: 'Hausbesuch (ärztl. verordnet), inkl. Wegegeld',      diagnosegruppen: ['DF','NF','QF','UI1','UI2'], preis: 25.54, zuzahlung: 2.55, dauer: null, gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
  { hpnr: '79934', label: 'Hausbesuch in soz. Einrichtung, inkl. Wegegeld',     diagnosegruppen: ['DF','NF','QF','UI1','UI2'], preis: 16.66, zuzahlung: 1.67, dauer: null, gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31' },
]);

// ─── Alle Preisfenster (chronologisch) ────────────────────────────────────────
//
// Struktur bewusst identisch zu PHYSIO_PREISFENSTER in physio_positions.js, damit
// beide Bereiche von preise_pruefen.mjs / preise_autoupdate.mjs (Ops-Karte #213)
// gleich behandelt werden können. Ein neues Fenster wird IMMER unmittelbar vor dem
// AUTOUPDATE-ANKER unten eingefügt — das vorherige "offene" Fenster (gueltig_bis
// '9999-12-31') wird dabei auf den Tag vor dem neuen gueltig_ab geschlossen, sonst
// würde `.find()` in findPodologiePosition() für neuere Daten weiter den alten
// (jetzt zwei Fenster gleichzeitig "offenen") Preis zurückgeben.
export const PODOLOGIE_PREISFENSTER = Object.freeze([
  Object.freeze({ gueltig_ab: '2025-07-01', gueltig_bis: '2026-06-30', positionen: PODOLOGIE_POSITIONS_2025 }),
  Object.freeze({ gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31', positionen: PODOLOGIE_POSITIONS_2026 }),
  // ── AUTOUPDATE-ANKER: neue Fenster werden von preise_autoupdate.mjs genau HIER,
  //    vor dieser Zeile, eingefügt. Zeile/Kommentar nicht verschieben oder umbenennen.
]);

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Stichtag des Systemwechsels in der Nagelspangentherapie nach Verordnungsdatum (Vertrag § 3a / § 3b). */
export const PODOLOGIE_NAGELSPANGE_STICHTAG = '2025-10-01';

/**
 * @typedef {object} PodologiePosition
 * @property {string} hpnr
 * @property {string} label
 * @property {string} [kat]
 * @property {readonly string[]} diagnosegruppen
 * @property {number} preis
 * @property {number|null} zuzahlung
 * @property {string|null} dauer
 * @property {string} gueltig_ab
 * @property {string} gueltig_bis
 * @property {string} [vo_gueltig_ab]
 * @property {string} [vo_gueltig_bis]
 * @property {boolean} [deprecated]
 * @property {string} [ersetzt_durch]
 * @property {string} [ungueltig_ab]
 * @property {number} [max_pro_tag]
 * @property {number} [max_pro_termin]
 * @property {string} [notiz]
 */

/**
 * Prüft, ob eine podologische Position für ein gegebenes Verordnungsdatum
 * (Ausstellungsdatum auf Muster 13) zulässig ist (Podologie-Vertrag § 3a / § 3b;
 * Anlage 2 § 2 Abs. 2 lit. b/c/d & § 3 Abs. 2 lit. b/c/d).
 *
 * - Alt-Nagelspange (78210–78400): Verordnungsdatum <= 2025-09-30 (`vo_gueltig_bis`)
 * - Neue Nagelspange (78610/78620): Verordnungsdatum >= 2025-10-01 (`vo_gueltig_ab`)
 * - Alle übrigen Positionen (inkl. 78100/78110/78510–78530): unabhängig vom Verordnungsdatum
 * - Ohne Verordnungsdatum: Fallback auf `!position.deprecated` (aktuelles System).
 *
 * @param {PodologiePosition | null | undefined} position
 * @param {string | null | undefined} [verordnungsdatum] YYYY-MM-DD
 * @returns {boolean}
 */
export function istPodologiePositionZulaessigFuerVerordnung(position, verordnungsdatum) {
  if (!position) return false;
  const vo = typeof verordnungsdatum === 'string' ? verordnungsdatum.trim().slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(vo)) {
    return !position.deprecated;
  }
  if (position.vo_gueltig_ab && vo < position.vo_gueltig_ab) return false;
  if (position.vo_gueltig_bis && vo > position.vo_gueltig_bis) return false;
  return true;
}

/**
 * Findet eine Position nach HPNR im Preisfenster des Behandlungsdatums (YYYY-MM-DD).
 * Wird optional `{ verordnungsdatum }` übergeben, prüft sie zusätzlich die Zulässigkeit
 * der Positionsnummer für das Ausstellungsdatum der Verordnung (§ 3a / § 3b).
 *
 * @param {string} hpnr
 * @param {string} [dateStr] Behandlungsdatum (YYYY-MM-DD)
 * @param {{ verordnungsdatum?: string | null }} [opts]
 * @returns {PodologiePosition | null}
 */
export function findPodologiePosition(hpnr, dateStr, opts = {}) {
  const d = dateStr || new Date().toISOString().slice(0, 10);
  /** @type {readonly PodologiePosition[]} */
  const all = PODOLOGIE_PREISFENSTER.flatMap(f => /** @type {readonly PodologiePosition[]} */ (f.positionen));
  const hit = all.find(p => p.hpnr === hpnr && p.gueltig_ab <= d && p.gueltig_bis >= d) || null;
  if (!hit) return null;
  if (opts?.verordnungsdatum && !istPodologiePositionZulaessigFuerVerordnung(hit, opts.verordnungsdatum)) {
    return null;
  }
  return hit;
}

/**
 * Liefert alle zulässigen Positionen für eine Diagnosegruppe:
 * - Preisfenster (Vergütung/Zuzahlung) nach `dateStr` (Behandlungsdatum)
 * - Positionssystem (Alt- vs. Neu-Nagelspange) nach `opts.verordnungsdatum`
 *   (Ausstellungsdatum; Fallback `dateStr`, wenn kein Verordnungsdatum angegeben).
 *
 * @param {string} diagnosegruppe
 * @param {string} [dateStr] Behandlungsdatum (YYYY-MM-DD)
 * @param {{ verordnungsdatum?: string | null }} [opts]
 * @returns {PodologiePosition[]}
 */
export function getPodologiePositionenFuerDiagnosegruppe(diagnosegruppe, dateStr, opts = {}) {
  const d = dateStr || new Date().toISOString().slice(0, 10);
  const voDatum = opts?.verordnungsdatum || d;
  /** @type {readonly PodologiePosition[]} */
  const all = PODOLOGIE_PREISFENSTER.flatMap(f => /** @type {readonly PodologiePosition[]} */ (f.positionen));
  return all.filter(p =>
    p.diagnosegruppen.includes(diagnosegruppe) &&
    p.gueltig_ab <= d &&
    p.gueltig_bis >= d &&
    istPodologiePositionZulaessigFuerVerordnung(p, voDatum)
  );
}
