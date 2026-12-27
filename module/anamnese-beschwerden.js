/**
 * anamnese-beschwerden.js — mehrere Beschwerden je Patient, jede einzeln gespeichert (Physio).
 *
 * Warum es das gibt (Melih, 30.11.2026): Knie und Schulter sind zwei Dinge — eigenes Datum, eigener
 * Verlauf, eigener Speichern-Knopf. Allergien, Medikamente, Vorerkrankungen, Wünsche und Notizen
 * gelten weiter EINMAL für den Patienten und bleiben in `anamnese`.
 *
 * Speicherform: Tabelle `anamnese_beschwerden` (Migration 0138), reines Ereignisprotokoll.
 *   art 'angaben'   — Beschwerdeangaben (FELDER); `ersetzt` = berichtigter Eintrag
 *   art 'zuordnung' — region, seite, bezeichnung (der letzte Eintrag gilt)
 *   art 'status'    — 'aktiv' | 'abgeschlossen' (der letzte Eintrag gilt)
 * Zeilen kommen nur hinzu. `anamnese` wird für eine Beschwerde NIE geschrieben: Der verworfene Weg
 * (Liste in `anamnese.felder`) kopierte bei jeder Beschwerde die Allergien mit und verlor in der
 * Simulation bei gleichzeitigem Speichern eine neue Allergie. Wer hier wieder kopiert, holt das zurück.
 *
 * Altangaben (Spalten in `anamnese`, auch von noch offenen alten Browserfenstern) werden beim Lesen zur
 * „Bisherigen Beschwerde" — mit ihren echten Daten, ohne Kopie. Ihr Inhalt ist schreibgeschützt, sie
 * lässt sich nur abschließen und wieder aufnehmen. Allgemeine Fassungen aus diesem Ablauf tragen
 * `form_version` 2 (EINZELN_FORM_VERSION): nur so ist „hier nicht mehr erfasst" von „in der Praxis
 * entfernt" zu trennen. Regeln: bisherige().
 *
 * Grenze zum Physio-Befund: hier steht, was der Patient berichtet; gemessen wird im Befund.
 * Keine Wertung, kein Trend (MDR).
 */

import { REGIONEN, SEITEN } from './physio-befund-katalog.js';
import { alsISODatum, datumDe } from './datum.js?v=20261001a';
import { anzeigeZeilen, warnzeichenFuerKarte } from './anamnese-formulare.js?v=20261225m1';

/** Angaben zu EINER Beschwerde. Gleichnamige Spalten in `anamnese` sind Altbestand. */
export const FELDER = ['hauptbeschwerde', 'beschwerde_seit', 'beschwerde_verlauf', 'schmerz_skala', 'schmerz_art',
  'diagnose', 'arzt_name', 'arzt_nummer', 'rezept_sitzungen'];
export const FELD_LABEL = {
  hauptbeschwerde: 'Beschwerde', beschwerde_seit: 'Beschwerde seit', beschwerde_verlauf: 'Verlauf', schmerz_skala: 'Schmerz (0–10)',
  schmerz_art: 'Schmerzart', diagnose: 'Diagnose (laut Arzt)', arzt_name: 'Arzt', arzt_nummer: 'Arzt-Telefon / Fax',
  rezept_sitzungen: 'Rezept-Sitzungen',
};
export const VERLAEUFE = ['konstant', 'zunehmend', 'abnehmend', 'wechselnd'];
export const SONSTIGE = 'sonstige';
export const REGION_AUSWAHL = [...REGIONEN, { id: SONSTIGE, label: 'Sonstige', seitig: false }];
export { SEITEN };
export const ALT_ID = 'bisher';
export const EINZELN_FORM_VERSION = 2;
export const MAX_BESCHWERDE_REZEPT_SITZUNGEN = 999;

const leer = (w) => w == null || String(w).trim() === '';
export const hatAngaben = (q) => FELDER.some((f) => !leer(q?.[f]));
export const nurFelder = (q) => Object.fromEntries(FELDER.filter((f) => !leer(q?.[f])).map((f) => [f, q[f]]));
export const neueId = () => globalThis.crypto.randomUUID();

// ── Stand ableiten ──────────────────────────────────────────────────────────

/** Zeilen der Tabelle → Beschwerden. Reihenfolge = Speicherreihenfolge (`lfd`). */
export function ausZeilen(rows) {
  const nach = new Map();
  for (const r of [...(rows || [])].sort((a, b) => a.lfd - b.lfd)) {
    if (!nach.has(r.beschwerde_id)) nach.set(r.beschwerde_id, { id: r.beschwerde_id, eintraege: [] });
    const { daten, ...kopf } = r;
    nach.get(r.beschwerde_id).eintraege.push({ ...(daten || {}), ...kopf });
  }
  return [...nach.values()];
}

/**
 * Altangaben aus den Anamnese-Fassungen: je geändertem Inhalt ein Eintrag mit SEINEM Datum. Eine
 * unveränderte Kopie („bestätigt") ist keine neue Angabe; ihr Prüfvermerk und ein früheres (korrigiertes)
 * Datum zählen aber. Eine 0 als einziger Wert zählt nicht: der alte Regler speicherte sie auch ungefragt.
 *
 * Eine alte Fassung löst die vorige ab, eine leere entfernt sie. Über eine neue allgemeine Fassung
 * hinweg gilt das NICHT: Ein noch offenes altes Fenster sah die Beschwerde dort nicht und darf sie weder
 * ablösen noch entfernen. Seine Angaben sind ein eigener Strang, auch bei gleichem Text: Er kann neu
 * und ungeprüft vom Tablet kommen. Lieber zwei Texte als einer zu wenig; überzählige lassen sich abschließen.
 *
 * `id` ist die Anamnese-Zeile des gültigen Inhalts. Darunter speichert die Tabelle nur den Status:
 * Abgeschlossen wird genau dieser Inhalt, eine spätere Altangabe ist wieder aktiv.
 * @returns {object[]} gültige Stränge; frühere Fassungen zeigt weiter die Anamnese
 */
export function bisherige(fassungen) {
  const straenge = []; let s = null;
  const letzter = (x) => x?.eintraege.at(-1);
  for (const row of [...(fassungen || [])].sort((a, b) => a.version - b.version)) {
    if (row.form_version >= EINZELN_FORM_VERSION) { s = null; continue; }
    const angaben = nurFelder(row); const text = JSON.stringify(angaben);
    if (!Object.keys(angaben).some((f) => f !== 'schmerz_skala' || angaben[f] > 0)) {
      if (s) s.gilt = false;
      continue;
    }
    const datum = row.aufnahmedatum || alsISODatum(row.created_at);
    if (s?.gilt && letzter(s).text === text) {
      const e = letzter(s).e;
      e.geprueft_am ||= row.geprueft_am || null;
      if (datum < e.datum) e.datum = datum;
      continue;
    }
    if (!s) straenge.push(s = { eintraege: [] });
    s.gilt = true;
    s.eintraege.push({ text, zeile: row.id, e: {
      id: `${ALT_ID}-${row.id}`, art: 'angaben', datum, ...angaben,
      quelle: row.quelle || 'praxis', geprueft_am: row.geprueft_am || null, created_at: row.created_at, created_by: row.created_by,
    } });
  }
  return straenge.filter((x) => x.gilt).map((x) => ({ id: letzter(x).zeile, eintraege: x.eintraege.map(({ e }) => e), nurLesen: true }));
}

/** Tabelle und Altangaben zusammen. Statuszeilen zu abgelösten Altangaben sind keine eigene Beschwerde. */
export function fuehreZusammen(rows, fassungen) {
  const neu = ausZeilen(rows); const alt = bisherige(fassungen);
  for (const b of alt) b.eintraege.push(...(neu.find((x) => x.id === b.id)?.eintraege || []).filter((e) => e.art === 'status'));
  return [...neu.filter((b) => b.eintraege.some((e) => e.art !== 'status')), ...alt];
}

/**
 * Abgeleiteter Stand einer Beschwerde. `angaben`: jüngstes Datum zuerst; Berichtigtes nur in `berichtigt`.
 * Altbestand: es gilt allein die höchste Fassung — eine Korrektur darf ein früheres Datum tragen.
 */
export function zustand(b) {
  const alle = b?.eintraege || [];
  const letzter = (art) => alle.filter((e) => e.art === art).at(-1);
  const ersetzt = new Set(alle.map((e) => e.ersetzt).filter(Boolean));
  const sortiert = alle.map((e, i) => ({ e, i })).filter(({ e }) => e.art === 'angaben')
    .sort((x, y) => (b.nurLesen ? 0 : y.e.datum.localeCompare(x.e.datum)) || y.i - x.i).map(({ e }) => e);
  const z = letzter('zuordnung');
  const angaben = b?.nurLesen ? sortiert.slice(0, 1) : sortiert.filter((e) => !ersetzt.has(e.id));
  return {
    id: b?.id, region: z?.region || '', seite: z?.seite || '', bezeichnung: z?.bezeichnung || '',
    status: letzter('status')?.status || 'aktiv',
    angaben, berichtigt: sortiert.filter((e) => !angaben.includes(e)), neueste: angaben[0] || null,
    ungeprueft: angaben.some((e) => !e.geprueft_am),
  };
}

export function titel(b) {
  const z = zustand(b);
  if (b?.nurLesen) return 'Bisherige Beschwerde';
  if (!z.region) return `Angabe vom ${datumDe(b?.eintraege?.[0]?.datum, '—')}`;
  const region = z.region === SONSTIGE ? z.bezeichnung : REGION_AUSWAHL.find((r) => r.id === z.region)?.label || z.region;
  const seite = SEITEN.find((s) => s.id === z.seite)?.label.toLowerCase() || '';
  return [region, seite].filter(Boolean).join(' ') + (z.region !== SONSTIGE && z.bezeichnung ? ` (${z.bezeichnung})` : '');
}

/** Aktive zuerst, Altbestand vor Abgeschlossenem, sonst jüngstes Datum. */
export function sortiere(liste) {
  const rang = ({ b, z }) => (z.status !== 'aktiv' ? 2 : b.nurLesen ? 1 : 0);
  return [...liste].map((b) => ({ b, z: zustand(b) }))
    .sort((x, y) => rang(x) - rang(y) || (y.z.neueste?.datum || '').localeCompare(x.z.neueste?.datum || '')).map(({ b }) => b);
}

/** Gleiche Region, Seite und Bezeichnung — dort gehört ein weiterer Eintrag hin, keine zweite Beschwerde. */
export function findeGleiche(liste, { region, seite, bezeichnung }, ausserId = null) {
  const norm = (s) => String(s || '').trim().toLowerCase();
  return liste.find((b) => {
    const z = zustand(b);
    return b.id !== ausserId && z.region && z.region === region && norm(z.seite) === norm(seite) && norm(z.bezeichnung) === norm(bezeichnung);
  }) || null;
}

// ── Prüfen (dieselben Grenzen erzwingt der Trigger) ─────────────────────────

export function pruefeZuordnung({ region, seite, bezeichnung }) {
  const r = REGION_AUSWAHL.find((x) => x.id === region);
  if (!r) return 'Bitte eine Körperregion wählen.';
  if (r.seitig && !SEITEN.some((s) => s.id === seite)) return 'Bitte die Seite wählen.';
  if (region === SONSTIGE && leer(bezeichnung)) return 'Bitte die Beschwerde kurz benennen, z. B. Ellenbogen rechts.';
  return '';
}

const MAX_BYTES = 16000;   // der Trigger weist über 16384 Byte ab (jsonb-Text hat ein paar Leerzeichen mehr)

/** Anders als bei den allgemeinen Angaben sind Nachträge erlaubt: sie lösen keine Warnung ab. */
export function pruefeEintrag({ datum, ...angaben }, heute) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum || '') || datum < '1900-01-01') return 'Bitte ein gültiges Datum wählen.';
  if (datum > heute) return 'Das Datum darf nicht in der Zukunft liegen.';
  if (!hatAngaben(angaben)) return 'Bitte mindestens eine Angabe zur Beschwerde eintragen.';
  const ganz = (w, max) => leer(w) || (Number.isInteger(w) && w >= 0 && w <= max);
  if (!ganz(angaben.schmerz_skala, 10)) return 'Der Schmerzwert muss zwischen 0 und 10 liegen.';
  if (!ganz(angaben.rezept_sitzungen, MAX_BESCHWERDE_REZEPT_SITZUNGEN)) return `Rezept-Sitzungen bitte als ganze Zahl von 0 bis ${MAX_BESCHWERDE_REZEPT_SITZUNGEN} angeben.`;
  if (!leer(angaben.beschwerde_verlauf) && !VERLAEUFE.includes(angaben.beschwerde_verlauf)) return 'Bitte einen gültigen Verlauf wählen.';
  if (new TextEncoder().encode(JSON.stringify(angaben)).length > MAX_BYTES) return 'Die Angaben zur Beschwerde sind zu lang. Bitte kürzen.';
  return '';
}

// ── Anzeige außerhalb des Panels ────────────────────────────────────────────

export function angabenText(e) {
  return FELDER.filter((f) => !leer(e[f])).map((f) => (f === 'hauptbeschwerde' ? e[f]
    : f === 'schmerz_skala' ? `Schmerz ${e[f]}/10` : `${FELD_LABEL[f]}: ${e[f]}`)).join(' · ') || 'keine Angaben';
}

/** Akte und Druck: jede Beschwerde mit allen gültigen Einträgen, dann die allgemeinen Angaben. */
export function alleZeilen(def, row, liste) {
  const allgemein = row ? anzeigeZeilen(def, row) : [];
  if (!liste) return allgemein;
  return [...sortiere(liste).map((b) => {
    const z = zustand(b);
    return {
      id: `beschwerde-${b.id}`, gruppe: 'P', label: `${titel(b)}${z.status === 'aktiv' ? '' : ' (abgeschlossen)'}`,
      text: z.angaben.map((e) => `${datumDe(e.datum)}${e.geprueft_am ? '' : ' (ungeprüft)'}: ${angabenText(e)}`).join('\n') || '—',
    };
  }), ...allgemein.filter((z) => !FELDER.includes(z.id))];
}

const KARTE_MAX = 3;

/**
 * Terminkarte: die neuen aktiven Beschwerden (höchstens KARTE_MAX) und IMMER auch aktive Altangaben — sie
 * dürfen neben einer neuen Beschwerde nicht verschwinden. Schmerz und Datum
 * stehen im Text: Das Datum der Karte gehört zur Anamnese, ein einzelner Schmerzwert zu keiner Beschwerde.
 */
export function fuerTerminkarte(liste) {
  const offen = sortiere(liste).map((b) => ({ alt: !!b.nurLesen, t: titel(b), z: zustand(b) })).filter(({ z }) => z.status === 'aktiv' && z.neueste);
  const neu = offen.filter((x) => !x.alt); const rest = neu.length - KARTE_MAX;
  const gezeigt = [...neu.slice(0, KARTE_MAX), ...offen.filter((x) => x.alt)];
  const stand = (e) => [e.schmerz_skala == null ? '' : `Schmerz ${e.schmerz_skala}/10`, e.schmerz_art || '',
    `Stand ${datumDe(e.datum, '—')}`, e.geprueft_am ? '' : 'ungeprüft'].filter(Boolean).join(', ');
  const je = (f) => gezeigt.filter(({ z }) => z.neueste[f])
    .map(({ t, z }) => (gezeigt.length === 1 ? z.neueste[f] : `${t}: ${z.neueste[f]}`)).join(' · ') || null;
  return {
    hauptbeschwerde: [...gezeigt.map(({ t, z: { neueste: e } }) => `${t}${e.hauptbeschwerde ? `: ${e.hauptbeschwerde}` : ''} (${stand(e)})`),
      rest > 0 ? `+${rest} weitere` : ''].filter(Boolean).join(' · ') || null,
    diagnose: je('diagnose'), arzt_name: je('arzt_name'), schmerz_skala: null, schmerz_art: null,
  };
}

// ── Lesen und Schreiben (werfen nie) ────────────────────────────────────────

const TABELLE = 'anamnese_beschwerden';
const SEITE = 1000;

/** Box mit neuer Oberfläche, aber noch ohne Migration 0138 (Postgres bzw. PostgREST-Schemacache). */
export const tabelleFehlt = (error) => ['42P01', 'PGRST205'].includes(error?.code);

/**
 * @returns {Promise<{liste:object[], verfuegbar:boolean, fehler:boolean}>} `verfuegbar=false`: Tabelle
 *   fehlt, die Anamnese läuft wie vor dem 30.11.2026. `fehler=true`: Stand unbekannt — nie „keine
 *   Beschwerden" anzeigen und nichts speichern.
 */
export async function ladeBeschwerden(sb, { patientId, ownerId }) {
  const unbekannt = { liste: [], verfuegbar: true, fehler: true };
  try {
    const rows = [];
    for (let von = 0; ; von += SEITE) {
      const { data, error } = await sb.from(TABELLE).select('*')
        .eq('owner_id', ownerId).eq('lead_id', patientId).order('lfd', { ascending: true }).range(von, von + SEITE - 1);
      if (tabelleFehlt(error)) return { liste: [], verfuegbar: false, fehler: false };
      if (error) return unbekannt;
      rows.push(...(data || []));
      if ((data || []).length < SEITE) break;
    }
    const { data: alt, error: altFehler } = await sb.from('anamnese')
      .select('id,version,form_version,aufnahmedatum,created_at,created_by,quelle,geprueft_am,hauptbeschwerde,beschwerde_seit,beschwerde_verlauf,schmerz_skala,schmerz_art,diagnose,arzt_name,arzt_nummer,rezept_sitzungen')
      .eq('owner_id', ownerId).eq('patient_id', patientId).eq('fachbereich', 'physio')
      .order('version', { ascending: false }).limit(SEITE);
    if (altFehler) return unbekannt;
    return { liste: fuehreZusammen(rows, alt), verfuegbar: true, fehler: false };
  } catch { return unbekannt; }
}

/** Reihenfolge der Zeilen und Schlüssel ist egal — die Datenbank sortiert jsonb um. */
const inhalt = (rows) => JSON.stringify(rows.map(({ id, art, datum, quelle, daten }) =>
  [id, art, datum, quelle, Object.entries(daten).sort(([a], [b]) => (a < b ? -1 : 1))]).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Die Datenbank hat den INSERT eindeutig abgelehnt. Alles andere (Netz, Gateway, Abbruch) ist unklar. */
const abgelehnt = (error) => /^(22|23|42)/.test(error?.code || '') && error.code !== '23505';

/**
 * Einträge einer Beschwerde zusammen speichern (ein INSERT = alles oder nichts).
 *
 * `versuch` gehört zum offenen Bogen. Seine ids bleiben gleich, bis sicher eine Fassung gespeichert ist:
 * Auch ein verspäteter früherer Versuch trägt sie, es kommt also höchstens EINER an (Primärschlüssel).
 * 23505 heißt „unter diesen ids liegt schon etwas" — dann wird der Inhalt verglichen:
 *  · gleich → gespeichert
 *  · anders → dieser Eintrag wird mit neuen ids berichtigt (`ersetzt`). Kein Text geht verloren.
 * Neue ids schon nach einem unklaren Versuch wären falsch: Der verspätete alte Text käme zusätzlich an
 * und gälte (Review 30.11.2026, 2.373 von 20.000 simulierten Läufen).
 * `versuch.offen`: Es könnte etwas gespeichert sein. Der Aufrufer lädt dann neu, statt es zu vergessen.
 * @param {{patientId:string, ownerId:string, beschwerdeId:string}} ziel
 * @param {{art:string, datum:string, daten:object, quelle?:string, ersetzt?:?string}[]} teile jede art höchstens einmal
 * @returns {Promise<{ok?:true, error?:string, unklar?:boolean}>} `unklar`: vielleicht doch gespeichert — nie „nicht gespeichert" melden
 */
export async function speichereEintraege(sb, ziel, teile, versuch = {}) {
  const unklar = { unklar: true, error: 'Speichern nicht bestätigt. Ihre Eingaben sind noch da. Bitte Verbindung prüfen und erneut speichern.' };
  try {
    for (let runde = 0; runde < 3; runde++) {
      const ids = versuch.ids ||= {};
      const rows = teile.map((t) => ({
        id: ids[t.art] ||= neueId(), owner_id: ziel.ownerId, lead_id: ziel.patientId, beschwerde_id: ziel.beschwerdeId,
        art: t.art, datum: t.datum, daten: t.daten, quelle: t.quelle || 'praxis',
        ersetzt: (t.art === 'angaben' && versuch.basis) || t.ersetzt || null,
      }));
      const vorher = !!versuch.offen;
      versuch.offen = true;
      const { error } = await sb.from(TABELLE).insert(rows);
      if (!error) return { ok: true };
      if (error.code !== '23505') {
        if (!abgelehnt(error) && !tabelleFehlt(error)) return unklar;
        versuch.offen = vorher;
        return { error: tabelleFehlt(error) ? 'Nicht gespeichert: Einzelne Beschwerden sind auf diesem System noch nicht verfügbar.'
          : `Nicht gespeichert: ${error.message || 'unbekannter Fehler'}` };
      }
      const da = await gespeicherte(sb, ziel, rows);
      if (!da) return unklar;
      if (inhalt(da) === inhalt(rows)) return { ok: true };
      versuch.basis = ids.angaben; versuch.ids = {};
    }
    return unklar;
  } catch { return unklar; }
}

/** Die gespeicherten Zeilen zu diesen ids; `null`, wenn nicht alle sicher da sind. */
async function gespeicherte(sb, ziel, rows) {
  try {
    const { data, error } = await sb.from(TABELLE).select('id,art,datum,daten,quelle')
      .eq('owner_id', ziel.ownerId).eq('lead_id', ziel.patientId).in('id', rows.map((r) => r.id));
    return !error && data?.length === rows.length ? data : null;
  } catch { return null; }
}

/** Angabe des Patienten prüfen. Person und Zeit setzt der Server, ein zweites Mal geht nicht. */
export async function markiereEintragGeprueft(sb, { ownerId, patientId }, id) {
  try {
    const { data, error } = await sb.from(TABELLE).update({ geprueft_am: new Date().toISOString() })
      .eq('id', id).eq('owner_id', ownerId).eq('lead_id', patientId).is('geprueft_am', null).select('id');
    if (error) return { error: error.message || 'Fehlgeschlagen' };
    return data?.length ? { ok: true } : { error: 'Der Eintrag wurde bereits geprüft.' };
  } catch { return { error: 'Fehlgeschlagen' }; }
}

const KARTE_SPALTEN = 'owner_id,hauptbeschwerde,diagnose,schmerz_skala,schmerz_art,medikamente,allergien,vorerkrankungen,arzt_name,besondere_wuensche,notizen,created_at';
const KARTE_ERGO = 'owner_id,form_version,hauptbeschwerde,medikamente,allergien,vorerkrankungen,arzt_name,notizen,created_at,geprueft_am,warnhinweise:felder->warnhinweise,infektion:felder->>infektion,krise:felder->>krise';
/** Ohne Behandlerrecht verlässt nichts Klinisches die Datenbank (legal-de 23.12.2026, Punkt 1). */
const KARTE_ERGO_EMPFANG = 'owner_id,arzt_name,created_at';

/** Rohwerte werden sofort zu Kartentexten; Krise und Infektion erreichen den Aufrufer nie im Klartext. */
function ergoKarte(antwort, behandler) {
  if (antwort.error || !antwort.data) return antwort;
  if (!behandler) return antwort.data.arzt_name ? antwort : { ...antwort, data: null };
  const { warnhinweise, infektion, krise, ...rest } = antwort.data;
  return { ...antwort, data: { ...rest, warnzeichen: warnzeichenFuerKarte({ warnhinweise, infektion, krise }), warnzeichenUngeprueft: !rest.geprueft_am,
    vorerkrankungenLabel: rest.form_version >= 2 ? 'Erkrankungen, Medikamente, Allergien' : null } };
}

/**
 * Anamnese für die Terminkarte. Ergo: Warnzeichen nur mit `behandler` (Inhaber oder ist_behandler),
 * und zwar schon in der Spaltenliste der Abfrage. Physio: Beschwerden kommen aus der eigenen Tabelle. Sind sie nicht
 * lesbar, steht das dort — statt veralteter oder scheinbar fehlender Beschwerden.
 */
export async function ladeFuerTerminkarte(sb, patientId, fachbereich, { ownerId: mandant = null, behandler = false } = {}) {
  const ergo = fachbereich === 'ergo';
  let q = sb.from('anamnese').select(ergo ? (behandler ? KARTE_ERGO : KARTE_ERGO_EMPFANG) : KARTE_SPALTEN)
    .eq('patient_id', patientId).eq('ist_aktuell', true).eq('fachbereich', fachbereich);
  if (mandant) q = q.eq('owner_id', mandant);
  const antwort = await q.order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (ergo) return ergoKarte(antwort, behandler);
  // Logopädie kennt keine Schmerzskala, auch wenn ein alter Bogen den Wert noch trägt (S11).
  if (fachbereich === 'logo') return antwort.data ? { ...antwort, data: { ...antwort.data, schmerz_skala: null, schmerz_art: null } } : antwort;
  if (fachbereich !== 'physio' || antwort.error) return antwort;
  const nichtLesbar = { ...antwort, data: { ...(antwort.data || {}), diagnose: null, schmerz_skala: null, schmerz_art: null, arzt_name: null,
    hauptbeschwerde: 'Beschwerden konnten nicht geladen werden.' } };
  let ownerId = antwort.data?.owner_id;
  if (!ownerId) {
    const { data, error } = await sb.from('leads').select('owner_id').eq('id', patientId).maybeSingle();
    if (error) return nichtLesbar;
    ownerId = data?.owner_id;
  }
  if (!ownerId) return antwort;
  const { liste, verfuegbar, fehler } = await ladeBeschwerden(sb, { patientId, ownerId });
  if (!verfuegbar) return antwort;
  if (fehler) return nichtLesbar;
  return antwort.data || liste.length ? { ...antwort, data: { ...(antwort.data || {}), ...fuerTerminkarte(liste) } } : antwort;
}
