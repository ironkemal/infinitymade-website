// Vermerk über Einheiten, die schon die alte Praxissoftware erbracht hat — EINE Lesestelle im Backend.
//
// Warum: Für diese Angaben gibt es keine eigene Spalte. Der Import schreibt sie als Satz in `prescriptions.hinweise`
// (module/verordnung-import.js, module/verordnung-import-ergo.js):
//   „Aus Altsystem übernommen am 20.10.2026 (VO-Nr. 17). Teilweise im Altsystem erbracht: 3 Einheit(en) (Zeile 1: 2, Zeile 2: 1), zuletzt am 12.10.2026.“
// Zuerst benutzt: Zuzahlungs-Soll nach einem Abbruch (billing/zuzahlung/altsystem-sitzungen.js), Kassendatei (tagesstatus.js)
// und das Speichern der Verordnung (server.js). Der Browser liest denselben Satz in module/sitzung-abgleich.js; der Test
// altsystem-vermerk.test.js hält beide gleich.
//
// Zwei Lesarten (E11a, Korrektur 2): Die Kassendatei liest weit und hält an, sobald irgendein Teil des Vermerks auftaucht
// (`leseAltsystemVermerk`). Geld und Planung der Ergotherapie lesen eng (`leseImportVermerk`): beide Sätze im Format des
// Imports, direkt hintereinander, am Anfang. Ein abgetippter Satz irgendwo im Text darf keinen Betrag ändern.

import { berlinHeute } from './berlin-tag.js';

const UEBERNOMMEN = /Aus Altsystem übernommen(?: am (\d{2})\.(\d{2})\.(\d{4}))?(?: \([^)]*\))?\.?/;
const ERBRACHT = /Teilweise im Altsystem erbracht: (\d+)(?: Einheit\(en\)(?: \(([^)]*)\))?(?:, zuletzt am (\d{2})\.(\d{2})\.(\d{4}))?)?\.?/;

const SATZ_UEBERNOMMEN = 'Aus Altsystem übernommen am (\\d{2})\\.(\\d{2})\\.(\\d{4})(?: \\(VO-Nr\\. [^()]*\\))?\\.';
const SATZ_ERBRACHT = 'Teilweise im Altsystem erbracht: (\\d+) Einheit\\(en\\)(?: \\((Zeile \\d+: \\d+(?:, Zeile \\d+: \\d+)*)\\))?(?:, zuletzt am (\\d{2})\\.(\\d{2})\\.(\\d{4}))?\\.';
const IMPORT_VERMERK = new RegExp(`^\\s*${SATZ_UEBERNOMMEN}\\s+${SATZ_ERBRACHT}`);
/** Höchstzahl der Einheiten einer Verordnung (heilmittel-items-pruefen.js), falls die Menge fehlt. */
const MAX_EINHEITEN = 60;

/** @param {(string | undefined)[]} t Tag, Monat, Jahr @returns {string | null} */
const iso = ([tag, monat, jahr]) => (tag ? `${jahr}-${monat}-${tag}` : null);

/**
 * @param {unknown} hinweise  `prescriptions.hinweise`
 * @returns {{ uebernommen: boolean, uebernommenAm: string | null, einheiten: number, jeZeile: number[], letzterTag: string | null }}
 *   `jeZeile` in der Reihenfolge der Heilmittelzeilen; Tage als JJJJ-MM-TT
 */
export function leseAltsystemVermerk(hinweise) {
  const text = String(hinweise || '');
  const u = UEBERNOMMEN.exec(text), e = ERBRACHT.exec(text);
  const einheiten = Number(e?.[1]) || 0;
  const zeilen = [...(e?.[2] || '').matchAll(/Zeile \d+: (\d+)/g)].map((z) => Number(z[1]));
  return {
    uebernommen: !!u, uebernommenAm: u ? iso([u[1], u[2], u[3]]) : null,
    einheiten, jeZeile: zeilen.length ? zeilen : einheiten ? [einheiten] : [], letzterTag: e ? iso([e[3], e[4], e[5]]) : null,
  };
}

/**
 * Der Vermerk genau so, wie ihn der Import schreibt (siehe Kopf). Zwischen den Sätzen darf ein Zeilenumbruch stehen.
 * @param {unknown} hinweise
 * @returns {{ uebernommenAm: string | null, einheiten: number, zeilen: { nr: number, einheiten: number }[], letzterTag: string | null } | null}
 */
export function leseImportVermerk(hinweise) {
  const m = IMPORT_VERMERK.exec(String(hinweise || ''));
  if (!m) return null;
  return {
    uebernommenAm: iso([m[1], m[2], m[3]]), einheiten: Number(m[4]), letzterTag: iso([m[6], m[7], m[8]]),
    zeilen: [...(m[5] || '').matchAll(/Zeile (\d+): (\d+)/g)].map((z) => ({ nr: Number(z[1]), einheiten: Number(z[2]) })),
  };
}

/**
 * Schon erbrachte Einheiten je Heilmittelzeile, wie vermerkt. Nur Ergotherapie: Physio und Logopädie übernehmen keine
 * begonnenen Verordnungen, die Podologie trägt die alten Tage einzeln nach (dort zählten sie sonst doppelt).
 * @param {{ therapie_bereich?: string | null, hinweise?: string | null } | null | undefined} rx
 * @returns {number[]}  leer = nichts aus dem alten System
 */
export function altsystemEinheiten(rx) {
  const v = rx?.therapie_bereich === 'ergo' ? leseImportVermerk(rx.hinweise) : null;
  if (!v) return [];
  return v.zeilen.length ? v.zeilen.map((z) => z.einheiten) : v.einheiten ? [v.einheiten] : [];
}

/** Gibt es diesen Kalendertag? @param {string} tag JJJJ-MM-TT */
const gibtEs = (tag) => { const d = new Date(`${tag}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(tag); };
/** @param {string} tag */
const deutsch = (tag) => tag.split('-').reverse().join('.');

/** Zulässige Einheiten je Zeile, wie der Server sie gespeichert hat; null = kein Deckel. @param {any} items @returns {number[] | null} */
const gespeicherteGrenze = (items) => (Array.isArray(items) && items.length && items.every((/** @type {any} */ it) => Number.isInteger(it?.einheiten_zulaessig))
  ? items.map((/** @type {any} */ it) => Math.min(Number(it.einheiten) || 0, it.einheiten_zulaessig)) : null);

/**
 * Mehr alte Einheiten, als die Kasse bezahlt (E6e)? Warum: 11 von 12 im alten System bei zulässig 10 heißt, hier ist nichts mehr zu
 * planen und die Verordnung gehört ins alte System. Zuerst benutzt: `altsystemVermerkFehler()`.
 * @param {{ einheiten: number, zeilen: { nr: number, einheiten: number }[] }} vermerk
 * @param {number[] | null} zulaessig  je Heilmittelzeile; null = keine Grenze überschritten
 * @returns {string | null}
 */
function ueberZulaessig({ einheiten, zeilen }, zulaessig) {
  if (!zulaessig) return null;
  const max = zulaessig.reduce((a, b) => a + b, 0);
  if (einheiten > max) return `im alten System sind ${einheiten} Einheiten erbracht, abrechenbar sind höchstens ${max}`;
  const zuViel = zulaessig.length > 1 ? (zeilen.length ? zeilen : [{ nr: 1, einheiten }]).find((z, i) => z.einheiten > zulaessig[i]) : null;
  return zuViel ? `Zeile ${zuViel.nr}: im alten System sind ${zuViel.einheiten} Einheiten erbracht, abrechenbar sind dort höchstens ${zulaessig[zuViel.nr - 1]}` : null;
}

/**
 * Kann der Vermerk stimmen? Warum: „30 von 10 Einheiten“ rechnete eine falsche Zuzahlung und plante falsch weiter. Zuerst
 * benutzt: Speichern der Verordnung (server.js). Gleiche Prüfung im Browser: module/sitzung-abgleich.js.
 * @param {{ therapie_bereich?: string | null, hinweise?: string | null, anzahl_einheiten?: number | string | null, heilmittel_items?: any, behandlungsbeginn?: string | null } | null | undefined} rx
 * @param {string} [heute]  JJJJ-MM-TT (Berlin)
 * @param {number[] | null} [zulaessig]  zulässige Einheiten je Zeile; ohne Angabe die gespeicherten
 * @returns {string | null}  Grund als Satzteil; null = möglich oder kein Vermerk des Imports
 */
export function altsystemVermerkFehler(rx, heute = berlinHeute(), zulaessig = gespeicherteGrenze(rx?.heilmittel_items)) {
  const v = rx?.therapie_bereich === 'ergo' ? leseImportVermerk(rx.hinweise) : null;
  if (!rx || !v) return null;
  const { einheiten, zeilen, letzterTag } = v;
  const items = Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items : null;
  const summe = zeilen.reduce((a, z) => a + z.einheiten, 0), verordnet = Number(rx.anzahl_einheiten) || 0;
  if (zeilen.length && summe !== einheiten) return `die Zeilen ergeben ${summe} Einheiten, angegeben sind ${einheiten}`;
  if (zeilen.some((z, i) => z.nr !== i + 1)) return 'die Zeilen sind nicht der Reihe nach nummeriert (Zeile 1, Zeile 2 …)';
  if (items && zeilen.length > Math.max(1, items.length)) return `${zeilen.length} Zeilen im alten System, verordnet ist nur ${Math.max(1, items.length)} Heilmittel`;
  if (verordnet && einheiten > verordnet) return `${einheiten} Einheiten im alten System, verordnet sind ${verordnet}`;
  if (einheiten > MAX_EINHEITEN) return `${einheiten} Einheiten im alten System, möglich sind höchstens ${MAX_EINHEITEN}`;
  if (items && items.length > 1) {
    const zuViel = (zeilen.length ? zeilen : [{ nr: 1, einheiten }]).find((z, i) => items[i]?.einheiten != null && z.einheiten > Number(items[i].einheiten));
    if (zuViel) return `Zeile ${zuViel.nr}: ${zuViel.einheiten} Einheiten im alten System, verordnet sind ${items[zuViel.nr - 1].einheiten}`;
  }
  const zuViele = ueberZulaessig(v, zulaessig);
  if (zuViele) return zuViele;
  if (!einheiten || !letzterTag) return null;
  if (!gibtEs(letzterTag)) return `den letzten Behandlungstag ${deutsch(letzterTag)} gibt es nicht`;
  if (letzterTag > heute) return `der letzte Behandlungstag (${deutsch(letzterTag)}) liegt in der Zukunft`;
  const beginn = String(rx.behandlungsbeginn || '').slice(0, 10);
  if (beginn && letzterTag < beginn) return `der letzte Behandlungstag (${deutsch(letzterTag)}) liegt vor dem ersten (${deutsch(beginn)})`;
  return null;
}

/** @param {string} code @param {string} message */
const abgelehnt = (code, message) => Object.assign(new Error(message), { status: 422, code });

/**
 * Hält bei einem unmöglichen Vermerk an: beim Speichern und beim Rechnen, damit niemand auf geratenen Einheiten aufbaut.
 * @param {Parameters<typeof altsystemVermerkFehler>[0]} rx @param {string | undefined} heute
 * @param {{ ueber: boolean, zeilen: number[] } | null} deckel  `mengenDeckel(rx, bereich)`, frisch gerechnet (lib/mengendeckel.js)
 */
export function pruefeAltsystemVermerk(rx, heute, deckel) {
  const grenze = deckel?.ueber ? deckel.zeilen : null;
  const fehler = altsystemVermerkFehler(rx, heute, grenze);
  if (!fehler) return;
  if (!altsystemVermerkFehler(rx, heute, null)) {
    throw abgelehnt('ALTSYSTEM_UEBER_ZULAESSIG', `Hier lässt sich nichts weiter planen: ${fehler}. Bitte die Verordnung im alten System abschließen und die Arztpraxis `
      + 'über die Überschreitung informieren. Stimmt die Zahl nicht, bitte in den Hinweisen berichtigen.');
  }
  throw abgelehnt('ALTSYSTEM_VERMERK_UNMOEGLICH', `Der Vermerk über das alte System passt nicht zur Verordnung: ${fehler}. Bitte in den Hinweisen berichtigen (0 Einheiten, wenn dort nichts erbracht wurde).`);
}

/** Leerzeichen und Umbrüche in den Sätzen gleichwertig, damit ein Umbruch aus dem Textfeld sie nicht zerreißt. @param {string} satz @param {string} flags */
const suche = (satz, flags) => new RegExp(satz.replace(/ /g, '\\s+'), flags);
/** @param {string} t */
const glatt = (t) => t.trim().replace(/\s+/g, ' ');

/**
 * `hinweise` beim ÄNDERN. Wer das Feld in der Maske leert, löscht sonst die einzige Angabe über die alten Einheiten:
 * Sie würden ein zweites Mal geplant, die Zuzahlung nach einem Abbruch wäre falsch und die Kassendatei hielte nicht mehr an.
 * Der Vermerk steht danach wieder am Anfang, im Format des Imports. Eine geänderte Zahl gilt (3 → 2 oder 0 berichtigt die
 * Praxis); ist sie nicht mehr eindeutig lesbar, wird abgelehnt statt geraten. Nur Ergotherapie, nur Übernommenes.
 * @param {string | null | undefined} neu
 * @param {{ therapie_bereich?: string | null, hinweise?: string | null }} bestehend
 * @returns {string | null}
 */
export function hinweiseFuerPatch(neu, bestehend) {
  if (bestehend?.therapie_bereich !== 'ergo') return neu || null;
  const alt = String(bestehend.hinweise || ''), text = String(neu || '');
  const altUebernommen = new RegExp(`^\\s*${SATZ_UEBERNOMMEN}`).exec(alt)?.[0];
  if (!altUebernommen) return text || null;
  if (!IMPORT_VERMERK.test(alt)) return UEBERNOMMEN.test(text) ? text : [glatt(altUebernommen), text].filter(Boolean).join(' ');

  const erbracht = [...text.matchAll(suche(SATZ_ERBRACHT, 'g'))].map((m) => glatt(m[0]));
  if ((text.match(/Teilweise\s+im\s+Altsystem\s+erbracht/g) || []).length !== erbracht.length) {
    throw abgelehnt('ALTSYSTEM_VERMERK_UNLESBAR', 'Der Vermerk „Teilweise im Altsystem erbracht“ ist so nicht lesbar. Bitte nur die Zahl ändern, zum Beispiel „Teilweise im Altsystem erbracht: 2 Einheit(en).“');
  }
  if (new Set(erbracht).size > 1) throw abgelehnt('ALTSYSTEM_VERMERK_UNLESBAR', 'Der Vermerk „Teilweise im Altsystem erbracht“ steht zweimal mit verschiedenen Angaben in den Hinweisen. Bitte einen davon löschen.');
  const uebernommen = [...text.matchAll(suche(SATZ_UEBERNOMMEN, 'g'))].map((m) => glatt(m[0]));
  const block = suche(IMPORT_VERMERK.source, '');
  if (erbracht.length === 1 && uebernommen.length === 1 && block.test(text)) return text.replace(block, (m) => glatt(m));
  const altErbracht = new RegExp(SATZ_ERBRACHT).exec(alt)?.[0] || '';
  const rest = text.replace(suche(SATZ_UEBERNOMMEN, 'g'), '\0').replace(suche(SATZ_ERBRACHT, 'g'), '\0').split('\0').map((t) => t.trim());
  return [uebernommen[0] || glatt(altUebernommen), erbracht[0] || altErbracht, ...rest].filter(Boolean).join(' ');
}
