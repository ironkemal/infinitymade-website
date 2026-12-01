// install.ps1 wird als `& ([scriptblock]::Create((irm https://praxura.de/install.ps1)))`
// gestartet. Windows PowerShell 5.1 reicht dabei ein UTF-8-BOM als erstes Zeichen
// durch; `<#` wird dann nicht mehr als Kommentarbeginn erkannt und der ganze
// Kopfkommentar als Code geparst (11.10.2026, erster echter Lauf auf einem
// sauberen Windows 11). Ohne BOM liest 5.1 eine Datei aber als ANSI — deshalb
// muss die Datei reines ASCII sein, dann stimmen beide Wege.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pruefeInstallPs1 } from './check-install-ps1.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bytes = fs.readFileSync(path.join(repoRoot, 'installieren', 'install.ps1'));
const cmdBytes = fs.readFileSync(path.join(repoRoot, 'installieren', 'Praxura-Einrichtung.cmd'));

test('install.ps1 beginnt ohne BOM direkt mit dem Kommentarblock', () => {
  assert.equal(bytes.subarray(0, 2).toString('latin1'), '<#');
});

test('install.ps1 ist reines ASCII', () => {
  const stelle = bytes.findIndex((b) => b > 127);
  const zeile = stelle < 0 ? 0 : bytes.subarray(0, stelle).toString('latin1').split('\n').length;
  assert.equal(stelle, -1, `Nicht-ASCII-Byte in Zeile ${zeile}`);
});

// Unter $ErrorActionPreference='Stop' bricht PowerShell 5.1 bei der ersten Fehlerzeile
// eines Programms ab, sobald dessen Fehlerausgabe umgeleitet ist (2>$null / 2>&1).
// wsl.exe darf deshalb nur ueber WslLeise / WslMitFehlertext so aufgerufen werden.
test('install.ps1 leitet die Fehlerausgabe von wsl.exe nur in den zwei Helfern um', () => {
  const zeilen = bytes.toString('latin1').split('\n')
    .filter((z) => /&\s*wsl\.exe\b.*2>/.test(z) && !z.trim().startsWith('#'));
  assert.equal(zeilen.length, 2, zeilen.join('\n'));
  assert.ok(zeilen.every((z) => z.includes('@args')), 'nur die Helfer (mit @args)');
});

test('O-200 / O-201: pruefeInstallPs1 akzeptiert echte Starter-Dateien (genau zwei @args-Helfer)', () => {
  const resPs = pruefeInstallPs1(bytes);
  assert.equal(resPs.ok, true, resPs.fehler.join('\n'));
  assert.equal(resPs.callHelferZeilen.length, 2, 'genau die zwei WslLeise/WslMitFehlertext-Zeilen');

  const resCmd = pruefeInstallPs1(cmdBytes, { istCmd: true });
  assert.equal(resCmd.ok, true, resCmd.fehler.join('\n'));
});

test('O-200 / O-201: pruefeInstallPs1 blockiert BOM, Nicht-ASCII und ungeschuetzte 2>-Umleitungen aller nativen Befehle', () => {
  // UTF-8 BOM
  const mitBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('<#\n#>\n')]);
  const rBom = pruefeInstallPs1(mitBom);
  assert.equal(rBom.ok, false);
  assert.ok(rBom.fehler.some((f) => f.includes('UTF-8-BOM')));

  // Umlaut / Nicht-ASCII
  const mitUmlaut = Buffer.from('<#\n#>\nWrite-Host "Gr\u00fc\u00dfe"\n', 'utf8');
  const rAscii = pruefeInstallPs1(mitUmlaut);
  assert.equal(rAscii.ok, false);
  assert.ok(rAscii.fehler.some((f) => f.includes('Nicht-ASCII')));

  // Ungeschütztes `& docker.exe ... 2>$null` (nicht nur wsl.exe!)
  const mitDockerCall = Buffer.from('<#\n#>\n& docker.exe info 2>$null\n', 'latin1');
  const rDocker = pruefeInstallPs1(mitDockerCall);
  assert.equal(rDocker.ok, false);
  assert.ok(rDocker.fehler.some((f) => f.includes('O-201')));

  // Ungeschütztes direktes `schtasks /query 2>&1` / `wsl --shutdown 2>$null`
  const mitDirekt = Buffer.from('<#\n#>\nschtasks /query 2>&1\nwsl --shutdown 2>$null\n', 'latin1');
  const rDirekt = pruefeInstallPs1(mitDirekt);
  assert.equal(rDirekt.ok, false);
  assert.equal(rDirekt.fehler.length, 2);

  // Linux-Shell-Strings und geschütztes Continue + try/finally bleiben erlaubt
  const sicher = Buffer.from(
    '<#\n#>\n' +
      "InWsl 'docker info >/dev/null 2>&1'\n" +
      "$eapAlt = $ErrorActionPreference; $ErrorActionPreference = 'Continue'\n" +
      'try { powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0 2>$null | Out-Null } finally { $ErrorActionPreference = $eapAlt }\n',
    'latin1'
  );
  const rSicher = pruefeInstallPs1(sicher);
  assert.equal(rSicher.ok, true, rSicher.fehler.join('\n'));
});
