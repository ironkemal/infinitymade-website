/**
 * lead-felder.js — Geburtsdatum und Hausbesuch eines Patienten (leads).
 *
 * Reform S3.1 (29.09.2026): Beide Werte haben eine eigene Spalte
 * (leads.geburtsdatum, leads.hausbesuch), wurden aber von Formular,
 * Schnellerfassung und Backend nur in metadata geschrieben; Leser griffen
 * je nach Stelle auf das eine oder das andere zu. Ab jetzt schreiben alle
 * in die Spalte, gelesen wird hier zentral mit Rueckfall auf metadata
 * (Altbestand).
 */

/**
 * Spalte gewinnt; Leerstring/null faellt auf metadata zurueck.
 * @param {{ geburtsdatum?: string|null, metadata?: Record<string, any>|null }|null|undefined} lead
 * @returns {string|null}
 */
export function leadGeburtsdatum(lead) {
  return lead?.geburtsdatum || lead?.metadata?.geburtsdatum || null;
}

/**
 * Die Spalte hat DEFAULT false: alte Zeilen tragen false in der Spalte und
 * true in metadata. Deshalb reicht ein true aus einer der beiden Quellen.
 * @param {{ hausbesuch?: boolean|null, metadata?: Record<string, any>|null }|null|undefined} lead
 * @returns {boolean}
 */
export function leadHausbesuch(lead) {
  return lead?.hausbesuch === true || lead?.metadata?.hausbesuch === true;
}

/**
 * Fuehrt metadata beim Speichern zusammen, statt es neu aufzubauen.
 * @param {Record<string, any>|null|undefined} bestehend  aktuelle lead.metadata (oder null)
 * @param {Record<string, any>|null|undefined} formAnteil Schluessel, die das Formular verwaltet; null/undefined/'' = leeren
 * @param {string[]} [entferne] Schluessel, die jetzt in einer Spalte stehen (Altlast loeschen)
 * Unbekannte Schluessel (z. B. OCR-Felder) bleiben erhalten.
 * Gibt null zurueck, wenn nichts uebrig bleibt.
 * @returns {Record<string, any>|null}
 */
export function leadMetadataZusammenfuehren(bestehend, formAnteil, entferne = []) {
  const out = { ...(bestehend && typeof bestehend === 'object' ? bestehend : {}) };
  for (const k of entferne) delete out[k];
  for (const [k, v] of Object.entries(formAnteil || {})) {
    if (v === null || v === undefined || v === '') delete out[k];
    else out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * B-02 (#419): Normalisiert das Unterschriftsdatum der Ausfallvereinbarung (`leads.ausfallvereinbarung_am`).
 * Akzeptiert gültige ISO-Daten (JJJJ-MM-TT); Leerstring oder ungültige Werte -> null.
 * @param {unknown} wert
 * @returns {string|null}
 */
export function normalisiereAusfallvereinbarungDatum(wert) {
  if (typeof wert !== 'string') return null;
  const s = wert.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

/**
 * E17: abweichender Behandlungsort beim Hausbesuch (Heim, Kita, Schule), `leads.behandlungsort`.
 * Leer oder nur Leerzeichen -> null; die Spalte fasst 300 Zeichen.
 * @param {unknown} wert
 * @returns {string|null}
 */
export function normalisiereBehandlungsort(wert) {
  if (typeof wert !== 'string') return null;
  return wert.replace(/\s+/g, ' ').trim().slice(0, 300).trim() || null;
}

/**
 * Wohin beim Hausbesuch gefahren wird: der abweichende Ort, sonst die Wohnadresse.
 * @param {{ behandlungsort?: string|null, street?: string|null, plz?: string|null, city?: string|null }|null|undefined} lead
 * @returns {string} leer, wenn nichts hinterlegt ist
 */
export function besuchsort(lead) {
  return normalisiereBehandlungsort(lead?.behandlungsort)
    || [lead?.street, [lead?.plz, lead?.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}
