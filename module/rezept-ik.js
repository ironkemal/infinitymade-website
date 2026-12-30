// @ts-check
/**
 * rezept-ik.js — „IK des Leistungserbringers“ in der Verordnungsmaske.
 *
 * Das Feld füllt laut Vordruckerläuterung die Praxis, nicht der Arzt; im Barcode steht es nicht. Die IK kommt deshalb
 * immer aus den eigenen Einstellungen, nie vom Scan (gkv-302, 30.12.2026). Reihenfolge wie in der Kassendatei
 * (`abrechnung.routes.js`): erst das hinterlegte Zertifikat, dann das Praxisprofil. Fehlt beides, sagt das Feld,
 * wo die Nummer eingetragen wird; bis dahin blieb es wortlos leer.
 */
const FEHLT = 'Noch keine IK hinterlegt. Bitte unter Einstellungen › Krankenkasse eintragen, dann steht sie hier automatisch.';

/** @type {{ ownerId: string, ik: string } | null} nur ein Treffer wird gemerkt, eine fehlende IK kann jederzeit dazukommen */
let gemerkt = null;

/**
 * @param {any} supabase
 * @param {{ getOwnerId?: () => string | null, getProfile?: () => any }} ctx
 * @returns {Promise<string | null>} '' = keine hinterlegt · null = nicht feststellbar (dann kein Hinweis)
 */
export async function praxisIk(supabase, ctx) {
  const ownerId = ctx?.getOwnerId?.();
  if (!ownerId) return null;
  if (gemerkt?.ownerId === ownerId) return gemerkt.ik;
  // maybeSingle: ohne Zertifikat gibt es keine Zeile, .single() wäre ein 406.
  const zert = await supabase.from('terapeut_zertifikat').select('ik_nummer').eq('owner_id', ownerId).maybeSingle();
  const zertIk = String(zert.data?.ik_nummer || '').trim();
  if (zertIk) { gemerkt = { ownerId, ik: zertIk }; return zertIk; }
  const eigen = ctx?.getProfile?.();
  if (eigen?.id === ownerId || !eigen?.id) return String(eigen?.ik_number || '').trim() || (zert.error ? null : '');
  // Mitarbeitende: Die IK steht im Profil der Praxis, nicht im eigenen.
  const { data, error } = await supabase.from('profiles').select('ik_number').eq('id', ownerId).maybeSingle();
  return String(data?.ik_number || '').trim() || (error || zert.error || !data ? null : '');
}

/** @param {HTMLElement} feld @param {string} text */
function hinweis(feld, text) {
  let el = document.getElementById('rzIkHinweis');
  if (!el) {
    if (!text) return;
    el = document.createElement('div'); el.id = 'rzIkHinweis'; el.setAttribute('role', 'status');
    el.style.cssText = 'font-size:12px;color:var(--text-muted);margin-top:4px;max-width:320px;';
    feld.after(el);
  }
  el.textContent = text; el.hidden = !text;
}

const HERKUNFT = 'Aus Ihren Einstellungen (Krankenkasse), nicht vom Scan.';

/** Unter dem Feld sagen, woher die Nummer kommt, und warnen, wenn auf dem Papier eine andere steht. @param {HTMLInputElement} feld */
function erklaere(feld) {
  const anders = ikAbweichung(feld.dataset.papier, feld.value);
  hinweis(feld, anders ? `${anders} Falls Ihre IK nicht stimmt: Einstellungen › Krankenkasse.` : feld.value.trim() && feld.dataset.auto === '1' ? HERKUNFT : '');
}

/** IK, die beim Scan auf dem Papier stand: nur zum Vergleich, sie wird nie eingetragen. @param {string | undefined} ik */
export function merkeIkVomPapier(ik) {
  const feld = /** @type {HTMLInputElement | null} */ (document.getElementById('rzIkLE'));
  if (!feld || !ik) return;
  feld.dataset.papier = ik;
  if (feld.value.trim()) erklaere(feld);
}

/** Eigene IK eintragen, solange niemand etwas anderes hineingeschrieben hat. @param {any} supabase @param {any} ctx */
export async function ikVorbelegen(supabase, ctx) {
  const feld = /** @type {HTMLInputElement | null} */ (document.getElementById('rzIkLE'));
  if (!feld) return;
  delete feld.dataset.papier;   // gehört zur vorherigen Verordnung
  const vonHand = () => !!feld.value.trim() && feld.dataset.auto !== '1';
  if (vonHand()) { hinweis(feld, ''); return; }
  const ik = await praxisIk(supabase, ctx);
  if (vonHand()) return;   // während der Abfrage getippt
  if (ik) { feld.value = ik; feld.dataset.auto = '1'; }
  if (ik === '') hinweis(feld, FEHLT); else erklaere(feld);
}

/** @param {string | undefined} papier IK vom Papier @param {string | undefined} eigen @returns {string} Warnung oder '' */
export function ikAbweichung(papier, eigen) {
  const nr = (/** @type {string | undefined} */ t) => String(t || '').replace(/\D/g, '');
  return nr(papier) && nr(eigen) && nr(papier) !== nr(eigen)
    ? `Auf dem Papier steht eine andere IK des Leistungserbringers (${nr(papier)}). Eingetragen bleibt die IK Ihrer Praxis (${nr(eigen)}).` : '';
}
