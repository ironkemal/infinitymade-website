#!/usr/bin/env node
// O-200 / O-201: Prüft installieren/install.ps1 (und Praxura-Einrichtung.cmd)
// gegen zwei Windows-PowerShell-5.1-Fallen:
//   (1) O-200: Kein UTF-8-BOM, reines 7-Bit-ASCII (Bytes <= 127); install.ps1
//       muss direkt mit `<#` beginnen.
//   (2) O-201: Unter $ErrorActionPreference='Stop' verwandelt PS 5.1 eine
//       umgeleitete Fehlerausgabe (2>) eines externen Programms in einen
//       abbrechenden NativeCommandError.
//       - `& <exe> ... 2>` ist nur in den zwei @args-Helfern (WslLeise /
//         WslMitFehlertext) mit Continue + try/finally erlaubt.
//       - Direkt aufgerufene native Kommandos mit `2>` außerhalb von Strings
//         sind nur mit unmittelbar vorgeschaltetem $ErrorActionPreference = 'Continue'
//         und try { ... } finally { $ErrorActionPreference = ... } erlaubt.

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Entfernt Single-/Double-Quoted-Stringinhalte und PowerShell-Kommentare (`#...`)
 * aus einer einzelnen Zeile, damit Linux-Shell-Strings wie `InWsl '... 2>/dev/null'`
 * keine Fehlalarme auslösen.
 * @param {string} zeile
 * @returns {string}
 */
export function extrahiereAktivenPsCode(zeile) {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;

  while (i < zeile.length) {
    const ch = zeile[i];
    if (inSingle) {
      if (ch === "'") {
        if (zeile[i + 1] === "'") {
          i += 2;
          continue;
        }
        inSingle = false;
        out += "''";
      }
      i += 1;
      continue;
    }
    if (inDouble) {
      if (ch === '`') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
        out += '""';
      }
      i += 1;
      continue;
    }
    if (ch === '#') {
      break;
    }
    if (ch === "'") {
      inSingle = true;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }

  return out;
}

/**
 * @param {Buffer | Uint8Array} daten
 * @param {{ istCmd?: boolean, dateiname?: string }} [opt]
 * @returns {{ ok: boolean, fehler: string[], callHelferZeilen: number[] }}
 */
export function pruefeInstallPs1(daten, opt = {}) {
  const istCmd = Boolean(opt.istCmd);
  const dateiname = opt.dateiname || (istCmd ? 'installieren/Praxura-Einrichtung.cmd' : 'installieren/install.ps1');
  const bytes = Buffer.isBuffer(daten) ? daten : Buffer.from(daten);
  /** @type {string[]} */
  const fehler = [];
  /** @type {number[]} */
  const callHelferZeilen = [];

  // O-200 (1): Kein UTF-8-BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    fehler.push(`O-200: ${dateiname} beginnt mit UTF-8-BOM (EF BB BF) — PowerShell 5.1 bricht am ersten Zeichen ab.`);
  }

  // O-200 (2): install.ps1 muss direkt mit `<#` starten
  if (!istCmd && bytes.subarray(0, 2).toString('latin1') !== '<#') {
    fehler.push(`O-200: ${dateiname} beginnt nicht direkt mit '<#' (ohne BOM).`);
  }

  // O-200 (3): Reines 7-Bit-ASCII (kein Byte > 127)
  let zeileNr = 1;
  let asciiFunde = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b === 0x0a) {
      zeileNr += 1;
      continue;
    }
    if (b > 127) {
      asciiFunde += 1;
      if (asciiFunde <= 5) {
        fehler.push(
          `O-200: ${dateiname}:${zeileNr} enthält Nicht-ASCII-Byte 0x${b.toString(16).toUpperCase().padStart(2, '0')} — nur reines ASCII erlaubt.`
        );
      }
    }
  }
  if (asciiFunde > 5) {
    fehler.push(`O-200: ${dateiname} enthält insgesamt ${asciiFunde} Nicht-ASCII-Bytes.`);
  }

  // O-201: Nur für PowerShell (.ps1)
  if (!istCmd) {
    const zeilen = bytes.toString('latin1').split(/\r?\n/);
    let inBlockKommentar = false;
    let inHereString = /** @type {null | "'" | '"'} */ (null);

    for (let idx = 0; idx < zeilen.length; idx += 1) {
      const roh = zeilen[idx];
      const nr = idx + 1;

      if (inHereString) {
        if ((inHereString === "'" && /^'@\s*$/.test(roh)) || (inHereString === '"' && /^"@\s*$/.test(roh))) {
          inHereString = null;
        }
        continue;
      }

      if (inBlockKommentar) {
        if (roh.includes('#>')) {
          inBlockKommentar = false;
        }
        continue;
      }

      if (/^\s*<#/.test(roh) && !roh.includes('#>')) {
        inBlockKommentar = true;
        continue;
      }

      if (/@'\s*$/.test(roh)) {
        inHereString = "'";
        continue;
      }
      if (/@"\s*$/.test(roh)) {
        inHereString = '"';
        continue;
      }

      const aktiv = extrahiereAktivenPsCode(roh);
      if (!/(?:^|[\s;|&])2>/.test(aktiv)) continue;

      // Vorherige nicht-leere aktive Zeile prüfen (setzt $ErrorActionPreference = 'Continue'?)
      let vorherIdx = -1;
      for (let j = idx - 1; j >= Math.max(0, idx - 3); j -= 1) {
        const cand = extrahiereAktivenPsCode(zeilen[j]).trim();
        if (cand) {
          vorherIdx = j;
          break;
        }
      }
      const vorherRoh = vorherIdx >= 0 ? zeilen[vorherIdx] : '';
      const hatContinueDavor = /\$ErrorActionPreference\s*=\s*['"]Continue['"]/.test(vorherRoh);
      const hatTryFinally =
        /\btry\s*\{/.test(aktiv) && /\bfinally\s*\{\s*\$ErrorActionPreference\s*=/.test(aktiv);

      // Fall A: Call-Operator `& <exe> ... 2>` — NUR in den zwei wsl.exe @args-Helfern erlaubt.
      if (/&\s*\S+[\s\S]*2>/.test(aktiv)) {
        const istWslHelfer =
          /&\s*wsl\.exe\s+@args\s+2>/.test(aktiv) && hatTryFinally && hatContinueDavor;
        if (istWslHelfer) {
          callHelferZeilen.push(nr);
        } else {
          fehler.push(
            `O-201: ${dateiname}:${nr} nutzt '& <exe> ... 2>' außerhalb der erlaubten wsl.exe-@args-Helfer (${roh.trim()}).`
          );
        }
        continue;
      }

      // Fall B: Direkter Aufruf mit `2>` (z. B. `wsl ... 2>$null`, `docker ... 2>$null`, `powercfg ... 2>$null`)
      // Nur erlaubt, wenn unmittelbar durch $ErrorActionPreference='Continue' + try/finally geschützt.
      if (!(hatTryFinally && hatContinueDavor)) {
        fehler.push(
          `O-201: ${dateiname}:${nr} leitet Fehlerausgabe (2>) ohne Continue+try/finally-Schutz um (${roh.trim()}).`
        );
      }
    }
  }

  return { ok: fehler.length === 0, fehler, callHelferZeilen };
}

function cli() {
  const args = process.argv.slice(2);
  const istCmd = args.includes('--cmd');
  const vonStdin = args.includes('--stdin');
  const pfadArg = args.find((a) => !a.startsWith('--'));

  /** @type {Buffer} */
  let daten;
  if (vonStdin) {
    daten = fs.readFileSync(0);
  } else if (pfadArg) {
    daten = fs.readFileSync(pfadArg);
  } else {
    console.error('Verwendung: node tools/check-install-ps1.mjs [--stdin] [--cmd] [pfad]');
    process.exit(2);
  }

  const erg = pruefeInstallPs1(daten, { istCmd, dateiname: pfadArg || undefined });
  if (!erg.ok) {
    for (const f of erg.fehler) {
      console.error(`  ✗ ${f}`);
    }
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  cli();
}
