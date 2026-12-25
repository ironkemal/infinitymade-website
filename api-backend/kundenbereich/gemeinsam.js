/**
 * Kundenbereich: gemeinsames Handwerkszeug der Router (Fehlerklasse, Eingaben säubern, Hülle, Protokoll).
 * Erste Verwendung: ./router.js, ./konto.js, ./betreiber.js.
 */
import { findePatientendaten, PHI_HINWEIS } from '../lib/support-phi-sperre.js';

export class Antwort extends Error {
  /** @param {number} status @param {string} code @param {Record<string, unknown>} [mehr] */
  constructor(status, code, mehr = {}) { super(code); this.status = status; this.code = code; this.mehr = mehr; }
}
/** Supabase-Ergebnis auspacken; Fehlertexte (können Werte enthalten) nie weiterreichen. @param {any} r */
export const daten = (r) => { if (r.error) throw new Antwort(500, 'DATENBANKFEHLER', { intern: r.error.code || 'unbekannt' }); return r.data; };
/** @param {unknown} v @param {number} max */
export const text = (v, max) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max + 1) : '');
/** @param {unknown} v */
export const normMail = (v) => { const m = text(v, 254).toLowerCase(); return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(m) && m.length <= 254 ? m : ''; };
/** Strenger für das offene Netz: „x1,opfer@…“ ginge sonst an „opfer@…“ (guvenlik S-107). @param {unknown} v */
export const netzMail = (v) => { const m = normMail(v); return /^[a-z0-9._+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(m) ? m : ''; };
/** Einzeiler aus dem Netz: ohne Steuer- und Richtungszeichen. @param {unknown} v @param {number} max */
export const zeile = (v, max) => text(v, max * 2).replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export const FACHBEREICH = new Set(['podologie', 'physiotherapie', 'ergotherapie', 'logopaedie', 'interdisziplinaer']);
/** Nur die Kampagnen-Kennung des Links (utm_*), gelesen aus dem Referer, den der Browser ohnehin schickt (§ 25 TDDDG). @param {unknown} referer @param {string} basisUrl */
export function kampagneAus(referer, basisUrl) {
  let u; try { u = new URL(String(referer || '')); } catch { return null; }
  if (u.origin !== basisUrl) return null;
  const k = ['utm_source', 'utm_medium', 'utm_campaign'].map((n) => (u.searchParams.get(n) || '').toLowerCase().replace(/[^a-z0-9 ._-]+/g, ' ').trim().slice(0, 38)).filter(Boolean).join(' / ');
  return k || null;
}
/** Gemeinsame Hülle: kein Cache, Fehler ohne Text. @param {(req: any, res: any) => Promise<any>} fn */
export const huelle = (fn) => async (/** @type {any} */ req, /** @type {any} */ res) => {
  res.set('Cache-Control', 'no-store');
  try { await fn(req, res); } catch (e) {
    const a = e instanceof Antwort ? e : new Antwort(500, 'INTERNER_FEHLER', { intern: /** @type {any} */ (e)?.code || /** @type {any} */ (e)?.name });
    if (a.status >= 500) console.error('[kundenbereich]', a.code, a.mehr.intern);
    const { intern: _intern, ...mehr } = a.mehr;
    if (!res.headersSent) res.status(a.status).json({ error: a.code, ...mehr });
  }
};
/** @param {any} ops @param {string | null} customerId @param {string | null} zugangId @param {string} aktion @returns {Promise<boolean>} false = nicht geschrieben */
export async function protokoll(ops, customerId, zugangId, aktion) {
  const { error } = await ops.from('ops_kunden_log').insert({ customer_id: customerId, zugang_id: zugangId, aktion });
  if (error) console.error('[kundenbereich] log', error.code);
  return !error;
}

/** @param {any[]} teile */
export const ohnePatienten = (teile) => { const t = findePatientendaten(teile); if (t.treffer) throw new Antwort(422, 'PATIENTENDATEN', { hinweis: PHI_HINWEIS }); };
