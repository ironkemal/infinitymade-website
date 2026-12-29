/**
 * verordnung-an-backend.js — die Maske spricht mit dem Speicherweg.
 *
 * Das Gegenstueck zu `module/verordnung-aus-ocr.js`: die eine Datei bringt das
 * Gelesene in die Maske, diese bringt das Eingetippte zum Server.
 *
 * Warum ueberhaupt zum Server
 * ───────────────────────────
 * Bis zum 06.09.2026 schrieb die Maske selbst — aus dem Browser, direkt in
 * `prescriptions`, geschuetzt durch die Zeilensicherheit. Der Scan dagegen
 * ging ueber `POST /api/rezept/confirm`. Zwei Wege in dieselbe Tabelle heisst
 * zwei Regelwerke: nur einer von beiden legte einen unbekannten Patienten an,
 * nur einer haengte das Foto an die Verordnung, nur einer merkte sich, dass
 * jemand ueber Warnungen hinweg gespeichert hat.
 *
 * Beschlossen am 06.09.2026: der Server gewinnt. Damit laeuft die getippte
 * Verordnung durch dieselbe Pruefung wie die fotografierte.
 * (`onprem` O-44 — kein neuer Baustein im Kundenkasten, Express liegt dort
 * ohnehin; `guvenlik` — geht durch, sofern der Server `owner_id` nur aus dem
 * Token nimmt und eine mitgeschickte `patient_id` gegenprueft.)
 *
 * Was hier NICHT passiert
 * ───────────────────────
 * Kein Netz, kein DOM, keine Entscheidung. Die Datei formt um — deshalb steht
 * ein Test daneben und keine Browserprobe.
 */

import { alsIsoDatum } from './verordnung-aus-ocr.js?v=20261228m3';

const text = (w) => {
  const t = String(w ?? '').trim();
  return t || null;
};

/**
 * „53721 Siegburg" zurueck in Postleitzahl und Ort.
 *
 * Die Maske fuehrt beides in EINEM Feld (`rzPatOrt`), die Patientenakte in
 * zwei Spalten. Ohne diese Trennung landete der ganze Text als Ort in der
 * Akte — und das Fahrtenbuch rechnet mit der Postleitzahl.
 *
 * Ohne fuehrende Ziffernfolge gilt alles als Ort: lieber ein Ort ohne PLZ als
 * eine erfundene PLZ.
 */
export function trennePlzOrt(roh) {
  const t = String(roh ?? '').trim();
  const m = t.match(/^(\d{5})\s+(.*)$/);
  return m ? { plz: m[1], city: text(m[2]) } : { plz: null, city: text(t) };
}

/**
 * Der gemeinsame Kern: `parsed` aus Nutzlast + Patientenkopf. ANLEGEN und
 * ÄNDERN brauchen denselben Block — auch ÄNDERN, weil der Server daraus
 * revalidiert und die Kostenträger-IK auflöst (`kostentraegerIkAufloesen()`,
 * `api-backend/lib/rezept-felder.js`), obwohl er `leads` dabei nie anfasst.
 *
 * @param {object} a
 * @param {object} a.nutzlast    Ausgabe von `nutzlastAusMaske()` — flach, in
 *                               den Spaltennamen von `prescriptions`
 * @param {Object<string,string>} a.patientFelder  die `rzPat*`-Werte der Maske
 * @returns {object} `{ patient, arzt, rezept }`
 */
function geparstAusMaske({ nutzlast, patientFelder }) {
  const n = nutzlast || {};
  const f = patientFelder || {};
  const { plz, city } = trennePlzOrt(f.rzPatOrt);

  const vorname = text(f.rzPatVorname);
  const nachname = text(f.rzPatName);

  return {
    patient: {
      first_name: vorname,
      last_name: nachname,
      name: [vorname, nachname].filter(Boolean).join(' ') || null,
      // ⚠ Im Kopf steht das Datum deutsch, die Akte fuehrt es ISO.
      geburtsdatum: alsIsoDatum(f.rzPatGeb) || null,
      versichertennummer: text(f.rzPatVersNr),
      versichertenstatus: text(f.rzPatStatus),
      krankenkasse: text(f.rzPatKasse),
      // Karten-IK (nicht Kostenträger-IK): der Server leitet den Kostenträger daraus ab.
      krankenkasse_ik: text(f.rzPatKasseIk) || n.krankenkasse_ik || null,
      street: text(f.rzPatStrasse),
      plz,
      city,
    },
    arzt: {
      name: text(f.rzArztName),
      ausstellungsdatum: n.ausstellungsdatum || null,
      lanr: n.doctor_lanr || null,
      bsnr: n.doctor_bsnr || null,
    },
    rezept: {
      icd10: n.icd10 || null,
      icd10_2: n.icd10_2 || null,
      diagnose_text: n.diagnose_freitext || null,
      diagnosegruppe: n.diagnosegruppe || null,
      therapiebereich: n.therapie_bereich || null,
      leitsymptomatik: n.leitsymptomatik ?? null,
      pat_leitsymptomatik: n.pat_leitsymptomatik ?? null,
      heilmittel: n.heilmittel || null,
      heilmittel_items: Array.isArray(n.heilmittel_items) && n.heilmittel_items.length > 0 ? n.heilmittel_items : null,
      vorrangig_einheiten: n.vorrangig_einheiten ?? null,
      heilmittel_feld_text: n.heilmittel_feld_text || null,
      heilmittel_position: n.heilmittel_position || null,
      anzahl_einheiten: n.anzahl_einheiten ?? null,
      ergaenzendes_heilmittel: n.ergaenzendes_heilmittel || null,
      anzahl_ergaenzend: n.ergaenzend_einheiten ?? null,
      ergaenzend_position: n.ergaenzend_position || null,
      hausbesuch_ort: n.hausbesuch_ort || null,
      doppelbehandlung: !!n.doppelbehandlung,
      frequenz: n.frequenz || null,
      behandlungsbeginn: n.behandlungsbeginn || null,
      is_dringend: !!n.is_dringend,
      hausbesuch: !!n.hausbesuch,
      is_blanko: !!n.is_blanko,
      is_lhb_bvb: !!n.is_lhb_bvb,
      zuzahlung_befreit: !!n.zuzahlung_befreit,
      zuzahlung_eur: n.zuzahlung_eur ?? null,
      bericht_angefordert: !!n.bericht_angefordert,
      bericht_status: n.bericht_status || 'offen',
      unterschrift_vorhanden: n.unterschrift_vorhanden ?? null,
      signature_confidence: n.signature_confidence || null,
      // Gegenstueck zu `ocrAlsVerordnung`: dort werden die Therapieziele zu
      // den Hinweisen, hier den Weg zurueck — der Server schreibt sie wieder
      // nach `hinweise` (api-backend/server.js:2493). Eine eigene Spalte gibt
      // es nicht, und zwei Regeln dafuer waeren der alte Fehler.
      therapieziele: n.hinweise || null,
      // Verordnungsart (PE-006 A): ohne Angabe bleibt der Schlüssel weg — der
      // Server nimmt beim Anlegen dann `kassen` und lässt beim Ändern die
      // Spalte unberührt.
      ...(n.rezeptart ? { rezeptart: n.rezeptart } : {}),
      // BG-Angaben (nur bei Art bg, sonst fehlt der Schlüssel; der Server leert sie bei Wechsel weg von BG).
      ...(n.bg ? { bg: n.bg } : {}),
      // Podologie: an der Verordnung, nicht an der Behandlung. Nur wenn die Maske
      // den Schlüssel kennt (ausserhalb der Podologie fehlt er) — ein `null`
      // würde auf dem Server sonst einen vorhandenen Wert löschen.
      ...('nagel' in n ? { nagel: n.nagel ?? null } : {}),
      wagner_grad: n.wagner_grad ?? null,
      ...('behandlungsanlass' in n ? { behandlungsanlass: n.behandlungsanlass ?? null } : {}),
      // Entlassmerkmal (Migration 0112): Paar nur, wenn die Maske es aktiv fuehrt; Fehlen = Spalten unberuehrt.
      ...('entlassmanagement' in n ? { entlassmanagement: n.entlassmanagement ?? null, entlassungsdatum: n.entlassungsdatum ?? null } : {}),
      // Wer verordnet hat: nur in der Ergotherapie geführt (module/rezept-entlass.js); Fehlen = Spalte unberührt.
      ...('verordner_art' in n ? { verordner_art: n.verordner_art ?? null } : {}),
    },
  };
}

/**
 * Der Rumpf fuer `POST /api/rezept/confirm` (ANLEGEN).
 *
 * @param {object} a
 * @param {object} a.nutzlast    Ausgabe von `nutzlastAusMaske()`
 * @param {Object<string,string>} a.patientFelder  die `rzPat*`-Werte der Maske
 * @param {boolean} [a.patientNeu]  die Maske hat „Neuer Patient" gemeldet
 * @param {?object} [a.scan]     `{ storage_path, ocr_confidence }` bei Scan
 * @param {boolean} [a.overridden]  ueber Warnungen hinweg gespeichert
 * @returns {object} Rumpf, wie ihn der Server erwartet
 */
export function verordnungFuerBackend({ nutzlast, patientFelder = {}, patientNeu = false,
                                        scan = null, overridden = false } = {}) {
  const n = nutzlast || {};
  return {
    storage_path: scan?.storage_path || null,
    // Hat die Maske einen Patienten, entscheidet sie — der Server prueft die
    // id nur noch gegen den eigenen Mandanten und sucht nicht selbst weiter.
    patient_id: n.patient_id || null,
    // Und sagt sie „neu", soll er auch nicht heimlich doch noch suchen.
    patient_neu: !!patientNeu,
    proceed_anyway: !!overridden,
    parsed: geparstAusMaske({ nutzlast: n, patientFelder }),
  };
}

/**
 * Der Rumpf fuer `PATCH /api/rezept/:id` (ÄNDERN, Ops #289).
 *
 * Bewusst KEIN `patient_neu` und KEIN `storage_path`: eine bestehende
 * Verordnung legt beim Ändern nie einen neuen Patienten an und haengt kein
 * neues Foto an — dafuer gibt es auf diesem Weg keine Verarbeitung, und das
 * Feld im Rumpf wuerde etwas versprechen, was der Server nicht einloest.
 * `patient_id` bleibt drin, aber mit anderer Bedeutung als beim Anlegen: der
 * Server prueft sie nur gegen den eigenen Mandanten (Requirement 3, siehe
 * `api-backend/server.js`, PATCH-Route) und ordnet damit hoechstens die
 * Verordnung um — `leads` aendert er nicht, das bleibt bei
 * `verordnungPatientenAbgleich()` (Ops #268).
 *
 * @param {object} a
 * @param {object} a.nutzlast    Ausgabe von `nutzlastAusMaske()`
 * @param {Object<string,string>} a.patientFelder  die `rzPat*`-Werte der Maske
 * @param {boolean} [a.overridden]  ueber Warnungen hinweg gespeichert
 * @param {string|null} [a.expectedUpdatedAt]  K-4 Optimistic Locking (`prescriptions.updated_at`)
 * @returns {object} Rumpf, wie ihn der Server erwartet
 */
export function verordnungFuerAendern({ nutzlast, patientFelder = {}, overridden = false, expectedUpdatedAt = null } = {}) {
  const n = nutzlast || {};
  const rumpf = {
    patient_id: n.patient_id || null,
    proceed_anyway: !!overridden,
    parsed: geparstAusMaske({ nutzlast: n, patientFelder }),
  };
  if (expectedUpdatedAt) rumpf.expected_updated_at = expectedUpdatedAt;
  return rumpf;
}
