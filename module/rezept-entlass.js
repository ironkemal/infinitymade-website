/**
 * rezept-entlass.js — Entlassmerkmal der Verordnung für Physio, Ergo und Logopädie (Anlage 1 TP5).
 * Podologie hat einen eigenen Abrechnungsweg und bleibt außen vor.
 * Reine Funktionen: Formular-HTML und Formularwerte -> Feldpaar für Confirm/PATCH.
 *
 * Verdrahtet in module/verordnung-maske.js (Container #rzEntlassWrap). Die Spalten entstehen erst mit
 * Migration 0112; `entlassMaskeAktualisieren` erkennt das selbst (Spalten-Abfrage, 42703 = Schema fehlt)
 * und bleibt dann unsichtbar und sendet nichts. Solange `schemaAktiv` false ist, liefert alles leer.
 * Server-Validierung: api-backend/lib/rezept-felder.js entlassFelderAusRezept (gleiche Regeln).
 * Ergotherapie zusätzlich: wer verordnet hat (`verordner_art`, Migration 0196), mit Hinweis zu zahnärztlichen und
 * psychotherapeutischen Verordnungen (E11b). Der Server lehnt die zahnärztliche Kassenverordnung ab.
 * NULL = ungeprüft und wird nie zu false gemacht (PHYSIO_ENTLASSMERKMAL_UNGEKLAERT bleibt sperrend).
 */

const STICHTAG = /^\d{4}-\d{2}-\d{2}$/;

/** Schreibweisen der Maske und der Praxis-Sektoren → Bereiche mit Entlassfrage. */
const MIT_ENTLASS = new Set(['physio', 'physiotherapy', 'ergo', 'ergotherapie', 'stimme', 'logo', 'logopaedie']);

const istErgoBereich = (/** @type {unknown} */ b) => b === 'ergo' || b === 'ergotherapie';

/**
 * Hinweis zur verordnenden Praxis. Zahnärztlich: HeilM-RL Zahnärzte § 2 Abs. 1 und 3. Psychotherapeutisch: Praxisinformation
 * der KBV (Juli 2025) nennt PS1 bis PS4 und EN1, bei EN1 ohne die motorisch-funktionelle Behandlung. Nur Zahnärzte sperren.
 * @param {string} art @param {{ diagnosegruppe?: string, heilmittel?: string, kasse?: boolean }} [rx]
 * @returns {string} '' = nichts zu sagen
 */
export function verordnerHinweis(art, { diagnosegruppe = '', heilmittel = '', kasse = true } = {}) {
  if (!kasse) return '';
  if (art === 'zahnarzt') return 'Zahnärztliche Praxen dürfen zulasten der Krankenkasse keine Ergotherapie verordnen. Bitte eine ärztliche Verordnung anfordern.';
  if (art !== 'psychotherapeut') return '';
  const dg = diagnosegruppe.trim().toUpperCase();
  if (dg && !['PS1', 'PS2', 'PS3', 'PS4', 'EN1'].includes(dg)) return `Psychotherapeutische Praxen verordnen Ergotherapie bei PS1 bis PS4 und EN1. Bitte ${dg} mit der verordnenden Praxis klären.`;
  if (dg === 'EN1' && /motorisch-funktion/i.test(heilmittel)) return 'Bei EN1 ist die motorisch-funktionelle Behandlung für psychotherapeutische Praxen nicht vorgesehen. Bitte mit der verordnenden Praxis klären.';
  return '';
}

const HILFE = 'Ja, wenn „Entlassmanagement“ aufgedruckt ist oder im Statusfeld am Ende 04 oder 14 steht. Sonst Nein. Vor der Abrechnung ist eine Antwort Pflicht.';

/**
 * Beide Fristen aus dem Entlassdatum (HeilM-RL § 16a (3)); der Entlasstag zählt nicht.
 * @param {string | null | undefined} datum
 * @returns {string} '' ohne gültiges Datum
 */
export function entlassFristenText(datum) {
  const roh = String(datum || '').slice(0, 10);
  const start = STICHTAG.test(roh) ? Date.parse(`${roh}T00:00:00Z`) : NaN;
  if (Number.isNaN(start)) return '';
  const tag = (/** @type {number} */ n) => new Date(start + n * 86400000).toISOString().slice(0, 10).split('-').reverse().join('.');
  return `Beginn bis ${tag(7)} · letzte Behandlung bis ${tag(12)}`;
}

/**
 * @param {boolean | null | undefined} [wert]
 * @returns {'ja'|'nein'|''} Auswahlwert aus gespeichertem Merkmal (null -> '' = nicht geprüft)
 */
export function merkmalZuAuswahl(wert) {
  if (wert === true) return 'ja';
  if (wert === false) return 'nein';
  return '';
}

/**
 * Formularwerte -> Feldpaar. `{}` wenn Schema nicht aktiv (Felder bleiben unberührt).
 * @param {{auswahl?:''|'ja'|'nein'|string, datum?:string}} [werte]
 * @param {{schemaAktiv?:boolean, istBlanko?:boolean}} [opt]
 * @returns {{ok:true, felder:object}|{ok:false, meldung:string}}
 */
export function entlassFelderAusFormular(werte = {}, { schemaAktiv = false, istBlanko = false } = {}) {
  if (!schemaAktiv) return { ok: true, felder: {} };
  const auswahl = werte.auswahl || '';
  const datum = String(werte.datum || '').trim();
  if (auswahl === 'ja') {
    if (!STICHTAG.test(datum) || Number.isNaN(Date.parse(`${datum}T00:00:00Z`))) {
      return { ok: false, meldung: 'Bitte ein gültiges Entlassdatum angeben.' };
    }
    if (istBlanko) return { ok: false, meldung: 'Blankoverordnung und Entlassmanagement dürfen nicht kombiniert werden.' };
    return { ok: true, felder: { entlassmanagement: true, entlassungsdatum: datum } };
  }
  if (auswahl === 'nein') return { ok: true, felder: { entlassmanagement: false, entlassungsdatum: null } };
  return { ok: true, felder: { entlassmanagement: null, entlassungsdatum: null } };
}

/**
 * HTML-Block für die Verordnungsmaske; leer, solange das Schema nicht aktiv ist.
 * @param {{ entlassmanagement?: boolean | null, entlassungsdatum?: string | null, verordner_art?: string | null }} [werte]
 * @param {{ schemaAktiv?: boolean, ergo?: boolean }} [opt]  `ergo` = Frage „Verordnet von“ sichtbar
 */
export function entlassFeldHtml({ entlassmanagement = null, entlassungsdatum = null, verordner_art = null } = {}, { schemaAktiv = false, ergo = false } = {}) {
  if (!schemaAktiv) return '';
  const a = merkmalZuAuswahl(entlassmanagement);
  const opt = (/** @type {string} */ v, /** @type {string} */ t) => `<option value="${v}"${a === v ? ' selected' : ''}>${t}</option>`;
  const von = (/** @type {string} */ v, /** @type {string} */ t) => `<option value="${v}"${(verordner_art || '') === v ? ' selected' : ''}>${t}</option>`;
  const datum = a === 'ja' && entlassungsdatum ? String(entlassungsdatum).slice(0, 10) : '';
  const leise = 'font-size:12px;color:var(--text-muted);margin-top:4px;';
  return `<div class="form-group"><label for="rzEntlass">Entlassmanagement?</label>
<select id="rzEntlass" aria-describedby="rzEntlassHilfe">${opt('', 'Nicht geprüft')}${opt('ja', 'Ja')}${opt('nein', 'Nein')}</select>
<div id="rzEntlassHilfe" style="${leise}">${HILFE}</div></div>
<div class="form-group"><label for="rzEntlassDatum">Entlassdatum</label>
<input type="date" id="rzEntlassDatum" value="${datum}"${a === 'ja' ? '' : ' disabled'}>
<div id="rzEntlassFristen" aria-live="polite" style="${leise}">${entlassFristenText(datum)}</div></div>
<div class="form-group" id="rzVerordnerGruppe"${ergo ? '' : ' hidden'}><label for="rzVerordner">Verordnet von</label>
<select id="rzVerordner" data-gesetzt="${verordner_art ? '1' : ''}" aria-describedby="rzVerordnerHinweis">${von('', 'Nicht angegeben')}${von('arzt', 'Ärztliche Praxis')}${von('psychotherapeut', 'Psychotherapeutische Praxis')}${von('zahnarzt', 'Zahnärztliche Praxis')}</select>
<div id="rzVerordnerHinweis" role="status" style="font-size:13px;font-weight:600;color:inherit;margin-top:4px;"></div></div>`;
}

const CONTAINER = 'rzEntlassWrap';
let _folge = 0;   // nur die jüngste Anfrage darf zeichnen (Heimschicken + Füllen laufen kurz nacheinander)

/**
 * Container füllen: nur Physio, Ergo und Logopädie, nur wenn die Spalten existieren. Bei Bearbeitung wird der gespeicherte
 * Stand direkt geladen (eigene kleine Abfrage), damit Speichern nie einen bestätigten Wert mit "nicht
 * geprüft" überschreibt. Fehler/Schema fehlt -> Container leer + versteckt, es werden keine Felder gesendet.
 * @param {Document | any} doc
 * @param {any} db  Supabase-Client
 * @param {{rxId?:string|null, bereich?:string, alsVorlage?:boolean}} [opt]
 */
export async function entlassMaskeAktualisieren(doc, db, { rxId = null, bereich = 'physio', alsVorlage = false } = {}) {
  const wrap = doc?.getElementById?.(CONTAINER);
  if (!wrap) return false;
  const meine = ++_folge;
  _ctx = { doc, db, rxId, alsVorlage };
  chipWechselBeobachten(doc, wrap);
  const aus = () => { wrap.innerHTML = ''; wrap.hidden = true; delete wrap.dataset.entlassAktiv; return false; };
  // Die Maske uebergibt beim ersten Oeffnen den Praxis-Sektor ('physiotherapy') statt des Bereichsschluessels ('physio') — canli-test 10.11.
  if (!MIT_ENTLASS.has(bereich) || typeof db?.from !== 'function') return aus();
  let zeile = {};
  try {
    const q = db.from('prescriptions').select('entlassmanagement, entlassungsdatum, verordner_art');
    const { data, error } = rxId && !alsVorlage ? await q.eq('id', rxId).maybeSingle() : await q.limit(1);
    if (meine !== _folge) return false;
    if (error) return aus();
    const roh = Array.isArray(data) ? data[0] : data;
    zeile = rxId && !alsVorlage ? (roh || {}) : {};
  } catch { return aus(); }
  if (meine !== _folge) return false;
  // Der Bereich kann während des Ladens gewechselt haben: der Stand der Maske zählt.
  wrap.innerHTML = entlassFeldHtml(zeile, { schemaAktiv: true, ergo: istErgoBereich(doc.getElementById('rzTherapieBereich')?.value || bereich) });
  wrap.hidden = false;
  wrap.dataset.entlassAktiv = '1';
  const sel = /** @type {HTMLSelectElement | null} */ (doc.getElementById('rzEntlass'));
  const dat = /** @type {HTMLInputElement | null} */ (doc.getElementById('rzEntlassDatum'));
  const fristen = () => {
    const el = doc.getElementById('rzEntlassFristen');
    if (el) el.textContent = entlassFristenText(dat?.value);
  };
  sel?.addEventListener('change', () => {
    if (!dat) return;
    dat.disabled = sel.value !== 'ja';
    if (sel.value !== 'ja') dat.value = '';
    else if (!dat.value) dat.value = doc.getElementById('rzAusstDate')?.value || '';
    fristen();
  });
  dat?.addEventListener?.('input', fristen);
  const hinweisZeigen = () => {
    const el = doc.getElementById('rzVerordnerHinweis');
    if (!el) return;
    el.textContent = verordnerHinweis(doc.getElementById('rzVerordner')?.value || '', {
      diagnosegruppe: doc.getElementById('rzDg')?.value || '', heilmittel: doc.getElementById('rzHm')?.value || '',
      kasse: (doc.getElementById('rzMaskeWrap')?.dataset?.rezeptart || 'kassen') === 'kassen',
    });
  };
  const von = doc.getElementById('rzVerordner');
  von?.addEventListener('change', hinweisZeigen);
  von?.addEventListener('focus', hinweisZeigen);   // Diagnosegruppe oder Art inzwischen geändert
  hinweisZeigen();
  return true;
}

// Therapiebereich-Chips setzen nur das versteckte Feld (kein Event): nach jedem Chip-Klick den Block neu bewerten.
/** @type {{ doc: any, db: any, rxId: string | null, alsVorlage: boolean } | null} */
let _ctx = null;
const _beobachtet = new WeakSet();
/**
 * @param {any} doc
 * @param {HTMLElement} wrap
 */
function chipWechselBeobachten(doc, wrap) {
  if (typeof doc.addEventListener !== 'function' || _beobachtet.has(doc)) return;
  _beobachtet.add(doc);
  doc.addEventListener('click', (/** @type {any} */ e) => {
    if (!e.target?.closest?.('.m13-chk[data-th]') || !_ctx) return;
    const b = doc.getElementById('rzTherapieBereich')?.value || '';
    if (!b) return;
    if (!MIT_ENTLASS.has(b)) { ++_folge; wrap.innerHTML = ''; wrap.hidden = true; delete wrap.dataset.entlassAktiv; return; }
    const gruppe = doc.getElementById('rzVerordnerGruppe');
    if (gruppe) gruppe.hidden = !istErgoBereich(b);
    if (wrap.dataset.entlassAktiv !== '1') entlassMaskeAktualisieren(_ctx.doc, _ctx.db, { rxId: _ctx.rxId, alsVorlage: _ctx.alsVorlage, bereich: b });
  });
}

/**
 * Feldpaar für die Nutzlast. `{}` wenn der Container nicht aktiv ist (Server lässt Spalten dann unberührt).
 * Ungültig (ja ohne Datum / Blanko) -> bewusst unvollständig senden, der Server antwortet 422 mit Klartext.
 * @param {any} doc
 * @param {{ istBlanko?: boolean }} [opt]
 */
export function entlassNutzlastAusMaske(doc, { istBlanko = false } = {}) {
  const wrap = doc?.getElementById?.(CONTAINER);
  if (!wrap || wrap.dataset.entlassAktiv !== '1') return {};
  const bereich = doc.getElementById('rzTherapieBereich')?.value || '';
  if (bereich && !MIT_ENTLASS.has(bereich)) return {};
  const werte = { auswahl: doc.getElementById('rzEntlass')?.value || '', datum: doc.getElementById('rzEntlassDatum')?.value || '' };
  const r = entlassFelderAusFormular(werte, { schemaAktiv: true, istBlanko });
  const von = doc.getElementById('rzVerordner');
  // Leer nur mitschicken, wenn es einen gespeicherten Wert löscht: So speichern Maske, Barcode, Text und Import dieselbe Zeile.
  const verordner = von && istErgoBereich(bereich) && (von.value || von.dataset?.gesetzt) ? { verordner_art: von.value || null } : {};
  if (von?.value && von.dataset) von.dataset.gesetzt = '1';
  if (r.ok) return { ...r.felder, ...verordner };
  return { ...verordner, entlassmanagement: true, entlassungsdatum: werte.datum || null, ...(istBlanko ? { is_blanko: true } : {}) };
}
