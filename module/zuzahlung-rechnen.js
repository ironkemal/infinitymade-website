/**
 * zuzahlung-rechnen.js — die Zuzahlung EINMAL rechnen, im Browser.
 *
 * Warum es diese Datei gibt (31.08.2026)
 * ──────────────────────────────────────
 * Die Zuzahlung wurde im Frontend an zwei Stellen ausgerechnet, mit denselben
 * vier Zeilen, doppelt hingeschrieben: in der Auswahlliste des §302-Assistenten
 * und noch einmal in der Taxierung. Beide rechneten mit `rx.anzahl_einheiten` —
 * der VERORDNETEN Menge.
 *
 * Der Backend-Weg (`api-backend/billing/zuzahlung/calculator.js`, und damit die
 * gedruckte Zuzahlungsrechnung wie die DTA-Datei) rechnet dagegen mit den
 * tatsächlich ERBRACHTEN Sitzungen (`prescription_sessions.status = 'done'`).
 *
 * Solange der Patient alle sechs Einheiten wahrnimmt, fällt das nicht auf.
 * Bricht er nach der dritten ab, zeigen Assistent und Rechnung verschiedene
 * Beträge für dieselbe Verordnung — und Beta-1 rechnet den richtigen von Hand
 * aus. Genau das ist die Ops-Karte „Zuzahlung bei Abbruch anpassbar machen".
 *
 * Diese Datei ist ab jetzt die einzige Zuzahlungsrechnung im Browser.
 *
 * Warum trotzdem zwei Implementierungen im Repo
 * ─────────────────────────────────────────────
 * Das Backend läuft in einem eigenen Container. Dessen Dockerfile listet die
 * kopierten Verzeichnisse einzeln auf (`COPY billing ./billing` …, es gibt kein
 * `COPY . .`), `module/` ist nicht dabei und kann es nicht sein — der Ordner
 * gehört zum Vercel-Frontend. Ein gemeinsames Modul ist also nicht möglich,
 * ohne eines der beiden Deployments umzubauen.
 *
 * Statt das zu verstecken, ist die Doppelung ANGENAGELT: `zuzahlung-rechnen.test.js`
 * importiert beide Implementierungen und vergleicht sie Fall für Fall. Läuft eine
 * der beiden weg, fällt `npm test` um. Eine Doppelung, die ein Test bewacht, ist
 * etwas anderes als eine Doppelung, die niemand kennt.
 *
 * ⚠️ Diese Datei ist bewusst eine SPIEGELUNG, keine Verbesserung. Wo der
 * Calculator eine offene Frage hat, hat sie diese Datei auch — siehe die
 * Anmerkung zur Pauschale unten. Zwei Antworten auf dieselbe Frage wären
 * schlimmer als eine ungeklärte.
 */
import { aufZulaessigeMenge } from './sitzung-abgleich.js?v=20261226s3';

/** Kaufmännische Rundung auf zwei Stellen — identisch zu calculator.js `r2`. */
const r2 = (v) => Math.round((+v + Number.EPSILON) * 100) / 100;

/**
 * Verordnungsblattgebühr je Stichtag — Spiegel von BLATTGEBUEHR_STAFFEL /
 * blattgebuehrFuer() in api-backend/billing/zuzahlung/calculator.js (Paritätstest).
 * § 61 Satz 3 SGB V i. d. F. BGBl. 2026 I Nr. 228 (wissensbank W-43): 15 € ab
 * 01.01.2027, Stichtag ERSTER Behandlungstag der Verordnung (Ops #415).
 */
export const BLATTGEBUEHR_STAFFEL = Object.freeze([
  Object.freeze({ ab: '0000-01-01', betrag: 10.00 }),
  Object.freeze({ ab: '2027-01-01', betrag: 15.00 }),
]);

const BERLIN_TAG = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Kalendertag JJJJ-MM-TT (Europe/Berlin) aus Date / Zeitstempel / ISO-Tag; sonst null. @param {unknown} x */
export function kalendertag(x) {
  if (x instanceof Date) return Number.isNaN(x.getTime()) ? null : BERLIN_TAG.format(x);
  if (typeof x !== 'string') return null;
  const s = x.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s.slice(0, 10) : BERLIN_TAG.format(d);
  }
  return null;
}

/** Frühester Kalendertag einer Liste; leer → null. @param {Iterable<unknown>} daten */
export function ersterBehandlungstagAus(daten) {
  let erster = null;
  for (const d of daten || []) {
    const t = kalendertag(d);
    if (t && (erster === null || t < erster)) erster = t;
  }
  return erster;
}

const HEUTE = () => BERLIN_TAG.format(new Date());

/**
 * Ist der Patient an diesem Tag zuzahlungsfrei (Befreiungsnachweis oder unter 18)? Spiegel von befreiungsgrundJeTag()
 * in api-backend/billing/zuzahlung/tagesstatus.js — Regel und Begründung dort, Parität in zuzahlung-tage.test.js.
 * Ohne geladene Nachweise (`rx.befreiungen`, ladeBefreiungen in zuzahlung-befreiung.js) gilt das Kennzeichen der
 * Verordnung für alle Tage.
 * @param {any} rx  Zeile mit `befreiungen`, `ausstellungsdatum`, `zuzahlung_befreit`, optional `leads.geburtsdatum`
 * @returns {(tag: string|null) => boolean}
 */
export function befreitAm(rx) {
  const nachweise = Array.isArray(rx?.befreiungen) ? rx.befreiungen : null;
  const gilt = (tag) => nachweise.some(b => Number(b.jahr) === Number(tag.slice(0, 4)) && b.befreit_ab <= tag && (b.befreit_bis == null || tag <= b.befreit_bis));
  const ausst = kalendertag(rx?.ausstellungsdatum);
  const nurKennzeichen = !!rx?.zuzahlung_befreit && (!nachweise || !((ausst && gilt(ausst))
    || nachweise.some(b => b.befreit_bis == null && (!ausst || b.befreit_ab <= ausst))));
  const geb = kalendertag(rx?.leads?.geburtsdatum);
  return (tag) => {
    if (!tag) return nurKennzeichen;
    if (geb && Number(tag.slice(0, 4)) - Number(geb.slice(0, 4)) - (tag.slice(5) < geb.slice(5) ? 1 : 0) < 18) return true;
    if (!nachweise) return nurKennzeichen;
    return gilt(tag) || (nurKennzeichen && (!ausst || tag.slice(0, 4) === ausst.slice(0, 4)));
  };
}

/**
 * Erster Behandlungstag samt Beginn im alten Programm — Spiegel der gleichnamigen Backend-Funktion (H2).
 * `behandlungsstart` heißt die Spalte `behandlungsbeginn` nach ausTopf().
 * @param {any} rx @param {Iterable<unknown>} tage @param {string} [heute]
 */
export function ersterBehandlungstagDerVerordnung(rx, tage, heute = HEUTE()) {
  const beginn = kalendertag(rx?.behandlungsbeginn ?? rx?.behandlungsstart);
  const ausst = kalendertag(rx?.ausstellungsdatum);
  return ersterBehandlungstagAus([beginn && beginn <= heute && (!ausst || beginn >= ausst) ? beginn : null, ...tage]);
}

/**
 * Ops #418 (gkv-302 09.12.2026): Übernommene Podologie-Verordnung (Altsystem-Import)
 * ohne nachgetragene Altsystem-Tage, deren erster Praxura-Tag ab 01.01.2027 liegt —
 * der echte erste Behandlungstag lag dann evtl. noch 2026 (10 € statt 15 €). Praxura
 * kennt ihn erst, wenn die Tage mit „Aus Altsystem übernommen" nachgetragen sind.
 * Erkennungszeichen wie istAltsystemVerordnung() in podologie-abrechnung.js
 * (Hinweis des Imports) oder ein Altsystem-Zuzahlungsvermerk (Migration 0086).
 * @param {object} vord @param {Array<{behandlungsdatum?:string, herkunft?:string}>} behs
 * @param {string|null} ersterTag @param {number} pauschale
 * @returns {string|null}
 */
export function altsystemBlattgebuehrHinweis(vord, behs, ersterTag, pauschale) {
  const uebernommen = /Aus Altsystem übernommen/.test(String(vord?.hinweise || '')) || vord?.zuzahlung_altsystem_eur != null;
  if (!uebernommen || !(pauschale > 0) || !ersterTag || ersterTag < '2027-01-01') return null;
  if ((behs || []).some(b => b?.herkunft === 'altsystem')) return null;
  const ausst = kalendertag(vord?.ausstellungsdatum);
  if (ausst && ausst >= '2027-01-01') return null;
  return 'Aus dem Altsystem übernommen: Begann die Behandlung noch 2026, beträgt die Verordnungspauschale 10 € statt 15 €. Bitte die Tage aus dem Altsystem nachtragen („Aus Altsystem übernommen“), dann rechnet Praxura richtig.';
}

/** Höchstbetrag der Blattgebühr; ohne ersten Behandlungstag gilt heute (Berlin). @param {unknown} [ersterBehandlungstag] */
export function blattgebuehrFuer(ersterBehandlungstag) {
  const tag = kalendertag(ersterBehandlungstag) || BERLIN_TAG.format(new Date());
  let betrag = BLATTGEBUEHR_STAFFEL[0].betrag;
  for (const st of BLATTGEBUEHR_STAFFEL) if (st.ab <= tag) betrag = st.betrag;
  return betrag;
}

/**
 * Welche Einheitenzahl geht in die Rechnung ein?
 *
 * Die Reihenfolge ist die Antwort auf den Abbruch-Fall und bildet den
 * Backend-Rückfall nach (`abrechnung.routes.js`: liegt keine erbrachte Sitzung
 * vor, wird mit `anzahl_einheiten` gerechnet):
 *
 *   1. Eine erfasste Korrektur schlägt alles — ein Mensch hat hingesehen.
 *      Auch die 0 gilt hier: „gar nichts erbracht" ist eine Aussage.
 *   2. Sonst die erbrachten Sitzungen, sobald welche dokumentiert sind.
 *   3. Sonst die verordnete Menge. Das ist die Schätzung, mit der eine frisch
 *      angelegte Verordnung startet, bevor die erste Sitzung gelaufen ist.
 *
 * @param {object} opts
 * @param {number} opts.verordnet        prescriptions.anzahl_einheiten
 * @param {number|null} [opts.erbracht]  Anzahl Sitzungen mit status = 'done'
 * @param {number|null} [opts.korrektur] Von Hand gesetzte Einheitenzahl
 * @returns {number}
 */
export function wirksameEinheiten({ verordnet, erbracht = null, korrektur = null }) {
  if (Number.isFinite(korrektur) && korrektur >= 0) return Math.floor(korrektur);
  if (Number.isFinite(erbracht) && erbracht > 0) return Math.floor(erbracht);
  const v = Number(verordnet);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/**
 * Zuzahlung einer Verordnung.
 *
 * Regel (§ 32 Abs. 2 i. V. m. § 61 SGB V, HeilM-RL):
 *   10 % je Heilmitteleinheit + Verordnungspauschale JE VERORDNUNG (10,00 €, ab 01.01.2027 15,00 €).
 *
 * Die Pauschale hängt an der Verordnung, nicht an der Sitzung — sie wird beim
 * Abbruch also NICHT anteilig gekürzt. Weniger Sitzungen senken nur den
 * prozentualen Teil. Gedeckelt ist sie auf das, was vom Bruttobetrag nach dem
 * Prozentanteil übrig bleibt; der Patient zahlt nie mehr als die Leistung wert
 * ist.
 *
 * @param {object} opts
 * @param {number} opts.einheiten             Wirksame Einheiten (s. wirksameEinheiten)
 * @param {number} opts.preisProEinheit       Bruttopreis je Einheit
 * @param {number|null} [opts.zuzahlungProEinheit] Katalogbetrag je Einheit.
 *        `null` ⇒ Position unbekannt, Ersatzrechnung mit 10 % vom Brutto.
 * @param {boolean} [opts.positionFrei]       Position ist zuzahlungsfrei (KG-ZNS
 *        Kinder, Bericht, 78220/78530 …) ⇒ kein Prozentanteil.
 * @param {boolean} [opts.befreit]            Befreiung / unter 18 / privat ⇒ alles 0.
 * @returns {{brutto:number, prozent:number, pauschale:number, gesamt:number, befreit:boolean}}
 */
export function berechneZuzahlung({
  einheiten,
  preisProEinheit,
  zuzahlungProEinheit = null,
  positionFrei = false,
  befreit = false,
  ersterBehandlungstag = null,
}) {
  const n = Math.max(0, Math.floor(Number(einheiten) || 0));
  const preis = Number(preisProEinheit) || 0;

  // n gleiche Posten — das ist der Sonderfall der allgemeinen Rechnung unten.
  // Vorher stand die Formel hier ein zweites Mal; sie steht jetzt nur noch an
  // einer Stelle, damit die Podologie (mehrere verschiedene Positionen je
  // Verordnung) nicht ihren eigenen Rechenweg bekommt.
  const posten = Array.from({ length: n }, () => ({
    preis,
    zuzahlung: positionFrei ? null : zuzahlungProEinheit,
    frei: positionFrei,
  }));

  return berechneZuzahlungAusPosten({ posten, befreit, ersterBehandlungstag });
}

/**
 * Zuzahlung aus einer Liste einzelner Posten.
 *
 * Spiegelt `calcAbrechnungsfallZuzahlung` aus dem Backend-Calculator: dort ist
 * ein „Posten" ein Eintrag in `sessions` mit eigenem Preis und eigener
 * Positions-Zuzahlung. Für Physio ist das n-mal dieselbe Position; in der
 * Podologie stehen an einem Behandlungstag mehrere VERSCHIEDENE Positionen
 * (78010 Behandlung + 78030 Befundung), jede mit eigenem Katalogbetrag.
 * Genau deshalb reicht dort „Preis × Einheiten" nicht.
 *
 * Anlass: Beta-1, 31.08.2026 — „dass er die Summe schon automatisch ausrechnet".
 *
 * @param {object} opts
 * @param {Array<{preis:number, zuzahlung:number|null, frei?:boolean}>} opts.posten
 *        `zuzahlung: null` heisst NICHT „frei", sondern „unbekannt" ⇒ 10 %
 *        Ersatzrechnung. Zuzahlungsfrei wird über `frei: true` gesagt — dieselbe
 *        Dreiteilung wie in `resolvePositionZuzahlung` (Position gefunden mit
 *        Betrag · gefunden und frei · gar nicht gefunden).
 * @param {boolean} [opts.befreit]
 * @param {unknown} [opts.ersterBehandlungstag] Stichtag der Blattgebühr (10 € / ab 2027 15 €)
 * @returns {{brutto:number, prozent:number, pauschale:number, gesamt:number, befreit:boolean}}
 */
export function berechneZuzahlungAusPosten({ posten, befreit = false, ersterBehandlungstag = null, pauschaleFrei = false }) {
  const liste = Array.isArray(posten) ? posten : [];
  const brutto = r2(liste.reduce((s, p) => s + (Number(p?.preis) || 0), 0));

  if (befreit) {
    return { brutto, prozent: 0, pauschale: 0, gesamt: 0, befreit: true };
  }

  // Je Posten runden und dann summieren — nicht summieren und dann runden.
  // Der Calculator tut es genauso (`calcSessionZuzahlung` je Sitzung, dann Summe);
  // bei halben Cents je Einheit laufen die beiden Reihenfolgen auseinander.
  // `pflichtigBrutto` = Preise der Posten, die wirklich zuzahlungspflichtig sind (nicht frei, Zuzahlung > 0) —
  // genau wie im Backend (calcAbrechnungsfallZuzahlung), Paritätstest module/zuzahlung-rechnen.test.js.
  let prozent = 0;
  let pflichtigBrutto = 0;
  for (const p of liste) {
    const preis = Number(p?.preis) || 0;
    const zu = p?.frei ? 0 : (p?.zuzahlung != null ? r2(p.zuzahlung) : r2(preis * 0.10));
    prozent = r2(prozent + zu);
    if (!p?.frei && zu > 0) pflichtigBrutto = r2(pflichtigBrutto + preis);
  }

  // Die Verordnungspauschale (10 € / ab 01.01.2027 15 €) hängt an der Verordnung und an zuzahlungspflichtigen Kosten (§ 61 Satz 3 SGB V; Verträge § 8 Abs. 1: Zuzahlung nur
  // bis zur Höhe der Kosten der erbrachten Therapie). Eine Verordnung, die NUR aus zuzahlungsfreien Positionen besteht, löst sie nicht aus
  // (gkv-302 11.11.2026). Gedeckelt auf das pflichtige Brutto minus Prozentanteil — wie das Backend. Bei gemischten Verordnungen ist das die
  // vorsichtige Variante (erhebt eher zu wenig als zu viel); eine ausdrückliche Quelle dafür fehlt. Wer das ändert, ändert BEIDE Dateien und
  // fragt vorher `gkv-302` — es ist bares Geld je Verordnung.
  const pauschale = pauschaleFrei ? 0 : Math.max(0, Math.min(blattgebuehrFuer(ersterBehandlungstag), r2(pflichtigBrutto - prozent)));

  return { brutto, prozent, pauschale, gesamt: r2(prozent + pauschale), befreit: false };
}

/**
 * Einheiten je erbrachter Sitzung wie im Server (physio-leistungszeilen.js): Doppelbehandlung zählt zwei, nie über die
 * verordnete Menge, mindestens eine. Warum: Die Anzeige zählte Termine und war bei Doppelbehandlung zu niedrig.
 * Zuerst benutzt: zuzahlungFuerRezept().
 * @param {any} rx @param {any[]} sitzungen erbracht @returns {number[]}  in der Reihenfolge von `sitzungen`
 */
function einheitenJeSitzung(rx, sitzungen) {
  const items = Array.isArray(rx?.heilmittel_items) && rx.heilmittel_items.some(it => it?.einheiten != null) ? rx.heilmittel_items : null;
  const verbraucht = [];
  const einheiten = new Map();
  for (const s of [...sitzungen].sort((a, b) => String(a.done_at || '').localeCompare(String(b.done_at || '')))) {
    const i = items ? Number(s.heilmittel_index ?? 0) : 0;
    const it = items ? items[i] : rx;
    const rest = (Number(items ? it?.einheiten : rx?.vorrangig_einheiten || rx?.anzahl_einheiten) || Infinity) - (verbraucht[i] || 0);
    // Doppelbehandlung über der Menge zählt 0, wie der Server sie nicht zählt. Ohne Doppelbehandlung bleibt ein Termin eine Einheit.
    const n = it?.doppelbehandlung ? Math.max(0, Math.min(2, rest)) : 1;
    verbraucht[i] = (verbraucht[i] || 0) + n;
    einheiten.set(s, n);
  }
  return sitzungen.map(s => einheiten.get(s));
}

/**
 * Adapter für die Oberfläche: eine `prescriptions`-Zeile plus die aufgelöste
 * Katalogposition ergeben den anzuzeigenden Betrag.
 *
 * Der Sinn liegt in der Zeile mit `status === 'done'`: dieselbe Bedingung, die
 * das Backend für die gedruckte Rechnung und die DTA-Datei benutzt. Solange
 * jeder Aufrufer sie selbst hinschrieb, stand es einmal richtig und zweimal
 * falsch im Code.
 *
 * Erwartet die Zeile mit eingebetteten `prescription_sessions` — ohne sie ist
 * `erbracht` null und es gilt die verordnete Menge, wie im Backend auch.
 *
 * @param {object} verordnung  prescriptions-Zeile
 * @param {object|null} position  Katalogtreffer ({preis, zuzahlung, zuzahlung_frei})
 * @returns {{brutto:number, prozent:number, pauschale:number, gesamt:number,
 *           befreit:boolean, einheiten:number, erbracht:number, verordnet:number}}
 */
export function zuzahlungFuerRezept(verordnung, position, opt = {}) {
  const rx = aufZulaessigeMenge(verordnung);
  const sitzungen = (rx?.prescription_sessions || []).filter(s => s?.status === 'done');
  const gemeldet = Number.isFinite(opt.erbracht) ? opt.erbracht : (Number.isFinite(rx?.erbracht) ? rx.erbracht : sitzungen.length);
  const erbracht = rx === verordnung ? gemeldet : Math.min(gemeldet, rx.anzahl_einheiten);   // Mengendeckel (Logopädie)
  // Physio/Ergo: voller Betrag ab dem ersten Termin (Verträge § 8; Ops #419) — die Menge bleibt die verordnete,
  // nur der Stichtag der Blattgebühr kommt weiter aus den erbrachten Sitzungen. Verbindlich rechnet der Server
  // (billing/zuzahlung/verordnung-soll.js); hier entsteht die Anzeige, bis seine Antwort da ist.
  const gezaehlt = opt.volleMenge ? 0 : erbracht;
  // Gerechnet wird in Einheiten, nicht in Terminen. Ohne eingebettete Sitzungen gilt die Doppelbehandlung der Verordnung.
  const je = einheitenJeSitzung(rx, sitzungen);
  const gezaehlteEinheiten = gezaehlt <= sitzungen.length ? je.slice(0, gezaehlt).reduce((a, n) => a + n, 0)
    : rx?.doppelbehandlung ? Math.min(gezaehlt * 2, Number(rx.anzahl_einheiten) || Infinity) : gezaehlt;
  const einheiten = wirksameEinheiten({ verordnet: rx?.anzahl_einheiten, erbracht: gezaehlteEinheiten });
  const hasItems = Array.isArray(rx?.heilmittel_items) && rx.heilmittel_items.length > 1;
  const ersterTag = ersterBehandlungstagDerVerordnung(rx, sitzungen.map(x => x?.done_at));

  // Mit geladenen Befreiungsnachweisen: jede erbrachte Sitzung nach dem Status an ihrem Tag (H1).
  if (Array.isArray(rx?.befreiungen) && gezaehlt > 0 && gezaehlt === sitzungen.length) {
    const freiAm = befreitAm(rx);
    const posten = sitzungen.flatMap((s, n) => {
      const it = hasItems ? (rx.heilmittel_items[s.heilmittel_index ?? 0] || rx.heilmittel_items[0]) : null;
      const p = it && typeof opt.findePosition === 'function' ? opt.findePosition(it.code || rx.heilmittel_position) : position;
      return Array(je[n]).fill({ preis: p?.preis || 0, zuzahlung: p?.zuzahlung ?? null, frei: !!(p?.zuzahlung_frei || p?.frei), tagFrei: freiAm(kalendertag(s.done_at)) });
    });
    const betrag = berechneZuzahlungAusPosten({
      posten: posten.map(p => ({ ...p, frei: p.frei || p.tagFrei })), befreit: posten.every(p => p.tagFrei),
      ersterBehandlungstag: ersterTag, pauschaleFrei: freiAm(ersterTag),
    });
    return { ...betrag, einheiten, erbracht, verordnet: Number(rx?.anzahl_einheiten) || 0 };
  }

  if (hasItems && typeof opt.findePosition === 'function') {
    const posten = [];
    if (gezaehlt > 0 && sitzungen.length > 0) {
      for (const [n, s] of sitzungen.entries()) {
        const idx = s.heilmittel_index ?? 0;
        const it = rx.heilmittel_items[idx] || rx.heilmittel_items[0];
        const p = opt.findePosition(it?.code || rx.heilmittel_position);
        for (let i = 0; i < je[n]; i++) posten.push({
          preis: p?.preis || 0,
          zuzahlung: p?.zuzahlung ?? null,
          frei: !!(p?.zuzahlung_frei || p?.frei),
        });
      }
    } else if (gezaehlt > 0) {
      let remaining = gezaehlteEinheiten;
      for (const it of rx.heilmittel_items) {
        const count = Math.min(remaining, it.einheiten || 0);
        const p = opt.findePosition(it?.code || rx.heilmittel_position);
        for (let i = 0; i < count; i++) {
          posten.push({
            preis: p?.preis || 0,
            zuzahlung: p?.zuzahlung ?? null,
            frei: !!(p?.zuzahlung_frei || p?.frei),
          });
        }
        remaining -= count;
        if (remaining <= 0) break;
      }
    } else {
      for (const it of rx.heilmittel_items) {
        const count = it.einheiten || 0;
        const p = opt.findePosition(it?.code || rx.heilmittel_position);
        for (let i = 0; i < count; i++) {
          posten.push({
            preis: p?.preis || 0,
            zuzahlung: p?.zuzahlung ?? null,
            frei: !!(p?.zuzahlung_frei || p?.frei),
          });
        }
      }
    }
    const betrag = berechneZuzahlungAusPosten({ posten, befreit: !!rx?.zuzahlung_befreit, ersterBehandlungstag: ersterTag });
    return { ...betrag, einheiten, erbracht, verordnet: Number(rx?.anzahl_einheiten) || 0 };
  }

  const betrag = berechneZuzahlung({
    einheiten,
    preisProEinheit: position?.preis || 0,
    zuzahlungProEinheit: position?.zuzahlung ?? null,
    positionFrei: !!(position?.zuzahlung_frei || position?.frei),
    befreit: !!rx?.zuzahlung_befreit,
    ersterBehandlungstag: ersterTag,
  });
  return { ...betrag, einheiten, erbracht, verordnet: Number(rx?.anzahl_einheiten) || 0 };
}

/**
 * Adapter für den Podologie-Topf: eine `verordnungen`-Zeile plus ihre
 * dokumentierten Behandlungen ergeben Summe und Zuzahlung.
 *
 * Beta-1, 31.08.2026: „so hinbekommen, dass die Daten direkt auch mit dieser
 * Datenbank verbunden sind und dass er die Summe schon automatisch ausrechnet."
 * Gemeint ist der Kontrollblick VOR der Abrechnung: kommen an einem Tag
 * podologische Behandlung und Befundung zusammen, stand der Gesamtbetrag
 * bisher nirgends.
 *
 * Anders als im Physio-Topf wird hier NICHT über Einheiten gerechnet, sondern
 * über die tatsächlich dokumentierten Positionen — `podologie_behandlungen`
 * entsteht erst beim Behandeln und trägt die erbrachten HPNR-Codes. Das ist
 * derselbe Weg, den das Backend beim Aufbau der DTA-Positionen geht
 * (`mapVerordnungToDtaShape`: Behandlung × `hpnr_codes` flachklopfen).
 *
 * @param {object} vord   Verordnung; Befreiung je Leistungstag, wenn `befreiungen` geladen ist (befreitAm)
 * @param {Array}  behandlungen  Zeilen aus `podologie_behandlungen`
 * @param {(code:string, datum:string) => ({preis:number, zuzahlung:number|null, label?:string}|null)} findePosition
 *        Katalogauflösung zum Behandlungsdatum. Der Katalog wird bewusst NICHT
 *        hier geladen: diese Datei bleibt rein rechnend und damit testbar gegen
 *        den Backend-Calculator.
 * @returns {{brutto:number, prozent:number, pauschale:number, gesamt:number,
 *           befreit:boolean, zeilen:Array, unbekannt:Array<string>}}
 */
export function zuzahlungFuerPodoVerordnung(vord, behandlungen, findePosition) {
  // Stornierte Behandlungen erzeugen keine Zuzahlung — die Leistung gilt als
  // nicht erbracht (Migration 0026). Zweite Tür: die Leseorte filtern schon,
  // aber aus dieser Funktion fällt ein Geldbetrag heraus.
  const behs = (Array.isArray(behandlungen) ? behandlungen : []).filter(b => !b?.storniert_am);
  const posten = [];
  const proCode = new Map();
  const unbekannt = new Set();
  const freiAm = befreitAm(vord);

  for (const b of behs) {
    const tagFrei = freiAm(kalendertag(b?.behandlungsdatum));
    const codes = Array.isArray(b?.hpnr_codes) ? b.hpnr_codes.filter(Boolean) : [];
    for (const rohCode of codes) {
      const code = String(rohCode);
      const pos = findePosition ? findePosition(code, b?.behandlungsdatum) : null;
      if (!pos) unbekannt.add(code);

      const preis = Number(pos?.preis) || 0;
      // `zuzahlung: null` bei GEFUNDENER Position heisst zuzahlungsfrei
      // (78220, 78530). Bei nicht gefundener Position heisst es „unbekannt"
      // und die 10-%-Ersatzrechnung greift — die Unterscheidung stammt aus
      // `resolvePositionZuzahlung` und ist bares Geld für den Patienten.
      posten.push({ preis, zuzahlung: pos ? pos.zuzahlung : null, frei: tagFrei || (!!pos && pos.zuzahlung == null) });

      const vorher = proCode.get(code) || { code, label: pos?.label || '', anzahl: 0, einzelpreis: preis, summe: 0, unbekannt: !pos };
      vorher.anzahl += 1;
      vorher.summe = r2(vorher.summe + preis);
      proCode.set(code, vorher);
    }
  }

  const tage = behs.map(b => kalendertag(b?.behandlungsdatum));
  const ersterTag = ersterBehandlungstagDerVerordnung(vord, tage);
  const betrag = berechneZuzahlungAusPosten({
    posten, befreit: tage.length ? tage.every(freiAm) : freiAm(null),
    ersterBehandlungstag: ersterTag, pauschaleFrei: freiAm(ersterTag),
  });
  const hinweisBlattgebuehr = altsystemBlattgebuehrHinweis(vord, behs, ersterTag, betrag.pauschale);
  return { ...betrag, zeilen: [...proCode.values()], unbekannt: [...unbekannt], hinweisBlattgebuehr };
}

/**
 * Was ist nach einer Korrektur zu viel bezahlt?
 *
 * `ist` ist der Kassenbuch-Saldo (Zuzahlungen positiv, Stornos negativ,
 * `saldoJeRezept()` im Backend). Wird das Soll gesenkt, nachdem der Patient
 * schon gezahlt hat, entsteht die Differenz als Guthaben.
 *
 * Bewusst kein Vorzeichenspiel: ein negatives Ergebnis ist kein Guthaben,
 * sondern eine Restforderung, und die gehört ins Mahnwesen, nicht hierher.
 *
 * @param {object} opts
 * @param {number} opts.soll  Neuer geforderter Betrag
 * @param {number} opts.ist   Bereits gebuchter Betrag
 * @returns {number} Guthaben in EUR, nie negativ
 */
export function guthabenAus({ soll, ist }) {
  const diff = r2((Number(ist) || 0) - (Number(soll) || 0));
  return diff > 0 ? diff : 0;
}

/**
 * Darf der Zuzahlungsbetrag dieser Verordnung noch geändert werden?
 *
 * Zwei Signale, und das erste ist das härtere:
 *
 *   1. `belegnummer` — wird bei der DTA-Erzeugung EINMAL vergeben und danach nie
 *      wieder angefasst (Anlage 1 TP5 V21 Kap. 7.3). Leer heisst: war noch nie
 *      in einer Kassendatei. Statusfelder lassen sich zurücksetzen, diese Nummer
 *      nicht — deshalb ist sie das verlässlichere Signal.
 *   2. `abrechnung_status` — dasselbe Tor, das schon der Positionswechsel
 *      benutzt (`abrechnung.routes.js`, 409 „bereits in einer Abrechnung").
 *
 * `abrechnung_id` ist ABSICHTLICH nicht dabei: bei einer Kassenabsetzung wird
 * der Status auf 'bereit' zurückgesetzt, die `abrechnung_id` aber stehen
 * gelassen. Ein Riegel darauf würde genau die Rezepte sperren, die man nach
 * einer Absetzung korrigieren muss.
 *
 * `zuzahlung_kassiert_am` ist ebenfalls KEIN Riegel — dass der Patient schon
 * gezahlt hat, ist der Normalfall des Abbruchs und der Grund, warum es
 * überhaupt Guthaben gibt.
 *
 * @param {object} rx  prescriptions-Zeile ({belegnummer, abrechnung_status})
 * @returns {{erlaubt:boolean, grund:string|null}}
 */
export function korrekturErlaubt(rx) {
  if (!rx) return { erlaubt: false, grund: 'Verordnung nicht gefunden.' };
  if (rx.belegnummer) {
    return {
      erlaubt: false,
      grund: 'Diese Verordnung wurde bereits an die Kasse übermittelt '
        + `(Beleg ${rx.belegnummer}). Der Betrag ist festgeschrieben; `
        + 'eine Änderung läuft über das Korrekturverfahren.',
    };
  }
  if (rx.extern_abgerechnet_am) return { erlaubt: false, grund: 'Diese Verordnung ist als extern abgerechnet markiert.' };
  const st = rx.abrechnung_status;
  if (st && st !== 'bereit') {
    return {
      erlaubt: false,
      grund: 'Diese Verordnung steckt bereits in einer Abrechnung '
        + `(Status „${st}"). Bitte zuerst aus der Abrechnung nehmen.`,
    };
  }
  return { erlaubt: true, grund: null };
}
