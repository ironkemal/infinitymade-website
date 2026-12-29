/**
 * kalender-farben.js — welche Farbe ein Terminblock bekommt.
 *
 * Warum es das gibt
 * ─────────────────
 * Der Kalender färbte bis zum 22.08.2026 überall nach **Mitarbeiter**
 * (`EMP_COLORS`). Die Praxis will aber auf einen Blick sehen, *was* stattfindet,
 * nicht *wer* es macht — Rückmeldung aus der Beta: „Leistungen bzw. Termintypen
 * müssen farblich unterscheidbar sein."
 *
 * Der Haken daran, und der Grund für dieses Modul: in Wochen- und
 * Monatsansicht ist die Farbe die **einzige** Mitarbeiterunterscheidung. Dort
 * sind die Spalten Tage, nicht Personen. Färbt man einfach nach Leistung um,
 * verliert man diese Information ersatzlos.
 *
 * Seit dem 26.12.2026 (Kemal) gilt auf jedem Gerät:
 *
 *     Fläche       = Leistungsfarbe (services.color)
 *     linke Kante  = Stand des Termins (STATUS_KANTE)
 *     Kürzel „A. B." = Mitarbeiter, in Woche und Monat, sobald mehrere zu sehen sind
 *
 * Vorher trug die Kante die Mitarbeiterfarbe. Die musste man auswendig kennen; ein Kürzel liest sich.
 *
 * Rückfall: hat eine Leistung keine Farbe (oder hängt am Termin gar keine
 * Leistung), färbt die Fläche wie früher nach Mitarbeiter. Nie „unsichtbar".
 *
 * Und eine Ausnahme darüber: der STATUS (seit 14.09.2026)
 * ──────────────────────────────────────────────────────
 * „Patient nicht erschienen" war im Kalender nicht zu sehen. In der Tagesliste
 * stand der Name durchgestrichen, sonst nirgends etwas — Woche und Monat zeigten
 * denselben bunten Block wie ein stattgefundener Termin (Ops-Karte a8186cb8).
 *
 * Ein ausgefallener Termin ist aber keine Spielart der Leistung, sondern ihr
 * Gegenteil: es hat nichts stattgefunden. Deshalb übersteuert `no_show` beide
 * Farben — Fläche UND Rand werden rot. Nicht nur die Fläche: in Woche und Monat
 * trägt der Rand den Mitarbeiter, und ein halb roter, halb bunter Block liest
 * sich als „teilweise". Es gibt hier kein teilweise.
 *
 * `cancelled` steht nur bei den Kanten: Abgesagte Termine gehören nicht zur Terminliste
 * (Soft-Delete #192), module/kalender-status.js zeichnet sie getrennt.
 */

/** Kante links am Termin, in jeder Ansicht gleich. */
export const STATUS_KANTE = { confirmed: '#64748b', pending: '#ca8a04', completed: '#16a34a', no_show: '#dc2626', cancelled: '#ea580c' };
/** Wie der Stand im Kalender heißt. `pending` = Platz gehalten, dem Patienten noch nicht zugesagt. */
export const STATUS_NAME = { confirmed: 'Geplant', pending: 'Reserviert', completed: 'Wahrgenommen', no_show: 'Nicht erschienen', cancelled: 'Abgesagt' };

/**
 * Status, die die Leistungsfarbe übersteuern. Rot = `--danger`-Ton des
 * Dashboards, als fester Hexwert, weil `mitDeckkraft()` daraus ein Alpha-Suffix
 * baut (eine CSS-Variable ginge den teureren color-mix-Weg).
 */
export const STATUS_FARBEN = /** @type {Record<string, string>} */ ({
  no_show: '#dc2626',
});

/**
 * Farbe mit Deckkraft für die Blockfläche.
 *
 * Nicht einfach `farbe + '22'`: die Mitarbeiterfarbe fällt auf
 * `var(--primary)` zurück, sobald ein Termin zu niemandem aus `teamMembers`
 * gehört (ausgeschiedener Mitarbeiter, mehr Mitarbeiter als Farben). Aus
 * `var(--primary)22` wird kein Farbwert — der Block hätte gar keine Fläche
 * mehr und wäre nur noch am linken Rand zu erkennen.
 *
 * Dreistellige Kurzform (`#abc`) geht bewusst denselben Weg: `#abc` + `22`
 * ergäbe `#abc22`, also eine völlig andere Farbe.
 * @param {string} farbe
 * @param {string} [hexSuffix]
 * @param {string} [anteil]
 * @returns {string}
 */
export function mitDeckkraft(farbe, hexSuffix = '22', anteil = '13%') {
  return /^#[0-9a-fA-F]{6}$/.test(farbe)
    ? farbe + hexSuffix
    : `color-mix(in srgb, ${farbe} ${anteil}, transparent)`;
}

/**
 * Fläche und Kante für einen Termin. Ohne bekannten Stand gilt er als geplant.
 *
 * @param {any} termin
 * @param {{ teamMembers?: Array<{ id: string }>, empFarben?: string[], leistungFarben?: Map<string, string> | null }} [o]
 * @returns {{flaeche: string, rand: string, quelle: 'leistung'|'mitarbeiter'|'status'}}
 */
export function terminFarben(termin, { teamMembers = [], empFarben = [], leistungFarben = null } = {}) {
  const statusFarbe = termin?.status ? STATUS_FARBEN[termin.status] : null;
  if (statusFarbe) return { flaeche: statusFarbe, rand: statusFarbe, quelle: 'status' };

  const idx = teamMembers.findIndex(e => e.id === termin?.user_id);
  const mitarbeiter = (idx >= 0 && empFarben.length)
    ? empFarben[idx % empFarben.length]
    : 'var(--primary)';

  const leistung = termin?.services?.color
    || (leistungFarben && termin?.service_id ? leistungFarben.get(termin.service_id) : null)
    || null;

  return {
    flaeche: leistung || mitarbeiter,
    rand: STATUS_KANTE[/** @type {keyof typeof STATUS_KANTE} */ (termin?.status)] || STATUS_KANTE.confirmed,
    quelle: leistung ? 'leistung' : 'mitarbeiter',
  };
}

/**
 * Die Standardfarben für den Farbwähler in der Leistungsmaske.
 *
 * Bewusst wenige und gut unterscheidbare: eine Praxis mit zwanzig Leistungen
 * braucht keine zwanzig Farben, sondern eine Handvoll, die man im Vorbeigehen
 * auseinanderhält. Wer eine eigene will, nimmt das Farbfeld daneben.
 */
export const LEISTUNG_FARBEN = [
  '#22c55e', '#3b82f6', '#f59e0b', '#a855f7',
  '#ef4444', '#14b8a6', '#ec4899', '#64748b',
];
