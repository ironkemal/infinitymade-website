// Vertrags- und Ausführungstests für On-Prem-Härtung (01.12.2026):
// O-222 (Image-Revisionsabgleich + Pre-Commit-Lizenz-Gate),
// O-248 (Runtime Postgres-Major-Gate in update.sh),
// O-249 (Docker/Compose Mindestversion + Status-Reporting),
// O-254 (Weg C Servertyp/Standort in KURULUM.md),
// O-259 (AI_BYOK_ALLOWED=0 in .env.template).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const updateSh = fs.readFileSync(path.join(ROOT, 'onprem/update.sh'), 'utf8');
const installSh = fs.readFileSync(path.join(ROOT, 'onprem/install.sh'), 'utf8');
const libIpSh = fs.readFileSync(path.join(ROOT, 'onprem/lib-ip.sh'), 'utf8');
const envTemplate = fs.readFileSync(path.join(ROOT, 'onprem/.env.template'), 'utf8');
const kurulumMd = fs.readFileSync(path.join(ROOT, 'onprem/KURULUM.md'), 'utf8');
const alarmMailJs = fs.readFileSync(path.join(ROOT, 'api-backend/setup/update-alarm-mail.mjs'), 'utf8');
const publishWf = fs.readFileSync(path.join(ROOT, '.github/workflows/publish-calendar-api.yml'), 'utf8');
const checkOnpremSh = path.join(ROOT, 'tools/check-onprem.sh');

/**
 * Extrahiert eine Bash-Funktion aus einer Datei und führt einen kleinen Testbefehl aus.
 * @param {string} quelle
 * @param {string} fnName
 * @param {string} cmd
 */
function fuehreBashFunktionAus(quelle, fnName, cmd) {
  const re = new RegExp(`^${fnName}\\(\\) \\{[\\s\\S]*?^\\}`, 'm');
  const m = quelle.match(re);
  assert.ok(m, `Funktion ${fnName}() nicht gefunden`);
  return spawnSync('bash', ['-c', `set -euo pipefail\n${m[0]}\n${cmd}`], { encoding: 'utf8' });
}

test('O-222: Ein gemeinsamer Publish-Workflow baut API + Frontend atomar mit gleicher OCI-Revision', () => {
  assert.equal(fs.existsSync(path.join(ROOT, '.github/workflows/publish-frontend.yml')), false, 'publish-frontend.yml muss in publish-calendar-api.yml aufgegangen sein');
  assert.match(publishWf, /^name:\s*Build and Publish calendar-api image$/m);
  assert.match(publishWf, /^concurrency:\s*[\r\n]+\s+group:\s*publish-images-\$\{\{\s*github\.ref\s*\}\}/m);

  const revMatches = publishWf.match(/org\.opencontainers\.image\.revision=\$\{\{\s*github\.sha\s*\}\}/g) || [];
  assert.equal(revMatches.length, 2, 'api-bauen und frontend-bauen muessen beide org.opencontainers.image.revision=${{ github.sha }} setzen');

  assert.match(publishWf, /cache-from:\s*type=gha,scope=api/);
  assert.match(publishWf, /cache-from:\s*type=gha,scope=frontend/);
  assert.match(publishWf, /veroeffentlichen:\s*[\r\n]+\s+needs:\s*\[version,\s*api-bauen,\s*frontend-bauen\]/);
  assert.match(publishWf, /for CIFT in "frontend=\$\{FRONTEND_DIGEST\}" "calendar-api=\$\{API_DIGEST\}"/);
  assert.match(publishWf, /docker buildx imagetools create/);
});

test('O-222: update.sh prueft API-/Frontend-Revision nach pull und VOR up -d mit Rollback + Status', () => {
  const posPull = updateSh.indexOf('docker compose pull >>"$LOG_FILE"');
  const posRev = updateSh.indexOf('api_rev="$(image_revision "$api_img_ziel")"');
  const posUp = updateSh.indexOf('docker compose up -d --remove-orphans');
  assert.ok(posPull > 0 && posRev > posPull && posUp > posRev, 'Revisionsprüfung muss zwischen pull und up -d stehen');

  const block = updateSh.slice(posRev, posUp);
  assert.match(block, /geri_yukle/);
  assert.match(block, /durumu_yaz "revision_abweichung"/);
  assert.match(block, /status_stand_yaz "\$SCRIPT_DIR" "revision_abweichung"/);
  assert.match(block, /exit 1/);

  assert.match(libIpSh, /revision_abweichung/);
  const mailMatch = alarmMailJs.match(/revision_abweichung:\s*'([^']+)'/);
  assert.ok(mailMatch, 'revision_abweichung fehlt in update-alarm-mail.mjs');
  assert.doesNotMatch(mailMatch[1], /\/opt\/|\/var\/|\$\{/);
});

test('O-222 (4): Pre-Commit-Lizenz-Gate in check-onprem.sh blockiert GPL in gestagter package-lock.json und laesst MIT durch', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'praxura-o222-lizenz-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: tmpDir });
    fs.mkdirSync(path.join(tmpDir, 'api-backend/tools'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'tools'), { recursive: true });
    fs.copyFileSync(
      path.join(ROOT, 'api-backend/tools/lizenzen-erzeugen.mjs'),
      path.join(tmpDir, 'api-backend/tools/lizenzen-erzeugen.mjs')
    );

    const runWithLock = (/** @type {object} */ lockObj) => {
      fs.writeFileSync(path.join(tmpDir, 'api-backend/package-lock.json'), JSON.stringify(lockObj, null, 2));
      execFileSync('git', ['add', 'api-backend/package-lock.json'], { cwd: tmpDir });
      return spawnSync('sh', [checkOnpremSh], { cwd: tmpDir, encoding: 'utf8' });
    };

    const gplRes = runWithLock({
      name: 'test-backend',
      lockfileVersion: 3,
      packages: {
        '': { name: 'test-backend' },
        'node_modules/boese-lib': { version: '1.0.0', license: 'AGPL-3.0-only' },
      },
    });
    assert.notEqual(gplRes.status, 0, 'AGPL-Paket muss vom O-222 Lizenz-Gate abgelehnt werden');
    assert.match(gplRes.stderr, /O-222|Lizenz-Gate/);

    const mitRes = runWithLock({
      name: 'test-backend',
      lockfileVersion: 3,
      packages: {
        '': { name: 'test-backend' },
        'node_modules/gute-lib': { version: '1.0.0', license: 'MIT' },
      },
    });
    assert.equal(mitRes.status, 0, `MIT-Paket muss durchgelassen werden: ${mitRes.stderr}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('O-248: Runtime Postgres-Major-Tor in update.sh steht nach .env-Merge und vor Schritt 8/9', () => {
  const posVorher = updateSh.indexOf('VORHER_PG_VERSION="$(env_wert VERSION_POSTGRES)"');
  const posGate = updateSh.indexOf('PostgreSQL-Major-Versionssprung blockiert (O-248)');
  const posSchritt8 = updateSh.indexOf('# ── Schritt 8 — Migration-öncesi yedek');
  assert.ok(posVorher > 0 && posGate > posVorher && posSchritt8 > posGate);

  const gateBlock = updateSh.slice(posGate - 450, posSchritt8);
  assert.match(gateBlock, /PG_VERSION/);
  assert.match(gateBlock, /geri_yukle/);
  assert.match(gateBlock, /postgres_major_sprung/);
  assert.match(gateBlock, /exit 1/);
});

test('O-249: version_mindestens prueft Docker- (>=24.0.0) und Compose-Versionen (>=2.20.0) in install.sh und update.sh', () => {
  for (const [name, src] of /** @type {Array<[string, string]>} */ ([['install.sh', installSh], ['update.sh', updateSh]])) {
    for (const [ist, min, erwartet] of /** @type {Array<[string, string, number]>} */ ([
      ['24.0.0', '24.0.0', 0],
      ['27.5.1', '24.0.0', 0],
      ['24.0.1-ce', '24.0.0', 0],
      ['23.0.9', '24.0.0', 1],
      ['20.10.24', '24.0.0', 1],
      ['v2.20.0', '2.20.0', 0],
      ['2.32.4', '2.20.0', 0],
      ['v2.19.9', '2.20.0', 1],
      ['1.29.2', '2.20.0', 1],
      ['', '2.20.0', 1],
    ])) {
      const res = fuehreBashFunktionAus(src, 'version_mindestens', `version_mindestens "${ist}" "${min}"`);
      assert.equal(res.status, erwartet, `${name}: version_mindestens("${ist}", "${min}") erwartet ${erwartet}, bekam ${res.status}`);
    }
  }

  assert.match(updateSh, /"docker_version": "\$\{DOCKER_VERSION_IST:-\}"/);
  assert.match(updateSh, /"compose_version": "\$\{COMPOSE_VERSION_IST:-\}"/);
  assert.match(libIpSh, /\\"docker_version\\":\$j_dv,\\"compose_version\\":\$j_cv/);
});

test('O-259: onprem/.env.template dokumentiert AI_BYOK_ALLOWED=0 (Standard aus)', () => {
  assert.match(envTemplate, /^AI_BYOK_ALLOWED=0$/m);
});

test('O-254: onprem/KURULUM.md nennt CPX22 NBG1 Minimum, 2 GB Swap, 8 GB Empfehlung und kein stilles HEL1', () => {
  assert.match(kurulumMd, /CPX22/);
  assert.match(kurulumMd, /2 GB Swap/i);
  assert.match(kurulumMd, /NBG1/);
  assert.match(kurulumMd, /nicht stillschweigend Helsinki/i);
  assert.doesNotMatch(kurulumMd, /ca\.\s*9\s*€|ca\.\s*9\s*EUR/i);
});

test('O-200 / O-201: check-onprem.sh blockiert BOM, Umlaut und ungeschuetztes 2> in gestagter install.ps1', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'praxura-o200-ps1-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: tmpDir });
    fs.mkdirSync(path.join(tmpDir, 'installieren'), { recursive: true });

    const runWithPs1 = (/** @type {Buffer} */ buf) => {
      fs.writeFileSync(path.join(tmpDir, 'installieren/install.ps1'), buf);
      execFileSync('git', ['add', 'installieren/install.ps1'], { cwd: tmpDir });
      return spawnSync('sh', [checkOnpremSh], { cwd: tmpDir, encoding: 'utf8' });
    };

    const rBom = runWithPs1(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('<#\n#>\n')]));
    assert.notEqual(rBom.status, 0, 'BOM in install.ps1 muss am Commit-Gate scheitern');
    assert.match(rBom.stderr, /O-200/);

    const rUmlaut = runWithPs1(Buffer.from('<#\n#>\nWrite-Host "Prüfung"\n', 'utf8'));
    assert.notEqual(rUmlaut.status, 0, 'Umlaut in install.ps1 muss am Commit-Gate scheitern');
    assert.match(rUmlaut.stderr, /O-200/);

    const rStderr = runWithPs1(Buffer.from('<#\n#>\n& docker.exe ps 2>$null\n', 'latin1'));
    assert.notEqual(rStderr.status, 0, 'Ungeschuetztes & <exe> ... 2> muss am Commit-Gate scheitern');
    assert.match(rStderr.stderr, /O-201/);

    const rNetsh = runWithPs1(Buffer.from('<#\n#>\nnetsh advfirewall show all 2>$null\n', 'latin1'));
    assert.notEqual(rNetsh.status, 0, 'Ungeschuetztes direktes 2> muss am Commit-Gate scheitern');
    assert.match(rNetsh.stderr, /O-201/);

    const rOk = runWithPs1(fs.readFileSync(path.join(ROOT, 'installieren/install.ps1')));
    assert.equal(rOk.status, 0, `Echte install.ps1 muss passieren: ${rOk.stderr}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('O-213 (c): speicher_ausreichend in update.sh erzwingt mindestens 8 % UND mindestens 6 GB frei', () => {
  const header = 'MIN_SPEICHER_FREI_PCT=8\nMIN_SPEICHER_FREI_GB=6\nMIN_SPEICHER_FREI_MB=$((MIN_SPEICHER_FREI_GB * 1024))\n';
  for (const [pct, mb, erwartet] of /** @type {Array<[string, string, number]>} */ ([
    ['8', '6144', 0],    // genau Grenze -> ok
    ['10', '8192', 0],   // 80 GB Platte mit 8 GB frei -> ok
    ['10', '4096', 1],   // 40 GB Platte mit 10 % = 4 GB frei -> abgelehnt (< 6 GB)
    ['7', '10240', 1],   // 140 GB Platte mit 7 % = 10 GB frei -> abgelehnt (< 8 %)
    ['5', '4096', 1],    // beides zu niedrig -> abgelehnt
  ])) {
    const res = fuehreBashFunktionAus(updateSh, 'speicher_ausreichend', `${header}speicher_ausreichend "${pct}" "${mb}"`);
    assert.equal(res.status, erwartet, `speicher_ausreichend(${pct}%, ${mb}MB) erwartet ${erwartet}, bekam ${res.status}`);
  }
  assert.match(alarmMailJs, /unter 8 % oder unter 6 GB/);
});
