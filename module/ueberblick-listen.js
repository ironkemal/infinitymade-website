// Überblick-Datenaufbereitung (Praxis-Cockpit: Wochenauslastung, Fristen & Berichte,
// Vorgänge/Eingänge, Nicht-Erscheiner, Team-Abwesenheiten, Geburtstage).
//
// Reine Funktionen ohne DOM- oder Supabase-Abhängigkeit, vollständig unit-testbar.
import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { datumDe } from './datum.js?v=20261001a';
import { heilmittelText } from './heilmittel-anzeige.js?v=20261228m3';
import { beginnFrist, gueltigBis, regelnDerVerordnung } from './verordnung-gueltigkeit.js?v=20261230uf1';
import { altsystemLetzterTag, altsystemSumme, ergoSperre, gesamtMenge, istErgoVerordnung, istGedeckelt, zeilenMenge } from './sitzung-abgleich.js?v=20261230of5';
import { istKassenVerordnung } from './ergo-gueltigkeit.js?v=20261230of5';
import { RECHNUNG_VORLAUF, rechnungsfrist } from './rechnungsfrist.js?v=20261230of5';
import { istErgoBg } from './ergo-bg.js?v=20261229m5';
import { alsBerlinDatum } from './berlin-datum.js';
import { rxGeschlossen } from './termin-verordnung.js?v=20261230of5';

/**
 * Legacy-Helfer (Fund 8, QA TEST-Physio 17.11.2026):
 * Fasst wortgleiche Fristmeldungen zu einer Zeile mit Anzahl zusammen.
 *
 * @param {{type:string, text:string}[]} alerts  text ist bereits HTML-escaped
 * @returns {{type:string, text:string}[]}
 */
export function fristenGruppieren(alerts) {
  /** @type {Map<string, {type:string, text:string, anzahl:number}>} */
  const gruppen = new Map();
  for (const a of alerts || []) {
    const k = `${a.type}|${a.text}`;
    const g = gruppen.get(k);
    if (g) g.anzahl++; else gruppen.set(k, { ...a, anzahl: 1 });
  }
  return [...gruppen.values()].map(g => ({
    type: g.type,
    text: g.anzahl > 1 ? `${g.text} · ${g.anzahl} Verordnungen` : g.text,
  }));
}

const TYP = { urlaub: 'Urlaub', krank: 'Krank', frei: 'Frei', elternzeit: 'Elternzeit', abwesend: 'Abwesend' };

/** @param {string|null|undefined} typ */
export function abwesenheitTyp(typ) {
  const key = String(typ || '').trim();
  if (!key) return 'Abwesend';
  return TYP[/** @type {keyof typeof TYP} */ (key)] || key;
}

/**
 * Filtert Abwesenheiten auf laufende oder in den nächsten `tageVoraus` Tagen beginnende.
 *
 * @template {{start_date?:string|null, end_date?:string|null}} T
 * @param {T[]} zeilen
 * @param {string} heute  'YYYY-MM-DD' (Berlin)
 * @param {number} [tageVoraus]
 * @returns {T[]}
 */
export function aktuelleAbwesenheiten(zeilen, heute, tageVoraus = 14) {
  const grenze = addiereTageIso(heute, tageVoraus);
  if (!grenze) return [];
  return (zeilen || []).filter(z => {
    const start = String(z?.start_date || '').slice(0, 10);
    const ende = String(z?.end_date || '').slice(0, 10);
    return ende >= heute && start <= grenze;
  });
}

/** @param {string|null|undefined} wert  ISO-Datum oder Zeitstempel */
export function datumMitJahr(wert) {
  return datumDe(String(wert || '').slice(0, 10), '—');
}

/**
 * Addiert `tage` zu einem ISO-Datum ('YYYY-MM-DD') rein in UTC-Tagesarithmetik (DST-sicher).
 * @param {string} iso
 * @param {number} tage
 * @returns {string|null}
 */
export function addiereTageIso(iso, tage) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').slice(0, 10));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

/**
 * Differenz in Kalendertagen: `zielIso - basisIso` (positiv = Zukunft, negativ = überfällig).
 * @param {string} basisIso
 * @param {string} zielIso
 * @returns {number|null}
 */
export function tageDifferenzIso(basisIso, zielIso) {
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(basisIso || '').slice(0, 10));
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(zielIso || '').slice(0, 10));
  if (!a || !b) return null;
  const tA = Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  const tB = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
  return Math.round((tB - tA) / 86400000);
}

/**
 * Extrahiert 1–2 Initialen (Hilfsfunktion).
 * @param {string|null|undefined} name
 * @returns {string}
 */
export function initialen(name) {
  const teile = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!teile.length) return '–';
  if (teile.length === 1) return teile[0].slice(0, 2).toUpperCase();
  return (teile[0][0] + teile[teile.length - 1][0]).toUpperCase();
}

/**
 * Fallunabhängige Teilstringsuche über beliebige Textfelder.
 * @param {string} suche
 * @param {(string|null|undefined)[]} felder
 * @returns {boolean}
 */
export function suchePasst(suche, felder) {
  const q = String(suche || '').trim().toLowerCase();
  if (!q) return true;
  const heuhaufen = (felder || []).filter(Boolean).join(' ').toLowerCase();
  return heuhaufen.includes(q);
}

/**
 * Bereinigt eine Telefonnummer zu einem sicheren `tel:`-Ziel (nur führendes `+` und Ziffern).
 * @param {string|null|undefined} nummer
 * @returns {{ anzeige: string, href: string } | null}
 */
export function telefonLink(nummer) {
  const roh = String(nummer || '').trim();
  if (!roh) return null;
  const fuehrendPlus = roh.startsWith('+');
  const ziffern = roh.replace(/[^\d]/g, '');
  if (ziffern.length < 4) return null;
  return {
    anzeige: roh,
    href: `tel:${fuehrendPlus ? '+' : ''}${ziffern}`,
  };
}

const WOCHENTAGE_KURZ = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const MONATE_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const MONATE_DE = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
];

/**
 * Erzeugt die 7-Tage-Auslastung ab `heuteIso` (heute + 6 Folgetage).
 *
 * @param {Array<{start_time?:string|null, status?:string|null, hausbesuch?:boolean|null}>} bookings
 * @param {string} heuteIso 'YYYY-MM-DD'
 * @param {Date} [jetzt]
 */
export function wochenAuslastungAufbereiten(bookings, heuteIso, jetzt = new Date()) {
  const tage = [];
  const nachTag = new Map();
  for (let i = 0; i < 7; i++) {
    const iso = addiereTageIso(heuteIso, i);
    if (!iso) continue;
    const [j, m, t] = iso.split('-').map(Number);
    const wd = new Date(Date.UTC(j, m - 1, t)).getUTCDay();
    const eintrag = {
      tagIso: iso,
      wochentag: WOCHENTAGE_KURZ[wd],
      tagKurz: `${t}.`,
      istHeute: i === 0,
      istWochenende: wd === 0 || wd === 6,
      anzahl: 0,
      hausbesuche: 0,
      offenHeute: 0,
      prozent: 0,
    };
    tage.push(eintrag);
    nachTag.set(iso, eintrag);
  }

  const jetztMs = jetzt.getTime();
  let gesamt7 = 0;
  let hausbesuche7 = 0;

  for (const b of bookings || []) {
    if (!b?.start_time) continue;
    if (b.status === 'cancelled' || b.group_parent_id) continue;
    const tagIso = alsBerlinDatum(b.start_time);
    const slot = nachTag.get(tagIso);
    if (!slot) continue;
    slot.anzahl += 1;
    gesamt7 += 1;
    if (b.hausbesuch) {
      slot.hausbesuche += 1;
      hausbesuche7 += 1;
    }
    if (slot.istHeute && b.status !== 'completed' && b.status !== 'no_show') {
      const ms = Date.parse(b.start_time);
      if (Number.isNaN(ms) || ms >= jetztMs - 15 * 60000) slot.offenHeute += 1;
    }
  }

  const maxTag = Math.max(6, ...tage.map(t => t.anzahl));
  for (const t of tage) {
    t.prozent = t.anzahl > 0 ? Math.max(14, Math.min(100, Math.round((t.anzahl / maxTag) * 100))) : 0;
  }

  const heute = tage[0] || { anzahl: 0, hausbesuche: 0, offenHeute: 0 };
  return {
    tage,
    heuteGesamt: heute.anzahl,
    heuteOffen: heute.offenHeute,
    heuteHausbesuche: heute.hausbesuche,
    gesamt7,
    hausbesuche7,
  };
}

/**
 * @typedef {object} FristEintrag
 * @property {string} schluessel
 * @property {'beginn'|'abrechnung'} art
 * @property {'ueberfaellig'|'bald'|'geplant'|'abrechnung'} kategorie
 * @property {'danger'|'warning'|'neutral'} schwere
 * @property {string} patientName
 * @property {string|null} patientId
 * @property {string|null} rxId
 * @property {'physio'|'podologie'} quelle
 * @property {boolean} dringend
 * @property {string} stichtagIso
 * @property {string} stichtagDe
 * @property {number} tageDiff
 * @property {string} fristLabel
 * @property {string} artLabel
 * @property {string} kontextMeta
 * @property {number} fortschrittProzent
 * @property {number} anzahl
 */

/**
 * Gelten die GKV-Beginnfristen (HeilM-RL § 15 / § 16a) bzw. Ergo-BG-Fristen?
 * Privat, Selbstzahler, Nicht-Ergo-BG und Ernährungstherapie nicht; leere Rezeptart (Altbestand) zählt als Kasse.
 * @param {Record<string, any>} rx
 */
const giltBeginnFrist = (rx) => istErgoBg(rx) || (istKassenVerordnung(rx) && rx.therapie_bereich !== 'ernaehrung');

const KATEGORIE_RANG = { ueberfaellig: 0, bald: 1, geplant: 2, abrechnung: 3 };

/**
 * Wertet offene Verordnungen aus `prescriptions` zu strukturierten, gruppierten
 * und nach Dringlichkeit sortierten Frist-Einträgen aus.
 *
 * @param {Array<Record<string, any>>} rezepte
 * @param {string} heuteIso 'YYYY-MM-DD'
 * @param {{ erbracht?: Map<string, string>, letzte?: Map<string, string> | null, fertige?: Record<string, any>[] }} [opts] erste und
 *   letzte erbrachte Einheit je Verordnung (YYYY-MM-DD; ohne `letzte` konnte sie nicht geladen werden), dazu fertige Verordnungen ohne Rechnung (`ladeFristenDaten()`).
 *   Befund A2 (01.12.2026): Beginn = `behandlungsbeginn` ODER nachweislich erbrachte Einheit
 *   (gkv-302: § 15 HeilM-RL; geplante, abgesagte oder verpasste Termine zählen nicht).
 * @returns {FristEintrag[]}
 */
export function fristenAuswerten(rezepte, heuteIso, { erbracht, letzte, fertige } = {}) {
  /** @type {Map<string, FristEintrag>} */
  const gruppen = new Map();

  /** Zeile unter „Abrechnung“. @param {Record<string, any>} rx @param {{ bis: string, diff: number, gesamt: number, artLabel: string, ueberfaellig: boolean, unsicher?: boolean }} f */
  const eintragen = (rx, { bis, diff, gesamt, artLabel, ueberfaellig, unsicher = false }) => {
    if (diff > RECHNUNG_VORLAUF) return;
    const patientName = [rx.leads?.first_name, rx.leads?.last_name].filter(Boolean).join(' ').trim() || 'Ohne Namen';
    const patientId = rx.patient_id || rx.leads?.id || null;
    const kontextMeta = [heilmittelText(rx.heilmittel), rx.diagnosegruppe].map(s => String(s || '').trim()).filter(Boolean).join(' · ');
    const key = `abrechnung|${artLabel}|${patientId || patientName}|${bis}`;
    const vorhanden = gruppen.get(key);
    if (vorhanden) {
      vorhanden.anzahl += 1;
      if (!vorhanden.kontextMeta) vorhanden.kontextMeta = kontextMeta;
      return;
    }
    gruppen.set(key, {
      schluessel: key,
      art: 'abrechnung',
      kategorie: ueberfaellig ? 'ueberfaellig' : 'abrechnung',
      schwere: ueberfaellig ? 'danger' : diff <= 14 ? 'warning' : 'neutral',
      patientName,
      patientId,
      telefon: telefonLink(rx.leads?.handy || rx.leads?.phone),
      rxId: rx.id || null,
      quelle: rx.therapie_bereich === 'podo' ? 'podologie' : 'physio',
      dringend: false,
      stichtagIso: bis,
      stichtagDe: datumDe(bis, '—'),
      tageDiff: diff,
      fristLabel: diff < 0 ? (unsicher ? 'Bitte prüfen' : diff === -1 ? 'Seit 1 Tag abgelaufen' : `Seit ${-diff} Tagen abgelaufen`)
        : diff === 0 ? 'Heute ablaufend' : diff === 1 ? 'Noch 1 Tag' : `In ${diff} Tagen`,
      artLabel,
      kontextMeta,
      fortschrittProzent: Math.min(100, Math.max(10, Math.round((Math.max(0, gesamt - diff) / gesamt) * 100))),
      anzahl: 1,
    });
  };
  /** Rechnungsfrist ab der letzten erbrachten Einheit. @param {Record<string, any>} rx @param {unknown} beginn @param {number} [ab] frühester Tag */
  const rechnung = (rx, beginn, ab = -Infinity) => {
    const f = rx && rx.status !== 'parsed' && rechnungsfrist(rx, { letzte: letzte ? letzte.get(String(rx.id)) ?? null : undefined, beginn, heute: heuteIso });
    if (f && f.tage >= ab) eintragen(rx, { bis: f.bis, diff: f.tage, gesamt: f.gesamt, artLabel: f.unsicher ? 'Rechnungsfrist (frühestens)' : 'Rechnungsfrist', ueberfaellig: f.tage < 0 && !f.unsicher, unsicher: f.unsicher });
  };

  for (const rx of rezepte || []) {
    if (!rx || rxGeschlossen(rx)) continue;
    const lead = rx?.leads || null;
    const patientName = [lead?.first_name, lead?.last_name].filter(Boolean).join(' ').trim() || 'Ohne Namen';
    const patientId = rx?.patient_id || lead?.id || null;
    const telefon = telefonLink(lead?.handy || lead?.phone);
    const rxId = rx?.id || null;
    const quelle = rx?.therapie_bereich === 'podo' ? 'podologie' : 'physio';
    const dringend = !!rx?.is_dringend;
    const kontextTeile = [heilmittelText(rx?.heilmittel), rx?.diagnosegruppe].map(s => String(s || '').trim()).filter(Boolean);
    const kontextMeta = kontextTeile.join(' · ');
    const gestartet = rx?.behandlungsbeginn ? String(rx.behandlungsbeginn).slice(0, 10) : (rxId && erbracht?.get(rxId)) || null;

    if (!gestartet && giltBeginnFrist(rx) && (rx.entlassmanagement === true || rx.ausstellungsdatum)) {
      const { frist: fristIso, tage: gesamtTage, nachEntlassung } = beginnFrist(
        rx.ausstellungsdatum ? { ...rx, ausstellungsdatum: String(rx.ausstellungsdatum).slice(0, 10) } : rx
      );
      if (fristIso) {
        const diff = tageDifferenzIso(heuteIso, fristIso);
        if (diff !== null && diff <= 28) {
          const verstrichen = Math.max(0, gesamtTage - diff);
          const fortschrittProzent = Math.min(100, Math.max(6, Math.round((verstrichen / gesamtTage) * 100)));
          const kategorie = diff < 0 ? 'ueberfaellig' : diff <= 7 ? 'bald' : 'geplant';
          const schwere = diff < 0 ? 'danger' : diff <= 7 ? 'warning' : 'neutral';
          const fristLabel = diff < 0
            ? (Math.abs(diff) === 1 ? 'Seit 1 Tag überfällig' : `Seit ${Math.abs(diff)} Tagen überfällig`)
            : diff === 0
              ? 'Heute fällig'
              : diff === 1
                ? 'Morgen fällig'
                : `In ${diff} Tagen`;

          const key = `beginn|${patientId || patientName}|${fristIso}|${nachEntlassung ? 'e' : dringend ? '1' : '0'}`;
          const vorhanden = gruppen.get(key);
          if (vorhanden) {
            vorhanden.anzahl += 1;
            if (!vorhanden.kontextMeta && kontextMeta) vorhanden.kontextMeta = kontextMeta;
          } else {
            gruppen.set(key, {
              schluessel: key,
              art: 'beginn',
              kategorie,
              schwere,
              patientName,
              patientId,
              telefon,
              rxId,
              quelle,
              dringend,
              stichtagIso: fristIso,
              stichtagDe: datumDe(fristIso, '—'),
              tageDiff: diff,
              fristLabel,
              artLabel: nachEntlassung ? '7 Tage nach Entlassung' : dringend ? `${gesamtTage}-Tage-Beginnfrist` : 'Behandlungsbeginn',
              kontextMeta,
              fortschrittProzent,
              anzahl: 1,
            });
          }
        }
      }
    }

    // Logopädie: 7 oder 9 Monate ab Ausstellung. Nur Warnung, frühere Termine bleiben abrechenbar.
    if (gestartet && regelnDerVerordnung(rx).gueltigkeitAbAusstellung) {
      const bis = gueltigBis(rx);
      const diff = bis ? tageDifferenzIso(heuteIso, bis) : null;
      if (bis && diff !== null) eintragen(rx, { bis, diff, gesamt: 274, artLabel: 'Gültigkeit der Verordnung', ueberfaellig: false });
    }
    rechnung(rx, gestartet);
  }
  // Fertig behandelt, aber ohne Rechnung. Lange Abgelaufenes steht nur noch in der Abrechnungsliste.
  for (const rx of fertige || []) rechnung(rx, rx?.behandlungsbeginn, -RECHNUNG_VORLAUF);

  return [...gruppen.values()].sort((a, b) => {
    const rDiff = KATEGORIE_RANG[a.kategorie] - KATEGORIE_RANG[b.kategorie];
    if (rDiff !== 0) return rDiff;
    if (a.tageDiff !== b.tageDiff) return a.tageDiff - b.tageDiff;
    return a.patientName.localeCompare(b.patientName, 'de-DE');
  });
}

/**
 * Kennzahlen für die Dashboard-Rezeptkarte (`#physioRezKpi`) aus derselben
 * Berechnungsquelle wie der Überblick (`fristenAuswerten`), damit „überfällig“
 * und „in ≤7 Tagen“ auf Dashboard und Überblick garantiert übereinstimmen (F-01).
 *
 * - Entwürfe (`status === 'parsed'`) zählen mit.
 * - Geschlossene Verordnungen (`completed`, `billed`, `cancelled` sowie
 *   abgerechnete/stornierte/archivierte Podologie-VOs via `rxGeschlossen`) werden
 *   ausgeschlossen.
 *
 * @param {Array<Record<string, any>>} rezepte
 * @param {string} heuteIso  'YYYY-MM-DD' (Europe/Berlin)
 * @param {{ erbracht?: Map<string, string>, letzte?: Map<string, string> | null, fertige?: Record<string, any>[] }} [opts]  wie `fristenAuswerten`
 * @returns {{ overdue: Array<Record<string, any>>, soon: Array<Record<string, any>>, active: Array<Record<string, any>>, fristen: FristEintrag[] }}
 */
export function rezKpiAuswerten(rezepte, heuteIso, opts = {}) {
  const offene = (rezepte || []).filter(rx => rx && !rxGeschlossen(rx));
  const fristen = fristenAuswerten(offene, heuteIso, opts);
  const overdue = fristen
    .filter(f => f.kategorie === 'ueberfaellig')
    .map(f => ({ ...f, id: f.rxId, patient_id: f.patientId }));
  const soon = fristen
    .filter(f => f.kategorie === 'bald')
    .map(f => ({ ...f, id: f.rxId, patient_id: f.patientId }));
  const active = offene.filter(rx => rx.status === 'in_therapy');
  return { overdue, soon, active, fristen };
}

/**
 * Filtert Rezepte mit offenem Prüfbedarf:
 *  - Kassen-Absetzungen (`abrechnung_status` in `'rejected' | 'teilabsetzung'` laut DB-CHECK) — höchste Priorität
 *  - Noch unbestätigte OCR-Scans (`status === 'parsed'`)
 *
 * @param {Array<Record<string, any>>} rezepte
 */
export function rezeptPruefbedarfAufbereiten(rezepte) {
  const out = [];
  for (const rx of rezepte || []) {
    if (!rx || rxGeschlossen(rx)) continue;
    const istTeilabsetzung = rx?.abrechnung_status === 'teilabsetzung';
    const absetzung = rx?.abrechnung_status === 'rejected' || istTeilabsetzung;
    const scanOffen = rx?.status === 'parsed';
    if (!absetzung && !scanOffen) continue;
    const lead = rx?.leads || null;
    const patientName = [lead?.first_name, lead?.last_name].filter(Boolean).join(' ').trim() || 'Ohne Namen';
    const kontextMeta = [heilmittelText(rx?.heilmittel), rx?.diagnosegruppe].map(s => String(s || '').trim()).filter(Boolean).join(' · ');
    out.push({
      rxId: rx?.id || null,
      patientId: rx?.patient_id || lead?.id || null,
      quelle: rx?.therapie_bereich === 'podo' ? 'podologie' : 'physio',
      patientName,
      telefon: telefonLink(lead?.handy || lead?.phone),
      art: absetzung ? 'absetzung' : 'scan',
      schwere: absetzung ? 'danger' : 'warning',
      etikett: istTeilabsetzung ? 'Teilabsetzung' : absetzung ? 'Absetzung' : 'Scan offen',
      hinweis: istTeilabsetzung ? 'Teilabsetzung prüfen' : absetzung ? 'Kassen-Absetzung prüfen' : fb('Rezept-Scan bestätigen'),
      kontextMeta: kontextMeta || 'Verordnung',
      ausgestelltDe: rx?.ausstellungsdatum ? datumMitJahr(rx.ausstellungsdatum) : '—',
    });
  }
  return out.sort((a, b) => (a.art === b.art ? a.patientName.localeCompare(b.patientName, 'de-DE') : a.art === 'absetzung' ? -1 : 1));
}

/**
 * Filtert offene angeforderte Therapieberichte aus bereits geladenen Verordnungen.
 * Bei Ergotherapie (D-23): Erinnerung als Hinweis bei den letzten Terminen (restTermine <= 2),
 * wenn ein Bericht angefordert und noch nicht versendet ist.
 * @param {Array<Record<string, any>>} rezepte
 * @param {Array<Record<string, any>>} [sitzungen]
 */
export function therapieberichteAufbereiten(rezepte, sitzungen = []) {
  /** @type {Map<string, number>} */
  const erledigtJeRx = new Map();
  for (const s of sitzungen || []) {
    if (!s?.prescription_id || (s.status !== 'done' && s.status !== 'completed')) continue;
    erledigtJeRx.set(s.prescription_id, (erledigtJeRx.get(s.prescription_id) || 0) + 1);
  }
  return (rezepte || [])
    .filter(rx => rx && !rxGeschlossen(rx) && rx?.bericht_angefordert && rx?.bericht_status === 'offen')
    .map(rx => {
      const lead = rx?.leads || null;
      const patientName = [lead?.first_name, lead?.last_name].filter(Boolean).join(' ').trim() || 'Ohne Namen';
      const kontextMeta = [heilmittelText(rx?.heilmittel), rx?.diagnosegruppe].map(s => String(s || '').trim()).filter(Boolean).join(' · ');
      let gegenEnde = false;
      /** @type {number | null} */
      let restTermine = null;
      let etikett = 'Bericht offen';
      let hinweis = 'Angefordert';
      if (istErgoVerordnung(rx) && !rx?.is_blanko) {
        const inlineDone = Array.isArray(rx.prescription_sessions)
          ? rx.prescription_sessions.filter((/** @type {any} */ s) => s && (s.status === 'done' || s.status === 'completed')).length
          : 0;
        const doneSitzungen = Math.max(erledigtJeRx.get(rx.id) || 0, inlineDone);
        const faktor = rx.doppelbehandlung ? 2 : 1;
        const erbracht = doneSitzungen * faktor + altsystemSumme(rx);
        const itemEinheiten = Array.isArray(rx.heilmittel_items) && rx.heilmittel_items[0]?.einheiten != null
          ? rx.heilmittel_items.reduce((/** @type {number} */ sum, /** @type {any} */ it) => sum + (Number(it?.einheiten) || 0), 0)
          : 0;
        const sollEinheiten = Number(rx.anzahl_einheiten) || Number(rx.vorrangig_einheiten) || itemEinheiten || 0;
        if (sollEinheiten > 0 && erbracht > 0) {
          const restEinheiten = Math.max(0, sollEinheiten - erbracht);
          restTermine = rx.doppelbehandlung ? Math.ceil(restEinheiten / 2) : restEinheiten;
          if (restTermine <= 2) {
            gegenEnde = true;
            etikett = 'Bericht fällig';
            hinweis = restTermine === 0
              ? 'Letzter Termin erledigt — Bericht senden'
              : restTermine === 1
                ? 'Letzter Termin — Bericht gegen Ende der Serie senden'
                : 'Vorletzter Termin — Bericht gegen Ende der Serie senden';
          }
        }
      }
      return {
        rxId: rx?.id || null,
        patientId: rx?.patient_id || lead?.id || null,
        quelle: rx?.therapie_bereich === 'podo' ? 'podologie' : 'physio',
        patientName,
        kontextMeta: kontextMeta || 'Verordnung',
        ausgestelltDe: rx?.ausstellungsdatum ? datumMitJahr(rx.ausstellungsdatum) : '—',
        gegenEnde,
        restTermine,
        etikett,
        hinweis,
      };
    })
    .sort((a, b) => (a.gegenEnde !== b.gegenEnde ? (a.gegenEnde ? -1 : 1) : a.patientName.localeCompare(b.patientName, 'de-DE')));
}

const ZAHLUNG_LABEL = {
  gkv: 'GKV',
  pkv: 'PKV',
  privat: 'Privat',
  selbstzahler: 'Selbstzahler',
  bg: 'BG',
};

/**
 * Bereitet offene Online-Terminanfragen (`booking_requests`) auf.
 * @param {Array<Record<string, any>>} anfragen
 * @param {string} heuteIso
 */
/**
 * Leistung einer Terminanfrage — EINE Beschriftung für Überblick und Panel „Termin-Anfragen“.
 * Befund A3 (01.12.2026): Das Formular speichert die gewählte Leistung (`service_id`) und den
 * Verordnungs-Freitext (`behandlungsart`) unabhängig; der Überblick zeigte nur den Freitext, das
 * Panel nur die Leistung. Gewählte Leistung zuerst, eine Abweichung bleibt sichtbar.
 * @param {{ services?: { title?: string | null } | null, behandlungsart?: string | null, session_count?: number | string | null }} a
 * @returns {string}
 */
export function anfrageLeistungText(a) {
  const dienst = String(a?.services?.title || '').trim();
  const verordnet = String(a?.behandlungsart || '').trim();
  const n = Number(a?.session_count);
  const teile = [dienst || verordnet || '—'];
  if (Number.isInteger(n) && n > 0) teile.push(n === 1 ? fb('1 Sitzung') : `${n}${fb(' Sitzungen')}`);
  if (dienst && verordnet && dienst.toLowerCase() !== verordnet.toLowerCase()) teile.push(`laut Verordnung: ${verordnet}`);
  return teile.join(' · ');
}

export function anfragenAufbereiten(anfragen, heuteIso) {
  return (anfragen || []).map(a => {
    const p = a?.patients || null;
    const name = [p?.vorname, p?.nachname].filter(Boolean).join(' ').trim() || 'Anfrage';
    const wunschDatum = a?.preferred_date ? datumMitJahr(a.preferred_date) : 'Flexibel';
    const wunschZeit = a?.preferred_time ? String(a.preferred_time).slice(0, 5) : '';
    const art = ZAHLUNG_LABEL[/** @type {keyof typeof ZAHLUNG_LABEL} */ (String(a?.payment_type || '').toLowerCase())] || String(a?.payment_type || '');
    const erstelltTag = a?.created_at ? alsBerlinDatum(a.created_at) : '';
    const diff = erstelltTag ? tageDifferenzIso(erstelltTag, heuteIso) : null;
    const alterLabel = diff === null ? '' : diff <= 0 ? 'Heute' : diff === 1 ? 'Gestern' : `vor ${diff} T.`;
    return {
      id: a?.id || null,
      name,
      wunsch: wunschZeit ? `${wunschDatum} · ${wunschZeit}` : wunschDatum,
      art,
      leistung: (l => (l === '—' ? '' : l))(anfrageLeistungText(a)),
      alterLabel,
    };
  });
}

/**
 * Bereitet wartende Einträge der `warteliste` auf (höchste Priorität zuerst).
 * @param {Array<Record<string, any>>} eintraege
 * @param {string} heuteIso
 */
export function wartelisteAufbereiten(eintraege, heuteIso) {
  return (eintraege || [])
    .map(w => {
      const lead = w?.leads || null;
      const name = [lead?.first_name, lead?.last_name].filter(Boolean).join(' ').trim() || 'Patient';
      const prio = Number(w?.priority) || 1;
      const prioLabel = prio >= 3 ? 'Dringend' : prio === 2 ? 'Erhöht' : 'Normal';
      const erstelltTag = w?.created_at ? alsBerlinDatum(w.created_at) : '';
      const diff = erstelltTag ? tageDifferenzIso(erstelltTag, heuteIso) : null;
      const wartetLabel = diff === null ? '' : diff <= 0 ? 'Seit heute' : diff === 1 ? 'Seit 1 Tag' : `Seit ${diff} Tagen`;
      return {
        id: w?.id || null,
        leadId: w?.lead_id || lead?.id || null,
        name,
        leistung: String(w?.services?.title || '').trim(),
        prio,
        prioLabel,
        wartetLabel,
      };
    })
    .sort((a, b) => b.prio - a.prio || a.name.localeCompare(b.name, 'de-DE'));
}

/**
 * Bereitet offene `praxis_aufgaben` auf (überfällige und fällige zuerst).
 * @param {Array<Record<string, any>>} aufgaben
 * @param {string} heuteIso
 */
export function aufgabenAufbereiten(aufgaben, heuteIso) {
  return (aufgaben || [])
    .map(a => {
      const lead = a?.leads || null;
      const patientName = [lead?.first_name, lead?.last_name].filter(Boolean).join(' ').trim();
      const faelligIso = a?.faellig_am ? String(a.faellig_am).slice(0, 10) : '';
      const diff = faelligIso ? tageDifferenzIso(heuteIso, faelligIso) : null;
      const ueberfaellig = diff !== null && diff < 0;
      const faelligLabel = !faelligIso
        ? 'Ohne Datum'
        : diff === 0
          ? 'Heute'
          : diff === 1
            ? 'Morgen'
            : diff !== null && diff < 0
              ? `${Math.abs(diff)} T. überfällig`
              : datumMitJahr(faelligIso);
      return {
        id: a?.id || null,
        leadId: a?.lead_id || lead?.id || null,
        erstelltVon: a?.erstellt_von || null,
        patientName,
        text: String(a?.text || '').trim() || 'Aufgabe',
        faelligIso,
        faelligLabel,
        ueberfaellig,
        sortRang: ueberfaellig ? 0 : diff === 0 ? 1 : faelligIso ? 2 : 3,
      };
    })
    .sort((a, b) => a.sortRang - b.sortRang || (a.faelligIso || '9999').localeCompare(b.faelligIso || '9999'));
}

/**
 * Bereitet die offenen Posten (GET /billing/offene-posten) für den Überblick auf. Summe und Restbeträge
 * kommen fertig vom Server, damit Kachel, Liste und Auswertung dieselbe Zahl zeigen (Ops #419).
 * @param {{ posten?: Array<Record<string, any>>, summen?: { gesamt?: { summe?: number } } }} daten
 */
export function offenePostenAufbereiten(daten) {
  let ueberfaelligAnzahl = 0;
  const liste = (daten?.posten || []).map(r => {
    const tageOffen = Number(r?.tage) || 0;
    const ueberfaellig = tageOffen > 14;
    if (ueberfaellig) ueberfaelligAnzahl += 1;
    return {
      id: r?.art === 'rechnung' ? r.id : null,   // nur Rechnungen lassen sich direkt öffnen
      leadId: r?.patient_id || null,
      nummer: [r?.bezeichnung, r?.nummer].filter(Boolean).join(' ') || 'Rechnung',
      patientName: String(r?.patient || '').trim() || 'Ohne Namen',
      betrag: Number(r?.betrag) || 0,
      datumDe: r?.datum ? datumMitJahr(r.datum) : '—',
      tageOffen,
      ueberfaellig,
      offenLabel: tageOffen <= 0 ? 'Seit heute offen' : `Offen seit ${tageOffen} T.`,
    };
  });
  return { liste, summeEur: Number(daten?.summen?.gesamt?.summe) || 0, ueberfaelligAnzahl };
}

/**
 * Berechnet anstehende Geburtstage in den nächsten `tageVoraus` Tagen (DST-sicher, inkl. Alter).
 *
 * @param {Array<{id?:string, first_name?:string|null, last_name?:string|null, geburtsdatum?:string|null}>} leads
 * @param {string} heuteIso 'YYYY-MM-DD'
 * @param {number} [tageVoraus]
 */
export function geburtstageAufbereiten(leads, heuteIso, tageVoraus = 7) {
  const mHeute = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(heuteIso || '').slice(0, 10));
  if (!mHeute) return [];
  const jahrHeute = Number(mHeute[1]);
  const out = [];

  for (const p of leads || []) {
    const mGeb = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(p?.geburtsdatum || '').slice(0, 10));
    if (!mGeb) continue;
    const gebJahr = Number(mGeb[1]);
    const gebMonat = Number(mGeb[2]);
    const gebTag = Number(mGeb[3]);
    if (gebMonat < 1 || gebMonat > 12 || gebTag < 1 || gebTag > 31) continue;

    const tagInJahr = (j) => {
      const schalt = (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0;
      const t = gebMonat === 2 && gebTag === 29 && !schalt ? 28 : gebTag;
      return `${j}-${String(gebMonat).padStart(2, '0')}-${String(t).padStart(2, '0')}`;
    };

    let zielJahr = jahrHeute;
    let zielIso = tagInJahr(zielJahr);
    let diff = tageDifferenzIso(heuteIso, zielIso);
    if (diff !== null && diff < 0) {
      zielJahr = jahrHeute + 1;
      zielIso = tagInJahr(zielJahr);
      diff = tageDifferenzIso(heuteIso, zielIso);
    }
    if (diff === null || diff < 0 || diff > tageVoraus) continue;

    const name = [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || 'Ohne Namen';
    const alterWird = gebJahr > 1900 && zielJahr >= gebJahr ? zielJahr - gebJahr : null;
    const abstandLabel = diff === 0 ? 'Heute' : diff === 1 ? 'Morgen' : `In ${diff} T.`;
    out.push({
      patientId: p.id || null,
      name,
      initialen: initialen(name),
      datumKurz: `${String(gebTag).padStart(2, '0')}. ${MONATE_DE[gebMonat - 1]}`,
      datumKompakt: `${gebTag}. ${MONATE_KURZ[gebMonat - 1]}`,
      alterWird,
      tageBis: diff,
      istHeute: diff === 0,
      abstandLabel,
    });
  }

  return out.sort((a, b) => a.tageBis - b.tageBis || a.name.localeCompare(b.name, 'de-DE'));
}

/**
 * Bereitet Abwesenheiten für den gewählten Zeithorizont (14 oder 30 Tage) auf.
 *
 * @param {Array<Record<string, any>>} zeilen
 * @param {string} heuteIso 'YYYY-MM-DD'
 * @param {number} [tageVoraus]
 */
export function abwesenheitenAufbereiten(zeilen, heuteIso, tageVoraus = 14) {
  const gefiltert = aktuelleAbwesenheiten(zeilen || [], heuteIso, tageVoraus);
  return gefiltert
    .map(v => {
      const startIso = String(v?.start_date || '').slice(0, 10);
      const endIso = String(v?.end_date || '').slice(0, 10);
      const empName = v?.profiles?.business_name
        || (v?.profiles?.email ? String(v.profiles.email).split('@')[0] : '')
        || 'Mitarbeiter';
      const tageBisStart = tageDifferenzIso(heuteIso, startIso) ?? 0;
      const tageBisEnde = tageDifferenzIso(heuteIso, endIso) ?? 0;
      const istAktiv = startIso <= heuteIso && endIso >= heuteIso;
      const startDe = datumMitJahr(startIso);
      const endDe = datumMitJahr(endIso);
      const zeitraum = startIso === endIso ? startDe : `${startDe} – ${endDe}`;
      const statusLabel = istAktiv
        ? (tageBisEnde === 0 ? 'Letzter Tag' : 'Aktiv')
        : (tageBisStart === 1 ? 'Ab morgen' : `In ${tageBisStart} T.`);
      return {
        id: v?.id || null,
        employeeId: v?.employee_id || v?.profiles?.id || null,
        name: empName,
        initialen: initialen(empName),
        typKey: String(v?.type || 'frei'),
        typLabel: abwesenheitTyp(v?.type),
        startIso,
        endIso,
        zeitraum,
        istAktiv,
        tageBisStart,
        statusLabel,
      };
    })
    .sort((a, b) => {
      if (a.istAktiv !== b.istAktiv) return a.istAktiv ? -1 : 1;
      return a.startIso.localeCompare(b.startIso) || a.name.localeCompare(b.name, 'de-DE');
    });
}

/**
 * Kennzahl und Untertitel der Abwesenheiten-Kachel im Überblick (F-07 / 9.6):
 * fester Zeitraum (nächste 14 Tage), entkoppelt vom 14/30-Tage-Listenfilter,
 * mit eindeutigem Untertitel „heute aktiv: X“.
 *
 * @param {Array<{ istAktiv?: boolean }>} abwesenheiten14T
 * @param {{ aufgabenAnzahl?: number, ueberfAufgaben?: number, aufgabenFehler?: boolean, abwesenheitenFehler?: boolean }} [opts]
 * @returns {{ anzahl: number, heuteAktiv: number, untertitel: string }}
 */
export function abwesenheitKachelAuswerten(
  abwesenheiten14T,
  { aufgabenAnzahl = 0, ueberfAufgaben = 0, aufgabenFehler = false, abwesenheitenFehler = false } = {}
) {
  const liste = Array.isArray(abwesenheiten14T) ? abwesenheiten14T : [];
  const heuteAktiv = liste.filter(a => !!a?.istAktiv).length;
  if (abwesenheitenFehler) {
    return { anzahl: 0, heuteAktiv: 0, untertitel: 'Nicht verfügbar' };
  }
  const teile = [
    `heute aktiv: ${heuteAktiv}`,
    !aufgabenFehler && aufgabenAnzahl > 0
      ? `${aufgabenAnzahl} ${aufgabenAnzahl === 1 ? 'Aufgabe' : 'Aufgaben'}${ueberfAufgaben > 0 ? ` (${ueberfAufgaben} fällig)` : ''}`
      : '',
  ].filter(Boolean);
  return { anzahl: liste.length, heuteAktiv, untertitel: teile.join(' · ') };
}

/**
 * Bereitet die letzten Nicht-Erscheiner sauber für die Darstellung auf.
 *
 * @param {Array<Record<string, any>>} bookings
 * @param {string} heuteIso 'YYYY-MM-DD'
 */
export function nichtErscheinerAufbereiten(bookings, heuteIso) {
  return (bookings || []).map(b => {
    const startRaw = b?.start_time ? String(b.start_time) : '';
    const d = startRaw ? new Date(startRaw) : null;
    const gueltig = d && !Number.isNaN(d.getTime());
    const datumDeText = gueltig
      ? d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' })
      : '—';
    const zeitText = gueltig
      ? d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })
      : '';
    const tagIso = gueltig ? alsBerlinDatum(d) : '';
    const diff = tagIso ? tageDifferenzIso(tagIso, heuteIso) : null;
    const vorText = diff === null
      ? ''
      : diff <= 0
        ? 'Heute'
        : diff === 1
          ? 'Gestern'
          : `vor ${diff} T.`;
    const name = String(b?.customer_name || '').trim() || 'Ohne Namen';
    const leistung = b?.services?.title ? String(b.services.title).trim() : '';
    const telefon = telefonLink(b?.leads?.handy || b?.leads?.phone || b?.customer_phone);
    return {
      id: b?.id || null,
      leadId: b?.lead_id || null,
      userId: b?.user_id || null,
      name,
      initialen: initialen(name),
      telefon,
      datumDe: datumDeText,
      zeitDe: zeitText,
      vorText,
      leistung,
    };
  });
}

const UMSATZ_SCHWERE_RANG = { danger: 0, warning: 1, neutral: 2 };
const UMSATZ_ART_RANG = { unterbrechung: 0, ohne_folgetermin: 1, folgeverordnung: 2 };

/**
 * Umsatz-Retter & Versorgungssicherheit für laufende Verordnungen (Praxisinhaber-Prüfung, 23.11.2026):
 *  1. Drohende / überschrittene 14-Tage-Unterbrechung (§ 16 Abs. 4 HeilM-RL — NICHT für Podologie,
 *     dort gelten 4–6-Wochen-Intervalle laut FAK Nr. 11).
 *  2. Laufende Verordnung mit noch offenen Einheiten, aber 0 geplanten Zukunftsterminen („eingeschlafenes Rezept“).
 *  3. Folgeverordnung rechtzeitig anfordern (vorletzte / letzte Einheit erreicht).
 *
 * Reine Funktion ohne DOM-/Supabase-Abhängigkeit, vollständig unit-testbar.
 *
 * @param {Array<Record<string, any>>} rezepte
 * @param {Array<Record<string, any>>} termine     verknüpfte `bookings` (mit `verordnung_id`, `start_time`, `status`)
 * @param {Array<Record<string, any>>} sitzungen   erledigte `prescription_sessions` (`prescription_id`, `done_at`, `status`)
 * @param {string} heuteIso                        'YYYY-MM-DD' (Europe/Berlin)
 */
export function umsatzRetterAufbereiten(rezepte, termine, sitzungen, heuteIso) {
  /** @type {Map<string, Array<Record<string, any>>>} */
  const termineJeRx = new Map();
  for (const b of termine || []) {
    if (!b?.verordnung_id || !b?.start_time) continue;
    if (b.status === 'cancelled' || b.group_parent_id) continue;
    const arr = termineJeRx.get(b.verordnung_id) || [];
    arr.push(b);
    termineJeRx.set(b.verordnung_id, arr);
  }

  /** @type {Map<string, Array<Record<string, any>>>} */
  const sitzungenJeRx = new Map();
  for (const s of sitzungen || []) {
    if (!s?.prescription_id || (s.status !== 'done' && s.status !== 'completed')) continue;
    const arr = sitzungenJeRx.get(s.prescription_id) || [];
    arr.push(s);
    sitzungenJeRx.set(s.prescription_id, arr);
  }

  const out = [];
  for (const rx of rezepte || []) {
    if (!rx || !rx.id || rxGeschlossen(rx) || rx.status === 'parsed') continue;

    const rxTermine = termineJeRx.get(rx.id) || [];
    const rxSitzungen = sitzungenJeRx.get(rx.id) || [];
    const gestartetDatum = rx.behandlungsbeginn ? String(rx.behandlungsbeginn).slice(0, 10) : null;

    let vergangeneTermine = 0;
    let letzterTag = altsystemLetzterTag(rx) || gestartetDatum;
    let naechsterTag = null;

    for (const b of rxTermine) {
      const tag = alsBerlinDatum(b.start_time);
      if (!tag) continue;
      if (b.status === 'completed' || (tag < heuteIso && b.status !== 'no_show')) {
        vergangeneTermine += 1;
        if (!letzterTag || tag > letzterTag) letzterTag = tag;
      } else if (tag >= heuteIso && b.status !== 'no_show') {
        if (!naechsterTag || tag < naechsterTag) naechsterTag = tag;
      }
    }

    for (const s of rxSitzungen) {
      const tag = s.done_at ? alsBerlinDatum(s.done_at) : null;
      if (tag && (!letzterTag || tag > letzterTag)) letzterTag = tag;
    }

    const absolviert = Math.max(rxSitzungen.length, vergangeneTermine) + altsystemSumme(rx);
    const istGestartet = !!gestartetDatum || absolviert > 0;
    if (!istGestartet) continue;

    const itemEinheiten = Array.isArray(rx.heilmittel_items) && rx.heilmittel_items[0]?.einheiten != null
      ? Number(rx.heilmittel_items[0].einheiten) || 0
      : 0;
    const sollEinheiten = rx.is_blanko
      ? 0
      : istErgoVerordnung(rx) && istGedeckelt(rx) ? Number(gesamtMenge(rx)) || 0
        : istGedeckelt(rx) ? rx.heilmittel_items.reduce((/** @type {number} */ n, /** @type {any} */ it) => n + (Number(zeilenMenge(it)) || 0), 0)
        : (Number(rx.anzahl_einheiten) || Number(rx.vorrangig_einheiten) || itemEinheiten || 0);
    const offeneEinheiten = sollEinheiten > 0 ? Math.max(0, sollEinheiten - absolviert) : null;
    const istPodo = rx.therapie_bereich === 'podo';

    let treffer = null;

    // 0) Ergotherapie: Der Rest ist verfallen, nach einer zu langen Pause oder nach der Frist im Entlassmanagement (§ 7 Abs. 3a und 4)
    const istErgo = istErgoVerordnung(rx);
    const verfallen = ergoSperre(rx, rxSitzungen, offeneEinheiten === 0 ? null : heuteIso);
    if (verfallen) {
      treffer = {
        art: 'unterbrechung',
        schwere: 'danger',
        etikett: 'Rest verfallen',
        hinweis: `${['entlassung', 'entlassbeginn'].includes(verfallen.sperre.grund) ? 'Frist nach Entlassung vorbei' : verfallen.sperre.grund === 'pausensumme' ? 'Pausen über 70 T.' : 'Pause über 14 T.'} — neue Verordnung anfordern`,
      };
    }
    const ohnePause = istErgo && (!!rx.is_blanko || !istKassenVerordnung(rx));   // keine Pausengrenze

    // 1) 14-Tage-Unterbrechung (§ 16 Abs. 4 HeilM-RL) — bewusst NICHT für Podologie
    if (!treffer && !istPodo && !ohnePause && (offeneEinheiten === null || offeneEinheiten > 0) && letzterTag) {
      const tageSeit = tageDifferenzIso(letzterTag, heuteIso);
      const nurWarnung = regelnDerVerordnung(rx).pauseNurWarnung;   // Logopädie: Grund festhalten, kein Verlust der Verordnung
      if (nurWarnung && !naechsterTag && tageSeit !== null && tageSeit >= 14) {
        treffer = {
          art: 'unterbrechung',
          schwere: 'warning',
          etikett: tageSeit > 14 ? 'Unterbrechung >14 T.' : 'Unterbrechung droht',
          hinweis: tageSeit > 14 ? `Seit ${tageSeit} T. ohne Termin, Grund festhalten` : 'Heute ist der 14. Tag ohne Termin',
        };
      } else if (istErgo && !naechsterTag && tageSeit !== null && tageSeit >= 14) {
        treffer = {
          art: 'unterbrechung',
          schwere: tageSeit > 14 ? 'danger' : 'warning',
          etikett: tageSeit > 14 ? 'Unterbrechung >14 T.' : 'Unterbrechung droht',
          hinweis: tageSeit > 14 ? `Seit ${tageSeit} T. ohne Termin — Grund auf der Verordnung nötig` : 'Heute ist der 14. Tag ohne Termin',
        };
      } else if (!naechsterTag && tageSeit !== null && tageSeit >= 14) {
        treffer = {
          art: 'unterbrechung',
          schwere: 'danger',
          etikett: 'Unterbrechung >14 T.',
          hinweis: `Seit ${tageSeit} T. ohne Termin — Begründung prüfen`,
        };
      } else if (!naechsterTag && tageSeit !== null && tageSeit >= 9) {
        const rest = Math.max(1, 14 - tageSeit);
        treffer = {
          art: 'unterbrechung',
          schwere: 'warning',
          etikett: 'Unterbrechung droht',
          hinweis: rest === 1 ? 'Noch 1 Tag bis 14-Tage-Grenze' : `Noch ${rest} Tage bis 14-Tage-Grenze`,
        };
      } else if (naechsterTag) {
        const abstand = tageDifferenzIso(letzterTag, naechsterTag);
        if (abstand !== null && abstand > 14) {
          treffer = {
            art: 'unterbrechung',
            schwere: 'warning',
            etikett: 'Lücke >14 T.',
            hinweis: nurWarnung ? `${abstand} T. zwischen Terminen, Grund festhalten` : `${abstand} T. zwischen Terminen — Begründung nötig`,
          };
        }
      }
    }

    // 2) Laufendes Rezept mit offenen Einheiten, aber 0 geplanten Folgeterminen
    if (!treffer && !naechsterTag && offeneEinheiten !== null && offeneEinheiten > 0) {
      treffer = {
        art: 'ohne_folgetermin',
        schwere: 'warning',
        etikett: 'Ohne Folgetermin',
        hinweis: `Noch ${offeneEinheiten} von ${sollEinheiten} Einheiten offen`,
      };
    }

    // 3) Vorletzte / letzte Sitzung erreicht → rechtzeitig Folgeverordnung anfordern
    if (!treffer && sollEinheiten >= 2 && offeneEinheiten !== null && offeneEinheiten <= 1) {
      treffer = {
        art: 'folgeverordnung',
        schwere: 'neutral',
        etikett: offeneEinheiten === 0 ? fb('Rezept voll') : fb('Folgerezept'),
        hinweis: offeneEinheiten === 0
          ? `${absolviert}/${sollEinheiten} erledigt — ${fb('Abschluss / Folgerezept')}`
          : `${absolviert}/${sollEinheiten} — ${fb('Folgerezept beim Arzt anfordern')}`,
      };
    }

    if (!treffer) continue;

    const lead = rx.leads || null;
    const patientName = [lead?.first_name, lead?.last_name].filter(Boolean).join(' ').trim() || 'Ohne Namen';
    const kontextMeta = [heilmittelText(rx.heilmittel), rx.diagnosegruppe].map(s => String(s || '').trim()).filter(Boolean).join(' · ');

    out.push({
      rxId: rx.id,
      patientId: rx.patient_id || lead?.id || null,
      quelle: istPodo ? 'podologie' : 'physio',
      patientName,
      telefon: telefonLink(lead?.handy || lead?.phone),
      kontextMeta: kontextMeta || 'Verordnung',
      letzterTagDe: letzterTag ? datumDe(letzterTag, '—') : '—',
      naechsterTagDe: naechsterTag ? datumDe(naechsterTag, '—') : null,
      absolviert,
      sollEinheiten,
      offeneEinheiten,
      ...treffer,
    });
  }

  return out.sort((a, b) => {
    const sDiff = UMSATZ_SCHWERE_RANG[a.schwere] - UMSATZ_SCHWERE_RANG[b.schwere];
    if (sDiff !== 0) return sDiff;
    const aDiff = UMSATZ_ART_RANG[a.art] - UMSATZ_ART_RANG[b.art];
    if (aDiff !== 0) return aDiff;
    return a.patientName.localeCompare(b.patientName, 'de-DE');
  });
}
