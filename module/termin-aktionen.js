/**
 * termin-aktionen.js — der Seitenbereich rechts im Terminkalender.
 *
 * Warum es das gibt
 * ─────────────────
 * Der Seitenbereich (#bkActionModal) ist der Bildschirm, auf dem die Praxis
 * den Tag verbringt: Termin anklicken → alles Wichtige zum Patienten, zur
 * Verordnung und die nächste Handlung. Gewachsen ist er aber als Anhängsel von
 * `openBookingActionModal()` in `dashboard.js` — und jede Erweiterung machte
 * diese Datei länger. Konsey 2026-08-13: `dashboard.js` wächst nicht mehr.
 * Alles, was am Seitenbereich neu dazukommt, steht hier.
 *
 * Dieses Modul beantwortet vier Fragen, die der Seitenbereich vorher nicht
 * beantworten konnte:
 *
 *   1. Um WEN geht es? — bisher stand der Name doppelt im Panel und man kam
 *      nur über einen bestehenden Termin hinein. Ein Patient ohne Termin war
 *      unerreichbar, obwohl genau der einen Termin braucht.
 *   2. Um WELCHE Verordnung geht es? — hat ein Patient zwei laufende
 *      Verordnungen, zeigte das Panel stumm die des angeklickten Termins.
 *      Jetzt blättert man mit ‹ › durch, und das ganze Panel folgt.
 *   3. Wie geht es NACH der Verordnung weiter? — die Verordnung ist
 *      aufgebraucht, der Arzt schickt eine neue mit denselben Angaben. Statt
 *      alles abzutippen: übernehmen, korrigieren, speichern.
 *   4. Was ist gerade AUSGEWÄHLT? — „Bearbeiten" und „Löschen" nannten den
 *      Termin nicht, den sie treffen.
 *
 * Das Modul rendert nicht das ganze Panel neu — es hängt sich an die
 * bestehenden Element-IDs aus `dashboard.html`. Die schwere Befüllung macht
 * weiterhin `openBookingActionModal()`.
 */

// Panelbreite (dashboard.html: #bkActionModal width) + 16 px Luft.
// Beide Werte gehören zusammen; wird einer geändert, muss der andere mit.
export const BK_PANEL_OFFSET = '456px';

import { altsystemSumme, erbrachteTermine, gesamtMenge, istErgoVerordnung, verfallenText } from './sitzung-abgleich.js?v=20261230of5';
import { RX_FELDER, RX_JOIN } from './termin-laden.js?v=20261229e8b';
import { fuelleMuster13 } from './verordnung-maske.js?v=20261230of5';
import { parseNameMitGeburt } from './termin-patient-bezug.js?v=20261228rv1';
import { zeigeBezugAmTermin } from './bezugspersonen.js?v=20261229bez';
import { besuchsort } from './lead-felder.js?v=20261229ort';
import { datumDe } from './datum.js?v=20261001a';
import { setzePersonenBild } from './personen-bild.js?v=20261225dk2';
import { sitzungenProWoche, verteileWochentage } from './frequenz-pruefung.js?v=20261230of5';

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

// ── Kopf: wer ist gemeint ──────────────────────────────────────────────────

/**
 * Schreibt den Patientennamen in das Suchfeld ganz oben. Das Feld ist damit
 * gleichzeitig Anzeige und Eingang — ein Element statt zwei, und man sieht
 * sofort, dass man den Patienten dort wechseln kann.
 */
export function setzeAktionsKopf({ patientName = '', dob = null } = {}) {
  const geb = dob ? ` · ${new Date(dob).toLocaleDateString('de-DE')}` : '';
  // Der Name als Überschrift des Seitenbereichs (Kalender-Entwurf, Kemal
  // 20.10.2026): man soll ohne Suchen sehen, um wen es geht. Das Suchfeld
  // darunter bleibt, wie es war — es ist der Weg zu einem anderen Patienten.
  const titel = document.getElementById('bkKopfTitel');
  if (titel) titel.textContent = patientName || 'Termin';
  // Erst neutral: Das Geschlecht kommt mit der Akte nach (setzePatientenKarte). So bleibt nie das Bild der vorigen Person stehen.
  setzePersonenBild(titel?.parentElement || null, dob ? {} : null);
  const meta = document.getElementById('bkKopfMeta');
  if (meta) meta.textContent = dob ? `geb. ${new Date(dob).toLocaleDateString('de-DE')}` : '';
  const el = document.getElementById('bkActPatSearch');
  if (!el) return;
  el.value = patientName ? patientName + geb : '';
  // Der zuletzt gesetzte Name ist der Rückfallwert: verlässt der Nutzer das
  // Feld ohne Auswahl, darf dort kein halb getippter Suchtext stehen bleiben.
  el.dataset.aktuell = el.value;
}

/**
 * Hängt die Patientensuche an den Kopf des Seitenbereichs.
 *
 * Verhalten bei Auswahl:
 *   – Patient hat kommende Termine → der nächste wird geöffnet. Das ist der
 *     erwartete Sprung: „zeig mir diesen Patienten" heisst fast immer
 *     „zeig mir seinen nächsten Termin".
 *   – Patient hat keinen kommenden Termin → `onOhneTermin(lead)`. Ohne diesen
 *     Fall wäre die Suche für genau die Patienten nutzlos, für die sie
 *     gebaut wurde.
 *
 * Seit 18.09.2026 (Ops #308) führen beide Zweige in DENSELBEN Panel-Renderer —
 * `openBookingActionModal()`. Der einzige Unterschied ist, ob `booking` gesetzt
 * ist oder null. Vorher zeichnete der zweite Zweig ein eigenes Panel, und die
 * beiden Ansichten liefen auseinander: das Panel sah bei jedem Patienten
 * anders aus.
 *
 * @param {object} deps
 * @param {object} deps.supabase
 * @param {function} deps.attachPatientSearch  aus patient-suche.js
 * @param {function} deps.ladePatienten        () => Promise<lead[]>
 * @param {function} deps.oeffneTermin         (booking) => void
 * @param {function} deps.onOhneTermin         (lead) => void
 * @param {function} [deps.toast]
 */
export function verdrahteAktionsPatientensuche(deps) {
  const { supabase, attachPatientSearch, ladePatienten, oeffneTermin, onOhneTermin, toast } = deps;
  const input = document.getElementById('bkActPatSearch');
  const list = document.getElementById('bkActPatList');
  if (!input || input.dataset.aktionSucheWired === '1') return;
  input.dataset.aktionSucheWired = '1';

  attachPatientSearch(input, {
    listEl: list,
    loadLeads: ladePatienten,
    labelOf: (l) => {
      const name = [l.first_name, l.last_name].filter(Boolean).join(' ').trim() || l.title || '';
      const geb = l.geburtsdatum ? ` · ${datumDe(l.geburtsdatum)}` : '';
      return name + geb;
    },
    matches: (l, q) => {
      const hay = [l.first_name, l.last_name, l.title, l.phone].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    },
    emptyLimit: 12,
    emptyText: 'Keine Patienten gefunden',
    onSelect: async (lead) => {
      if (!lead?.id) return;
      // patient-suche schreibt den Namen bereits ins Feld — der Rückfallwert
      // muss mitziehen, sonst setzt der blur-Handler unten ihn wieder zurück.
      input.dataset.aktuell = input.value;
      // Nächster Termin ab jetzt. `pending` zählt mit: ein noch nicht
      // bestätigter Termin ist trotzdem der Termin, den die Praxis meint.
      // `completed` und `no_show` zählen NICHT: der Zeitfilter reicht eine
      // Stunde zurück, sonst öffnete ein vor 20 Minuten als „nicht erschienen"
      // gebuchter Termin sich als „nächster Termin" des Patienten. Dieselbe
      // Statusliste wie beim Terminzettel (dashboard.js).
      const { data: naechster, error } = await supabase.from('bookings')
        .select(`*, services(title,color,code), ${RX_JOIN}`)
        .eq('lead_id', lead.id)
        .gte('start_time', new Date(Date.now() - 3600000).toISOString())
        .in('status', ['confirmed', 'pending'])
        .order('start_time', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (error) { toast?.('Termine konnten nicht geladen werden.', 'error'); return; }
      if (naechster) { oeffneTermin(naechster); return; }
      onOhneTermin?.(lead);
    },
  });

  // Verlässt der Nutzer das Feld ohne Auswahl, steht sonst sein Suchtext dort
  // und behauptet, das sei der Patient.
  input.addEventListener('blur', () => {
    setTimeout(() => {
      if (list && !list.hidden) return;
      if (input.dataset.aktuell != null) input.value = input.dataset.aktuell;
    }, 150);
  });
}

// ── Patientenkarte ─────────────────────────────────────────────────────────

/**
 * Füllt die Patientenkarte im Seitenbereich.
 *
 * Sie zeigt bewusst KEINE Stammdaten mehr. Vorher stand dort ein achtzeiliges
 * Raster (Geburtsdatum, Geschlecht, Telefon, E-Mail, Kasse, Versicherten-Nr.,
 * Adresse, Status) — Angaben, die man beim Behandeln so gut wie nie braucht,
 * die aber ein Drittel der Panelhöhe verbrauchten. Sie stehen vollständig in
 * der Patientenakte, einen Knopfdruck entfernt.
 *
 * Was bleibt, ist das, was während der Behandlung zählt: wer, war er schon
 * mal nicht da, und — falls Hausbesuch — wo wohnt er.
 *
 * @param {object}   args
 * @param {object|null} args.lead
 * @param {object|null} args.booking
 * @param {function|null} args.oeffneAkte  öffnet die Patientenakte (Verlauf-Reiter)
 * @param {{ sb: any, ownerId: string }|null} [args.bezug]  Ergo/Logo: Eltern und Ansprechpersonen mit Nummer zeigen
 */
export function setzePatientenKarte({ lead, booking, oeffneAkte, bezug = null }) {
  const datenBtn = document.getElementById('bkOpenPatientBtn');
  const adrWrap = document.getElementById('bkPatientAdresse');
  const adrText = document.getElementById('bkPatientAdresseText');

  // Ohne Patientenakte gibt es nichts zu öffnen — Knöpfe, die nichts tun,
  // sind schlimmer als fehlende Knöpfe.
  //
  // Es gab hier einen zweiten Knopf „Verlauf", der dieselbe Akte öffnete —
  // die Akte startet ohnehin auf dem Reiter „Verlauf" (gekommen / nicht
  // gekommen). Ein Ziel, ein Knopf.
  const hatAkte = !!(lead && oeffneAkte);
  if (lead) setzePersonenBild(document.getElementById('bkKopfTitel')?.parentElement || null, lead);
  if (datenBtn) {
    datenBtn.style.display = hatAkte ? '' : 'none';
    datenBtn.onclick = hatAkte ? oeffneAkte : null;
  }

  // Adresse: nur wenn dieser Termin ein Hausbesuch ist. In der Praxis fährt
  // niemand zum Patienten, dann ist die Anschrift nur Rauschen.
  if (adrWrap && adrText) {
    const ort = besuchsort(lead);
    if (booking?.hausbesuch && ort) {
      adrText.textContent = ort;
      adrWrap.hidden = false;
    } else {
      adrWrap.hidden = true;
    }
  }

  zeigeBezugAmTermin(adrWrap, bezug && lead ? { ...bezug, leadId: lead.id } : null);

  if (!lead) {
    const zb = document.getElementById('bkZuzahlungBadge');
    if (zb) zb.hidden = true;
    const ins = document.getElementById('bkInsuranceBadge');
    if (ins) ins.hidden = true;
  }
}

// ── Verordnungen: blättern und übernehmen ──────────────────────────────────

// Die Spaltenliste steht in termin-laden.js (RX_FELDER) — dieselbe wie im Termin-Join.

/**
 * Bestimmt, welche Verordnung der Seitenbereich zeigt — und welche es sonst
 * noch gäbe.
 *
 * Ohne Wunsch (`gewuenschteRxId`) ist es die zum Termin verknüpfte; das ist
 * das bisherige Verhalten und bleibt der Normalfall. Die Liste daneben ist
 * neu: sie speist die Blätter-Pfeile.
 *
 * @returns {{rx: object|null, liste: object[], aktuelleSitzung: number}}
 */
export async function waehleVerordnungFuerPanel({ supabase, booking, verknuepfteSession, gewuenschteRxId }) {
  const verknuepfteRx = verknuepfteSession?.prescriptions || null;
  const patientId = verknuepfteRx?.patient_id || booking?.lead_id || null;
  // aktuelleSitzung: 0 statt der Terminnummer — im Ausnahmefall lieber nichts
  // behaupten als eine Zahl, die „erbracht“ meint und Terminnummer ist.
  const leer = { rx: verknuepfteRx, liste: verknuepfteRx ? [verknuepfteRx] : [], aktuelleSitzung: 0 };
  if (!patientId) return leer;
  // Hängt an diesem Termin keine Verordnung (Selbstzahler, freier Termin) und
  // wurde auch keine angefragt, bleibt die Rezeptinfo leer — wie bisher. Sonst
  // stünde dort plötzlich irgendeine Verordnung des Patienten, die mit diesem
  // Termin nichts zu tun hat.
  if (!verknuepfteRx && !gewuenschteRxId) return leer;

  // Auch abgeschlossene Verordnungen gehören in die Liste: die abgelaufene ist
  // genau die, deren Angaben man in die Folgeverordnung übernehmen will.
  //
  // ⚠️ Podologie ausgeschlossen (`therapie_bereich`): seit der Zusammenlegung
  // der beiden Verordnungstöpfe (04.09.2026) stehen podologische Zeilen in
  // derselben Tabelle. Dieses Panel füttert aber `gleicheSitzungenAb()` —
  // ein Einheiten-Hauptbuch, das die Podologie bewusst NICHT führt (Begründung:
  // module/verordnung-termine.js). Ohne diesen Filter bekäme die erste
  // podologische Verordnung mit `patient_id` hier ein Sitzungsbuch angelegt,
  // das niemand pflegt und das `terminZaehler()` widerspräche.
  // `.or()` statt `.neq()`: die meisten physio/ergo/logo-Zeilen führen
  // `therapie_bereich = NULL`, und `col <> 'podo'` liesse NULL-Zeilen in SQL
  // aus dem Ergebnis fallen — das hätte das Panel für den Regelfall geleert.
  const { data: listeRoh, error } = await supabase.from('prescriptions')
    .select(RX_FELDER)
    .eq('patient_id', patientId)
    .not('status', 'in', '("cancelled")')
    .or('therapie_bereich.is.null,therapie_bereich.neq.podo')
    .order('ausstellungsdatum', { ascending: false, nullsFirst: false })
    .limit(12);
  // `liste` schliesst Podologie aus (s.o.) und ist bei einem reinen
  // Podologie-Patienten deshalb oft leer — das darf NICHT sofort mit `leer`
  // abbrechen (früherer Fehler, 19.09.2026): eine ausdrücklich angeforderte
  // Verordnung (Klick auf eine Karte in "Aktive Verordnungen", die auch
  // Podologie zeigt, dashboard.js) muss trotzdem gesucht werden — sonst
  // bricht schon DAVOR ab, was `gewuenschteRxId` eigentlich auflösen soll.
  const liste = (!error && listeRoh) ? listeRoh : [];

  let gewaehlt = (gewuenschteRxId && liste.find(r => r.id === gewuenschteRxId))
    || liste.find(r => r.id === verknuepfteRx?.id)
    || verknuepfteRx
    || liste[0]
    || null;

  // `liste` kann eine angeforderte Podologie-Verordnung nie enthalten (s.o.).
  // Ohne diesen Nachschlag fiel der Kartenklick lautlos auf `verknuepfteRx`
  // zurück — das Panel zeigte für jede angeklickte Karte immer dieselbe, am
  // Termin hängende Verordnung (19.09.2026, Bug-Fix; live an einem Patienten
  // mit zwei aktiven Podologie-Verordnungen nachvollzogen: derselbe
  // `id=eq.…`-Request nach jedem Kartenklick). `liste` selbst bleibt
  // Podologie-frei — die Blätterpfeile (`rendereVerordnungsNavigation`) sind
  // bewusst nur für den Physio-Topf da.
  if (gewuenschteRxId && gewaehlt?.id !== gewuenschteRxId) {
    const { data: direkt } = await supabase.from('prescriptions')
      .select(RX_FELDER).eq('id', gewuenschteRxId).eq('patient_id', patientId).maybeSingle();
    if (direkt) gewaehlt = direkt;
  }

  if (!gewaehlt) return leer;

  // Gezählt wird, was erbracht IST — nicht, die wievielte Sitzung der
  // angeklickte Termin wäre. Beta-1 will im Panel „2 von 6" lesen und die Zahl
  // bei einer Absage zurückspringen sehen (31.08.2026). Mit `session_number`
  // stand dort die Nummer des angeklickten Termins: sie zählte hoch, sobald
  // ein Termin existierte, und blieb bei einer Absage stehen.
  //
  // `done` ist der einzige Wert, der „erbracht" bedeutet — die Spalte kennt
  // laut Schema nur planned|done|cancelled|no_show. Von der alten Liste traf
  // `completed` nie zu (tote Bedingung) und `no_show` traf zu und war falsch:
  // der nicht erschienene Patient wurde als behandelt gezählt. Es ist dieselbe
  // Regel wie in module/sitzungsfortschritt.js — beide Sichten müssen dieselbe
  // Zahl nennen, sonst widersprechen sich Panel und Abrechnungsreife.
  let aktuelleSitzung = 0;
  if (istErgoVerordnung(gewaehlt)) {
    // Ergotherapie: Nach einer zu langen Pause zählen spätere Termine nicht mehr, deshalb mit Datum (`ergoSperre`).
    const { data } = await supabase.from('prescription_sessions')
      .select('id, status, done_at, heilmittel_index').eq('prescription_id', gewaehlt.id).eq('status', 'done');
    gewaehlt = { ...gewaehlt, prescription_sessions: data || [] };
    aktuelleSitzung = erbrachteTermine(gewaehlt);
  } else if (gewaehlt?.id) {
    const { count } = await supabase.from('prescription_sessions')
      .select('id', { count: 'exact', head: true })
      .eq('prescription_id', gewaehlt.id)
      .eq('status', 'done');
    aktuelleSitzung = count || 0;
  }

  return { rx: gewaehlt, liste, aktuelleSitzung };
}

/**
 * Die Fortschrittsleiste „N von M Behandlungen erbracht" — oder ihr Fehlen.
 *
 * Podologie führt kein `prescription_sessions`-Hauptbuch (module/verordnung-topf.js,
 * fuehrtSitzungsbuch) — `current` zählt dort IMMER 0, ganz gleich wie oft
 * behandelt wurde. Bis 19.09.2026 kam eine Podologie-Verordnung hier nur über
 * die zufällige `verknuepfteRx`-Rückfalllogik an (`waehleVerordnungFuerPanel`
 * ignorierte einen expliziten Kartenklick); seit dem Fix für den Kartenwechsel
 * ist das der Normalfall — und hätte sonst wortwörtlich „0 von 6 Behandlungen
 * erbracht" behauptet, egal wie viele Termine schon liefen. Die echte Zahl
 * steht im Block „Aktive Verordnung" darunter (offen/vergeben aus
 * `bookings.verordnung_id`, module/podo-einheiten.js) — hier nur verstecken.
 *
 * @param {object} args
 * @param {object} args.rx      Zeile aus `prescriptions` (braucht therapie_bereich)
 * @param {number} args.total   rx.anzahl_einheiten
 * @param {number} args.current rxWahl.aktuelleSitzung
 */
export function zeichneRezeptFortschritt({ rx, total, current }) {
  const wrap = document.getElementById('bkRxRemainingWrap');
  // „Letzte Behandlung": genau eine Einheit ist noch offen — also ist die
  // hier gerade offene die letzte. Hängt an derselben `current`-Zählung wie
  // der Balken, also an derselben Podologie-Bremse.
  const letzterWarnEl = document.getElementById('bkRxLetzterTermin');
  if (rx?.therapie_bereich === 'podo') {
    if (wrap) wrap.hidden = true;
    if (letzterWarnEl) letzterWarnEl.hidden = true;
    return;
  }
  if (wrap) wrap.hidden = false;
  total = Number(gesamtMenge(rx)) || total;
  current += altsystemSumme(rx);   // Einheiten aus dem alten System sind erbracht (Ergotherapie)
  const remaining = Math.max(0, total - current);
  const pct = Math.round((current / total) * 100);
  const fill = document.getElementById('bkRxRemainingFill');
  if (fill) fill.style.width = pct + '%';
  const text = document.getElementById('bkRxRemainingText');
  const verfallen = verfallenText(rx);
  if (text && verfallen) text.textContent = `${current} Behandlungen zählen. ${verfallen}`;
  else if (text) {
    text.textContent = remaining > 0
      ? `${current} von ${total} Behandlungen erbracht — noch ${remaining} offen`
      : `${current} von ${total} Behandlungen erbracht — Verordnung aufgebraucht, Folgeverordnung nötig`;
  }
  if (letzterWarnEl) letzterWarnEl.hidden = remaining !== 1;
}

/**
 * Zeichnet ‹ 2/3 › und den Übernehmen-Knopf in die Kopfzeile der Rezeptinfo.
 * Die Pfeile erscheinen nur, wenn es etwas zu blättern gibt — ein Pfeilpaar,
 * das immer ausgegraut ist, ist nur Unruhe.
 */
export function rendereVerordnungsNavigation({ liste = [], aktuelleRxId, aufWechsel, aufUebernehmen }) {
  const wrap = document.getElementById('bkRxNav');
  if (!wrap) return;
  wrap.innerHTML = '';

  const idx = liste.findIndex(r => r.id === aktuelleRxId);
  const knopfStil = 'background:none;border:1px solid var(--border);border-radius:5px;'
    + 'color:var(--text-main);cursor:pointer;font-size:12px;line-height:1;padding:2px 6px;font-family:inherit;';

  if (liste.length > 1 && idx >= 0) {
    const zurueck = document.createElement('button');
    zurueck.type = 'button';
    zurueck.title = 'Vorherige Verordnung';
    zurueck.textContent = '‹';
    zurueck.style.cssText = knopfStil;
    zurueck.disabled = idx <= 0;
    if (zurueck.disabled) zurueck.style.opacity = '0.35';
    zurueck.onclick = () => aufWechsel?.(liste[idx - 1].id);

    const zaehler = document.createElement('span');
    zaehler.textContent = `${idx + 1}/${liste.length}`;
    zaehler.style.cssText = 'font-size:10px;color:var(--text-muted);font-variant-numeric:tabular-nums;min-width:24px;text-align:center;';

    const vor = document.createElement('button');
    vor.type = 'button';
    vor.title = 'Nächste Verordnung';
    vor.textContent = '›';
    vor.style.cssText = knopfStil;
    vor.disabled = idx >= liste.length - 1;
    if (vor.disabled) vor.style.opacity = '0.35';
    vor.onclick = () => aufWechsel?.(liste[idx + 1].id);

    wrap.append(zurueck, zaehler, vor);
  }

  // Übernehmen: die Angaben dieser Verordnung in eine neue Verordnung
  // vorschreiben. Der häufigste Fall in der Praxis — der Arzt schickt eine
  // Folgeverordnung mit denselben Heilmitteln, und bisher tippte man alles ab.
  if (aufUebernehmen) {
    const kopie = document.createElement('button');
    kopie.type = 'button';
    kopie.title = 'Angaben in eine neue Verordnung übernehmen (Folgeverordnung)';
    kopie.innerHTML = '⧉ übernehmen';
    kopie.style.cssText = knopfStil + 'font-size:11px;color:var(--accent,#b1891b);border-color:rgba(177,137,27,0.4);';
    kopie.onclick = () => aufUebernehmen();
    wrap.appendChild(kopie);
  }
}

/**
 * Übernimmt die Angaben einer Verordnung in eine NEUE Verordnung.
 *
 * Der Ablauf in der Praxis: sechs Sitzungen sind verbraucht, es reicht nicht,
 * der Arzt stellt eine Folgeverordnung aus. Auf dem Papier steht fast dasselbe
 * wie vorher — dieselbe Diagnosegruppe, dasselbe Heilmittel, dieselbe
 * Frequenz. Abgetippt wurde das bisher jedes Mal komplett neu.
 *
 * Ausdrücklich NICHT übernommen wird alles, was am neuen Papier neu ist:
 *   – Ausstellungsdatum → heute (openRezeptModal setzt das bereits)
 *   – Unterschrift, Belegnummer, Abrechnungsstand, Zuzahlungsstand
 * Und es wird NICHTS gespeichert: die Maske geht auf, die Mitarbeiterin
 * vergleicht mit dem Papier, korrigiert und drückt selbst auf Speichern.
 *
 * @param {object} rx    Vorlage-Verordnung
 * @param {object} deps  Zugriff auf die Maske aus dashboard.js
 */
export async function uebernimmVerordnung(rx, deps) {
  const { oeffneRezeptMaske, toast } = deps;
  if (!rx) return;

  // Erst die Maske (sie setzt alle Felder zurück und lädt den Patienten),
  // danach die Vorlage darüberschreiben — die Reihenfolge ist entscheidend.
  // `false`: dort steht noch eine andere, ungespeicherte Verordnung — nicht überschreiben (B-16).
  if (await oeffneRezeptMaske(null, rx.patient_id || null) === false) return;

  // Die Feldabbildung selbst steht seit dem 06.09.2026 in
  // module/verordnung-maske.js — dieselbe Abbildung braucht auch die
  // eingebettete Maske auf der Seite „Verordnungen". `alsVorlage: true` heisst:
  // Ausstellungsdatum, Unterschrift und Zuzahlungsbetrag gehören zum NEUEN
  // Papier und kommen nicht mit.
  fuelleMuster13(rx, { alsVorlage: true });

  const alt = rx.ausstellungsdatum
    ? new Date(rx.ausstellungsdatum).toLocaleDateString('de-DE')
    : 'der vorherigen Verordnung';
  toast?.(`Angaben von ${alt} übernommen — bitte mit dem Papier abgleichen und speichern.`, 'info');
}

// ── Offene Einheiten als Serie ─────────────────────────────────────────────

/**
 * Ist der Frequenztext etwas, das die Serienplanung versteht?
 *
 * Podoloji-Denetim (29.09.2026, S1.8-Fund): eine podologische Verordnung
 * trägt typischerweise „1x alle 4–6 Wochen" — Freitext wie „4–6 wöchig",
 * „monatlich" oder „alle 4-6 Wo." fiel bisher kommentarlos durch
 * `frequenzToSeries()` (dashboard.js, versteht nur „täglich" und
 * „alle N(–M) Wochen") auf 7 Tage zurück, macht also aus einer 4–6-wöchigen
 * Verordnung eine wöchentliche Serie — die Praxis bestätigt sechsmal zu viel,
 * ohne es zu merken.
 *
 * Bewusst ohne Abgleich gegen `FREQUENZ_OPTIONS` (dashboard.js): jeder
 * Eintrag dort fällt unter eine der drei Regeln unten, geprüft in
 * termin-aktionen.test.js — „täglich"/„2x täglich" über die erste Regel,
 * „N(–M)x pro Woche" über `sitzungenProWoche()`, der Rest („alle N Wochen",
 * „Flex (1–8 Wochen)") über die Zahl-vor-„Wochen"-Regel.
 */
export function frequenzErkannt(text) {
  const txt = String(text || '').trim();
  if (!txt) return false;
  if (/t[äa]gl/i.test(txt)) return true;
  if (sitzungenProWoche(txt) != null) return true;
  return /\d+\s*(?:[-–—]\s*\d+\s*)?\s*wochen/i.test(txt);
}

// Was ohne erkannte Frequenz vorgeschlagen wird — die häufigste podologische
// Frequenz (Podologie-FAK, siehe frequenz-pruefung.js: DF/NF/QF „4–6-wöchig").
const PODO_FREQUENZ_STANDARD = '1x alle 4 Wochen';

/**
 * Frequenz einer podologischen Verordnung normalisieren, BEVOR sie in die
 * Serienplanung geht (`verteileOffeneSitzungen` unten).
 *
 * Leere oder unverstandene Texte fielen bisher still auf „1x pro Woche" —
 * diese Funktion macht daraus einen lauten Standardwert mit Hinweis statt
 * eines leisen falschen. Reine Rechnung, kein DOM: der Aufrufer entscheidet,
 * was mit `hinweis` geschieht (Toast).
 *
 * @param {?string} rxFrequenz
 * @returns {{frequenz: string, hinweis: ?string}}
 */
export function normalisierePodoFrequenz(rxFrequenz) {
  const txt = String(rxFrequenz || '').trim();
  if (txt && frequenzErkannt(txt)) return { frequenz: txt, hinweis: null };
  const hinweis = txt
    ? `Frequenz der Verordnung nicht erkannt („${txt}") — „${PODO_FREQUENZ_STANDARD}" vorgeschlagen. Bitte prüfen.`
    : `Frequenz der Verordnung nicht erkannt — „${PODO_FREQUENZ_STANDARD}" vorgeschlagen. Bitte prüfen.`;
  return { frequenz: PODO_FREQUENZ_STANDARD, hinweis };
}

/**
 * Vergibt alle noch offenen Einheiten einer Verordnung auf einmal.
 *
 * Bis hierher gab es dafür nur das Ziehen einzelner Einheiten auf den
 * Kalender — bei einer Verordnung über zehn Sitzungen also zehnmal ziehen,
 * jedes Mal mit der Frage, ob der Termin überhaupt frei ist.
 *
 * Neu gebaut wird hier nichts: es ist derselbe Ablauf wie direkt nach dem
 * Rezept-Scan (`openBookingFromRxPreset`) — Terminmaske vorbelegen, dann die
 * Frage nach Vormittag/Nachmittag, dann Vorschläge zum Prüfen, dann anlegen.
 *
 * Der einzige Unterschied zum Scan-Weg ist `anzahl`: es sind die noch OFFENEN
 * Einheiten, nicht die verordneten. Sonst würde eine Verordnung, von der schon
 * die Hälfte vergeben ist, ein zweites Mal komplett verplant.
 *
 * `window._physioFlow` ist die Brücke zum Abschluss: danach hängt
 * `linkBookingsToPrescriptionSessions()` die neuen Termine an genau diese
 * Verordnung — deshalb wandern sie im Panel von „Unvergebene" zu „Termine".
 *
 * Frequenz + Hausbesuch (S1.8, 29.09.2026, podoloji-Denetim): NUR für
 * podologische Verordnungen (`rx.therapie_bereich === 'podo'`) — dieselbe
 * Funktion bedient auch den Physio/Ergo/Logo-Serienknopf (dashboard.js
 * `loadRxSessionsPanel`), und dessen `rx` führt an dieser Stelle weder ein
 * verlässliches `hausbesuch` noch dieselbe Frequenzkultur. Bleibt unverändert.
 */
export async function verteileOffeneSitzungen({
  rx, offen, booking, patientId, schliessePanel, starteSerienplanung, toast,
}) {
  if (!patientId) { toast?.('Kein Patient zur Verordnung gefunden.', 'error'); return; }
  if (!rx?.id) { toast?.('Keine Verordnung ausgewählt.', 'error'); return; }

  let frequenz = rx.frequenz || '';
  let hausbesuch = !!booking?.hausbesuch;
  if (rx.therapie_bereich === 'podo') {
    const norm = normalisierePodoFrequenz(rx.frequenz);
    frequenz = norm.frequenz;
    if (norm.hinweis) toast?.(norm.hinweis, 'warning');
    hausbesuch = hausbesuch || !!rx.hausbesuch;
  }

  const preset = {
    prescription_id: rx.id,
    patient_id: patientId,
    anzahl: offen,
    frequenz,
    heilmittel: rx.heilmittel,
    heilmittel_position: rx.heilmittel_position || null,
    // Die Leistung des laufenden Termins ist die richtige Vorgabe — sie wurde
    // beim ersten Termin dieser Verordnung schon einmal richtig zugeordnet.
    service_id: booking?.service_id || null,
    hausbesuch,
    patient_name: parseNameMitGeburt(booking?.customer_name).name,
  };

  window._physioFlow = preset;
  schliessePanel?.();
  await starteSerienplanung(preset);
}

// ── Frequenz → Serienplanungs-Maske ─────────────────────────────────────────

/**
 * Serientermin-„Wiederholung" + Wochentag-Kästchen aus einer Verordnung
 * vorbelegen. Aus dashboard.js hierher verschoben (S1.8, 29.09.2026,
 * podoloji-Denetim) — dabei behoben:
 *
 * Bei „alle N Wochen" liefert `sitzungenProWoche()` bewusst `null` (die Serie
 * plant über den Wochenabstand, nicht über eine Wochentagzahl) — die alte
 * Fassung liess die Kästchen dann UNANGETASTET. Standen von einer früheren
 * Auswahl noch zwei-drei Tage angehakt, schickte `batch-create`
 * (api-backend/server.js: es iteriert `wdSet` je Intervallschritt) für JEDEN
 * angehakten Tag einen eigenen Termin JE Intervall — aus „1x alle 4 Wochen"
 * wurden bis zu fünf Termine alle vier Wochen statt einem. Jetzt bekommt jede
 * Frequenz ohne Wochentag-Zahl genau EIN angehaktes Kästchen: den Starttag.
 * Vorschlag, kein Zwang — die Haken bleiben bedienbar.
 *
 * @param {{frequenz?: string}} rx
 */
export function uebernimmSerienfrequenzAusRx(rx) {
  if (!rx?.frequenz) return;
  setFreqValue('bkSeriesRecurrence', rx.frequenz);

  const boxen = document.querySelectorAll('#bkSeriesWeekdays input');
  if (!boxen.length) return;

  const startV = document.getElementById('bkStart')?.value;
  const startTag = startV
    ? new Date(startV.substring(0, 10) + 'T12:00:00Z').getUTCDay()
    : new Date().getDay();

  const proWoche = sitzungenProWoche(rx.frequenz);
  const tage = proWoche ? new Set(verteileWochentage(startTag, proWoche)) : new Set([startTag]);
  boxen.forEach(cb => { cb.checked = tage.has(parseInt(cb.value, 10)); });
}

/**
 * Select mit freiem Text füllen (alte Datensätze / OCR-Ausgabe stehen nicht
 * unbedingt in der Optionsliste): normalisieren, passende Option wählen,
 * sonst als provisorische Option anhängen. Mit `uebernimmSerienfrequenzAusRx`
 * aus dashboard.js hierher verschoben.
 *
 * EXPORTIERT: nicht nur hier intern gebraucht — dashboard.js reicht sie auch
 * als `setFrequenz`-Brücke an `verordnung-maske.js` weiter (`setzeMaskeBruecke()`,
 * füllt `#rzFreq` beim „übernehmen"/OCR-Weg der Muster-13-Maske).
 */
export function setFreqValue(id, value) {
  const sel = document.getElementById(id);
  if (!sel) return;
  const v = (value || '').trim();
  if (!v) { sel.value = ''; return; }
  const norm = s => s.toLowerCase().replace(/×/g, 'x').replace(/-/g, '–').replace(/\s+/g, ' ');
  const match = Array.from(sel.options).find(o => o.value && norm(o.value) === norm(v));
  if (match) { sel.value = match.value; return; }
  sel.add(new Option(v, v));
  sel.value = v;
}

// ── Auswahl sichtbar machen ────────────────────────────────────────────────

/**
 * Schreibt Datum und Uhrzeit des gewählten Termins neben „Bearbeiten" und
 * „Löschen". Beide Knöpfe nannten ihr Ziel nicht — bei einem Patienten mit
 * sechs Terminen ist „Löschen" ohne Datum eine Zumutung.
 *
 * @param {object|null} booking  null → Patientenmodus, Knöpfe werden gesperrt
 */
export function setzeTerminAuswahlLabel(booking) {
  const knoepfe = ['bkActionEditBtn', 'bkActionDeleteBtn']
    .map(id => document.getElementById(id)).filter(Boolean);
  const zeile = document.getElementById('bkActionAuswahlZeile');
  if (!knoepfe.length) return;

  if (!booking?.start_time) {
    knoepfe.forEach(b => { b.disabled = true; });
    if (zeile) { zeile.textContent = 'Kein Termin ausgewählt'; zeile.hidden = false; }
    return;
  }

  knoepfe.forEach(b => { b.disabled = false; });
  const s = new Date(booking.start_time);
  const txt = s.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
    + ' · ' + s.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (zeile) {
    zeile.innerHTML = `Ausgewählter Termin: <strong style="color:var(--text-main);">${escapeHtml(txt)}</strong>`;
    zeile.hidden = false;
  }
}
