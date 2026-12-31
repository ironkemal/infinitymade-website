// @ts-check
/**
 * rechnungsempfaenger.js — Rechnung geht an eine andere Person oder Firma (0211, Auftrag Kemal 31.12.2026).
 *
 * Warum: Rechnungen trugen immer den Namen des Patienten. Eltern, Betreuer, zahlende Angehörige und Arbeitgeber
 * ließen sich nur von Hand eintragen.
 * Regeln (legal-de 31.12.2026): nur Privat- und Selbstzahlerrechnungen. Zahlungspflichtig bleibt der Patient, solange
 * keine schriftliche Kostenübernahme vorliegt. Firma nur mit unterschriebener Einwilligung, ohne Diagnose, Arzt,
 * Geburtsdatum, Behandlungstage und Freitext. Ob ein Empfänger zulässig ist, entscheidet allein die Datenbank
 * (`rechnung_dritter_fehler`), auch beim Abschluss. Einwilligungstext und gedruckte Felder müssen übereinstimmen:
 * wer unten in `dritterSnapshot` ein Feld ergänzt, braucht eine neue Textversion.
 * Die Spalten werden getrennt von der übrigen Akte gelesen und geschrieben, damit ein Fehler hier keinen Patienten sperrt.
 * Erste Verwendung: patient-stammdaten.js (Patientenfenster), rechnung-snapshot.js (Entwurf), rechnung-ansicht.js (Druck).
 */
import { datumDe } from './datum.js?v=20261001a';
import { alsBerlinDatum } from './berlin-datum.js';
import { attachPlzOrt } from './plz.js?v=20260814';
import { sha256Hex } from './einwilligung-texte.js?v=20261229er1';
import { on } from './signal.js?v=20260813';

/** Nur diese Rechnungsarten gehen an Dritte. */
export const ARTEN_MIT_DRITTEM = ['privat', 'selbstzahler'];
export const SPALTEN = 'rechnung_an_art,rechnung_an_beziehung,rechnung_an_name,rechnung_an_strasse,rechnung_an_plz,rechnung_an_ort,rechnung_an_email,rechnung_an_nachweis_am,rechnung_an_kostenuebernahme_am';
/** @type {Record<string, string>} */
export const TEXT_VERSION = { person: 'rechnung-dritte-person-v1', firma: 'rechnung-dritte-firma-v1' };
/** @type {Record<string, string>} */
const BEZIEHUNG = {
  vertretung: 'Gesetzliche Vertretung (Patient:in unter 18)', betreuung: 'Rechtliche Betreuung',
  bevollmaechtigt: 'Bevollmächtigte Person', andere: 'Andere Person, z. B. Angehörige',
};
/** @type {Record<string, string>} */
const LEISTUNG = {
  physio: 'Physiotherapeutische Behandlung', physiotherapy: 'Physiotherapeutische Behandlung',
  ergo: 'Ergotherapeutische Behandlung', ergotherapie: 'Ergotherapeutische Behandlung',
  logo: 'Logopädische Behandlung', logopaedie: 'Logopädische Behandlung',
  podo: 'Podologische Behandlung', podologie: 'Podologische Behandlung',
};

/** @typedef {{ rechnung_an_art: string|null, rechnung_an_beziehung: string|null, rechnung_an_name: string|null, rechnung_an_strasse: string|null, rechnung_an_plz: string|null, rechnung_an_ort: string|null, rechnung_an_email: string|null, rechnung_an_nachweis_am: string|null, rechnung_an_kostenuebernahme_am: string|null }} Empfaenger */
/** @type {Readonly<Empfaenger>} */
const LEER = Object.freeze({
  rechnung_an_art: null, rechnung_an_beziehung: null, rechnung_an_name: null, rechnung_an_strasse: null, rechnung_an_plz: null,
  rechnung_an_ort: null, rechnung_an_email: null, rechnung_an_nachweis_am: null, rechnung_an_kostenuebernahme_am: null,
});

const t = (/** @type {unknown} */ w) => String(w ?? '').replace(/\s+/g, ' ').trim();
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => (/** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }))[c]);
const berlinHeute = () => alsBerlinDatum(new Date()) || '';
const nameVon = (/** @type {any} */ p) => [t(p?.first_name), t(p?.last_name)].filter(Boolean).join(' ') || t(p?.title);

/** Am heutigen Berliner Tag unter 18. @param {string|null|undefined} geb @param {string} [heute] */
export function unter18(geb, heute = berlinHeute()) {
  const m = /^(\d{4})(-\d{2}-\d{2})/.exec(String(geb || ''));
  return !!m && `${Number(m[1]) + 18}${m[2]}` > heute;
}

/** So steht der Empfänger in `patient_consents.empfaenger`; die Datenbank vergleicht genau diese Form. @param {any} e */
export const empfaengerZeile = (e) => `${e.rechnung_an_name}, ${e.rechnung_an_strasse}, ${e.rechnung_an_plz} ${e.rechnung_an_ort}`;

/** Braucht dieser Empfänger eine Einwilligung des Patienten? @param {any} e @param {string|null|undefined} geb @param {string} [heute] */
export const brauchtEinwilligung = (e, geb, heute = berlinHeute()) => e.rechnung_an_art === 'firma'
  || (e.rechnung_an_art === 'person' && !(e.rechnung_an_beziehung === 'vertretung' && unter18(geb, heute))
    && !(['betreuung', 'bevollmaechtigt'].includes(e.rechnung_an_beziehung) && e.rechnung_an_nachweis_am));

/** Wortlaut der Einwilligung (legal-de 31.12.2026). Änderung nur mit neuer Version. @param {any} e */
export function einwilligungsText(e) {
  const an = empfaengerZeile(e);
  return e.rechnung_an_art === 'firma'
    ? `Ich bin damit einverstanden, dass die Praxis Rechnungen über meine Behandlung an ${an} sendet, per Post oder als passwortgeschütztes PDF per E-Mail. Die Rechnung enthält meinen Namen, die allgemeine Art der Behandlung (z. B. „Physiotherapeutische Behandlung“), den Behandlungsmonat, die Anzahl der Behandlungen und den Betrag. Diagnose, verordnende Ärztin bzw. verordnender Arzt, Geburtsdatum und Krankenkasse werden nicht mitgeteilt. Mir ist bewusst, dass die Firma dadurch von meiner Behandlung erfährt. Insoweit entbinde ich die Praxis von der Schweigepflicht. Die Einwilligung ist freiwillig; ohne sie erhalte ich die Rechnung selbst. Ich kann sie jederzeit für die Zukunft widerrufen.`
    : `Ich bin damit einverstanden, dass die Praxis Rechnungen über meine Behandlung an ${an} sendet, per Post oder als passwortgeschütztes PDF per E-Mail. Die Rechnung enthält meinen Namen, die Behandlungstage, die Leistungen und die Beträge, bei Privatrechnungen auch mein Geburtsdatum. Eine Diagnose enthält sie nicht. Insoweit entbinde ich die Praxis von der Schweigepflicht. Die Einwilligung ist freiwillig. Ich kann sie jederzeit für die Zukunft widerrufen; dann erhalte ich die Rechnungen selbst.`;
}

/**
 * Empfänger für `invoices.empfaenger_snapshot`. Ansicht und PDF drucken nur, was hier steht.
 * @param {{ patient: any, empfaenger: any, invoiceType?: string|null, bereich?: string|null, heute?: string }} q
 * @returns {any} null, wenn die Rechnung an den Patienten geht
 */
export function dritterSnapshot({ patient, empfaenger: e, invoiceType, bereich, heute = berlinHeute() }) {
  const name = nameVon(patient);
  if (!e?.rechnung_an_art || !name || !ARTEN_MIT_DRITTEM.includes(String(invoiceType))) return null;
  const firma = e.rechnung_an_art === 'firma';
  const vertretung = !firma && !brauchtEinwilligung(e, patient.geburtsdatum, heute);
  const bezug = [`Behandelte Person: ${name}`];
  if (!firma && invoiceType === 'privat' && patient.geburtsdatum) bezug.push(`Geboren: ${datumDe(patient.geburtsdatum)}`);
  // Wer bestellt hat, bleibt Leistungsempfänger, auch wenn eine Firma die Kosten zusagt (ST-06).
  if (firma || (!e.rechnung_an_kostenuebernahme_am && e.rechnung_an_beziehung !== 'vertretung')) bezug.push(`Leistungsempfänger: ${name}`);
  return {
    v: 1, art: 'dritter', typ: e.rechnung_an_art, beziehung: e.rechnung_an_beziehung || null,
    name: e.rechnung_an_name, strasse: e.rechnung_an_strasse, plzOrt: `${e.rechnung_an_plz} ${e.rechnung_an_ort}`,
    bezug, behandelt: name, diagnose: vertretung,
    leistung: firma ? LEISTUNG[String(bereich)] || 'Therapeutische Behandlung' : null,
    nachweis_am: e.rechnung_an_nachweis_am || null, kostenuebernahme_am: e.rechnung_an_kostenuebernahme_am || null,
    email: e.rechnung_an_email || null,
    hinweis: firma ? null : 'Hinweis zum Datenschutz: Ihre Kontaktdaten haben wir von der behandelten Person oder von Ihnen erhalten und verwenden sie nur für Rechnungsstellung und Zahlung. Weitere Informationen und Ihre Rechte: auf Anfrage in der Praxis.',
  };
}

/** Hinweis zum Kürzel aus `rechnung_dritter_fehler`. @param {string|null|undefined} code */
export function fehlerText(code) {
  return !code ? '' : code === 'VOLLJAEHRIG' ? 'Die Patientin bzw. der Patient ist volljährig. Für Rechnungen an eine andere Person ist jetzt die eigene Einwilligung nötig.'
    : code === 'NACHWEIS_FEHLT' ? 'Betreuerausweis oder Vollmacht ist noch nicht als eingesehen vermerkt.'
      : code === 'EMPFAENGER_GEAENDERT' ? 'Der Rechnungsempfänger wurde in der Patientenakte geändert. Bitte die Rechnung öffnen und erneut speichern.'
        : code === 'EINWILLIGUNG_FEHLT' ? 'Für diesen Empfänger liegt keine gültige Einwilligung vor.'
          : 'Der Rechnungsempfänger konnte nicht geprüft werden.';
}

/** Darf dieser Empfänger die Rechnung bekommen? Lesefehler zählt als Nein. @param {any} sb @param {string|null} leadId @param {any} snap @param {boolean} entwurf @returns {Promise<string>} '' = ja, sonst Hinweistext */
export async function pruefeDritten(sb, leadId, snap, entwurf) {
  if (snap?.art !== 'dritter') return '';
  const { data, error } = await sb.rpc('rechnung_dritter_fehler', { p_lead_id: leadId, p_snap: snap, p_entwurf: entwurf });
  if (error) { console.error('[rechnungsempfaenger] prüfen:', error.message); return fehlerText('LESEFEHLER'); }
  return fehlerText(data);
}

/** Name des abweichenden Empfängers einer Rechnung, sonst ''. @param {any} inv @returns {string} */
export const dritterName = (inv) => (inv?.empfaenger_snapshot?.art === 'dritter' && inv.empfaenger_snapshot.name) || '';

/**
 * Wer bekäme diese Rechnung nach Stand der Akte? `name` leer = Patient. `fehler` gesetzt = eingetragen, aber (noch) nicht zulässig.
 * @param {any} sb @param {{ patientId: string|null, rezeptId?: string|null, invoiceType?: string|null, sektor?: string|null }} q
 * @returns {Promise<{ snap: any, fehler: string, name: string, firma: boolean }>}
 */
export async function empfaengerNachAkte(sb, { patientId, rezeptId, invoiceType, sektor }) {
  const patient = { snap: null, fehler: '', name: '', firma: false };
  if (!patientId || !ARTEN_MIT_DRITTEM.includes(String(invoiceType))) return patient;
  const { data, error } = await sb.from('leads').select(`first_name,last_name,title,geburtsdatum,${SPALTEN}`).eq('id', patientId).maybeSingle();
  if (error) return { ...patient, fehler: fehlerText('LESEFEHLER') };
  if (!data?.rechnung_an_art) return patient;
  const firma = data.rechnung_an_art === 'firma';
  let bereich = sektor;
  if (firma && rezeptId) {
    const rx = await sb.from('prescriptions').select('therapie_bereich').eq('id', rezeptId).maybeSingle();
    bereich = rx.data?.therapie_bereich || sektor;
  }
  const snap = dritterSnapshot({ patient: data, empfaenger: data, invoiceType, bereich });
  return { snap, fehler: await pruefeDritten(sb, patientId, snap, true), name: data.rechnung_an_name, firma };
}

/**
 * Beim Entwurfsspeichern: Empfänger aus der Akte statt des Patienten, wenn einer eingetragen und zulässig ist.
 * @param {any} sb
 * @param {{ patientId: string|null, rezeptId?: string|null, invoiceType?: string|null, sektor?: string|null }} q
 * @param {((o: any) => Promise<boolean>)|undefined} bestaetige
 * @returns {Promise<{ snap: any } | null>}  snap null = an den Patienten; null = nicht speichern
 */
export async function dritterFuerEntwurf(sb, { patientId, rezeptId, invoiceType, sektor }, bestaetige) {
  if (typeof document !== 'undefined' && feld('invDiesmalPatient')?.checked) return { snap: null };   // bewusst im Editor gewählt
  const { snap, fehler } = await empfaengerNachAkte(sb, { patientId, rezeptId, invoiceType, sektor });
  if (!fehler) return { snap };
  const ok = await bestaetige?.({
    title: 'Rechnung an die Patientin bzw. den Patienten?',
    message: `${snap ? `Eingetragener Empfänger: ${snap.name}. ` : ''}${fehler} Sie können die Rechnung jetzt an die Patientin bzw. den Patienten ausstellen oder abbrechen und die Angaben in der Akte ergänzen.`,
    confirmText: 'An Patient:in ausstellen', cancelText: 'Abbrechen', variant: 'warning',
  });
  return ok ? { snap: null } : null;
}

/** „März 2027“ oder „März 2027 – April 2027“. Spiegel: api-backend/lib/rechnung-pdf.js. @param {string|null|undefined} von @param {string|null|undefined} bis */
export function monate(von, bis) {
  const m = (/** @type {unknown} */ iso) => {
    const tag = alsBerlinDatum(String(iso || '')) || String(iso || '').slice(0, 10);
    return /^\d{4}-\d{2}/.test(tag) ? new Date(`${tag.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
  };
  const a = m(von), b = m(bis);
  return !b || a === b ? a : `${a} – ${b}`;
}

/** Positionen für eine Firma: allgemeine Leistung, Anzahl und Betrag, sonst nichts. Spiegel: api-backend/lib/rechnung-pdf.js. @param {any[]|null|undefined} zeilen @param {string} leistung */
export const neutraleZeilen = (zeilen, leistung) => (zeilen || []).map((z) => ({
  title: leistung, unit_price: z.unit_price, quantity: z.quantity, ust_satz: z.ust_satz,
  ...(z.netto_einzelpreis == null ? {} : { netto_einzelpreis: z.netto_einzelpreis }),
}));

/** Rechnung, wie der Empfänger sie sehen darf (Firma ohne Einzelheiten und Freitext). @template T @param {T} inv @returns {T} */
export function druckfassung(inv) {
  const i = /** @type {any} */ (inv), leistung = i?.empfaenger_snapshot?.art === 'dritter' && i.empfaenger_snapshot.leistung;
  return leistung ? { ...i, line_items: neutraleZeilen(i.line_items, leistung), notes: null } : inv;
}

// ── Rechnungseditor: Wer bekommt die Rechnung? ───────────────────────────────

/** @typedef {{ sb: any, patientId: string|null, rezeptId?: string|null, typ: string|null, sektor?: string|null, oeffneAkte: (id: string) => Promise<any> }} Ziel */
/** @type {Ziel|null} */
let ziel = null;
let zielLauf = 0;

/** Zeile „Rechnung geht an … · Ändern“ unter der Patientenwahl. Bei jedem Wechsel von Patient oder Rechnungsart. @param {Ziel} q */
export async function zeigeRechnungsziel(q) {
  const box = typeof document === 'undefined' ? null : feld('invEmpfaenger');
  if (!box) return;
  const lauf = ++zielLauf, diesmal = ziel?.patientId === q.patientId && !!feld('invDiesmalPatient')?.checked;
  ziel = q;
  if (!q.patientId || !ARTEN_MIT_DRITTEM.includes(String(q.typ))) { box.hidden = true; box.innerHTML = ''; return; }
  const e = await empfaengerNachAkte(q.sb, { patientId: q.patientId, rezeptId: q.rezeptId, invoiceType: q.typ, sektor: q.sektor });
  if (lauf !== zielLauf) return;
  box.innerHTML = `<div class="re-ziel"><span>Rechnung geht an: <strong id="invZielName"></strong></span>
      <button type="button" class="btn-ghost-sm" id="invZielAendern">${e.name ? 'Ändern' : 'Andere Person oder Firma'}</button></div>
    ${e.name ? '<label class="re-haken"><input type="checkbox" id="invDiesmalPatient"> <span>Diese Rechnung an die Patientin bzw. den Patienten</span></label>' : ''}
    <p class="re-hinweis" id="invZielHinweis" role="status"></p>`;
  const zeige = () => {
    const anPatient = !e.name || !!feld('invDiesmalPatient')?.checked;
    feld('invZielName').textContent = anPatient ? 'Patientin bzw. Patient' : e.name;
    feld('invZielHinweis').textContent = anPatient ? (e.name ? '' : e.fehler) : e.fehler
      || (e.firma ? 'Die Firma sieht nur allgemeine Leistung, Monat, Anzahl und Betrag. Notizen werden nicht gedruckt.' : 'Notizen stehen auf der Rechnung. Bitte keine Diagnose eintragen.');
  };
  if (e.name) { feld('invDiesmalPatient').checked = diesmal; feld('invDiesmalPatient').addEventListener('change', zeige); }
  zeige();
  feld('invZielAendern').addEventListener('click', async () => {
    await q.oeffneAkte(String(q.patientId));
    if (!e.name && feld('reAn') && !feld('reAn').checked) feld('reAn').click();
    feld('lead-rechnung-an')?.scrollIntoView({ block: 'center' });
    feld(e.name ? 'reName' : 'reArt')?.focus({ preventScroll: true });
  });
  box.hidden = false;
}
on('leads:changed', () => { if (ziel && typeof document !== 'undefined' && feld('invEmpfaenger') && !feld('invEmpfaenger').hidden) zeigeRechnungsziel(ziel); });

// ── Patientenfenster ─────────────────────────────────────────────────────────

const feld = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
/** Stand der Akte beim Öffnen. @type {{ leadId: string|null, bereit: boolean, gespeichert: Empfaenger, einwilligung: string|null }} */
let stand = { leadId: null, bereit: true, gespeichert: { ...LEER }, einwilligung: null };

const FORMULAR = `
  <label class="form-label re-haken"><input type="checkbox" id="reAn"> <span>Rechnung geht an eine andere Person oder Firma</span></label>
  <div id="reFelder" hidden>
    <p class="re-hinweis">Gilt für Privat- und Selbstzahlerrechnungen. Zuzahlungs-, Ausfall- und BG-Rechnungen bleiben unverändert. Zahlungspflichtig bleibt die Patientin bzw. der Patient, solange keine schriftliche Kostenübernahme vorliegt.</p>
    <p class="re-hinweis">Soll die Rechnung bei einer privaten Krankenversicherung oder der Beihilfe eingereicht werden, stellen Sie sie bitte auf die Patientin bzw. den Patienten aus. Bezahlen kann sie trotzdem jemand anderes.</p>
    <div class="form-row">
      <div class="form-group"><label class="form-label" for="reArt">Empfänger</label>
        <select class="form-select" id="reArt"><option value="person">Person</option><option value="firma">Firma</option></select></div>
      <div class="form-group" id="reBeziehungFeld"><label class="form-label" for="reBeziehung">Beziehung <span class="req">*</span></label>
        <select class="form-select" id="reBeziehung"><option value="">Bitte wählen</option>${Object.entries(BEZIEHUNG).map(([k, x]) => `<option value="${k}">${x}</option>`).join('')}</select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label" for="reName"><span id="reNameText">Vor- und Nachname</span> <span class="req">*</span></label><input class="form-input" id="reName" maxlength="120" autocomplete="off"></div>
      <div class="form-group"><label class="form-label" for="reEmail">E-Mail für Rechnungen</label><input class="form-input" id="reEmail" type="email" maxlength="200" autocomplete="off">
        <div class="re-hinweis" id="reEmailHinweis" hidden>Am besten die Adresse der Buchhaltung, nicht der vorgesetzten Person.</div></div>
    </div>
    <div class="form-row re-anschrift">
      <div class="form-group"><label class="form-label" for="reStrasse">Straße + Hausnummer <span class="req">*</span></label><input class="form-input" id="reStrasse" maxlength="90" autocomplete="off"></div>
      <div class="form-group"><label class="form-label" for="rePlz">PLZ <span class="req">*</span></label><input class="form-input" id="rePlz" maxlength="12" autocomplete="off"></div>
      <div class="form-group"><label class="form-label" for="reOrt">Ort <span class="req">*</span></label><input class="form-input" id="reOrt" maxlength="60" autocomplete="off"></div>
    </div>
    <div class="form-group" id="reNachweisFeld" hidden><label class="form-label" for="reNachweis">Betreuerausweis bzw. Vollmacht eingesehen am</label><input class="form-input" id="reNachweis" type="date" min="1900-01-01">
      <div class="re-hinweis">Nur eintragen, wenn Zahlungsangelegenheiten umfasst sind.</div></div>
    <div class="form-group"><label class="form-label" for="reKosten">Schriftliche Kostenübernahme vom (falls vorhanden)</label><input class="form-input" id="reKosten" type="date" min="1900-01-01">
      <div class="re-hinweis">Mit Datum mahnt Praxura die Patientin bzw. den Patienten für diese Rechnungen nicht.</div></div>
    <div id="reEinwilligung" class="re-einwilligung" hidden>
      <b>Einwilligung der Patientin bzw. des Patienten</b>
      <p id="reVorhanden" class="re-hinweis" hidden></p>
      <div id="reNeu"><p id="reText" class="re-text"></p>
        <button type="button" class="btn-ghost" id="reDrucken">Zum Unterschreiben drucken</button>
        <label class="form-label" for="reZustimmung" id="reZustimmungText"></label><input class="form-input" id="reZustimmung" type="date" min="1900-01-01">
        <div class="re-hinweis">Ohne Datum wird der Empfänger gespeichert, Rechnungen gehen aber weiter an die Patientin bzw. den Patienten.</div></div>
    </div>
  </div>`;

/** Formularwerte, bereinigt. @returns {Empfaenger} */
function ausFormular() {
  if (!feld('reAn')?.checked) return { ...LEER };
  const art = feld('reArt').value, bez = art === 'person' ? feld('reBeziehung').value || null : null;
  return {
    rechnung_an_art: art, rechnung_an_beziehung: bez, rechnung_an_name: t(feld('reName').value) || null,
    rechnung_an_strasse: t(feld('reStrasse').value) || null, rechnung_an_plz: t(feld('rePlz').value) || null,
    rechnung_an_ort: t(feld('reOrt').value) || null, rechnung_an_email: t(feld('reEmail').value) || null,
    rechnung_an_nachweis_am: ['betreuung', 'bevollmaechtigt'].includes(String(bez)) ? feld('reNachweis').value || null : null,
    rechnung_an_kostenuebernahme_am: feld('reKosten').value || null,
  };
}

/** Eingaben prüfen. @param {Empfaenger} e @param {{ geburtsdatum?: string|null, zustimmung?: string|null, heute?: string }} [o] @returns {string|null} */
export function pruefeEmpfaenger(e, { geburtsdatum = null, zustimmung = null, heute = berlinHeute() } = {}) {
  if (!e.rechnung_an_art) return null;
  if (e.rechnung_an_art === 'person' && !e.rechnung_an_beziehung) return 'Rechnungsempfänger: Bitte die Beziehung auswählen.';
  if (!e.rechnung_an_name) return 'Rechnungsempfänger: Bitte den Namen eintragen.';
  if (!e.rechnung_an_strasse || !e.rechnung_an_plz || !e.rechnung_an_ort) return 'Rechnungsempfänger: Bitte die vollständige Anschrift eintragen.';
  if (e.rechnung_an_email && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(e.rechnung_an_email)) return 'Rechnungsempfänger: Bitte die E-Mail-Adresse prüfen.';
  if (e.rechnung_an_beziehung === 'vertretung' && !unter18(geburtsdatum, heute) && !zustimmung) return 'Rechnungsempfänger: Eine gesetzliche Vertretung gibt es nur bei Patienten unter 18. Bitte eine andere Beziehung wählen.';
  if ([e.rechnung_an_nachweis_am, e.rechnung_an_kostenuebernahme_am, zustimmung].some((d) => d && d > heute)) return 'Rechnungsempfänger: Ein Datum liegt in der Zukunft.';
  return null;
}

function zeichne() {
  const e = ausFormular(), an = !!e.rechnung_an_art, firma = e.rechnung_an_art === 'firma';
  feld('reFelder').hidden = !an;
  if (!an) return;
  feld('reBeziehungFeld').hidden = firma;
  feld('reNameText').textContent = firma ? 'Firma' : 'Vor- und Nachname';
  feld('reEmailHinweis').hidden = !firma;
  feld('reNachweisFeld').hidden = !['betreuung', 'bevollmaechtigt'].includes(String(e.rechnung_an_beziehung));
  const komplett = !!(e.rechnung_an_name && e.rechnung_an_strasse && e.rechnung_an_plz && e.rechnung_an_ort && (firma || e.rechnung_an_beziehung));
  const noetig = brauchtEinwilligung(e, feld('lead-geburtsdatum')?.value);
  const liegtVor = komplett && stand.einwilligung === `${e.rechnung_an_art}|${empfaengerZeile(e)}`;
  feld('reEinwilligung').hidden = !noetig || !komplett;
  feld('reVorhanden').hidden = !liegtVor;
  feld('reVorhanden').textContent = 'Liegt für diesen Empfänger vor. Widerruf in der Akte unter „Einwilligungen“.';
  feld('reNeu').hidden = liegtVor;
  feld('reText').textContent = komplett ? einwilligungsText(e) : '';
  feld('reDrucken').hidden = !firma;
  feld('reZustimmungText').textContent = firma ? 'Unterschriebene Einwilligung liegt vor, unterschrieben am' : 'Dieser Erklärung ausdrücklich zugestimmt am';
}

function drucke() {
  const e = ausFormular(), win = window.open('', '_blank');
  if (!win) return;
  const wer = [feld('lead-first-name')?.value, feld('lead-last-name')?.value].map(t).filter(Boolean).join(' ');
  win.document.write(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Einwilligung</title><style>body{font:12pt/1.6 Georgia,serif;max-width:17cm;margin:2cm auto;padding:0 1cm}.u{margin-top:2.5cm;border-top:1px solid #000;padding-top:4px}</style></head><body>
    <h1 style="font-size:16pt">Einwilligung: Rechnung an eine Firma</h1><p>Patient:in: ${esc(wer)}</p><p>${esc(einwilligungsText(e))}</p><div class="u">Ort, Datum, Unterschrift</div><p style="font-size:9pt">Textversion: ${esc(TEXT_VERSION.firma)}</p></body></html>`);
  win.document.close(); win.focus(); win.print();
}

/** Beim Öffnen des Patientenfensters. @param {any} [lead]  Zeile aus dem Patientencache (select *) */
export function fuelleEmpfaenger(lead) {
  const box = document.getElementById('lead-rechnung-an');
  if (!box) return;
  if (!box.firstElementChild) {
    box.innerHTML = FORMULAR;
    box.addEventListener('input', zeichne);
    box.addEventListener('change', zeichne);
    feld('reDrucken').addEventListener('click', drucke);
    feld('lead-geburtsdatum')?.addEventListener('change', zeichne);
    attachPlzOrt(feld('rePlz'), feld('reOrt'));
  }
  const e = /** @type {Empfaenger} */ (Object.fromEntries(Object.keys(LEER).map((k) => [k, lead?.[k] ?? null])));
  // Ohne die Spalten (Box vor dem Update) bleibt der Block weg und wird nicht geschrieben.
  const bereit = !lead?.id || 'rechnung_an_art' in lead;
  stand = { leadId: lead?.id || null, bereit, gespeichert: e, einwilligung: null };
  box.hidden = !bereit;
  feld('reAn').checked = !!e.rechnung_an_art;
  feld('reArt').value = e.rechnung_an_art || 'person';
  for (const [id, k] of /** @type {[string, keyof Empfaenger][]} */ ([['reBeziehung', 'rechnung_an_beziehung'], ['reName', 'rechnung_an_name'], ['reStrasse', 'rechnung_an_strasse'],
    ['rePlz', 'rechnung_an_plz'], ['reOrt', 'rechnung_an_ort'], ['reEmail', 'rechnung_an_email'], ['reNachweis', 'rechnung_an_nachweis_am'], ['reKosten', 'rechnung_an_kostenuebernahme_am']])) feld(id).value = e[k] || '';
  feld('reZustimmung').value = '';
  zeichne();
}

/** Ob für den gespeicherten Empfänger eine Einwilligung vorliegt; nur für die Anzeige. @param {any} sb @param {string|null|undefined} leadId */
export async function ladeEinwilligung(sb, leadId) {
  if (!leadId || !stand.gespeichert.rechnung_an_art) return;
  const { data } = await sb.from('patient_consents').select('empfaenger,text_version').eq('patient_id', leadId).eq('consent_type', 'schweigepflicht').is('revoked_at', null);
  if (stand.leadId !== leadId) return;
  const art = stand.gespeichert.rechnung_an_art, zeile = empfaengerZeile(stand.gespeichert);
  if ((data || []).some((/** @type {any} */ c) => c.empfaenger === zeile && String(c.text_version).startsWith(`rechnung-dritte-${art}-`))) stand.einwilligung = `${art}|${zeile}`;
  zeichne();
}

const geaendert = (/** @type {any} */ e) => Object.keys(LEER).some((k) => e[k] !== (/** @type {any} */ (stand.gespeichert))[k]);

/** Vor dem Speichern des Patienten. Unveränderte Angaben sperren die Akte nie (z. B. nach dem 18. Geburtstag). @param {string} geburtsdatum @returns {string|null} */
export const empfaengerFehler = (geburtsdatum) => (!stand.bereit || !feld('reAn') || (!geaendert(ausFormular()) && !feld('reZustimmung').value && !feld('reZustimmung').validity?.badInput) ? null
  : ['reNachweis', 'reKosten', 'reZustimmung'].some((id) => feld(id).validity?.badInput) ? 'Rechnungsempfänger: Bitte die Datumsangaben prüfen.'
    : pruefeEmpfaenger(ausFormular(), { geburtsdatum, zustimmung: feld('reZustimmung').value || (stand.einwilligung ? berlinHeute() : null) }));

/**
 * Nach dem Speichern des Patienten: Empfänger und, falls bestätigt, die Einwilligung schreiben.
 * @param {any} sb @param {any} lead  gespeicherte Zeile @param {string|null} userId
 * @returns {Promise<string|null>} Fehlertext für die Praxis
 */
export async function speichereEmpfaenger(sb, lead, userId) {
  if (!stand.bereit || !feld('reAn') || !lead?.id || (stand.leadId && stand.leadId !== lead.id)) return null;
  const e = ausFormular(), zustimmung = feld('reZustimmung').value, einwilligung = stand.einwilligung;
  if (geaendert(e)) {
    const { error } = await sb.from('leads').update(e).eq('id', lead.id);
    if (error) { console.error('[rechnungsempfaenger] speichern:', error.message); return 'Der Patient ist gespeichert, der Rechnungsempfänger nicht. Bitte erneut öffnen und speichern.'; }
  }
  if (!e.rechnung_an_art || !zustimmung || !brauchtEinwilligung(e, lead.geburtsdatum) || einwilligung === `${e.rechnung_an_art}|${empfaengerZeile(e)}`) return null;
  const firma = e.rechnung_an_art === 'firma', minderjaehrig = unter18(lead.geburtsdatum);
  const wer = minderjaehrig ? `Gesetzliche Vertretung von ${nameVon(lead)}` : nameVon(lead);
  const text = `${einwilligungsText(e)}\n\n${firma ? `Unterschriebene Einwilligung liegt der Praxis vor, unterschrieben am ${datumDe(zustimmung)}.` : `${minderjaehrig ? 'Die gesetzliche Vertretung' : 'Die Patientin bzw. der Patient'} hat dieser Erklärung am ${datumDe(zustimmung)} ausdrücklich zugestimmt.`}`;
  const { error } = await sb.from('patient_consents').insert({
    owner_id: lead.owner_id, business_id: lead.business_id || null, patient_id: lead.id, consent_type: 'schweigepflicht',
    empfaenger: empfaengerZeile(e), text_version: TEXT_VERSION[e.rechnung_an_art], text_snapshot: text, text_sha256: await sha256Hex(text),
    signed_name: wer, signed_rolle: minderjaehrig ? 'gesetzliche_vertretung' : 'patient',
    consented_at: zustimmung === berlinHeute() ? new Date().toISOString() : `${zustimmung}T12:00:00+01:00`, captured_by_user_id: userId || null,
  });
  if (error) { console.error('[rechnungsempfaenger] Einwilligung:', error.message); return 'Der Empfänger ist gespeichert, die Einwilligung nicht. Bitte erneut öffnen und das Datum noch einmal eintragen.'; }
  return null;
}
