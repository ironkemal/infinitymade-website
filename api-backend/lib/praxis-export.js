// Vollständiger Praxis-Export (Konsey 21.12.2026, Kutu Vertragsende): EIN ZIP mit allen Praxisdaten als
// CSV (eine Datei je Tabelle) plus den vorhandenen Dokumenten (Verordnungsbilder, Abrechnungsdateien, PDF,
// Formulare), lesbar ohne Praxura. Quelle der Tabellen ist die DSGVO-Klassifikation (dsgvo/klassifikation.js),
// damit Auskunft, Löschung und Export nie auseinanderlaufen; neue Tabelle dort = automatisch hier.
// Mandantengrenze: jede Abfrage filtert auf die Inhaber-ID; der Aufrufer (routes/praxis-export.js) lässt nur
// den Inhaber zu. Zugangsgeheimnisse werden wie in der Auskunft ausgeblendet. Es gibt keinen neuen Datenfluss
// zu Dritten: die Bytes gehen ausschließlich in die Antwort an den angemeldeten Inhaber.
import { TABELLEN, BUCKETS } from '../dsgvo/klassifikation.js';
import { ladeTabelle } from '../dsgvo/export.js';
import { createZip, ZIP_MAX_EINTRAEGE } from './zip.js';
import { istPraxisPfad } from './storage-pfad.js';
import { alleSeiten } from './praxis-nutzung.js';

/** Technische/fremde Tabellen, die nicht zu den Praxisdaten gehören (mit Begründung im Manifest). */
export const AUSGESCHLOSSEN = Object.freeze({
  kiosk_pins: 'Zugangsgeheimnis (PIN-Hash)',
  calendar_integrations: 'Zugangsdaten externer Kalender (Tokens)',
  praxura_setup: 'Einrichtungsstatus der Software',
  pending_signups: 'Registrierungs-Zwischenstand',
  scraper_data: 'Vertriebsdaten von Praxura, keine Praxisdaten',
  b2b_contacts: 'Vertriebsdaten von Praxura, keine Praxisdaten',
  referral_drafts: 'Vertriebsdaten von Praxura, keine Praxisdaten',
  email_logs: 'Technisches Versandprotokoll von Praxura',
  chatbot_usage: 'Technischer Zähler',
  ai_audit_log: 'Technisches KI-Protokoll',
  data_access_log: 'Technisches Zugriffsprotokoll (Auskunft: Datenschutz-Export)',
});

const MAX_DATEI_BYTES = 200 * 1024 * 1024;
const EINTRAEGE_RESERVE = 200; // Platz für Tabellen, Manifest, README

/** @param {unknown} v */
export function csvZelle(v) {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  // Tabellenkalkulation darf Inhalte nicht als Formel ausführen (CSV-Injection): Apostroph davor, Zahlen bleiben.
  if (/^[=+\-@\t\r]/.test(s) && !/^[-+]?\d+([.,]\d+)?$/.test(s)) s = "'" + s;
  return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** CSV mit Semikolon (deutsches Excel), UTF-8 mit BOM, CRLF. @param {Array<Record<string, unknown>>} zeilen */
export function tabelleZuCsv(zeilen) {
  /** @type {string[]} */
  const spalten = [];
  const gesehen = new Set();
  for (const z of zeilen) for (const k of Object.keys(z)) if (!gesehen.has(k)) { gesehen.add(k); spalten.push(k); }
  const kopf = spalten.map(csvZelle).join(';');
  const rumpf = zeilen.map((z) => spalten.map((k) => csvZelle(z[k])).join(';'));
  return '\ufeff' + [kopf, ...rumpf].join('\r\n') + '\r\n';
}

/** Pfadsegmente für das Archiv unschädlich machen. @param {string} p */
export function archivPfad(p) {
  return String(p).split('/').filter((s) => s && s !== '.' && s !== '..').map((s) => s.replace(/[\\:*?"<>|\u0000-\u001f]/g, '_')).join('/');
}

/** Abgelehnten Pfad gefahrlos in FEHLER.txt nennen: einzeilig, gekürzt, ohne Query (könnte ein Token sein). @param {string} p */
function pfadLesbar(p) {
  return p.split('?')[0].replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, '_').slice(0, 200);
}

/** Tabellen, die der Inhaber exportieren darf (in der Box ohne SaaS-eigene). @param {boolean} istKutu */
export function exportTabellen(istKutu) {
  return TABELLEN.filter((t) => t.export && !(istKutu && t.nurSaas) && !Object.hasOwn(AUSGESCHLOSSEN, t.table));
}

/**
 * Lädt alle Dokumentpfade je Bucket (nur Zeilen dieses Inhabers).
 * @param {any} supabase @param {string} ownerId
 * @returns {Promise<{ pfade: Array<{ bucket: string, pfad: string }>, fehler: string[] }>}
 */
async function sammlePfade(supabase, ownerId) {
  /** @type {Array<{ bucket: string, pfad: string }>} */
  const pfade = [];
  /** @type {string[]} */
  const fehler = [];
  const gesehen = new Set();
  for (const b of BUCKETS) {
    for (const [tabelle, spalte] of b.pfadQuellen) {
      try {
        // Sortiert nach id: ohne feste Reihenfolge überspringt oder doppelt .range() Zeilen ab 1000.
        const rows = await alleSeiten((von, bis) => supabase.from(tabelle).select(spalte)
          .eq('owner_id', ownerId).not(spalte, 'is', null).order('id').range(von, bis));
        for (const r of rows) {
          const p = r[spalte];
          if (typeof p !== 'string' || !p) continue;
          const k = b.bucket + '\u0000' + p;
          if (gesehen.has(k)) continue;
          gesehen.add(k);
          // service_role umgeht die Storage-Policies: nur Pfade im Ordner dieser Praxis laden, den Rest melden.
          if (istPraxisPfad(p, ownerId)) pfade.push({ bucket: b.bucket, pfad: p });
          else fehler.push(`Dokument ${b.bucket}/${pfadLesbar(p)}: ungültiger Dateipfad in ${tabelle}.${spalte}, nicht geladen`);
        }
      } catch (e) {
        fehler.push(`${tabelle}.${spalte}: ${/** @type {Error} */ (e).message}`);
      }
    }
  }
  return { pfade, fehler };
}

/**
 * Schreibt den Export als ZIP in `schreibe`. Wirft nur bei nicht behebbaren Fehlern (Ausgabe kaputt);
 * einzelne Tabellen-/Dateifehler stehen im Manifest und in FEHLER.txt, nie stillschweigend.
 * @param {any} supabase service_role-Client
 * @param {{ ownerId: string, istKutu: boolean, schreibe: (b: Buffer) => void | Promise<void>, jetzt?: Date }} o
 */
export async function praxisExportSchreiben(supabase, { ownerId, istKutu, schreibe, jetzt = new Date() }) {
  const zip = createZip(schreibe, { jetzt });
  /** @type {Array<{ tabelle: string, zeilen: number, datei: string }>} */
  const tabellen = [];
  /** @type {string[]} */
  const fehler = [];

  for (const t of exportTabellen(istKutu)) {
    try {
      const rows = await ladeTabelle(supabase, t.table, t.export?.select || '*', /** @type {string} */ (t.export?.filter), ownerId);
      if (!rows.length) continue; // leere Tabellen weglassen, Manifest nennt nur Vorhandenes
      const datei = `daten/${t.table}.csv`;
      await zip.add(datei, tabelleZuCsv(rows));
      tabellen.push({ tabelle: t.table, zeilen: rows.length, datei });
    } catch (e) {
      fehler.push(`Tabelle ${t.table}: ${/** @type {Error} */ (e).message || 'nicht lesbar'}`);
    }
  }

  const { pfade, fehler: pfadFehler } = await sammlePfade(supabase, ownerId);
  fehler.push(...pfadFehler);
  /** @type {Array<{ bucket: string, pfad: string, datei: string, bytes: number }>} */
  const dokumente = [];
  const benutzt = new Set();
  for (const d of pfade) {
    if (zip.anzahl >= ZIP_MAX_EINTRAEGE - EINTRAEGE_RESERVE) { fehler.push(`Dokument ausgelassen (Archivgrenze): ${d.bucket}/${d.pfad}`); continue; }
    try {
      const { data, error } = await supabase.storage.from(d.bucket).download(d.pfad);
      if (error || !data) throw new Error(error?.message || 'nicht gefunden');
      const buf = Buffer.from(await data.arrayBuffer());
      if (buf.length > MAX_DATEI_BYTES) throw new Error('Datei größer als 200 MB');
      let datei = `dokumente/${archivPfad(d.bucket)}/${archivPfad(d.pfad)}`;
      for (let i = 2; benutzt.has(datei); i++) datei = datei.replace(/(\.[^./]*)?$/, `_${i}$1`);
      benutzt.add(datei);
      await zip.add(datei, buf);
      dokumente.push({ bucket: d.bucket, pfad: d.pfad, datei, bytes: buf.length });
    } catch (e) {
      fehler.push(`Dokument ${d.bucket}/${d.pfad}: ${/** @type {Error} */ (e).message || 'nicht lesbar'}`);
    }
  }

  const manifest = {
    erstellt: jetzt.toISOString(),
    format: 'Praxura-Praxisexport 1',
    tabellen,
    dokumente,
    ausgeschlossen: AUSGESCHLOSSEN,
    vollstaendig: fehler.length === 0,
    fehler,
  };
  await zip.add('manifest.json', JSON.stringify(manifest, null, 2));
  if (fehler.length) await zip.add('FEHLER.txt', 'Dieser Export ist NICHT vollständig:\r\n\r\n' + fehler.join('\r\n') + '\r\n');
  await zip.add('LIESMICH.txt', liesmich(manifest));
  await zip.fertig();
  return manifest;
}

/** @param {{ erstellt: string, tabellen: any[], dokumente: any[], fehler: string[] }} m */
function liesmich(m) {
  return [
    'Praxura — Gesamtexport Ihrer Praxisdaten',
    `Erstellt: ${m.erstellt}`,
    '',
    'Inhalt',
    '- daten/*.csv      eine Datei je Tabelle (UTF-8, Semikolon als Trennzeichen, Kopfzeile). In Excel/LibreOffice',
    '                   per „Daten > Aus Text/CSV“ öffnen. Zellen, die mit = + - @ beginnen, haben zum Schutz vor',
    '                   Formelausführung ein Apostroph vorangestellt. Verschachtelte Werte stehen als JSON.',
    '- dokumente/       vorhandene Dateien (Verordnungsbilder, Abrechnungsdateien, PDF, Formulare) in Ordnern je Speicherbereich.',
    '- manifest.json    Verzeichnis aller Tabellen (mit Zeilenzahl) und Dokumente sowie nicht enthaltener Bereiche.',
    m.fehler.length ? '- FEHLER.txt       Dieser Export ist unvollständig — bitte Praxura kontaktieren.' : '',
    '',
    `Enthalten: ${m.tabellen.length} Tabellen, ${m.dokumente.length} Dokumente.`,
    'Zugangsgeheimnisse (Passwörter, Tokens, PIN-Hashes) sind aus Sicherheitsgründen nicht enthalten.',
    'Die gesetzlichen Aufbewahrungspflichten (z. B. § 630f BGB, § 147 AO) liegen bei der Praxis.',
    '',
  ].filter((z, i, a) => z !== '' || a[i - 1] !== '').join('\r\n');
}
