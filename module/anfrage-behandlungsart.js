/**
 * module/anfrage-behandlungsart.js
 *
 * Einfache, patientenverständliche Behandlungsarten für die öffentliche
 * Termin-Anfrage (`booking-request.html`) — strikt nach Fachbereich gefiltert.
 *
 * Bei einer Physiotherapie-Praxis werden ausschließlich Physio-Bezeichnungen
 * angezeigt (keine Ergotherapie, Logopädie oder Podologie und keine reinen
 * Fachkürzel wie „Thermotherapie“ oder „KMT“ ohne Erklärung).
 */

export const ERSTGESPRAECH_OPTION = 'Erstgespräch';
export const UNSICHER_OPTION = 'Bin mir unsicher / steht auf dem Rezept';

/** @type {Record<'physio'|'ergo'|'logo'|'podo', { label: string, optionen: string[] }>} */
export const BEHANDLUNGSARTEN = {
  physio: {
    label: 'Physiotherapie',
    optionen: [
      ERSTGESPRAECH_OPTION,
      'Krankengymnastik (KG)',
      'Krankengymnastik am Gerät (KGG)',
      'Manuelle Therapie (MT)',
      'Massage (KMT)',
      'Lymphdrainage (MLD)',
      'Wärme- / Kältetherapie',
      'Schlingentisch / Traktion',
    ],
  },
  ergo: {
    label: 'Ergotherapie',
    optionen: [
      ERSTGESPRAECH_OPTION,
      'Bewegungs- & Handtherapie',
      'Wahrnehmungs- & Konzentrationstraining',
      'Hirnleistungstraining',
      'Alltags- & Belastungstraining',
    ],
  },
  logo: {
    label: 'Logopädie',
    optionen: [
      ERSTGESPRAECH_OPTION,
      'Sprachtherapie',
      'Sprech- & Aussprachetherapie',
      'Stimmtherapie',
      'Schlucktherapie',
    ],
  },
  podo: {
    label: 'Podologie',
    optionen: [
      ERSTGESPRAECH_OPTION,
      'Podologische Komplexbehandlung (Hornhaut & Nägel)',
      'Hornhautabtragung',
      'Nagelbearbeitung',
      'Nagelkorrekturspange',
    ],
  },
};

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Normalisiert den `public_praxis_sector`-Wert auf einen Fachbereichsschlüssel
 * oder `null` (bei interdisziplinär/unbekannt → alle Gruppen).
 *
 * @param {string | null | undefined} bereich
 * @returns {'physio' | 'ergo' | 'logo' | 'podo' | null}
 */
export function normalisiereFachbereich(bereich) {
  const b = String(bereich || '').trim().toLowerCase();
  if (!b) return null;
  if (b.startsWith('physio')) return 'physio';
  if (b.startsWith('ergo')) return 'ergo';
  if (b.startsWith('logo')) return 'logo';
  if (b.startsWith('podo')) return 'podo';
  return null;
}

/**
 * Liefert die flache Liste der einfachen Bezeichnungen für einen Fachbereich
 * (inkl. „Bin mir unsicher / steht auf dem Rezept“). Bei unbekanntem/gemischtem
 * Bereich werden alle Fachbereiche zusammengefasst.
 *
 * @param {string | null | undefined} bereich
 * @returns {string[]}
 */
export function behandlungsartenFuerBereich(bereich) {
  const key = normalisiereFachbereich(bereich);
  if (key) return [...BEHANDLUNGSARTEN[key].optionen, UNSICHER_OPTION];
  return [
    ...BEHANDLUNGSARTEN.physio.optionen,
    ...BEHANDLUNGSARTEN.ergo.optionen,
    ...BEHANDLUNGSARTEN.logo.optionen,
    ...BEHANDLUNGSARTEN.podo.optionen,
    UNSICHER_OPTION,
  ];
}

/**
 * Erzeugt `<option>`-HTML für ein `<select>`-Feld (z. B. `#bgBehandlungsart`
 * oder `#gkvHeilmittel`). Bei erkanntem Einzel-Fachbereich (z. B. Physio)
 * erscheint eine flache, ruhige Liste ohne fremde Fachbereiche.
 *
 * @param {string | null | undefined} bereich
 * @param {string} [ausgewaehlt]
 * @param {string} [platzhalter]
 * @returns {string}
 */
export function behandlungsartOptionsHtml(bereich, ausgewaehlt = '', platzhalter = 'Bitte wählen…') {
  const key = normalisiereFachbereich(bereich);
  const opt = (val) => `<option value="${esc(val)}"${val === ausgewaehlt ? ' selected' : ''}>${esc(val)}</option>`;
  let html = `<option value="">${esc(platzhalter)}</option>`;
  if (key) {
    html += BEHANDLUNGSARTEN[key].optionen.map(opt).join('');
    // Logopädie sagt „Verordnung“; der gesendete Wert bleibt derselbe (S11).
    html += key === 'logo' ? opt(UNSICHER_OPTION).replace('dem Rezept</option>', 'der Verordnung</option>') : opt(UNSICHER_OPTION);
    return html;
  }
  html += opt(ERSTGESPRAECH_OPTION);
  for (const grp of Object.values(BEHANDLUNGSARTEN)) {
    const ohneErst = grp.optionen.filter((o) => o !== ERSTGESPRAECH_OPTION);
    html += `<optgroup label="${esc(grp.label)}">${ohneErst.map(opt).join('')}</optgroup>`;
  }
  html += opt(UNSICHER_OPTION);
  return html;
}
