/**
 * module/ergo-schiene.js — Temporäre Schienen in der Ergotherapie (Scheibe E7).
 *
 * Eingabe je Schiene in der Verordnung und am Termin der Anpassung,
 * Kostenvoranschlag ab 400,01 € inkl. Druckblatt, ±10-%-Prüfung, 54406-Hinweis.
 *
 * Vertragliche Grundlagen:
 * - Anlage 2 § 125 SGB V (01.07.2026) A Z. 351–360 (400,00 / 400,01 €),
 *   B(2) Z. 438–461 (KVA-Mindestinhalte, ±10 %, G-30), B(4) Z. 479–481 (zuzahlungsfrei)
 * - Anlage 1 (16.03.2026) Ziff. 6 Z. 1100–1206 (nur mit MFB/SPB, Grenze je Schiene)
 * - Vertrag § 125 SGB V § 18 Abs. 5 Z. 1350–1354 (9 Kalendermonate Frist), Abs. 11 (keine Teilabrechnung)
 */

import { brandingAus } from './branding.js?v=20261214c1';
import { esc } from './start-aufgaben.js?v=20261225bt2';

/** Kostenvoranschlagsgrenze je Schiene in ganzen Cent (400,00 €). */
export const SCHIENE_KVA_GRENZE_CENT = 40000;

/** Höchstzahl Schienen je Verordnung (DB-CHECK 0196). */
export const SCHIENE_MAX = 5;
/** Je Blankoverordnung höchstens zwei (Anlage 2 § 125a, Z. 293–295). @param {any} rx */
export const maxSchienen = (rx) => (rx?.is_blanko || rx?.rezept_typ === 'blanko' ? 2 : SCHIENE_MAX);

/** Maximaler Betrag je Schiene in Cent (DB-CHECK 0196). */
export const SCHIENE_MAX_BETRAG_CENT = 1000000;

/** Einzelner Schalter für 54406/54446 (Spiegel von api-backend/lib/ergo-schiene.js). */
export const SCHIENE_54406_ABRECHENBAR = false;

/** Hinweistext laut Anlage 2 B(2) Z. 456–461 (G-30). */
export const SCHIENE_HINWEIS_G30 =
  'Erstellen eines Kostenvoranschlages, Indikations- und Funktionsüberprüfung, Beratungen und Kontrollen sind Bestandteil der Hauptleistung und nicht gesondert berechenbar.';

const MFB_SPB_SUFFIXE = new Set([
  '4102', '4122', '4107', '4127', '4205', '4225', '4209', '4229',
  '4103', '4123', '4108', '4128', '4206', '4226', '4210', '4230',
  '4142', '4162', '4147', '4167', '4245', '4265', '4249', '4269',
]);

const ART_OPTIONEN = [
  { id: 'lagerung', label: 'Lagerungsschiene' },
  { id: 'funktion', label: 'Funktionsschiene' },
  { id: 'redression', label: 'Redressionsschiene' },
  { id: 'sonstige', label: 'Sonstige Schiene' },
];

const SEITE_OPTIONEN = [
  { id: '', label: 'keine Angabe' },
  { id: 'links', label: 'links' },
  { id: 'rechts', label: 'rechts' },
  { id: 'beide', label: 'beide' },
];

const VORGANG_OPTIONEN = [
  { id: 'neu', label: 'Neu' },
  { id: 'korrektur', label: 'Korrektur' },
];

const KVA_STATUS_OPTIONEN = [
  { id: 'erstellt', label: 'erstellt' },
  { id: 'eingereicht', label: 'eingereicht' },
  { id: 'genehmigt', label: 'genehmigt' },
  { id: 'abgelehnt', label: 'abgelehnt' },
];

const RE_ISO_DATUM = /^\d{4}-\d{2}-\d{2}$/;

/** Leere Schiene — Betrag wird NIE vorgeschlagen oder vorausgefüllt. */
export function leereSchiene(abgegebenAm = '') {
  return {
    art: 'lagerung',
    koerperteil: '',
    seite: '',
    material: '',
    minuten: null,
    betrag_cent: null,
    abgegeben_am: RE_ISO_DATUM.test(String(abgegebenAm || '')) ? String(abgegebenAm) : '',
    vorgang: 'neu',
    kva: null,
  };
}

/** @param {unknown} minuten */
export function berechneKvaIntervalle(minuten) {
  const m = Number(minuten);
  if (!Number.isFinite(m) || m <= 0) return 0;
  return Math.ceil(m / 15);
}

/** @param {number | null | undefined} kvaBetragCent @param {number | null | undefined} endBetragCent */
export function pruefeKvaAbweichung(kvaBetragCent, endBetragCent) {
  if (!Number.isInteger(kvaBetragCent) || /** @type {number} */ (kvaBetragCent) <= 0
    || !Number.isInteger(endBetragCent) || /** @type {number} */ (endBetragCent) <= 0) {
    return { ok: false, message: 'Betrag oder Voranschlag-Betrag fehlt oder ist ungültig.' };
  }
  const k = /** @type {number} */ (kvaBetragCent);
  const e = /** @type {number} */ (endBetragCent);
  if (Math.abs(e - k) * 100 > k * 10) {
    return {
      ok: false,
      code: 'SCHIENE_KVA_ABWEICHUNG_UEBER_10_PROZENT',
      message: 'Der Endbetrag weicht um mehr als 10 % vom Kostenvoranschlag ab. Bitte einen neuen Kostenvoranschlag erstellen.',
    };
  }
  return { ok: true };
}

/** @param {{ betrag_cent?: number | null, kva?: { betrag_cent?: number | null } | null } | null | undefined} schiene */
export function brauchtKva(schiene) {
  const b = Number.isInteger(schiene?.betrag_cent) ? Number(schiene?.betrag_cent) : null;
  const k = Number.isInteger(schiene?.kva?.betrag_cent) ? Number(schiene?.kva?.betrag_cent) : null;
  return (b != null && b > SCHIENE_KVA_GRENZE_CENT) || (b == null && k != null && k > SCHIENE_KVA_GRENZE_CENT);
}

/** @param {any} schiene @param {boolean} [blanko=false] */
export function schienePositionFuer(schiene, blanko = false) {
  const ueber = brauchtKva(schiene);
  if (blanko) return ueber ? '54446' : '54445';
  return ueber ? '54406' : '54405';
}

/** @param {unknown} code */
function istMfbOderSpbCode(code) {
  const c = String(code ?? '').trim().toUpperCase();
  return /^[568X]\d{4}$/.test(c) && MFB_SPB_SUFFIXE.has(c.slice(1));
}

/** @param {any} rx */
export function hatMotorischOderSensomotorisch(rx) {
  const items = Array.isArray(rx?.heilmittel_items) ? rx.heilmittel_items : [];
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    if (istMfbOderSpbCode(it.code || it.position)) return true;
    if (/motorisch[- ]?funktionell|sensomotorisch[- ]?perzeptiv|\bMFB\b|\bSPB\b/i.test(String(it.bezeichnung || ''))) return true;
  }
  if (istMfbOderSpbCode(rx?.heilmittel_position)) return true;
  const texte = [rx?.heilmittel, rx?.heilmittel_feld_text].filter(Boolean).join(' ');
  if (/motorisch[- ]?funktionell|sensomotorisch[- ]?perzeptiv|\bMFB\b|\bSPB\b/i.test(texte)) return true;
  if (rx?.is_blanko && /^SB1/i.test(String(rx?.diagnosegruppe || '').trim())) return true;
  return false;
}

/** @param {any} rx */
export function istErgoRx(rx) {
  const b = String(rx?.therapie_bereich || rx?.therapiebereich || '').trim().toLowerCase();
  return b === 'ergo' || b === 'ergotherapie' || b === 'ergotherapy';
}

/** @param {any} rx */
export function istFestgeschrieben(rx) {
  return !!(rx?.belegnummer || rx?.abrechnung_id || rx?.extern_abgerechnet_am || rx?.status === 'billed');
}

/** Einreichungsfrist: 9 Kalendermonate ab Ende des Abschlussmonats (TT.MM.JJJJ). @param {string | null | undefined} abschlusstag */
export function einreichungsfristNachAbschluss(abschlusstag) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(abschlusstag || '').trim());
  if (!m) return null;
  const frist = new Date(Date.UTC(Number(m[1]), Number(m[2]) + 9, 0));
  return `${String(frist.getUTCDate()).padStart(2, '0')}.${String(frist.getUTCMonth() + 1).padStart(2, '0')}.${frist.getUTCFullYear()}`;
}

/** @param {number | null | undefined} cent */
export function fmtCent(cent) {
  if (!Number.isInteger(cent)) return '';
  return (/** @type {number} */ (cent) / 100).toFixed(2).replace('.', ',');
}

/** @param {unknown} str @returns {number | null | typeof NaN} */
export function parseEuroZuCent(str) {
  const s = String(str ?? '').trim();
  if (!s) return null;
  const norm = s.replace(/\s|€/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(norm)) return NaN;
  const val = Math.round(Number(norm) * 100);
  return Number.isSafeInteger(val) ? val : NaN;
}

const datumDe = (/** @type {unknown} */ d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(d || '');
};

const artLabel = (/** @type {string} */ id) => ART_OPTIONEN.find((o) => o.id === id)?.label || id || 'Temporäre Schiene';

/**
 * Bereinigt und prüft Schienenliste vor dem Speichern in `prescriptions.schienen`.
 * Lässt `betrag_cent` weg, wenn leer (DB-CHECK 0196 prüft `@.type() != "number"`).
 * @param {any[]} liste @param {any} rx
 */
export function bereinigeSchienenFuerDb(liste, rx) {
  if (!Array.isArray(liste) || liste.length === 0) return { ok: true, schienen: null };
  if (liste.length > maxSchienen(rx)) return { ok: false, fehler: `Höchstens ${maxSchienen(rx)} Schienen je Verordnung zulässig.` };
  if (rx && !hatMotorischOderSensomotorisch(rx)) {
    return { ok: false, fehler: 'Eine temporäre Schiene ist nur zusammen mit motorisch-funktioneller oder sensomotorisch-perzeptiver Behandlung zulässig.' };
  }
  const out = [];
  for (let i = 0; i < liste.length; i++) {
    const s = liste[i] || {};
    /** @type {Record<string, any>} */
    const e = {
      art: String(s.art || 'lagerung').trim().slice(0, 80),
      koerperteil: String(s.koerperteil || '').trim().slice(0, 120),
      seite: ['links', 'rechts', 'beide'].includes(s.seite) ? s.seite : '',
      material: String(s.material || '').trim().slice(0, 240),
      abgegeben_am: RE_ISO_DATUM.test(String(s.abgegeben_am || '')) ? String(s.abgegeben_am) : '',
      vorgang: s.vorgang === 'korrektur' ? 'korrektur' : 'neu',
    };
    if (s.minuten !== null && s.minuten !== undefined && s.minuten !== '') {
      const m = Number(s.minuten);
      if (!Number.isInteger(m) || m < 0 || m > 2400) return { ok: false, fehler: `Schiene ${i + 1}: Arbeitszeit muss eine ganze Zahl in Minuten sein.` };
      e.minuten = m;
    }
    if (s.betrag_cent !== null && s.betrag_cent !== undefined && s.betrag_cent !== '') {
      const c = Number(s.betrag_cent);
      if (!Number.isInteger(c) || c < 1 || c > SCHIENE_MAX_BETRAG_CENT) {
        return { ok: false, fehler: `Schiene ${i + 1}: Betrag muss zwischen 0,01 € und 10.000,00 € liegen (oder leer bleiben).` };
      }
      e.betrag_cent = c;
    }
    if (s.kva && typeof s.kva === 'object') {
      /** @type {Record<string, any>} */
      const kva = {
        art_lokalisation: String(s.kva.art_lokalisation || '').trim().slice(0, 200),
        material: String(s.kva.material || '').trim().slice(0, 240),
        status: ['erstellt', 'eingereicht', 'genehmigt', 'abgelehnt'].includes(s.kva.status) ? s.kva.status : 'erstellt',
        erstellt_am: RE_ISO_DATUM.test(String(s.kva.erstellt_am || '')) ? String(s.kva.erstellt_am) : '',
        eingereicht_am: RE_ISO_DATUM.test(String(s.kva.eingereicht_am || '')) ? String(s.kva.eingereicht_am) : '',
        genehmigt_am: RE_ISO_DATUM.test(String(s.kva.genehmigt_am || '')) ? String(s.kva.genehmigt_am) : '',
        genehmigung_nummer: String(s.kva.genehmigung_nummer || '').trim().slice(0, 80),
        abgelehnt_am: RE_ISO_DATUM.test(String(s.kva.abgelehnt_am || '')) ? String(s.kva.abgelehnt_am) : '',
      };
      if (s.kva.minuten !== null && s.kva.minuten !== undefined && s.kva.minuten !== '') {
        const km = Number(s.kva.minuten);
        if (!Number.isInteger(km) || km < 0 || km > 2400) return { ok: false, fehler: `Schiene ${i + 1}: KVA-Arbeitszeit ungültig.` };
        kva.minuten = km;
      }
      if (s.kva.betrag_cent !== null && s.kva.betrag_cent !== undefined && s.kva.betrag_cent !== '') {
        const kc = Number(s.kva.betrag_cent);
        if (!Number.isInteger(kc) || kc < 1 || kc > SCHIENE_MAX_BETRAG_CENT) return { ok: false, fehler: `Schiene ${i + 1}: KVA-Betrag ungültig.` };
        kva.betrag_cent = kc;
      }
      e.kva = kva;
    }
    out.push(e);
  }
  return { ok: true, schienen: out };
}

/**
 * Prüft Schienen einer Ergo-Verordnung für die Abrechnungsfreigabe (Browser).
 * @param {any} rx
 * @returns {{ gesperrt: boolean, grund: string }}
 */
export function schienenAbrechnungHinweis(rx) {
  if (!istErgoRx(rx) || !Array.isArray(rx?.schienen) || rx.schienen.length === 0) return { gesperrt: false, grund: '' };
  const blanko = !!(rx.is_blanko || rx.rezept_typ === 'blanko');
  for (let i = 0; i < rx.schienen.length; i++) {
    const sc = rx.schienen[i];
    const pos = schienePositionFuer(sc, blanko);
    if (pos === '54406' || pos === '54446') {
      if (!SCHIENE_54406_ABRECHENBAR) {
        const frist = einreichungsfristNachAbschluss(sc.abgegeben_am);
        return {
          gesperrt: true,
          grund: `Für die genehmigte Schiene fehlt ein bestätigter Schlüssel. Bitte bei Kasse oder Annahmestelle schriftlich erfragen.${frist ? ` Einreichen bis ${frist}.` : ''}`,
        };
      }
    }
    if (!Number.isInteger(sc?.betrag_cent) || sc.betrag_cent <= 0) {
      return {
        gesperrt: true,
        grund: `Für die temporäre Schiene (${pos}) fehlt der Betrag (muss größer als 0,00 € sein). Bitte den Betrag in der Verordnung eintragen.`,
      };
    }
    if (!RE_ISO_DATUM.test(String(sc.abgegeben_am || ''))) {
      return { gesperrt: true, grund: `Bei Schiene ${i + 1} fehlt das Abgabedatum. Bitte in der Verordnung eintragen oder die Schiene dort entfernen.` };
    }
  }
  return { gesperrt: false, grund: '' };
}

/**
 * Speichert `prescriptions.schienen` über Supabase (mit RLS + Trigger 0196).
 * @param {any} supabase @param {any} rx @param {any[]} liste
 * @returns {Promise<{ ok: boolean, schienen?: any[] | null, updated_at?: string, fehler?: string }>}
 */
export async function speichereSchienen(supabase, rx, liste) {
  const pruef = bereinigeSchienenFuerDb(liste, rx);
  if (!pruef.ok) return { ok: false, fehler: pruef.fehler };
  if (!supabase || !rx?.id) return { ok: false, fehler: 'Verordnung konnte nicht zugeordnet werden.' };
  const schreiben = supabase.from('prescriptions').update({ schienen: pruef.schienen }).eq('id', rx.id);
  // Den Zeitstempel setzt ein Trigger. Hat inzwischen jemand anderes gespeichert, trifft die Änderung keine Zeile.
  const { data, error } = await (rx.updated_at ? schreiben.eq('updated_at', rx.updated_at) : schreiben).select('id, updated_at');
  if (error) {
    const code = String(error.code || '');
    const msg = String(error.message || '');
    if ((code === '42703' || code === 'PGRST204') && /schienen/i.test(msg)) {
      return { ok: false, fehler: 'Schienen können erst gespeichert werden, wenn Datenbank-Migration 0196 eingespielt ist.' };
    }
    if (/Abgerechnete Verordnung ist festgeschrieben/i.test(msg)) {
      return { ok: false, fehler: 'Diese Verordnung ist bereits abgerechnet. Angaben zu Schienen können nicht mehr geändert werden (GoBD, § 302 SGB V).' };
    }
    if (code === '23514' && /schienen/i.test(msg)) {
      return { ok: false, fehler: 'Ungültige Angaben zu den Schienen. Bitte Betrag und Anzahl prüfen.' };
    }
    return { ok: false, fehler: 'Schienen konnten nicht gespeichert werden. Bitte noch einmal versuchen.' };
  }
  if (!data?.length) return { ok: false, fehler: 'Nicht gespeichert: Die Verordnung wurde inzwischen geändert oder ist für Sie gesperrt. Bitte neu laden und noch einmal eintragen.' };
  return { ok: true, schienen: pruef.schienen, updated_at: data[0].updated_at };
}

// ── Kostenvoranschlag als eigenes Druckblatt (Punkt 4) ───────────────────────

/**
 * Eigenständiges HTML-Druckblatt für den Kostenvoranschlag ab 400,01 € (Anlage 2 B(2) Z. 438–461).
 * @param {{ praxis?: any, patient?: any, verordnung?: any, schiene: any }} args
 */
export function schieneDruckKvaHtml({ praxis = {}, patient = {}, verordnung = {}, schiene = {} }) {
  const kva = schiene.kva || {};
  const artLok = kva.art_lokalisation || [artLabel(schiene.art), schiene.koerperteil, schiene.seite].filter(Boolean).join(' · ');
  const material = kva.material || schiene.material || '—';
  const min = kva.minuten ?? schiene.minuten ?? 0;
  const intervalle = berechneKvaIntervalle(min);
  const betragCent = Number.isInteger(kva.betrag_cent) ? kva.betrag_cent : schiene.betrag_cent;
  const betragText = Number.isInteger(betragCent) ? `${fmtCent(betragCent)} €` : '—';
  const pos = schienePositionFuer(schiene, !!(verordnung.is_blanko || verordnung.rezept_typ === 'blanko'));
  const absender = [
    praxis.name ? `<strong>${esc(praxis.name)}</strong>` : '',
    esc([praxis.strasse, praxis.plzOrt].filter(Boolean).join(', ')),
    praxis.ik ? `IK: ${esc(praxis.ik)}` : '',
  ].filter(Boolean).join('<br>');

  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Kostenvoranschlag temporäre Schiene</title><style>
    @page{margin:18mm 16mm}
    body{font:13px/1.5 system-ui,sans-serif;color:#111;margin:0}@media screen{body{margin:24px;max-width:740px}}
    header{border-bottom:1px solid #888;padding-bottom:8px;margin-bottom:16px}
    h1{font-size:18px;margin:0 0 6px}h2{font-size:14px;margin:16px 0 6px;border-bottom:1px solid #ccc;padding-bottom:3px}
    table{width:100%;border-collapse:collapse;margin:8px 0}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #ddd;vertical-align:top}
    th{width:38%;color:#333;font-weight:600}.summe{font-size:16px;font-weight:700}.hinweis{margin-top:16px;padding:10px 12px;border:1px solid #bbb;font-size:12px}
    .unterschrift{margin-top:32px;display:flex;justify-content:space-between;gap:24px}.linie{flex:1;border-top:1px solid #444;padding-top:4px;font-size:11px;color:#444}
  </style></head><body>
    ${absender ? `<header>${absender}</header>` : ''}
    <h1>Kostenvoranschlag – Ergotherapeutische temporäre Schiene (Pos. ${esc(pos)})</h1>
    <p>Anlage 2 zum Vertrag nach § 125 Abs. 1 SGB V (ab 400,01 € je Schiene · zuzahlungsfrei)</p>
    <h2>Versicherte / Verordnung</h2>
    <table>
      <tr><th>Patient</th><td>${esc(patient.name || '—')}</td></tr>
      ${patient.geburtsdatum ? `<tr><th>Geburtsdatum</th><td>${esc(datumDe(patient.geburtsdatum))}</td></tr>` : ''}
      ${patient.versichertennummer ? `<tr><th>Versichertennummer</th><td>${esc(patient.versichertennummer)}</td></tr>` : ''}
      ${patient.krankenkasse ? `<tr><th>Krankenkasse</th><td>${esc(patient.krankenkasse)}</td></tr>` : ''}
      ${verordnung.ausstellungsdatum ? `<tr><th>Verordnungsdatum</th><td>${esc(datumDe(verordnung.ausstellungsdatum))}</td></tr>` : ''}
      ${verordnung.diagnosegruppe || verordnung.icd10 ? `<tr><th>Diagnosegruppe / ICD-10</th><td>${esc([verordnung.diagnosegruppe, verordnung.icd10].filter(Boolean).join(' · '))}</td></tr>` : ''}
    </table>
    <h2>Angaben zur Schiene</h2>
    <table>
      <tr><th>Art und Lokalisation</th><td>${esc(artLok || '—')}</td></tr>
      <tr><th>Materialaufwand</th><td>${esc(material)}</td></tr>
      <tr><th>Arbeitsaufwand (je angefangene 15 Min.)</th><td>${intervalle} × 15 Min.${min ? ` (${esc(String(min))} Min.)` : ''}</td></tr>
      <tr><th>Voraussichtlicher Endbetrag (zuzahlungsfrei)</th><td class="summe">${esc(betragText)}</td></tr>
      ${kva.erstellt_am ? `<tr><th>Erstellt am</th><td>${esc(datumDe(kva.erstellt_am))}</td></tr>` : ''}
    </table>
    <div class="hinweis">
      <strong>Hinweis (Anlage 2 Abschnitt B Abs. 2):</strong> ${esc(SCHIENE_HINWEIS_G30)}
      Die endgültige Abrechnung darf höchstens um 10 % vom Kostenvoranschlag abweichen.
    </div>
    <div class="unterschrift">
      <div class="linie">Ort, Datum</div>
      <div class="linie">Stempel / Unterschrift Leistungserbringer</div>
    </div>
  </body></html>`;
}

// ── UI-Rendering (Verordnung & Termin der Anpassung) ─────────────────────────

/** @param {any} sc @param {number} idx @param {{ fest: boolean, blanko: boolean, kompakt: boolean, prefix: string }} opt */
function schieneEintragHtml(sc, idx, { fest, blanko, kompakt, prefix }) {
  const pos = schienePositionFuer(sc, blanko);
  const kvaNoetig = brauchtKva(sc);
  const kva = sc.kva || null;
  const min = sc.minuten ?? '';
  const iv = berechneKvaIntervalle(min);
  const betragStr = fmtCent(sc.betrag_cent);
  const abw = (kvaNoetig && kva && Number.isInteger(kva.betrag_cent) && Number.isInteger(sc.betrag_cent))
    ? pruefeKvaAbweichung(kva.betrag_cent, sc.betrag_cent) : null;
  const frist = kvaNoetig ? einreichungsfristNachAbschluss(sc.abgegeben_am) : null;
  const id = (/** @type {string} */ k) => `${prefix}Schiene-${idx}-${k}`;
  const dis = fest ? 'disabled' : '';
  const gridStyle = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-top:6px;';
  const feldStyle = 'display:flex;flex-direction:column;gap:3px;min-width:0;';
  const lblStyle = 'font-size:11px;font-weight:600;color:var(--text-muted);';
  const inpStyle = 'min-height:40px;width:100%;box-sizing:border-box;font-size:13px;';

  const kvaHtml = (kvaNoetig || kva) ? `
    <div data-schiene-kva style="margin-top:10px;padding:10px;border:1px solid var(--border);border-radius:10px;background:var(--bg-main);">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <strong style="font-size:12px;color:var(--text-main);">Kostenvoranschlag (ab 400,01 € · Pos. ${esc(pos)})</strong>
        <button type="button" class="btn-secondary btn-sm" data-schiene-kva-druck="${idx}" style="min-height:36px;">Kostenvoranschlag drucken</button>
      </div>
      <div style="${gridStyle}">
        <label style="${feldStyle}"><span style="${lblStyle}">Art &amp; Lokalisation</span>
          <input type="text" id="${id('kvaArt')}" class="form-input" style="${inpStyle}" data-sc-feld="kva.art_lokalisation" value="${esc(kva?.art_lokalisation ?? '')}" placeholder="z. B. Funktionsschiene Handgelenk rechts" ${dis}>
        </label>
        <label style="${feldStyle}"><span style="${lblStyle}">Material (KVA)</span>
          <input type="text" id="${id('kvaMat')}" class="form-input" style="${inpStyle}" data-sc-feld="kva.material" value="${esc(kva?.material ?? '')}" placeholder="Materialaufwand" ${dis}>
        </label>
        <label style="${feldStyle}"><span style="${lblStyle}">Aufwand Min. (${berechneKvaIntervalle(kva?.minuten ?? min)} × 15 Min.)</span>
          <input type="number" min="0" step="1" id="${id('kvaMin')}" class="form-input" style="${inpStyle}" data-sc-feld="kva.minuten" value="${esc(kva?.minuten ?? min)}" ${dis}>
        </label>
        <label style="${feldStyle}"><span style="${lblStyle}">Voranschlag-Betrag (€)</span>
          <input type="text" inputmode="decimal" id="${id('kvaBetrag')}" class="form-input" style="${inpStyle}" data-sc-feld="kva.betrag_cent" value="${esc(fmtCent(kva?.betrag_cent))}" placeholder="z. B. 500,00" ${dis}>
        </label>
        <label style="${feldStyle}"><span style="${lblStyle}">Status</span>
          <select id="${id('kvaStatus')}" class="form-select" style="${inpStyle}" data-sc-feld="kva.status" ${dis}>
            ${KVA_STATUS_OPTIONEN.map((o) => `<option value="${o.id}" ${(kva?.status || 'erstellt') === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
          </select>
        </label>
        <label style="${feldStyle}"><span style="${lblStyle}">Erstellt am</span>
          <input type="date" id="${id('kvaErstellt')}" class="form-input" style="${inpStyle}" data-sc-feld="kva.erstellt_am" value="${esc(kva?.erstellt_am || '')}" ${dis}>
        </label>
        <label style="${feldStyle}"><span style="${lblStyle}">Eingereicht am</span>
          <input type="date" id="${id('kvaEingereicht')}" class="form-input" style="${inpStyle}" data-sc-feld="kva.eingereicht_am" value="${esc(kva?.eingereicht_am || '')}" ${dis}>
        </label>
        <label style="${feldStyle}"><span style="${lblStyle}">Genehmigt am</span>
          <input type="date" id="${id('kvaGenehmigt')}" class="form-input" style="${inpStyle}" data-sc-feld="kva.genehmigt_am" value="${esc(kva?.genehmigt_am || '')}" ${dis}>
        </label>
        <label style="${feldStyle}"><span style="${lblStyle}">Genehmigungsnummer</span>
          <input type="text" id="${id('kvaNummer')}" class="form-input" style="${inpStyle}" data-sc-feld="kva.genehmigung_nummer" value="${esc(kva?.genehmigung_nummer || '')}" ${dis}>
        </label>
        <label style="${feldStyle}"><span style="${lblStyle}">Abgelehnt am</span>
          <input type="date" id="${id('kvaAbgelehnt')}" class="form-input" style="${inpStyle}" data-sc-feld="kva.abgelehnt_am" value="${esc(kva?.abgelehnt_am || '')}" ${dis}>
        </label>
      </div>
      <div style="margin-top:6px;font-size:11px;color:var(--text-muted);">
        Status wird nie automatisch auf „genehmigt“ gesetzt.
      </div>
      ${abw && !abw.ok ? `<div data-schiene-abw role="alert" style="margin-top:6px;font-size:12px;font-weight:600;color:var(--danger,#b42318);">${esc(abw.message)}</div>` : ''}
      ${!SCHIENE_54406_ABRECHENBAR ? `<div data-schiene-sperre style="margin-top:6px;font-size:12px;color:var(--danger,#b42318);">
        Für die genehmigte Schiene (${esc(pos)}) fehlt ein bestätigter Schlüssel. Die ganze Verordnung bleibt für die Kassenabrechnung gesperrt.${frist ? ` Einreichen bis ${esc(frist)}.` : ''}
      </div>` : ''}
    </div>` : '';

  return `<div data-schiene-item="${idx}" style="border:1px solid var(--border);border-radius:12px;padding:${kompakt ? '8px' : '10px'};margin-top:8px;background:var(--bg-card-solid);">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <div style="font-size:12px;font-weight:700;color:var(--text-main);">
        Schiene ${idx + 1} · Pos. ${esc(pos)} <span style="font-weight:400;color:var(--text-muted);">(zuzahlungsfrei)</span>
      </div>
      ${fest ? '' : `<button type="button" class="btn-ghost btn-sm" data-schiene-weg="${idx}" aria-label="Schiene ${idx + 1} entfernen" style="min-height:36px;">Entfernen</button>`}
    </div>
    <div style="${gridStyle}">
      <label style="${feldStyle}"><span style="${lblStyle}">Art</span>
        <select id="${id('art')}" class="form-select" style="${inpStyle}" data-sc-feld="art" ${dis}>
          ${ART_OPTIONEN.map((o) => `<option value="${o.id}" ${(sc.art || 'lagerung') === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
        </select>
      </label>
      <label style="${feldStyle}"><span style="${lblStyle}">Körperteil</span>
        <input type="text" id="${id('koerperteil')}" class="form-input" style="${inpStyle}" data-sc-feld="koerperteil" value="${esc(sc.koerperteil || '')}" placeholder="z. B. Handgelenk" ${dis}>
      </label>
      <label style="${feldStyle}"><span style="${lblStyle}">Seite</span>
        <select id="${id('seite')}" class="form-select" style="${inpStyle}" data-sc-feld="seite" ${dis}>
          ${SEITE_OPTIONEN.map((o) => `<option value="${o.id}" ${(sc.seite || '') === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
        </select>
      </label>
      <label style="${feldStyle}"><span style="${lblStyle}">Material</span>
        <input type="text" id="${id('material')}" class="form-input" style="${inpStyle}" data-sc-feld="material" value="${esc(sc.material || '')}" placeholder="z. B. Thermoplast" ${dis}>
      </label>
      <label style="${feldStyle}"><span style="${lblStyle}">Arbeitszeit (Min.${iv ? ` = ${iv} × 15 Min.` : ''})</span>
        <input type="number" min="0" step="1" id="${id('minuten')}" class="form-input" style="${inpStyle}" data-sc-feld="minuten" value="${esc(min)}" placeholder="Minuten" ${dis}>
      </label>
      <label style="${feldStyle}"><span style="${lblStyle}">Endbetrag (€, frei)</span>
        <input type="text" inputmode="decimal" id="${id('betrag')}" class="form-input" style="${inpStyle}" data-sc-feld="betrag_cent" value="${esc(betragStr)}" placeholder="z. B. 180,00" ${dis}>
      </label>
      <label style="${feldStyle}"><span style="${lblStyle}">Abgabedatum</span>
        <input type="date" id="${id('abgabe')}" class="form-input" style="${inpStyle}" data-sc-feld="abgegeben_am" value="${esc(sc.abgegeben_am || '')}" ${dis}>
      </label>
      <label style="${feldStyle}"><span style="${lblStyle}">Vorgang</span>
        <select id="${id('vorgang')}" class="form-select" style="${inpStyle}" data-sc-feld="vorgang" ${dis}>
          ${VORGANG_OPTIONEN.map((o) => `<option value="${o.id}" ${(sc.vorgang || 'neu') === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
        </select>
      </label>
    </div>
    ${!Number.isInteger(sc.betrag_cent) || sc.betrag_cent <= 0 ? `<div style="margin-top:6px;font-size:11px;color:var(--text-muted);">Ohne Betrag (&gt; 0,00 €) kann die Verordnung nicht mit der Kasse abgerechnet werden. Die Zuzahlung ist davon nicht betroffen.</div>` : ''}
    ${kvaHtml}
  </div>`;
}

/**
 * Vollständiger Schienen-Bereich für Verordnung oder Termin der Anpassung.
 * Für Nicht-Ergo-Verordnungen leer.
 * @param {any} rx @param {{ kompakt?: boolean, prefix?: string }} [opt]
 */
export function schienenBereichHtml(rx, { kompakt = false, prefix = 'vo' } = {}) {
  if (!istErgoRx(rx)) return '';
  const fest = istFestgeschrieben(rx);
  const erlaubt = hatMotorischOderSensomotorisch(rx);
  const blanko = !!(rx.is_blanko || rx.rezept_typ === 'blanko');
  const liste = Array.isArray(rx.schienen) ? rx.schienen : [];

  return `<section data-ergo-schienen data-prefix="${esc(prefix)}" style="border:1px solid var(--border);border-radius:14px;padding:${kompakt ? '10px' : '12px'};background:var(--bg-card-solid);color:var(--text-main);${kompakt ? 'margin-top:8px;' : ''}">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <div style="font-size:13px;font-weight:700;color:var(--text-main);">Temporäre Schienen</div>
      ${!fest && erlaubt && liste.length < maxSchienen(rx)
        ? `<button type="button" class="btn-secondary btn-sm" data-schiene-neu style="min-height:36px;">+ Schiene erfassen</button>`
        : ''}
    </div>
    <p style="margin:6px 0 0;font-size:11px;line-height:1.45;color:var(--text-muted);">${esc(SCHIENE_HINWEIS_G30)}</p>
    ${!erlaubt ? `<p style="margin:6px 0 0;font-size:12px;color:var(--danger,#b42318);">Eine temporäre Schiene ist nur zusammen mit motorisch-funktioneller oder sensomotorisch-perzeptiver Behandlung zulässig.</p>` : ''}
    ${fest ? `<p style="margin:6px 0 0;font-size:12px;color:var(--text-muted);">Verordnung abgerechnet: Angaben zu Schienen sind festgeschrieben (GoBD).</p>` : ''}
    ${liste.length > 1 ? '<p data-schiene-mehrere style="margin:6px 0 0;font-size:12px;color:var(--text-main);">Mehrere Schienen: Die Arztpraxis muss sie auf der Verordnung eindeutig kenntlich gemacht haben.</p>' : ''}
    <div data-schiene-liste>
      ${liste.length ? liste.map((s, i) => schieneEintragHtml(s, i, { fest, blanko, kompakt, prefix })).join('') : (erlaubt ? '<p style="margin:8px 0 0;font-size:12px;color:var(--text-muted);">Keine Schiene erfasst.</p>' : '')}
    </div>
    ${!fest && erlaubt ? `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;">
      <button type="button" class="btn-primary btn-sm" data-schiene-speichern style="min-height:40px;">Schienen speichern</button>
      <span data-schiene-status style="font-size:12px;color:var(--text-muted);"></span>
    </div>` : ''}
    <div data-schiene-fehler role="alert" style="margin-top:6px;font-size:12px;color:var(--danger,#b42318);"></div>
  </section>`;
}

/**
 * Verdrahtet den Schienen-Bereich in `wurzel` (Verordnung oder Terminpanel).
 * @param {HTMLElement} wurzel
 * @param {{ supabase: any, rx: any, defaultAbgabeDatum?: string, kompakt?: boolean, prefix?: string, onGespeichert?: (schienen: any[] | null) => void }} opts
 */
export function verdrahteSchienen(wurzel, { supabase, rx, defaultAbgabeDatum = '', kompakt = false, prefix = 'vo', onGespeichert } = /** @type {any} */ ({})) {
  const bereich = wurzel?.querySelector?.('[data-ergo-schienen]');
  if (!bereich || !rx) return;
  /** @type {any[]} */
  let liste = (Array.isArray(rx.schienen) ? rx.schienen : []).map((s) => ({ ...s, kva: s?.kva ? { ...s.kva } : null }));
  const fest = istFestgeschrieben(rx);
  const blanko = !!(rx.is_blanko || rx.rezept_typ === 'blanko');

  const fehlerEl = () => /** @type {HTMLElement | null} */ (bereich.querySelector('[data-schiene-fehler]'));
  const statusEl = () => /** @type {HTMLElement | null} */ (bereich.querySelector('[data-schiene-status]'));

  const zeichneListe = () => {
    const host = bereich.querySelector('[data-schiene-liste]');
    if (!host) return;
    host.innerHTML = liste.length
      ? liste.map((s, i) => schieneEintragHtml(s, i, { fest, blanko, kompakt, prefix })).join('')
      : '<p style="margin:8px 0 0;font-size:12px;color:var(--text-muted);">Keine Schiene erfasst.</p>';
    const neuBtn = /** @type {HTMLButtonElement | null} */ (bereich.querySelector('[data-schiene-neu]'));
    if (neuBtn) neuBtn.hidden = liste.length >= maxSchienen(rx);
  };

  const leseEingabe = (/** @type {HTMLElement} */ el) => {
    const itemEl = el.closest('[data-schiene-item]');
    if (!itemEl) return;
    const idx = Number(itemEl.getAttribute('data-schiene-item'));
    const feld = el.getAttribute('data-sc-feld');
    if (!Number.isInteger(idx) || !liste[idx] || !feld) return;
    const val = /** @type {HTMLInputElement} */ (el).value;
    const istKva = feld.startsWith('kva.');
    const key = istKva ? feld.slice(4) : feld;
    const ziel = istKva ? (liste[idx].kva ||= { status: 'erstellt' }) : liste[idx];

    if (key === 'betrag_cent') {
      const cent = parseEuroZuCent(val);
      if (Number.isNaN(cent)) return;
      ziel.betrag_cent = cent;
    } else if (key === 'minuten') {
      ziel.minuten = val === '' ? null : parseInt(val, 10);
    } else {
      ziel[key] = val;
    }
  };

  bereich.addEventListener('input', (e) => {
    const el = /** @type {HTMLElement} */ (e.target);
    if (!el.hasAttribute?.('data-sc-feld')) return;
    leseEingabe(el);
  });

  bereich.addEventListener('change', (e) => {
    const el = /** @type {HTMLElement} */ (e.target);
    if (!el.hasAttribute?.('data-sc-feld')) return;
    const feld = el.getAttribute('data-sc-feld');
    leseEingabe(el);
    // Bei Betrag oder Minuten neu zeichnen, damit KVA-Block (> 400,00 €), Intervalle und ±10-%-Prüfung live erscheinen.
    if (feld === 'betrag_cent' || feld === 'kva.betrag_cent' || feld === 'minuten' || feld === 'kva.minuten') {
      const itemEl = el.closest('[data-schiene-item]');
      const idx = Number(itemEl?.getAttribute('data-schiene-item'));
      if (Number.isInteger(idx) && liste[idx] && brauchtKva(liste[idx]) && !liste[idx].kva) {
        liste[idx].kva = {
          art_lokalisation: [artLabel(liste[idx].art), liste[idx].koerperteil, liste[idx].seite].filter(Boolean).join(' · '),
          material: liste[idx].material || '',
          minuten: liste[idx].minuten ?? null,
          betrag_cent: null,
          status: 'erstellt',
          erstellt_am: defaultAbgabeDatum || '',
        };
      }
      zeichneListe();
    }
  });

  /** Der Kostenvoranschlag geht an die Kasse: ohne Absender, IK, Versichertennummer oder Betrag wird er nicht gedruckt. @param {any} sc */
  const druckeKva = async (sc) => {
    const fEl = fehlerEl();
    const melde = (/** @type {string} */ text) => { if (fEl) fEl.textContent = text; };
    melde('');
    if (!Number.isInteger(sc.kva?.betrag_cent ?? sc.betrag_cent)) { melde('Bitte zuerst den Betrag des Kostenvoranschlags eintragen.'); return; }
    // Vor dem Laden öffnen, sonst blockiert der Browser das Fenster.
    const win = window.open('', '_blank', 'width=820,height=900');
    if (!win) { melde('Das Fenster wurde blockiert. Bitte Fenster für diese Seite erlauben.'); return; }
    const [{ data: p }, { data: profil }] = await Promise.all([
      supabase.from('leads').select('first_name, last_name, geburtsdatum, versichertennummer, krankenkasse').eq('id', rx.patient_id).maybeSingle(),
      supabase.from('profiles').select('id, business_name, street, house_number, plz, zip, city, ik_number').eq('id', rx.owner_id).maybeSingle(),
    ]).catch(() => [{ data: null }, { data: null }]);
    if (!p || !profil) { win.close(); melde('Patient oder Praxisdaten konnten nicht geladen werden.'); return; }
    const praxis = brandingAus(profil);
    const fehlt = [!praxis.name && 'Name der Praxis', !(praxis.strasse && praxis.plzOrt) && 'Anschrift der Praxis', !praxis.ik && 'IK der Praxis',
      !p.versichertennummer && 'Versichertennummer'].filter(Boolean);
    if (fehlt.length) { win.close(); melde(`Für den Kostenvoranschlag fehlt: ${fehlt.join(', ')}.`); return; }
    win.document.open();
    win.document.write(schieneDruckKvaHtml({ praxis, patient: { ...p, name: [p.first_name, p.last_name].filter(Boolean).join(' ') }, verordnung: rx, schiene: sc }));
    win.document.close();
  };

  bereich.addEventListener('click', async (e) => {
    const btn = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
    if (!btn) return;
    if (btn.hasAttribute('data-schiene-neu')) {
      if (liste.length >= maxSchienen(rx)) return;
      liste.push(leereSchiene(defaultAbgabeDatum));
      zeichneListe();
      return;
    }
    if (btn.hasAttribute('data-schiene-weg')) {
      const idx = Number(btn.getAttribute('data-schiene-weg'));
      if (Number.isInteger(idx)) { liste.splice(idx, 1); zeichneListe(); }
      return;
    }
    if (btn.hasAttribute('data-schiene-kva-druck')) {
      const idx = Number(btn.getAttribute('data-schiene-kva-druck'));
      const sc = liste[idx];
      if (!sc) return;
      await druckeKva(sc);
      return;
    }
    if (btn.hasAttribute('data-schiene-speichern')) {
      const fEl = fehlerEl();
      const sEl = statusEl();
      if (fEl) fEl.textContent = '';
      if (sEl) sEl.textContent = '';
      // Ungültige Euro-Eingaben vor dem Speichern abfangen
      for (const inp of /** @type {NodeListOf<HTMLInputElement>} */ (bereich.querySelectorAll('[data-sc-feld="betrag_cent"],[data-sc-feld="kva.betrag_cent"]'))) {
        if (inp.value.trim() && Number.isNaN(parseEuroZuCent(inp.value))) {
          if (fEl) fEl.textContent = 'Bitte den Betrag als Euro-Wert eingeben (z. B. 180,00).';
          return;
        }
      }
      btn.disabled = true;
      const alt = btn.textContent;
      btn.textContent = 'Speichert…';
      try {
        const res = await speichereSchienen(supabase, rx, liste);
        if (!res.ok) {
          if (fEl) fEl.textContent = res.fehler || 'Speichern fehlgeschlagen.';
        } else {
          rx.schienen = res.schienen;
          if (res.updated_at) rx.updated_at = res.updated_at;
          liste = (res.schienen || []).map((s) => ({ ...s, kva: s?.kva ? { ...s.kva } : null }));
          zeichneListe();
          if (sEl) sEl.textContent = 'Gespeichert';
          if (typeof onGespeichert === 'function') onGespeichert(res.schienen ?? null);
        }
      } finally {
        btn.disabled = false;
        btn.textContent = alt;
      }
    }
  });
}
