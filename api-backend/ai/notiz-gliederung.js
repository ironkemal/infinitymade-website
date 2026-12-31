/**
 * notiz-gliederung.js — prüft ohne KI, ob eine gekürzte und gegliederte Notiz nur Gesagtes enthält (31.12.2026).
 *
 * Warum: Kürzen darf weglassen, notiz-pruefung.js verbietet genau das. Hier gilt deshalb eine andere Regel (legal-de, guvenlik S-111):
 * Ein Punkt ist nur gültig, wenn seine Wörter in derselben Reihenfolge in den genannten Sätzen stehen. Und aus jedem Satzteil,
 * den er benutzt, müssen alle Zahlen, Seiten, Verneinungen und Gegensatzwörter mitkommen: aus „keine Schmerzen links“ wird nie „Schmerzen“.
 * Ungültige Punkte fallen weg, sie werden nie repariert. Was an kritischen Angaben fehlt, wird der Praxis genannt.
 * Alles arbeitet auf dem maskierten Text. Erste Verwendung: tasks/notiz-korrektur.js (modus „gliedern“).
 */
import { FUELLWOERTER, FUNKTIONSWOERTER, aehnlich, kritischeAngaben, norm } from './notiz-pruefung.js';

/** Ohne Diagnose, Vorgeschichte und Medikation: Die Zuordnung dorthin wäre schon eine Deutung. */
export const GLIEDER_ABSCHNITTE = Object.freeze(['Maßnahmen', 'Reaktion', 'Besonderheiten', 'Ziel', 'Hilfsmittel', 'Eigenübungen', 'Beschwerden und Einschränkungen', 'Messung und Tests', 'Nächste Behandlung']);
/** Ein Ziel steht nur da, wenn eines genannt wurde. */
const RE_ZIEL = /\b(?:ziel\w*|soll\w*|moechte\w*|will|wollen|wuensch\w*|damit|wieder|erreich\w*)\b/;
/** Kippen den Sinn, zählen in notiz-pruefung.js aber nicht als kritisch. */
const RE_WENDE = /^(?:weg|verschwunden|vorbei|abgeklungen|kaum|besser|schlechter|verbessert|verschlechtert|verdacht|vermutlich|vielleicht|eventuell|evtl|fraglich|moeglicherweise|abgebrochen|abgelehnt|verweigert\w*|nur|fast|frueher|damals|vor|nach|seit|bis|falls|wenn)$/;
const RE_PLATZHALTER = /⟦[A-Z_]+_[a-f0-9]{32}_[1-9][0-9]*⟧/g;
const RE_TOKEN = /⟦[^⟧]*⟧|\p{L}\d{2}\.\d{1,2}|\d+(?:[.,:/]\d+)*|[\p{L}\p{M}]+|%|°/gu;
const RE_GRENZE = /[,;:]|\s[–-]\s|(?<!\p{L})(?:und|aber|jedoch|dafür|sondern|während|obwohl|trotz)(?!\p{L})/giu;

/** @param {string} text @returns {string[]} */
export function saetze(text) {
  // „z. B.“, „10. Behandlung“ und „Dr. …“ beenden keinen Satz: davor muss ein Wort mit vier Buchstaben, eine Klammer oder ein Platzhalter stehen.
  return String(text || '').split(/\n+|(?<=(?:\p{L}{4}|[)⟧%°])[.!?]+)\s+|(?<=[!?])\s+/u).map((s) => s.trim()).filter(Boolean);
}

/** @typedef {{ t: string, k: string, teil: number }} Token  k: kritischer Schlüssel oder leer · teil: laufender Satzteil */

/** Tokens eines Texts samt Satzteil. @param {string} text @param {number} [ab] @returns {Token[]} */
function tokens(text, ab = 0) {
  /** @type {Token[]} */
  const aus = [];
  const grenzen = [...text.matchAll(RE_GRENZE)].filter((g) => !(/[,:]/.test(g[0]) && /\d$/.test(text.slice(0, g.index)) && /^\d/.test(text.slice((g.index || 0) + 1)))).map((g) => g.index || 0);
  for (const m of text.matchAll(RE_TOKEN)) {
    const teil = ab + grenzen.filter((g) => g <= (m.index || 0)).length;
    if (m[0].startsWith('⟦')) { aus.push({ t: m[0], k: '', teil }); continue; }
    const t = norm(m[0]);
    // Einheiten zählen einzeln („E:min“), damit „20 Minuten“ als Zahl und Einheit zusammenbleiben muss.
    const k = /\d/.test(t) ? t : kritischeAngaben(m[0]).join('|') || (RE_WENDE.test(t) ? `W:${t}` : '');
    aus.push({ t, k, teil });
  }
  return aus;
}

/** Überspringbar im Punkt: ohne eigenen Inhalt. @param {Token} x */
const leer = (x) => !x.k && FUNKTIONSWOERTER.has(x.t);

/**
 * Stellen der Punktwörter in der Quelle, streng in Reihenfolge; null = etwas ist neu oder verstellt.
 * @param {Token[]} punkt @param {Token[]} quelle
 */
function stellen(punkt, quelle) {
  const treffer = [];
  let i = 0;
  for (const p of punkt) {
    if (leer(p)) continue;
    while (i < quelle.length && !(p.k ? p.k === quelle[i].k : p.t.startsWith('⟦') ? p.t === quelle[i].t : !quelle[i].k && !quelle[i].t.startsWith('⟦') && aehnlich(p.t, quelle[i].t))) i++;
    if (i >= quelle.length) return null;
    treffer.push(i++);
  }
  return treffer;
}

/** Aus jedem benutzten Satzteil müssen alle kritischen Angaben dabei sein. @param {number[]|null} treffer @param {Token[]} quelle */
function vollstaendig(treffer, quelle) {
  if (!treffer?.length) return false;
  const da = new Set(treffer), benutzt = new Set(treffer.map((i) => quelle[i].teil));
  return quelle.every((x, i) => !x.k || !benutzt.has(x.teil) || da.has(i));
}

/**
 * @param {string} gesendet maskierter Text
 * @param {unknown} antwort { punkte: [{ abschnitt, text, saetze: number[] }] }
 * @returns {null | { gut: Array<{ index: number, abschnitt: string, saetze: number[] }>, fehlt: string[] }} null = Form falsch oder nichts Gültiges
 */
export function pruefeGliederung(gesendet, antwort) {
  const a = /** @type {any} */ (antwort);
  if (!a || typeof a !== 'object' || Array.isArray(a) || Object.keys(a).join() !== 'punkte' || !Array.isArray(a.punkte) || !a.punkte.length || a.punkte.length > 30) return null;
  const liste = saetze(gesendet);
  let ab = 0;
  const quelle = liste.map((s) => { const t = tokens(s, ab); ab = (t.at(-1)?.teil ?? ab) + 1; return t; });
  /** @type {Set<number>} */
  const benutzteTeile = new Set();
  const gut = [];
  for (let index = 0; index < a.punkte.length; index++) {
    const p = a.punkte[index];
    if (!p || typeof p !== 'object' || Object.keys(p).sort().join() !== 'abschnitt,saetze,text') return null;
    if (typeof p.text !== 'string' || !Array.isArray(p.saetze)) return null;
    const nummern = [...new Set(p.saetze)];
    if (!GLIEDER_ABSCHNITTE.includes(p.abschnitt) || !p.text.trim() || p.text.length > 400 || /[\n:]/.test(p.text.replace(/\d:\d/g, ''))) continue;
    if (!nummern.length || nummern.length > 3 || nummern.some((n) => !Number.isInteger(n) || n < 1 || n > liste.length)) continue;
    nummern.sort((x, y) => x - y);
    if (p.abschnitt === 'Ziel' && !nummern.some((n) => RE_ZIEL.test(norm(liste[n - 1])))) continue;
    const q = nummern.flatMap((n) => quelle[n - 1]), punkt = tokens(p.text);
    // Von vorn und von hinten zuordnen: Steht ein Wort zweimal da, kann nur eine der beiden Stellen vollständig sein.
    const vorn = stellen(punkt, q);
    const hinten = stellen([...punkt].reverse(), [...q].reverse())?.map((i) => q.length - 1 - i) || null;
    const wahl = [vorn, hinten].find((t) => vollstaendig(t, q));
    if (!wahl) continue;
    wahl.forEach((i) => benutzteTeile.add(q[i].teil));
    gut.push({ index, abschnitt: p.abschnitt, saetze: nummern });
  }
  if (!gut.length) return null;
  const inhalt = (/** @type {Token} */ x) => x.k || !(FUNKTIONSWOERTER.has(x.t) || FUELLWOERTER.has(x.t));
  const fehlt = liste.filter((_, i) => {
    const teile = new Set(quelle[i].filter(inhalt).map((x) => x.teil));
    return [...teile].some((t) => !benutzteTeile.has(t) && quelle[i].some((x) => x.teil === t && x.k)) || (teile.size > 0 && ![...teile].some((t) => benutzteTeile.has(t)));
  });
  return { gut, fehlt };
}

/** Platzhalter eines Texts, für die Rückübersetzung der „fehlt“-Sätze. @param {string} text @param {Record<string, string>} map */
export const klartext = (text, map) => text.replace(RE_PLATZHALTER, (p) => map[p] ?? p);
