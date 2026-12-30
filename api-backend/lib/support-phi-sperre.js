/**
 * support-phi-sperre.js — Support-Anfragen ohne Patientendaten (DSGVO-Audit B-06, guvenlik S-87, 09.12.2026).
 *
 * Warum: Support-Tickets und Plan-Anfragen gehen an Praxura (Ops-Projekt). Bei der Box ist Praxura dafür
 * Verantwortlicher und **kein** Auftragsverarbeiter (Rollenmatrix, K10) — das trägt nur, wenn keine
 * Patientendaten mitkommen. Der UI-Hinweis allein schützt nicht vor Versehen. Diese Sperre weist zurück:
 *   - Krankenversichertennummer (Buchstabe + 9 Ziffern),
 *   - ein als Geburtsdatum markiertes Datum („geb.“, „geboren“, „Geburtsdatum“ … + Datum),
 *   - Vor- und Nachname aus der Patientenkartei der **eigenen** Praxis (beide Reihenfolgen) sowie
 *     Anrede + Nachname („Frau Müller“, „Hr. Müller“).
 * Grenze (bewusst so benannt, guvenlik S-87): Das ist ein Schutz gegen Versehen, kein Beweis, dass ein Text
 * frei von Patientendaten ist (Diagnosen, Adressen, Tippfehler bleiben möglich). Im Übrigen schließen die
 * Support-Bedingungen Patientendaten vertraglich aus.
 *
 * Datenschutz der Prüfung selbst: Namen werden nur im Speicher verglichen (keine Abfrage mit Textstücken,
 * kein Cache, keine Weitergabe). Ein Treffer wird nie geloggt oder zurückgegeben, nur seine Art.
 *
 * Erste Verwendung: api-backend/routes/support.js (alle Schreibwege: SaaS, Box-Relay, Zentral-Eingang der Box).
 */

const SEITE = 1000;
const MIN_NAME = 3;
const MAX_SEITEN = 200;   // 200 000 Patient:innen; darüber fail-closed statt Endlosschleife

/** Kleinbuchstaben, Umlaute ausgeschrieben, nur Buchstaben/Ziffern, einfache Leerzeichen. */
export function normalisiere(text) {
  return ` ${String(text ?? '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

const KVNR = /(^|[^A-Za-z0-9])[A-Za-z][0-9]{9}(?![0-9])/;
const DATUM = String.raw`(\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{2,4}|\d{4}-\d{2}-\d{2})`;
const GEBURTSDATUM = new RegExp(String.raw`(geb\.?|geboren|geburtsdatum|geb\.?-?datum|geburtstag|geb\.?\s*am|\*)\s*(am|:|vom)?\s*` + DATUM, 'i');
const ANREDEN = ['frau', 'herr', 'hr', 'fr', 'herrn', 'patient', 'patientin'];

/**
 * Baut aus Kartei-Zeilen die Suchphrasen (bereits normalisiert, mit Rand-Leerzeichen).
 * @param {Array<{ first_name?: string|null, last_name?: string|null, rufname?: string|null, title?: string|null }>} zeilen
 * @returns {string[]}
 */
export function namensPhrasen(zeilen) {
  /** @type {Set<string>} */
  const out = new Set();
  for (const z of zeilen || []) {
    const v = normalisiere(z?.first_name).trim();
    const n = normalisiere(z?.last_name).trim();
    for (const vor of [v, normalisiere(z?.rufname).trim()]) {
      if (vor.length < MIN_NAME || n.length < MIN_NAME) continue;
      out.add(` ${vor} ${n} `);
      out.add(` ${n} ${vor} `);
    }
    if (n.length >= MIN_NAME) for (const a of ANREDEN) out.add(` ${a} ${n} `);
    const t = normalisiere(z?.title).trim();
    if (t.includes(' ') && t.length >= 2 * MIN_NAME + 1) out.add(` ${t} `);
  }
  return [...out];
}

/**
 * Reine Prüfung. Gibt nur die Art des Treffers zurück, nie den Treffer.
 * @param {Array<unknown>} texte  Betreff, Text, Werte des technischen Kontexts
 * @param {string[]} [phrasen]    aus namensPhrasen()
 * @returns {{ treffer: false } | { treffer: true, art: 'kvnr' | 'geburtsdatum' | 'patientenname' }}
 */
export function findePatientendaten(texte, phrasen = []) {
  const roh = (texte || []).filter((t) => typeof t === 'string' && t).join('\n');
  if (!roh) return { treffer: false };
  if (KVNR.test(roh)) return { treffer: true, art: 'kvnr' };
  if (GEBURTSDATUM.test(roh)) return { treffer: true, art: 'geburtsdatum' };
  if (phrasen.length) {
    const norm = normalisiere(roh);
    for (const p of phrasen) if (norm.includes(p)) return { treffer: true, art: 'patientenname' };
  }
  return { treffer: false };
}

/**
 * Liest die Namen der Patientenkartei **einer** Praxis seitenweise (PostgREST liefert höchstens 1000 Zeilen je
 * Abfrage, auf der Box ggf. weniger) und gleicht die Anzahl ab. Wirft bei Fehler oder unvollständigem Lesen (fail-closed).
 * @param {any} supabase  serverseitiger Client
 * @param {string} tenantId  Inhaber-ID (leads.owner_id)
 */
export async function ladePatientenPhrasen(supabase, tenantId) {
  if (!supabase || !tenantId) throw new Error('PHI_SPERRE_OHNE_KONTEXT');
  /** @type {any[]} */
  const zeilen = [];
  let gesamt = null;
  for (let seite = 0; seite < MAX_SEITEN; seite += 1) {
    const von = zeilen.length;
    const { data, error, count } = await supabase
      .from('leads')
      .select('first_name, last_name, rufname, title', seite === 0 ? { count: 'exact' } : undefined)
      .eq('owner_id', tenantId)
      .order('id', { ascending: true })
      .range(von, von + SEITE - 1);
    if (error) throw new Error('PHI_SPERRE_LESEN');
    if (seite === 0) gesamt = typeof count === 'number' ? count : null;
    // Erst bei leerer Seite aufhören (onprem O-275): die Box kann PGRST_DB_MAX_ROWS kleiner als 1000 setzen,
    // dann wäre „weniger als eine volle Seite“ kein Ende, sondern eine stille Lücke (fail-open).
    if (!data || data.length === 0) {
      if (gesamt !== null && zeilen.length < gesamt) throw new Error('PHI_SPERRE_UNVOLLSTAENDIG');
      return namensPhrasen(zeilen);
    }
    zeilen.push(...data);
  }
  throw new Error('PHI_SPERRE_ZU_GROSS');
}

export const PHI_HINWEIS = 'Bitte entfernen Sie Namen, Versichertennummern und Geburtsdaten von Patient:innen. Für Rückfragen zu einem Fall nennen Sie z. B. die Terminnummer.';
