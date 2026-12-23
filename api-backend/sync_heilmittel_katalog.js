/**
 * sync_heilmittel_katalog.js
 *
 * Projiziert die Abrechnungs-Positionsdateien in die Tabelle `heilmittel_katalog`,
 * aus der ALLE Heilmittel-Auswahlfelder der Oberfläche gespeist werden.
 *
 * Quelle der Wahrheit bleiben die Codedateien — sie sind getestet und für die
 * §302-Abrechnung maßgeblich. Diese Tabelle ist nur ihre Projektion, damit das
 * Frontend keine eigenen Listen mehr pflegen muss.
 *
 *   node sync_heilmittel_katalog.js           # schreiben (DB-Zugriff)
 *   node sync_heilmittel_katalog.js --check   # nur prüfen (Drift-Test, CI-tauglich, DB-Zugriff)
 *   node sync_heilmittel_katalog.js --sql     # INSERT ... ON CONFLICT nach stdout — KEIN DB-Zugriff
 *   node sync_heilmittel_katalog.js --sql --bereich=ergotherapie,logopaedie   # nur diese Bereiche
 *
 * Bei --check ist Exit-Code 1 = DB weicht von den Codedateien ab.
 *
 * --sql (O-95, onprem/REGISTER.md): braucht weder Supabase-URL noch Service-
 * Role-Key — nur die Codedateien. Existiert, weil `preise-check.yml`'s
 * automatischer Preis-Commit (Ops-Karte #213) in einem nackten CI-Checkout
 * läuft, ganz ohne DB-Zugang, und trotzdem eine neue Seed-Migration für die
 * Box mitschreiben soll (O-79's Seed-Kapı verlangt das für jede *_positions.js-
 * Änderung; `preise-check.yml` selbst greift das Git-Hook bisher nicht, siehe
 * O-95). Erzeugt EXAKT dasselbe SQL wie die handschriftlich gepflegte
 * db/migrations/0012_seed_heilmittel_katalog.sql — derselbe Zeilen-Bauer,
 * nur ein zweiter Ausgang.
 */

import { PHYSIO_PREISFENSTER } from './billing/codes/physio_positions.js';
import { PODOLOGIE_PREISFENSTER } from './billing/codes/podologie_positions.js';
import { ERGO_PREISFENSTER } from './billing/codes/ergo_positions.js';
import { LOGO_PREISFENSTER } from './billing/codes/logo_positions.js';

const CHECK_ONLY = process.argv.includes('--check');
const SQL_ONLY = process.argv.includes('--sql');
const NUR_BEREICHE = process.argv.find(a => a.startsWith('--bereich='))?.slice('--bereich='.length).split(',') || null;
if (NUR_BEREICHE && !SQL_ONLY) {
  // Beim Schreiben gälten sonst alle anderen Bereiche als überzählig und würden gelöscht.
  console.error('✗ --bereich geht nur zusammen mit --sql');
  process.exit(1);
}

// Supabase-Client nur bauen, wenn er auch gebraucht wird — --sql läuft ohne
// SUPABASE_URL/SERVICE_ROLE_KEY (genau der CI-Kontext, für den es gedacht ist),
// createClient() wirft sofort, wenn die URL fehlt.
/** @type {import('@supabase/supabase-js').SupabaseClient | null} */
let supabase = null;
if (!SQL_ONLY) {
  const [{ default: dotenv }, { createClient }] = await Promise.all([
    import('dotenv'),
    import('@supabase/supabase-js'),
  ]);
  dotenv.config();
  supabase = createClient(
    /** @type {string} */ (process.env.SUPABASE_URL),
    /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
    { auth: { persistSession: false } },
  );
}

// Verordnungs-Kürzel → X-Code. Ärzte schreiben "KG" auf das Rezept, nicht "X0501".
// Gleiche Zuordnung wie in seed_tarifs.js; hier zentral, damit die Suche auch
// auf das Kürzel anspringt.
/** @type {Record<string, string>} */
const KUERZEL = {
  X0501: 'KG',      X0502: 'KG',      X0710: 'KG-ZNS',  X0702: 'KG-MUKO',
  X1201: 'MT',      X0205: 'MLD',     X0201: 'MLD-45',  X0202: 'MLD-60',
  X0106: 'KMT',     X0107: 'BGM',     X0301: 'ÜB',      X1302: 'E',
  X1501: 'W',       X1534: 'K',       X2001: 'D1',      X0801: 'KGG',
  X1101: 'Schlingentisch',
};

// Je Preisfenster eigene Zeilen (wie podoRows). Bis 09.12.2026 nur das NEUESTE
// Fenster: mit dem zweiten Fenster (ab 01.01.2027, Ops #132) hätte der Sync die
// laufenden 2026er-Zeilen als „überzählig" gelöscht und search_heilmittel()
// wäre bis Silvester für Physio leer gewesen (fonksiyon-ustasi). Das erste
// Fenster behält den historischen Schlüssel gueltig_ab '1900-01-01' (so liegen
// die Zeilen seit 0012 in der DB) — das Upsert setzt dann nur gueltig_bis.
function physioRows() {
  const fenster = /** @type {ReadonlyArray<{ gueltig_ab: string, gueltig_bis: string, positionen: readonly Record<string, any>[] }>} */ (PHYSIO_PREISFENSTER);
  return fenster.flatMap((f, fi) => f.positionen.map((p, i) => ({
    code:            p.x,
    bereich:         'physiotherapy',
    label:           p.label,
    kuerzel:         KUERZEL[p.x] || null,
    kategorie:       p.kat || null,
    diagnosegruppen: null,
    preis_eur:       p.preis ?? null,
    zuzahlung_eur:   p.zuzahlung ?? null,
    dauer:           p.dauer || null,
    gueltig_ab:      fi === 0 ? '1900-01-01' : f.gueltig_ab,
    gueltig_bis:     f.gueltig_bis,
    deprecated:      !!p.deprecated,
    ungueltig_ab:    p.ungueltig_ab || null,
    ersetzt_durch:   p.ersetzt_durch || null,
    max_pro_tag:     p.max_pro_tag ?? null,
    max_pro_termin:  p.max_pro_termin ?? null,
    notiz:           p.notiz || null,
    gruppe:          !!p.gruppe,
    telemed:         !!p.telemed,
    sort:            i,
  })));
}

function podoRows() {
  const all = (/** @type {readonly any[]} */ (PODOLOGIE_PREISFENSTER)).flatMap(
    (/** @type {any} */ f) => /** @type {readonly Record<string, any>[]} */ (f.positionen)
  );
  return all.map((p, i) => ({
    code:            p.hpnr,
    bereich:         'podologie',
    label:           p.label,
    kuerzel:         null,          // NICHT füllen: katalog-suche.js zeigt `kuerzel || code` — die HPNR verschwände aus dem Dropdown
    kategorie:       p.kat || null, // Such-Anker (78010/78020 → „Komplex"), siehe podologie_positions.js
    diagnosegruppen: p.diagnosegruppen || null,
    preis_eur:       p.preis ?? null,
    zuzahlung_eur:   p.zuzahlung ?? null,
    dauer:           p.dauer || null,
    gueltig_ab:      p.gueltig_ab,
    gueltig_bis:     p.gueltig_bis,
    deprecated:      !!p.deprecated,
    ungueltig_ab:    p.ungueltig_ab || null,
    ersetzt_durch:   p.ersetzt_durch || null,
    max_pro_tag:     p.max_pro_tag ?? null,
    max_pro_termin:  p.max_pro_termin ?? null,
    notiz:           p.notiz || null,
    gruppe:          false,
    telemed:         false,
    sort:            i,
  }));
}

/**
 * Ergo und Logo: eine Zeile je Position und Preisfenster, gueltig_ab wie in der Codedatei. Kein
 * Kürzel — für beide Bereiche ist keins belegt, die Suche zeigt dann den X-Code.
 * @param {'ergotherapie' | 'logopaedie'} bereich  Wert, mit dem search_heilmittel() filtert
 * @param {ReadonlyArray<{ gueltig_ab: string, gueltig_bis: string, positionen: readonly Record<string, any>[] }>} fenster
 */
function ergoLogoRows(bereich, fenster) {
  return fenster.flatMap(f => f.positionen.map((p, i) => ({
    code:            p.x,
    bereich,
    label:           p.label,
    kuerzel:         null,
    kategorie:       p.kat || null,
    diagnosegruppen: null,
    preis_eur:       p.preis ?? null,       // X4405/X4406: Vertrag nennt keinen Festpreis
    zuzahlung_eur:   p.zuzahlung ?? null,
    dauer:           p.dauer || null,
    gueltig_ab:      f.gueltig_ab,
    gueltig_bis:     f.gueltig_bis,
    deprecated:      false,
    ungueltig_ab:    null,
    ersetzt_durch:   null,
    max_pro_tag:     null,
    max_pro_termin:  null,
    notiz:           null,
    gruppe:          !!p.gruppe,
    telemed:         !!p.telemed,
    sort:            i,
  })));
}
const ergoRows = () => ergoLogoRows('ergotherapie', ERGO_PREISFENSTER);
const logoRows = () => ergoLogoRows('logopaedie', LOGO_PREISFENSTER);

const KEY = (/** @type {Record<string, any>} */ r) => `${r.bereich}|${r.code}|${r.gueltig_ab}`;

// Spaltenreihenfolge — muss mit db/migrations/0012_seed_heilmittel_katalog.sql
// und den Objektschlüsseln in physioRows()/podoRows() übereinstimmen.
const SPALTEN = [
  'code', 'bereich', 'label', 'kuerzel', 'kategorie', 'diagnosegruppen',
  'preis_eur', 'zuzahlung_eur', 'dauer', 'gueltig_ab', 'gueltig_bis',
  'deprecated', 'ungueltig_ab', 'ersetzt_durch', 'max_pro_tag',
  'max_pro_termin', 'notiz', 'gruppe', 'telemed', 'sort',
];

/** @param {any} v */
function sqlWert(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? "'t'" : "'f'";
  if (Array.isArray(v)) return `'{${v.join(',')}}'`;
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** Baut EXAKT dieselbe Form wie db/migrations/0012_seed_heilmittel_katalog.sql.
 * @param {Array<Record<string, any>>} rows
 */
function buildInsertSql(rows) {
  const zeilen = rows.map(r => `  (${SPALTEN.map(s => sqlWert(r[s])).join(',')})`).join(',\n');
  const setListe = SPALTEN
    .filter(s => s !== 'code' && s !== 'bereich' && s !== 'gueltig_ab') // Konfliktschlüssel, nicht neu setzen
    .map(s => `${s}=EXCLUDED.${s}`).join(', ');
  return `INSERT INTO public.heilmittel_katalog (${SPALTEN.join(', ')}) VALUES\n${zeilen}\n`
    + `ON CONFLICT (bereich, code, gueltig_ab) DO UPDATE SET\n  ${setListe};\n`;
}

/** @param {Record<string, any>} r */
function normalise(r) {
  // Vergleichbare Form: Zahlen als Zahl, undefined → null
  return JSON.stringify({
    ...r,
    preis_eur:     r.preis_eur     == null ? null : Number(r.preis_eur),
    zuzahlung_eur: r.zuzahlung_eur == null ? null : Number(r.zuzahlung_eur),
    diagnosegruppen: r.diagnosegruppen ? [...r.diagnosegruppen].sort() : null,
  });
}

async function main() {
  const alle = [...physioRows(), ...podoRows(), ...ergoRows(), ...logoRows()];
  const want = NUR_BEREICHE ? alle.filter(r => NUR_BEREICHE.includes(r.bereich)) : alle;
  if (!want.length) { console.error('✗ --bereich trifft keine Position'); process.exit(1); }
  const dupes = want.length - new Set(want.map(KEY)).size;
  if (dupes) { console.error(`✗ ${dupes} doppelte Schlüssel in den Codedateien`); process.exit(1); }

  if (SQL_ONLY || !supabase) {
    // Kein DB-Zugriff — reiner Text aus den Codedateien. Der Aufrufer (CI oder
    // ein Mensch) leitet stdout in eine neue db/migrations/NNNN_*.sql-Datei um.
    process.stdout.write(buildInsertSql(want));
    return;
  }

  const { data: have, error } = await supabase
    .from('heilmittel_katalog')
    .select('code,bereich,label,kuerzel,kategorie,diagnosegruppen,preis_eur,zuzahlung_eur,dauer,'
          + 'gueltig_ab,gueltig_bis,deprecated,ungueltig_ab,ersetzt_durch,max_pro_tag,max_pro_termin,'
          + 'notiz,gruppe,telemed,sort');
  if (error) { console.error('✗ Lesen fehlgeschlagen:', error.message); process.exit(1); }

  const haveRows = /** @type {Array<Record<string, any>>} */ (have || []);
  const haveMap = new Map(haveRows.map(r => [KEY(r), r]));
  const wantMap = new Map(want.map(r => [KEY(r), r]));

  const missing = want.filter(r => !haveMap.has(KEY(r)));
  const extra   = haveRows.filter(r => !wantMap.has(KEY(r)));
  const changed = want.filter(r => {
    const h = haveMap.get(KEY(r));
    return h && normalise(h) !== normalise(r);
  });

  console.log(`Codedateien: ${want.length} Positionen  (Physio ${physioRows().length}, Podologie ${podoRows().length}, Ergo ${ergoRows().length}, Logo ${logoRows().length})`);
  console.log(`Datenbank:   ${(have || []).length} Zeilen`);
  console.log(`fehlend ${missing.length} · überzählig ${extra.length} · abweichend ${changed.length}`);

  if (CHECK_ONLY) {
    const drift = missing.length + extra.length + changed.length;
    for (const r of missing.slice(0, 10)) console.log(`  fehlt:      ${KEY(r)}`);
    for (const r of extra.slice(0, 10))   console.log(`  überzählig: ${KEY(r)}`);
    for (const r of changed.slice(0, 10)) console.log(`  abweichend: ${KEY(r)}`);
    if (drift) { console.error(`\n✗ DRIFT: ${drift} Abweichung(en). 'node sync_heilmittel_katalog.js' ausführen.`); process.exit(1); }
    console.log('\n✓ Datenbank deckungsgleich mit den Codedateien.');
    return;
  }

  for (const r of extra) {
    const { error: e } = await supabase.from('heilmittel_katalog')
      .delete().eq('bereich', r.bereich).eq('code', r.code).eq('gueltig_ab', r.gueltig_ab);
    if (e) { console.error('✗ Löschen:', e.message); process.exit(1); }
  }
  for (let i = 0; i < want.length; i += 200) {
    const { error: e } = await supabase.from('heilmittel_katalog')
      .upsert(want.slice(i, i + 200), { onConflict: 'bereich,code,gueltig_ab' });
    if (e) { console.error('✗ Schreiben:', e.message); process.exit(1); }
  }
  console.log(`✓ ${want.length} Positionen synchronisiert (${extra.length} entfernt).`);
}

main();
