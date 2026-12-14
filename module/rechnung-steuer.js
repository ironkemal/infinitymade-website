/**
 * rechnung-steuer.js — Umsatzsteuer auf der Patientenrechnung.
 *
 * Warum es dieses Modul gibt
 * ──────────────────────────
 * Bis zum 16.08.2026 kannte `invoices` keine einzige Steuerangabe. Das ging,
 * solange nur GKV-Zuzahlungen abgerechnet wurden — dort stellt sich die Frage
 * nicht. Mit Privat- und Selbstzahlerrechnungen stellt sie sich bei jeder
 * einzelnen Zeile.
 *
 * Die zwei Fragen, die nicht dieselbe sind
 * ────────────────────────────────────────
 *   `invoice_type`  → WER ZAHLT   (gkv | privat | selbstzahler)
 *   `ust_satz`      → WIE BESTEUERT (0 mit Befreiungsgrund | 19)
 *
 * Sie sind orthogonal (legal-de, 16.08.2026): eine kosmetische Fusspflege für
 * einen PKV-Patienten ist mit 19 % zu versteuern, eine medizinisch indizierte
 * Behandlung für einen Selbstzahler ist nach § 4 Nr. 14 a UStG steuerfrei.
 * Wer beides auf eine Spalte legt, produziert in beiden Richtungen Fehler.
 *
 * Massgeblich ist also nicht der Zahler, sondern das **therapeutische Ziel**
 * (BFH zur medizinischen Fusspflege). Deshalb fragt die Oberfläche nicht
 * „Selbstzahler?", sondern „medizinisch oder kosmetisch?" — eine Unterscheidung,
 * die der Podologe ohnehin täglich trifft (`podoloji`, 16.08.2026).
 *
 * Der Konsey-Vorbehalt bleibt gewahrt: die Software nimmt die Befreiung **nie
 * von selbst an**. Es gibt eine Vorauswahl, sie ist sichtbar, und sie wird mit
 * der Rechnung eingefroren (Konsey 2026-08-10, blinder Fleck 3).
 *
 * Preis-Semantik
 * ──────────────
 * `unit_price` bleibt der Brutto-Einzelpreis. Liegt ein eingegebener
 * `netto_einzelpreis` vor, geht dieser direkt in die Steuerberechnung ein.
 * Brutto-Eingaben und Altrechnungen nutzen den vorhandenen Bruttowert.
 *
 * Gerundet wird **je Steuersatz-Gruppe**, nicht je Zeile (legal-de): zeilenweise
 * Rundung summiert sich zu Cent-Abweichungen, die in einer Prüfung erklärt
 * werden müssen.
 */

// ── Steuerstatus der Praxis (Einstellungen) ─────────────────────────────────

/** Wortlaute, die als Steuerhinweis auf die Rechnung gedruckt werden. */
export const TAX_EXEMPT_OPTIONS = {
  '§4nr14a': 'Gemäß § 4 Nr. 14a UStG sind diese Leistungen von der Umsatzsteuer befreit.',
  '§4nr14b': 'Gemäß § 4 Nr. 14b UStG sind diese Leistungen von der Umsatzsteuer befreit.',
  '§19':     'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmer).',
  '19pct':   '',
};

export const TAX_EXEMPT_HINTS = {
  '§4nr14a': 'Für Physio-, Logo-, Ergo- und Podologiepraxen — heilkundliche Leistungen.',
  '§4nr14b': 'Für Kliniken und stationäre Einrichtungen.',
  '§19':     'Für Praxen, die die Kleinunternehmerregelung anwenden.',
  '19pct':   'Auf der Rechnung erscheint kein Steuerhinweis.',
  'custom':  'Freitext — genau so auf der Rechnung gedruckt.',
};

/** Steuersätze und Befreiungsgründe für die Zeilen. */
export const USt_REGELSATZ = 19;
export const BEFREIUNG_HEILBEHANDLUNG = '4_14a';

// ── Steuerstatus der Praxis ermitteln ───────────────────────────────────────

/**
 * Ist die Praxis Kleinunternehmer?
 *
 * § 19 schlägt auf der Rechnung alles andere: es wird kein Steuersatz und kein
 * Steuerbetrag ausgewiesen, nur der eine Hinweis (§ 34a UStDV). Ein zusätzlicher
 * § 4-Nr.-14a-Hinweis daneben wäre nicht falsch, aber verwirrend — deshalb
 * genau einer.
 *
 * Achtung, das gilt nur für den Ausdruck: buchhalterisch bleibt die
 * medizinisch/kosmetisch-Unterscheidung auch beim Kleinunternehmer relevant,
 * weil § 19 Abs. 2 UStG den steuerfreien Heilbehandlungsumsatz aus dem
 * Gesamtumsatz herausrechnet. Deshalb wird `ust_grund` auch dann pro Zeile
 * gespeichert, wenn er nicht gedruckt wird.
 */
/**
 * @param {Record<string, any> | null | undefined} profile
 * @returns {boolean}
 */
export function istKleinunternehmer(profile) {
  const note = (profile?.tax_exempt_note || '').trim();
  return note === TAX_EXEMPT_OPTIONS['§19'];
}

/**
 * @param {Record<string, any> | null | undefined} profile
 * @returns {'kleinunternehmer' | 'regel'}
 */
export function steuerStatusVon(profile) {
  return istKleinunternehmer(profile) ? 'kleinunternehmer' : 'regel';
}

// ── Vorauswahl: medizinisch oder kosmetisch ─────────────────────────────────

/**
 * Schlägt die Leistungsart aus dem klinischen Kontext vor.
 *
 * Nicht aus dem Zahler: ein Selbstzahler mit Diabetes-Diagnose erhält eine
 * Heilbehandlung, ein PKV-Patient kann Nagellack dazukaufen. Gibt es
 * irgendeinen medizinischen Anker — eine Verordnung, eine Diagnosegruppe, einen
 * ICD, einen Wagner-Grad — lautet der Vorschlag „medizinisch"; sonst
 * „kosmetisch" mit 19 %.
 *
 * Das ist ein Vorschlag, kein Automatismus: die Auswahl steht sichtbar auf dem
 * Rechnungsformular und wird mitgespeichert.
 *
 * @param {{ verordnung?: Record<string, any>, behandlung?: Record<string, any> }} [params]
 * @returns {'medizinisch'|'kosmetisch'}
 */
export function leistungsartVorschlag({ verordnung, behandlung } = {}) {
  const v = verordnung || {};
  const b = behandlung || {};
  const hatAnker =
    !!v.id ||
    !!v.diagnosegruppe ||
    (Array.isArray(v.icd10) ? v.icd10.length > 0 : !!v.icd10) ||
    !!b.diagnosegruppe ||
    (Array.isArray(b.hpnr_codes) ? b.hpnr_codes.length > 0 : false) ||
    b.wagner_grad != null;
  return hatAnker ? 'medizinisch' : 'kosmetisch';
}

/**
 * Vorschlag für die Leistungsart-Wahl im Rechnungseditor (Review 17.11.2026, Nachtrag zu P2-2).
 * Eine schon getroffene Wahl bleibt; „behalten" nur, wenn ALLE Zeilen bereits Steuerangaben
 * tragen (gespeicherte Rechnung). Frisch aus einer Verordnung übernommene Zeilen haben keine —
 * sonst übersprang das Speichern die Pflichtwahl und die Zeilen gingen ohne USt-Angabe raus.
 * @param {{ gewaehlt?: string|null, zeilen?: Array<Record<string, unknown>>, hatVerordnung?: boolean }} p
 * @returns {'medizinisch'|'kosmetisch'|'behalten'|'offen'}
 */
export function editorLeistungsartVorschlag({ gewaehlt, zeilen = [], hatVerordnung = false } = {}) {
  if (gewaehlt === 'medizinisch' || gewaehlt === 'kosmetisch') return gewaehlt;
  if (zeilen.length && zeilen.every(z => z?.ust_satz != null)) return 'behalten';
  return hatVerordnung ? 'medizinisch' : 'offen';
}

/**
 * Steuerangaben einer Zeile aus der Leistungsart.
 * @param {string} art
 */
export function zeilenSteuerVon(art) {
  return art === 'kosmetisch'
    ? { ust_satz: USt_REGELSATZ, ust_grund: null }
    : { ust_satz: 0, ust_grund: BEFREIUNG_HEILBEHANDLUNG };
}

// ── Berechnung ──────────────────────────────────────────────────────────────

/** @param {number} euro */
function inCent(euro) {
  const cent = euro * 100;
  const ganz = Math.round(cent);
  return ganz / 100 === euro ? ganz : cent;
}

/** @param {number} cent */
function rundeCent(cent) {
  const betrag = Math.abs(cent);
  const gerundet = Math.round(betrag + betrag * Number.EPSILON);
  return cent < 0 && gerundet !== 0 ? -gerundet : gerundet;
}

/**
 * Rechnet die Zeilen zu einer Steueraufschlüsselung zusammen.
 *
 * § 14 Abs. 4 Nr. 7 UStG verlangt das „nach Steuersätzen und einzelnen
 * Steuerbefreiungen aufgeschlüsselte Entgelt" — also je Gruppe eine eigene
 * Summenzeile, nicht nur einen Gesamtbetrag.
 *
 * Beim Kleinunternehmer entfällt die Aufschlüsselung: es gibt keinen
 * ausgewiesenen Steuerbetrag. Die Summe ist dann schlicht der Bruttobetrag.
 *
 * @param {Array<Record<string, any>>} lines [{quantity, unit_price(brutto), netto_einzelpreis?, ust_satz, ust_grund}]
 * @param {string} [steuerStatus] 'regel' | 'kleinunternehmer'
 * @returns {{tax_summary: Array<Record<string, any>>, netto:number, steuer:number, brutto:number}}
 */
export function berechneSteuer(lines, steuerStatus = 'regel') {
  const zeilen = Array.isArray(lines) ? lines : [];
  if (steuerStatus === 'kleinunternehmer') {
    const brutto = rundeCent(zeilen.reduce((summe, zeile) =>
      summe + Number(zeile.quantity ?? 1) * inCent(Number(zeile.unit_price) || 0), 0)) / 100;
    return {
      tax_summary: [{ satz: 0, grund: '19_kleinunternehmer', netto: brutto, steuer: 0, brutto }],
      netto: brutto,
      steuer: 0,
      brutto,
    };
  }

  // Gruppieren: gleicher Satz + gleicher Befreiungsgrund = eine Summenzeile.
  const gruppen = new Map();
  for (const l of zeilen) {
    const satz  = Number(l.ust_satz) || 0;
    const grund = satz === 0 ? (l.ust_grund || BEFREIUNG_HEILBEHANDLUNG) : null;
    const key = `${satz}::${grund || ''}`;
    const menge = Number(l.quantity ?? 1);
    // Ein Nettopreis in ganzen Cent ergibt nach dem Aufschlag eine exakte
    // Ganzzahl in Hundertstelcent. So bleibt z. B. 35,105 € am Rundungspunkt.
    const centHundertstel = l.netto_einzelpreis == null
      ? inCent(Number(l.unit_price) || 0) * 100
      : inCent(Number(l.netto_einzelpreis)) * (100 + satz);
    const g = gruppen.get(key) || { satz, grund, bruttoHundertstelCent: 0 };
    g.bruttoHundertstelCent += menge * centHundertstel;
    gruppen.set(key, g);
  }

  const tax_summary = [];
  let nettoCent = 0, steuerCent = 0, bruttoCent = 0;
  for (const g of gruppen.values()) {
    // Cent-Rundung pro Steuersatzgruppe. Die Summen bleiben in ganzen Cent.
    const brutto = rundeCent(g.bruttoHundertstelCent / 100);
    const netto = rundeCent(brutto * 100 / (100 + g.satz));
    const steuer = brutto - netto;
    tax_summary.push({ satz: g.satz, grund: g.grund, netto: netto / 100, steuer: steuer / 100, brutto: brutto / 100 });
    nettoCent += netto; steuerCent += steuer; bruttoCent += brutto;
  }

  tax_summary.sort((a, b) => a.satz - b.satz);
  return { tax_summary, netto: nettoCent / 100, steuer: steuerCent / 100, brutto: bruttoCent / 100 };
}

/**
 * Der Wortlaut, der auf die Rechnung gedruckt und mit ihr eingefroren wird.
 *
 * Eingefroren, weil `profiles.tax_exempt_note` sich ändern kann: wer den Text in
 * den Einstellungen anpasst, darf damit nicht rückwirkend Rechnungen aus dem
 * Vorjahr verändern (§ 146 Abs. 4 AO — der ursprüngliche Inhalt muss feststellbar
 * bleiben).
 *
 * @param {Record<string, any> | null | undefined} profile        aktuelles Praxisprofil
 * @param {Array<Record<string, any>>}  tax_summary    Rückgabe von berechneSteuer
 */
export function steuerhinweisText(profile, tax_summary) {
  if (istKleinunternehmer(profile)) return TAX_EXEMPT_OPTIONS['§19'];

  const hatBefreite = (tax_summary || []).some(g => Number(g.satz) === 0);
  if (!hatBefreite) return '';

  // Der Praxistext hat Vorrang — er kann bewusst abweichend formuliert sein
  // (Freitext-Option in den Einstellungen).
  const eigener = (profile?.tax_exempt_note || '').trim();
  return eigener || TAX_EXEMPT_OPTIONS['§4nr14a'];
}

// ── Leistungszeitraum ───────────────────────────────────────────────────────

/**
 * Ermittelt Leistungsdatum bzw. -zeitraum aus den Zeilen.
 *
 * § 14 Abs. 4 Nr. 6 UStG verlangt den Leistungszeitpunkt. § 31 Abs. 4 UStDV
 * lässt stattdessen den Kalendermonat zu — was aber nicht mehr trägt, wenn die
 * Behandlungen über einen Monatswechsel laufen. Deshalb steht das Datum an der
 * Zeile; von dort wird hier nur noch zusammengefasst.
 *
 * Bisher wurde der Zeitraum aus `prescription_sessions → bookings` gezogen und
 * blieb dadurch in der Podologie leer — der Bezug existierte in diesem Topf
 * nicht. Aus den Zeilen gelesen funktioniert es für beide Töpfe.
 *
 * @param {Array<Record<string, any>>} lines
 * @returns {{von:string|null, bis:string|null, gleich:boolean}}
 */
export function leistungszeitraum(lines) {
  // `leistungsdaten`: mehrere Behandlungstage in einer Position (Physio, Selbstzahler).
  const daten = (lines || []).flatMap(l => [l.leistungsdatum, ...(l.leistungsdaten || [])]).filter(Boolean).sort();
  if (!daten.length) return { von: null, bis: null, gleich: true };
  const von = daten[0], bis = daten[daten.length - 1];
  return { von, bis, gleich: von === bis };
}

// ── Auswahl „medizinisch / kosmetisch" am Rechnungsformular ─────────────────

/**
 * Verdrahtet die Leistungsart-Auswahl und schreibt sie in die Zeilen.
 *
 * Beim Kleinunternehmer bleibt die Zeile ausgeblendet: dort wird ohnehin keine
 * Steuer ausgewiesen, die Frage wäre eine Entscheidung ohne Wirkung. Der Grund
 * (`ust_grund`) wird trotzdem gesetzt — § 19 Abs. 2 UStG rechnet den
 * steuerfreien Heilbehandlungsumsatz aus dem Gesamtumsatz heraus, und wer die
 * Grenze reisst, braucht die Unterscheidung rückwirkend.
 *
 * @param {object} opts
 * @param {Record<string, any> | null | undefined} opts.profile      Praxisprofil
 * @param {string} [opts.vorschlag]    'medizinisch' | 'kosmetisch'
 * @param {() => Array<Record<string, any>>} [opts.getLines]   () => aktuelle Zeilen
 * @param {(zeilen: Array<Record<string, any>>) => void} [opts.onChange]   (zeilen) => void — nach dem Setzen aufgerufen
 */
export function mountLeistungsart({ profile, vorschlag, getLines, onChange }) {
  const wrap = document.getElementById('invLeistungsartWrap');
  const hint = document.getElementById('invLeistungsartHint');
  if (!wrap) return;

  const klein = istKleinunternehmer(profile);
  wrap.hidden = klein;

  const radios = wrap.querySelectorAll('input[name="invLeistungsart"]');
  const behalten = vorschlag === 'behalten';
  wrap.dataset.steuerBehalten = behalten ? '1' : '';
  const art = (vorschlag === 'offen' || behalten) ? '' : (vorschlag || 'medizinisch');
  radios.forEach(r => { /** @type {HTMLInputElement} */ (r).checked = (/** @type {HTMLInputElement} */ (r).value === art); });

  const anwenden = (/** @type {any} */ gewaehlt) => {
    const steuer = zeilenSteuerVon(gewaehlt);
    const zeilen = (getLines?.() || []).map(l => ({ ...l, ...steuer }));
    if (hint) {
      hint.textContent = klein ? ''
        : gewaehlt === 'kosmetisch'
          ? `Bruttopreise enthalten ${USt_REGELSATZ} % USt. Bei Nettopreisen kommt die Steuer hinzu.`
          : '→ steuerfrei nach § 4 Nr. 14a UStG';
    }
    onChange?.(zeilen);
  };

  radios.forEach(element => {
    const r = /** @type {HTMLInputElement} */ (element);
    r.onchange = () => { if (r.checked) anwenden(r.value); };
  });
  if (behalten) { if (hint) hint.textContent = 'Steuerangaben aus gespeicherten Positionen übernommen.'; }
  else if (art) anwenden(art);
  else if (hint) hint.textContent = 'Bitte Leistungsart wählen: medizinisch oder kosmetisch.';
}

// ── Einstellungen-Dropdown (aus dashboard.js hierher gezogen) ───────────────

/**
 * @param {string | null | undefined} savedValue
 */
export function initTaxExemptDropdown(savedValue) {
  const sel  = /** @type {HTMLSelectElement | null} */ (document.getElementById('setTaxExemptSelect'));
  const inp  = /** @type {HTMLInputElement | null} */ (document.getElementById('setTaxExempt'));
  const hint = document.getElementById('setTaxExemptHint');
  if (!sel || !inp || !hint) return;

  const applyOption = (/** @type {string} */ key) => {
    hint.textContent = (/** @type {Record<string, string>} */ (TAX_EXEMPT_HINTS))[key] || '';
    if (key === 'custom') { inp.style.display = ''; inp.focus(); }
    else { inp.style.display = 'none'; inp.value = (/** @type {Record<string, string>} */ (TAX_EXEMPT_OPTIONS))[key] ?? ''; }
  };

  let matchedKey = 'custom';
  if (!savedValue || savedValue === '') {
    // Kein gespeicherter Wert heisst „noch nicht entschieden" — dann wird die
    // Befreiung NICHT vorausgewählt (Konsey 2026-08-10: die Software nimmt die
    // Steuerbefreiung nicht von selbst an). Der Regelsatz ist der sichere Start.
    matchedKey = '19pct';
  } else {
    for (const [k, v] of Object.entries(TAX_EXEMPT_OPTIONS)) {
      if (v === savedValue) { matchedKey = k; break; }
    }
  }
  sel.value = matchedKey;
  if (matchedKey === 'custom') { inp.value = savedValue || ''; inp.style.display = ''; }
  else { inp.value = (/** @type {Record<string, string>} */ (TAX_EXEMPT_OPTIONS))[matchedKey] || ''; inp.style.display = 'none'; }
  hint.textContent = (/** @type {Record<string, string>} */ (TAX_EXEMPT_HINTS))[matchedKey] || '';

  sel.addEventListener('change', () => applyOption(sel.value));
}

export function getTaxExemptValue() {
  const sel = /** @type {HTMLSelectElement | null} */ (document.getElementById('setTaxExemptSelect'));
  const inp = /** @type {HTMLInputElement | null} */ (document.getElementById('setTaxExempt'));
  if (!sel) return '';
  if (sel.value === 'custom') return (inp?.value || '').trim();
  if (sel.value === '19pct') return '';
  return (/** @type {Record<string, string>} */ (TAX_EXEMPT_OPTIONS))[sel.value] || '';
}
