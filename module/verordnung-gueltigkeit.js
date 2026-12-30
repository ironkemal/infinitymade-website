/**
 * Fristen einer gespeicherten Verordnung, je Fachbereich: bis wann muss die Behandlung beginnen, und wie lange gilt
 * die Verordnung danach?
 *
 * Warum ein eigenes Modul: Akte, Überblick, Startseite, Verordnungsliste und Prüfung rechneten jede für sich ab dem
 * Ausstellungsdatum. In der Logopädie zählt bei einer Entlassverordnung aber der Entlasstag (7 Tage), und statt der
 * 90-Tage-Warnung gelten 7 oder 9 Monate ab Ausstellung (Vertrag nach § 125 Logopädie, § 7 (3) und (5)). Welcher Bereich
 * abweicht, steht allein in `bereichsRegeln()`; Physiotherapie und Podologie rechnen wie bisher.
 * Ergotherapie: Entlasstag wie Logopädie (§ 7 Abs. 4), keine 90 Tage, dafür Pausen und Folgeverordnung (ergo-gueltigkeit.js).
 */
import { behandlungsbeginnFrist, BEHANDLUNGSBEGINN_TAGE } from './heilmittel-fristen.js?v=20261230uf1';
import { bereichsRegeln, letzterGueltigerTag, lhbEintrag, zulaessigeMenge } from './katalog-regeln.js?v=20261230pp1';
import { BEREICHE, bereichSchluessel } from './verordnung-regeln.js?v=20261230pp1';
import { datumDe } from './datum.js?v=20261001a';
import { alsBerlinDatum } from './berlin-datum.js';
import { letzterTag, RECHNUNG_VORLAUF, rechnungsfrist, rechnungsfristSatz } from './rechnungsfrist.js?v=20261230pp1';
import { altsystemLetzterTag, altsystemSumme, erbrachteTermine, ergoSperre, gesamtMenge, istErgoVerordnung } from './sitzung-abgleich.js?v=20261230pp1';
import { ENTLASS_ENDE, entlassEnde, FOLGE_BEGINN, istKassenVerordnung, pausenHinweis, sperrSatz } from './ergo-gueltigkeit.js?v=20261230pp1';
import { istErgoBg, bgBeginnFrist, bgVerordnungHinweise } from './ergo-bg.js?v=20261229m5';

const DAY = 86400000;
/** Gleicher Wortlaut wie der Preflight vor der Kassendatei (api-backend/billing/dta/preflight.js, S:01010 Logopädie). */
export const PAUSE_GRUND_TEXT = 'Bitte den Grund (Ferien, Krankheit oder Therapie) in der Akte festhalten. '
  + 'Gab es keinen Grund, ist die Verordnung ungültig und es braucht eine neue.';
/** Entlassmanagement: Beginn bis 7, letzte Behandlung bis 12 Kalendertage nach Entlassung, der Entlasstag zählt nicht. */
const ENTLASS_TAGE = { beginn: 7, ende: 12 };

const plusTage = (/** @type {string} */ iso, /** @type {number} */ n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/**
 * Regeln des Fachbereichs einer Verordnung. Zuerst benutzt: ueberblick-listen.js (Pause nur als Warnung).
 * @param {Record<string, any> | null | undefined} rx
 */
export const regelnDerVerordnung = (rx) => bereichsRegeln(bereichSchluessel(rx?.therapie_bereich));

/** @param {Record<string, any> | null | undefined} rx */
const istErgo = (rx) => bereichSchluessel(rx?.therapie_bereich) === 'ergotherapie' || istErgoVerordnung(rx);

/** @param {Record<string, any>} rx @returns {string | null} Entlasstag, wenn er die Fristen dieser Verordnung bestimmt */
function entlasstag(rx) {
  const tag = String(rx.entlassungsdatum || '').slice(0, 10);
  return rx.entlassmanagement === true && (regelnDerVerordnung(rx).gueltigkeitAbAusstellung || istErgo(rx)) && !Number.isNaN(Date.parse(`${tag}T00:00:00Z`)) ? tag : null;
}

/**
 * Letzter Tag für den Behandlungsbeginn und die Länge der Frist.
 * Zuerst benutzt: ueberblick-listen.js `fristenAuswerten()`.
 * @param {Record<string, any>} rx  ausstellungsdatum, is_dringend, therapie_bereich, entlassmanagement, entlassungsdatum
 * @returns {{ frist: string | null, tage: number, nachEntlassung: boolean }}
 */
export function beginnFrist(rx) {
  if (istErgoBg(rx)) {
    const bg = bgBeginnFrist(rx);
    return { frist: bg?.frist ?? null, tage: bg?.tage ?? (rx.is_dringend ? 7 : 14), nachEntlassung: false };
  }
  // HeilM-RL § 16a Abs. 3 gilt für alle GKV-Heilmittelbereiche (7 Tage ab Entlassung; ohne gültiges Datum nie 28-Tage-Ersatz).
  if (rx.entlassmanagement === true) {
    return {
      frist: behandlungsbeginnFrist(rx.ausstellungsdatum, !!rx.is_dringend, rx),
      tage: ENTLASS_TAGE.beginn,
      nachEntlassung: true,
    };
  }
  const dringend = !!rx.is_dringend;
  return {
    frist: behandlungsbeginnFrist(rx.ausstellungsdatum, dringend),
    tage: dringend ? BEHANDLUNGSBEGINN_TAGE.dringend : BEHANDLUNGSBEGINN_TAGE.normal,
    nachEntlassung: false,
  };
}

/**
 * Letzter Tag, dessen Behandlung noch mit der Kasse abrechenbar ist. Gleiche Rechnung wie der Server
 * (api-backend/lib/mengendeckel.js). Zuerst benutzt: `fristHinweise()`.
 * @param {Record<string, any>} rx
 * @returns {string | null} null: der Bereich kennt keine Gültigkeit ab Ausstellung
 */
export function gueltigBis(rx) {
  const regeln = regelnDerVerordnung(rx);
  if (!regeln.gueltigkeitAbAusstellung) return null;
  const entlassen = entlasstag(rx);
  if (entlassen) return plusTage(entlassen, ENTLASS_TAGE.ende);
  const profil = /** @type {any} */ (BEREICHE)[bereichSchluessel(rx.therapie_bereich)];
  const gruppe = profil?.katalog?.[String(rx.diagnosegruppe || '').trim().toUpperCase()];
  const angaben = { ...rx, patient_geburtsdatum: rx.leads?.geburtsdatum ?? null };
  return letzterGueltigerTag(rx, zulaessigeMenge(angaben, gruppe, lhbEintrag(profil?.lhb, rx.icd10, rx.ausstellungsdatum)).lhb);
}

/**
 * Ergotherapie, Kasse, begonnen: Was ist verfallen, bis wann zahlt die Kasse, läuft gerade eine Pause?
 * Zuerst benutzt: `fristHinweise()`.
 * @param {Record<string, any>} rx  mit SPERR_FELDER und prescription_sessions(status, done_at, bookings(start_time, status))
 * @param {string} heute  JJJJ-MM-TT, Berlin
 * @returns {{ level: 'danger' | 'warning', icon: string, msg: string }[]}
 */
function ergoHinweise(rx, heute) {
  const verfallen = ergoSperre(rx);
  if (verfallen) return [{ level: 'danger', icon: '🔴', msg: sperrSatz(verfallen.sperre) }];
  const menge = Number(gesamtMenge(rx)) || 0;
  if (menge && erbrachteTermine(rx) + altsystemSumme(rx) >= menge) return [];   // alles erbracht, nichts mehr offen
  // Was seit heute niemand mehr rechtzeitig erbringen kann; dieselbe Regel, nach der die Zuzahlung sinkt.
  const laufend = ergoSperre(rx, rx.prescription_sessions, heute);
  if (laufend) return [{ level: 'danger', icon: '🔴', msg: sperrSatz(laufend.sperre) }];
  const ende = entlassEnde(rx);
  /** @type {{ level: 'danger' | 'warning', icon: string, msg: string }[]} */
  const alerts = ende ? [{ level: 'warning', icon: '🟡', msg: `Entlassmanagement: Letzter Termin spätestens am ${datumDe(ende)} (${ENTLASS_ENDE} Tage nach der Entlassung). Der Rest verfällt.` }] : [];
  if (rx.is_blanko) return alerts;
  const sitzungen = rx.prescription_sessions || [];
  const letzter = sitzungen.filter((/** @type {any} */ s) => s?.status === 'done' && s.done_at).map((/** @type {any} */ s) => alsBerlinDatum(new Date(s.done_at)))
    .concat(altsystemLetzterTag(rx) || []).filter(Boolean).sort().pop();
  if (!letzter) return alerts;
  const naechster = sitzungen.filter((/** @type {any} */ s) => s?.status === 'planned' && s.bookings?.start_time && !['cancelled', 'no_show'].includes(s.bookings.status))
    .map((/** @type {any} */ s) => alsBerlinDatum(new Date(s.bookings.start_time))).filter((/** @type {string} */ t) => t >= heute).sort()[0];
  const pause = pausenHinweis(letzter, naechster || heute, !!naechster);
  if (pause) alerts.push({ level: 'warning', icon: '🟡', msg: pause });
  return alerts;
}

/**
 * Fristhinweise einer Verordnung in der Akte. Bis 25.12.2026 `computeRxDeadlineAlerts()` in dashboard.js; für
 * Physiotherapie und Podologie unverändert. Zuerst benutzt: dashboard.js `loadPatientDetailRezepte()`.
 * @param {Record<string, any>} rx
 * @param {Date} [jetzt]
 * @returns {{ level: 'danger' | 'warning', icon: string, msg: string }[]}
 */
export function fristHinweise(rx, jetzt = new Date()) {
  return [...therapieHinweise(rx, jetzt), ...rechnungsHinweis(rx, alsBerlinDatum(jetzt))];
}

/** Rechnungsfrist, auch für fertige Verordnungen ohne Rechnung. @param {Record<string, any>} rx @param {string} heute @returns {{ level: 'danger' | 'warning', icon: string, msg: string }[]} */
function rechnungsHinweis(rx, heute) {
  if (['parsed', 'billed', 'cancelled'].includes(rx.status)) return [];
  const einheiten = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s && (s.status === 'done' || s.status === 'completed'));
  const podo = (rx.podologie_behandlungen || []).filter((/** @type {any} */ b) => b && !b.storniert_am);
  const f = rechnungsfrist(rx, { letzte: letzterTag([...einheiten.map((/** @type {any} */ s) => s.done_at), ...podo.map((/** @type {any} */ b) => b.behandlungsdatum)]), beginn: rx.behandlungsbeginn, heute });
  if (!f || f.tage > RECHNUNG_VORLAUF) return [];
  const vorbei = f.tage < 0 && !f.unsicher;
  return [{ level: vorbei ? 'danger' : 'warning', icon: vorbei ? '🔴' : '🟡', msg: rechnungsfristSatz(f) }];
}

/** Beginn, Pausen und Gültigkeit einer offenen Verordnung. @param {Record<string, any>} rx @param {Date} jetzt @returns {{ level: 'danger' | 'warning', icon: string, msg: string }[]} */
function therapieHinweise(rx, jetzt) {
  /** @type {{ level: 'danger' | 'warning', icon: string, msg: string }[]} */
  const alerts = [];
  const now = new Date(jetzt);
  now.setHours(0, 0, 0, 0);
  const heute = now.getTime();
  if (!rx.ausstellungsdatum) return alerts;
  // Abgeschlossen oder abgerechnet: keine Frist mehr offen.
  if (['completed', 'billed', 'cancelled'].includes(rx.status) || rx.extern_abgerechnet_am) return alerts;

  if (istErgoBg(rx)) {
    const heuteTag = alsBerlinDatum(jetzt);
    const termine = (rx.prescription_sessions || [])
      .filter((/** @type {any} */ s) => s && (s.status === 'done' || s.status === 'completed') && s.done_at)
      .map((/** @type {any} */ s) => alsBerlinDatum(new Date(s.done_at)));
    return bgVerordnungHinweise(rx, { heute: heuteTag, termine }).map((/** @type {any} */ h) => ({ level: 'warning', icon: '🟡', msg: h.msg }));
  }

  const kasse = !['privat', 'selbstzahler'].includes(rx.rezeptart);
  const ersterDone = (rx.prescription_sessions || []).find((/** @type {any} */ s) => s && (s.status === 'done' || s.status === 'completed'));
  const started = rx.behandlungsbeginn ? new Date(rx.behandlungsbeginn)
    : (ersterDone ? new Date(ersterDone.done_at || ersterDone.created_at || rx.ausstellungsdatum) : null);

  if (!started) {
    const { frist, nachEntlassung } = kasse ? beginnFrist(rx) : { frist: null, nachEntlassung: false };
    const daysLeft = frist ? Math.round((new Date(frist).getTime() - heute) / DAY) : null;
    if (daysLeft !== null && daysLeft < 0) {
      const folge = istErgo(rx) && !rx.is_blanko && !nachEntlassung ? `. Als Folgeverordnung gilt sie weiter, wenn der erste Termin höchstens ${FOLGE_BEGINN} Tage nach dem letzten der vorherigen Verordnung liegt.` : '';
      alerts.push({ level: 'danger', icon: '🔴', msg: `Behandlungsbeginn-Frist abgelaufen (seit ${Math.abs(daysLeft)} Tagen)${folge}` });
    } else if (daysLeft !== null && daysLeft <= 14) {
      alerts.push({ level: 'warning', icon: '🟡', msg: `Behandlungsbeginn-Frist: noch ${daysLeft} Tag${daysLeft !== 1 ? 'e' : ''}${nachEntlassung ? ' (7 Tage nach Entlassung)' : ''}` });
    }
    return alerts;
  }

  if (regelnDerVerordnung(rx).gueltigkeitAbAusstellung) {
    const bis = kasse ? gueltigBis(rx) : null;
    if (!bis) return alerts;
    const daysLeft = Math.round((new Date(bis).getTime() - heute) / DAY);
    if (daysLeft < 0) {
      alerts.push({ level: 'warning', icon: '🟡', msg: `Gültig bis ${datumDe(bis)}. Spätere Behandlungen sind nicht mit der Kasse abrechenbar, frühere schon.` });
    } else if (daysLeft <= 60) {
      alerts.push({ level: 'warning', icon: '🟡', msg: `Nur noch bis ${datumDe(bis)} gültig. Behandlungen danach sind nicht mit der Kasse abrechenbar.` });
    }
    return alerts;
  }

  // 3 Monate ab Beginn (6 Monate bei LHB/BVB: hier vereinfacht 3). Nicht in der Ergotherapie: Der Vertrag kennt keine 90 Tage.
  if (istErgo(rx)) alerts.push(...(istKassenVerordnung(rx) ? ergoHinweise(rx, alsBerlinDatum(jetzt)) : []));
  const rest3m = istErgo(rx) ? 0 : Math.round((started.getTime() + 90 * DAY - heute) / DAY);
  if (rest3m < 0) alerts.push({ level: 'warning', icon: '🟡', msg: `Therapie-Frist abgelaufen (um ${Math.abs(rest3m)} ${rest3m === -1 ? 'Tag' : 'Tage'} überschritten)` });

  return alerts;
}
