// Sammel-Download der §302-Abrechnungsdateien einer Praxis (Auftrag docs/AUFTRAG-ABRECHNUNGSDATEIEN-EXPORT.md).
// Rückgabe an die Verantwortliche (Art. 28 Abs. 3 lit. g DSGVO, legal-de 09.12.2026), kein Dritt-Empfang.
//  - Dateiliste ausschliesslich aus dem Register `abrechnung_artefakt_version` (Mandant = ownerId),
//    nie aus einem Storage-Listing; jede Datei läuft über ladeArtefaktVersion (Owner-, Pfadpräfix-,
//    Lebenszyklus- und SHA-256-Prüfung).
//  - Rolle `encrypted` (.enc.p7m) gehört nicht ins ZIP (gkv-302/legal-de: nicht entschlüsselbar, nach Quittung gelöscht).
//  - Auftragsdatei (.AUF) liegt als eigene Rolle neben der .dta im selben Ordner (paarweise, Anhang 2 Kap. 9).
//  - Je Abrechnung ein Unterordner, weil der SECON-Dateiname (ESOL0nnn) sich wiederholen kann.
//  - Eine fehlerhafte Datei wird nie stillschweigend weggelassen: FEHLER.txt im Archiv.
import { createHash } from 'node:crypto';
import { ladeArtefaktVersion } from './artefakt-historie.js';

const SEITE = 500;
const ROLLEN_IM_ZIP = new Set(['dta', 'auftrag', 'begleit', 'signed']);
const LEBENSZYKLUS = new Set(['published', 'retire_pending']);

/** CSV-Zelle: Semikolon-Format, Formelstart neutralisieren, Anführungszeichen verdoppeln. */
export function csvZelle(wert) {
  let s = String(wert ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** @param {string} id @param {string} dateiname @param {string|null} erstellt */
export function ordnerName(id, dateiname, erstellt) {
  const tag = String(erstellt || '').slice(0, 10) || 'unbekannt';
  const basis = String(dateiname || 'abrechnung').replace(/[^A-Za-z0-9._-]/g, '_');
  return `${tag}_${String(id).slice(0, 8)}_${basis}`;
}

/**
 * @param {{ db: any, ownerId: string, zip: { datei: (p: string, b: Buffer) => Promise<void> }, jetzt?: Date }} o
 * @returns {Promise<{ abrechnungen: number, dateien: number, fehler: number }>}
 */
export async function schreibeAbrechnungsdateienExport({ db, ownerId, zip, jetzt = new Date() }) {
  const zeilen = [['Ordner', 'Abrechnung-ID', 'Dateiname', 'Status', 'Rolle', 'Datei', 'SHA-256 (berechnet)', 'Hinweis'].join(';')];
  /** @type {string[]} */ const fehler = [];
  let abrechnungen = 0; let dateien = 0;

  for (let von = 0; ; von += SEITE) {
    const { data: seite, error } = await db.from('abrechnung')
      .select('id,dateiname,status,created_at')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: true }).order('id', { ascending: true })
      .range(von, von + SEITE - 1);
    if (error) throw Object.assign(new Error('Abrechnungen konnten nicht geladen werden.'), { status: 500, code: 'EXPORT_LISTE_FEHLER' });
    if (!seite || seite.length === 0) break;

    for (const ab of seite) {
      abrechnungen++;
      const ordner = ordnerName(ab.id, ab.dateiname, ab.created_at);
      const { data: versionen, error: vErr } = await db.from('abrechnung_artefakt_version')
        .select('id,role,state')
        .eq('owner_id', ownerId).eq('abrechnung_id', ab.id)
        .order('created_at', { ascending: true }).order('id', { ascending: true });
      if (vErr || !Array.isArray(versionen)) {
        fehler.push(`${ordner}: Dateiversionen nicht lesbar`);
        zeilen.push([ordner, ab.id, ab.dateiname, ab.status, '', '', '', 'Dateiversionen nicht lesbar'].map(csvZelle).join(';'));
        continue;
      }
      const relevant = versionen.filter((v) => ROLLEN_IM_ZIP.has(v.role) && LEBENSZYKLUS.has(v.state));
      if (relevant.length === 0) {
        zeilen.push([ordner, ab.id, ab.dateiname, ab.status, '', '', '', 'keine herunterladbare Datei im Register'].map(csvZelle).join(';'));
        continue;
      }
      for (const v of relevant) {
        try {
          const f = await ladeArtefaktVersion({ db, ownerId, abrechnungId: ab.id, versionId: v.id });
          await zip.datei(`${ordner}/${f.dateiname}`, f.bytes);
          dateien++;
          zeilen.push([ordner, ab.id, ab.dateiname, ab.status, v.role, f.dateiname, createHash('sha256').update(f.bytes).digest('hex'), ''].map(csvZelle).join(';'));
        } catch (e) {
          const code = /** @type {any} */ (e)?.code || 'FEHLER';
          if (code === 'ZIP_ZU_GROSS' || code === 'ZIP_ZU_VIELE_EINTRAEGE' || /^ZIP_/.test(String(/** @type {any} */ (e)?.message))) throw e;
          fehler.push(`${ordner}: ${v.role} nicht exportiert (${code})`);
          zeilen.push([ordner, ab.id, ab.dateiname, ab.status, v.role, '', '', `nicht exportiert (${code})`].map(csvZelle).join(';'));
        }
      }
    }
    if (seite.length < SEITE) break;
  }

  const kopf = `# Abrechnungsdateien (§ 302 SGB V), Export vom ${jetzt.toISOString().slice(0, 10)}\n# Je Abrechnung ein Ordner: unsignierte DTA, Auftragsdatei (.AUF, nur zusammen mit der DTA), ggf. signierte Datei (.p7m). Verschlüsselte Dateien sind nicht enthalten.\n`;
  await zip.datei('UEBERSICHT.csv', Buffer.from('﻿' + kopf + zeilen.join('\r\n') + '\r\n', 'utf8'));
  if (fehler.length > 0) {
    await zip.datei('FEHLER.txt', Buffer.from(`Diese Dateien konnten nicht exportiert werden. Bitte Support kontaktieren, bevor die Praxis gelöscht wird.\r\n\r\n${fehler.join('\r\n')}\r\n`, 'utf8'));
  }
  return { abrechnungen, dateien, fehler: fehler.length };
}
