// Lizenzausstellung des Merkez (O-33, api-backend/merkez-istemci/LIZENZ-VERTRAG.md §2, §3, §5, §8).
//
// Merkez ist Eigentümer der Lizenz (Spalten in `boxes`). Die Box holt sie signiert über
// POST /v1/lizenz/erneuern und prüft sie mit dem öffentlichen Schlüssel, der als Code-Konstante
// im Box-Image steht (api-backend/merkez-istemci/lizenz-schluessel.js).
//
// Schlüssel: eigenes Ed25519-Paar NUR für Lizenzen (nicht der Admin- oder Box-Schlüssel).
// Der private Teil liegt als PKCS#8-PEM-Datei (0600) auf Merkez, Pfad in LIZENZ_PRIVKEY_DATEI.
// Ohne Schlüssel stellt Merkez keine Lizenz aus (503) — die Box behält dann ihren alten Stand.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { BOX_PAKETE, istBoxPaket } from '../api-backend/lib/pakete.js';

export const TAG = 86400;
export const PRUEF_INTERVALL_SEK = 30 * TAG;     // pruefen_bis = ausgestellt + 30 Tage (§2)
export const LIZENZ_STAENDE = Object.freeze(['aktiv', 'mahnung', 'beendet']);
const MAX_BEHANDLER_OBERGRENZE = 500;            // Tippfehler-Schutz, kein Geschäftslimit
const MAX_STANDORTE_OBERGRENZE = 50;

/** Schlüssel-ID: aus dem öffentlichen Schlüssel abgeleitet, damit sie nie von Hand gepflegt werden muss. */
export function kidAusPublicKey(publicKey) {
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  return 'l' + crypto.createHash('sha256').update(spki).digest('base64url').slice(0, 11);
}

/** Box-Eintrag für lizenz-schluessel.js: `kid=base64url(SPKI-DER)`. */
export function publicKeyEintrag(publicKey) {
  return `${kidAusPublicKey(publicKey)}=${publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')}`;
}

/** Neues Paar erzeugen (nur für den Admin-Befehl lizenz-schluessel-neu). */
export function schluesselErzeugen() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  return {
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    eintrag: publicKeyEintrag(publicKey),
    kid: kidAusPublicKey(publicKey),
  };
}

/**
 * Privaten Lizenzschlüssel laden. null = nicht eingerichtet (Merkez stellt dann nichts aus).
 * Wirft, wenn der Pfad gesetzt, die Datei aber unlesbar/kein Ed25519 ist — lieber beim Start scheitern.
 * @param {string|undefined|null} pfad
 */
export function ladeLizenzSchluessel(pfad) {
  if (!pfad) return null;
  const pem = fs.readFileSync(pfad, 'utf8');
  const privateKey = crypto.createPrivateKey(pem);
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('LIZENZ_PRIVKEY_DATEI ist kein Ed25519-Schlüssel');
  const publicKey = crypto.createPublicKey(privateKey);
  return { privateKey, kid: kidAusPublicKey(publicKey), eintrag: publicKeyEintrag(publicKey) };
}

/** true, wenn für diese Box eine Lizenz gesetzt ist (alle Pflichtspalten gefüllt). */
export function hatLizenz(box) {
  return !!box && istBoxPaket(box.paket) && Number.isInteger(box.max_behandler)
    && Number.isInteger(box.gueltig_bis) && LIZENZ_STAENDE.includes(box.lizenz_stand)
    && Number.isInteger(box.lizenz_nr) && box.lizenz_nr >= 1;
}

/** Lizenzdokument §2 aus der boxes-Zeile. */
export function lizenzDokument(box, jetztSek) {
  return {
    v: 1,
    box_id: box.box_id,
    paket: box.paket,
    max_behandler: box.max_behandler,
    max_standorte: box.max_standorte ?? 1,
    stand: box.lizenz_stand,
    gueltig_bis: box.gueltig_bis,
    ausgestellt: jetztSek,
    pruefen_bis: jetztSek + PRUEF_INTERVALL_SEK,
    lizenz_nr: box.lizenz_nr,
    ki_aktiv: box.ki_status === 'aktiv',
  };
}

/** Umschlag §2: Signatur über genau die übertragenen Bytes (keine Kanonisierung nötig). */
export function signiereLizenz(dokument, schluessel) {
  const bytes = Buffer.from(JSON.stringify(dokument), 'utf8');
  const sig = crypto.sign(null, bytes, schluessel.privateKey);
  return { lizenz: bytes.toString('base64url'), sig: sig.toString('base64url'), kid: schluessel.kid };
}

/**
 * Ende eines Kalendertags in Europe/Berlin als Unix-Sekunden (23:59:59 Ortszeit).
 * @param {string} datum JJJJ-MM-TT
 */
export function tagesEndeBerlin(datum) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(datum));
  if (!m) throw new Error('Datum muss JJJJ-MM-TT sein');
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const utcMitternachtFolgetag = Date.UTC(y, mo - 1, d + 1);
  const probe = new Date(Date.UTC(y, mo - 1, d, 12));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) throw new Error('Ungültiges Datum: ' + datum);
  // Versatz Berlin↔UTC am Folgetag 00:00 (Sommer +2 h, Winter +1 h)
  const teile = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', timeZoneName: 'shortOffset' })
    .formatToParts(new Date(utcMitternachtFolgetag)).find((p) => p.type === 'timeZoneName')?.value || 'GMT+1';
  const vm = /GMT([+-]\d+)/.exec(teile);
  const versatzStd = vm ? Number(vm[1]) : 1;
  return Math.floor((utcMitternachtFolgetag - versatzStd * 3_600_000) / 1000) - 1;
}

/**
 * Eingaben für lizenz-setzen prüfen und mit der bestehenden Lizenz zusammenführen.
 * Fehlende Felder bleiben wie bisher; ohne bisherige Lizenz sind paket + gueltig_bis Pflicht.
 * max_behandler fehlt bei Paketwechsel → Standard des Pakets (lib/pakete.js).
 * @param {object|null} alt boxes-Zeile
 * @param {{ paket?: string, max_behandler?: number, max_standorte?: number, gueltig_bis?: number, stand?: string }} eingabe
 * @returns {{ paket: string, max_behandler: number, max_standorte: number, gueltig_bis: number, stand: string }}
 */
export function lizenzEingabePruefen(alt, eingabe) {
  const vorhanden = hatLizenz(alt);
  const paket = eingabe.paket ?? (vorhanden ? alt.paket : undefined);
  if (!istBoxPaket(paket)) throw new Error('paket muss solo, praxis oder team sein');
  const paketGewechselt = !vorhanden || paket !== alt.paket;

  let maxBehandler = eingabe.max_behandler;
  if (maxBehandler === undefined) maxBehandler = paketGewechselt ? BOX_PAKETE[paket].max_behandler : alt.max_behandler;
  if (!Number.isInteger(maxBehandler) || maxBehandler < 1 || maxBehandler > MAX_BEHANDLER_OBERGRENZE) {
    throw new Error(`max_behandler muss eine ganze Zahl zwischen 1 und ${MAX_BEHANDLER_OBERGRENZE} sein`);
  }
  let maxStandorte = eingabe.max_standorte;
  if (maxStandorte === undefined) maxStandorte = vorhanden ? (alt.max_standorte ?? 1) : BOX_PAKETE[paket].max_standorte;
  if (!Number.isInteger(maxStandorte) || maxStandorte < 1 || maxStandorte > MAX_STANDORTE_OBERGRENZE) {
    throw new Error(`max_standorte muss eine ganze Zahl zwischen 1 und ${MAX_STANDORTE_OBERGRENZE} sein`);
  }
  const gueltigBis = eingabe.gueltig_bis ?? (vorhanden ? alt.gueltig_bis : undefined);
  if (!Number.isInteger(gueltigBis) || gueltigBis <= 0) throw new Error('gueltig_bis fehlt (Datum JJJJ-MM-TT)');
  const stand = eingabe.stand ?? (vorhanden ? alt.lizenz_stand : 'aktiv');
  if (!LIZENZ_STAENDE.includes(stand)) throw new Error('stand muss aktiv, mahnung oder beendet sein');
  return { paket, max_behandler: maxBehandler, max_standorte: maxStandorte, gueltig_bis: gueltigBis, stand };
}

/** Lizenzfelder einer boxes-Zeile für Listen/Antworten (null, wenn keine Lizenz gesetzt). */
export function lizenzSicht(box) {
  if (!hatLizenz(box)) return null;
  return {
    paket: box.paket,
    max_behandler: box.max_behandler,
    max_standorte: box.max_standorte ?? 1,
    gueltig_bis: box.gueltig_bis,
    stand: box.lizenz_stand,
    lizenz_nr: box.lizenz_nr,
    abgerufen_am: box.lizenz_abgerufen_am ?? null,
    geaendert_am: box.lizenz_geaendert_am ?? null,
  };
}
