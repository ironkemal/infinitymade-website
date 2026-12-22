// Lizenzprüfer der Box (O-33, LIZENZ-VERTRAG.md §2–§4, Schritt 4).
//
// Aufgabe: ein von Merkez signiertes Lizenzdokument prüfen, im Volume ablegen und den Stand
// (Paket, Behandler-Grenze, Modus) in box_lizenz_status schreiben, den der DB-Trigger liest.
//
// Grundsätze
//  - Ohne eingebauten Lizenzschlüssel (lizenz-schluessel.js) oder im SaaS ist alles inaktiv: keine Lizenz = keine Grenze.
//  - Schlüssel und Sperr-Schalter sind Code-Konstanten im Image, KEINE Umgebungsvariablen: sonst könnte die
//    Praxis (.env/Compose) einen eigenen Schlüssel eintragen und sich selbst eine Lizenz signieren (onprem 06.12.2026).
//  - Eine ungültige, fehlende oder beschädigte Lizenzdatei löscht NIE den DB-Stand und sperrt nichts
//    zusätzlich; sie wird nur nicht übernommen. Die Prüfung läuft beim nächsten Abruf erneut.
//  - Eine kleinere lizenz_nr als bekannt wird nie angenommen (kein Zurückspielen alter Lizenzen).
//  - Zeit: gerechnet wird mit max(Systemuhr, höchster je gesehener Zeitpunkt) — ein zurückgedrehte
//    Uhr verlängert keine Lizenz. Der Hochwasserstand liegt neben der Lizenz im Volume.
//  - Sperren (ohne_neue / nur_lesen) werden erst geschrieben, wenn SPERREN_SCHARF=true im Code steht
//    (Konsey-Auflage: erst mit Mahn-Mail + AGB-Klausel). Bis dahin nur Hinweis, Modus bleibt voll.
//  - Daten werden nie gesperrt: dieses Modul kennt nur "neue Behandler/Standorte".
//  - Vorläufige Grenze (Umgehungsschutz, O-33 Schritt 3e): Ist der Prüfer eingerichtet, aber weder eine gültige
//    Lizenzdatei noch eine Zeile in box_lizenz_status da (Erststart vor dem ersten Abruf ODER Datei und Zeile
//    gelöscht), schreibt die Box eine vorläufige Zeile: Behandler:innen und Standorte eingefroren auf den
//    heutigen Stand, Modus 'voll'. Löschen bringt also nichts mehr; bestehende Konten arbeiten weiter, gesperrt
//    ist nur das Hinzufügen. Nur auf der Box (istBox), nie im SaaS (eine Zeile gälte dort für alle Praxen).
//    Ohne Lizenz wird sofort und dann alle 30 Minuten abgerufen, nicht erst im Nachtfenster.
//
// Reine Funktionen oben, Dateien/DB/Netz unten mit Einspritzpunkten für Tests.

import { zaehlerAbgleichen } from './lizenz-zaehler.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { publicKeyLesen } from './signatur.js';
import { merkezFetch } from './merkez-fetch.js';
import { ladeKimlik } from './kimlik.js';
import { LIZENZ_SCHLUESSEL, SPERREN_SCHARF } from './lizenz-schluessel.js';
import { istBoxPaket } from '../lib/pakete.js';
import { istKutu } from '../lib/dagitim.js';

export const TAG = 86400;
export const TOLERANZ_SEKUNDEN = 14 * TAG;
const STAENDE = new Set(['aktiv', 'mahnung', 'beendet']);
const RE_B64URL = /^[A-Za-z0-9_-]+$/;
/** paket-Wert der vorläufigen Zeile (box_lizenz_status.paket hat keinen CHECK; nur Anzeige/Diagnose). */
export const PAKET_VORLAEUFIG = 'vorlaeufig';
/** Hinweis, solange keine Lizenz abgerufen ist (nur Box mit eingerichtetem Prüfer). */
export const HINWEIS_OHNE_LIZENZ = Object.freeze({
  stufe: /** @type {'gelb'} */ ('gelb'),
  text: 'Die Lizenz wurde noch nicht abgerufen. Bis dahin können keine weiteren Behandler:innen oder Standorte angelegt werden. Bitte „Lizenz aktualisieren“ wählen. Ihre Daten sind davon nicht betroffen.',
});

/**
 * Höchste Zahl je Praxis (Inhaber:in = Gruppe), mindestens 1. Zählweise wie der DB-Trigger 0147:
 * Gruppe = COALESCE(owner_id, id), nur aktive (is_active nicht false).
 * @param {Array<{ id?: string, owner_id?: string|null, is_active?: boolean|null }>} zeilen
 * @param {(z: any) => string|null|undefined} gruppe
 * @returns {number}
 */
export function hoechsteZahlJePraxis(zeilen, gruppe) {
  /** @type {Map<string, number>} */
  const n = new Map();
  for (const z of Array.isArray(zeilen) ? zeilen : []) {
    if (!z || z.is_active === false) continue;
    const g = gruppe(z);
    if (!g) continue;
    n.set(g, (n.get(g) || 0) + 1);
  }
  return Math.max(1, ...n.values());
}

/**
 * @typedef {object} Lizenz
 * @property {number} v
 * @property {string} box_id
 * @property {'solo'|'praxis'|'team'} paket
 * @property {number} max_behandler
 * @property {number} [max_standorte]
 * @property {'aktiv'|'mahnung'|'beendet'} stand
 * @property {number} gueltig_bis   Unix-Sekunden
 * @property {number} ausgestellt
 * @property {number} pruefen_bis
 * @property {number} lizenz_nr
 * @property {boolean} [ki_aktiv]
 */

/**
 * Lizenzschlüssel: kommagetrennt, je Eintrag `kid=base64url(SPKI-DER)` oder nur `base64url`.
 * @param {string|undefined|null} wert
 * @returns {Array<{ kid: string|null, key: crypto.KeyObject }>}
 */
export function leseSchluessel(wert) {
  const liste = [];
  for (const roh of String(wert || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const i = roh.indexOf('=');
    const kid = i > 0 ? roh.slice(0, i) : null;
    const b64 = i > 0 ? roh.slice(i + 1) : roh;
    try { liste.push({ kid, key: publicKeyLesen(b64) }); } catch { /* ungültiger Eintrag wird übersprungen */ }
  }
  return liste;
}

const istGanz = (/** @type {unknown} */ n, /** @type {number} */ min = 0) => Number.isInteger(n) && /** @type {number} */ (n) >= min;

/**
 * Umschlag `{lizenz, sig, kid}` prüfen: Signatur über genau die übertragenen Bytes, dann Inhalt.
 * @param {any} umschlag
 * @param {{ schluessel: Array<{kid: string|null, key: crypto.KeyObject}>, boxId: string }} p
 * @returns {{ ok: true, lizenz: Lizenz } | { ok: false, grund: string }}
 */
export function pruefeUmschlag(umschlag, { schluessel, boxId }) {
  if (!umschlag || typeof umschlag !== 'object') return { ok: false, grund: 'format' };
  const { lizenz: b64, sig, kid } = umschlag;
  if (typeof b64 !== 'string' || typeof sig !== 'string' || !RE_B64URL.test(b64) || !RE_B64URL.test(sig)) return { ok: false, grund: 'format' };
  if (!schluessel?.length) return { ok: false, grund: 'kein_schluessel' };
  const bytes = Buffer.from(b64, 'base64url');
  const sigBytes = Buffer.from(sig, 'base64url');
  // Passende kid zuerst; ohne passende kid alle Schlüssel (Schlüsselwechsel ohne Ausfall).
  const kandidaten = [...schluessel.filter((s) => s.kid && s.kid === kid), ...schluessel.filter((s) => !(s.kid && s.kid === kid))];
  const echt = kandidaten.some((s) => { try { return crypto.verify(null, bytes, s.key, sigBytes); } catch { return false; } });
  if (!echt) return { ok: false, grund: 'signatur' };

  /** @type {any} */
  let l;
  try { l = JSON.parse(bytes.toString('utf8')); } catch { return { ok: false, grund: 'format' }; }
  if (!l || typeof l !== 'object') return { ok: false, grund: 'format' };
  if (l.v !== 1) return { ok: false, grund: 'version' };
  if (l.box_id !== boxId) return { ok: false, grund: 'andere_box' };
  if (!istBoxPaket(l.paket) || !STAENDE.has(l.stand)) return { ok: false, grund: 'inhalt' };
  if (!istGanz(l.max_behandler, 1) || !istGanz(l.gueltig_bis) || !istGanz(l.ausgestellt) || !istGanz(l.pruefen_bis) || !istGanz(l.lizenz_nr)) return { ok: false, grund: 'inhalt' };
  if (l.max_standorte !== undefined && !istGanz(l.max_standorte, 1)) return { ok: false, grund: 'inhalt' };
  if (l.ki_aktiv !== undefined && typeof l.ki_aktiv !== 'boolean') return { ok: false, grund: 'inhalt' };
  return { ok: true, lizenz: /** @type {Lizenz} */ (l) };
}

/**
 * Modus nach Vertrag §4 (ohne Berücksichtigung des Schalters LIZENZ_SPERREN).
 * @param {Lizenz} l
 * @param {number} jetztSek
 * @returns {{ modus: 'voll'|'ohne_neue'|'nur_lesen', grund: null|'pruefung_ueberfaellig'|'nicht_geprueft'|'mahnung'|'abgelaufen'|'beendet' }}
 */
export function modusBerechnen(l, jetztSek) {
  if (l.stand === 'beendet') return { modus: 'nur_lesen', grund: 'beendet' };
  // Ablauf nach Zeit: Lesemodus nur, wenn Merkez das Vertragsende mit der eigenen Uhr bestätigt hat
  // (ausgestellt > gueltig_bis). Sagt nur die Box-Uhr "abgelaufen" (Uhr vorgesprungen, CMOS/NTP-Fehler,
  // Hochwasserstand bleibt danach stehen), wird nur das Hinzufügen gesperrt, nie die Daten (onprem 21.12.2026).
  if (jetztSek > l.gueltig_bis) {
    return l.ausgestellt > l.gueltig_bis ? { modus: 'nur_lesen', grund: 'abgelaufen' } : { modus: 'ohne_neue', grund: 'abgelaufen' };
  }
  if (l.stand === 'mahnung') return { modus: 'ohne_neue', grund: 'mahnung' };
  if (jetztSek > l.pruefen_bis + TOLERANZ_SEKUNDEN) return { modus: 'ohne_neue', grund: 'nicht_geprueft' };
  if (jetztSek > l.pruefen_bis) return { modus: 'voll', grund: 'pruefung_ueberfaellig' };
  return { modus: 'voll', grund: null };
}

/**
 * Hinweis für die Oberfläche. Ohne scharfe Sperren (LIZENZ_SPERREN=0) bleibt es bei einem sachlichen
 * gelben Hinweis, ohne Folgen anzukündigen, die noch nicht gelten.
 * @param {{ modus: string, grund: string|null }} m
 * @param {boolean} sperren
 * @returns {null | { stufe: 'gelb'|'rot', text: string }}
 */
export function hinweisFuer(m, sperren) {
  if (!m.grund) return null;
  if (m.grund === 'pruefung_ueberfaellig') {
    return { stufe: 'gelb', text: 'Die Lizenz konnte seit einiger Zeit nicht geprüft werden. Bitte stellen Sie sicher, dass die Box eine Internetverbindung hat.' };
  }
  if (!sperren) {
    return { stufe: 'gelb', text: 'Ihre Lizenz muss geprüft werden. Bitte wenden Sie sich an Praxura. Ihre Daten sind davon nicht betroffen.' };
  }
  if (m.modus === 'nur_lesen') {
    return { stufe: 'rot', text: 'Die Lizenz ist abgelaufen oder beendet. Ihre Daten bleiben les- und exportierbar. Bitte wenden Sie sich an Praxura.' };
  }
  return { stufe: 'rot', text: 'Die Lizenz ist in Klärung. Neue Behandler:innen und Standorte können vorerst nicht angelegt werden; alle Daten bleiben nutzbar. Bitte wenden Sie sich an Praxura.' };
}

// ───────────────────────── Datei im Volume ─────────────────────────

/** Eigenes, beschreibbares Volume (das Kimlik-Volume ist im api-Dienst nur lesbar). @param {Record<string, string|undefined>} [env] */
export function lizenzDatei(env = process.env) {
  return path.join(env.LIZENZ_DIR || '/var/lib/praxura/lizenz', 'lizenz.json');
}

/**
 * @param {string} pfad
 * @returns {{ umschlag: any, geprueft_am: number|null } | null}
 */
export function leseDatei(pfad) {
  try {
    const j = JSON.parse(fs.readFileSync(pfad, 'utf8'));
    if (!j || typeof j !== 'object') return null;
    return { umschlag: j.umschlag ?? null, geprueft_am: Number.isFinite(j.geprueft_am) ? j.geprueft_am : null };
  } catch { return null; }
}

/**
 * Atomar schreiben (Temp-Datei + rename), Rechte 0600.
 * @param {string} pfad
 * @param {{ umschlag: any, geprueft_am: number|null }} inhalt
 */
export function schreibeDatei(pfad, inhalt) {
  atomar(pfad, { v: 1, umschlag: inhalt.umschlag, geprueft_am: inhalt.geprueft_am });
}

/** @param {string} pfad @param {unknown} inhalt */
function atomar(pfad, inhalt) {
  fs.mkdirSync(path.dirname(pfad), { recursive: true, mode: 0o700 });
  const tmp = `${pfad}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(inhalt), { mode: 0o600 });
  fs.renameSync(tmp, pfad);
}

// Uhr-Hochwasserstand in EIGENER Datei: der stündliche Lauf fasst die Lizenzdatei nie an
// (sonst koennte ein Worker eine gerade angenommene neuere Lizenz mit altem Inhalt überschreiben).
/** @param {string} pfad Lizenzdatei */
const zeitPfad = (pfad) => path.join(path.dirname(pfad), 'zeit.json');
/** @param {string} pfad Lizenzdatei @returns {number} */
export function leseZeit(pfad) {
  try { const n = Number(JSON.parse(fs.readFileSync(zeitPfad(pfad), 'utf8')).zeit_max); return Number.isFinite(n) ? n : 0; } catch { return 0; }
}
/** @param {string} pfad Lizenzdatei @param {number} sek */
export function schreibeZeit(pfad, sek) { atomar(zeitPfad(pfad), { v: 1, zeit_max: sek }); }

// ───────────────────────── Dienst ─────────────────────────

/**
 * @typedef {object} LizenzZustand
 * @property {boolean} aktiv            Prüfer eingerichtet (LIZENZ_PUBKEY gesetzt)
 * @property {boolean} vorhanden        verifizierte Lizenz liegt vor
 * @property {string|null} paket
 * @property {number|null} max_behandler
 * @property {number|null} max_standorte
 * @property {string|null} stand
 * @property {number|null} gueltig_bis
 * @property {number|null} pruefen_bis
 * @property {number|null} lizenz_nr
 * @property {number|null} geprueft_am
 * @property {'voll'|'ohne_neue'|'nur_lesen'} modus   wirksamer Modus (ohne scharfe Sperren immer voll)
 * @property {string|null} grund
 * @property {boolean} sperren          LIZENZ_SPERREN=1
 * @property {boolean} uhr_unplausibel
 * @property {null | { stufe: 'gelb'|'rot', text: string }} hinweis
 */

/**
 * @param {object} o
 * @param {{ from: (t: string) => any } | null} [o.supabase]
 * @param {Record<string, string|undefined>} [o.env]
 * @param {() => number} [o.jetzt]                  ms
 * @param {typeof merkezFetch} [o.merkezFetchImpl]
 * @param {() => ({ boxId: string } & Record<string, any>) | null} [o.kimlikLader]
 * @param {{ log: Function, warn?: Function }} [o.log]
 * @param {string} [o.schluesselText]   Tests; Produktion nutzt die Konstante im Image
 * @param {boolean} [o.sperrenScharf]   Tests; Produktion nutzt die Konstante im Image
 * @param {() => boolean} [o.istBox]     Box-Erkennung (vorläufige Zeile nur auf der Box); Tests können ersetzen
 */
export function erzeugeLizenzDienst({ supabase = null, env = process.env, jetzt = Date.now, merkezFetchImpl = merkezFetch, kimlikLader = () => ladeKimlik(), log = console, schluesselText = LIZENZ_SCHLUESSEL, sperrenScharf = SPERREN_SCHARF, istBox = istKutu } = {}) {
  const schluessel = leseSchluessel(schluesselText);
  const aktiv = schluessel.length > 0;
  const aufBox = aktiv && istBox() === true;
  const sperren = sperrenScharf === true;
  const pfad = lizenzDatei(env);
  const warn = (/** @type {string} */ m) => { try { (log.warn || log.log)(`[lizenz] ${m}`); } catch { /* Log darf nie werfen */ } };

  /** @type {LizenzZustand} */
  const leerZustand = {
    aktiv, vorhanden: false, paket: null, max_behandler: null, max_standorte: null, stand: null, gueltig_bis: null,
    pruefen_bis: null, lizenz_nr: null, geprueft_am: null, modus: 'voll', grund: null, sperren, uhr_unplausibel: false,
    ki_aktiv: false,
    hinweis: aufBox ? { ...HINWEIS_OHNE_LIZENZ } : null,
  };
  /** @type {LizenzZustand} */
  let zustand = { ...leerZustand };
  /** @type {Lizenz|null} */
  let lizenz = null;
  let geladenAm = -Infinity;
  let geladenMtimeMs = -1;
  const FRISCH_MS = 30_000;

  /** @returns {number} */
  function dateiMtimeMs() {
    try { return fs.statSync(pfad).mtimeMs; } catch { return -1; }
  }

  /**
   * Datei lesen, Signatur prüfen, Zustand rechnen. Schreibt nur den Hochwasserstand (zeit.json), nie die Lizenz.
   * @param {{ schreibenZeit?: boolean }} [opt]
   * @returns {LizenzZustand}
   */
  function lokalLaden({ schreibenZeit = true } = {}) {
    geladenAm = jetzt();
    geladenMtimeMs = dateiMtimeMs();
    if (!aktiv) { zustand = { ...leerZustand }; lizenz = null; return zustand; }
    const datei = leseDatei(pfad);
    const kimlik = kimlikLader();
    if (!datei?.umschlag || !kimlik) { lizenz = null; zustand = { ...leerZustand }; return zustand; }
    const p = pruefeUmschlag(datei.umschlag, { schluessel, boxId: kimlik.boxId });
    if (!p.ok) { warn(`Lizenzdatei nicht gültig (${p.grund}) – wird beim nächsten Abruf ersetzt`); lizenz = null; zustand = { ...leerZustand }; return zustand; }

    const echt = Math.floor(jetzt() / 1000);
    const zeitMax = leseZeit(pfad);
    const uhrZurueck = echt < zeitMax - 300;                       // mehr als 5 min hinter dem höchsten gesehenen Zeitpunkt
    const rechenzeit = Math.max(echt, zeitMax, p.lizenz.ausgestellt);
    if (schreibenZeit && rechenzeit > zeitMax) {
      try { schreibeZeit(pfad, rechenzeit); } catch (e) { warn('Hochwasserstand nicht schreibbar: ' + /** @type {Error} */ (e)?.message); }
    }
    const m = modusBerechnen(p.lizenz, rechenzeit);
    lizenz = p.lizenz;
    zustand = {
      aktiv, vorhanden: true, paket: p.lizenz.paket, max_behandler: p.lizenz.max_behandler, max_standorte: p.lizenz.max_standorte ?? 1,
      stand: p.lizenz.stand, gueltig_bis: p.lizenz.gueltig_bis, pruefen_bis: p.lizenz.pruefen_bis, lizenz_nr: p.lizenz.lizenz_nr,
      geprueft_am: datei.geprueft_am, modus: sperren ? m.modus : 'voll', grund: m.grund, sperren, uhr_unplausibel: uhrZurueck,
      ki_aktiv: p.lizenz.ki_aktiv === true && m.modus !== 'nur_lesen',
      hinweis: hinweisFuer(m, sperren),
    };
    return zustand;
  }

  /** In die Tabelle schreiben, die der DB-Trigger liest. Ohne Lizenz wird nichts angefasst. */
  async function inDbSchreiben() {
    if (!supabase || !lizenz || !zustand.vorhanden) return { ok: true, geschrieben: false };
    // lizenz_nr läuft in der DB nie rückwärts (Wettlauf zweier Worker, zurückgespielte Datei).
    try {
      const { data: db } = await supabase.from('box_lizenz_status').select('lizenz_nr').eq('id', true).maybeSingle();
      if (db && Number(db.lizenz_nr) > lizenz.lizenz_nr) { warn('DB-Stand hat neuere lizenz_nr – nicht überschrieben'); return { ok: true, geschrieben: false }; }
    } catch { /* DB-Lesefehler: der Upsert unten meldet es ggf. */ }
    const { error } = await supabase.from('box_lizenz_status').upsert({
      id: true,
      paket: lizenz.paket,
      max_behandler: lizenz.max_behandler,
      max_standorte: lizenz.max_standorte ?? 1,
      modus: zustand.modus,
      lizenz_nr: lizenz.lizenz_nr,
      aktualisiert_am: new Date(jetzt()).toISOString(),
    }, { onConflict: 'id' });
    if (error) { warn('box_lizenz_status nicht schreibbar: ' + (error.message || error.code)); return { ok: false, geschrieben: false }; }
    return { ok: true, geschrieben: true };
  }

  /**
   * Vorläufige Zeile, wenn weder gültige Lizenz noch DB-Zeile existiert (siehe Kopf). Fasst eine vorhandene
   * Zeile nie an (insert-if-absent), schreibt nie im SaaS. Lesefehler → nichts schreiben, nächster Lauf versucht es erneut.
   * @returns {Promise<{ ok: boolean, geschrieben: boolean }>}
   */
  async function vorlaeufigSichern() {
    if (!aufBox || !supabase || lizenz) return { ok: true, geschrieben: false };
    try {
      const { data: db, error: e0 } = await supabase.from('box_lizenz_status').select('lizenz_nr').eq('id', true).maybeSingle();
      if (e0) { warn('box_lizenz_status nicht lesbar: ' + (e0.message || e0.code)); return { ok: false, geschrieben: false }; }
      if (db) return { ok: true, geschrieben: false };
      const { data: profile, error: e1 } = await supabase.from('profiles').select('id, owner_id, is_active, azubi, azubi_bis').eq('ist_behandler', true);
      const { data: standorte, error: e2 } = await supabase.from('businesses').select('owner_id');
      if (e1 || e2 || !Array.isArray(profile) || !Array.isArray(standorte)) { warn('Zählung für vorläufige Grenze fehlgeschlagen'); return { ok: false, geschrieben: false }; }
      // Erststart vor Anlage der Inhaber:in: noch niemand zu zählen → nichts einfrieren (sonst Grenze 1 für eine ehrliche Box).
      if (!profile.some((z) => z && z.is_active !== false)) return { ok: true, geschrieben: false };
      // Azubis in der Frist zählen nicht (0176).
      const maxB = Math.max(1, hoechsteZahlJePraxis(profile.filter((z) => !(z?.azubi && Date.parse(z.azubi_bis) > jetzt())), (z) => z.owner_id || z.id));
      const maxS = hoechsteZahlJePraxis(standorte, (z) => z.owner_id);
      const { error } = await supabase.from('box_lizenz_status').upsert({
        id: true, paket: PAKET_VORLAEUFIG, max_behandler: maxB, max_standorte: maxS, modus: 'voll', lizenz_nr: 0,
        aktualisiert_am: new Date(jetzt()).toISOString(),
      }, { onConflict: 'id', ignoreDuplicates: true });
      if (error) { warn('vorläufige Lizenzzeile nicht schreibbar: ' + (error.message || error.code)); return { ok: false, geschrieben: false }; }
      warn(`Keine Lizenz: vorläufige Grenze gesetzt (Behandler:innen ${maxB}, Standorte ${maxS}) bis zum ersten Abruf`);
      return { ok: true, geschrieben: true };
    } catch (e) {
      warn('vorläufige Grenze: ' + /** @type {Error} */ (e)?.message);
      return { ok: false, geschrieben: false };
    }
  }

  /** Lokale Prüfung der abgelegten Lizenz + DB-Stand nachziehen (stündlich, z. B. wenn pruefen_bis verstreicht). */
  async function pruefen() {
    lokalLaden();
    if (lizenz) await inDbSchreiben();
    else await vorlaeufigSichern();
    await abgleichen();
    return zustand;
  }

  /** Uhr-Stand und Vertretungs-/Azubi-Zähler zwischen Datei und DB abgleichen (0176, nur Box). */
  async function abgleichen() {
    if (!aufBox || !supabase) return;
    try {
      const uhrSek = Math.max(Math.floor(jetzt() / 1000), leseZeit(pfad));
      if (uhrSek > leseZeit(pfad)) schreibeZeit(pfad, uhrSek);
      await zaehlerAbgleichen({ supabase, pfad, uhrSek, warn });
    } catch (e) {
      warn('Zähler-Abgleich: ' + /** @type {Error} */ (e)?.message);
    }
  }

  /** @returns {Promise<number>} höchste bekannte lizenz_nr (Datei oder DB) */
  async function bekannteNr() {
    let nr = lizenz?.lizenz_nr ?? 0;
    if (supabase) {
      try {
        const { data } = await supabase.from('box_lizenz_status').select('lizenz_nr').eq('id', true).maybeSingle();
        if (data && Number(data.lizenz_nr) > nr) nr = Number(data.lizenz_nr);
      } catch { /* DB nicht erreichbar: Datei-Stand genügt */ }
    }
    return nr;
  }

  /**
   * Umschlag prüfen und – wenn gültig und nicht älter als bekannt – ablegen und in die DB schreiben.
   * @param {any} umschlag
   * @returns {Promise<{ ok: boolean, grund?: string, zustand: LizenzZustand }>}
   */
  async function annehmen(umschlag) {
    if (!aktiv) return { ok: false, grund: 'inaktiv', zustand };
    const kimlik = kimlikLader();
    if (!kimlik) return { ok: false, grund: 'keine_kimlik', zustand };
    const p = pruefeUmschlag(umschlag, { schluessel, boxId: kimlik.boxId });
    if (!p.ok) { warn(`Lizenz abgelehnt (${p.grund})`); return { ok: false, grund: p.grund, zustand }; }
    lokalLaden({ schreibenZeit: false });
    const bekannt = await bekannteNr();
    if (p.lizenz.lizenz_nr < bekannt) { warn('Lizenz abgelehnt (ältere lizenz_nr)'); return { ok: false, grund: 'zu_alt', zustand }; }
    const echt = Math.floor(jetzt() / 1000);
    schreibeDatei(pfad, { umschlag, geprueft_am: echt });
    // Eine frisch von Merkez signierte Lizenz belegt die echte Zeit: ein einmal vorgestellter Hochwasserstand
    // (leere Uhrbatterie, falsche Zeitquelle) wird hier auf die signierte Ausstellungszeit zurückgesetzt.
    schreibeZeit(pfad, Math.max(p.lizenz.ausgestellt, Math.min(echt, p.lizenz.ausgestellt + 2 * TAG)));
    lokalLaden({ schreibenZeit: false });
    await inDbSchreiben();
    return { ok: true, zustand };
  }

  /**
   * Bei Merkez erneuern (Vertrag §3). Fehler lassen die alte Lizenz unverändert.
   * @returns {Promise<{ ok: boolean, grund?: string, zustand: LizenzZustand }>}
   */
  async function erneuern() {
    if (!aktiv) return { ok: false, grund: 'inaktiv', zustand };
    if (!env.MERKEZ_URL) return { ok: false, grund: 'keine_merkez_url', zustand };
    const kimlik = kimlikLader();
    if (!kimlik) return { ok: false, grund: 'keine_kimlik', zustand };
    lokalLaden({ schreibenZeit: false });
    let antwort;
    try {
      antwort = await merkezFetchImpl('/v1/lizenz/erneuern', { method: 'POST', body: { lizenz_nr: await bekannteNr() }, kimlik: /** @type {any} */ (kimlik) });
    } catch (e) {
      warn('Abruf fehlgeschlagen: ' + /** @type {Error} */ (e)?.message);
      return { ok: false, grund: 'netz', zustand };
    }
    if (antwort.status === 401) return { ok: false, grund: 'signatur_abgelehnt', zustand };
    if (antwort.status === 404) return { ok: false, grund: 'unbekannt', zustand };
    if (!antwort.ok) return { ok: false, grund: 'merkez_fehler', zustand };
    return annehmen(antwort.json);
  }

  /** Cluster: Worker 0 erneuert; übrige Worker erkennen neue Datei sofort über mtimeMs (sonst spätestens nach 30 s). */
  function frisch() {
    if (!aktiv) return;
    const mtime = dateiMtimeMs();
    const alter = jetzt() - geladenAm;
    if (mtime !== geladenMtimeMs || alter >= FRISCH_MS || alter < 0) lokalLaden({ schreibenZeit: false });
  }

  /** Verifizierte Lizenz fürs Entitlements-Modul (stand spiegelt den wirksamen Modus). */
  function fuerEntitlements() {
    frisch();
    if (!lizenz) return null;
    const stand = zustand.modus === 'nur_lesen' ? 'beendet' : zustand.modus === 'ohne_neue' ? 'mahnung' : 'aktiv';
    return { paket: lizenz.paket, max_behandler: lizenz.max_behandler, max_standorte: lizenz.max_standorte ?? 1, stand };
  }

  return { aktiv, aufBox, sperren, pfad, pruefen, erneuern, annehmen, fuerEntitlements, zustand: () => { frisch(); return zustand; }, lokalLaden, vorlaeufigSichern, abgleichen };
}

// ───────────────────────── Nachtjob ─────────────────────────

/**
 * Täglich einmal in einer zufälligen Minute zwischen 01:00 und 05:00 (Berliner Zeit) erneuern,
 * dazu stündlich lokal prüfen. Nur Worker 0, nur mit eingerichtetem Prüfer.
 * @param {object} o
 * @param {ReturnType<typeof erzeugeLizenzDienst>} o.dienst
 * @param {Record<string, string|undefined>} [o.env]
 * @param {() => number} [o.jetzt]
 * @param {() => number} [o.zufall]
 * @param {{ setTimeout: typeof setTimeout, setInterval: typeof setInterval, clearTimeout?: typeof clearTimeout, clearInterval?: typeof clearInterval }} [o.timer]
 * @param {{ log: Function, warn?: Function }} [o.log]
 * @param {string} [o.tz]
 */
export function starteLizenzJob({ dienst, env = process.env, jetzt = Date.now, zufall = Math.random, timer = { setTimeout, setInterval }, log = console, tz = 'Europe/Berlin' }) {
  if (!dienst?.aktiv) return null;
  if (env.NODE_APP_INSTANCE !== undefined && env.NODE_APP_INSTANCE !== null && String(env.NODE_APP_INSTANCE) !== '0') return null;

  const slotMinute = 60 + Math.floor(zufall() * 240);          // Minute des Tages: 01:00 … 04:59
  const SPERRE_NACH_FEHLER_MS = 30 * 60_000;
  /** @type {string | null} */ let erledigtFuer = null;
  let letzterVersuch = 0;
  let letzteLokalpruefung = 0;
  let laeuft = false;

  const tick = async () => {
    if (laeuft) return;
    laeuft = true;
    try {
      const jetztMs = jetzt();
      const teile = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(jetztMs));
      const g = (/** @type {string} */ t) => teile.find((x) => x.type === t)?.value || '0';
      const heute = `${g('year')}-${g('month')}-${g('day')}`;
      const minuteDesTages = Number(g('hour')) * 60 + Number(g('minute'));

      if (jetztMs - letzteLokalpruefung >= 3_600_000) { letzteLokalpruefung = jetztMs; await dienst.pruefen(); }
      // Ohne gültige Lizenz (Erststart, gelöschte Datei) nicht bis zum Nachtfenster warten: sofort, dann alle 30 min.
      const ohneLizenz = dienst.aufBox === true && typeof dienst.zustand === 'function' && dienst.zustand()?.vorhanden === false;
      const faellig = ohneLizenz || (erledigtFuer !== heute && minuteDesTages >= slotMinute);
      if (faellig && jetztMs - letzterVersuch >= SPERRE_NACH_FEHLER_MS) {
        letzterVersuch = jetztMs;
        const r = await dienst.erneuern();
        log.log(`[lizenz] Erneuerung: ${r.ok ? 'ok' : 'nicht möglich (' + r.grund + ')'}`);
        if (r.ok) erledigtFuer = heute;
      }
    } catch (err) {
      try { (log.warn || log.log)(`[lizenz] Unerwarteter Fehler: ${/** @type {Error} */ (err)?.message || err}`); } catch { /* Log darf nie werfen */ }
    } finally {
      laeuft = false;
    }
  };

  const t1 = timer.setTimeout(tick, 20_000);
  const t2 = timer.setInterval(tick, 60_000);
  for (const t of [t1, t2]) if (t && typeof t.unref === 'function') { try { t.unref(); } catch { /* egal */ } }
  return { tick, slotMinute, stop() { (timer.clearTimeout || clearTimeout)(t1); (timer.clearInterval || clearInterval)(t2); } };
}
