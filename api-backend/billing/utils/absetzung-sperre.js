// SK0 (23.12.2026): Notbremse gegen doppelte Nachforderung.
//
// Bis dahin forderte jede erneute Einreichung einer abgesetzten Verordnung alle Termine neu, auch wenn die Kasse nur
// einen Teil abgesetzt hatte (26,67 € abgesetzt, 70,01 € gefordert). Solange einzelne Positionen nicht auswählbar sind,
// geht nur weiter, was VOLL abgesetzt ist. Fachlich: gkv-302 (Anlage 1 TP5 V21 Kap. 7.4.3, neu gefordert werden nur
// „die nicht zuvor vergütete(n) Position(en)").
//
// ⚠️ Allein der Betrag entscheidet. Status, Fehlertext und Fehlercode sagen es nicht: die ZAA-Rückmeldung trägt keine
//    Beträge und setzt immer „abgesetzt". `absetzung_eur` ist NOT NULL DEFAULT 0, 0 heißt also „unbekannt".

import { inBloecken } from '../../lib/praxis-nutzung.js';

/** `hinweis` = Text ohne Belegnummer, `abrechnungId` = wo der Fall geklärt wird.
 * @typedef {{ status: 409 | 422 | 428 | 500, code: string, error: string, hinweis?: string, zeilenId?: string, abrechnungId?: string, belegnummer?: string,
 *   bestaetigungErforderlich?: true }} Sperre */

/** Die zwei Ausnahmen, in denen statt der Korrektur (VKZ 04) neu eingereicht wird (VKZ 01), Umsetzungsempfehlungen Nr. 21/22. */
export const VKZ01_GRUENDE = Object.freeze({
  urbelege_fehlten: 'Urbelege fehlten (Nr. 21)',
  datei_abgewiesen: 'Datei abgewiesen (Nr. 22)',
});

/** @param {unknown} grund @returns {string | null} Klartext des Grundes, null = keiner der beiden */
export const vkz01Grund = (grund) =>
  Object.hasOwn(VKZ01_GRUENDE, String(grund)) ? VKZ01_GRUENDE[/** @type {keyof typeof VKZ01_GRUENDE} */ (String(grund))] : null;

export const VKZ01_GRUND_FEHLT = Object.freeze({
  code: 'VKZ01_GRUND_FEHLT',
  error: 'Bitte den Grund auswählen: Urbelege fehlten (Nr. 21) oder Datei abgewiesen (Nr. 22). '
    + 'In allen anderen Fällen ist eine Korrekturrechnung (VKZ 04) nötig.',
});

/**
 * Eurobetrag → Cent. Nicht lesbar, negativ oder mit mehr als zwei Nachkommastellen → null (nie runden, nie raten).
 * @param {unknown} wert
 * @returns {number | null}
 */
export function centAus(wert) {
  if (typeof wert !== 'number' && (typeof wert !== 'string' || !/^\s*\d+(\.\d+)?\s*$/.test(wert))) return null;
  const n = Number(wert) * 100;
  const cent = Math.round(n);
  return Number.isFinite(n) && n >= 0 && Math.abs(n - cent) < 1e-6 ? cent : null;
}

/** @param {any} zeile So kennt die Praxis den Beleg: Nummer, sonst Name. Nie die interne Id. */
const belegName = (zeile) => zeile.belegnummer ? `Beleg ${zeile.belegnummer}` : `Beleg ohne Nummer${zeile.patient_name ? ` (${zeile.patient_name})` : ''}`;

/**
 * Ist die GANZE Zeile abgesetzt? Nur dann darf sie noch einmal als Ganzes zur Kasse.
 * @param {{ id?: string, belegnummer?: string | null, netto_eur?: unknown, absetzung_eur?: unknown }} zeile Zeile aus `abrechnung_zeile`
 * @returns {Sperre | null} null = voll abgesetzt
 */
export function pruefeVolleAbsetzung(zeile) {
  const abgesetzt = centAus(zeile.absetzung_eur);
  const netto = centAus(zeile.netto_eur);
  /** @param {string} code @param {string} text @returns {Sperre} */
  const sperre = (code, text) => ({ status: 422, code, error: `${belegName(zeile)}: ${text}`, hinweis: text, zeilenId: zeile.id });
  if (netto === 0) {
    return sperre('KEIN_KASSENANTEIL', 'Der Kassenanteil dieses Belegs ist 0 €. Es gibt keinen Betrag, den die Kasse nachzahlen könnte. '
      + 'Bitte klären Sie mit der Kasse, was sie abgesetzt hat.');
  }
  if (!abgesetzt || !netto) {
    return sperre('ABSETZUNG_BETRAG_FEHLT', 'Absetzungsbetrag fehlt. Ohne Betrag könnte Praxura Termine doppelt fordern. '
      + 'Tragen Sie den Betrag aus dem Absetzungsschreiben ein. Wurde nichts bezahlt, ist es der volle Kassenanteil dieses Belegs. '
      + 'Kennen Sie den Betrag nicht, fragen Sie bei der Kasse nach.');
  }
  if (abgesetzt < netto) {
    return sperre('TEILABSETZUNG_NICHT_UNTERSTUETZT', 'Nur ein Teil wurde abgesetzt. Praxura kann einzelne Termine noch nicht neu einreichen. '
      + 'Eine volle Rechnung würde bereits bezahlte Termine doppelt fordern. Lassen Sie sich von der Kasse Termin, Position und Grund nennen '
      + 'und klären Sie, wie Sie die Korrektur einreichen können. Achten Sie auf die Frist im Schreiben, oft 3 Monate.');
  }
  if (abgesetzt > netto) {
    return sperre('ABSETZUNG_BETRAG_ZU_HOCH', 'Der Absetzungsbetrag ist höher als der Kassenanteil dieses Belegs. '
      + 'Bitte den Betrag mit dem Absetzungsschreiben vergleichen und berichtigen.');
  }
  return null;
}

/** Zustände von `abrechnung_zeile`, in denen die Kasse etwas abgesetzt hat und noch nichts nachgereicht ist. */
export const ABGESETZTE_ZEILEN = Object.freeze(['abgesetzt', 'teilabgesetzt']);

/**
 * Alle Belege zu diesen Verordnungen, mandantengefiltert, seitenweise und in Blöcken (nie eine Teilmenge, sonst Fehler).
 * Ohne Zuzahlungsforderungen (VKZ 03) und verworfene Entwürfe: beide haben die Leistung nicht noch einmal gefordert.
 * @param {any} db @param {string} ownerId @param {string[]} ids @returns {Promise<Map<string, any[]>>}
 */
async function ladeBelege(db, ownerId, ids) {
  const zeilen = await inBloecken(ids, (teil, von, bis) => db.from('abrechnung_zeile')
    .select('id, prescription_id, abrechnung_id, belegnummer, patient_name, netto_eur, absetzung_eur, status, '
      + 'abrechnung:abrechnung_id (rechnungsnummer, created_at, status, verarbeitungskennzeichen, betriebsart)')
    .eq('owner_id', ownerId).in('prescription_id', teil).order('id').range(von, bis));
  const je = new Map();
  for (const z of zeilen) {
    if (z.abrechnung?.verarbeitungskennzeichen === '03' || z.abrechnung?.status === 'verworfen') continue;
    je.set(z.prescription_id, [...(je.get(z.prescription_id) || []), z]);
  }
  return je;
}

/** @param {any} e @returns {Sperre} */
const nichtLesbar = (e) => ({ status: 500, code: 'ABSETZUNG_NICHT_LESBAR', error: `Absetzungen konnten nicht geprüft werden: ${e?.message || e}` });

/** Wann ging der Beleg hinaus? Übernommene Belege tragen alle dasselbe created_at, deshalb zählt das Datum der Abrechnung. @param {any} z */
const eingereichtAm = (z) => Date.parse(z.abrechnung?.created_at || '');

/** Testdateien fordern nichts. @param {any} z */
const ausTestdatei = (z) => z.abrechnung?.betriebsart === 'test';

/**
 * Eine Nachforderung (VKZ 02) fordert etwas anderes als die erste Rechnung: Ihre Absetzung sperrt deren Korrektur nicht und
 * gilt nicht als deren Absetzung. Offen bei der Kasse sperrt sie jede neue Erstrechnung wie jeder andere Beleg.
 * @param {any} z
 */
export const istNachforderung = (z) => z.abrechnung?.verarbeitungskennzeichen === '02';

export const NACHFORDERUNG_ABGESETZT = Object.freeze({
  code: 'NACHFORDERUNG_ABGESETZT',
  error: 'Die Kasse hat eine Nachforderung (VKZ 02) abgesetzt. Eine Korrektur dazu erstellt Praxura noch nicht. Bitte mit der Kasse klären. '
    + 'Widerspruch: 9 Monate ab Bekanntgabe, in Textform.',
});

/** Gibt es zu einer dieser Verordnungen eine Nachforderung? Lesefehler werfen.
 * @param {any} db @param {string} ownerId @param {string[]} rxIds @returns {Promise<Set<string>>} */
export async function nachgeforderteVerordnungen(db, ownerId, rxIds) {
  const je = await ladeBelege(db, ownerId, rxIds);
  return new Set(rxIds.filter(id => (je.get(id) || []).some(z => istNachforderung(z) && !ausTestdatei(z))));
}

/** Wartet die Verordnung auf ihre Erstrechnung? @param {any} rx */
const wartet = (rx) => !rx.abrechnung_status || rx.abrechnung_status === 'bereit';

/**
 * Ein anderer Beleg derselben Verordnung ist bezahlt oder noch bei der Kasse. Der Weg heraus steht nur da, wo es ihn gibt: Beide
 * Wege, ihn als abgesetzt einzutragen, erreichen allein den Beleg, auf den die Verordnung zeigt. Der Statusdialog der Podologie
 * kennt „Absetzung" außerdem nicht aus „bereit" oder „In Behandlung".
 * @param {any} rx @param {any} offen @returns {Sperre}
 */
function nochOffen(rx, offen) {
  const rechnung = offen.abrechnung?.rechnungsnummer;
  const text = `Zu dieser Verordnung gibt es schon ${offen.belegnummer ? 'den ' : 'einen '}${belegName(offen)}${rechnung ? ` in der Abrechnung ${rechnung}` : ''}. `
    + (offen.abrechnung?.status === 'paid' ? 'Die Abrechnung ist als bezahlt eingetragen. ' : offen.status === 'akzeptiert' ? 'Die Kasse hat ihn angenommen. '
      : 'Er ist eingereicht und nicht als abgesetzt eingetragen, gilt also als noch bei der Kasse. ')
    + 'Eine zweite Forderung wäre doppelt. Hat die Kasse diesen Beleg abgesetzt, '
    + (rx.abrechnung_id !== offen.abrechnung_id || (rx.therapie_bereich === 'podo' && wartet(rx)) ? 'lässt sich das hier nicht mehr eintragen. Bitte den Support informieren.'
      : rx.therapie_bereich === 'podo' ? 'zuerst an der Verordnung über „Status" die „Absetzung" mit Betrag eintragen.'
        : 'zuerst dort ihre Rückmeldung über „ZAA hochladen" einlesen und danach den Betrag eintragen.');
  return { status: 409, code: 'BELEG_SCHON_NEU_EINGEREICHT', error: text, hinweis: text, zeilenId: offen.id };
}

/**
 * Ist dieselbe Verordnung schon anders gefordert? Dann wäre jede weitere Einreichung aus diesem Beleg dieselbe Forderung ein
 * zweites Mal. Ein anderer Beleg, der bezahlt oder noch bei der Kasse ist, sperrt immer, auch ein älterer.
 *
 * Nur abgesetzte Belege werden verglichen: Der jüngste zählt, bei gleichem oder fehlendem Datum der, auf den die Verordnung
 * zeigt. Gilt auch für Altfälle, deren alte Zeile noch „abgesetzt" zeigt. Testdateien fordern nichts, und für einen
 * „nachgereichten" Beleg ging schon ein anderer hinaus.
 * @param {any} rx Verordnung mit `abrechnung_id` @param {any} zeile der Beleg, aus dem neu eingereicht werden soll @param {any[]} belege alle Belege der Verordnung
 * @returns {Sperre | null}
 */
function schonNeuEingereicht(rx, zeile, belege, korrektur = false) {
  const andere = belege.filter(z => z.abrechnung_id !== zeile.abrechnung_id && !ausTestdatei(z) && z.status !== 'nachgereicht'
    && !(korrektur && istNachforderung(z)));
  const offen = andere.find(z => !ABGESETZTE_ZEILEN.includes(z.status));
  if (offen) return nochOffen(rx, offen);
  const am = eingereichtAm(belege.find(b => b.id === zeile.id) || zeile);
  const neuer = andere.find(z => !(eingereichtAm(z) < am) && (eingereichtAm(z) > am || rx.abrechnung_id !== zeile.abrechnung_id));
  // Zeigt die Verordnung auf einen dieser Belege, ist er oben schon verglichen. Sonst fehlt der Beleg dort oder ist erledigt: sperren.
  const woanders = rx.abrechnung_id && rx.abrechnung_id !== zeile.abrechnung_id
    && !belege.some(z => z.abrechnung_id === rx.abrechnung_id && z.status !== 'nachgereicht');
  if (!neuer && !woanders && zeile.status !== 'nachgereicht') return null;
  const text = 'Diese Verordnung steht bereits in einer neueren Abrechnung. Eine Korrektur gehört an den Beleg dort.';
  return { status: 409, code: 'BELEG_SCHON_NEU_EINGEREICHT', error: `${belegName(zeile)}: ${text}`, hinweis: text, zeilenId: neuer?.id ?? zeile.id };
}

/** Die übrigen Belege der Verordnung, die noch „abgesetzt" zeigen. @param {any[]} belege @param {any} zeile */
const andereAbgesetzte = (belege, zeile) => belege.filter(z => z.id !== zeile.id && !ausTestdatei(z) && !istNachforderung(z) && ABGESETZTE_ZEILEN.includes(z.status));

/** Ein erledigter Beleg, von dem die Kasse nur einen Teil abgesetzt hatte: Der Rest ist bezahlt (SK1). @param {any[]} belege */
export const teilBezahlt = (belege) => belege.find(z => z.status === 'nachgereicht' && !ausTestdatei(z) && !istNachforderung(z)
  && (centAus(z.absetzung_eur) || 0) > 0 && (centAus(z.absetzung_eur) || 0) < (centAus(z.netto_eur) || 0));

/** Nach einer Teilkorrektur fordert jede ganze Einreichung bezahlte Termine doppelt. @param {any[]} belege @param {any} zeile @returns {Sperre | null} */
function teilWegSperre(belege, zeile) {
  if (!teilBezahlt(belege)) return null;
  const text = 'Die Kasse hat einen Teil dieser Verordnung schon bezahlt. Eine neue Erstrechnung würde diese Termine doppelt fordern. '
    + 'Offene Beträge gehen nur als Korrekturrechnung an der Abrechnung mit dem abgesetzten Beleg zurück.';
  return { status: 409, code: 'TEILWEISE_BEZAHLT', error: `${belegName(zeile)}: ${text}`, hinweis: text, zeilenId: zeile.id };
}

/** Verordnungen, bei denen die Korrektur die Positionen aus der Originaldatei nehmen muss. Lesefehler werfen.
 * @param {any} db @param {string} ownerId @param {string[]} rxIds @returns {Promise<Set<string>>} */
export async function teilBezahlteVerordnungen(db, ownerId, rxIds) {
  const je = await ladeBelege(db, ownerId, rxIds);
  return new Set(rxIds.filter(id => teilBezahlt(je.get(id) || [])));
}

/**
 * Dieselbe Prüfung für die Wege, die von einem bestimmten Beleg ausgehen (Korrektur, VKZ 01, „in Behandlung"). Hat die Kasse auf
 * einen anderen abgesetzten Beleg schon einen Teil bezahlt, sperrt das genauso.
 * @param {any} db @param {{ ownerId: string, paare: Array<{ rx: any, zeile: any }>, korrektur?: boolean }} p @returns {Promise<Sperre | null>}
 */
export async function sperreSchonNeuEingereicht(db, { ownerId, paare, korrektur = false }) {
  try {
    const belege = await ladeBelege(db, ownerId, paare.map(p => p.rx.id));
    for (const { rx, zeile } of paare) {
      const alle = belege.get(rx.id) || [];
      const sperre = schonNeuEingereicht(rx, zeile, alle, korrektur) || (!korrektur && teilWegSperre(alle, zeile)) || andereAbgesetzte(alle, zeile).map(pruefeVolleAbsetzung).find(Boolean);
      if (sperre) return sperre;
    }
    return null;
  } catch (e) { return nichtLesbar(e); }
}

/**
 * Bevor eine Verordnung von ihrer Abrechnung gelöst wird: Was sonst noch „abgesetzt" zeigt, ist durch `zeile` überholt und wird
 * „nachgereicht". Ohne den Zeiger ließe sich bei gleichem Datum nicht mehr sagen, welcher Beleg der letzte ist.
 * Erst nach `sperreSchonNeuEingereicht` aufrufen: Sie hält teilweise bezahlte Belege auf, die hier nicht abgehakt werden dürfen.
 * @param {any} db @param {{ ownerId: string, rx: any, zeile: any }} p @returns {Promise<Sperre | null>} null = erledigt
 */
export async function erledigeAeltereBelege(db, { ownerId, rx, zeile }) {
  try {
    const offen = andereAbgesetzte((await ladeBelege(db, ownerId, [rx.id])).get(rx.id) || [], zeile);
    if (!(await markiereNachgereicht(db, ownerId, offen.map(z => z.id))).length) return null;
    return { status: 500, code: 'ALTER_BELEG_NICHT_MARKIERT', error: 'Ein älterer Beleg dieser Verordnung ließ sich nicht abschließen. Es wurde nichts eingereicht. Bitte erneut versuchen.' };
  } catch (e) { return nichtLesbar(e); }
}

/**
 * Voll abgesetzt, aber noch auf „abgesetzt": Der Regelfall ist die Korrekturrechnung (VKZ 04). Eine neue Erstrechnung (VKZ 01)
 * braucht einen der zwei Gründe, und den fragt erst das Vorbereiten ab (Podologie: Statusdialog, sonst: Knopf am Beleg). Danach
 * steht die Verordnung auf „bereit" oder leer. gkv-302, 23.12.2026: Umsetzungsempfehlungen Nr. 3, 21 und 22.
 * @param {any} rx @param {any} zeile @returns {Sperre | null}
 */
function vkz01OhneGrund(rx, zeile) {
  if (!['rejected', 'teilabsetzung'].includes(rx.abrechnung_status || '')) return null;
  const podo = rx.therapie_bereich === 'podo';
  const text = (podo && rx.abrechnung_status === 'teilabsetzung'
    ? 'Der Status steht auf „Teilabsetzung", laut Betrag hat die Kasse aber nichts bezahlt. Bitte zuerst an der Verordnung den Status auf „Absetzung" berichtigen. Danach gilt: ' : '')
    + 'Eine abgesetzte Verordnung geht als Korrekturrechnung zurück, die erstellen Sie an der Abrechnung mit dem abgesetzten Beleg. '
    + 'Nur wenn die Urbelege fehlten oder die Kasse die Datei abgewiesen hat, reichen Sie neu ein: '
    + (podo ? 'An der Verordnung über „Status" auf „In Behandlung" setzen und den Grund wählen (Urbelege fehlten oder Datei abgewiesen).'
      : 'An der Abrechnung beim Beleg den Grund wählen (Urbelege fehlten oder Datei abgewiesen) und auf „Als VKZ 01 vorbereiten" klicken.');
  return { status: 422, code: VKZ01_GRUND_FEHLT.code, error: `${belegName(zeile)}: ${text}`, hinweis: text, zeilenId: zeile.id };
}

/**
 * Bis 23.12.2026 trug der Podologie-Statusdialog ohne Betrag still den vollen Kassenanteil in den Beleg ein. Erkennbar daran,
 * dass der Betrag an der Verordnung fehlt oder abweicht. Vor jeder erneuten Einreichung einmal bestätigen lassen.
 * @param {Array<{ rx: any, zeile: any }>} paare @param {unknown} bestaetigt `betragBestaetigt` aus der Anfrage @returns {Sperre | null}
 */
export function rueckfrageGeratenerBetrag(paare, bestaetigt) {
  if (bestaetigt === true) return null;
  const ungeprueft = paare.filter(({ rx, zeile }) => rx.therapie_bereich === 'podo' && centAus(rx.absetzung_betrag) !== centAus(zeile.absetzung_eur));
  const teil = (/** @type {any} */ z) => (centAus(z.absetzung_eur) || 0) < (centAus(z.netto_eur) || 0);
  const frage = (/** @type {{ zeile: any }} */ { zeile }) => (teil(zeile)
    ? `${belegName(zeile)}: Eingetragen sind ${Number(zeile.absetzung_eur).toFixed(2).replace('.', ',')} € Absetzung. Entspricht das dem Schreiben der Kasse?`
    : `${belegName(zeile)}: Laut Eintrag hat die Kasse den ganzen Kassenanteil abgesetzt, also nichts bezahlt. Stimmt das mit dem Absetzungsschreiben überein?`);
  return ungeprueft.length ? {
    status: 428, code: 'ABSETZUNG_BETRAG_BESTAETIGEN', bestaetigungErforderlich: true,
    error: `Bitte den Absetzungsbetrag prüfen. ${ungeprueft.map(frage).join(' ')}`,
  } : null;
}

/**
 * Letzte Sperre in den beiden Erstrechnungswegen: Hat die Kasse von einer dieser Verordnungen schon etwas bezahlt oder liegt
 * sie schon neu bei der Kasse, darf sie nicht noch einmal ganz hinaus, egal auf welchem Weg ihr Status wieder „bereit" wurde
 * (auch vor dem 23.12.2026). Und aus „abgesetzt" heraus geht sie nie ohne Grund als neue Erstrechnung (`vkz01OhneGrund`). Vor jedem Schreiben und jeder Nummernvergabe aufrufen. Lesefehler sperren.
 * `sperren` nennt jede gesperrte Verordnung (für die Auswahlliste), `sperre` die erste. `paare` sind die freien Verordnungen
 * mit ihrem neuesten abgesetzten Beleg, `alteBelege` alle, die nach dem Einreichen „nachgereicht" sind.
 * @param {any} db
 * @param {{ ownerId: string, verordnungen: any[] }} p
 * @returns {Promise<{ sperre: Sperre | null, sperren: Record<string, Sperre>, paare: Array<{ rx: any, zeile: any }>, alteBelege: string[] }>}
 */
export async function pruefeErneuteEinreichung(db, { ownerId, verordnungen }) {
  /** @type {Record<string, Sperre>} */ const sperren = {};
  /** @type {Array<{ rx: any, zeile: any }>} */ const paare = [];
  /** @type {string[]} */ const alteBelege = [];
  let je;
  try { je = await ladeBelege(db, ownerId, verordnungen.map(v => v.id)); }
  catch (e) { return { sperre: nichtLesbar(e), sperren, paare, alteBelege }; }
  for (const rx of verordnungen) {
    const belege = je.get(rx.id) || [];
    const alle = belege.filter(z => ABGESETZTE_ZEILEN.includes(z.status) && !istNachforderung(z)), echte = alle.filter(z => !ausTestdatei(z));
    // Zeilen aus Testdateien sind keine Absetzung. Nur wenn die Verordnung selbst ihretwegen auf „abgesetzt" steht, zählen sie:
    // Dann führt derselbe Weg hinaus wie sonst (Statusdialog oder „Als VKZ 01 vorbereiten").
    const stehtAbgesetzt = ['rejected', 'teilabsetzung'].includes(rx.abrechnung_status || '');
    const abgesetzt = (echte.length || !stehtAbgesetzt ? echte : alle)
      .sort((a, b) => (eingereichtAm(b) || Infinity) - (eingereichtAm(a) || Infinity)
        || Number(b.abrechnung_id === rx.abrechnung_id) - Number(a.abrechnung_id === rx.abrechnung_id));
    const zeile = abgesetzt[0];
    if (!zeile) {
      if (stehtAbgesetzt) sperren[rx.id] = absetzungOhneBeleg(rx);
      // Nichts abgesetzt, und die Verordnung wartet trotzdem: Ein bezahlter oder laufender Beleg sperrt. Ausnahme Podologie ohne
      // Zeiger: Bis 26.11.2026 (2b9d82fa) ließ „Absetzung" den alten Beleg auf „eingereicht", erst „In Behandlung" löste den Zeiger.
      const altfall = rx.therapie_bereich === 'podo' && !rx.abrechnung_id;
      const offen = wartet(rx) && belege.find(z => !ausTestdatei(z) && z.status !== 'nachgereicht'
        && (!altfall || z.status === 'akzeptiert' || z.abrechnung?.status === 'paid'));
      if (offen) sperren[rx.id] = { ...nochOffen(rx, offen), abrechnungId: offen.abrechnung_id, belegnummer: offen.belegnummer };
      continue;
    }
    const sperre = schonNeuEingereicht(rx, zeile, belege) || teilWegSperre(belege, zeile) || abgesetzt.map(pruefeVolleAbsetzung).find(Boolean) || vkz01OhneGrund(rx, zeile);
    if (sperre) {
      const beleg = belege.find(z => z.id === sperre.zeilenId) || zeile;
      sperren[rx.id] = { ...sperre, abrechnungId: beleg.abrechnung_id, belegnummer: beleg.belegnummer };
    } else {
      paare.push({ rx, zeile });
      alteBelege.push(...abgesetzt.map(z => z.id));
    }
  }
  return { sperre: Object.values(sperren)[0] || null, sperren, paare, alteBelege };
}

/**
 * Nach der Veröffentlichung der neuen Datei: die alten Belege sind erledigt. Scheitert das, gilt die Datei trotzdem; die
 * Verordnung bleibt über ihren neueren Beleg gesperrt.
 * @param {any} db @param {string} ownerId @param {string[]} ids @returns {Promise<Array<{ code: string, text: string }>>} Warnungen für die Antwort
 */
export async function markiereNachgereicht(db, ownerId, ids) {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await db.from('abrechnung_zeile').update({ status: 'nachgereicht' })
      .in('id', ids.slice(i, i + 100)).eq('owner_id', ownerId).in('status', [...ABGESETZTE_ZEILEN]);
    if (error) {
      console.error('[absetzung] alte Belege nicht als nachgereicht markiert:', error.code || error.message);
      return [{ code: 'ALTER_BELEG_NICHT_MARKIERT', text: 'Die neue Datei ist erstellt. Der alte Beleg zeigt aber noch „abgesetzt". Bitte nicht noch einmal einreichen.' }];
    }
  }
  return [];
}

/** @param {any} rx @returns {Sperre} */
export function absetzungOhneBeleg(rx) {
  const name = rx.patient_name || [rx.leads?.first_name, rx.leads?.last_name].filter(Boolean).join(' ');
  const datum = String(rx.ausstellungsdatum || '').slice(0, 10).split('-').reverse().join('.');
  const text = 'Der eingereichte Beleg zu dieser Absetzung wurde nicht gefunden. '
    + 'Ohne ihn lässt sich nicht prüfen, ob die Kasse schon einen Teil bezahlt hat. Bitte den Support informieren.';
  return { status: 422, code: 'ABSETZUNG_BETRAG_FEHLT', hinweis: text,
    error: `Verordnung${name ? ` von ${name}` : ''}${datum ? ` vom ${datum}` : ''}${rx.belegnummer ? `, Beleg ${rx.belegnummer}` : ''}: ${text}` };
}
