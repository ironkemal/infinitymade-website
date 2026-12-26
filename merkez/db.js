// Merkez-Datenbank (SQLite, node:sqlite). Alle Zeiten = Unix-Sekunden.
// Tabellen laut O-161: boxes, codes, names_rip, nonces, vorschlag (+ adminlog, nur anhängbar).
// Einrichtungscodes liegen NUR als SHA-256 vor (Klartext wird nie gespeichert).
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS boxes (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  box_id           TEXT NOT NULL UNIQUE,          -- aus dem Schlüssel abgeleitet (signatur.js)
  public_key       TEXT NOT NULL,                 -- base64url(SPKI-DER), Ed25519
  name             TEXT NOT NULL UNIQUE,          -- z. B. sonne-tal-42 (ändert sich nie)
  status           TEXT NOT NULL DEFAULT 'aktiv' CHECK (status IN ('aktiv','iptal')),
  erstellt         INTEGER NOT NULL,
  iptal_am         INTEGER,
  acme_user        TEXT,                          -- acme-dns-Konto (Passwort wird NICHT gespeichert)
  acme_subdomain   TEXT,
  acme_fulldomain  TEXT,
  lan_ip           TEXT,
  ip_am            INTEGER,
  caa_account      TEXT,
  ki_status        TEXT NOT NULL DEFAULT 'aus' CHECK (ki_status IN ('aus','aktiv')),
  ki_limit         INTEGER,
  paket            TEXT CHECK (paket IN ('solo','praxis','team')),           -- Lizenz (O-33, LIZENZ-VERTRAG §5)
  max_behandler    INTEGER CHECK (max_behandler >= 1),
  max_standorte    INTEGER CHECK (max_standorte >= 1),
  gueltig_bis      INTEGER,
  lizenz_stand     TEXT CHECK (lizenz_stand IN ('aktiv','mahnung','beendet')),
  lizenz_nr        INTEGER,                       -- steigt bei jeder Änderung; NULL = keine Lizenz gesetzt
  lizenz_abgerufen_am INTEGER,                    -- letzte erfolgreiche Ausstellung an die Box
  lizenz_geaendert_am INTEGER                     -- letzte Änderung von Lizenz, KI-Freigabe oder Bindung; NULL = Altbestand
);
CREATE TABLE IF NOT EXISTS codes (
  code_hash        TEXT PRIMARY KEY,              -- sha256 hex des normalisierten Codes
  art              TEXT NOT NULL CHECK (art IN ('kurulum','rebind')),
  box_name         TEXT,                          -- bei 'rebind': der Name, der neu gebunden wird
  erstellt         INTEGER NOT NULL,
  gueltig_bis      INTEGER NOT NULL,
  benutzt_am       INTEGER,
  vorschlag_anzahl INTEGER NOT NULL DEFAULT 0,
  entsperren       INTEGER NOT NULL DEFAULT 0     -- 1 = darf eine gesperrte Box (iptal) neu binden
);
CREATE TABLE IF NOT EXISTS names_rip (            -- Grabstein: einmal vergebene/gesperrte Namen nie wieder
  name   TEXT PRIMARY KEY,
  grund  TEXT NOT NULL,
  am     INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS nonces (
  box_id TEXT NOT NULL,
  nonce  TEXT NOT NULL,
  bis    INTEGER NOT NULL,
  PRIMARY KEY (box_id, nonce)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS nonces_bis ON nonces (bis);
CREATE TABLE IF NOT EXISTS vorschlag (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  code_hash      TEXT NOT NULL,
  name           TEXT NOT NULL,
  reserviert_bis INTEGER NOT NULL,
  status         TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','verworfen','vergeben'))
);
CREATE INDEX IF NOT EXISTS vorschlag_name ON vorschlag (name);
CREATE TABLE IF NOT EXISTS adminlog (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  zeit     INTEGER NOT NULL,
  akteur   TEXT NOT NULL,
  aktion   TEXT NOT NULL,
  ziel     TEXT,
  details  TEXT
);
CREATE TRIGGER IF NOT EXISTS adminlog_kein_update BEFORE UPDATE ON adminlog
BEGIN SELECT RAISE(ABORT, 'adminlog ist nur anhaengbar'); END;
CREATE TRIGGER IF NOT EXISTS adminlog_kein_delete BEFORE DELETE ON adminlog
BEGIN SELECT RAISE(ABORT, 'adminlog ist nur anhaengbar'); END;
CREATE TABLE IF NOT EXISTS ki_ausgabe (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  box_id     TEXT NOT NULL,
  zeit       INTEGER NOT NULL,
  monat      TEXT NOT NULL,
  exp        INTEGER NOT NULL,
  entra_exp  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ki_ausgabe_box_monat ON ki_ausgabe (box_id, monat);
CREATE TABLE IF NOT EXISTS ki_bericht (
  box_id       TEXT NOT NULL,
  report_id    TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  window_start TEXT NOT NULL,
  empfangen    INTEGER NOT NULL,
  daten        TEXT NOT NULL,
  PRIMARY KEY (box_id, report_id)
);
CREATE TABLE IF NOT EXISTS einstellungen (
  schluessel TEXT PRIMARY KEY,
  wert       TEXT NOT NULL
);
`;

const BERICHT_AUFBEWAHRUNG_SEK = 90 * 86400;


const KI_METRIKEN = ['calls', 'prompt_tokens', 'completion_tokens', 'total_tokens'];
const KI_OPTIONALE_METRIKEN = ['reasoning_tokens', 'audio_seconds'];

/** true, wenn jeder Zähler jeder bisherigen Aufgabe im neuen Stand ≥ alt ist (O-183). */
function berichtWaechst(altJson, neuJson) {
  let alt; let neu;
  try { alt = JSON.parse(altJson)?.taskTotals; neu = JSON.parse(neuJson)?.taskTotals; } catch { return false; }
  if (!alt || !neu || typeof alt !== 'object' || typeof neu !== 'object') return false;
  for (const [task, m] of Object.entries(alt)) {
    const n = neu[task];
    if (!n) return false;
    for (const k of KI_METRIKEN) if (!(Number(n[k]) >= Number(m[k]))) return false;
    for (const k of KI_OPTIONALE_METRIKEN) if (!(Number(n[k] ?? 0) >= Number(m[k] ?? 0))) return false;
  }
  return true;
}

export function oeffneDb(pfad = ':memory:') {
  const db = new DatabaseSync(pfad);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);

  // Migration: Spalten für bestehende boxes-Tabellen nachrüsten (idempotent, K-20 Opt-in: Default 'aus')
  const spalten = new Set(db.prepare('PRAGMA table_info(boxes)').all().map((c) => c.name));
  if (!spalten.has('ki_status')) {
    db.exec("ALTER TABLE boxes ADD COLUMN ki_status TEXT NOT NULL DEFAULT 'aus' CHECK (ki_status IN ('aus','aktiv'))");
  }
  if (!spalten.has('ki_limit')) {
    db.exec('ALTER TABLE boxes ADD COLUMN ki_limit INTEGER');
  }
  // O-33 Lizenz: Spalten nachrüsten (idempotent). NULL = für diese Box noch keine Lizenz gesetzt.
  const lizenzSpalten = [
    ['paket', "TEXT CHECK (paket IN ('solo','praxis','team'))"],
    ['max_behandler', 'INTEGER CHECK (max_behandler >= 1)'],
    ['max_standorte', 'INTEGER CHECK (max_standorte >= 1)'],
    ['gueltig_bis', 'INTEGER'],
    ['lizenz_stand', "TEXT CHECK (lizenz_stand IN ('aktiv','mahnung','beendet'))"],
    ['lizenz_nr', 'INTEGER'],
    ['lizenz_abgerufen_am', 'INTEGER'],
    ['lizenz_geaendert_am', 'INTEGER'],
  ];
  for (const [n, typ] of lizenzSpalten) {
    if (!spalten.has(n)) db.exec(`ALTER TABLE boxes ADD COLUMN ${n} ${typ}`);
  }
  if (!db.prepare('PRAGMA table_info(codes)').all().some((c) => c.name === 'entsperren')) {
    db.exec('ALTER TABLE codes ADD COLUMN entsperren INTEGER NOT NULL DEFAULT 0');
  }

  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  const get = (sql, ...p) => db.prepare(sql).get(...p);
  const all = (sql, ...p) => db.prepare(sql).all(...p);
  const jetztSek = () => Math.floor(Date.now() / 1000);
  const rebindCodesBeenden = (name, jetzt) => {
    run("UPDATE codes SET gueltig_bis = MIN(gueltig_bis, ?) WHERE art = 'rebind' AND box_name = ?", jetzt, name);
  };

  return {
    raw: db,
    tx,
    close: () => db.close(),

    // --- Codes ---
    codeAnlegen({ codeHash, art, boxName = null, gueltigBis, jetzt, entsperren = false }) {
      run('INSERT INTO codes (code_hash, art, box_name, erstellt, gueltig_bis, entsperren) VALUES (?,?,?,?,?,?)', codeHash, art, boxName, jetzt, gueltigBis, entsperren ? 1 : 0);
    },
    /** Wiederverbindungs-Codes einer Box beenden (über gueltig_bis, das codeFreigeben() nicht zurücksetzt). */
    rebindCodesBeenden,
    codeHolen: (codeHash) => get('SELECT * FROM codes WHERE code_hash = ?', codeHash),
    /** Einmal-Verbrauch, atomar: true nur für den ersten Aufrufer. */
    codeVerbrauchen: (codeHash, jetzt) => run('UPDATE codes SET benutzt_am = ? WHERE code_hash = ? AND benutzt_am IS NULL', jetzt, codeHash).changes === 1,
    codeFreigeben: (codeHash) => { run('UPDATE codes SET benutzt_am = NULL WHERE code_hash = ?', codeHash); },

    // --- Namensvorschläge ---
    vorschlagAnlegen(codeHash, name, bis) {
      tx(() => {
        run("UPDATE vorschlag SET status = 'verworfen' WHERE code_hash = ? AND status = 'offen'", codeHash);
        run('INSERT INTO vorschlag (code_hash, name, reserviert_bis) VALUES (?,?,?)', codeHash, name, bis);
        run('UPDATE codes SET vorschlag_anzahl = vorschlag_anzahl + 1 WHERE code_hash = ?', codeHash);
      });
    },
    vorschlagGueltig: (codeHash, name, jetzt) => !!get(
      "SELECT 1 AS x FROM vorschlag WHERE code_hash = ? AND name = ? AND status = 'offen' AND reserviert_bis > ?", codeHash, name, jetzt),
    vorschlagVergeben: (codeHash, name) => { run("UPDATE vorschlag SET status = 'vergeben' WHERE code_hash = ? AND name = ?", codeHash, name); },
    /** Belegt = Box trägt ihn, Grabstein, oder fremde offene Reservierung. */
    nameBelegt: (name, jetzt) => !!(
      get('SELECT 1 AS x FROM boxes WHERE name = ?', name)
      || get('SELECT 1 AS x FROM names_rip WHERE name = ?', name)
      || get("SELECT 1 AS x FROM vorschlag WHERE name = ? AND status = 'offen' AND reserviert_bis > ?", name, jetzt)),
    hatGrabstein: (name) => !!get('SELECT 1 AS x FROM names_rip WHERE name = ?', name),
    grabstein(name, grund, jetzt) {
      run('INSERT OR IGNORE INTO names_rip (name, grund, am) VALUES (?,?,?)', name, grund, jetzt);
      rebindCodesBeenden(name, jetzt);
    },

    // --- Boxen ---
    boxNeu: (b) => { run(
      'INSERT INTO boxes (box_id, public_key, name, erstellt, acme_user, acme_subdomain, acme_fulldomain) VALUES (?,?,?,?,?,?,?)',
      b.boxId, b.publicKey, b.name, b.jetzt, b.acmeUser, b.acmeSubdomain, b.acmeFulldomain); },
    boxNachId: (boxId) => get('SELECT * FROM boxes WHERE box_id = ?', boxId),
    boxNachName: (name) => get('SELECT * FROM boxes WHERE name = ?', name),
    boxLoeschenNachName: (name) => { run('DELETE FROM boxes WHERE name = ?', name); },
    /** Neu-Bindung: neuer Schlüssel + neues acme-dns-Konto, gleicher Name; alter Schlüssel ist damit sofort tot.
     * Überträgt Zähler und Berichte auf die neue box_id (Kontingent-Umgehungsschutz). */
    // Läuft im tx() des Aufrufers (server.js) — hier keine eigene Transaktion (kein BEGIN in BEGIN).
    // Gesperrte Box (iptal): nur mit ausdrücklichem Entsperr-Code; die KI ist danach aus (guvenlik 22.12.2026).
    boxRebind(name, b, { entsperren = false } = {}) {
      const alt = get('SELECT box_id, status FROM boxes WHERE name = ?', name);
      const warGesperrt = alt?.status === 'iptal';
      const adresseGeloescht = !!get('SELECT 1 AS x FROM names_rip WHERE name = ?', name);
      if (adresseGeloescht || (warGesperrt && (!entsperren || alt.box_id === b.boxId))) {
        throw Object.assign(new Error('Box ist gesperrt'), { code: 'BOX_GESPERRT' });
      }
      if (alt && alt.box_id !== b.boxId) {
        run('UPDATE ki_ausgabe SET box_id = ? WHERE box_id = ?', b.boxId, alt.box_id);
        run('UPDATE ki_bericht SET box_id = ? WHERE box_id = ?', b.boxId, alt.box_id);
      }
      run(
        "UPDATE boxes SET box_id=?, public_key=?, acme_user=?, acme_subdomain=?, acme_fulldomain=?, caa_account=NULL, status='aktiv', iptal_am=NULL WHERE name=?",
        b.boxId, b.publicKey, b.acmeUser, b.acmeSubdomain, b.acmeFulldomain, name
      );
      // Die signierte Lizenz gilt für die alte box_id: Die Box muss sie neu abrufen.
      run('UPDATE boxes SET lizenz_geaendert_am = ? WHERE name = ? AND lizenz_nr IS NOT NULL', b.jetzt ?? jetztSek(), name);
      if (warGesperrt) run("UPDATE boxes SET ki_status = 'aus', lizenz_nr = lizenz_nr + 1 WHERE name = ?", name);
    },
    /** Sperren beendet auch die Wiederverbindungs-Codes der Box. */
    boxIptal(name, jetzt) {
      const neu = run("UPDATE boxes SET status='iptal', iptal_am=? WHERE name=? AND status='aktiv'", jetzt, name).changes === 1;
      rebindCodesBeenden(name, jetzt);
      return neu;
    },
    boxIp: (boxId, ip, jetzt) => { run('UPDATE boxes SET lan_ip=?, ip_am=? WHERE box_id=?', ip, jetzt, boxId); },
    boxCaa: (boxId, accountUri) => { run('UPDATE boxes SET caa_account=? WHERE box_id=?', accountUri, boxId); },
    boxenListe: () => all('SELECT name, box_id, status, erstellt, iptal_am, lan_ip, ip_am, caa_account, ki_status, ki_limit, paket, max_behandler, max_standorte, gueltig_bis, lizenz_stand, lizenz_nr, lizenz_abgerufen_am, lizenz_geaendert_am FROM boxes ORDER BY id'),

    // --- Lizenz (O-33) ---
    /** Setzt die Lizenz und erhöht lizenz_nr atomar (die Box nimmt nie eine kleinere Nummer an). Gibt die neue Nummer zurück. */
    boxLizenzSetzen(name, l, jetzt = jetztSek()) {
      const r = run(
        'UPDATE boxes SET paket=?, max_behandler=?, max_standorte=?, gueltig_bis=?, lizenz_stand=?, lizenz_nr=COALESCE(lizenz_nr,0)+1, lizenz_geaendert_am=? WHERE name=?',
        l.paket, l.max_behandler, l.max_standorte, l.gueltig_bis, l.stand, jetzt, name
      );
      if (r.changes !== 1) return null;
      return get('SELECT lizenz_nr FROM boxes WHERE name = ?', name).lizenz_nr;
    },
    boxLizenzAbgerufen: (boxId, jetzt) => { run('UPDATE boxes SET lizenz_abgerufen_am=? WHERE box_id=?', jetzt, boxId); },

    // --- KI-Jeton & Einstellungen ---
    einstellungLesen: (schluessel) => get('SELECT wert FROM einstellungen WHERE schluessel = ?', schluessel)?.wert ?? null,
    einstellungSetzen(schluessel, wert) {
      run('INSERT INTO einstellungen (schluessel, wert) VALUES (?, ?) ON CONFLICT(schluessel) DO UPDATE SET wert = excluded.wert', schluessel, wert);
    },
    boxKiSetzen: (name, status, jetzt = jetztSek()) => run(
      `UPDATE boxes SET ki_status = ?1,
        lizenz_nr = CASE WHEN lizenz_nr IS NOT NULL AND ki_status <> ?1 THEN lizenz_nr + 1 ELSE lizenz_nr END,
        lizenz_geaendert_am = CASE WHEN lizenz_nr IS NOT NULL AND ki_status <> ?1 THEN ?2 ELSE lizenz_geaendert_am END WHERE name = ?3`,
      status, jetzt, name
    ).changes === 1,
    boxKiLimitSetzen: (name, limit) => run('UPDATE boxes SET ki_limit = ? WHERE name = ?', limit, name).changes === 1,
    kiZaehlen: (boxId, monat) => get('SELECT COUNT(*) AS c FROM ki_ausgabe WHERE box_id = ? AND monat = ?', boxId, monat)?.c ?? 0,
    kiAusgabeEintragen({ boxId, zeit, monat, exp, entraExp }) {
      run('INSERT INTO ki_ausgabe (box_id, zeit, monat, exp, entra_exp) VALUES (?, ?, ?, ?, ?)', boxId, zeit, monat, exp, entraExp);
    },
    kiBerichtSpeichern({ boxId, reportId, payloadHash, windowStart, empfangen, daten }) {
      const datenJson = typeof daten === 'string' ? daten : JSON.stringify(daten);
      // guvenlik S-55 (D): Berichte sind nur Diagnose — nach 90 Tagen weg, die Tabelle wächst nicht unbegrenzt.
      run('DELETE FROM ki_bericht WHERE box_id = ? AND empfangen < ?', boxId, empfangen - BERICHT_AUFBEWAHRUNG_SEK);
      const r = run(
        'INSERT OR IGNORE INTO ki_bericht (box_id, report_id, payload_hash, window_start, empfangen, daten) VALUES (?, ?, ?, ?, ?, ?)',
        boxId, reportId, payloadHash, windowStart, empfangen, datenJson
      );
      if (r.changes === 1) return 'neu';
      const vorh = get('SELECT payload_hash, window_start, daten FROM ki_bericht WHERE box_id = ? AND report_id = ?', boxId, reportId);
      if (!vorh) return 'abweichend';
      if (vorh.payload_hash === payloadHash) return 'gleich';
      // O-183: Die Box meldet je UTC-Tag EINE reportId mit laufend wachsenden Summen. Ein Stand, in dem
      // kein Zähler kleiner wird (und das Tagesfenster gleich bleibt), ersetzt den alten — eine Zeile je Tag.
      // Sinkt ein Zähler oder fehlt eine Aufgabe, bleibt es 'abweichend' (Manipulationssignal, guvenlik S-55).
      if (vorh.window_start === windowStart && berichtWaechst(vorh.daten, datenJson)) {
        run('UPDATE ki_bericht SET payload_hash = ?, empfangen = ?, daten = ? WHERE box_id = ? AND report_id = ?',
          payloadHash, empfangen, datenJson, boxId, reportId);
        return 'aktualisiert';
      }
      return 'abweichend';
    },
    /** O-169 Bed. 7: je Box die letzte Zeile des UTC-Tages (gleiche Reihenfolge wie kiBerichteLesen). */
    kiBerichteTag: (windowStart) => all(
      `SELECT box_id, report_id, empfangen, daten FROM (
         SELECT box_id, report_id, empfangen, daten,
                ROW_NUMBER() OVER (PARTITION BY box_id ORDER BY empfangen DESC, rowid DESC) AS rn
         FROM ki_bericht WHERE window_start = ?) WHERE rn = 1 ORDER BY box_id`,
      windowStart
    ),
    /** Jeton-Ausgaben je Box in [von, bis) — für die Zuordnung beim Abgleich (wer hat an dem Tag Jetons bezogen). */
    kiAusgabenZwischen: (von, bis) => all(
      'SELECT box_id, COUNT(*) AS anzahl FROM ki_ausgabe WHERE zeit >= ? AND zeit < ? GROUP BY box_id ORDER BY box_id',
      von, bis
    ),
    kiBerichteLesen: (boxId, limit = 5) => all(
      'SELECT report_id, window_start, empfangen, daten FROM ki_bericht WHERE box_id = ? ORDER BY empfangen DESC, rowid DESC LIMIT ?',
      boxId, limit
    ),
    kiBerichteSeit: (boxId, seitSek, seitIso) => all(
      'SELECT report_id, window_start, empfangen, daten FROM ki_bericht WHERE box_id = ? AND (empfangen >= ? OR window_start >= ?) ORDER BY window_start DESC, empfangen DESC, rowid DESC',
      boxId, seitSek, seitIso
    ),

    // --- Nonces (Replay-Schutz) ---
    /** true = Nonce war neu und ist jetzt für `ttl` Sekunden gemerkt. */
    nonceMerken(boxId, nonce, jetzt, ttl = 600) {
      run('DELETE FROM nonces WHERE bis < ?', jetzt);
      return run('INSERT OR IGNORE INTO nonces (box_id, nonce, bis) VALUES (?,?,?)', boxId, nonce, jetzt + ttl).changes === 1;
    },

    // --- Admin-Protokoll (nur anhängbar; niemals Codes oder Schlüssel eintragen) ---
    adminLog(akteur, aktion, ziel, details, jetzt) {
      run('INSERT INTO adminlog (zeit, akteur, aktion, ziel, details) VALUES (?,?,?,?,?)', jetzt, akteur, aktion, ziel ?? null, details ? JSON.stringify(details) : null);
    },
    adminLogLesen: () => all('SELECT * FROM adminlog ORDER BY id'),
    adminLogNeueste: (limit = 30) => all('SELECT id, zeit, akteur, aktion, ziel, details FROM adminlog ORDER BY id DESC LIMIT ?', limit),
    /** K2b.4b: CAA-Kontowechsel dieser Box-Identität seit `seit` (Erstbindung zählt nicht). */
    caaWechselZaehlen: (boxId, seit) => get("SELECT COUNT(*) AS c FROM adminlog WHERE aktion = 'caa-wechsel' AND akteur = ? AND zeit >= ?", `box:${boxId}`, seit)?.c ?? 0,
  };
}
