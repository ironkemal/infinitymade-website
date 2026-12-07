#!/usr/bin/env node
// Erzeugt docs/PLAN-MATRIX.md aus api-backend/lib/entitlements.js (einzige Quelle der Paketgrenzen).
// Aufruf: node tools/plan-matrix.mjs          schreibt die Datei
//         node tools/plan-matrix.mjs --check  Exit 1, wenn die Datei veraltet ist (CI/Test)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { entitlementsFuer, SAAS_MITARBEITER_LIMITS } from '../api-backend/lib/entitlements.js';

const ZIEL = fileURLToPath(new URL('../docs/PLAN-MATRIX.md', import.meta.url));
const PLAENE = Object.keys(SAAS_MITARBEITER_LIMITS);
const STATUS = ['trial', 'active', 'past_due', 'canceled', 'expired', 'pending'];

export function baueMatrix() {
  const z = [];
  z.push('# Paket-Matrix (SaaS)', '');
  z.push('> Erzeugt mit `node tools/plan-matrix.mjs` aus `api-backend/lib/entitlements.js`. Nicht von Hand ändern.');
  z.push('> Gilt nur im SaaS. Die Box kennt keine Pläne: ohne Lizenz keine Grenze, mit Lizenz gelten `max_behandler` und `max_standorte` aus der Lizenz.');
  z.push('> Eine Betreiber-Ausnahme (`praxis_ueberschreibung`) überschreibt Mitarbeitergrenze und Standort-Freigabe je Praxis.', '');
  z.push('## Mitarbeitergrenze und Standorte je Plan', '');
  z.push('| Plan | Mitarbeiterkonten (ohne Inhaber:in) | Mehrere Standorte, wenn Status … |');
  z.push('|---|---|---|');
  for (const p of PLAENE) {
    const e = entitlementsFuer({ istKutu: false, plan: p, planStatus: 'active' });
    const ok = STATUS.filter(s => entitlementsFuer({ istKutu: false, plan: p, planStatus: s }).mehrere_standorte);
    z.push(`| ${p} | ${e.max_mitarbeiter ?? 'unbegrenzt'} | ${ok.length ? ok.join(', ') : 'nie (nur per Betreiber-Ausnahme)'} |`);
  }
  z.push('', '## Hinweise', '');
  z.push('- Im SaaS erzwingt die Datenbank die Standort-Grenze zusätzlich für direkte Client-Zugriffe (Trigger `businesses_standort_saas`, Marker `praxura_betrieb`). Serverseitige Wege (Backend, Betreiber-Freigabe) sind davon ausgenommen.');
  z.push('- Die Karten auf der Paket-Seite (`PLAN_FEATURES` in `dashboard.js`) sind Werbetext, keine Berechtigung. Maßgeblich ist diese Matrix.');
  return z.join('\n') + '\n';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const neu = baueMatrix();
  if (process.argv.includes('--check')) {
    let alt = '';
    try { alt = readFileSync(ZIEL, 'utf8'); } catch { /* fehlt */ }
    if (alt !== neu) { console.error('docs/PLAN-MATRIX.md ist veraltet: node tools/plan-matrix.mjs'); process.exit(1); }
  } else {
    writeFileSync(ZIEL, neu);
    console.log('geschrieben:', ZIEL);
  }
}
