/**
 * verordnung-pruefung.js — ein Klick, ein Urteil über eine Verordnung.
 *
 * Herkunft
 * ────────
 * Ops-Karte 76. Gewünscht war ein Knopf „Verordnung prüfen" in der von Hand
 * ausgefüllten Verordnungsmaske: einmal drücken, und man weiss, ob die
 * Angaben zusammenpassen. Beta-1 (Podologe, 08.08.2026) braucht ihn für sich
 * selbst nicht — „für die anderen Podologen ist das aber was wert". Also ein
 * Angebot, keine Pflicht: der Knopf blockiert nichts, er beantwortet eine
 * Frage, wenn man sie stellt.
 *
 * Warum kein KI-Aufruf (Entscheidung Kemal, 03.09.2026)
 * ────────────────────────────────────────────────────
 * Die Regeln stehen in der Richtlinie. Sie sind endlich, eindeutig und
 * schriftlich — ein Regelwerk ist dafür billiger, schneller und vor allem
 * belegbar. Jeder Befund unten trägt seine Quelle mit; „die KI meint" hätte
 * dem Anwender gegenüber der Kasse nichts genützt. Die Regeldaten selbst
 * wohnen in `verordnung-regeln.js` und in der Tabelle `diagnosegruppen` —
 * eine Gesetzesänderung ist damit eine Daten-, keine Codeänderung.
 *
 * Ein Motor, vier Fachbereiche
 * ────────────────────────────
 * Nicht vier Motoren. Der Unterschied zwischen Podologie und Logopädie ist
 * kein Unterschied im Prüfablauf, sondern in den Regeldaten. Was für einen
 * Bereich nicht erfasst ist, wird NICHT geprüft und offen als Lücke gemeldet
 * (`ungeprueft`) — eine grüne Meldung, die in Wahrheit nur zwei von sechs
 * Prüfungen abgedeckt hat, wäre schlimmer als gar keine.
 *
 * Was dieser Motor NICHT tut
 * ──────────────────────────
 * - Er speichert nicht und blockiert das Speichern nicht. Auf Papier steht,
 *   was der Arzt verordnet hat; eine Verordnung mit 7 Einheiten existiert und
 *   muss erfassbar bleiben ([Q2] Abschnitt 3 f: erbringen und abrechnen darf
 *   man nur die zulässige Menge, der Arzt ist zu informieren).
 * - Er prüft nicht die Abrechnung (HPNR-Kombinationen, Preise, Zuzahlung).
 *   Das ist die Abrechnungsseite; sie hat ihre eigenen Prüfungen.
 * - Er trifft keine therapeutische Entscheidung. Alle Mengen- und
 *   Fristbefunde sind Verwaltungshinweise zur Abrechnungsvorbereitung
 *   (EU-MDR: keine klinische Bewertung).
 */

import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { parseIcdList, matchIcdToDg, passendeUnterkodes } from '../icd-dg-match.js?v=20261001b';
import { beginnFrist } from './verordnung-gueltigkeit.js?v=20261230of5';
import { dgWurzel, bereichSchluessel, icdInBereichen } from './verordnung-regeln.js?v=20261230of5';
import { POD_HEILMITTEL_KATALOG, POD_HEILMITTEL_DGS } from './podo-heilmittel-katalog.js?v=20261001g';
import { lanrPruefzifferWarnung } from './lanr-pruefung.js?v=20260929r';
import { pruefeKvnr } from './kvnr.js?v=20260814';
import { behandlungsbeginnFuerPruefung } from './behandlungsbeginn-pruefung.js?v=20261230of5';
import { befundArt } from './befund-art.js?v=20261229m5';
import { beginnAuswege, folgeBeginnGilt, blankoGueltigBis } from './ergo-gueltigkeit.js?v=20261230of5';
import { istErgoBg, bgBezugsText, bgGueltigBis, istBgLangzeit } from './ergo-bg.js?v=20261229m5';
import { mengeBestaetigt } from './sitzung-abgleich.js?v=20261230of5';
import { pruefeHeilmittelZeilen } from './heilmittel-zeilen.js?v=20261230of5';
import {
  pruefeKatalog, pruefeErgoPositionen, leitsymptomatikListe, lhbEintrag, lhbGrenze, istBlankoText,
  istErgoBlankoDg, blankoZusatzangabenVorhanden, ERGO_BLANKO_TEXTE,
  bereichsRegeln, lhbAnspruch, mengeFuerHoechstmenge, ueberHoechstmengeText, lhbKreuzHindernis, hatGueltigeLhbGenehmigung, LHB_NICHT_AUF_LISTE_LOGO,
} from './katalog-regeln.js?v=20261230of5';

/** Dringlichkeit der Meldung. `blocker` heisst: so geht die Verordnung nicht durch. */
export const SCHWERE = { blocker: 'blocker', warnung: 'warnung', hinweis: 'hinweis' };

/** Diagnosegruppen, in denen ein Diagnosetext einen unpassenden ICD heilt (Spiegel: icdDgRules.js). */
export const DIAGNOSETEXT_HEILT = new Set(['DF', 'NF', 'QF']);

/**
 * Pflichtangaben der Heilmittelverordnung.
 *
 * Quelle: Anlage 3 zum Vertrag nach § 125 Abs. 1 SGB V („notwendige Angaben
 * auf der Heilmittelverordnung"), Abschnitt 3. Die Einstufung folgt der
 * Praxis der §302-Abgabe: was die Datenannahmestelle zurückweist, ist hier
 * `blocker`; was nur die Preisfindung stört, ist `warnung`.
 *
 * `nurGkv` heisst: bei Selbstzahler- und Privatverordnungen entfällt die
 * Angabe — dort gibt es weder Kasse noch Versichertennummer.
 */
const PFLICHTFELDER = [
  { feld: 'versichertennummer', label: 'Versichertennummer', schwere: SCHWERE.blocker, nurGkv: true },
  { feld: 'kasseIk',            label: 'IK der Krankenkasse (Karte)', schwere: SCHWERE.blocker, nurGkv: true },
  { feld: 'ausstellungsdatum',  label: 'Ausstellungsdatum',  schwere: SCHWERE.blocker },
  // Die Diagnosegruppe ist Kassen-Pflicht (HeilM-RL § 13); bei Privat/Selbstzahler/BG nicht (Live-Test 06.10.2026, F9).
  { feld: 'diagnosegruppe',     label: 'Diagnosegruppe',     schwere: SCHWERE.blocker, nurGkv: true },
  { feld: 'heilmittel',         label: 'Verordnetes Heilmittel', schwere: SCHWERE.blocker },
  { feld: 'arztLanr',           label: 'Arztnummer (LANR)',  schwere: SCHWERE.warnung, nurGkv: true },
  { feld: 'arztBsnr',           label: 'Betriebsstättennummer (BSNR)', schwere: SCHWERE.warnung, nurGkv: true },
  { feld: 'frequenz',           label: 'Behandlungsfrequenz', schwere: SCHWERE.warnung },
];

const QUELLE_PFLICHT = 'Anlage 3 §125 SGB V, Abschnitt 3';
const QUELLE_FRIST   = 'HeilM-RL § 15 Abs. 1 und 2';
const QUELLE_DG_KORREKTUR = 'HeilM-RL 15.05.2025 (iK 05.08.2025), § 13 Abs. 1 Satz 3 i. V. m. Anlage 3 Zeile j; Anlage 3a § 125 Abs. 1 SGB V Physiotherapie (01.12.2024), Ziff. 4 Abs. 5, 7–8 u. Ziff. 5 lit. j';

/** ISO-Datum von heute, ohne Zeitzonenrutsch. */
function heuteIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** „YYYY-MM-DD"? Datumsfelder werden als Zeichenkette verglichen — das ist
 *  bei ISO-Daten korrekt und umgeht jede Zeitzonenfrage. */
function istIsoDatum(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function deDatum(iso) {
  if (!istIsoDatum(iso)) return String(iso ?? '');
  const [j, m, t] = iso.split('-');
  return `${t}.${m}.${j}`;
}

function leer(v) {
  if (v == null) return true;
  if (Array.isArray(v)) return v.length === 0;
  return String(v).trim() === '';
}

/**
 * Verordnetes Heilmittel gegen die angekreuzte Leitsymptomatik (Podoloji (a), 30.09.2026).
 * Ein Vergleich von Klartext mit dem Katalogtext war falsch: 78010 „klein“ ist die Position von
 * a), b) UND c); 78020 „groß“ gehört nur zu c). Zuordnung: `POD_HEILMITTEL_KATALOG` (Position je
 * Maßnahme). Ohne Angabe im Feld keine Aussage. Reine Funktion, nur Warnungen.
 *
 * @param {{buchstabe:'a'|'b'|'c', dg:string, steht:string, position?:string}} p
 * @returns {{code:string, text:string}|null}
 */
export function heilmittelGegenLeitsymptomatik({ buchstabe, dg, steht, position }) {
  const katalog = POD_HEILMITTEL_KATALOG[buchstabe];
  const text = String(steht || '').trim() || String(position || '').trim();
  if (!katalog || !text) return null;
  // 78010 / „klein“ ist die Position aller drei Maßnahmen → nichts zu melden.
  if (/\b78010\b|klein/i.test(text)) return null;
  // 78020 / „groß“: nur die Komplexbehandlung (c) hat eine große Position.
  if (/\b78020\b|gro(ß|ss)/i.test(text)) {
    if (katalog.hpnrGross || !POD_HEILMITTEL_DGS.includes(String(dg || '').toUpperCase())) return null;
    return { code: 'LS_78020_NUR_KOMPLEX',
      text: '78020 „Behandlung groß“ gehört nur zur Komplexbehandlung (Leitsymptomatik c). Bei a) oder b) wird 78010 abgerechnet.' };
  }
  const erwartet = katalog.heilmittel;
  if (text.toLowerCase() === erwartet.toLowerCase()) return null;
  return { code: 'LS_HEILMITTEL_ABWEICHUNG',
    text: `Leitsymptomatik ${buchstabe}) passt zu „${erwartet}“ — auf der Verordnung steht „${text}“. `
      + 'Im Einvernehmen mit der verordnenden Praxis korrigieren (ohne neue Unterschrift) und die Änderung auf der Rückseite vermerken.' };
}

/**
 * Eine Verordnung prüfen.
 *
 * @param {object} vo  Normalisierte Verordnung:
 *   {bereich, icd, icdErst (erstes ICD-Feld allein, dort sucht die Kassendatei den LHB/BVB-Eintrag), diagnosegruppe, diagnosetext, leitsymptomatik, leitsymptomatikFreitext,
 *    heilmittel, heilmittelPosition, heilmittelItems, ergaenzendesHeilmittel, ergaenzendPosition,
 *    ergaenzendEinheiten, geburtsdatum, blanko, lhbKreuz,
 *    anzahl, frequenz, ausstellungsdatum, behandlungsbeginn, dringend,
 *    versichertennummer, kasseIk, arztLanr, arztBsnr, rezeptart}
 * @param {{bereich:string, profil:object|null, gruppen:object, veraltet?:Set<string>, luecken:string[]}} regelsatz
 *   aus `regelnFuerBereich()` bzw. `regelsatzLaden()`.
 * @param {{heute?:string}} [opt]  `heute` nur für Tests.
 * @returns {{ok:boolean, sauber:boolean, befunde:Array, geprueft:string[], ungeprueft:string[]}}
 *   `ok` = kein Blocker. `sauber` = überhaupt kein Befund. Je Befund steuert `schwere` die
 *   Darstellung und `art` ('hinweis' | 'klaerung', befund-art.js), ob die Verordnung Entwurf bleibt.
 *   `ungeprueft` benennt, was mangels Regeldaten nicht geprüft werden konnte.
 */
export function pruefeVerordnung(vo, regelsatz, opt = {}) {
  const befunde = [];
  const geprueft = [];
  const ungeprueft = [...(regelsatz?.luecken || [])];
  const heute = opt.heute || heuteIso();

  const melde = (schwere, code, text, feld, quelle, extra = {}) =>
    befunde.push({ schwere, code, text, feld: feld || null, quelle: quelle || null, art: befundArt({ schwere, code, ...extra }, vo || {}) });

  const bereich = bereichSchluessel(vo?.bereich || regelsatz?.bereich);
  const gruppen = regelsatz?.gruppen || {};
  const profil = regelsatz?.profil || null;
  // Kassenrezept? Die beiden Masken schreiben unterschiedliche Werte
  // ('gkv' bzw. 'kassen'), leer heisst ebenfalls Kasse. Alles andere —
  // privat, BG, Selbstzahler — kennt weder Kasse noch Versichertennummer,
  // dort dürfen diese Felder nicht als fehlend gemeldet werden.
  const istGkv = ['gkv', 'kassen', ''].includes(String(vo?.rezeptart ?? '').trim().toLowerCase());

  const dg = dgWurzel(vo?.diagnosegruppe);
  const istErgo = bereich === 'ergotherapie';
  const hatBlankoText = istBlankoText(vo?.heilmittel);
  const ergoBlanko = istErgo && (vo?.blanko === true || hatBlankoText);
  const blankoGesperrt = !!profil?.blankoMeldung && (vo?.blanko === true || hatBlankoText);
  const katalogGruppe = (blankoGesperrt || ergoBlanko) ? null : profil?.katalog?.[dg] || null;
  // Kreuz „LHB / BVB“ ohne Anspruch: derselbe Grund wie auf dem Server und in der Kassendatei (gkv-302 25.4).
  const kreuzHindernis = istGkv && vo?.lhbKreuz && profil?.lhbNachweis && vo.blanko !== true && !hatBlankoText && !hatGueltigeLhbGenehmigung(vo)
    ? lhbKreuzHindernis(profil.lhbNachweis, { icd10: vo.icdErst ?? vo.icd, icd10_2: [vo.icd, ...parseIcdList(vo.icd)].join(','), diagnosegruppe: katalogGruppe ? dg : vo.diagnosegruppe, ausstellungsdatum: vo.ausstellungsdatum, geburtsdatum: vo.geburtsdatum })
    : null;

  // ── 1. Pflichtangaben ────────────────────────────────────────────────────
  geprueft.push('Pflichtangaben');
  for (const p of PFLICHTFELDER) {
    if (p.nurGkv && !istGkv) continue;
    // Ergo-Blanko (§ 125a Anlage 3): Heilmittel, Frequenz und Anzahl entfallen; fehlende DG hat eigenen Klartext.
    if (ergoBlanko && (p.feld === 'heilmittel' || p.feld === 'frequenz' || p.feld === 'diagnosegruppe')) continue;
    // Mit Katalogspanne ist die fehlende Frequenz nur ein Hinweis (pruefeKatalog, unten).
    if (p.feld === 'frequenz' && katalogGruppe?.frequency_hint) continue;
    if (leer(vo?.[p.feld])) {
      melde(p.schwere, `PFLICHT_${p.feld.toUpperCase()}`, `${p.label} fehlt.`, p.feld, QUELLE_PFLICHT);
    }
  }
  const anzahl = Number(vo?.anzahl);
  if (!ergoBlanko && (!Number.isFinite(anzahl) || anzahl <= 0)) {
    melde(SCHWERE.blocker, 'PFLICHT_ANZAHL', 'Anzahl der Behandlungseinheiten fehlt oder ist ungültig.', 'anzahl', QUELLE_PFLICHT);
  }

  // ── 1b. Blankoverordnung Ergotherapie (§ 125a SGB V, Anlage 1 & 3) ──────
  if (ergoBlanko && istGkv) {
    geprueft.push('Blankoverordnung (§ 125a)');
    const Q_BLANKO = 'Vertrag § 125a SGB V Ergotherapie, Anlage 1 und 3';
    if (vo?.entlassmanagement === true) {
      melde(SCHWERE.blocker, 'BLANKO_ENTLASSMANAGEMENT_VERBOTEN', ERGO_BLANKO_TEXTE.entlassVerboten, 'entlassmanagement', Q_BLANKO);
    }
    if (!dg) {
      melde(SCHWERE.blocker, 'BLANKO_DG_FEHLT', ERGO_BLANKO_TEXTE.dgFehlt, 'diagnosegruppe', Q_BLANKO);
    } else if (!istErgoBlankoDg(dg)) {
      melde(SCHWERE.blocker, 'BLANKO_DG_NICHT_ZUGELASSEN',
        ERGO_BLANKO_TEXTE.dgNichtZugelassen(String(vo?.diagnosegruppe || dg).trim()), 'diagnosegruppe', Q_BLANKO);
    }
    if (vo?.blanko === true && !hatBlankoText) {
      melde(SCHWERE.warnung, 'BLANKO_HAKEN_OHNE_TEXT', ERGO_BLANKO_TEXTE.hakenOhneText, 'heilmittel', Q_BLANKO);
    } else if (vo?.blanko === false && hatBlankoText) {
      melde(SCHWERE.warnung, 'BLANKO_TEXT_OHNE_HAKEN', ERGO_BLANKO_TEXTE.textOhneHaken, 'blanko', Q_BLANKO);
    }
    if (dg && istErgoBlankoDg(dg) && blankoZusatzangabenVorhanden({
      heilmittel: vo?.heilmittel,
      heilmittel_position: vo?.heilmittelPosition,
      heilmittel_items: vo?.heilmittelItems,
      ergaenzendes_heilmittel: vo?.ergaenzendesHeilmittel,
      ergaenzend_einheiten: vo?.ergaenzendEinheiten,
      anzahl: vo?.anzahl,
      frequenz: vo?.frequenz,
    })) {
      melde(SCHWERE.hinweis, 'BLANKO_ZUSATZANGABEN_IGNORIERT', ERGO_BLANKO_TEXTE.zusatzIgnoriert, 'heilmittel', Q_BLANKO, { nur_hinweis: true });
    }
  } else if (istErgo && !ergoBlanko && istGkv && dg && istErgoBlankoDg(dg)) {
    const Q_BLANKO = 'Vertrag § 125a SGB V Ergotherapie, Anlage 3 Nr. 1 Abs. 3–4';
    if (leer(vo?.heilmittel) || !Number.isFinite(anzahl) || anzahl <= 0) {
      melde(SCHWERE.warnung, 'BLANKO_WORT_UND_ANGABEN_FEHLEN', ERGO_BLANKO_TEXTE.wortUndAngabenFehlen(dg), 'heilmittel', Q_BLANKO);
    } else {
      melde(SCHWERE.hinweis, 'ERGO_NORMALE_VERORDNUNG_STATT_BLANKO', ERGO_BLANKO_TEXTE.normaleVoStattBlanko(dg), 'heilmittel', Q_BLANKO, { nur_hinweis: true });
    }
  }

  // Prüfziffern von LANR und Versichertennummer — nur Warnung (TA V21 fordert
  // keine Prüfziffernprüfung; hart gesperrt wird erst vor der Abgabe). Vorher
  // meldete der Knopf „passen zusammen" und erst Speichern nannte die LANR
  // (canli-test 20.10.2026).
  if (istGkv) {
    const lanrHinweis = lanrPruefzifferWarnung(vo?.arztLanr);
    if (lanrHinweis) melde(SCHWERE.warnung, 'PRUEFZIFFER_LANR', lanrHinweis, 'arztLanr', QUELLE_PFLICHT);
    if (!leer(vo?.versichertennummer)) {
      const kv = pruefeKvnr(vo.versichertennummer);
      if (!kv.ok) melde(SCHWERE.warnung, 'PRUEFZIFFER_KVNR', kv.hinweis, 'versichertennummer', QUELLE_PFLICHT);
    }
  }

  // Der ICD ist nur dort Pflicht, wo die Diagnosegruppe an ihm hängt
  // (Podologie). Sonst fehlt er nicht der Verordnung, sondern der späteren
  // §302-Abgabe — das ist ein Hinweis, kein Fehler auf dem Formular.
  // `parseIcdList()` nimmt Zeichenkette UND Array entgegen (icd-dg-match.js:64)
  // — roh durchreichen. Hier stand bis zum 19.09.2026 ein `.join(' ')` für den
  // Array-Fall; das Leerzeichen ist aber keiner der Trenner, an denen
  // `parseIcdList()` schneidet (`,` `;` `\n`). Zwei Kodes wurden dadurch zu
  // „E11.74I70.24" verklebt, fielen durch `ICD_SHAPE` und die Liste meldete
  // „ICD-10-Kode fehlt" an einer vollständig ausgefüllten Verordnung —
  // während der Knopf „Verordnung prüfen" dieselbe Zeile für in Ordnung
  // erklärte. Stiller Zweitschaden: `icdCodes` war leer, also übersprang
  // Abschnitt 3 den ICD⇄Diagnosegruppe-Abgleich wortlos.
  const icdCodes = parseIcdList(vo?.icd);
  if (!icdCodes.length) {
    if (profil?.pflichtIcd && istGkv) {   // ICD bestimmt die Diagnosegruppe — und die gibt es nur bei Kasse
      melde(SCHWERE.blocker, 'PFLICHT_ICD', 'ICD-10-Kode fehlt — in der Podologie bestimmt er die Diagnosegruppe.', 'icd', QUELLE_PFLICHT);
    } else if (istGkv && kreuzHindernis?.code !== 'LHB_ICD_FEHLT') {   // sonst stünde der fehlende ICD zweimal da
      melde(SCHWERE.hinweis, 'ICD_FEHLT', 'Kein ICD-10-Kode erfasst. Für die §302-Abgabe wird er benötigt.', 'icd', QUELLE_PFLICHT);
    }
  }

  if (!ergoBlanko && leer(vo?.heilmittelPosition) && istGkv) {
    melde(SCHWERE.warnung, 'POSITION_FEHLT',
      'Dem Heilmittel ist keine Positionsnummer zugeordnet. Zuzahlung und Abrechnungspreis lassen sich damit nicht exakt ermitteln.',
      'heilmittelPosition', QUELLE_PFLICHT);
  }

  if (blankoGesperrt) {
    melde(SCHWERE.blocker, 'BLANKO_NICHT_VERFUEGBAR', profil.blankoMeldung, 'heilmittel', '§125a SGB V');
  }

  if (!ergoBlanko && Array.isArray(vo?.heilmittelItems) && vo.heilmittelItems.length > 1) {
    geprueft.push('Mehrere Heilmittelzeilen');
    const hmCheck = pruefeHeilmittelZeilen({
      bereich,
      zeilen: vo.heilmittelItems,
      // Mit Katalog prüft Abschnitt 5b das ergänzende Heilmittel (als Warnung).
      ergaenzend: vo.ergaenzendesHeilmittel && !katalogGruppe ? { text: vo.ergaenzendesHeilmittel, einheiten: vo.ergaenzendEinheiten, doppelbehandlung: false } : null,
    });
    for (const f of hmCheck.fehler) {
      melde(SCHWERE.blocker, 'HEILMITTEL_FEHLER', f, 'heilmittel', 'HeilM-RL § 12');
    }
    for (const w of hmCheck.warnungen) {
      melde(SCHWERE.warnung, 'HEILMITTEL_WARNUNG', w, 'heilmittel', 'HeilM-RL § 12');
    }
  }

  // ── 2. Diagnosegruppe bekannt / noch gültig ──────────────────────────────
  const regel = dg ? gruppen[dg] : null;
  const veraltet = regelsatz?.veraltet instanceof Set ? regelsatz.veraltet : null;
  if (Object.keys(gruppen).length || veraltet?.size) {
    geprueft.push('Diagnosegruppe');
    if (dg && !regel) {
      const eingabe = String(vo?.diagnosegruppe ?? '').trim() || dg;
      if (veraltet?.has(dg)) {
        melde(SCHWERE.blocker, 'DG_VERALTET',
          `„${eingabe}“ ist eine alte Diagnosegruppe und gilt seit 2021 nicht mehr. `
          + fb('Die Krankenkasse lehnt das Rezept sonst ab. Die Praxis darf die Diagnosegruppe nicht selbst ändern — ')
          + fb('bitte in der Arztpraxis mit Arztunterschrift und Datum ändern lassen oder ein neues Rezept anfordern.'),
          'diagnosegruppe', QUELLE_DG_KORREKTUR);
      } else {
        melde(SCHWERE.blocker, 'DG_UNBEKANNT',
          `„${eingabe}“ passt nicht zu ${profil?.label || bereich}. `
          + fb('Bitte die Diagnosegruppe auf dem Rezept prüfen') + ' — steht sie dort falsch, muss die Arztpraxis sie mit Arztunterschrift und Datum ändern.',
          'diagnosegruppe', profil?.quelle || QUELLE_DG_KORREKTUR);
      }
    }
  }

  // ── 3. ICD ⇄ Diagnosegruppe ──────────────────────────────────────────────
  // Einziger Matcher im Haus: `icd-dg-match.js`. Kein zweites Regelwerk.
  if (regel && regel.icd_accept.length && icdCodes.length) {
    geprueft.push('ICD ⇄ Diagnosegruppe');
    const treffer = matchIcdToDg(icdCodes, regel);
    if (treffer.status === 'mismatch') {
      const verbleibend = icdCodes.filter(c => !treffer.excluded.includes(c));
      const nichtEndstaendig = [];
      const echteMismatches = [];

      for (const code of verbleibend) {
        const kinder = passendeUnterkodes(code, regel);
        if (kinder.length > 0) {
          nichtEndstaendig.push({ code, kinder });
        } else {
          echteMismatches.push(code);
        }
      }

      if (nichtEndstaendig.length > 0) {
        const saetze = nichtEndstaendig.map(
          item => `${item.code} ist nicht endständig — für ${dg} passen z. B. ${item.kinder.slice(0, 4).join(', ')}`
        );
        melde(SCHWERE.warnung, 'ICD_NICHT_ENDSTAENDIG', saetze.join(' '), 'icd', profil?.quelle);
      }

      const fehlerKodes = (verbleibend.length === 0 && treffer.excluded.length > 0)
        ? icdCodes
        : echteMismatches;

      if (fehlerKodes.length > 0) {
        // DF/NF/QF: ein Diagnosetext (Freitext) kann den unpassenden ICD heilen — die
        // Software kann ihn nicht bewerten, also nur Warnung (gkv-302 30.09.2026, FAK
        // Podologie Nr. 28). UI1/UI2 haben keinen Freitext-Ausweg. Server-Spiegel:
        // DIAGNOSETEXT_HEILT in api-backend/ai/validators/icdDgRules.js (Preflight V:01018).
        const textHeilt = DIAGNOSETEXT_HEILT.has(dg) && !leer(vo?.diagnosetext);
        const hart = regel.icd_enforcement === 'hard_before_dta' && !textHeilt;
        let text = `${fehlerKodes.join(', ')} passt nicht zur Diagnosegruppe ${dg}.`;
        if (treffer.hints.length) text += ` ${treffer.hints.join('; ')}`;
        if (hart) text += ' Die Kasse setzt diese Kombination ab — Korrektur nur durch den Arzt (neue Unterschrift + Datum)'
          + (DIAGNOSETEXT_HEILT.has(dg) ? ' oder ein Diagnosetext auf der Verordnung.' : '.');
        else if (textHeilt) text += ' Ein Diagnosetext ist angegeben und wird übermittelt — bitte gegen die Verordnung prüfen.';
        melde(hart ? SCHWERE.blocker : SCHWERE.warnung, 'ICD_DG_MISMATCH', text, 'icd', profil?.quelle);
      }
    } else if (treffer.status === 'unsicher') {
      melde(SCHWERE.warnung, 'ICD_DG_UNSICHER',
        `${treffer.matched.join(', ')} ist für ${dg} nicht eindeutig. ${treffer.hints.join('; ')}`.trim(),
        'icd', profil?.quelle);
    }
    if (treffer.excluded.length) {
      melde(SCHWERE.hinweis, 'ICD_AUSGESCHLOSSEN',
        `Ausgeschlossen für ${dg}: ${treffer.excluded.join(', ')}.`, 'icd', profil?.quelle);
    }
  }

  // ── 3b. Physio & Co.: ICD ausserhalb der typischen Bereiche → nur Hinweis ──
  // Ohne amtliche ICD⇄DG-Zuordnung (HeilM-RL § 4 Abs. 2: Beispiele „nicht
  // abschließend") gibt es hier nie eine Sperre — gkv-302, 31.10.2026 (K3).
  else if (regel && !regel.icd_accept.length && regel.icd_ranges?.length && icdCodes.length) {
    geprueft.push('ICD ⇄ Diagnosegruppe (typische Bereiche)');
    if (!icdCodes.some(c => icdInBereichen(c, regel.icd_ranges))) {
      melde(SCHWERE.warnung, 'ICD_DG_UNTYPISCH',
        `${icdCodes.join(', ')} liegt außerhalb der typischen Bereiche der Diagnosegruppe ${dg} – bitte prüfen.`,
        'icd', profil?.quelle);
    }
  }

  if (istGkv && bereichsRegeln(bereich).vertragsHinweise && /kostenerstattung/i.test(String(vo?.kasse || ''))) {
    // Vertrag Logopädie § 18 Abs. 16: Die Rechnung geht an den Patienten, nicht an die Kasse.
    melde(SCHWERE.hinweis, 'KOSTENERSTATTUNG',
      'Im Kassenfeld steht „Kostenerstattung“. Bitte privat mit dem Patienten abrechnen, nicht mit der Kasse.', 'kasseIk', '');
  }

  // ── 4. Höchstmenge je Verordnung ─────────────────────────────────────────
  // [Q2] Abschnitt 3 f): überschreitet die ärztliche Verordnung die
  // Höchstmenge, darf nur die zulässige Menge erbracht und abgerechnet
  // werden — der Arzt ist zu informieren. Also warnen, nicht blockieren.
  // LHB/BVB (HeilM-RL § 7 Abs. 5): mit passender Gruppe bindet die Höchstmenge nicht,
  // es gilt die Menge für 12 Wochen. Verlangt die Liste ein Alter oder einen zweiten
  // ICD-Kode, entscheidet das wie auf dem Server (lhbBvbRules.js).
  const lhb = profil?.lhb && vo?.diagnosegruppe && !blankoGesperrt && !ergoBlanko && kreuzHindernis?.code !== 'LHB_ICD_FEHLT'
    ? lhbEintrag(profil.lhb, icdCodes[0], vo?.ausstellungsdatum) : null;
  const hoechstmenge = ergoBlanko ? null : (regel?.hoechstmenge ?? katalogGruppe?.hoechstmenge ?? null);
  // Schiene und Bedarfsanalyse der Ergotherapie zählen nicht zur Höchstmenge.
  const menge = mengeFuerHoechstmenge(anzahl, vo?.heilmittelItems);
  const ueberHoechstmenge = hoechstmenge != null && menge > hoechstmenge;
  const anspruch = lhb ? lhbAnspruch(lhb, {
    diagnosegruppe: String(vo.diagnosegruppe), icd10: [vo?.icd, ...icdCodes].join(','),
    patient_geburtsdatum: vo?.geburtsdatum, ausstellungsdatum: vo?.ausstellungsdatum,
  }, hoechstmenge, menge) : null;
  const lhbGruppe = !!anspruch?.dgPasst;
  const alterErfuellt = anspruch ? anspruch.alterErfuellt : true;
  const zweitIcdFehlt = !!anspruch?.zweitFehlt;
  const lhbGreift = !!anspruch?.besteht;
  const mitDeckel = bereichsRegeln(bereich).mengendeckel;
  // „Höchstens X abrechnen“ ist gespeichert: Die Überschreitung bleibt lesbar, ist aber nichts mehr zum Klären.
  const mengeSchwere = mitDeckel && vo?.mengeBestaetigt === true ? SCHWERE.hinweis : SCHWERE.warnung;
  if (lhb) {
    // Mit LHB-Kreuz muss jede Voraussetzung belegt sein, auch unter der Höchstmenge (wie auf dem Server).
    const belegFehlt = !!vo.lhbKreuz && (alterErfuellt === null || zweitIcdFehlt);
    if (lhb.hinweis || belegFehlt) {
      const bitte = belegFehlt && zweitIcdFehlt ? 'Der zweite ICD-10-Code fehlt.'
        : belegFehlt ? 'Für die Altersbedingung fehlt das Geburtsdatum.' : 'Bitte prüfen.';
      melde(SCHWERE.warnung, 'LHB_BVB_HINWEIS',
        `Bedingung der LHB/BVB-Anerkennung für ${icdCodes[0]}${lhb.hinweis ? `: „${lhb.hinweis}“` : ''}. ${alterErfuellt === false
          ? 'Die Altersbedingung ist am Ausstellungstag nicht erfüllt, es gilt die normale Höchstmenge.' : bitte}`,
        'icd', profil.quelle, { alter_erfuellt: alterErfuellt, beleg_fehlt: belegFehlt });
    }
    const grenze = lhbGrenze(vo.diagnosegruppe, katalogGruppe, vo.frequenz, menge);
    if (!lhbGruppe) {
      melde(SCHWERE.warnung, 'DG_MISMATCH_LHB',
        `${vo.diagnosegruppe} steht für ${icdCodes[0]} nicht auf der LHB/BVB-Liste (dort: ${lhb.diagnosegruppen.join(', ')}). Es gilt die normale Höchstmenge.`,
        'diagnosegruppe', profil.quelle);
    }
    // Ohne Kreuz ginge die Verordnung mit Verordnungsart 03 statt 04 in die Datei.
    if (mitDeckel && lhbGreift && ueberHoechstmenge && vo?.lhbKreuz === false) {
      melde(SCHWERE.warnung, 'LHB_KREUZ_FEHLT',
        `Mehr als ${hoechstmenge} Einheiten gehen nur bei langfristigem oder besonderem Bedarf. ${icdCodes[0]} steht auf der Diagnoseliste: bitte „LHB/BVB“ ankreuzen.`,
        'anzahl', profil.quelle);
    }
    if (lhbGreift && grenze.ueber) {
      melde(mengeSchwere, 'LHB_UEBER_12_WOCHEN',
        `LHB/BVB: ${grenze.text}`,
        grenze.feld === 'frequenz' ? 'frequenz' : 'anzahl', profil.quelle);
    }
  }

  // Auch unter der Höchstmenge. Gruppe und Alter nennt bei Ergo schon der Block darüber.
  if (kreuzHindernis && !befunde.some(b => b.code === kreuzHindernis.code)) {
    const { code, msg, field, alter_erfuellt, beleg_fehlt } = kreuzHindernis;
    melde(SCHWERE.warnung, code, msg, field === 'icd10' ? 'icd' : field, profil.quelle, { alter_erfuellt, beleg_fehlt });
  }

  // Logopädie: Der Server hält die Verordnung dafür im Entwurf (validate.js), also muss die Maske es auch sagen. Ergo meldet der Block darüber.
  if (mitDeckel && !profil?.lhbNachweis && istGkv && vo?.lhbKreuz && katalogGruppe && !lhb && !blankoGesperrt) {
    melde(SCHWERE.warnung, 'NOT_ON_LHB_BVB_LIST', LHB_NICHT_AUF_LISTE_LOGO, 'icd', profil.quelle);
  }

  if (!lhbGreift && !blankoGesperrt && hoechstmenge != null && Number.isFinite(anzahl) && anzahl > 0) {
    geprueft.push('Höchstmenge');
    if (ueberHoechstmenge && lhbGruppe && alterErfuellt === false) {
      melde(mengeSchwere, 'LHB_BVB_ALTER', mitDeckel
        ? ueberHoechstmengeText(dg, hoechstmenge, menge, `Langfristiger oder besonderer Bedarf gilt bei ${icdCodes[0]} nur „${lhb.hinweis}“, das war am Ausstellungstag nicht erfüllt.`)
        : `${icdCodes[0]} gilt nur unter der Altersbedingung „${lhb.hinweis}“ als langfristiger oder besonderer Bedarf. Am Ausstellungstag ist sie nicht erfüllt, deshalb gilt die Regelhöchstmenge von ${hoechstmenge} Einheiten (angegeben: ${anzahl}).`,
        'anzahl', 'HeilM-RL § 7 Abs. 7 S. 2–3');
    } else if (ueberHoechstmenge) {
      const orient = regel?.orientierendeMenge;
      let text = `Höchstmenge für ${dg} ist ${hoechstmenge} Einheiten je Verordnung (verordnet: ${anzahl}). `
               + `Abrechenbar sind maximal ${hoechstmenge}, die Ärztin oder der Arzt ist zu informieren.`;
      if (orient && orient > hoechstmenge) {
        text += ` Die ${orient} Einheiten sind die orientierende Menge über mehrere Verordnungen hinweg — `
              + 'dafür ist eine Wiedervorstellung beim verordnenden Arzt nötig.';
      }
      const unbelegt = 'Die Bedingung der Diagnoseliste (Alter oder zweiter ICD-10-Code) ist nicht belegt, deshalb greift die LHB/BVB-Ausnahme nicht.';
      if (mitDeckel) text = ueberHoechstmengeText(dg, hoechstmenge, menge, lhbGruppe ? unbelegt : '');
      else if (lhbGruppe) text += ` ${unbelegt}`;
      melde(mengeSchwere, 'UEBER_HOECHSTMENGE', text, 'anzahl', regel?.hoechstmengeQuelle || profil?.quelle);
    }
  }

  // ── 5. Leitsymptomatik ⇄ verordnetes Heilmittel ──────────────────────────
  const katalog = regel?.leitsymptomatik || null;
  // Mit Heilmittelkatalog (Ergo) prüft pruefeKatalog() die Leitsymptomatik, sonst stünde sie doppelt da.
  if (!katalog && regel && istGkv && !katalogGruppe) {
    // Physio/Logo: kein Abgleich mit dem Heilmittel, aber die Angabe selbst ist Pflicht
    // (Vertrag § 125 Physio, Anlage 3a Buchst. l; HeilM-RL § 13 Abs. 2). Bis 24.12.2026 meldete
    // das erst die §302-Prüfung (V:01006) — nach der Behandlung.
    geprueft.push('Leitsymptomatik');
    if (!leitsymptomatikListe(vo?.leitsymptomatik).some(l => l !== 'd') && leer(vo?.leitsymptomatikFreitext)) {
      melde(SCHWERE.warnung, 'LS_FEHLT',
        'Keine Leitsymptomatik (a, b, c oder patientenindividuell) angegeben. Sie gehört zu den notwendigen Angaben und darf in Absprache mit der Arztpraxis nachgetragen werden.',
        'leitsymptomatik', 'HeilM-RL § 13 Abs. 2');
    }
  }
  if (katalog) {
    geprueft.push('Leitsymptomatik');
    const gewaehlt = leitsymptomatikListe(vo?.leitsymptomatik).filter(l => l !== 'd');
    // UI 2 mit b): Anlage 3 l nennt b), der Katalog a). Die Quellen widersprechen sich, also kein Fehler (gkv-302, 30.12.2026).
    const fremd = gewaehlt.filter(l => !katalog[l] && !(dg === 'UI2' && l === 'b'));

    if (!gewaehlt.length) {
      // Kästchen d) — patientenindividuelle Leitsymptomatik als Freitext — ist
      // eine vollwertige Angabe (Muster 13, Feld „patientenindividuelle
      // Leitsymptomatik"). Sie gegen den Katalog abzugleichen geht nicht, sie
      // als fehlend zu melden wäre aber falsch: die Verordnung IST ausgefüllt.
      if (!leer(vo?.leitsymptomatikFreitext)) {
        melde(SCHWERE.hinweis, 'LS_INDIVIDUELL',
          'Patientenindividuelle Leitsymptomatik (Feld d) — ein Abgleich mit dem Heilmittelkatalog ist dafür nicht möglich.',
          'leitsymptomatik', profil?.quelle);
      } else {
        melde(SCHWERE.warnung, 'LS_FEHLT',
          'Keine Leitsymptomatik angekreuzt. Sie gehört zu den notwendigen Angaben.',
          'leitsymptomatik', profil?.quelle);
      }
    } else if (fremd.length && !katalog.c && profil?.leitsymptomatikHeilmittel) {
      // UI 1 und UI 2 kennen nur a). b) oder c) dort ist kein Auslassen der
      // Automatik, sondern ein Fehler auf der Verordnung.
      melde(SCHWERE.blocker, 'LS_UNBEKANNT',
        `${dg} kennt nur die Leitsymptomatik a) — ${fremd.map(l => `${l})`).join(' und ')} gibt es in dieser Diagnosegruppe nicht.`,
        'leitsymptomatik', profil?.quelle);
    } else if (!profil?.leitsymptomatikHeilmittel) {
      if (fremd.length) {
        melde(SCHWERE.warnung, 'LS_UNBEKANNT',
          `${fremd.map(l => `${l})`).join(', ')} gibt es in ${dg} nicht — bitte mit der Arztpraxis klären.`,
          'leitsymptomatik', profil?.quelle);
      }
    } else {
      // In DF/NF/QF ist „a und b" genau das, was der Katalog als c)
      // („Hyperkeratose und pathologisches Nagelwachstum") führt.
      let buchstabe = gewaehlt[0];
      if (gewaehlt.includes('c')) buchstabe = 'c';
      else if (gewaehlt.length > 1 && katalog.c) buchstabe = 'c';

      const steht = String(vo?.heilmittel || '').trim();
      const heilmittelBefund = heilmittelGegenLeitsymptomatik({ buchstabe, dg, steht, position: vo?.heilmittelPosition });
      if (heilmittelBefund) {
        melde(SCHWERE.warnung, heilmittelBefund.code, heilmittelBefund.text, 'heilmittel', profil?.quelle);
      }
      if (gewaehlt.includes('c') && gewaehlt.length > 1) {
        melde(SCHWERE.hinweis, 'LS_REDUNDANT',
          'c) umfasst a) und b) bereits — die zusätzlichen Kreuze ändern nichts.',
          'leitsymptomatik', profil?.quelle);
      }
    }
  }

  // ── 5b. Katalog der Diagnosegruppe (dieselbe Funktion wie auf dem Server) ──
  if (katalogGruppe) {
    geprueft.push('Heilmittelkatalog');
    const k = pruefeKatalog(dg, katalogGruppe, { ...vo, lhb: lhbGruppe });
    for (const b of k.warnungen) melde(SCHWERE.warnung, b.code, b.msg, b.field, profil.quelle);
    for (const b of k.hinweise) melde(SCHWERE.hinweis, b.code, b.msg, b.field, profil.quelle);
  } else if (bereich === 'ergotherapie') {
    // Ohne Diagnosegruppe (Privat, Selbstzahler, BG) bleibt die Frage, ob es die Position überhaupt gibt.
    geprueft.push('Positionsnummer');
    for (const b of pruefeErgoPositionen(vo || {}, ergoBlanko)) melde(SCHWERE.warnung, b.code, b.msg, b.field);
  }

  // ── 6. Fristen und Datumslogik ───────────────────────────────────────────
  // [Q] HeilM-RL § 15: Behandlungsbeginn innerhalb von 28 Kalendertagen,
  // bei dringlichem Behandlungsbedarf 14. Wird die Frist versäumt, verliert
  // die Verordnung ihre Gültigkeit (Abs. 2).
  const ausst = vo?.ausstellungsdatum;
  // Privat und Selbstzahler: § 15 gilt nicht. Ergo-BG nutzt DGUV-Fristen (14/7 Tage, 2 Monate).
  const ohneFrist = ['privat', 'selbstzahler'].includes(String(vo?.rezeptart ?? '').trim().toLowerCase());
  const ergoBg = istErgoBg({ bereich: vo?.bereich, rezeptart: vo?.rezeptart });
  const quelleFrist = ergoBg ? 'DGUV Handlungsanleitung Teil B (Stand 2026-01)' : QUELLE_FRIST;
  if (istIsoDatum(ausst)) {
    geprueft.push('Fristen');
    const spaetestens = beginnFrist({
      therapie_bereich: vo?.bereich, rezeptart: vo?.rezeptart, ausstellungsdatum: ausst, is_dringend: !!vo?.dringend,
      entlassmanagement: vo?.entlassmanagement, entlassungsdatum: vo?.entlassungsdatum,
    });
    const frist = ohneFrist ? null : spaetestens.frist;
    const fristText = ergoBg
      ? `${spaetestens.tage} Kalendertage, ${bgBezugsText(true)}`
      : `${spaetestens.tage} Kalendertage ${spaetestens.nachEntlassung ? 'nach Entlassung' : 'ab Ausstellung'}`;
    const dringlichText = vo?.dringend && !spaetestens.nachEntlassung ? ', dringlicher Behandlungsbedarf' : '';

    if (ausst > heute) {
      melde(SCHWERE.blocker, 'AUSSTELLUNG_ZUKUNFT',
        `Das Ausstellungsdatum (${deDatum(ausst)}) liegt in der Zukunft.`, 'ausstellungsdatum', quelleFrist);
    }

    const beginn = vo?.behandlungsbeginn;
    if (istIsoDatum(beginn)) {
      if (beginn < ausst) {
        melde(SCHWERE.blocker, 'BEGINN_VOR_AUSSTELLUNG',
          `Der Behandlungsbeginn (${deDatum(beginn)}) liegt vor dem Ausstellungsdatum (${deDatum(ausst)}).`,
          'behandlungsbeginn', quelleFrist);
      } else if (frist && beginn > frist
        && !(!ergoBg && bereich === 'ergotherapie' && !ergoBlanko && !spaetestens.nachEntlassung && folgeBeginnGilt(beginn, vo?.folgeLetzterTermin))) {
        // Ergotherapie (GKV): Eine Folgeverordnung bleibt gültig, wenn sie rechtzeitig an die vorherige anschließt (Vertrag § 7 Abs. 5).
        melde(SCHWERE.warnung, 'FRIST_VERSAEUMT',
          `Der Behandlungsbeginn (${deDatum(beginn)}) liegt nach dem spätesten Beginn ${deDatum(frist)} `
          + `(${fristText}${dringlichText}). `
          + (!ergoBg && bereich === 'ergotherapie' && !spaetestens.nachEntlassung ? beginnAuswege(ergoBlanko)
            : ergoBg ? 'Bitte mit dem UV-Träger oder der verordnenden Praxis klären.'
              : 'Damit hat die Verordnung ihre Gültigkeit verloren — bitte mit der verordnenden Praxis klären.'),
          'behandlungsbeginn', quelleFrist);
      }
    } else if (frist && frist < heute) {
      melde(SCHWERE.warnung, 'FRIST_ABGELAUFEN',
        `Der späteste Behandlungsbeginn war der ${deDatum(frist)} (${fristText}). `
        + (!ergoBg && bereich === 'ergotherapie' && !spaetestens.nachEntlassung ? beginnAuswege(ergoBlanko)
          : ergoBg ? 'Bitte mit dem UV-Träger oder der verordnenden Praxis klären.'
            : 'Ohne begonnene Behandlung ist die Verordnung nicht mehr gültig.'),
        'ausstellungsdatum', quelleFrist);
    } else if (frist) {
      melde(SCHWERE.hinweis, 'FRIST_LAEUFT',
        `Behandlungsbeginn spätestens am ${deDatum(frist)} (${fristText}${dringlichText}).`,
        'ausstellungsdatum', quelleFrist);
    }

    if (ergoBg && !istBgLangzeit(vo)) {
      const gueltig = bgGueltigBis({ ausstellungsdatum: ausst });
      if (gueltig && heute > gueltig.bis) {
        melde(SCHWERE.warnung, 'BG_GUELTIGKEIT_ABGELAUFEN',
          `BG-Verordnung seit ${deDatum(gueltig.bis)} abgelaufen (Gültigkeit 2 Monate, ${bgBezugsText(gueltig.ersatzweise)}). Bitte mit dem UV-Träger klären.`,
          'ausstellungsdatum', quelleFrist);
      }
    }

    if (ergoBlanko && !ergoBg && !ohneFrist && istErgoBlankoDg(dg)) {
      const gBis = blankoGueltigBis(ausst);
      if (gBis) {
        if (heute > gBis) {
          melde(SCHWERE.warnung, 'BLANKO_ABGELAUFEN',
            `Die Blankoverordnung ist seit dem ${deDatum(gBis)} abgelaufen (höchstens 16 Wochen ab dem Tag nach der Ausstellung). Behandlungen danach zahlt die Kasse nicht.`,
            'ausstellungsdatum', 'Vertrag § 125a SGB V Ergotherapie, § 2 Abs. 2');
        } else {
          melde(SCHWERE.hinweis, 'BLANKO_GUELTIG_BIS',
            `Blankoverordnung gültig bis ${deDatum(gBis)} (16 Wochen ab dem Tag nach der Ausstellung).`,
            'ausstellungsdatum', 'Vertrag § 125a SGB V Ergotherapie, § 2 Abs. 2', { nur_hinweis: true });
        }
      }
    }
  }

  const blocker = befunde.filter(b => b.schwere === SCHWERE.blocker);
  const echteBefunde = befunde.filter(b => b.schwere !== SCHWERE.hinweis);

  return {
    ok: blocker.length === 0,
    sauber: echteBefunde.length === 0,
    befunde,
    geprueft,
    ungeprueft,
  };
}

/** Befunde nach Dringlichkeit zählen — für Knopfbeschriftung und Kurzurteil. */
export function zaehleBefunde(ergebnis) {
  const z = { blocker: 0, warnung: 0, hinweis: 0 };
  for (const b of ergebnis?.befunde || []) z[b.schwere] = (z[b.schwere] || 0) + 1;
  return z;
}

/**
 * Erste Position aus `heilmittel_items` (jsonb: `[{code, bezeichnung, anzahl,
 * massnahme}]`, siehe verordnung-detail.js) — der podologische Zweig führt die
 * Position dort, nicht in der Spalte `heilmittel_position`.
 */
export function erstePositionAusItems(items) {
  if (!Array.isArray(items) || !items.length) return '';
  const erste = items[0];
  return (typeof erste === 'string' ? erste : erste?.code) || '';
}

/**
 * Der Klartext des verordneten Heilmittels aus `heilmittel_items`.
 *
 * Die podologische Maske schreibt das verordnete Heilmittel AUSSCHLIESSLICH
 * dorthin; die Spalte `heilmittel` bleibt dann leer. Ohne diesen Rückgriff
 * meldete die Prüfung „Verordnetes Heilmittel fehlt" bei jeder Verordnung, die
 * über die Podologie-Abrechnung angelegt wurde — ein Blocker über eine
 * vollständig ausgefüllte Verordnung.
 */
function heilmittelAusItems(items) {
  if (!Array.isArray(items) || !items.length) return '';
  return items
    .map(i => (typeof i === 'string' ? i : (i?.bezeichnung || i?.code || '')))
    .filter(Boolean)
    .join(' · ');
}

/**
 * Eine GESPEICHERTE Verordnung (Zeile aus `prescriptions`, für Podologie nach
 * `ausTopf()`) in die Eingabeform von `pruefeVerordnung()` bringen.
 *
 * Herkunft: Ops-Kart #269 (05.09.2026). Bis dahin lief dieser Motor
 * ausschliesslich auf der Eingabemaske (`verordnung-pruefen-knopf.js`,
 * `lesenMuster13`/`lesenPodologie`) — für eine bereits gespeicherte Zeile gab
 * es keinen Weg zum selben Urteil. Diese Funktion ist genau der fehlende Weg,
 * damit Listen/Karten dasselbe Urteil zeigen können, ohne einen zweiten
 * Prüfmotor zu schreiben.
 *
 * Feldnamen bewusst gegen `db/SCHEMA.sql` geprüft, nicht geraten — insbesondere
 * `heilmittel_position` (eine Spalte, siehe CLAUDE.md-Warnung, kein
 * Tabellenname). `krankenkasse_ik` (Karten-IK) und `kostentraeger_ik` sind
 * zwei verschiedene Felder; geprüft wird die Karten-IK, ohne Rückgriff auf
 * den Kostenträger (30.09.2026) — Begründung unten am Feld.
 *
 * @param {object} row  Zeile aus `prescriptions` — physio roh, podo nach `ausTopf()`
 * @returns {object}  `vo` für `pruefeVerordnung()`
 */
/**
 * Die Angaben, an denen eine bestätigte Menge hängt. Ändert sich eine davon, ist wieder zu klären; das letzte Wort
 * hat der Server (api-backend/lib/mengen-klaerung.js). Zuerst benutzt: verordnung-pruefen-knopf.js.
 */
export function mengenStand(vo) {
  return JSON.stringify([Number(vo?.anzahl) || 0, String(vo?.frequenz || '').trim(), String(vo?.diagnosegruppe || '').trim().toUpperCase(), parseIcdList(vo?.icd)]);
}

export function voAusGespeicherterVerordnung(row) {
  const icd = Array.isArray(row?.icd10)
    ? row.icd10.filter(Boolean)
    : [row?.icd10, row?.icd10_2].filter(Boolean);

  return {
    bereich:            row?.therapie_bereich || '',
    icd,
    icdErst:            Array.isArray(row?.icd10) ? undefined : row?.icd10 || '',
    diagnosegruppe:     row?.diagnosegruppe || '',
    diagnosetext:       row?.diagnose_freitext || '',
    // Reihenfolge umgedreht (06.09.2026): `pat_leitsymptomatik` ist FREITEXT.
    // Er lief vorher durch `leitsymptomatikListe()`, das darin nach den
    // Buchstaben a/b/c/d sucht — „Hyperkeratose und pathologisches
    // Nagelwachstum" ergab so a) und c), also erfundene Kreuze. Das
    // angekreuzte Feld ist `leitsymptomatik` ('0010' / 'c' / 'DF-c'), der
    // Freitext gehört in sein eigenes Feld.
    leitsymptomatik:        row?.leitsymptomatik || '',
    leitsymptomatikFreitext: row?.pat_leitsymptomatik || '',
    heilmittel:         row?.heilmittel || heilmittelAusItems(row?.heilmittel_items),
    heilmittelPosition: row?.heilmittel_position || erstePositionAusItems(row?.heilmittel_items),
    heilmittelItems:    Array.isArray(row?.heilmittel_items) && row.heilmittel_items.length > 1 ? row.heilmittel_items : null,
    ergaenzendesHeilmittel: row?.ergaenzendes_heilmittel || '',
    ergaenzendEinheiten:    row?.ergaenzend_einheiten || null,
    ergaenzendPosition:     row?.ergaenzend_position || '',
    geburtsdatum:           row?.leads?.geburtsdatum || row?.geburtsdatum || '',
    blanko:                 row?.is_blanko === true,
    lhbKreuz:               row?.is_lhb_bvb ?? undefined,
    entlassmanagement:      row?.entlassmanagement ?? null,
    entlassungsdatum:       row?.entlassungsdatum || '',
    anzahl:             row?.anzahl_einheiten ?? row?.behandlungseinheiten,
    frequenz:           row?.frequenz || row?.therapiefrequenz || '',
    ausstellungsdatum:  row?.ausstellungsdatum || '',
    behandlungsbeginn:  behandlungsbeginnFuerPruefung(row, row?.prescription_sessions),
    folgeLetzterTermin: row?.folge_letzter_termin || '',   // Ergotherapie: ladeFolgeTermine(), nur für die Prüfung
    dringend:           row?.is_dringend === true || row?.dringend === true,
    // Beide Felder haben eine zweite, gleichwertige Fundstelle — und ohne sie
    // meldete der Motor an JEDER gespeicherten Verordnung einen Blocker
    // (Kemal, 06.09.2026: „hepsi hatalı gözüküyor"):
    //   • `prescriptions.versichertennummer` füllt nur die podologische Maske.
    //     Die Muster-13-Maske schreibt die Nummer an den Patienten
    //     (`leads.versichertennummer`, siehe verordnungPatientenAbgleich) —
    //     dort steht sie, dort wird sie gelesen.
    //   • `prescriptions.krankenkasse_ik` ist die Karten-IK (Mussfeld in
    //     SLGA/SLLA-FKT). Es gibt KEINEN Rückgriff auf `kostentraeger_ik` mehr
    //     (gkv-302, 30.09.2026): der DTA-Bau lehnt eine Verordnung ohne Karten-IK
    //     ab, also muss die Liste sie ebenfalls als fehlend zeigen.
    versichertennummer: row?.versichertennummer || row?.leads?.versichertennummer || '',
    kasseIk:            row?.krankenkasse_ik || '',
    arztLanr:           row?.doctor_lanr || row?.aerzte?.lanr || '',
    arztBsnr:           row?.doctor_bsnr || row?.aerzte?.bsnr || '',
    rezeptart:          row?.rezeptart || '',
    kasse:              row?.krankenkasse || row?.leads?.krankenkasse || '',
    mengeBestaetigt:    mengeBestaetigt(row),
  };
}
