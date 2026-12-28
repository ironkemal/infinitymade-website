/**
 * abrechnung-status.js — der Status einer §302-DATEI, nicht einer Verordnung.
 *
 * Nicht verwechseln mit `abrechnungsstatus.js`
 * ─────────────────────────────────────────────
 * Der Name ist absichtlich fast identisch, die Achse ist eine andere:
 *
 *     abrechnungsstatus.js   → Status EINER VERORDNUNG auf dem Weg zum Geld
 *                               (`prescriptions.abrechnung_status`:
 *                               aktiv · abrechenbar · abgerechnet · …)
 *     abrechnung-status.js   → Status EINER DATEI, die schon abgeschickt ist
 *                               (`abrechnung.status`:
 *                               erstellt · gesendet · accepted · rejected · …)
 *
 * `statusBadge()`/`statusBadgeGross()` aus `abrechnungsstatus.js` verstehen
 * diese Werte NICHT — ein unbekannter Schlüssel fällt dort still auf `aktiv`
 * zurück (rotes „In Behandlung", `statusInfo()`), weil diese Tabelle für die
 * Verordnungsachse gebaut ist. `erstellt`, `gesendet`, `paid` würden dort
 * alle als rotes „In Behandlung" erscheinen — falsch und irreführend auf
 * einem Bildschirm, der zeigt, ob Geld gekommen ist.
 *
 * Herkunft
 * ────────
 * Entstanden als Phase 0.1 von `archive/rapor/ABRECHNUNG_BILDSCHIRM_PLAN.md` (08.09.2026):
 * der gemeinsame §302-Bildschirm für alle Fachbereiche braucht ein Archiv
 * mit „oben Mavi (offen), Grün (angenommen), Rot (abgesetzt), Sarı
 * (teilweise)" — dafür fehlte bisher jede Rosette. Diese Datei liefert sie,
 * wird aber erst in Phase 3 (Archiv-Ansicht) tatsächlich angezeigt.
 *
 * `teilweise_abgesetzt` steht NICHT in der Datenbank
 * ───────────────────────────────────────────────────
 * `abrechnung.status` kennt laut `db/SCHEMA.sql` nur
 * `erstellt, heruntergeladen, gesendet, accepted, rejected, paid` und seit
 * 20.09.2026 `verworfen` (Migration `api-backend/db/migrations/0033_abrechnung_verworfen.sql`) — kein
 * „teilweise". Ob eine Datei ganz oder teilweise abgesetzt wurde, steht in
 * zwei separaten Spalten (`rejected_count`, `prescription_count`) und wird
 * hier aus beiden ZUSAMMEN abgeleitet (`aggregierterDateiStatus()`).
 * Gespeichert wird nichts — dieselbe Regel wie beim Verordnungsstatus in
 * `abrechnungsstatus.js`: ein Aggregat, das man speichert, läuft auseinander,
 * sobald sich eine der Ausgangszahlen ändert.
 *
 * Zwei verschiedene Rot fehlen noch — bewusst
 * ─────────────────────────────────────────────
 * gkv-302 hat für den Plan zwei Ablehnungsarten unterschieden, die NICHT
 * dieselbe Farbe/Aktion haben dürfen: „Datei abgewiesen" (Prüfstufe 1-3,
 * Annahmestelle, Antwort: erneut mit VKZ 01) gegen „Beleg abgesetzt"
 * (Prüfstufe 4, Kasse, Antwort: Korrektur mit VKZ 04). Die Datenbank hält
 * heute nur die zweite Sorte fest (`status = 'rejected'`). Die erste braucht
 * eine eigene Spalte und kommt mit Phase 5 (Korrekturverfahren) — bis dahin
 * zeigt `rejected` hier als „Abgesetzt", nicht als Sammelbegriff „Fehler".
 *
 * Der Wortlaut ersetzt absichtlich den alten, nicht nur zusätzlich
 * ─────────────────────────────────────────────────────────────────
 * `renderAbrechnungHistory()` (`dashboard.js:18859`) zeigt heute schon eine
 * Dateiliste und holt ihre Beschriftung aus dem `ab_status_*`-Wörterbuch
 * (`dashboard.js` T-Objekt, drei Sprachen). Diese Datei wählt an zwei
 * Stellen bewusst ANDERE deutsche Wörter für denselben Rohwert:
 *
 *     rejected   Wörterbuch „Abgelehnt"   →  hier „Abgesetzt"
 *     gesendet   Wörterbuch „Versendet"   →  hier „Gesendet — Antwort steht aus"
 *     accepted   Wörterbuch „Akzeptiert"  →  hier „Angenommen"
 *
 * Das ist kein Versehen: „Abgelehnt" verwischt genau die Unterscheidung
 * oben (Datei abgewiesen vs. Beleg abgesetzt) — der Fehler, den `gkv-302`
 * als Grund für Veto V2 benennt. Phase 3 (Archiv-Ansicht) löst
 * `renderAbrechnungHistory()` ab (siehe `archive/rapor/ABRECHNUNG_BILDSCHIRM_PLAN.md`
 * Abschnitt 6, Phase 3, Fussnote „Wortlaut") und nimmt DIESEN Wortlaut als
 * verbindlich; das `ab_status_*`-Wörterbuch wird dort mit-entfernt, nicht
 * daneben stehen gelassen. Warum hier kein `ctx.t()` (das übliche Muster für
 * Text in Modulen, siehe `module/podologie-abrechnung.js`): jede neue
 * Wörterbuch-Zeile in `dashboard.js` verstösst gegen die Wachstumssperre
 * (`tools/check-dashboard-size.sh`, Konsey 2026-08-13) — derselbe Grund,
 * aus dem `module/podologie-dateieinheit.js` (07.09.2026, ebenfalls §302)
 * sein Deutsch fest verdrahtet statt über `ctx.t()` zu beziehen. Englisch/
 * Türkisch für dieses GKV-Vokabular nachzuziehen ist eine spätere,
 * eigenständige Entscheidung — keine, die diese Datei blockieren darf.
 */

/** Farbcodes bewusst identisch zur Verordnungsachse (`abrechnungsstatus.js`):
 *  dieselbe Bedeutung soll app-weit dieselbe Farbe tragen. Absetzung ist dort
 *  Magenta (nicht Rot) und Teilabsetzung Orange (nicht Gelb) — dieselbe
 *  Unterscheidung gilt hier. */
export const DATEI_STATUS = [
  {
    key: 'erstellt', label: 'Erstellt — noch nicht heruntergeladen', kurz: 'Erstellt',
    farbe: '#6b7280', bg: 'rgba(107,114,128,0.14)',
    hilfe: 'Die DTA-Datei liegt bereit, wurde aber noch nicht heruntergeladen oder eingereicht.',
  },
  {
    key: 'heruntergeladen', label: 'Heruntergeladen — noch nicht eingereicht', kurz: 'Heruntergeladen',
    farbe: '#6b7280', bg: 'rgba(107,114,128,0.14)',
    hilfe: 'Die Datei wurde heruntergeladen. Solange sie nicht im DAS-Portal hochgeladen ist, hat die Kasse sie nicht gesehen.',
  },
  {
    key: 'gesendet', label: 'Gesendet — Antwort steht aus', kurz: 'Gesendet',
    farbe: '#2563eb', bg: 'rgba(37,99,235,0.14)',
    hilfe: 'Bei der Datenannahmestelle eingereicht. Antwort (ZAA) steht laut Richtlinie innerhalb von 24–72 Stunden aus.',
  },
  {
    key: 'teilweise_abgesetzt', label: 'Teilweise abgesetzt', kurz: 'Teilweise',
    farbe: '#ea580c', bg: 'rgba(234,88,12,0.14)',
    hilfe: 'Ein Teil der Belege wurde von der Kasse abgesetzt, der Rest angenommen. Abgesetzte Belege einzeln prüfen.',
  },
  {
    key: 'rejected', label: 'Abgesetzt', kurz: 'Abgesetzt',
    farbe: '#be185d', bg: 'rgba(190,24,93,0.14)',
    hilfe: 'Prüfstufe 4, Kasse: alle Belege dieser Datei wurden inhaltlich abgesetzt. Antwort: Korrekturrechnung mit VKZ 04 und URI-Segment, eigene Datei.',
  },
  {
    // Das ZWEITE Rot (gkv-302, Veto V2). Andere Prüfstufe, anderer Weg zurück,
    // deshalb andere Farbe und anderer Text: hier gilt NICHTS als eingereicht,
    // die Datei wird korrigiert und mit VKZ 01 erneut geschickt — eine URI wäre
    // sogar falsch, weil die Ursprungsrechnung die Prüfstufen 1-3 nie bestanden
    // hat (Anlage 1 TP5 V21 §7.2). Wer die beiden Rot verwechselt, holt Geld
    // nicht zurück oder fordert es doppelt.
    // Der Datenbankwert dazu entsteht mit Phase 5; bis dahin wird dieser
    // Schlüssel nie geliefert und die Rosette bleibt ungenutzt.
    key: 'abgewiesen', label: 'Datei abgewiesen', kurz: 'Abgewiesen',
    farbe: '#dc2626', bg: 'rgba(220,38,38,0.14)',
    hilfe: 'Prüfstufe 1–3, Annahmestelle: die Datei war formal fehlerhaft (Syntax, Lesbarkeit, Schlüssel). Nichts gilt als eingereicht — korrigieren und als NEUE Erstrechnung mit VKZ 01 schicken, ohne URI.',
  },
  {
    key: 'accepted', label: 'Angenommen', kurz: 'Angenommen',
    farbe: '#16a34a', bg: 'rgba(22,163,74,0.14)',
    hilfe: 'Von der Kasse angenommen (ZAA fehlerfrei). Zahlung kann noch offen sein — siehe Zahlungsstatus.',
  },
  {
    key: 'paid', label: 'Bezahlt', kurz: 'Bezahlt',
    farbe: '#15803d', bg: 'rgba(21,128,61,0.16)',
    hilfe: 'Der volle Rechnungsbetrag (abzüglich Absetzungen) ist eingegangen.',
  },
  {
    // Kein Status auf dem Weg zum Geld, sondern ein Abbruch DAVOR: die Datei
    // wurde nie erzeugt, die Kasse hat nie etwas gesehen. Deshalb steht er
    // ganz unten und trägt ausdrücklich KEINES der beiden Rot — Rot heisst auf
    // diesem Bildschirm „die Kasse hat Geld verweigert" (gkv-302, Veto V2).
    // Hier ist nichts verweigert worden, hier ist nichts losgeschickt worden.
    key: 'verworfen', label: 'Verworfen — keine Datei erzeugt', kurz: 'Verworfen',
    farbe: '#57534e', bg: 'rgba(87,83,78,0.16)',
    hilfe: 'Die Vorprüfung hat diesen Abrechnungsversuch abgelehnt — es wurde keine Datei erzeugt und nichts eingereicht. Die bereits vergebene Datenaustauschreferenz und Transfernummer sind dennoch verbraucht; der Eintrag erklärt die Lücke im Nummernkreis (GoBD).',
  },
];

/** Ein Abbruch vor der Dateierzeugung — keine Datei, kein Einreichen, kein Geld.
 *  Eigene Funktion, weil drei Bildschirme dieselbe Frage stellen.
 *  @param {string|{status?: string|null}|null|undefined} abrechnung
 *  @returns {boolean} */
export function istVerworfen(abrechnung) {
  return (typeof abrechnung === 'string' ? abrechnung : abrechnung?.status) === 'verworfen';
}

/** Nachforderung, die nach Abweisung durch die Annahmestelle freigegeben wurde (Code im Verwerfungsgrund).
 *  @param {any} ab */
export function istFreigegeben(ab) {
  return ab?.status === 'verworfen' && String(ab.verwerfungsgrund || '').startsWith('ANNAHMESTELLE_ABGEWIESEN');
}

const BY_KEY = new Map(DATEI_STATUS.map(s => [s.key, s]));

/** Info-Objekt zu einem rohen `abrechnung.status`-Wert oder dem abgeleiteten
 *  `teilweise_abgesetzt`. Unbekanntes wird sichtbar als es selbst gezeigt,
 *  nicht auf einen falschen bekannten Status geschönt (anders als der
 *  Fallback in `abrechnungsstatus.js` — dort ist der Fallback "aktiv" ein
 *  bewusster Normalfall, hier gibt es keinen Normalfall, auf den es sich
 *  lohnt zu raten).
 *  @param {string|null|undefined} key
 *  @returns {{ key: string, label: string, kurz: string, farbe: string, bg: string, hilfe: string }} */
export function dateiStatusInfo(key) {
  return BY_KEY.get(key || '') || {
    key: key || '—', label: key || 'Unbekannt', kurz: key || '—',
    farbe: 'var(--text-muted)', bg: 'transparent',
    hilfe: 'Unbekannter Status — steht so in der Datenbank.',
  };
}

/**
 * Leitet den anzuzeigenden Status aus der Zeile der Tabelle `abrechnung` ab.
 *
 * Nur bei `status === 'rejected'` wird nachgeschaut, ob es sich um eine
 * TEILWEISE oder eine VOLLSTÄNDIGE Absetzung handelt — in jedem anderen
 * Status sagt `rejected_count` nichts über den aktuellen Zustand der Datei.
 *
 * @param {{status: string, rejected_count?: number|null, prescription_count?: number|null}} abrechnung
 * @returns {string} ein Schlüssel aus DATEI_STATUS
 */
export function aggregierterDateiStatus(abrechnung) {
  if (!abrechnung) return 'erstellt';
  const { status, rejected_count, prescription_count } = abrechnung;
  if (status !== 'rejected') return status;

  const rc = Number(rejected_count) || 0;
  const pc = Number(prescription_count) || 0;
  if (pc > 0 && rc > 0 && rc < pc) return 'teilweise_abgesetzt';
  return 'rejected';
}

/**
 * Beschriftung einer Datei. Wie `dateiStatusInfo()`, mit einer Ausnahme: `rejected` ohne einen einzigen abgesetzten
 * Beleg ist nicht belegt „Abgesetzt" (Prüfstufe 4) — die Datei kann auch als Ganzes abgewiesen sein (Prüfstufe 1–3),
 * und der Weg zurück ist dann ein anderer (VKZ 01 statt 04, Anlage 1 TP5 V21 §7.2). Dann steht das offen da.
 * @param {{status: string, rejected_count?: number|null, prescription_count?: number|null}} abrechnung
 * @param {string} [key] schon abgeleiteter Status
 */
export function dateiAnzeige(abrechnung, key = aggregierterDateiStatus(abrechnung)) {
  const info = dateiStatusInfo(key);
  // Als abgewiesen freigegebene Nachforderung: Die Datei gab es und sie war draußen.
  if (key === 'verworfen' && istFreigegeben(abrechnung)) {
    return { ...info, label: 'Von der Annahmestelle abgewiesen', kurz: 'Abgewiesen',
      hilfe: 'Von der Annahmestelle abgewiesen und von Ihnen so bestätigt: Die Leistungen sind wieder frei und lassen sich neu nachfordern. Datei und Nummer bleiben gespeichert.' };
  }
  if (key !== 'rejected' || Number(abrechnung?.rejected_count) > 0) return info;
  return { ...info, key: 'ungeklaert', label: 'Rückmeldung mit Fehlern', kurz: 'Mit Fehlern',
    hilfe: 'Prüfstufe klären (ZAA-Fehler): Prüfstufe 1–3 heißt, nichts gilt als eingereicht – korrigieren und neu mit VKZ 01 senden. Prüfstufe 4 heißt, Belege wurden abgesetzt – Korrekturrechnung mit VKZ 04.' };
}

/**
 * @param {string|null|undefined} s
 * @returns {string}
 */
function escapeHtml(s) {
  const map = /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' });
  return String(s || '').replace(/[&<>"']/g, c => map[c] || c);
}

/**
 * Farbiges Etikett für die Dateiliste (Phase 3, Archiv-Ansicht).
 * @param {string} key  ein Schlüssel aus DATEI_STATUS, z. B. Ergebnis von aggregierterDateiStatus()
 * @param {{kurz?: boolean}} [opts]
 */
export function dateiStatusBadge(key, { kurz = false } = {}) {
  const s = dateiStatusInfo(key);
  const text = kurz ? s.kurz : s.label;
  return `<span title="${escapeHtml(s.hilfe)}" style="display:inline-block;font-size:11px;font-weight:600;`
       + `padding:2px 8px;border-radius:10px;background:${s.bg};color:color-mix(in srgb, ${s.farbe} 62%, var(--text-main));white-space:nowrap;">`
       + `${escapeHtml(text)}</span>`;
}
