// @ts-check
/**
 * arztstempel.js — was außer dem Namen auf dem Arztstempel steht: LANR, BSNR, Telefon, Fax, Anschrift.
 *
 * Grund (Kemal 31.12.2026): Fehlt oben eine der beiden Nummern, steht sie oft noch einmal im Stempel. Und ein neuer Arzt soll
 * mit Telefon und Anschrift ins Register, ohne dass jemand sie abtippt.
 * Es zählt nur sicher Gelesenes. Eine Nummer ohne Beschriftung gilt nur, wenn sie allein in ihrer Zeile steht.
 */
// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf
import { isValidLanr } from './lanr-pruefung.js?v=20260929r';

/** @typedef {{ lanr?: string, bsnr?: string, telefon?: string, fax?: string, adresse?: string }} Stempel */

const NUMMER = String.raw`(\+?\d[\d ()/.-]{4,20}\d)`;

/** @param {string} t @param {RegExp} vor */
function rufnummer(t, vor) {
  const m = t.match(new RegExp(vor.source + String.raw`[^\d+]{0,4}` + NUMMER, 'iu'));
  if (!m) return '';
  const wert = m[1].replace(/\s*([/-])\s*/g, '$1').replace(/\s+/g, ' ').trim(), n = wert.replace(/\D/g, '').length;
  return n >= 6 && n <= 14 && /^[0+]/.test(wert) ? wert : '';
}

/**
 * @param {{ text: string, sicher: number }[]} zeilen von oben nach unten
 * @param {(plz: string, ort: string) => Promise<string>} ortZu amtlicher Ort, oder '' wenn er nicht passt
 * @returns {Promise<Stempel>}
 */
export async function stempelAus(zeilen, ortZu) {
  /** @type {Stempel} */ const aus = {};
  const gut = zeilen.map((z) => (z.sicher >= 0.9 ? z.text.replace(/\s+/g, ' ').trim() : ''));
  /** @type {string[]} */ const allein = [];
  for (const t of gut) {
    const la = t.match(/\bLANR\D{0,3}(\d{9})(?!\d)/i)?.[1], bs = t.match(/\b(?:BSNR|Betriebsst\S*)\D{0,6}(\d{9})(?!\d)/i)?.[1];
    if (la && isValidLanr(la)) aus.lanr ??= la;
    if (bs) aus.bsnr ??= bs;
    if (/^\d{9}$/.test(t)) allein.push(t);
    aus.telefon ||= rufnummer(t, /\b(?:Tel(?:efon)?|Fon|Ruf|Phone)(?![a-z])/);
    aus.fax ||= rufnummer(t, /\b(?:Tele)?fax(?![a-z])/);
  }
  // Die meisten Praxisprogramme drucken die Betriebsstättennummer unbeschriftet über den Namen.
  if (!aus.bsnr && allein.length === 1 && allein[0] !== aus.lanr) aus.bsnr = allein[0];
  for (const [i, t] of gut.entries()) {
    const m = t.match(/^(?:(.+?)[,;•·]? )?(?:D-?)?(\d{5}) ?(\p{Lu}[\p{L} .()/-]{2,30})$/u), ort = m && await ortZu(m[2], m[3]);
    if (!m || !ort) continue;
    const strasse = [m[1], gut[i - 1]].find((s) => s && /^\p{L}[\p{L} .'-]*\d{1,4} ?[a-z]?(?: ?[-/] ?\d{1,4} ?[a-z]?)?$/iu.test(s) && !/\b(?:tel|fax|fon)/i.test(s));
    // Ohne Straße nützt die Anschrift niemandem.
    if (strasse) aus.adresse = `${strasse.replace(/(\p{L})(\d)/u, '$1 $2')}, ${m[2]} ${ort}`;
    break;
  }
  for (const k of /** @type {(keyof Stempel)[]} */ (Object.keys(aus))) if (!aus[k]) delete aus[k];
  return aus;
}

// ─── Bis zum Speichern merken ───────────────────────────────────────────────

/** @type {{ lanr: string, kontakt: Stempel } | null} */ let gemerkt = null;

/** Kontakt vom Stempel zur gelesenen LANR merken und unter dem Arztnamen zeigen. Ohne LANR gibt es nichts, woran er hinge. @param {any} [arzt] */
export function merkeArztKontakt(arzt) {
  document.getElementById('rzArztKontakt')?.remove();
  const { telefon, fax, adresse } = arzt?.stempel || {}, kontakt = Object.fromEntries(Object.entries({ telefon, fax, adresse }).filter(([, w]) => w));
  gemerkt = arzt?.lanr && Object.keys(kontakt).length ? { lanr: arzt.lanr, kontakt } : null;
  const feld = document.getElementById('rzArztName');
  if (!gemerkt || !feld) return;
  const hinweis = document.createElement('div'), text = document.createElement('span'), weg = document.createElement('button');
  hinweis.id = 'rzArztKontakt';
  hinweis.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin-top:6px;font-size:12px;line-height:17px;color:var(--text-muted);';
  text.textContent = `Vom Stempel, wird beim Arzt ergänzt: ${[adresse, telefon && `Tel. ${telefon}`, fax && `Fax ${fax}`].filter(Boolean).join(' · ')}`;
  weg.type = 'button'; weg.className = 'btn-ghost'; weg.textContent = 'Nicht übernehmen'; weg.style.cssText = 'font-size:12px;padding:6px 10px;';
  weg.addEventListener('click', () => { gemerkt = null; hinweis.remove(); });
  hinweis.append(text, weg);
  (feld.closest('.arzt-plus-wrap') || feld).after(hinweis);
}

/**
 * Was beim Speichern ans Register mitgeht. Nur Leeres wird ergänzt: Der Server nähme bei gleicher LANR sonst das Neuere, und ein
 * Lesefehler ersetzte eine von Hand gepflegte Telefonnummer.
 * @param {string} lanr @param {any[] | null} aerzte Register, `null` wenn es nicht geladen ist: dann lieber nichts @returns {Stempel}
 */
export function arztKontaktFuer(lanr, aerzte) {
  if (!aerzte || !gemerkt || gemerkt.lanr !== lanr) return {};
  const da = aerzte.filter((a) => String(a.lanr || '').trim() === lanr);
  return Object.fromEntries(Object.entries(gemerkt.kontakt).filter(([k]) => !da.some((a) => String(a[k] || '').trim())));
}
