/**
 * logo-bericht.js — Berichte der Logopädie: Verordnungsbericht (Anhang A) und ausführlicher Bericht (Anhang C).
 *
 * Warum: Der Vertrag nach § 125 Abs. 1 SGB V schreibt der Logopädie zwei Formulare vor. Der allgemeine Therapiebericht
 * passt dafür nicht. Das PDF baut das Backend (api-backend/lib/logo-bericht.js), auch die Werte zum Vorbelegen kommen von
 * dort: So stehen in der Maske und auf dem Ausdruck dieselben Zahlen.
 * Beide Vorlagen liegen gleichzeitig in der Maske und werden nur aus- und eingeblendet. Beim Wechsel geht nichts verloren.
 * Zuerst benutzt: mountTherapiebericht() in therapiebericht.js bei Verordnungen der Logopädie.
 */
import { berichtText, ladeDoku } from './behandlungsdoku-daten.js?v=20261228zm';

'use strict';

export const LOGO_VORLAGEN = Object.freeze({
  anhang_a: 'Verordnungsbericht (Anhang A)',
  anhang_c: 'Ausführlicher Bericht auf Anforderung (Anhang C)',
});
const MAX = 4000;
/** Platz auf dem Formular, gleiche Grenzen wie api-backend/lib/logo-bericht.js. */
const MAX_DIAGNOSE = 500, MAX_KURZ = 40;

/** Kästchen „Empfehlung": Wert, Text, nur Anhang C, Beschriftung des Zusatzfelds. @type {Array<[string, string, boolean, string?]>} */
const EMPFEHLUNGEN = [
  ['beginn', 'Beginn einer Therapie', true],
  ['fortfuehrung', 'Fortführung der Therapie', false],
  ['pause', 'Therapiepause', false],
  ['beendigung', 'Beendigung der Therapie', false],
  ['wiedervorstellung', 'Wiedervorstellung', false, 'Wiedervorstellung: wann'],
  ['andere_therapie', 'Andere Therapie', false, 'Andere Therapie: welche'],
];

/** Rechte Spalte von Anhang A. */
const THERAPIE_TEXTE = ['einzel_minuten', 'gruppe_minuten', 'frequenz'], THERAPIE_HAKEN = ['doppelbehandlung', 'hausbesuch'];

const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => (/** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }))[c]);
const datum = (/** @type {unknown} */ d) => String(d || '').split('-').reverse().join('.');

/**
 * Startwerte der rechten Spalte „Empfehlungen" aus der Verordnung.
 * Ohne Zeitangabe auf der Verordnung liefert das Backend keine Minuten: Die 30 Minuten der Planung sind nur eine Annahme.
 * Zuerst benutzt: logoBerichtHtml(). @param {any} v
 */
export function vorbelegung(v) {
  return {
    einzel_minuten: String(v?.einzel_minuten || ''),
    gruppe_minuten: String(v?.gruppe_minuten || ''),
    frequenz: String(v?.frequenz || ''),
    doppelbehandlung: v?.doppelbehandlung === true,
    hausbesuch: v?.hausbesuch === true,
  };
}

/**
 * Empfiehlt der Verordnungsbericht Pause oder Ende und zugleich eine weitere Therapie?
 * Warum: Die rechte Spalte ist aus der Verordnung vorbelegt und bliebe sonst unbemerkt stehen.
 * Zuerst benutzt: Hinweis mit „Angaben leeren" im Fenster unten. @param {any} angaben
 */
export function empfiehltBeides(angaben) {
  const hat = (/** @type {string} */ k) => angaben.empfehlungen.includes(k);
  return (hat('pause') || hat('beendigung')) && !hat('fortfuehrung')
    && (THERAPIE_TEXTE.some((k) => String(angaben[k] || '').trim() !== '') || THERAPIE_HAKEN.some((k) => angaben[k] === true));
}

/** Anfrage an das Backend. `bericht_id` bleibt je Fenster gleich, damit Doppelklick und Wiederholung nur eine Zeile anlegen.
 * @param {{ aktion: string, rxId: string, berichtId: string, werte: { vorlage: string, verlauf: string, an_email: string, angaben: any } }} o */
export const baueAnfrage = ({ aktion, rxId, berichtId, werte }) => ({
  aktion, prescription_id: rxId, bericht_id: berichtId, vorlage: werte.vorlage, verlauf: werte.verlauf, an_email: werte.an_email.trim(), angaben: werte.angaben,
});

/**
 * Dokumentation dieser einen Verordnung als Text für das Feld Verlauf.
 * Warum nicht ladeBerichtDoku(): Dort zählt auch, was am selben Termin ausdrücklich zu einer anderen Verordnung gehört.
 * Zuerst benutzt: Knopf „Dokumentation einfügen" im Fenster unten. @param {any} sb @param {string} rxId
 */
export async function ladeDokuText(sb, rxId) {
  const fehler = () => new Error('Die Dokumentation konnte nicht geladen werden. Bitte noch einmal versuchen.');
  const { data: rx, error } = await sb.from('prescriptions').select('owner_id, patient_id').eq('id', rxId).maybeSingle();
  if (error || !rx) throw fehler();
  if (!rx.patient_id) return '';
  const { gruppen, sitzungen, fehler: unbekannt, verfuegbar } = await ladeDoku(sb, { ownerId: rx.owner_id, leadId: rx.patient_id });
  if (unbekannt || !verfuegbar) throw fehler();
  const termine = new Set(sitzungen.filter((s) => s.prescription_id === rxId && s.booking_id).map((s) => s.booking_id));
  // Ein Termin kann zwei Verordnungen tragen: Was ausdrücklich zur anderen gehört, bleibt draußen. Alte Notizen führt
  // gruppiere() zusammen, sie zählen, wenn eine Einheit dieser Verordnung denselben Text trägt.
  const meine = (/** @type {any} */ e) => e.prescriptionId === rxId || (e.alt
    ? sitzungen.some((s) => s.prescription_id === rxId && s.booking_id && s.booking_id === e.bookingId && String(s.notes || '').trim() === e.text)
    : !e.prescriptionId && termine.has(e.bookingId));
  return berichtText(gruppen.map((g) => ({ ...g, eintraege: g.eintraege.filter(meine) })));
}

const feld = (/** @type {string} */ name, /** @type {string} */ label, max = MAX) => `
  <label class="lb-feld">${esc(label)}<textarea class="form-input" data-lb="${name}" rows="2" maxlength="${max}"></textarea></label>`;
const eingabe = (/** @type {string} */ name, /** @type {string} */ label, wert = '', max = MAX_KURZ) => `
  <label class="lb-feld">${esc(label)}<input class="form-input" data-lb="${name}" maxlength="${max}" value="${esc(wert)}"></label>`;
const haken = (/** @type {string} */ attr, /** @type {string} */ label, an = false) => `
  <label class="lb-wahl"><input type="checkbox" ${attr}${an ? ' checked' : ''}> ${esc(label)}</label>`;

/** Inhalt der Maske. @param {{ patient: any, arzt: any, verordnung: any, erbracht: any }} vorgaben */
export function logoBerichtHtml({ patient, arzt, verordnung: v, erbracht }) {
  const start = vorbelegung(v);
  const art = [v.einzel && `Einzeltherapie${v.einzel_minuten ? ` ${v.einzel_minuten} Minuten` : ''}`, v.gruppe && `Gruppentherapie${v.gruppe_minuten ? ` ${v.gruppe_minuten} Minuten` : ''}${v.gruppe_groesse ? `, ${v.gruppe_groesse} Personen` : ''}`, v.doppelbehandlung && 'Doppelbehandlung'].filter(Boolean).join(', ');
  const zeile = (/** @type {string} */ k, /** @type {unknown} */ w, nurC = false) => `<div${nurC ? ' data-lb-nur="anhang_c"' : ''}><dt>${esc(k)}</dt><dd>${w ? esc(w) : 'fehlt, bleibt als leere Zeile'}</dd></div>`;
  return `
    <fieldset class="lb-gruppe"><legend>Vorlage</legend>
      ${Object.entries(LOGO_VORLAGEN).map(([k, l], i) => `<label class="lb-wahl"><input type="radio" name="lbVorlage" value="${k}"${i ? '' : ' checked'}> ${esc(l)}</label>`).join('')}
    </fieldset>
    <p class="lb-hinweis" data-lb-nur="anhang_a" data-lb-kreuz="${v.bericht_angefordert ? 'ja' : 'nein'}">Diesen Bericht nur schreiben, wenn er auf der Verordnung angekreuzt ist. ${v.bericht_angefordert
    ? '<strong>Hier ist er angekreuzt.</strong>' : '<strong>In Praxura ist kein Kreuz erfasst.</strong> Bitte auf der Verordnung nachsehen.'}</p>
    <p class="lb-hinweis" data-lb-nur="anhang_c">Diesen Bericht nur schreiben, wenn eine schriftliche Anforderung (Anhang B) von der Arztpraxis oder dem Medizinischen Dienst vorliegt.</p>
    <dl class="lb-auto">
      ${zeile('Patient', [patient.vorname, patient.nachname].filter(Boolean).join(' '))}
      ${zeile('Geburtsdatum', datum(patient.geburtsdatum))}
      ${zeile('Krankenkasse', patient.krankenkasse, true)}
      ${zeile('Verordnung vom', datum(v.ausstellungsdatum))}
      ${zeile('Diagnosegruppe', v.diagnosegruppe)}
      ${zeile('Ärztliche Diagnose', [(v.icd || []).join(', '), v.diagnose].filter(Boolean).join(' · '), true)}
      ${zeile('Art der Therapie', art, true)}
      ${zeile('Verordnete Menge', v.einheiten_verordnet, true)}
      ${zeile('Abgegebene Menge', erbracht?.anzahl ? `${erbracht.anzahl} (diese Verordnung)` : '', true)}
      ${zeile('Zeitraum', erbracht?.von ? `${datum(erbracht.von)} bis ${datum(erbracht.bis)} (diese Verordnung)` : '', true)}
    </dl>
    ${v.zeit_angenommen ? '<p class="lb-hinweis" data-lb-zeit>Auf der Verordnung steht keine Behandlungszeit. Bitte die Minuten selbst eintragen. Leer bleibt die Zeile auf dem Ausdruck frei.</p>' : ''}
    <div data-lb-nur="anhang_c">
      <label class="lb-feld">Angefordert von<select class="form-input" data-lb="anforderer">
        <option value="">Bitte auswählen</option><option value="arzt">Ärztin oder Arzt</option><option value="md">Medizinischer Dienst</option><option value="andere">Andere Stelle</option>
      </select></label>
      ${eingabe('anforderer_name', 'Name der anfordernden Stelle', '', 200)}
      <fieldset class="lb-gruppe"><legend>Zurzeit bei mir in Behandlung</legend>
        <label class="lb-wahl"><input type="radio" name="lbInBehandlung" value="ja"> Ja</label><label class="lb-wahl"><input type="radio" name="lbInBehandlung" value="nein"> Nein</label>
      </fieldset>
    </div>
    ${feld('therapeutische_diagnose', 'Therapeutische Diagnose', MAX_DIAGNOSE)}
    <div data-lb-nur="anhang_c">
      ${feld('diagnostik', 'Therapeutische Diagnostik')}${feld('status', 'Statusfeststellung')}${feld('ziele', 'Ziele')}${feld('inhalt', 'Inhalt der Behandlung')}
    </div>
    <label class="lb-feld"><span data-lb-nur="anhang_a">Therapieverlauf, ggf. Begründung zur Empfehlung</span><span data-lb-nur="anhang_c">Verlauf</span><textarea class="form-input" data-lb-verlauf rows="5" maxlength="${MAX}"></textarea></label>
    <div class="lb-einfuegen"><button type="button" class="btn-ghost" data-lb-doku>Dokumentation einfügen</button><span data-lb-doku-status role="status"></span></div>
    <div data-lb-nur="anhang_c">
      ${feld('stand', 'Aktueller Stand')}${feld('compliance', 'Compliance')}${feld('prognose', 'Prognose')}
    </div>
    <fieldset class="lb-gruppe"><legend>Empfehlung</legend>
      ${EMPFEHLUNGEN.map(([k, l, nurC, zusatz]) => `<div${nurC ? ' data-lb-nur="anhang_c"' : ''}>${haken(`data-lb-empf="${k}"`, l)}${zusatz ? `<div data-lb-zusatz="${k}" hidden>${eingabe(k, zusatz)}</div>` : ''}</div>`).join('')}
    </fieldset>
    <fieldset class="lb-gruppe" data-lb-nur="anhang_a"><legend>Empfohlene Therapie</legend>
      <p class="lb-klein">Aus der Verordnung übernommen. Bitte ändern, wenn Sie etwas anderes empfehlen.</p>
      <div class="lb-reihe">${eingabe('einzel_minuten', 'Einzeltherapie, Minuten', start.einzel_minuten)}${eingabe('gruppe_minuten', 'Gruppentherapie, Minuten', start.gruppe_minuten)}${eingabe('frequenz', 'Frequenz pro Woche', start.frequenz)}</div>
      ${haken('data-lb-an="doppelbehandlung"', 'Doppelbehandlung', start.doppelbehandlung)}${haken('data-lb-an="hausbesuch"', 'Hausbesuch', start.hausbesuch)}
      <div role="status"><div data-lb-beides hidden>
        <p class="lb-hinweis">Sie empfehlen eine Pause oder das Ende der Therapie. Hier stehen aber noch Angaben zur weiteren Therapie. Auf dem Bericht stünde beides.</p>
        <div class="lb-einfuegen"><button type="button" class="btn-ghost" data-lb-leeren>Angaben leeren</button></div>
      </div></div>
    </fieldset>
    <div data-lb-nur="anhang_c">${feld('begruendung', 'Begründung der Empfehlung')}</div>
    <label class="lb-feld"><span data-lb-mailtext>E-Mail der Arztpraxis</span><input class="form-input" type="email" data-lb-mail value="${esc(arzt?.email || '')}"></label>
    <p class="lb-klein">Leere Felder erscheinen auf dem Ausdruck als Zeile zum Ausfüllen.</p>`;
}

/** Alles, was gerade in der Maske steht, auch das Ausgeblendete. Was zur Vorlage gehört, entscheidet das Backend. @param {ParentNode} ov */
function leseWerte(ov) {
  const wert = (/** @type {string} */ s) => /** @type {HTMLInputElement | null} */ (ov.querySelector(s))?.value || '';
  /** @type {Record<string, any>} */
  const angaben = { empfehlungen: [...ov.querySelectorAll('[data-lb-empf]:checked')].map((e) => /** @type {HTMLElement} */ (e).dataset.lbEmpf), in_behandlung: wert('[name="lbInBehandlung"]:checked') };
  for (const e of ov.querySelectorAll('[data-lb]')) angaben[/** @type {string} */ (/** @type {HTMLElement} */ (e).dataset.lb)] = /** @type {HTMLInputElement} */ (e).value;
  for (const e of ov.querySelectorAll('[data-lb-an]')) angaben[/** @type {string} */ (/** @type {HTMLElement} */ (e).dataset.lbAn)] = /** @type {HTMLInputElement} */ (e).checked;
  return { vorlage: wert('[name="lbVorlage"]:checked'), verlauf: wert('[data-lb-verlauf]'), an_email: wert('[data-lb-mail]'), angaben };
}

/**
 * Das Fenster. Die gemeinsamen Teile (Anfrage, Ergebnis, Rückfrage) reicht therapiebericht.js herein, sonst importierten sich
 * beide Dateien gegenseitig.
 * @param {{ supabase: any, rxId: string, frage?: any, nachher?: (() => void) | null,
 *   hilfe: { api: any, zeigeErgebnis: any, schliesseMitRueckfrage: any, pdfBlobUrl: (b: string) => string } }} deps
 */
export async function oeffneLogoBericht({ supabase, rxId, frage = null, nachher = null, hilfe }) {
  const berichtId = globalThis.crypto.randomUUID();
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `
    <div class="modal lb-fenster" id="lbFenster" role="dialog" aria-modal="true" aria-labelledby="lbTitel">
      <div class="modal-header"><span class="modal-title" id="lbTitel">Bericht Logopädie</span><button type="button" class="modal-close" data-tb-zu aria-label="Schließen">✕</button></div>
      <div class="modal-body" data-tb-body><p data-lb-laden role="status">Angaben werden geladen …</p></div>
      <p class="lb-fehler" data-lb-fehler role="alert" hidden></p>
      <div class="modal-footer lb-fuss" data-tb-fuss hidden>
        <button type="button" class="btn-ghost" data-tb-aktion="vorschau">Vorschau</button>
        <button type="button" class="btn-ghost" data-tb-aktion="druck">Drucken</button>
        <button type="button" class="btn-ghost" data-tb-aktion="fax">Fax</button>
        <button type="button" class="btn btn-primary" data-tb-aktion="mail">Per E-Mail senden</button>
      </div>
    </div>`;
  document.body.appendChild(ov);
  const q = (/** @type {string} */ s) => /** @type {any} */ (ov.querySelector(s));
  const melde = (/** @type {string} */ text = '') => { const f = q('[data-lb-fehler]'); f.textContent = text; f.hidden = !text; };

  // Nach dem Ergebnis sind die Felder weg, dann gibt es nichts mehr zu verlieren.
  const stand = () => (q('[data-lb-verlauf]') ? JSON.stringify(leseWerte(ov)) : null);
  /** @type {string | null} */
  let anfang = null;
  let fragt = false, gewarnt = false;
  const geaendert = () => stand() !== null && stand() !== anfang;
  const taste = (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== 'Escape') return;
    // Die Rückfrage liegt über diesem Fenster. Die gemeinsame Esc-Taste (modal-escape.js) sieht nur das zuletzt eingefügte.
    if (fragt) document.getElementById('confirmModalCancel')?.click(); else versucheZu();
  };
  const zu = () => { ov.remove(); document.removeEventListener('keydown', taste); };
  async function versucheZu() {
    if (fragt) return;
    // Die Patientenakte gibt keine Rückfrage mit: Dann warnt der erste Versuch, der zweite schließt.
    if (typeof frage !== 'function' && geaendert() && !gewarnt) { gewarnt = true; melde('Ihre Eingaben sind noch nicht gespeichert. Zum Verwerfen bitte noch einmal schließen.'); return; }
    fragt = true;
    try { await hilfe.schliesseMitRueckfrage({ geaendert, frage, zu }); } finally { fragt = false; }
  }
  document.addEventListener('keydown', taste);
  q('[data-tb-zu]').onclick = versucheZu;
  ov.addEventListener('click', (e) => { if (e.target === ov) versucheZu(); });
  q('[data-tb-zu]').focus();

  /** @type {any} */
  let vorgaben;
  try {
    vorgaben = await hilfe.api(supabase, '/dokument/therapiebericht', { method: 'POST', body: { aktion: 'vorgaben', vorlage: 'anhang_c', prescription_id: rxId } });
  } catch (/** @type {any} */ err) { q('[data-lb-laden]').remove(); melde(err.message); return; }
  if (!ov.isConnected) return;
  q('[data-tb-body]').innerHTML = logoBerichtHtml(vorgaben);
  q('[data-tb-fuss]').hidden = false;

  const arztMail = vorgaben.arzt?.email || '';
  const zeige = () => {
    const { vorlage, angaben } = leseWerte(ov);
    for (const e of ov.querySelectorAll('[data-lb-nur]')) /** @type {HTMLElement} */ (e).hidden = /** @type {HTMLElement} */ (e).dataset.lbNur !== vorlage;
    for (const e of ov.querySelectorAll('[data-lb-zusatz]')) /** @type {HTMLElement} */ (e).hidden = !angaben.empfehlungen.includes(/** @type {HTMLElement} */ (e).dataset.lbZusatz);
    q('[data-lb-beides]').hidden = !empfiehltBeides(angaben);
    // Die Adresse der Arztpraxis darf nicht stehen bleiben, wenn der Medizinische Dienst den Bericht angefordert hat.
    const anArzt = vorlage === 'anhang_a' || ['', 'arzt'].includes(angaben.anforderer);
    const mail = q('[data-lb-mail]');
    if (anArzt && !mail.value) mail.value = arztMail;
    if (!anArzt && mail.value === arztMail) mail.value = '';
    q('[data-lb-mailtext]').textContent = anArzt ? 'E-Mail der Arztpraxis' : 'E-Mail der anfordernden Stelle';
  };
  zeige();
  anfang = stand();
  q('[data-tb-body]').addEventListener('change', zeige);
  q('[name="lbVorlage"]').focus();

  q('[data-lb-leeren]').onclick = () => {
    for (const k of THERAPIE_TEXTE) q(`[data-lb="${k}"]`).value = '';
    for (const k of THERAPIE_HAKEN) q(`[data-lb-an="${k}"]`).checked = false;
    zeige();
    q('[data-lb="einzel_minuten"]').focus(); // Der Knopf ist jetzt weg
  };

  q('[data-lb-doku]').onclick = async () => {
    const knopf = q('[data-lb-doku]'), status = q('[data-lb-doku-status]');
    knopf.disabled = true; status.textContent = 'Wird geladen …';
    try {
      const text = await ladeDokuText(supabase, rxId);
      const ziel = q('[data-lb-verlauf]');
      if (!ziel) return;
      const ganz = [ziel.value.trim(), text].filter(Boolean).join('\n');
      if (text) { ziel.value = ganz.slice(0, MAX); ziel.rows = 9; ziel.focus(); }
      status.textContent = !text ? 'Zu dieser Verordnung ist nichts dokumentiert.' : ganz.length > MAX ? `Text ist länger als ${MAX} Zeichen und wurde am Ende gekürzt.` : 'Eingefügt. Bitte vor dem Senden durchlesen.';
      knopf.disabled = !!text;
    } catch (/** @type {any} */ err) { status.textContent = err.message; knopf.disabled = false; }
  };

  q('[data-tb-fuss]').onclick = async (/** @type {any} */ e) => {
    const aktion = e.target.closest('[data-tb-aktion]')?.dataset.tbAktion;
    if (!aktion) return;
    melde();
    // Fenster sofort im Klick öffnen, nach dem await blockt der Browser.
    const fenster = aktion === 'mail' ? null : window.open('', '_blank');
    const sperre = (/** @type {boolean} */ an) => ov.querySelectorAll('[data-tb-aktion]').forEach((k) => { /** @type {HTMLButtonElement} */ (k).disabled = an; });
    sperre(true);
    const werte = leseWerte(ov);
    const anfrageDaten = baueAnfrage({ aktion, rxId, berichtId, werte });
    const anArzt = werte.vorlage === 'anhang_a' || werte.angaben.anforderer === 'arzt', wem = anArzt ? 'den Arzt' : 'die anfordernde Stelle';
    // „Arzt anrufen" steht neben dem Passwort: Ging der Bericht an eine andere Stelle, darf die Nummer der Arztpraxis dort nicht stehen.
    const ergebnis = (/** @type {any} */ r) => hilfe.zeigeErgebnis(ov, anArzt ? r : { ...r, arzt: null }, aktion, supabase, { anfrageDaten, nachher, wem });
    try {
      const r = await hilfe.api(supabase, '/dokument/therapiebericht', { method: 'POST', body: anfrageDaten });
      if (r.pdf_base64 && fenster) fenster.location.href = hilfe.pdfBlobUrl(r.pdf_base64);
      if (aktion === 'fax' && r.gesendet) fenster?.close();
      if (aktion === 'vorschau') { sperre(false); return; }
      ergebnis(r);
      if (r.bericht_id) nachher?.();
    } catch (/** @type {any} */ err) {
      fenster?.close();
      if (aktion === 'mail' && err?.code === 'VERSAND_UNKLAR' && err?.daten?.passwort) { ergebnis(err.daten); return; }
      if (err?.code === 'BERICHT_SCHON_GESPEICHERT') { anfang = stand(); nachher?.(); melde(err.message); return; }
      melde(err.message);
      sperre(false);
    }
  };
}
