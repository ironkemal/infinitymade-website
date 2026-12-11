// Jedes beschreibbare benannte Volume der Box-Dienste mit dem API-Image (`api`, `kayit`) muss im Image als Ordner angelegt und
// Benutzer `app` übergeben sein. Sonst legt Docker den Mountpunkt als root an, der Dienst (USER app)
// bekommt EACCES. Fall 10.12.2026: `lizenz` fehlte im Dockerfile → „Lizenz aktualisieren“ 500,
// Box blieb trotz abgerufener Lizenz auf „ohne Lizenz“ (O-33). Muster seit O-161 (kimlik/acmedns).
// Docker übernimmt Besitzer/Rechte des Image-Ordners in ein LEERES benanntes Volume (Copy-up) —
// so heilt auch ein bereits angelegtes, leeres root-Volume beim nächsten Update.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const compose = readFileSync(path.join(wurzel, 'onprem/docker-compose.yml'), 'utf8');
const dockerfile = readFileSync(path.join(wurzel, 'api-backend/Dockerfile'), 'utf8');

/** Dienste, deren image das API-Image ist (PRAXURA_API_IMAGE). */
export function dienstMitApiImage(text) {
  const out = [];
  let dienst = null;
  for (const z of text.split('\n')) {
    const m = z.match(/^ {2}([a-z][\w-]*):\s*$/);
    if (m) dienst = m[1];
    if (dienst && /^\s+image:.*PRAXURA_API_IMAGE/.test(z) && !out.includes(dienst)) out.push(dienst);
  }
  return out;
}

/** Volume-Einträge eines Dienstes (Zeilen „- quelle:ziel[:modus]“ im volumes-Block). */
export function apiVolumes(text, dienst = 'api') {
  const zeilen = text.split('\n');
  const start = zeilen.findIndex((z) => new RegExp(`^ {2}${dienst}:\\s*$`).test(z));
  assert.ok(start >= 0, `Dienst ${dienst} nicht gefunden`);
  let ende = zeilen.findIndex((z, i) => i > start && /^ {2}[a-z][\w-]*:\s*$/.test(z));
  if (ende < 0) ende = zeilen.length;
  const block = zeilen.slice(start, ende);
  const vStart = block.findIndex((z) => /^ {4}volumes:\s*$/.test(z));
  assert.ok(vStart >= 0, `${dienst} hat keinen volumes-Block`);
  const out = [];
  for (const z of block.slice(vStart + 1)) {
    if (/^ {4}\S/.test(z)) break;                       // nächster Schlüssel des Dienstes
    const m = z.match(/^\s+-\s+([^\s#]+)\s*(?:#.*)?$/);
    if (!m) continue;
    const [quelle, ziel, modus] = m[1].split(':');
    out.push({ quelle, ziel, modus: modus || 'rw' });
  }
  return out;
}

/** RUN-Anweisung (mit Fortsetzungszeilen) direkt vor `USER app`. */
function runVorUserApp(text) {
  const idx = text.indexOf('\nUSER app');
  assert.ok(idx > 0, 'USER app fehlt im Dockerfile');
  const davor = text.slice(0, idx);
  const run = davor.lastIndexOf('\nRUN ');
  assert.ok(run >= 0, 'keine RUN-Anweisung vor USER app');
  return davor.slice(run);
}

test('api-Volumes werden gefunden (Parser greift)', () => {
  assert.deepEqual(dienstMitApiImage(compose).sort(), ['api', 'kayit']);
  const v = apiVolumes(compose);
  assert.ok(v.some((x) => x.quelle === 'kimlik' && x.modus === 'ro'));
  assert.ok(v.some((x) => x.quelle === 'lizenz' && x.ziel === '/var/lib/praxura/lizenz'));
});

test('jedes beschreibbare benannte Volume (api, kayit) unter /var/lib/praxura ist im Image angelegt und gehört app', () => {
  const run = runVorUserApp(dockerfile);
  const mkdir = run.match(/mkdir -p ([^&\n\\]+)/);
  assert.ok(mkdir, 'mkdir -p vor USER app fehlt');
  const angelegt = mkdir[1].trim().split(/\s+/);
  assert.match(run, /chown -R app:app \/var\/lib\/praxura\b/);
  const chmod = run.match(/chmod 700 ([^&\n\\]+)/);
  assert.ok(chmod, 'chmod 700 fehlt');
  const geschuetzt = chmod[1].trim().split(/\s+/);

  const beschreibbar = dienstMitApiImage(compose).flatMap((d) => apiVolumes(compose, d).map((v) => ({ ...v, dienst: d })))
    .filter((v) => /^[a-z][\w-]*$/.test(v.quelle))           // benanntes Volume, kein ./bind
    .filter((v) => v.modus !== 'ro' && v.ziel.startsWith('/var/lib/praxura/'));
  assert.ok(beschreibbar.length >= 4, 'erwartet mindestens ki_freigaben, lizenz (api) sowie kimlik, acmedns (kayit)');
  for (const v of beschreibbar) {
    assert.ok(angelegt.includes(v.ziel), `${v.ziel} (Volume ${v.quelle}, Dienst ${v.dienst}) fehlt im mkdir -p des Dockerfiles`);
    assert.ok(geschuetzt.includes(v.ziel), `${v.ziel} (Volume ${v.quelle}, Dienst ${v.dienst}) fehlt im chmod 700`);
  }
});
