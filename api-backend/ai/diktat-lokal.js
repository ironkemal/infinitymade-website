/**
 * diktat-lokal.js — Sprachdiktat im eigenen Container der Praxis-Box (24.12.2026).
 *
 * Entscheidungen (guvenlik + onprem + legal-de, 24.12.2026):
 * - Nur in der Box und nur mit DIKTAT_LOKAL=1. Die Adresse steht fest im Code: eine frei setzbare URL könnte
 *   Patientensprache nach außen lenken. Im SaaS wird der Schalter ignoriert und gemeldet.
 * - Eigener Weg: kein Azure, kein Jeton, auch nicht ersatzweise. Ist der Dienst nicht da, gibt es kein Diktat.
 * - Weder Ton noch Text erscheinen in Log, Audit oder Fehlermeldung.
 */
import { lookup } from 'node:dns/promises';
import { networkInterfaces, totalmem } from 'node:os';
import { BlockList } from 'node:net';
import { istKutu } from '../lib/dagitim.js';
import { gleicheFachwoerterAn } from './diktat-fachwoerter.js';

export const LOKALES_MODELL = 'lokal';
const ADRESSE = 'http://diktat:8080/transkribieren';
/** 3 Minuten Ton brauchen auf 2 Kernen rund 40 s; davor können bis zu drei Aufnahmen warten. */
const WARTEZEIT_MS = 170_000;
export const MAX_SEKUNDEN = 185;

let gemeldet = false;

/** @returns {boolean} */
export function lokalesDiktatAktiv() {
  if (process.env.DIKTAT_LOKAL !== '1') return false;
  if (istKutu()) return true;
  if (!gemeldet) { gemeldet = true; console.warn('[ai/diktat] DIKTAT_LOKAL_NUR_BOX'); }
  return false;
}

/**
 * Warum das Diktat auf einer Box aus ist. Dieselbe Schwelle wie onprem/diktat.sh und update.sh (7 volle GB).
 * @param {number} [bytes] Arbeitsspeicher des Servers
 * @returns {'speicher' | 'aus' | null} null = eingeschaltet oder keine Box
 */
export function lokalesDiktatGrund(bytes = totalmem()) {
  if (!istKutu() || lokalesDiktatAktiv()) return null;
  return Math.floor(bytes / 1024 ** 3) < 7 ? 'speicher' : 'aus';
}

/** @param {string} code */
const fehler = (code) => Object.assign(new Error(code), { code });

/**
 * Dauer aus den Daten selbst, nicht aus einer Angabe des Browsers. Erwartet PCM16 mono 16 kHz;
 * genau geprüft wird das Format im Dienst.
 * @param {Buffer} wav
 */
export function wavSekunden(wav) {
  if (!Buffer.isBuffer(wav) || wav.length < 46 || wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 8, 12) !== 'WAVE') return null;
  return Math.round((wav.length - 44) / 32000);
}

/**
 * Liegt die Adresse in einem Netz, an dem dieser Container selbst hängt (Docker-Netze der Box)?
 * @param {string} ip @param {ReturnType<typeof networkInterfaces>} netze
 */
function imEigenenNetz(ip, netze) {
  const erlaubt = new BlockList();
  for (const n of Object.values(netze).flat()) {
    if (n && !n.internal && n.family === 'IPv4' && n.cidr) erlaubt.addSubnet(n.address, Number(n.cidr.split('/')[1]), 'ipv4');
  }
  return erlaubt.check(ip, 'ipv4');
}

/**
 * Läuft der Container nicht, reicht Docker den Namen `diktat` an den DNS der Praxis weiter — ein fremdes Gerät
 * gleichen Namens bekäme sonst Patientensprache (guvenlik S-100). Deshalb: Namen selbst auflösen, nur Adressen im
 * eigenen Docker-Netz annehmen und genau diese Adresse ansprechen.
 * @param {string} url @param {RequestInit} init
 * @param {{ aufloesen?: (name: string) => Promise<string>, netze?: () => ReturnType<typeof networkInterfaces>, senden?: typeof fetch }} [o]
 */
export async function sendeImKutuNetz(url, init, { aufloesen = async (name) => (await lookup(name, { family: 4 })).address, netze = networkInterfaces, senden = fetch } = {}) {
  const ziel = new URL(url);
  const ip = await aufloesen(ziel.hostname);
  if (!imEigenenNetz(ip, netze())) throw fehler('DIKTAT_LOKAL_NICHT_BEREIT');
  ziel.hostname = ip;
  return senden(ziel.href, init);
}

/**
 * @param {Buffer} wav
 * @param {{ signal?: AbortSignal, fetchImpl?: (url: string, init: RequestInit) => Promise<Response> }} [o]
 * @returns {Promise<{ text: string, korrekturen: { gehoert: string, ersetzt: string }[] }>}
 */
export async function transkribiereLokal(wav, { signal, fetchImpl = sendeImKutuNetz } = {}) {
  /** @type {Response} */
  let res;
  /** @type {any} */
  let daten;
  try {
    const zeit = AbortSignal.timeout(WARTEZEIT_MS);
    res = await fetchImpl(ADRESSE, {
      method: 'POST', redirect: 'error', headers: { 'content-type': 'audio/wav' }, body: new Uint8Array(wav),
      signal: signal ? AbortSignal.any([signal, zeit]) : zeit,
    });
    daten = await res.json();
  } catch {
    throw fehler(signal?.aborted ? 'AI_ABORTED' : 'DIKTAT_LOKAL_NICHT_BEREIT');
  }
  if (res.status === 503 && daten?.code === 'BESETZT') throw fehler('DIKTAT_LOKAL_BESETZT');
  if (res.status === 400 || res.status === 413 || res.status === 415) throw fehler('KI_SCHEMA');
  if (!res.ok || typeof daten?.text !== 'string') throw fehler('DIKTAT_LOKAL_NICHT_BEREIT');
  return gleicheFachwoerterAn(daten.text);
}
