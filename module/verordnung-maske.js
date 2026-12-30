/**
 * verordnung-maske.js — die Muster-13-Maske als EIN Exemplar, an zwei Orten.
 *
 * Befund (Kemal, 06.09.2026)
 * ──────────────────────────
 *   „Alt tarafta onunla alakalı daha detaylı bilgi açıyorum, burada hiçbir şey
 *    değiştiremiyorum ve hataların neyle alakalı olduğu yazmıyor. … Orada hani
 *    biz artı sembolüne bastığımızda gördüğümüz şeklin aynısını alt tarafta
 *    istiyoruz ve değiştirilebilir olsun."
 *
 * Die untere Hälfte der Seite „Verordnungen" zeigte die gespeicherte
 * Verordnung als Text: lesbar, aber nicht anfassbar. Wer einen Fehler sah,
 * musste ihn woanders korrigieren — und die Ausrufezeichen der Liste zeigten
 * ohnehin nur DASS etwas nicht stimmt, nicht WAS.
 *
 * Warum umziehen und nicht kopieren
 * ─────────────────────────────────
 * Die naheliegende Lösung wäre, das Muster-13-Markup ein zweites Mal in die
 * Seite zu schreiben. Das geht nicht: die Maske hängt an ihren IDs. Daran
 * hängen die Katalogsuchen (`DIAGNOSE_FIELDS` / `HEILMITTEL_FIELDS` in
 * dashboard.js, per Delegation auf `document`), die Kästchenlogik
 * (`wireM13Toggles`), die Patientensuche (module/rezept-patientenfeld.js),
 * `saveRezept()` und der Prüfknopf. Ein zweites Exemplar hiesse doppelte IDs —
 * `getElementById` trifft dann das erste, und die sichtbare Maske bliebe leer.
 * Zwei Exemplare hiessen ausserdem: jede künftige Änderung am Formular muss an
 * zwei Stellen gemacht werden, und eine davon wird vergessen.
 *
 * Deshalb wird der KNOTEN umgehängt. `#rzMaskeWrap` wohnt in `#rzMaskeHeim`
 * (dem Rumpf des Rezept-Modals) und zieht auf Anforderung in die untere Hälfte
 * der Verordnungsseite um. Es bleibt bei einem Exemplar, einer Verdrahtung,
 * einem Speicherweg.
 *
 * Die Brücke zu dashboard.js
 * ──────────────────────────
 * Ein paar Dinge kann nur `dashboard.js`: den Patientenkopf aus `leads` füllen,
 * die Kästchen der Leitsymptomatik setzen, die Frequenzliste bedienen. Diese
 * Funktionen sind dort nicht exportiert (die Datei ist ein Modul-Skript ohne
 * Exporte). Statt sie über `window` zu holen, meldet `dashboard.js` sie EINMAL
 * beim Start hier an — `setzeMaskeBruecke()`. Wer die Brücke nicht angemeldet
 * hat, bekommt eine leere Maske und keinen stillen Fehler.
 */

import { markiereOffenenOrt, hausbesuchOrtAusFeld } from './hausbesuch-ort.js?v=20261230pp1';
import { loescheMarkierungen } from './verordnung-feldmarker.js?v=20261121null1';
import { podoVerordnungsfelder, podoMaskeNachziehen, podoFelderBereitstellen } from './verordnung-podo.js?v=20261230pp1';
import { verordnungFuerBackend, verordnungFuerAendern } from './verordnung-an-backend.js?v=20261229e13';
import { BLANKO_TEXT } from './ergo-heilmittel-finden.js?v=20261230pp1';
import { entferneBarcodeBestaetigung, pruefeBarcodeBestaetigung, mountBarcodeBestaetigung } from './rezept-barcode-bestaetigung.js?v=20261230bc1';
import { hinweisAnhang } from './verordnung-speichern-hinweise.js?v=20261230pp1';
import { pruefeNeueMenge } from './verordnung-einheiten.js?v=20261230pp1';
import { kartenIkNormalisieren, tazeleIkHinweis } from './krankenkasse-suche.js?v=20261228m3';
import { hinweisFuerGespeichertenKode } from '../katalog-suche.js?v=20261228m3';
import { aktualisiereArztSperreBanner } from './arztangaben-banner.js?v=20261010zd';
import { rezeptartFuerSpeichern, vorauswahlAusPatient, istKasse } from './rezeptart.js?v=20261006a';
import { setzeArt, setzeSperre, verdrahteLeiste } from './rezeptart-umschalter.js?v=20261229e13';
import { beginnFrist } from './verordnung-gueltigkeit.js?v=20261230pp1';
import { mengenStand, voAusGespeicherterVerordnung } from './verordnung-pruefung.js?v=20261230pp1';
import { entlassMaskeAktualisieren, entlassNutzlastAusMaske } from './rezept-entlass.js?v=20261229e13';
import { bgAusMaske, bgInMaske, bgHinweiseBeimSpeichern } from './bg-angaben.js?v=20261229m5';
import { altsystemSumme } from './sitzung-abgleich.js?v=20261230pp1';
import { verwerfeBeleg } from './rezept-beleg.js?v=20261230pp1';
import { entferneBelegeAusMaske, zeigeBelegeInMaske } from './verordnung-belege.js?v=20261230pp1';
import { initialisiereHeilmittelZeilen, fuelleHeilmittelZeilen, liesHeilmittelZeilenAusMaske, leereHeilmittelZeilen, aktualisiereAddBtnSichtbarkeit } from './heilmittel-zeilen-ui.js?v=20261230pp1';
import { pruefeHeilmittelZeilen, pruefeItemsAenderung } from './heilmittel-zeilen.js?v=20261230pp1';

/**
 * Woher der Inhalt der Maske stammt, wenn er gescannt wurde.
 *
 * Ohne das ginge beim Zusammenlegen der beiden Masken etwas verloren, das
 * vorher da war: der zweite Speicherweg band das Foto ueber `storage_path` an
 * die Verordnung. Faellt er weg, haette eine gescannte Verordnung kein Bild
 * mehr — und der Beleg zur Abrechnung waere weg.
 *
 * `null` heisst: von Hand eingetippt (`quelle` bleibt dann `papier`).
 */
let _scanHerkunft = null;

/**
 * Die Herkunft setzen. Ruft `module/rezept-in-maske.js` nach dem Fuellen.
 * Immer NACH `maskeHeimschicken()`, das sie wieder verwirft.
 */
export function setzeScanHerkunft(herkunft) { _scanHerkunft = herkunft || null; if(!herkunft) entferneBarcodeBestaetigung(); }

/**
 * Die Maske hat „Neuer Patient" gemeldet — es gibt noch keine `patient_id`.
 *
 * Ohne diese Nachricht koennte eine gescannte Verordnung fuer einen
 * unbekannten Patienten gar nicht gespeichert werden: der Riegel in
 * `saveRezept()` verlangt eine Auswahl, und der Server suchte sonst doch
 * wieder selbst statt anzulegen.
 */
let _patientNeu = false;
export function setzePatientNeu(neu) { if (neu) _bruecke?.verwerfePatientenkopf?.(); _patientNeu = !!neu; }
export function istPatientNeu() { return _patientNeu; }

/** Woher der Inhalt stammt — `null` heisst: von Hand eingetippt. */
export function scanHerkunft() { return _scanHerkunft; }

/** Der aktuell in der Maske bearbeitete Datensatz — `null` heisst „neu". */
let _bearbeitung = null;   // siehe maskeEinbetten()

/** Von `dashboard.js` angemeldete Helfer, siehe Kopf. */
let _bruecke = null;

/**
 * Die Helfer aus `dashboard.js` anmelden. Einmal beim Start.
 *
 * @param {object} b
 * @param {(leadId:string)=>Promise<void>} b.fuellePatient   `fillRzPatientFromLead`
 * @param {(prefix:string,code:any,text:any,boxes?:any)=>void} b.lsApply
 * @param {(key:string)=>void} b.setTherapiebereich          `setM13Therapy`
 * @param {(ja:boolean)=>void} b.setHausbesuch               `setM13Hausbesuch`
 * @param {(id:string,wert:string)=>void} b.setFrequenz      `setFreqValue`
 */
export function setzeMaskeBruecke(b) {
  _bruecke = b || null;
  if (_bruecke) {
    try {
      initialisiereHeilmittelZeilen({
        tableEl: document.getElementById('rzHmTable'),
        addBtnEl: document.getElementById('rzHmAddLine'),
        bereichFn: typeof _bruecke.bereich === 'function' ? _bruecke.bereich : () => document.getElementById('rzTherapieBereich')?.value || 'physio',
        supabase: _bruecke.supabase,
      });
    } catch (e) { console.warn('[setzeMaskeBruecke:hmZeilen]', e); }
  }
}

/** Die id der gerade bearbeiteten Verordnung — `saveRezept()` fragt hier. */
export function bearbeitungsId() { return _bearbeitung?.id || null; }

/** Der ganze Bearbeitungszustand (für Sonderfälle wie `heilmittel_items`). */
export function bearbeitung() { return _bearbeitung; }

/**
 * Hat jemand in der eingebetteten Maske etwas geändert und noch nicht
 * gespeichert?
 *
 * Wichtig für die Aufrufer, die die untere Hälfte von SELBST neu zeichnen —
 * `module/verordnung-liste.js` tut das, sobald irgendwo ein Termin gebucht,
 * verschoben oder zugeordnet wird (`bookings:changed`, auch über die
 * Realtime-Verbindung, also durch eine ANDERE Person). Ein Neuzeichnen
 * überschreibt die Maske mit dem Stand aus der Datenbank; wer gerade tippt,
 * verliert seine Eingabe, ohne dass etwas passiert wäre, das ihn betrifft.
 */
export function istVeraendert() { return _bearbeitung?.veraendert === true; }

/** Angaben, für die „Höchstens X abrechnen“ gespeichert ist, sonst null. @param {any} rx */
function bestaetigterStand(rx) {
  const vo = voAusGespeicherterVerordnung(rx);
  return vo.mengeBestaetigt ? mengenStand(vo) : null;
}

/** Steht die Maske gerade in der Seite statt im Modal? */
export function istEingebettet() {
  const wrap = document.getElementById('rzMaskeWrap');
  return !!wrap && wrap.parentElement?.id !== 'rzMaskeHeim';
}

/* ═══════════════════════════════════════════════════════════════════════════
   Umzug
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Die Maske zurück ins Modal holen.
 *
 * Wird von `openRezeptModal()` als ERSTES aufgerufen. Ohne das öffnete sich
 * ein leeres Modal, sobald die Maske gerade unten in der Seite stand — und
 * genau dieser Weg ist der häufige: erst eine Verordnung aufschlagen, dann
 * „+ Neue Verordnung" drücken.
 */
export function maskeHeimschicken() {
  _bruecke?.verwerfePatientenkopf?.();
  const wrap = document.getElementById('rzMaskeWrap');
  const heim = document.getElementById('rzMaskeHeim');
  _bearbeitung = null;
  _scanHerkunft = null;
  _patientNeu = false;
  verwerfeBeleg(); entferneBelegeAusMaske();
  entferneBarcodeBestaetigung();
  leereHeilmittelZeilen();
  // Neuanlage ist über dieses Formular immer GKV — ein von der vorherigen
  // Bearbeitung stehengebliebenes `rezeptart=privat` darf für die nächste,
  // per „+ Neue Verordnung" geöffnete Maske nicht mehr gelten
  // (module/verordnung-podo.js liest dieses Attribut, s. `fuelleMuster13()`).
  if (wrap) {
    delete wrap.dataset.artManuell; delete wrap.dataset.gkvOffen;
    setzeSperre(document, {});
    setzeArt(document, 'kassen');
    verdrahteLeiste(document, { nachziehen: podoMaskeNachziehen });
  }
  // Der Belegstreifen gehoert zum Scan. Wer die Maske von Hand oeffnet,
  // soll nicht das Foto der vorherigen Verordnung sehen.
  const beleg = document.getElementById('rzScanBeleg');
  if (beleg) beleg.hidden = true;
  entlassMaskeAktualisieren(document, _bruecke?.supabase, {
    bereich: document.getElementById('rzTherapieBereich')?.value || (_bruecke?.bereich ? _bruecke.bereich() : 'physio'),
  }).catch(() => {});
  if (!wrap || !heim) return;
  hinweisEntfernen();
  loescheMarkierungen(wrap);
  document.getElementById('rzPruefErgebnis')?.style.setProperty('display', 'none');
  const abbrechen = document.getElementById('rzAbbrechenBtn');
  if (abbrechen) abbrechen.hidden = false;
  const speichern = document.getElementById('rzSaveBtn');
  if (speichern) { speichern.disabled = false; speichern.title = ''; }
  if (wrap.parentElement !== heim) heim.appendChild(wrap);
}

/**
 * Die Maske in einen Bereich der Seite holen und mit einer gespeicherten
 * Verordnung füllen.
 *
 * @param {object} opt
 * @param {HTMLElement} opt.host   Zielbereich (bekommt die Maske angehängt).
 * @param {object} opt.rx          Zeile aus `prescriptions`, ROH (Spaltennamen
 *                                 der Tabelle, nicht die podologischen Aliase).
 * @returns {Promise<boolean>}     `false`, wenn die Maske nicht da ist.
 */
export async function maskeEinbetten({ host, rx }) {
  const wrap = document.getElementById('rzMaskeWrap');
  if (!wrap || !host || !rx?.id) return false;
  _bruecke?.verwerfePatientenkopf?.();
  entferneBarcodeBestaetigung();
  // Scan und Vorschau gehören zur vorherigen Eingabe; hier liegt eine gespeicherte Verordnung.
  verwerfeBeleg(); entferneBelegeAusMaske();
  const vorschau = document.getElementById('rzScanBeleg'); if (vorschau) vorschau.hidden = true;

  _bearbeitung = {
    id: rx.id,
    patientId: rx.patient_id || null,
    therapieBereich: rx.therapie_bereich || '',
    // Ergotherapie: dort sind die Zeilen (mit der zulässigen Menge) die Abrechnungsgrundlage, kein Altbestand (E6e).
    hatItems: rx.therapie_bereich !== 'ergo' && Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.length > 0,
    belegnummer: rx.belegnummer || null,
    abrechnungStatus: rx.abrechnung_status || null,
    updatedAt: rx.updated_at || null,
    // Wie viele Einheiten schon geleistet sind — der Riegel gegen „weniger
    // verordnet als erbracht" (siehe `pruefeNeueMenge`).
    erbracht: erbrachteEinheiten(rx),
    anzahl: rx.anzahl_einheiten ?? null,
    riegel: schreibRiegel(rx),
    heilmittel: rx.heilmittel || '',
    heilmittel_position: rx.heilmittel_position || '',
    vorrangigesHeilmittel: rx.heilmittel_position || rx.heilmittel || '',
    items: Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.length > 0
      ? rx.heilmittel_items
      : (rx.heilmittel_position || rx.heilmittel ? [{ code: rx.heilmittel_position || '', bezeichnung: rx.heilmittel || '', einheiten: rx.anzahl_einheiten, doppelbehandlung: !!rx.doppelbehandlung }] : []),
    sitzungen: rx.prescription_sessions || [],
    // Nur dieser Beginn übersteht das Speichern (`behandlungsbeginnFuerPatch`, api-backend/lib/rezept-felder.js).
    altsystemBeginn: /Aus Altsystem übernommen/.test(rx.hinweise || '') ? rx.behandlungsbeginn || '' : '',
    bestaetigterStand: bestaetigterStand(rx),
  };
  const lauf = _bearbeitung;

  host.appendChild(wrap);
  // Klick-Verdrahtung der Maske (Therapiebereich, Hausbesuch, Patientensuche,
  // LHB-Nachweis, Zuzahlungsbefreiung) lief bisher nur über openRezeptModal().
  // Wer eine Verordnung direkt aus der Liste öffnete, bekam eine tote Maske —
  // QA 26.09.2026. Idempotent: `wireM13Toggles` merkt sich, dass es lief.
  _bruecke?.verdrahteToggles?.();
  // Patientencache kommt sonst nur aus openRezeptModal() — hier lief das nie,
  // die Suche blieb leer (Ops #302 QA-Nachtrag 27.09.2026).
  _bruecke?.ladePatienten?.();
  // Kassensuche + Karten-IK-Hinweis (rzPatKasse) hing ebenfalls nur an openRezeptModal().
  // Idempotent (katalogWired).
  _bruecke?.verdrahteKasse?.();
  verdrahteLeiste(document, { nachziehen: podoMaskeNachziehen });

  // Im Modal beendet „Abbrechen" die Eingabe. In der Seite gäbe es nichts zu
  // schliessen — der Knopf würde nur so aussehen, als täte er etwas.
  const abbrechen = document.getElementById('rzAbbrechenBtn');
  if (abbrechen) abbrechen.hidden = true;

  hinweisSetzen(_bearbeitung);

  // Eine bereits eingereichte Verordnung wird nicht mehr geändert — der Knopf
  // verschwindet nicht, er sagt warum. Verschwände er, hielte man die Maske
  // für kaputt.
  const speichern = document.getElementById('rzSaveBtn');
  if (speichern) {
    speichern.disabled = !!_bearbeitung.riegel;
    speichern.title = _bearbeitung.riegel || '';
  }

  // Erst der Patientenkopf (er überschreibt Kasse/Vers.-Nr. aus der Akte),
  // danach die Werte der Verordnung — die stehen auf dem Papier und haben
  // Vorrang vor dem, was in der Akte gepflegt ist.
  if (rx.patient_id && _bruecke?.fuellePatient) {
    try { if (await _bruecke.fuellePatient(rx.patient_id) === false) return false; }
    catch (e) { console.warn('[verordnung-maske] Patientenkopf:', e?.message); }
  }
  if (_bearbeitung !== lauf || wrap.parentElement !== host) return false;
  fuelleMuster13(rx, { alsVorlage: false });
  // Sperre der Umschaltung: Belegnummer (= Trigger 0020) oder festgeschriebene
  // Rechnung (sonst doppelt abgerechnet). Das Backend erzwingt dasselbe.
  setzeSperre(document, { belegnummer: rx.belegnummer || null });
  ladeOffeneRechnung(rx.id).then((offen) => {
    if (offen && _bearbeitung?.id === rx.id) setzeSperre(document, { belegnummer: rx.belegnummer || null, offeneRechnung: true });
  }).catch(() => {});

  // Das Suchfeld oben ("Patient auswählen") gehört zum selben wiederverwendeten
  // Maskenknoten (s.o., "Die Brücke zu dashboard.js") und überlebt das Umhängen
  // zwischen Modal und Seite — es zeigte bisher weiter den zuletzt gesuchten
  // oder neu angelegten Patienten, ganz gleich, welche Verordnung gerade
  // geladen wird (19.09.2026, live gefunden: eine frisch angelegte Verordnung
  // liess "Patient auswählen" beim Öffnen einer FREMDEN, älteren Verordnung auf
  // dem neuen Patienten stehen — Kasse/BSNR/LANR/Datum stimmten, nur der
  // angezeigte Name nicht. Nicht datenverändernd, aber ein Speichern in diesem
  // Zustand hätte auf den falschen Eindruck "das ist Patient X" gestützt).
  // `fillRzPatientFromLead` (patient_id-Fall, oben) füllt `rzPatName`/
  // `rzPatVorname` bereits; ohne `patient_id` ("ohne Akte") bleiben sie
  // unberührt, deshalb hier aus dem Freitext `patient_name` nachgezogen.
  if (!rx.patient_id) {
    const teile = String(rx.patient_name || '').trim().split(/\s+/).filter(Boolean);
    const vorEl = document.getElementById('rzPatVorname');
    const nachEl = document.getElementById('rzPatName');
    if (vorEl) vorEl.value = teile.slice(0, -1).join(' ');
    if (nachEl) nachEl.value = teile.slice(-1).join(' ') || rx.patient_name || '';
  }
  const patSuchfeld = document.getElementById('rzPatientSearch');
  if (patSuchfeld) {
    const vorname = document.getElementById('rzPatVorname')?.value || '';
    const nachname = document.getElementById('rzPatName')?.value || '';
    patSuchfeld.value = [nachname, vorname].filter(Boolean).join(', ') || (rx.patient_name || '');
  }
  // Die podologische Feinschliff-Automatik haengt sonst am `hidden` des
  // Modals — das springt hier nie um. Ohne diesen Anstoss blieben die
  // podologischen Felder in der eingebetteten Maske unsichtbar.
  podoMaskeNachziehen();

  // Erst NACH dem Füllen scharf schalten — die Zuweisungen oben lösen selbst
  // `input`-Ereignisse aus (die Katalogsuchen feuern sie), und die zählen
  // nicht als Änderung durch den Anwender.
  _bearbeitung.veraendert = false;
  if (!wrap.dataset.aenderungWachtEcht) {
    wrap.dataset.aenderungWachtEcht = '1';
    const merken = () => { if (_bearbeitung) _bearbeitung.veraendert = true; };
    wrap.addEventListener('input', merken, true);
    wrap.addEventListener('change', merken, true);
    // Die Papierkästchen sind keine Felder und melden weder `input` noch `change` (B-16).
    wrap.addEventListener('click', (e) => { if (/** @type {Element} */ (e.target)?.closest?.('.m13-chk[data-th], .m13-chk[data-hb]')) merken(); }, true);
  }
  if (_bruecke?.belegUmgebung) zeigeBelegeInMaske(wrap, _bruecke.belegUmgebung(), rx);
  const quelle = rx.computed?.erfassung?.quelle;
  if (quelle === 'barcode' || quelle === 'barcode+korrigiert') {
    mountBarcodeBestaetigung({ container: wrap, korrigiert: quelle === 'barcode+korrigiert',
      hinweise: ['Gespeicherte Barcode-Verordnung: Angaben vor erneutem Speichern mit dem Papier vergleichen.'] });
  }
  return true;
}

/**
 * Gibt es zu dieser Verordnung eine festgeschriebene (versendete/bezahlte)
 * Rechnung? Nur Lesen; ohne Antwort gilt „nein" — der Server prüft ohnehin.
 */
async function ladeOffeneRechnung(rxId) {
  const sb = _bruecke?.supabase;
  if (!sb || !rxId) return false;
  const { data, error } = await sb.from('invoices').select('id')
    .or(`prescription_id.eq.${rxId},verordnung_id.eq.${rxId}`)
    .in('status', ['sent', 'paid']).limit(1);
  return !error && !!(data && data.length);
}

/** Steht die Maske auf „Kasse"? Kassen-Pflichten (Diagnosegruppe, ICD, Karten-IK, Arztangaben des Podologie-Vertrags) gelten nur dann. */
export function maskeIstKasse() {
  return istKasse(document.getElementById('rzMaskeWrap')?.dataset.rezeptart);
}

/**
 * Hinweise für die „noch leer"-Liste beim Speichern — nur bei BG, blockiert nie
 * (PE-006 B: Pflicht erst beim Rechnungserstellen).
 */
export function bgHinweiseAusMaske() {
  const wrap = document.getElementById('rzMaskeWrap');
  return wrap?.dataset.rezeptart === 'bg' ? bgHinweiseBeimSpeichern(bgAusMaske(document)) : [];
}

/**
 * Vorauswahl der Art nach Patiententyp (`leads.insurance_type`) — einseitig:
 * nur `privat`. Nur bei Neuanlage und solange niemand selbst gewählt hat.
 */
export function vorauswahlArtAusPatient(lead) {
  const wrap = document.getElementById('rzMaskeWrap');
  if (!wrap || _bearbeitung || wrap.dataset.artManuell === '1') return;
  setzeArt(document, vorauswahlAusPatient(lead?.insurance_type), { nachziehen: podoMaskeNachziehen });
}

/* ═══════════════════════════════════════════════════════════════════════════
   Riegel
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Abrechnungsstände, ab denen die Verordnung dem Haus nicht mehr allein
 * gehört. Spiegel der Zuordnung in `module/verordnung-topf.js` (AUS_TOPF):
 * alles, was dort „abgerechnet", „storniert" oder „archiviert" ergibt.
 */
const EINGEREICHT = Object.freeze([
  'in_abrechnung', 'gesendet', 'accepted', 'paid', 'storniert', 'archiviert',
]);

/**
 * Darf diese gespeicherte Verordnung über die Maske noch geändert werden?
 *
 * Bis heute gab es diesen Weg nicht — `saveRezept()` legte nur an, und die
 * einzige nachträgliche Änderung war die verordnete Menge im podologischen
 * Zweig (module/verordnung-einheiten.js) mit genau diesem Riegel davor. Mit
 * einer editierbaren Maske ist plötzlich JEDES Feld änderbar, also muss der
 * Riegel mit: eine Verordnung, die schon bei der Kasse war, wird nicht
 * rückwirkend umgeschrieben.
 *
 * ⚠️ Wie dort gilt: in der Datenbank hält das NICHTS auf. Ein Riegel im
 * Browser ist eine Hilfe für den Anwender, keine Sicherung.
 *
 * @param {object} rx  Zeile aus `prescriptions`
 * @returns {string|null}  Grund der Sperre, sonst `null`
 */
export function schreibRiegel(rx) {
  if (!rx) return 'Verordnung nicht gefunden.';
  // Die eingefrorene Belegnummer ist das härtere Signal: sie wird bei der
  // DTA-Erzeugung EINMAL vergeben (Anlage 1 TP5 V21 Kap. 7.3) und danach nie
  // wieder geändert. Ein Status lässt sich zurücksetzen, diese Nummer nicht.
  if (rx.belegnummer) {
    return `Diese Verordnung wurde bereits an die Kasse übermittelt (Beleg ${rx.belegnummer}) — `
         + 'ihre Angaben sind festgeschrieben.';
  }
  if (rx.extern_abgerechnet_am) return 'Diese Verordnung ist als extern abgerechnet markiert — sie lässt sich nicht mehr ändern.';
  if (EINGEREICHT.includes(rx.abrechnung_status)) {
    return `Diese Verordnung steht auf „${rx.abrechnung_status}" — sie lässt sich nicht mehr ändern.`;
  }
  return null;
}

/** Wie viele Einheiten sind schon geleistet? Beide Zweige zählen anders. */
function erbrachteEinheiten(rx) {
  if (Array.isArray(rx?.podologie_behandlungen)) return rx.podologie_behandlungen.length;
  if (Array.isArray(rx?.prescription_sessions)) {
    return rx.prescription_sessions.filter(s => s.status === 'done' || s.status === 'completed').length + altsystemSumme(rx);
  }
  return 0;
}

/* ═══════════════════════════════════════════════════════════════════════════
   Befüllen
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Der Klartext des Heilmittels, wenn die Spalte leer ist.
 *
 * Die podologische Maske schreibt das verordnete Heilmittel nach
 * `heilmittel_items` (jsonb) und lässt `heilmittel` leer — dieselbe Fundstelle
 * wie in `voAusGespeicherterVerordnung()` (module/verordnung-pruefung.js).
 */
function heilmittelAusItems(items) {
  if (!Array.isArray(items) || !items.length) return '';
  return items
    .map(i => (typeof i === 'string' ? i : (i?.bezeichnung || i?.code || '')))
    .filter(Boolean)
    .join(' · ');
}

function erstePositionAusItems(items) {
  if (!Array.isArray(items) || !items.length) return '';
  const erste = items[0];
  return (typeof erste === 'string' ? erste : erste?.code) || '';
}

/**
 * Eine Verordnungszeile in die Muster-13-Felder schreiben.
 *
 * Hierher gezogen aus `uebernimmVerordnung()` (module/termin-aktionen.js), das
 * dieselbe Abbildung schon seit dem 17.08.2026 enthielt — es gibt sie jetzt
 * einmal statt zweimal. Der Unterschied zwischen beiden Verwendungen steckt in
 * `alsVorlage`:
 *
 *   `alsVorlage: true`   Folgeverordnung. Datum, Unterschrift und Zuzahlung
 *                        gehören zum neuen Papier und werden NICHT übernommen.
 *   `alsVorlage: false`  Dieselbe Verordnung wird bearbeitet — alles kommt mit.
 *
 * @param {object} rx  Zeile aus `prescriptions` (rohe Spaltennamen)
 * @param {{alsVorlage?:boolean, lokalerScan?:boolean}} [opt]
 */
export function fuelleMuster13(rx, opt = {}) {
  if (!rx) return;
  _bruecke?.verwerfePatientenkopf?.();
  const alsVorlage = opt.alsVorlage !== false;
  const g = (id) => document.getElementById(id);
  // rzIcd/rzDg verdrahten, BEVOR Werte gesetzt werden — sonst existiert der
  // Listener nie, wenn der Anwender die Felder nie von Hand fokussiert hat
  // (Haupteinstieg: KI-Rezept-Scan bestätigen, ohne rzIcd anzufassen).
  _bruecke?.ensureDgIcdWiring?.();

  // Rezeptart als Datenattribut an der Maske — module/verordnung-podo.js liest
  // es darüber (kein Import, sonst Ringabhängigkeit: diese Datei importiert
  // bereits AUS verordnung-podo.js). Neuanlage/Vorlage ist über dieses Formular
  // immer GKV (`lesenMuster13()` in verordnung-pruefen-knopf.js setzt
  // `rezeptart: 'gkv'` hart, `nutzlastAusMaske()` schreibt die Spalte beim
  // Anlegen gar nicht) — nur beim BEARBEITEN einer bestehenden, nicht-GKV
  // Verordnung ist der tatsächliche Wert wichtig.
  //
  // ⚠ Ops #313 QA-Nachtrag (28.09.2026): so eine Verordnung entsteht heute
  // NIRGENDS mehr — der frühere podologische Schnellweg (`podNew*`-Felder),
  // der `rezeptart` setzen konnte, ist seit 06.09.2026 abgeschafft (diese
  // Maske ist seitdem der einzige Weg, siehe module/verordnung-podo.js
  // "Was NICHT hier steht"). Das ist eine bestehende, von dieser Änderung
  // unabhängige Lücke, kein hier zu behebender Fehler — gkv-302: P2,
  // eigenes Ticket vor dem ersten PKV-Verordnungsfall. Der Code hier ist
  // bereits korrekt FÜR den Tag, an dem ein Rezeptart-Umschalter zurückkommt.
  // Seit KHS M2.1 (05.10.2026) gibt es den Umschalter (module/rezeptart-umschalter.js);
  // beim Bearbeiten gilt der gespeicherte Wert (NULL/gkv = Kasse), eine Vorlage
  // startet immer als Kasse.
  const maskeWrap = g('rzMaskeWrap');
  if (maskeWrap) {
    verdrahteLeiste(document, { nachziehen: podoMaskeNachziehen });
    setzeArt(document, alsVorlage ? 'kassen' : rx.rezeptart);
    // BG-Angaben gehören zum Unfall, nicht zur Vorlage — bei einer Vorlage leer.
    bgInMaske(document, alsVorlage ? {} : rx);
  }
  // Bei einer Vorlage werden nur gefüllte Werte gesetzt (die Maske ist frisch
  // zurückgesetzt); beim Bearbeiten muss auch ein LEERER Wert ankommen, sonst
  // bliebe der Rest der vorherigen Verordnung stehen.
  const setz = (id, wert) => {
    const el = g(id);
    if (!el) return;
    if (alsVorlage) { if (wert != null && wert !== '') el.value = wert; }
    else el.value = wert == null ? '' : wert;
  };
  const haken = (id, wert) => { const el = g(id); if (el) el.checked = !!wert; };

  setz('rzArztName', rx.aerzte?.arzt_name || '');
  setz('rzLanr', rx.doctor_lanr || rx.aerzte?.lanr || '');
  setz('rzBsnr', rx.doctor_bsnr || rx.aerzte?.bsnr || '');
  setz('rzIcd', rx.icd10 || '');
  // Zweite Diagnose. Der Scan liest sie seit jeher (`module/verordnung-aus-ocr.js`,
  // `icd10_2`), in die Maske kam sie bis zum 19.09.2026 nicht — das Feld gab es
  // nicht. Sie ging damit auf JEDEM Weg verloren, auch beim Scan, denn gespeichert
  // wird, was in der Maske steht (`nutzlastAusMaske()`).
  setz('rzIcd2', rx.icd10_2 || '');
  setz('rzDiagnoseText', rx.diagnose_freitext || '');
  setz('rzDg', rx.diagnosegruppe || '');
  _bruecke?.lsApply?.('rz', rx.leitsymptomatik || null, rx.pat_leitsymptomatik || null);
  setz('rzHm', rx.heilmittel_feld_text || rx.heilmittel || heilmittelAusItems(rx.heilmittel_items));
  setz('rzHmPosition', rx.heilmittel_position || erstePositionAusItems(rx.heilmittel_items));
  setz('rzAnzahl', rx.vorrangig_einheiten || rx.anzahl_einheiten || '');
  setz('rzHmErg', rx.ergaenzendes_heilmittel || '');
  setz('rzAnzahlErg', rx.ergaenzend_einheiten || '');
  setz('rzHmErgPosition', rx.ergaenzend_position || '');
  setz('rzHbOrt', rx.hausbesuch_ort === 'haeuslich' ? '' : (rx.hausbesuch_ort || ''));
  markiereOffenenOrt(rx, _bruecke?.bereich?.());
  haken('rzDoppel', rx.doppelbehandlung);
  if (Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.some(i => i && typeof i === 'object' && i.einheiten != null)) {
    fuelleHeilmittelZeilen(rx.heilmittel_items);
  } else {
    leereHeilmittelZeilen();
  }
  setz('rzHinweise', rx.hinweise || '');
  _bruecke?.setFrequenz?.('rzFreq', rx.frequenz || '');
  _bruecke?.setTherapiebereich?.(rx.therapie_bereich || '');
  entlassMaskeAktualisieren(document, _bruecke?.supabase, {
    rxId: rx.id || null, alsVorlage, bereich: rx.therapie_bereich || (_bruecke?.bereich ? _bruecke.bereich() : 'physio'),
  }).catch(() => {});
  _bruecke?.setHausbesuch?.(!!rx.hausbesuch);
  haken('rzDringend', rx.is_dringend);
  haken('rzBlanko', rx.is_blanko);
  haken('rzLhbBvb', rx.is_lhb_bvb);
  haken('rzBerichtAngefordert', rx.bericht_angefordert);
  // Zuzahlungsbefreiung ist eine Eigenschaft des Patienten im laufenden Jahr,
  // nicht des Papiers — sie darf auch in eine Folgeverordnung mit.
  haken('rzZuzahlungBefreit', rx.zuzahlung_befreit);

  // Verdrahtung existiert jetzt garantiert (s.o.), aber `setz()` löst kein
  // Event aus — ohne diesen Anstoss bliebe die DG-Vorbefüllung/-Warnung nach
  // programmatischem Befüllen stumm. Vor dem `alsVorlage`-Return, damit auch
  // die Folgeverordnung-Vorlage (termin-aktionen.js) ihn bekommt.
  const _icdEl = g('rzIcd');
  // Die automatische Katalogabfrage darf den lokal gelesenen Kode beim
  // Öffnen eines Entwurfs nicht übertragen. Die Prüfung beim Speichern bleibt aktiv.
  if (!opt.lokalerScan && _icdEl && _icdEl.value.trim()) {
    _icdEl.dispatchEvent(new Event('input',  { bubbles: true }));
    _icdEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
  // Gespeicherter nicht endständiger Kode: gleicher Hinweis wie bei der Auswahl
  // (katalog-suche.js, S3.6) — kommt nach dem `input`-Ereignis, das ihn löscht.
  for (const feldId of opt.lokalerScan ? [] : ['rzIcd', 'rzIcd2']) {
    const el = g(feldId);
    if (el && el.value.trim()) {
      if (_bruecke?.supabase) {
        const bereichFn = () => g('rzTherapieBereich')?.value || (_bruecke.bereich ? _bruecke.bereich() : null);
        hinweisFuerGespeichertenKode(el, _bruecke.supabase, bereichFn);
      }
    }
  }

  if (alsVorlage) {
    tazeleIkHinweis(document.getElementById('rzPatKasseIk'));
    aktualisiereArztSperreBanner();
    return;
  }

  // Nur beim Bearbeiten: was zu DIESEM Papier gehört.
  setz('rzPatientId', rx.patient_id || '');
  setz('rzAusstDate', rx.ausstellungsdatum || '');
  setz('rzBerichtStatus', rx.bericht_status || 'offen');
  // Podologische Zusatzangaben — die Felder legt module/verordnung-podo.js
  // an, sobald der Bereich auf Podologie steht. Steht er nicht darauf,
  // greift `setz` ins Leere und tut nichts.
  podoFelderBereitstellen();   // sonst gibt es die Felder beim ersten Öffnen noch nicht (Live-Test F2)
  setz('rzPodoNagel', rx.nagel || '');
  setz('rzPodoAnlass', rx.behandlungsanlass || '');
  haken('rzUnterschrift', rx.unterschrift_vorhanden);
  // Die Kasse der Verordnung schlägt die aus der Akte: auf dem Papier steht,
  // wer damals zuständig war. Das Feld trägt die KARTEN-IK (`krankenkasse_ik`),
  // nie die daraus abgeleitete Kostenträger-IK (gkv-302, 30.09.2026).
  if (rx.krankenkasse_ik) setz('rzPatKasseIk', rx.krankenkasse_ik);
  if (rx.versichertennummer) setz('rzPatVersNr', rx.versichertennummer);
  tazeleIkHinweis(document.getElementById('rzPatKasseIk'));
  aktualisiereArztSperreBanner();
}

/* ═══════════════════════════════════════════════════════════════════════════
   Modushinweis
   ═══════════════════════════════════════════════════════════════════════════ */

const HINWEIS_ID = 'rzModusHinweis';

function hinweisEntfernen() {
  document.getElementById(HINWEIS_ID)?.remove();
}

/**
 * Eine Zeile über der Maske, die sagt, was „Speichern" hier bedeutet.
 *
 * Ohne sie sieht die eingebettete Maske exakt aus wie die zum Anlegen — und
 * niemand könnte erkennen, ob der Knopf eine zweite Verordnung erzeugt oder
 * die vorhandene ändert.
 */
function hinweisSetzen(zustand) {
  hinweisEntfernen();
  const wrap = document.getElementById('rzMaskeWrap');
  if (!wrap) return;

  const el = document.createElement('div');
  el.id = HINWEIS_ID;
  el.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;'
    + 'margin:0 0 12px;padding:8px 12px;border-radius:8px;'
    + 'border:1px solid var(--border);background:var(--bg-card);'
    + 'font-size:12px;color:var(--text-muted);';

  let text = zustand?.riegel
    ? zustand.riegel
    : 'Gespeicherte Verordnung — „Speichern" schreibt die Änderungen zurück.';
  // `heilmittel_items` ist Altbestand und wird hier nicht angefasst.
  //
  // ⚠️ Korrektur vom 14.09.2026: hier stand, die podologischen Positionen
  // (78xxx) laegen in `heilmittel_items` und wuerden „in der Podologie-
  // Abrechnung gepflegt". Beides stimmt nicht mehr.
  //   • Geschrieben wird die Spalte seit dem 06.09.2026 von NIEMANDEM — der
  //     einzige Schreiber war das getrennte Verordnungsformular der
  //     Abrechnungsseite, das an diesem Tag in diese Maske aufgegangen ist.
  //     Auch der Scan-Weg schreibt sie nicht (`api-backend/ai/tasks/
  //     rezept-ocr.js` liefert ein einzelnes `heilmittel`).
  //   • Abgerechnet wird aus ihr ebenfalls nicht: die §302-Positionen kommen
  //     aus `podologie_behandlungen.hpnr_codes` ueber `sessions[].
  //     positionsnummer` (`api-backend/billing/dta/builder.js`). Gelesen wird
  //     `heilmittel_items` nur noch fuer Anzeige und Statistik.
  // Der Satz bleibt trotzdem stehen, denn er ist weiter wahr: was in dieser
  // Spalte steht, bleibt beim Speichern unveraendert — nur eben als
  // Altbestand, nicht als Abrechnungsgrundlage.
  if (zustand?.hatItems) {
    text += ' Die früher erfassten Leistungen (78xxx) dieser Verordnung bleiben '
          + 'unverändert — sie sind Altbestand und keine Abrechnungsgrundlage.';
  }
  el.textContent = text;
  wrap.insertBefore(el, wrap.firstChild);
}

/* ═══════════════════════════════════════════════════════════════════════════
   Schreiben
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Darf gerade geschrieben werden? Beide Riegel in einem Griff.
 *
 * Wird von `saveRezept()` als ERSTES gerufen, vor der Rückfrage nach den
 * leeren Pflichtfeldern — eine gesperrte Verordnung soll gar nicht erst nach
 * fehlenden Angaben gefragt werden.
 *
 * @returns {string|null}  Grund, warum nicht — sonst `null`.
 */
export function pruefeAenderungErlaubt() {
  if (!_bearbeitung) return null;                 // Anlegen ist immer erlaubt
  if (_bearbeitung.riegel) return _bearbeitung.riegel;

  const hmZeilen = liesHeilmittelZeilenAusMaske();
  const spiegel = hmZeilen.spiegel;
  const roh = spiegel?.anzahl_einheiten ?? document.getElementById('rzAnzahl')?.value;
  const neu = parseInt(roh, 10);

  if (Number.isFinite(neu) && _bearbeitung.erbracht && neu < _bearbeitung.erbracht) {
    return pruefeNeueMenge(neu, _bearbeitung.erbracht);
  }

  let altItems = _bearbeitung.items;
  if (!altItems || !altItems.length) {
    const altCode = _bearbeitung.heilmittel_position || _bearbeitung.vorrangigesHeilmittel || '';
    const altBez = _bearbeitung.heilmittel || '';
    if (altCode || altBez) {
      altItems = [{
        code: altCode,
        bezeichnung: altBez,
        einheiten: _bearbeitung.anzahl ?? '',
      }];
    } else {
      altItems = [];
    }
  }

  const rzHmPos = typeof document !== 'undefined' ? document.getElementById('rzHeilmittelPosition')?.value : '';
  const rzHm = typeof document !== 'undefined' ? document.getElementById('rzHeilmittel')?.value : '';
  const rzAnz = typeof document !== 'undefined' ? document.getElementById('rzAnzahl')?.value : '';

  const neuItems = (hmZeilen.items && hmZeilen.items.length > 0)
    ? hmZeilen.items
    : (spiegel?.heilmittel_position || spiegel?.heilmittel || rzHmPos || rzHm ? [{
        code: spiegel?.heilmittel_position || rzHmPos || '',
        bezeichnung: spiegel?.heilmittel || rzHm || '',
        einheiten: spiegel?.vorrangig_einheiten ?? spiegel?.anzahl_einheiten ?? rzAnz ?? '',
        doppelbehandlung: !!spiegel?.doppelbehandlung,
      }] : []);
  const sitzungen = _bearbeitung.sitzungen || [];
  const itemsFehler = pruefeItemsAenderung(altItems, neuItems, sitzungen);
  if (itemsFehler) return itemsFehler;

  if (!Number.isFinite(neu) || neu === _bearbeitung.anzahl) return null;
  return pruefeNeueMenge(neu, _bearbeitung.erbracht);
}

/**
 * Die Felder der Maske als Nutzlast für `prescriptions`.
 *
 * Stand bis zum 06.09.2026 als Objektliteral mitten in `saveRezept()`. Hierher
 * gezogen, weil dieselbe Abbildung jetzt zwei Ziele hat (anlegen und
 * zurückschreiben) und weil `dashboard.js` nicht wächst (Konsey 2026-08-13).
 *
 * Was NICHT drinsteht, steht mit Absicht nicht drin:
 *   `status`     — über den Bearbeitungsstand entscheidet der Ablauf,
 *                  nicht dieses Formular.
 *   `owner_id`   — gehört zum Anlegen, nicht zum Ändern.
 *   `heilmittel_items` — Beschluss vom 02.11.2026 (gkv-302 + db-ustasi, Ops #202):
 *                  `heilmittel_items` ist der Ort für mehrere vorrangige Heilmittel
 *                  je Verordnung nach HeilM-RL § 12 Abs. 2 S. 1 (bis zu 3 vorrangige
 *                  Heilmittel bei Physiotherapie und Ergotherapie). Bei nur einem
 *                  Heilmittel bleibt die Spalte NULL (Rückwärtskompatibilität).
 *                  Podologie bleibt weiterhin ausgenommen: ihr Katalog bildet
 *                  „beides zugleich" als eigenes Heilmittel ab (Komplexbehandlung).
 *
 * @param {object} v  Was `dashboard.js` schon ausgerechnet hat
 */
/**
 * Die Felder des Patientenkopfes, so wie sie in der Maske stehen.
 * Der Server bekommt sie, um einen unbekannten Patienten anzulegen.
 */
export function patientkopfAusMaske() {
  const kopf = {};
  for (const id of ['rzPatVorname', 'rzPatName', 'rzPatGeb', 'rzPatVersNr', 'rzPatStatus',
                    'rzPatKasse', 'rzPatKasseIk', 'rzPatStrasse', 'rzPatOrt', 'rzArztName']) {
    kopf[id] = document.getElementById(id)?.value || '';
  }
  return kopf;
}

/**
 * Aus „E11.74 – Diabetes mellitus…" wird „E11.74".
 * Ein nachgestellter Bindestrich („E11.7-") wird entfernt — der Strich ist kein
 * Kodebestandteil (Binding ruling).
 *
 * Die Katalogsuche schreibt Kode UND Titel ins Feld (`katalog-suche.js`,
 * `toText`), die Spalte führt nur den Kode. Für `rzIcd` macht `saveRezept()`
 * (dashboard.js) dasselbe eine Zeile vor dem Aufruf hierher; das zweite Feld
 * wird erst hier gelesen und braucht deshalb dieselbe Regel.
 *
 * Bewusst NICHT `parseIcdList()`: die verwirft alles, was nicht die Form eines
 * ICD-Kodes hat. Was jemand eintippt, soll erhalten bleiben — auch wenn es
 * krumm ist. Prüfen tut der Prüfknopf, nicht das Speichern.
 */
export function nurIcdKode(roh) {
  const t = String(roh ?? '').trim();
  const k = t.includes(' – ') ? t.split(' – ')[0].trim() : t;
  // Nur den Strich am Kodeende (vor Leerraum/Komma/Semikolon/Ende) entfernen;
  // Leerzeichen und Trenner bleiben — `aufteilen()` verteilt „E11.74 L60.0" später.
  return k.replace(/\.?(?<=\S)-+(?=[\s,;]|$)/g, '');
}

export function nutzlastAusMaske(v) {
  const el = (id) => document.getElementById(id);
  const txt = (id) => (el(id)?.value || '').trim();
  const an = (id) => !!el(id)?.checked;
  const hmZeilen = liesHeilmittelZeilenAusMaske();
  const spiegel = hmZeilen.spiegel;

  const entlass = entlassNutzlastAusMaske(document, { istBlanko: an('rzBlanko') });
  const beginn = beginnFrist({ ...entlass, therapie_bereich: txt('rzTherapieBereich'), ausstellungsdatum: v.ausstDate, is_dringend: v.isDringend });
  return {
    patient_id: v.patientId,
    // Immer ausdrücklich (kassen|privat|selbstzahler|bg) — nie `gkv`, nie NULL (PE-006 A).
    rezeptart: rezeptartFuerSpeichern(el('rzMaskeWrap')?.dataset.rezeptart),
    ...(el('rzMaskeWrap')?.dataset.rezeptart === 'bg' ? { bg: bgAusMaske(document) } : {}),
    arzt_id: v.arztId,
    ausstellungsdatum: v.ausstDate,
    icd10: v.icd10 ? nurIcdKode(v.icd10) : null,
    // Zweite Diagnose (Muster 13 sagt „Diagnose(n)"). Die §302-Datei bekommt je
    // Kode ein eigenes DIA-Segment (`api-backend/billing/dta/builder.js`), und
    // `[icd10, icd10_2]` ist die Liste, aus der sie gebaut wird
    // (`abrechnung.routes.js`). Leeres Feld heisst `null`, nicht „unverändert":
    // wer den zweiten Kode löscht, will ihn los sein.
    icd10_2: nurIcdKode(txt('rzIcd2')) || null,
    gueltig_bis: beginn.nachEntlassung ? beginn.frist : v.gueltigBis,   // Logopädie nach Entlassung: 7 Tage
    anzahl_einheiten: spiegel.anzahl_einheiten ?? v.anzahl,
    vorrangig_einheiten: spiegel.vorrangig_einheiten ?? (v.anzahl || null),
    is_dringend: v.isDringend,
    doctor_lanr: v.lanr,
    doctor_bsnr: v.bsnr,
    leitsymptomatik: v.leitsymptomatik?.code ?? null,
    pat_leitsymptomatik: v.leitsymptomatik?.patText ?? null,
    diagnosegruppe: txt('rzDg') || null,
    // Blankoverordnung Ergotherapie ohne Heilmittel: überall derselbe Text, wie bei Barcode und Import.
    heilmittel: spiegel.heilmittel || txt('rzHm') || (an('rzBlanko') && txt('rzTherapieBereich') === 'ergo' ? BLANKO_TEXT : null),
    heilmittel_position: spiegel.heilmittel_position || txt('rzHmPosition') || null,
    frequenz: txt('rzFreq') || null,
    hausbesuch: an('rzHausbesuch'),
    is_blanko: an('rzBlanko'),
    is_lhb_bvb: an('rzLhbBvb'),
    zuzahlung_befreit: an('rzZuzahlungBefreit'),
    bericht_angefordert: an('rzBerichtAngefordert'),
    bericht_status: el('rzBerichtStatus')?.value || 'offen',
    diagnose_freitext: txt('rzDiagnoseText') || null,
    ergaenzendes_heilmittel: txt('rzHmErg') || null,
    ergaenzend_einheiten: parseInt(txt('rzAnzahlErg'), 10) || null,
    // Physio-Zusatzpositionen (0089). Position nur, solange das Heilmittel dasteht;
    // Ort nur bei „Hausbesuch: ja" — sonst rechnete der Mapper etwas Gelöschtes ab.
    ergaenzend_position: txt('rzHmErg') ? (txt('rzHmErgPosition') || null) : null,
    hausbesuch_ort: an('rzHausbesuch') ? (hausbesuchOrtAusFeld(txt('rzHbOrt'))) : null,
    doppelbehandlung: spiegel.doppelbehandlung != null ? spiegel.doppelbehandlung : an('rzDoppel'),
    heilmittel_items: hmZeilen.items || null,
    therapie_bereich: txt('rzTherapieBereich') || null,
    hinweise: txt('rzHinweise') || null,
    unterschrift_vorhanden: an('rzUnterschrift'),
    // Karten-IK: 9 Ziffern oder null. Die Kostenträger-IK leitet der Server daraus ab
    // (api-backend/lib/rezept-felder.js) — sie wird hier nicht geschickt.
    krankenkasse_ik: kartenIkNormalisieren(txt('rzPatKasseIk')),
    // Podologische Zusatzangaben (nagel/behandlungsanlass). Ausserhalb der
    // Podologie ein leeres Objekt — die Spalten bleiben unberuehrt. Bis zum
    // 06.09.2026 fuellte sie nur das getrennte Formular der Abrechnungsseite;
    // `nagel` ist abrechnungsrelevant (§ 3b lit. a, Erstbefundung je
    // Nagelspangen-Serie). `wagner_grad` stand hier bis 18.09.2026 auch drin —
    // das Feld ist aus der Maske raus (siehe podoVerordnungsfelder()).
    ...podoVerordnungsfelder(),
    // Entlassmerkmal Physio (leer, solange Migration 0112 nicht live oder Container inaktiv).
    ...entlass,
    // Gescannt? Dann gehoeren Beleg, Vertrauen und Herkunft dazu — sonst
    // bleibt `quelle` auf dem Vorgabewert `papier`.
    ..._scanHerkunft ? {
      image_storage_path: _scanHerkunft.storage_path || null,
      ocr_confidence: _scanHerkunft.ocr_confidence ?? null,
      quelle: _scanHerkunft.quelle === 'barcode' ? 'papier' : 'ocr',
    } : {},
  };
}

/**
 * Anlegen oder zurückschreiben — je nachdem, ob die Maske gerade eine
 * gespeicherte Verordnung meint.
 *
 * @returns {Promise<{id:string, aktualisiert:boolean}>}
 * @throws bei Datenbankfehler oder wenn die Zeilensicherheit den Schreibzugriff
 *   verweigert.
 */
/**
 * Schickt den Rumpf zum Server — gemeinsame Stelle fuer ANLEGEN
 * (`POST /rezept/confirm`) und AENDERN (`PATCH /rezept/:id`, Ops #289) —
 * und seit 20.10.2026 der Verordnungs-Import (module/verordnung-import.js),
 * der `apiBasis` selbst mitgibt, weil er die Maske nicht öffnet.
 * Beide brauchen dieselbe Session-/Adress-Pruefung und denselben Fehlerpfad;
 * eine zweite Kopie hiesse, dass eine kuenftige Korrektur (z.B. Timeout,
 * anderer Fehlertext) nur in einer der beiden Routen ankommt.
 *
 * Ein Netzfehler MUSS durchschlagen. Faellt der Server aus, darf die Maske
 * nicht „gespeichert" melden — sonst tippt die Praxis eine Verordnung ab,
 * die nirgends steht. (onprem O-44, Auflage 3.)
 */
export async function sendeAnServer(supabase, { methode, pfad, rumpf, apiBasis = null }) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Nicht angemeldet');
  const basis = apiBasis || _bruecke?.apiBasis;
  if (!basis) throw new Error('Keine API-Adresse angemeldet (setzeMaskeBruecke)');

  const antwort = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
    body: JSON.stringify(rumpf),
  });
  let json = null;
  try { json = await antwort.json(); } catch { /* kein JSON — gleich unten */ }
  if (!antwort.ok || !json?.success) {
    if (antwort.status === 401) throw new Error('Speichern fehlgeschlagen: Sitzung konnte nicht bestätigt werden. Bitte Anmeldung in einem zweiten Tab erneuern und anschließend erneut speichern. Ihre Eingaben bleiben in dieser Maske erhalten.');
    throw new Error(json?.error || `Speichern fehlgeschlagen (${antwort.status})`);
  }
  return json;
}

/** Die Zeilen, wie der Server sie gespeichert hat (mit zulässiger Menge), sonst wie gesendet. @param {any} json @param {any} nutzlast */
const gespeicherteItems = (json, nutzlast) => (json?.heilmittel_items !== undefined ? json.heilmittel_items : nutzlast.heilmittel_items) || null;

export async function schreibeVerordnung(supabase, v) {
  const editId = _bearbeitung?.id || null;
  if (editId) {
    const verboten = pruefeAenderungErlaubt();
    if (verboten) throw new Error(verboten);
  }
  const sertFehler = pruefeSertHeilmittelFehler({ istEntwurf: !!v.overridden });
  if (sertFehler.length > 0) {
    throw new Error(sertFehler[0]);
  }
  const erfassung = pruefeBarcodeBestaetigung();
  const nutzlast = nutzlastAusMaske(v);
  // `proceed_anyway` merkt sich, dass jemand über Lücken hinweg gespeichert
  // hat. Beim Zurückschreiben darf ein sauberer Durchlauf diese Spur nicht
  // löschen — sie gehört zum Vorgang, nicht zum letzten Klick.
  if (v.overridden || !editId) nutzlast.proceed_anyway = !!v.overridden;

  if (!editId) {
    // ANLEGEN laeuft seit dem 06.09.2026 ueber den Server — derselbe Weg, den
    // der Scan schon immer ging. Nur dort wird ein unbekannter Patient
    // angelegt, das Foto an die Verordnung gehaengt und festgehalten, dass
    // jemand ueber Warnungen hinweg gespeichert hat. (Beschluss 06.09.2026;
    // onprem O-44, guvenlik S-18.)
    const rumpf = verordnungFuerBackend({
      nutzlast, patientFelder: patientkopfAusMaske(),
      patientNeu: _patientNeu, scan: _scanHerkunft, overridden: !!v.overridden,
    });
    if(erfassung) rumpf.erfassung=erfassung;
    const json = await sendeAnServer(supabase, { methode: 'POST', pfad: '/rezept/confirm', rumpf });
    _bearbeitung = {
      id: json.prescription_id,
      patientId: json.patient_id || null,
      therapieBereich: nutzlast.therapie_bereich || '',
      hatItems: nutzlast.therapie_bereich !== 'ergo' && Array.isArray(nutzlast.heilmittel_items) && nutzlast.heilmittel_items.length > 0,
      belegnummer: null,
      abrechnungStatus: json.status || 'parsed',
      updatedAt: json.updated_at || null,
      erbracht: 0,
      anzahl: nutzlast.anzahl_einheiten ?? null,
      riegel: null,
      items: gespeicherteItems(json, nutzlast),
      sitzungen: [],
      veraendert: false,
    };
    return { id: json.prescription_id, aktualisiert: false, patientId: json.patient_id || null, status: json.status, entwurfGruende: json.entwurf_gruende || [], hinweis: hinweisAnhang(json.validation?.warnings), items: gespeicherteItems(json, nutzlast) };
  }

  // AENDERN laeuft seit Ops #289 auch ueber den Server — derselbe Grund wie
  // bei ANLEGEN, nur nachgezogen: bis dahin schrieb dieser Zweig direkt aus
  // dem Browser nach Supabase, geschuetzt allein durch die Zeilensicherheit.
  const rumpf = verordnungFuerAendern({
    nutzlast, patientFelder: patientkopfAusMaske(), overridden: !!v.overridden,
    expectedUpdatedAt: _bearbeitung?.updatedAt || null,
  });
  if (erfassung) rumpf.erfassung = erfassung;
  const json = await sendeAnServer(supabase, { methode: 'PATCH', pfad: `/rezept/${editId}`, rumpf });
  if (json?.updated_at) _bearbeitung.updatedAt = json.updated_at;
  _bearbeitung.anzahl = nutzlast.anzahl_einheiten;
  _bearbeitung.items = gespeicherteItems(json, nutzlast);
  // Gespeichert heisst: die Maske und die Datenbank sagen wieder dasselbe —
  // ein Neuzeichnen von aussen darf jetzt wieder durch (siehe `istVeraendert`).
  _bearbeitung.veraendert = false;

  // Açık-bağsız seanslı son kalem silinirse o seanslar cancelled (silme yok)
  const neuItemsLen = Array.isArray(nutzlast.heilmittel_items) && nutzlast.heilmittel_items.length > 0
    ? nutzlast.heilmittel_items.length
    : 1;
  if (supabase && typeof supabase.from === 'function') {
    try {
      await supabase
        .from('prescription_sessions')
        .update({ status: 'cancelled' })
        .eq('prescription_id', editId)
        .gte('heilmittel_index', neuItemsLen)
        .is('booking_id', null)
        .neq('status', 'cancelled')
        .neq('status', 'done')
        .neq('status', 'completed');
    } catch (errCanc) {
      console.warn('[schreibeVerordnung] Sitzungen stornieren:', errCanc);
    }
  }

  return { id: editId, aktualisiert: true, patientId: json.patient_id || null, status: json.status, entwurfGruende: json.entwurf_gruende || [], hinweis: hinweisAnhang(json.validation?.warnings), mengenHinweis: json.hinweis || '', items: gespeicherteItems(json, nutzlast) };
}

/**
 * Prueft harte Formfehler der Heilmittelzeilen (doppelter Code, Einheit 0,
 * Ergänzend > Summe vorrangig), die auch das Speichern als Entwurf sperren.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.istEntwurf=false]
 * @returns {string[]} Liste der Fehlermeldungen (leer wenn gueltig)
 */
export function pruefeSertHeilmittelFehler({ istEntwurf = false } = {}) {
  const hmZeilen = liesHeilmittelZeilenAusMaske();
  const bereich = document.getElementById('rzTherapieBereich')?.value || (_bruecke?.bereich ? _bruecke.bereich() : 'physio');
  const ergHm = (document.getElementById('rzHmErg')?.value || '').trim();
  const ergAnz = (document.getElementById('rzAnzahlErg')?.value || '').trim();
  const ergPos = (document.getElementById('rzHmErgPosition')?.value || '').trim();
  const ergZeile = (ergHm || ergAnz || ergPos) ? {
    code: ergPos,
    bezeichnung: ergHm,
    einheiten: ergAnz,
    doppelbehandlung: false,
  } : null;

  const spiegel = hmZeilen.spiegel;
  const vorrangige = hmZeilen.items || (spiegel?.heilmittel || spiegel?.vorrangig_einheiten ? [{
    code: spiegel.heilmittel_position || '',
    bezeichnung: spiegel.heilmittel || '',
    einheiten: spiegel.vorrangig_einheiten ?? '',
    doppelbehandlung: !!spiegel.doppelbehandlung,
  }] : []);

  const res = pruefeHeilmittelZeilen({
    bereich,
    zeilen: vorrangige,
    ergaenzend: ergZeile,
    istEntwurf,
  });
  return res.fehler;
}

/**
 * Satz nach dem Speichern als Entwurf. Hat der Server die Verordnung von sich
 * aus zum Entwurf gemacht (die Maske hatte nichts zu beanstanden), muss der
 * Grund dastehen — sonst sucht die Praxis vergeblich, was fehlt.
 *
 * @param {{entwurfGruende?: string[]}|null} rx  Ergebnis von `schreibeVerordnung`
 * @param {boolean} [bekannt=false]  true: die Lücken standen schon im Dialog davor
 * @returns {string}
 */
export function entwurfMeldung(rx, bekannt = false) {
  const gruende = bekannt ? [] : (rx?.entwurfGruende || []);
  return gruende.length ? `Als Entwurf gespeichert: ${gruende.join(' ')}` : 'Verordnung als Entwurf gespeichert — bitte ergänzen und erneut prüfen.';
}
