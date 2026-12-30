/**
 * api-backend/lib/ergo-schiene.js — Regeln für temporäre Schienen in der Ergotherapie (Scheibe E7).
 *
 * Vertragliche Grundlagen:
 * - Anlage 2 zum Vertrag § 125 Abs. 1 SGB V (Stand 01.07.2026):
 *   - Abschnitt A S. 7, Z. 351–360: X4405 bis 400,00 €, X4406 ab 400,01 € (kein Festpreis)
 *   - Abschnitt B (2), Z. 438–461: KVA-Mindestinhalte, ±10 % Abweichung, enthaltene Nebenleistungen
 *   - Abschnitt B (4), Z. 479–481: keine Zuzahlung auf X4405 / X4406
 * - Anlage 1 (16.03.2026), Ziff. 6, Z. 1100–1206:
 *   - Nur ergänzend zu motorisch-funktioneller oder sensomotorisch-perzeptiver Behandlung
 *   - Kostenvoranschlagsgrenze gilt je Schiene (Z. 1200–1206)
 * - Vertrag § 125 Abs. 1 SGB V (16.03.2026):
 *   - § 8 Abs. 1, Z. 701–702: keine Zuzahlung auf Schiene
 *   - § 18 Abs. 5, Z. 1350–1354: Einreichungsfrist 9 Kalendermonate ab Ende des Abschlussmonats
 *   - § 18 Abs. 11, Z. 1411–1419: keine Teilabrechnung
 * - Anlage 2 § 125a SGB V (Stand 01.07.2026), Z. 288–310: 54445/54446 (Blankoverordnung)
 */

/** Kostenvoranschlagsgrenze je Schiene in ganzen Cent (400,00 €). */
export const ERGO_SCHIENE_KVA_GRENZE_CENT = 40000;

/** Höchstzahl Schienen je Verordnung (DB-CHECK 0196: jsonb_array_length <= 5). */
export const ERGO_SCHIENE_MAX = 5;

/** Höchstzahl je Blankoverordnung (Anlage 2 § 125a, Z. 293–295). */
export const ERGO_SCHIENE_MAX_BLANKO = 2;

/** Maximaler Einzelbetrag in Cent (DB-CHECK 0196: <= 1000000 = 10.000,00 €). */
export const ERGO_SCHIENE_MAX_BETRAG_CENT = 1000000;

/**
 * Einziger Schalter für die Abrechnung von 54406 / 54446 (Schiene nach Kostenvoranschlag ab 400,01 €).
 * Bleibt gesperrt, bis ein bestätigter Genehmigungsschlüssel (SKZ, TA3 § 8.1.17) vorliegt.
 * Kein Schlüssel B1/B2 raten.
 * @type {boolean}
 */
export const ERGO_SCHIENE_54406_ABRECHENBAR = false;

/** Hinweistext laut Anlage 2 B(2) Z. 456–461 (G-30). */
export const ERGO_SCHIENE_HINWEIS_G30 =
  'Erstellen eines Kostenvoranschlages, Indikations- und Funktionsüberprüfung, Beratungen und Kontrollen sind Bestandteil der Hauptleistung und nicht gesondert berechenbar.';

/** Alle Positionsnummern für temporäre Schienen (§ 125 und § 125a). */
export const ERGO_SCHIENE_CODES = new Set([
  '54405', '54406', '64405', '64406', '84405', '84406', 'X4405', 'X4406',
  '54445', '54446', 'X4445', 'X4446',
]);

/** Positionen für motorisch-funktionelle (MFB) und sensomotorisch-perzeptive Behandlung (SPB). */
const MFB_SPB_SUFFIXE = new Set([
  '4102', '4122', '4107', '4127', '4205', '4225', '4209', '4229', // MFB § 125
  '4103', '4123', '4108', '4128', '4206', '4226', '4210', '4230', // SPB § 125
  '4142', '4162', '4147', '4167', '4245', '4265', '4249', '4269', // MFB § 125a Blanko
]);

const KVA_STATUS_WERTE = new Set(['erstellt', 'eingereicht', 'genehmigt', 'abgelehnt']);
const SEITE_WERTE = new Set(['links', 'rechts', 'beide', '']);
const VORGANG_WERTE = new Set(['neu', 'korrektur']);
const RE_ISO_DATUM = /^\d{4}-\d{2}-\d{2}$/;

/** @param {unknown} code */
export function istSchienePosition(code) {
  return ERGO_SCHIENE_CODES.has(String(code ?? '').trim().toUpperCase());
}

/** @param {unknown} code */
function istMfbOderSpbCode(code) {
  const c = String(code ?? '').trim().toUpperCase();
  if (!/^[568X]\d{4}$/.test(c)) return false;
  return MFB_SPB_SUFFIXE.has(c.slice(1));
}

/**
 * Prüft, ob die Verordnung mindestens eine motorisch-funktionelle oder sensomotorisch-perzeptive
 * Behandlung enthält (Anlage 1 Ziff. 6, Z. 1102–1104 & Z. 1188–1194).
 * @param {any} rx
 */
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
  // Blanko SB1 erlaubt MFB + Schiene (§ 125a Anlage 1)
  if (rx?.is_blanko && /^SB1/i.test(String(rx?.diagnosegruppe || '').trim())) return true;
  return false;
}

/**
 * Arbeitsaufwand je angefangene 15 Minuten (Anlage 2 B(2) c, Z. 449).
 * 0 Min -> 0, 1..15 -> 1, 16..30 -> 2, 31 -> 3.
 * @param {unknown} minuten
 */
export function berechneKvaIntervalle(minuten) {
  const m = Number(minuten);
  if (!Number.isFinite(m) || m <= 0) return 0;
  return Math.ceil(m / 15);
}

/**
 * Prüft, ob der Endbetrag höchstens 10 % vom Kostenvoranschlag abweicht (Anlage 2 B(2), Z. 450–454).
 * Exakte Ganzzahl-Rechnung in Cent ohne Rundungsfehler.
 * @param {number} kvaBetragCent
 * @param {number} endBetragCent
 */
export function pruefeKvaAbweichung(kvaBetragCent, endBetragCent) {
  if (!Number.isInteger(kvaBetragCent) || kvaBetragCent <= 0 || !Number.isInteger(endBetragCent) || endBetragCent <= 0) {
    return { ok: false, message: 'Betrag oder Voranschlag-Betrag fehlt oder ist ungültig.' };
  }
  const diff = Math.abs(endBetragCent - kvaBetragCent);
  if (diff * 100 > kvaBetragCent * 10) {
    return {
      ok: false,
      code: 'SCHIENE_KVA_ABWEICHUNG_UEBER_10_PROZENT',
      message: 'Der Endbetrag weicht um mehr als 10 % vom Kostenvoranschlag ab. Bitte einen neuen Kostenvoranschlag erstellen.',
    };
  }
  return { ok: true };
}

/**
 * Gibt die Positionsnummer (54405/54406 bzw. Blanko 54445/54446) für eine Schiene zurück.
 * @param {{ betrag_cent?: number | null, kva?: { betrag_cent?: number | null } | null } | null | undefined} schiene
 * @param {boolean} [blanko=false]
 */
export function schienePositionFuer(schiene, blanko = false) {
  const betrag = Number.isInteger(schiene?.betrag_cent) ? Number(schiene?.betrag_cent) : null;
  const kvaBetrag = Number.isInteger(schiene?.kva?.betrag_cent) ? Number(schiene?.kva?.betrag_cent) : null;
  const ueberGrenze = (betrag != null && betrag > ERGO_SCHIENE_KVA_GRENZE_CENT)
    || (betrag == null && kvaBetrag != null && kvaBetrag > ERGO_SCHIENE_KVA_GRENZE_CENT);
  if (blanko) return ueberGrenze ? '54446' : '54445';
  return ueberGrenze ? '54406' : '54405';
}

/**
 * Einreichungsfrist: 9 Kalendermonate ab Ende des Abschlussmonats (Vertrag § 18 Abs. 5, Z. 1350–1354).
 * @param {string | null | undefined} abschlusstag ISO YYYY-MM-DD
 * @returns {string | null} TT.MM.JJJJ oder null
 */
export function einreichungsfristNachAbschluss(abschlusstag) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(abschlusstag || '').trim());
  if (!m) return null;
  const jahr = Number(m[1]);
  const monat = Number(m[2]); // 1..12
  const frist = new Date(Date.UTC(jahr, monat + 9, 0));
  const dd = String(frist.getUTCDate()).padStart(2, '0');
  const mm = String(frist.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(frist.getUTCFullYear());
  return `${dd}.${mm}.${yyyy}`;
}

/** @param {unknown} v @param {number} max */
const kurzText = (v, max = 200) => String(v ?? '').trim().slice(0, max);

/**
 * Validiert und bereinigt `prescriptions.schienen` vor dem Speichern.
 * Wichtig für DB-CHECK 0196: Wenn kein Betrag eingegeben ist, wird `betrag_cent` im Objekt WEGGELASSEN
 * (nicht `null`), da der JSONPath-CHECK `@.type() != "number"` sonst anschlägt.
 *
 * @param {unknown} schienen
 * @param {any} [rx]
 * @returns {{ ok: true, schienen: any[] | null } | { ok: false, status: number, code: string, error: string }}
 */
export function pruefeSchienenEingabe(schienen, rx = null) {
  if (schienen === null || schienen === undefined) return { ok: true, schienen: null };
  if (!Array.isArray(schienen)) {
    return { ok: false, status: 422, code: 'SCHIENEN_FORMAT', error: 'Ungültiges Format für Schienen: Liste erwartet.' };
  }
  if (schienen.length === 0) return { ok: true, schienen: null };
  if (schienen.length > ERGO_SCHIENE_MAX) {
    return { ok: false, status: 422, code: 'SCHIENEN_MAX', error: `Höchstens ${ERGO_SCHIENE_MAX} Schienen je Verordnung zulässig.` };
  }

  if (rx?.is_blanko && schienen.length > ERGO_SCHIENE_MAX_BLANKO) {
    return { ok: false, status: 422, code: 'SCHIENEN_MAX', error: `Je Blankoverordnung sind höchstens ${ERGO_SCHIENE_MAX_BLANKO} Schienen zulässig.` };
  }
  const bereich = String(rx?.therapie_bereich || rx?.therapiebereich || '').trim().toLowerCase();
  if (bereich && !['ergo', 'ergotherapie', 'ergotherapy'].includes(bereich)) {
    return { ok: false, status: 422, code: 'SCHIENEN_NUR_ERGO', error: 'Temporäre Schienen sind nur in der Ergotherapie zulässig.' };
  }
  if (rx && !hatMotorischOderSensomotorisch(rx)) {
    return {
      ok: false,
      status: 422,
      code: 'SCHIENE_OHNE_HAUPTLEISTUNG',
      error: 'Eine temporäre Schiene ist nur zusammen mit motorisch-funktioneller oder sensomotorisch-perzeptiver Behandlung zulässig.',
    };
  }

  const bereinigt = [];
  for (let i = 0; i < schienen.length; i++) {
    const roh = schienen[i];
    if (!roh || typeof roh !== 'object' || Array.isArray(roh)) {
      return { ok: false, status: 422, code: 'SCHIENE_UNGUELTIG', error: `Schiene ${i + 1} ist ungültig.` };
    }
    const seite = kurzText(roh.seite, 20).toLowerCase();
    if (!SEITE_WERTE.has(seite)) {
      return { ok: false, status: 422, code: 'SCHIENE_SEITE', error: `Schiene ${i + 1}: Ungültige Seite.` };
    }
    const vorgang = kurzText(roh.vorgang || 'neu', 20).toLowerCase();
    if (!VORGANG_WERTE.has(vorgang)) {
      return { ok: false, status: 422, code: 'SCHIENE_VORGANG', error: `Schiene ${i + 1}: Vorgang muss „neu“ oder „korrektur“ sein.` };
    }
    const abgegebenAm = kurzText(roh.abgegeben_am, 10);
    if (abgegebenAm && !RE_ISO_DATUM.test(abgegebenAm)) {
      return { ok: false, status: 422, code: 'SCHIENE_DATUM', error: `Schiene ${i + 1}: Ungültiges Abgabedatum.` };
    }
    let minuten = null;
    if (roh.minuten !== undefined && roh.minuten !== null && roh.minuten !== '') {
      const m = Number(roh.minuten);
      if (!Number.isInteger(m) || m < 0 || m > 2400) {
        return { ok: false, status: 422, code: 'SCHIENE_MINUTEN', error: `Schiene ${i + 1}: Arbeitszeit muss eine ganze Zahl in Minuten sein.` };
      }
      minuten = m;
    }

    /** @type {Record<string, any>} */
    const eintrag = {
      ...(roh.id ? { id: kurzText(roh.id, 60) } : {}),
      art: kurzText(roh.art, 80),
      koerperteil: kurzText(roh.koerperteil, 120),
      seite,
      material: kurzText(roh.material, 240),
      ...(minuten !== null ? { minuten } : {}),
      abgegeben_am: abgegebenAm,
      vorgang,
    };

    if (roh.betrag_cent !== undefined && roh.betrag_cent !== null && roh.betrag_cent !== '') {
      const c = Number(roh.betrag_cent);
      if (!Number.isInteger(c) || c < 1 || c > ERGO_SCHIENE_MAX_BETRAG_CENT) {
        return {
          ok: false,
          status: 422,
          code: 'SCHIENE_BETRAG_UNGUELTIG',
          error: `Schiene ${i + 1}: Betrag muss zwischen 0,01 € und 10.000,00 € liegen (oder leer bleiben, bis er feststeht).`,
        };
      }
      eintrag.betrag_cent = c;
    }

    if (roh.kva && typeof roh.kva === 'object' && !Array.isArray(roh.kva)) {
      const kvaStatus = kurzText(roh.kva.status || 'erstellt', 20).toLowerCase();
      if (!KVA_STATUS_WERTE.has(kvaStatus)) {
        return { ok: false, status: 422, code: 'SCHIENE_KVA_STATUS', error: `Schiene ${i + 1}: Ungültiger Kostenvoranschlag-Status.` };
      }
      /** @type {Record<string, any>} */
      const kva = {
        art_lokalisation: kurzText(roh.kva.art_lokalisation, 200),
        material: kurzText(roh.kva.material, 240),
        status: kvaStatus,
        erstellt_am: RE_ISO_DATUM.test(kurzText(roh.kva.erstellt_am, 10)) ? kurzText(roh.kva.erstellt_am, 10) : '',
        eingereicht_am: RE_ISO_DATUM.test(kurzText(roh.kva.eingereicht_am, 10)) ? kurzText(roh.kva.eingereicht_am, 10) : '',
        genehmigt_am: RE_ISO_DATUM.test(kurzText(roh.kva.genehmigt_am, 10)) ? kurzText(roh.kva.genehmigt_am, 10) : '',
        genehmigung_nummer: kurzText(roh.kva.genehmigung_nummer, 80),
        abgelehnt_am: RE_ISO_DATUM.test(kurzText(roh.kva.abgelehnt_am, 10)) ? kurzText(roh.kva.abgelehnt_am, 10) : '',
      };
      if (roh.kva.minuten !== undefined && roh.kva.minuten !== null && roh.kva.minuten !== '') {
        const km = Number(roh.kva.minuten);
        if (!Number.isInteger(km) || km < 0 || km > 2400) {
          return { ok: false, status: 422, code: 'SCHIENE_KVA_MINUTEN', error: `Schiene ${i + 1}: KVA-Arbeitszeit ungültig.` };
        }
        kva.minuten = km;
      }
      if (roh.kva.betrag_cent !== undefined && roh.kva.betrag_cent !== null && roh.kva.betrag_cent !== '') {
        const kc = Number(roh.kva.betrag_cent);
        if (!Number.isInteger(kc) || kc < 1 || kc > ERGO_SCHIENE_MAX_BETRAG_CENT) {
          return { ok: false, status: 422, code: 'SCHIENE_KVA_BETRAG', error: `Schiene ${i + 1}: KVA-Betrag ungültig.` };
        }
        kva.betrag_cent = kc;
      }
      eintrag.kva = kva;
    }

    bereinigt.push(eintrag);
  }

  if (JSON.stringify(bereinigt).length > 20000) {
    return { ok: false, status: 422, code: 'SCHIENEN_ZU_GROSS', error: 'Angaben zu den Schienen sind zu umfangreich.' };
  }
  return { ok: true, schienen: bereinigt };
}

/**
 * Prüft vor Vorprüfung, Kassendatei und Korrektur, ob die Schienen der Verordnung abrechenbar sind.
 * Eine 54406/54446-Schiene sperrt die GANZE Verordnung (keine Teilabrechnung, Vertrag § 18 Abs. 11).
 *
 * @param {any[] | null | undefined} schienen
 * Abgerechnet wird nur, was abgegeben ist, und nur ergänzend zu einem erbrachten Behandlungstermin (Anlage 1 Ziff. 6).
 *
 * @param {{ abschlusstag?: string | null, blanko?: boolean, schalter54406?: boolean, termine?: number | null, heute?: string | null }} [opts]
 *   termine: Zahl der erbrachten Termine, heute: JJJJ-MM-TT; ohne Angabe entfällt die jeweilige Prüfung
 * @returns {{ ok: true } | { ok: false, status: number, code: string, message: string }}
 */
export function pruefeSchienenAbrechnung(schienen, { abschlusstag = null, blanko = false, schalter54406 = ERGO_SCHIENE_54406_ABRECHENBAR, termine = null, heute = null } = {}) {
  if (!Array.isArray(schienen) || schienen.length === 0) return { ok: true };
  for (let i = 0; i < schienen.length; i++) {
    const sc = schienen[i];
    const pos = schienePositionFuer(sc, blanko);
    if (pos === '54406' || pos === '54446') {
      if (!schalter54406) {
        const frist = einreichungsfristNachAbschluss(abschlusstag || sc.abgegeben_am);
        return {
          ok: false,
          status: 422,
          code: 'ERGO_SCHIENE_54406_GESPERRT',
          message: `Für die genehmigte Schiene fehlt ein bestätigter Schlüssel. Bitte bei Kasse oder Annahmestelle schriftlich erfragen.${frist ? ` Einreichen bis ${frist}.` : ''}`,
        };
      }
      const kva = sc?.kva;
      if (!kva || kva.status !== 'genehmigt' || !kva.genehmigt_am || !kurzText(kva.genehmigung_nummer, 80)) {
        return {
          ok: false,
          status: 422,
          code: 'ERGO_SCHIENE_KVA_NICHT_GENEHMIGT',
          message: `Schiene ${i + 1} (${pos}): Ab 400,01 € ist ein genehmigter Kostenvoranschlag mit Datum und Genehmigungsnummer erforderlich.`,
        };
      }
      if (Number.isInteger(sc?.betrag_cent) && Number.isInteger(kva.betrag_cent)) {
        const abw = pruefeKvaAbweichung(kva.betrag_cent, sc.betrag_cent);
        if (!abw.ok) {
          return { ok: false, status: 422, code: abw.code || 'SCHIENE_KVA_ABWEICHUNG_UEBER_10_PROZENT', message: abw.message || 'Abweichung über 10 %.' };
        }
      }
    }
  }
  if (blanko && schienen.length > ERGO_SCHIENE_MAX_BLANKO) {
    return { ok: false, status: 422, code: 'SCHIENEN_MAX', message: `Je Blankoverordnung sind höchstens ${ERGO_SCHIENE_MAX_BLANKO} Schienen zulässig.` };
  }
  const halt = (/** @type {string} */ code, /** @type {string} */ message) => ({ ok: /** @type {false} */ (false), status: 422, code, message });
  for (let i = 0; i < schienen.length; i++) {
    const tag = String(schienen[i]?.abgegeben_am || '').slice(0, 10);
    if (!RE_ISO_DATUM.test(tag)) {
      return halt('ERGO_SCHIENE_NICHT_ABGEGEBEN', `Bei Schiene ${i + 1} fehlt das Abgabedatum. Bitte in der Verordnung eintragen oder die Schiene dort entfernen.`);
    }
    if (heute && tag > heute) {
      return halt('ERGO_SCHIENE_NICHT_ABGEGEBEN', `Das Abgabedatum von Schiene ${i + 1} liegt in der Zukunft. Abgerechnet werden kann erst nach der Abgabe.`);
    }
  }
  if (termine === 0) {
    return halt('ERGO_SCHIENE_OHNE_TERMIN', 'Eine Schiene kann nur zusammen mit einer erbrachten Behandlung abgerechnet werden. Auf dieser Verordnung ist noch kein Termin abgeschlossen.');
  }
  return { ok: true };
}

/** @param {any} err */
export function istFehlendeSchienenSpalte(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  return (code === '42703' || code === 'PGRST204') && /schienen/i.test(msg);
}

/** @param {any} err */
export function istFestschreibungSchienenFehler(err) {
  const msg = String(err?.message || '');
  return /Abgerechnete Verordnung ist festgeschrieben/i.test(msg);
}
