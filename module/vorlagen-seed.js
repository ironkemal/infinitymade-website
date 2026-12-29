// Standard-Vorlagen und deren Nachpflege (Reform S3.2, 29.09.2026).
// Warum eigenes Modul: seedMissingVorlagen schrieb alle fehlenden Typen in EINEM insert
// und pruefte den Fehler nicht. Ein einziger vom CHECK abgelehnter Typ
// (rechnung_ausfall, ab 12.08.) liess so ALLE Vorlagen eines neuen Kontos ausfallen.

// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { fb } from './fachbereich-begriffe.js?v=20261229e13';

export const DEFAULT_VORLAGE_SEEDS = [
  { name: 'Quittung Zuzahlung', vorlage_type: 'quittung_zuzahlung', is_default: true, content_json: { hinweis: 'Zuzahlung gemäß §32 Abs. 2 SGB V erhalten.', fusszeile: '' } },
  { name: 'Rechnung BG', vorlage_type: 'rechnung_bg', is_default: true, content_json: { betreff: 'Rechnung für Berufsgenossenschaft', zahlungsziel_tage: '30', fusszeile: '' } },
  { name: 'Rechnung Privat', vorlage_type: 'rechnung_privat', is_default: true, content_json: { get betreff() { return fb('Rechnung für physiotherapeutische Leistungen'); }, zahlungsziel_tage: '14', fusszeile: '' } },
  { name: 'Rechnung Eigenanteil', vorlage_type: 'rechnung_eigenanteil', is_default: true, content_json: { hinweis: 'Eigenanteil gemäß Heilmittelrichtlinien.', fusszeile: '' } },
  { name: 'Ausfallrechnung', vorlage_type: 'rechnung_ausfall', is_default: true, content_json: { betreff: 'Ausfallrechnung', zahlungsziel_tage: '14', hinweis: '', fusszeile: '' } },
  { name: 'Rechnung Selbstzahler', vorlage_type: 'rechnung_selbstzahler', is_default: true, content_json: { betreff: 'Selbstzahler-Rechnung', zahlungsziel_tage: '14', fusszeile: '' } },
  { name: 'Rechnung Sonder', vorlage_type: 'rechnung_sonder', is_default: true, content_json: { betreff: 'Rechnung Sonderkostenträger', fusszeile: '' } },
  { get name() { return fb('Rezeptvorderseite'); }, vorlage_type: 'rezeptvorderseite', is_default: true, content_json: { get praxis_zusatz() { return fb('Physiotherapie & Manuelle Therapie'); }, stempel_hinweis: 'Bitte Stempel beifügen' } },
  { name: 'RZG-Quittung', vorlage_type: 'rzg_quittung', is_default: true, content_json: { unterschrift_label: 'Empfang bestätigt:', hinweis: '', fusszeile: '' } },
];

/**
 * Saubere Zeilen fuer die fehlenden Typen (reine Funktion).
 * @param {string[]} missingTypes
 * @param {string} ownerId
 * @param {typeof DEFAULT_VORLAGE_SEEDS} [seeds]
 * @returns {Array<typeof DEFAULT_VORLAGE_SEEDS[number] & { owner_id: string }>}
 */
export function fehlendeSeedZeilen(missingTypes, ownerId, seeds = DEFAULT_VORLAGE_SEEDS) {
  return seeds.filter(s => missingTypes.includes(s.vorlage_type)).map(s => ({ ...s, owner_id: ownerId }));
}

/**
 * Erst gesammelt einfuegen; schlaegt das fehl, Zeile fuer Zeile wiederholen, damit
 * ein ungueltiger Typ die uebrigen nicht mitreisst. Gibt die fehlgeschlagenen Typen zurueck.
 * @param {{ from: (table: string) => any }} supabase
 * @param {Array<{ vorlage_type: string, [key: string]: any }>} rows
 * @param {(type: string, error: any) => void} [melde]
 * @returns {Promise<string[]>}
 */
export async function seedeVorlagen(supabase, rows, melde = (_type, _err) => {}) {
  if (!rows.length) return [];
  const { error } = await supabase.from('document_vorlagen').insert(rows);
  if (!error) return [];
  const fehlgeschlagen = [];
  for (const row of rows) {
    const { error: e } = await supabase.from('document_vorlagen').insert(row);
    if (e) { fehlgeschlagen.push(row.vorlage_type); melde(row.vorlage_type, e); }
  }
  return fehlgeschlagen;
}
