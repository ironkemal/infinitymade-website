/**
 * anamnese-verlauf.js — Anamnesen eines Patienten nach Datum: Regeln, Vergleich, HTML, Lesezugriffe.
 *
 * Warum es das gibt (Melih, 29.11.2026)
 * ─────────────────────────────────────
 * Das Panel zeigt nicht mehr sofort alle Häkchen, sondern Patient → Datum → Übersicht und erst
 * auf Wunsch den Bogen. Dieses Modul kennt kein `document`; den DOM-Teil macht anamnese.js.
 *
 * Regeln, die hier festgenagelt sind (anamnese-verlauf.test.js):
 *  · Der Trigger `anamnese_versionieren` macht JEDEN INSERT zur gültigen Fassung, egal welches
 *    `aufnahmedatum` er trägt. Ein älterer Nachtrag würde also die heutigen Warnungen (Gerinnung,
 *    Allergien) ablösen → `datumsGrenzen` sperrt das (db-ustasi 29.11.2026, Variante ohne Migration).
 *    Das ist eine Sperre der Oberfläche, keine der Datenbank.
 *  · Übersicht und Vergleich zeigen eine Infektion nur neutral als „Hygiene" (legal-de).
 *  · Der Vergleich stellt Angaben nebeneinander: keine Wertung, keine Ampel, kein Trend (MDR).
 *  · Ein leeres Feld heißt „nicht erfasst", nie „keine".
 *
 * Eigene Lesezugriffe statt neuer Exporte in anamnese-daten.js: jenes Modul importieren auch
 * Fußbefund und Abrechnung; ein neuer Export zöge dort überall ein neues `?v=` nach sich.
 */

import { alsISODatum, datumDe } from './datum.js?v=20261001a';
import { anzeigeWert, anzeigeZeilen, istSichtbar, defFuerRow, hebeAn } from './anamnese-formulare.js?v=20261228an';
import { FELDER as BESCHWERDE_FELDER } from './anamnese-beschwerden.js?v=20261228an';

export const NICHT_ERFASST = 'nicht erfasst';
export const VERLAUF_MAX = 200;

// ── Datum ───────────────────────────────────────────────────────────────────

/** Kalendertag einer Fassung. Alt-Zeilen ohne Aufnahmedatum zählen mit ihrem Erfassungstag. */
export function tagVon(row) {
  return row?.aufnahmedatum || alsISODatum(row?.created_at);
}

/**
 * Erlaubter Bereich für das Aufnahmedatum.
 *  · neu:       ab dem Tag der gültigen Fassung.
 *  · korrektur: Inhalt der gültigen Fassung bleibt die Grundlage, deshalb darf ihr Datum auch
 *               zurück — aber nicht vor die davorliegende Aufnahme. Ohne gelesenen Verlauf
 *               (`verlaufOk=false`) gilt dieselbe Grenze wie bei „neu".
 */
export function datumsGrenzen({ modus, gueltig, verlauf = [], verlaufOk = true, heute }) {
  if (!gueltig) return { min: '', max: heute };
  const tag = tagVon(gueltig);
  let min = tag;
  if (modus === 'korrektur' && verlaufOk) {
    min = verlauf
      .filter((v) => v.version < gueltig.version && tagVon(v) < tag)
      .reduce((m, v) => (tagVon(v) > m ? tagVon(v) : m), '');
  }
  // Alt-Zeile mit Zukunftsdatum: sonst wäre kein einziges Datum mehr erlaubt.
  return { min: min > heute ? heute : min, max: heute };
}

/** @returns {string} Fehlermeldung oder '' */
export function pruefeDatum(wert, { min, max }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(wert || '')) return 'Bitte ein gültiges Datum wählen.';
  if (wert > max) return 'Das Datum darf nicht in der Zukunft liegen.';
  if (min && wert < min) {
    return `Frühestens ${datumDe(min)} möglich. Ein älterer Eintrag würde den gültigen Stand ersetzen.`;
  }
  return '';
}

/** Fassungen nach Tag: jüngster Tag zuerst, je Tag die höchste Version zuerst. */
export function gruppiereNachTag(verlauf = []) {
  const tage = new Map();
  for (const v of verlauf) {
    const tag = tagVon(v);
    if (!tage.has(tag)) tage.set(tag, []);
    tage.get(tag).push(v);
  }
  return [...tage.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([tag, fassungen]) => ({ tag, fassungen: fassungen.sort((a, b) => b.version - a.version) }));
}

// ── Vorlage für eine neue Anamnese ──────────────────────────────────────────

/** Aktueller Befund, kein Stammwert: wird bei einer neuen Anamnese nie still übernommen. */
const NEU_LEER = {
  physio: ['hauptbeschwerde', 'beschwerde_seit', 'beschwerde_verlauf', 'schmerz_skala', 'schmerz_art', 'diagnose', 'rezept_sitzungen'],
  podo: ['anliegen'],
  ergo: ['hauptanliegen'],
  logo: ['hauptanliegen'],
};

/**
 * Kopie des gültigen Stands mit geleerten Befundfeldern. Wünsche und Notizen bleiben bewusst
 * erhalten: sonst verschwände z. B. „keine Behandlung am Hals" aus dem gültigen Stand.
 */
/** `einzeln` (Physio mit eigener Beschwerde-Tabelle): alle Beschwerdefelder gehören nicht mehr zur Vorlage. */
export function vorlageFuerNeu(def, alt, einzeln = false) {
  if (!alt) return null;
  const row = hebeAn(def, alt);
  const kopie = { ...row, felder: { ...(row.felder || {}) } };
  for (const id of einzeln ? BESCHWERDE_FELDER : NEU_LEER[def.fachbereich] || []) {
    if (def.fachbereich === 'physio') kopie[id] = null;
    else { delete kopie.felder[id]; delete kopie.felder[`${id}_text`]; }
  }
  return kopie;
}

/**
 * Kiosk-Fassung: Felder, die der Patient nie sieht (`nurPraxis`), behalten den zuletzt GESPEICHERTEN
 * Praxiswert. Ohne das verschwand mit jeder Kiosk-Anamnese der Hygiene-Hinweis aus dem gültigen
 * Stand. Werte aus dem Bogen zählen hier nie. Mit `welche` ebenso für Felder, die dieses Konto nicht sieht.
 */
export function mitPraxisWerten(def, felder, gueltig, welche = (f) => f.nurPraxis) {
  const out = { ...felder };
  for (const f of def.felder.filter(welche)) {
    delete out[f.id];
    const wert = gueltig?.felder?.[f.id];
    if (wert != null && wert !== '') out[f.id] = wert;
  }
  return out;
}

/** Enthält die Kiosk-Fassung Angaben, die der Patient nie gesehen hat? */
export function hatPraxisWerte(def, row) {
  if (def.fachbereich === 'physio') return !!row.notizen;
  return def.felder.some((f) => f.nurPraxis && row.felder?.[f.id] != null);
}

// ── Kurzübersicht ───────────────────────────────────────────────────────────

export function hygieneText(wert) {
  if (wert === 'mrsa' || wert === 'andere') return 'Hygiene-Hinweis vorhanden';
  if (wert === 'nein') return 'kein Hinweis angegeben';
  if (wert === 'unbekannt') return 'nicht geklärt';
  return NICHT_ERFASST;
}

function fussRisikoText(def, felder) {
  const teile = [];
  let offen = 0;
  for (const id of ['neuropathie', 'pavk', 'ulkus', 'amputation', 'niere']) {
    const w = felder[id];
    const feld = def.felder.find((f) => f.id === id);
    const name = feld.kurz || feld.label;
    if (w == null || w === '') offen++;
    else if (w === 'unbekannt') teile.push(`${name}: unbekannt`);
    else if (w !== 'nein') teile.push(id === 'niere' ? anzeigeWert(feld, { felder }) : name);
  }
  if (offen === 5) return NICHT_ERFASST;
  if (!teile.length && !offen) return 'alle fünf Fragen: nein';
  if (offen) teile.push(`${offen} von 5 ${NICHT_ERFASST}`);
  return teile.join(' · ');
}

/** Höchstens sieben dokumentierte Angaben, wörtlich und ohne Bewertung. */
export function kurzZeilen(formDef, row, einzeln = false) {
  const def = defFuerRow(formDef, row);
  const felder = row.felder || {};
  const wert = (id) => {
    const f = def.felder.find((x) => x.id === id);
    return f && (f.nurSpalte || istSichtbar(f, felder)) ? anzeigeWert(f, row) : '';
  };
  const zeile = (label, text) => ({ label, text: text || NICHT_ERFASST });
  const mit = (a, b) => [a, b].filter(Boolean).join(' · ');

  if (def.fachbereich === 'physio') {
    const skala = row.schmerz_skala == null ? '' : `${row.schmerz_skala}/10`;
    const seit = wert('beschwerde_seit');
    const zeilen = [
      ...(einzeln ? [] : [zeile('Hauptbeschwerde', mit(wert('hauptbeschwerde'), seit && `seit: ${seit}`)),
      zeile('Schmerz', mit(skala, mit(wert('schmerz_art'), wert('beschwerde_verlauf'))))]),
      zeile('Medikamente', wert('medikamente')),
      zeile('Allergien', wert('allergien')),
      zeile('Vorerkrankungen', wert('vorerkrankungen')),
      zeile('Operationen', wert('operationen')),
    ];
    if (wert('besondere_wuensche')) zeilen.push(zeile('Besondere Wünsche', wert('besondere_wuensche')));
    return zeilen;
  }

  if (def.fachbereich === 'podo') {
    const seit = wert('diabetes_seit');
    const zeilen = [
      zeile('Diabetes', mit(wert('diabetes'), seit && `seit ${seit}`)),
      zeile('Gerinnungshemmung', wert('gerinnung')),
      zeile('Allergien', wert('allergien')),
      zeile('Fuß-Risiko', fussRisikoText(def, felder)),
    ];
    if (felder.diabetes !== 'nein') {
      const am = wert('hba1c_datum');
      zeilen.push(zeile('HbA1c', mit(wert('hba1c_wert'), am && `gemessen am ${am}`)));
    }
    zeilen.push(zeile('Weitere Medikamente', wert('weitere_medikamente')));
    zeilen.push(zeile('Hygiene', hygieneText(felder.infektion)));
    return zeilen;
  }

  if (def.arten && def.fachbereich === 'logo') {
    const ids = ['hauptanliegen', 'seit', 'hoerstatus', 'hoerhilfe', 'muttersprache', ...(felder.formularart === 'kind' ? ['erste_woerter', 'erste_saetze'] : ['ursache', 'beruf'])];
    return ids.map((id) => zeile(def.felder.find((f) => f.id === id).label, wert(id)));
  }
  if (def.arten) {
    // Ergo Fassung 2: Warnzeichen fehlen hier mit Absicht (legal-de 23.12.2026: nie in der Übersicht).
    const ids = felder.formularart === 'kind'
      ? ['hauptanliegen', 'gesundheit', 'selbststaendigkeit', 'auffaellig', 'foerderung', 'einrichtung']
      : ['hauptanliegen', 'gesundheit', 'adl', 'hilfsmittel', 'pflegegrad', 'wohnen'];
    return ids.map((id) => zeile(def.felder.find((f) => f.id === id).label, wert(id)));
  }
  return ['hauptanliegen', 'vorerkrankungen', 'medikamente', 'allergien', 'einschraenkungen']
    .map((id) => zeile(def.felder.find((f) => f.id === id)?.label || id, wert(id)));
}

// ── Vergleich ───────────────────────────────────────────────────────────────

const VERGLEICH_ZUERST = {
  physio: ['hauptbeschwerde', 'schmerz_skala', 'schmerz_art', 'beschwerde_verlauf', 'medikamente', 'allergien', 'vorerkrankungen', 'operationen'],
  podo: ['gerinnung', 'allergien', 'diabetes', 'hba1c_wert', 'hba1c_datum', 'niere', 'dialysetage', 'ulkus', 'amputation', 'pavk', 'neuropathie'],
};

/** Ältere Fassung zuerst — nach Tag, bei gleichem Tag nach Version. */
export function ordneFassungen(a, b) {
  const ta = tagVon(a); const tb = tagVon(b);
  return ta < tb || (ta === tb && a.version < b.version) ? [a, b] : [b, a];
}

/** Nur unterschiedliche Angaben: `{ id, label, alt, neu }`. Infektion bleibt neutral. */
export function vergleicheFassungen(formDef, alt, neu, einzeln = false) {
  // Jede Seite wird mit der Definition gelesen, mit der sie ausgefüllt wurde (Fassung und Formularart).
  const defAlt = defFuerRow(formDef, alt); const defNeu = defFuerRow(formDef, neu);
  const def = defAlt === defNeu ? defNeu
    : { ...defNeu, felder: [...defNeu.felder, ...defAlt.felder.filter((f) => !defNeu.felder.some((n) => n.id === f.id))] };
  const zuerst = VERGLEICH_ZUERST[def.fachbereich] || [];
  const rang = (f) => { const i = zuerst.indexOf(f.id); return i < 0 ? zuerst.length : i; };
  const text = (seite, id, row) => {
    const f = seite.felder.find((x) => x.id === id);
    return f && (f.nurSpalte || istSichtbar(f, row.felder || {})) ? anzeigeWert(f, row) : '';
  };
  const out = [];
  const bogen = (row) => formDef.arten?.find((a) => a.w === row.felder?.formularart)?.l || 'frühere Fassung';
  if (formDef.arten && bogen(alt) !== bogen(neu)) out.push({ id: 'formularart', label: 'Bogen', alt: bogen(alt), neu: bogen(neu) });
  for (const f of def.felder.filter((x) => !(einzeln && BESCHWERDE_FELDER.includes(x.id))).sort((x, y) => rang(x) - rang(y))) {
    if (f.id === 'infektion') {
      const a = alt.felder?.infektion ?? null; const b = neu.felder?.infektion ?? null;
      if (a === b) continue;
      const ta = hygieneText(a); const tb = hygieneText(b);
      out.push({ id: f.id, label: 'Hygiene', alt: ta, neu: ta === tb ? `${tb} (Angabe geändert)` : tb });
      continue;
    }
    const a = text(defAlt, f.id, alt); const b = text(defNeu, f.id, neu);
    if (a !== b) out.push({ id: f.id, label: f.neutral?.label || f.label, alt: a || NICHT_ERFASST, neu: b || NICHT_ERFASST });
  }
  return out;
}

// ── HTML (ohne DOM) ─────────────────────────────────────────────────────────

/** Aufnahme- und Erfassungstag immer getrennt sichtbar (§ 630f BGB). */
export function herkunftText(row, ersteller = '', verlauf = []) {
  const kiosk = row.quelle === 'kiosk';
  const von = kiosk && row.uebernommen_von ? verlauf.find((v) => v.id === row.uebernommen_von) : null;
  const tag = tagVon(row); const erfasst = alsISODatum(row.created_at);
  return [
    `Aufnahme am ${datumDe(tag, '—')}`,
    `erfasst am ${datumDe(erfasst, '—')}${ersteller ? ` von ${ersteller}` : ''}${erfasst && tag < erfasst ? ' (Nachtrag)' : ''}`,
    `Version ${row.version ?? 1}`,
    kiosk ? 'vom Patienten (Kiosk)' : 'Praxis',
    kiosk && row.uebernommen_von
      ? `interne Praxisangaben aus ${von ? `Fassung vom ${datumDe(tagVon(von))} (Version ${von.version})` : 'früherer Fassung'} übernommen` : '',
    !kiosk && row.uebernommen_von ? 'unverändert bestätigt' : '',
    row.geprueft_am ? `geprüft am ${datumDe(row.geprueft_am)}` : 'ungeprüft',
  ].filter(Boolean).join(' · ');
}

export function leisteHtml(verlauf, gewaehltId, esc) {
  const tage = gruppiereNachTag(verlauf);
  const knoepfe = tage.map(({ tag, fassungen }) => {
    const aktiv = fassungen.some((f) => f.id === gewaehltId);
    const ziel = fassungen.find((f) => f.ist_aktuell) || fassungen[0];
    const zusatz = [
      fassungen.some((f) => f.ist_aktuell) ? 'gültig' : '',
      fassungen.length > 1 ? `${fassungen.length} Fassungen` : '',
      ziel.geprueft_am ? '' : 'ungeprüft',
    ].filter(Boolean).join(' · ');
    return `<button type="button" class="ga-e anam-tag" data-anam-fassung="${esc(ziel.id)}" aria-pressed="${aktiv}">
      <span class="ga-e-name">${esc(datumDe(tag, 'ohne Datum'))}</span>${zusatz ? `<span class="ga-e-unten">${esc(zusatz)}</span>` : ''}
    </button>`;
  }).join('');
  const gruppe = tage.find((t) => t.fassungen.some((f) => f.id === gewaehltId));
  const versionen = gruppe && gruppe.fassungen.length > 1
    ? `<div class="anam-versionen" role="group" aria-label="Fassungen vom ${esc(datumDe(gruppe.tag))}">${gruppe.fassungen.map((f) =>
      `<button type="button" class="ga-e anam-version" data-anam-fassung="${esc(f.id)}" aria-pressed="${f.id === gewaehltId}"><span class="ga-e-name">Version ${esc(f.version)}${f.ist_aktuell ? ' · gültig' : ''}</span></button>`).join('')}</div>`
    : '';
  const grenze = verlauf.length >= VERLAUF_MAX
    ? `<p class="anam-hinweis">Es werden die letzten ${VERLAUF_MAX} Fassungen angezeigt.</p>` : '';
  return `<div role="group" aria-label="Vorhandene Anamnesen nach Datum">${knoepfe}</div>${versionen}${grenze}`;
}

/** Übersicht einer Fassung. Alle Angaben füllt der Aufrufer erst beim Aufklappen (`alleHtml`). */
export function standHtml({ def, row, verlauf, ersteller, einzeln = false, esc }) {
  const gueltig = row.ist_aktuell !== false;
  const andere = verlauf.filter((v) => v.id !== row.id).sort((a, b) => b.version - a.version);
  const vergleich = andere.length ? `<div class="anam-vergleich">
      <label class="form-label" for="anamVergleichWahl">Mit anderem Datum vergleichen</label>
      <select class="form-select" id="anamVergleichWahl"><option value="">-- Datum wählen --</option>${andere.map((v) =>
    `<option value="${esc(v.id)}">${esc(datumDe(tagVon(v), 'ohne Datum'))} · Version ${esc(v.version)}${v.ist_aktuell ? ' · gültig' : ''}</option>`).join('')}</select>
      <div id="anamVergleichErgebnis" aria-live="polite"></div>
    </div>` : '';
  return `<h3 class="anam-stand-titel">${gueltig ? 'Letzter Stand (gültig)' : `Frühere Fassung vom ${esc(datumDe(tagVon(row), '—'))}`}</h3>
    ${gueltig ? '' : '<p class="anam-hinweis">Nur zur Ansicht. Gültig ist eine andere Fassung.</p>'}
    <p class="anam-herkunft">${esc(herkunftText(row, ersteller, verlauf))}</p>
    <dl class="anam-kurz">${kurzZeilen(def, row, einzeln).map((z) =>
    `<div><dt>${esc(z.label)}</dt><dd${z.text === NICHT_ERFASST ? ' class="anam-offen"' : ''}>${esc(z.text)}</dd></div>`).join('')}</dl>
    <details class="anam-alle" id="anamAlle"><summary>Alle Angaben anzeigen</summary><div></div></details>
    ${vergleich}`;
}

export function alleHtml(def, row, esc) {
  const zeilen = anzeigeZeilen(def, row);
  if (!zeilen.length) return '<p class="anam-hinweis">Keine Angaben erfasst.</p>';
  return `<dl class="anam-kurz">${zeilen.map((z) => `<div><dt>${esc(z.label)}</dt><dd>${esc(z.text)}</dd></div>`).join('')}</dl>`;
}

export function vergleichHtml(def, a, b, esc, einzeln = false) {
  const [alt, neu] = ordneFassungen(a, b);
  const zeilen = vergleicheFassungen(def, alt, neu, einzeln);
  if (!zeilen.length) return '<p class="anam-hinweis">Keine Unterschiede in den erfassten Angaben.</p>';
  const kopf = (r) => `${esc(datumDe(tagVon(r), '—'))} · V${esc(r.version)}`;
  return `<table class="anam-diff"><thead><tr><th scope="col">Angabe</th><th scope="col">${kopf(alt)}</th><th scope="col">${kopf(neu)}</th></tr></thead>
    <tbody>${zeilen.map((z) => `<tr><th scope="row">${esc(z.label)}</th><td>${esc(z.alt)}</td><td>${esc(z.neu)}</td></tr>`).join('')}</tbody></table>`;
}

// ── Lesen (werfen nie) ──────────────────────────────────────────────────────

/** Kopfdaten aller Fassungen eines Fachbereichs, neueste Version zuerst. */
export async function ladeVerlauf(sb, leadId, fachbereich, ownerId) {
  try {
    const { data, error } = await sb.from('anamnese')
      .select('id,version,aufnahmedatum,created_at,quelle,geprueft_am,ist_aktuell,uebernommen_von')
      .eq('owner_id', ownerId).eq('patient_id', leadId).eq('fachbereich', fachbereich)
      .order('version', { ascending: false }).limit(VERLAUF_MAX);
    if (error) return { rows: [], fehler: error.message || true };
    return { rows: data || [], fehler: false };
  } catch (e) { return { rows: [], fehler: e?.message || true }; }
}

/** Eine Fassung vollständig — auch abgelöste. Patient und Fachbereich werden mitgeprüft. */
export async function ladeFassung(sb, id, leadId, fachbereich, ownerId) {
  try {
    const { data, error } = await sb.from('anamnese').select('*')
      .eq('id', id).eq('owner_id', ownerId).eq('patient_id', leadId).eq('fachbereich', fachbereich)
      .maybeSingle();
    if (error || !data) return { row: null, fehler: error?.message || true };
    return { row: data, fehler: false };
  } catch (e) { return { row: null, fehler: e?.message || true }; }
}
