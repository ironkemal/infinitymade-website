// Lokales Sprachdiktat (24.12.2026, onprem „GEÇER, KAYITLA"): ein optionaler Teil darf die Box nie aufhalten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lies = (/** @type {string} */ f) => fs.readFileSync(path.join(root, 'onprem', f), 'utf8');
const posix = (/** @type {string} */ p) => p.split(path.sep).join('/');

const compose = lies('docker-compose.yml');
const block = (/** @type {string} */ name) => {
  const m = compose.match(new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z_-]+:\\n|\\n[a-z]+:\\n)`));
  assert.ok(m, `Dienst ${name} gefunden`);
  return m[1];
};

test('compose: Dienst nur hinter dem Profil, eigenes Netz ohne Internet, eingeschränkte Rechte', () => {
  const d = block('diktat');
  for (const s of ['profiles: ["diktat"]', 'read_only: true', 'no-new-privileges:true', 'mem_limit: 2g', 'memswap_limit: 2g', 'core: 1']) {
    assert.ok(d.includes(s), s);
  }
  assert.match(d, /cap_drop:\n\s+- ALL/);
  assert.match(d, /networks:\n\s+- diktat\n(?!\s+- )/, 'nur das Netz diktat');
  assert.ok(!/ports:|volumes:/.test(d), 'kein Port, kein Volume');
  assert.match(compose, /\n  diktat:\n    name: praxura-diktat\n    internal: true/);
});

test('compose: api hängt in beiden Netzen und wartet nicht auf diktat', () => {
  const a = block('api');
  assert.match(a, /networks:\n\s+- default\n\s+- diktat/);
  const wartet = a.match(/depends_on:\n((?: {6,}.*\n)+)/);
  assert.ok(!wartet || !wartet[1].includes('diktat'));
});

test('Vorlage: aus, eigenes Paket mit Version und Digest, kein Profil in .env', () => {
  const env = lies('.env.template');
  assert.match(env, /^DIKTAT_LOKAL=0$/m);
  assert.match(env, /^PRAXURA_DIKTAT_IMAGE=ghcr\.io\/ironkemal\/infinitymade-website\/diktat:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/m);
  assert.ok(!/^COMPOSE_PROFILES=/m.test(env));
  const version = JSON.parse(lies('diktat/package.json')).version;
  assert.ok(env.includes(`/diktat:${version}@`), 'Vorlage nennt die Version aus onprem/diktat/package.json');
  assert.ok(compose.includes(`:-${env.match(/^PRAXURA_DIKTAT_IMAGE=(.+)$/m)?.[1]}}`), 'Compose-Rückfall nennt dasselbe Image samt Digest');
});

/** diktat_abgleichen mit nachgestelltem docker. @param {import('node:test').TestContext} t @param {{schalter:string, container:string, scheitert?:boolean}} o */
function abgleich(t, { schalter, container, scheitert = false }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diktat-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, '.env'), `A=1\nDIKTAT_LOKAL=${schalter}\n`);
  const skript = `
    set -euo pipefail
    cd "$1"
    log() { echo "$*"; }; ok() { log "[ok] $*"; }; warn() { log "[warn] $*"; }
    docker() {
      echo "docker $*" >> rufe
      if [ "$1" = inspect ]; then ${container ? `echo ${container}` : 'echo; return 1'}; return 0; fi
      return ${scheitert ? 1 : 0}
    }
    source "$2"
    diktat_abgleichen
    echo "ende"`;
  const r = spawnSync('bash', ['-c', skript, '_', posix(dir), posix(path.join(root, 'onprem/lib-health.sh'))], { encoding: 'utf8' });
  if (r.error && /** @type {NodeJS.ErrnoException} */ (r.error).code === 'ENOENT') { t.skip('bash nicht gefunden'); return null; }
  const rufe = fs.existsSync(path.join(dir, 'rufe')) ? fs.readFileSync(path.join(dir, 'rufe'), 'utf8') : '';
  return { status: r.status, aus: r.stdout, rufe };
}

test('Diktat startet nicht → nur Warnung, das Skript läuft unter set -e weiter', (t) => {
  const r = abgleich(t, { schalter: '1', container: '', scheitert: true });
  if (!r) return;
  assert.equal(r.status, 0);
  assert.match(r.aus, /\[warn\].*\nende/);
});

test('eingeschaltet → Dienst wird angeglichen; ausgeschaltet → Container verschwindet; nie dagewesen → kein Eingriff', (t) => {
  const an = abgleich(t, { schalter: '1', container: 'healthy' });
  if (!an) return;
  assert.match(an.rufe, /compose --profile diktat up -d --no-deps diktat/);
  const aus = abgleich(t, { schalter: '0', container: 'healthy' });
  assert.match(aus?.rufe || '', /compose --profile diktat rm -sf diktat/);
  const nie = abgleich(t, { schalter: '0', container: '' });
  assert.equal(nie?.status, 0);
  assert.ok(!/compose/.test(nie?.rufe || ''));
});

test('update.sh: Diktat erst nach sonuc=ok, vor dem Aufräumen alter Images, ohne Einfluss auf das Ergebnis', () => {
  const u = lies('update.sh');
  const okZweig = u.lastIndexOf('if [ "$sonuc" = "ok" ]; then');
  const abgl = u.indexOf('diktat_abgleichen || true', okZweig);
  const raeumen = u.indexOf('NACHHER_IMAGES="$(aktuelle_images_sammeln', okZweig);
  assert.ok(okZweig > 0 && okZweig < abgl && abgl < raeumen);
  assert.equal(u.split('diktat_abgleichen ||').length, 2, 'nur ein Aufruf');
  // Die Gesundheitsprüfung zählt über `config --services` ohne Profil: diktat gehört nicht dazu.
  assert.ok(!/--profile diktat config/.test(lies('lib-health.sh')));
});

test('diktat.sh: gleiche Sperre wie update.sh, prüft Speicher, stellt bei Fehlstart zurück', () => {
  const s = lies('diktat.sh');
  assert.ok(s.includes('.praxura-update.lock') && lies('update.sh').includes('.praxura-update.lock'));
  assert.match(s, /\[ "\$mem_gb" -ge 7 \]/);
  assert.match(s, /!= "healthy" \]; then\n\s+setze_schalter 0/);
  assert.equal(spawnSync('bash', ['-n', posix(path.join(root, 'onprem/diktat.sh'))]).status ?? 0, 0);
});

/** Testbox-Block aus update.sh mit nachgestelltem docker. @param {import('node:test').TestContext} t @param {{url:string, merker?:boolean, scheitert?:boolean, ramKb?:number}} o */
function testbox(t, { url, merker = false, scheitert = false, ramKb = 8000000 }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'testbox-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, '.env'), `SITE_URL=${url}\nDIKTAT_LOKAL=0\nB=2\n`);
  fs.writeFileSync(path.join(dir, 'mem'), `MemTotal: ${ramKb} kB\n`);
  if (merker) fs.writeFileSync(path.join(dir, 'diktat-testbox'), '');
  const teil = lies('update.sh').match(/# TESTBOX-DIKTAT-ANFANG[\s\S]*?# TESTBOX-DIKTAT-ENDE/)?.[0];
  assert.ok(teil);
  fs.writeFileSync(path.join(dir, 'lauf.sh'), `set -euo pipefail
cd "$1"; SCRIPT_DIR="$1"; STAND_DIR="$1"; ENV_FILE="$1/.env"; LOG_FILE="$1/log"; MEMINFO="$1/mem"
log() { echo "$*"; }; warn() { echo "[warn] $*"; }
env_wert() { grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2-; }
df() { printf 'x\\nx 1 1 99999999 1 /\\n'; }
docker() { return ${scheitert ? 1 : 0}; }
${teil}
echo ende
`);
  const r = spawnSync('bash', [posix(path.join(dir, 'lauf.sh')), posix(dir)], { encoding: 'utf8' });
  if (r.error && /** @type {NodeJS.ErrnoException} */ (r.error).code === 'ENOENT') { t.skip('bash nicht gefunden'); return null; }
  assert.match(r.stdout, /ende/, r.stderr);
  return fs.readFileSync(path.join(dir, '.env'), 'utf8');
}

test('Testbox (O-302): nur diese eine Adresse, nur einmal, nur mit Image und genug Speicher', (t) => {
  const url = 'https://tinte-baum-60.box.praxura.de';
  const an = testbox(t, { url });
  if (an === null) return;
  assert.match(an, /^DIKTAT_LOKAL=1$/m);
  assert.match(an, /^B=2$/m);
  for (const o of [{ url: 'https://schnee-strand-29.box.praxura.de' }, { url: `${url}.example.com` }, { url, merker: true }, { url, scheitert: true }, { url, ramKb: 4000000 }]) {
    assert.match(testbox(t, o) || '', /^DIKTAT_LOKAL=0$/m, JSON.stringify(o));
  }
  const u = lies('update.sh');
  assert.ok(u.indexOf('# TESTBOX-DIKTAT-ENDE') < u.indexOf('\ndocker compose up -d --remove-orphans'));
  assert.ok(u.indexOf(': > "$STAND_DIR/diktat-testbox"') > u.lastIndexOf('if [ "$sonuc" = "ok" ]; then'));
});
