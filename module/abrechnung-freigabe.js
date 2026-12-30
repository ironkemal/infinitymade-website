// Abrechnungs-Hindernisse und ihre bewusste Übersteuerung.
//
// Zwei Dinge liegen hier zusammen, weil sie dieselbe Frage beantworten:
// „darf dieses Rezept in die Kassenabrechnung?" — die Prüfung und der Weg,
// eine Prüfung begründet zu übergehen.
//
// Zum Therapiebericht, weil es der einzige übersteuerbare Punkt ist:
// Das Kreuz auf der Verordnung sagt nur, dass der Verordner einen Bericht
// wollte (HeilM-RL § 16 Abs. 7 — er „kann" anfordern). Podologie §125 Anlage 3 d)
// sagt ausdrücklich: fehlt das Kreuz, ist der Bericht nicht erforderlich, und ein
// falsch gesetztes Kreuz darf im Einvernehmen mit der Ärztin oder dem Arzt ohne
// erneute Unterschrift nachträglich korrigiert werden. In der Praxis bleibt das
// Kreuz sehr oft schlicht stehen. Ein harter Riegel hält deshalb Geld auf, das
// der Praxis zusteht.
//
// ⚠️ Übersteuert wird nur „es wurde kein Bericht geschrieben". Das
// ZHE-Kennzeichen „Therapiebericht angefordert" (Anlage 1 TP5 V21 §5.5.3.3
// S. 70) bleibt unberührt und geht weiter als „1" in die DTA — es trägt das
// Kreuz der Verordnung. Würde es mitgelöscht, widerspräche die Datei dem
// Urbeleg, und die Kasse setzt nach §7.4.3 ab.
//
// ⚠️ Die abrechenbaren Berichtspositionen (Physio X1906, Podologie 78530)
// werden dabei NICHT erzeugt. X1906 setzt eine schriftliche Anforderung voraus,
// die der Abrechnung beizulegen ist — ein Kreuz allein genügt nicht
// (§125 Physio Anlage 2). „Ignorieren" heisst also auch: diese Position wird
// nicht abgerechnet.

// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { alsBerlinDatum } from './berlin-datum.js';
import { regelnDerVerordnung } from './verordnung-gueltigkeit.js?v=20261230pp1';
import { altsystemLetzterTag, ergoSperre, istErgoVerordnung } from './sitzung-abgleich.js?v=20261230pp1';
import { fehlendeAngaben, sperrSatz } from './ergo-gueltigkeit.js?v=20261230pp1';
import { schienenAbrechnungHinweis } from './ergo-schiene.js?v=20261230pp1';

/**
 * Ist für dieses Rezept ein Bericht angefordert, aber keiner geschrieben?
 *
 * ⚠️ Zwilling: `api-backend/billing/api/abrechnung.routes.js:482` und `:585`
 * prüfen dieselbe Bedingung noch einmal. Das ist Absicht — dieses Modul geht in
 * den Browser, die Route in den Container, eine gemeinsame Importkette gibt es
 * nicht (und G8 will keine neue). Wer hier etwas ändert, muss dort mitziehen:
 * käme z. B. ein vierter `bericht_status` dazu, liesse die Oberfläche durch, was
 * der Server abweist — und der Fehler fiele erst bei der DTA-Erzeugung auf.
 */
/**
 * Ist für dieses Rezept ein Bericht angefordert, aber keiner geschrieben?
 *
 * ⚠️ Zwilling: `api-backend/billing/api/abrechnung.routes.js:482` und `:585`
 * prüfen dieselbe Bedingung noch einmal. Das ist Absicht — dieses Modul geht in
 * den Browser, die Route in den Container, eine gemeinsame Importkette gibt es
 * nicht (und G8 will keine neue). Wer hier etwas ändert, muss dort mitziehen:
 * käme z. B. ein vierter `bericht_status` dazu, liesse die Oberfläche durch, was
 * der Server abweist — und der Fehler fiele erst bei der DTA-Erzeugung auf.
 * @param {Record<string, any> | null | undefined} rx
 * @returns {boolean}
 */
export function istBerichtOffen(rx) {
  return !!(rx && rx.bericht_angefordert && rx.bericht_status !== 'erledigt');
}

/**
 * Prüft ein Rezept auf Abrechnungshindernisse.
 *
 * Aus `dashboard.js` hierher gezogen, unverändert in der Logik. `isReportMissing`
 * ist seit der Übersteuerbarkeit ein *Hinweis*, kein Riegel mehr — wer das Feld
 * auswertet, muss es entsprechend behandeln (siehe `istHarterRiegel`).
 * @param {Record<string, any>} rx
 * @param {any} [therapistCertsMap]
 * @returns {{
 *   has14DayGap: boolean,
 *   pauseNurWarnung: boolean,
 *   gapDays: number,
 *   gapDates: string,
 *   missingCert: boolean,
 *   missingCertName: string,
 *   missingCertDate: string,
 *   missingEntlassmanagement: boolean,
 *   isReportMissing: boolean,
 *   ergoSperrText: string,
 *   ergoNichts: boolean,
 *   ergoFehlt: ReturnType<typeof fehlendeAngaben>,
 * }}  ergoSperrText: Ergotherapie, Termine nach einer zu langen Pause oder nach der Entlassfrist; ergoNichts: keiner bleibt übrig
 */
export function checkPrescriptionCompliance(rx, therapistCertsMap) {
  // I-01 (#419, gkv-302): Spiegelt PHYSIO_ENTLASSMERKMAL_UNGEKLAERT aus
  // api-backend/billing/dta/physio-verfahren.js:94. Greift nur bei Physio-GKV
  // (nicht Podologie) und nur wenn `entlassmanagement` explizit `null` ist
  // (nicht `undefined`, damit Altbestand ohne Spalte 0112 unberührt bleibt).
  const istPodo = rx?.therapie_bereich === 'podo' || rx?.therapie_bereich === 'podologie';
  const missingEntlassmanagement = !istPodo
    && Object.hasOwn(rx || {}, 'entlassmanagement')
    && rx.entlassmanagement === null;

  // Ergotherapie: Es verfallen nur die Termine NACH der Pause, der Rest wird abgerechnet (§ 7 Abs. 3a).
  const istErgo = istErgoVerordnung(rx);
  const verfallen = ergoSperre(rx);

  const erbracht = istErgo ? (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done').map((/** @type {any} */ s) => s.done_at) : [];
  const ersterTag = [...erbracht, altsystemLetzterTag(rx) && rx.behandlungsbeginn].filter(Boolean).map((t) => alsBerlinDatum(new Date(t))).filter(Boolean).sort()[0];

  const ergoFehlt = istErgo ? fehlendeAngaben(rx, rx.leads, ersterTag) : [];
  if (istErgo) {
    const schienenSperre = schienenAbrechnungHinweis(rx);
    if (schienenSperre.gesperrt) ergoFehlt.push({ feld: 'schienen', art: 'stop', satz: schienenSperre.grund });
  }

  const issues = {
    ergoFehlt,
    ergoSperrText: verfallen ? sperrSatz(verfallen.sperre) : '',
    ergoNichts: !!verfallen && !verfallen.abrechenbar.length,
    has14DayGap: false,
    pauseNurWarnung: regelnDerVerordnung(rx).pauseNurWarnung,   // Logopädie: Warnung statt Riegel
    gapDays: 0,
    gapDates: '',
    missingCert: false,
    missingCertName: '',
    missingCertDate: '',
    missingEntlassmanagement,
    isReportMissing: istBerichtOffen(rx),
  };

  const doneSessions = /** @type {Array<Record<string, any>>} */ ((rx.prescription_sessions || []))
    .filter(s => s.status === 'done');

  // Check 14-day gap. Ohne gültiges Datum keine Aussage: `new Date(null)` wäre 1970, Ungültiges NaN.
  const datiert = doneSessions.filter(s => s.done_at && alsBerlinDatum(new Date(s.done_at)));
  if (!istErgo && datiert.length > 1) {
    const sorted = datiert.sort((a, b) => new Date(a.done_at).getTime() - new Date(b.done_at).getTime());
    for (let k = 1; k < sorted.length; k++) {
      const prevD = new Date(sorted[k - 1].done_at);
      const currD = new Date(sorted[k].done_at);
      // Kalendertage in Berlin wie im Preflight: 14 Tage und 1 Stunde sind 14 Tage.
      const diffDays = (Date.parse(alsBerlinDatum(currD)) - Date.parse(alsBerlinDatum(prevD))) / 86400000;
      if (diffDays > 14) {
        issues.has14DayGap = true;
        issues.gapDays = diffDays;
        issues.gapDates = `${new Date(sorted[k - 1].done_at).toLocaleDateString('de-DE')} - ${new Date(sorted[k].done_at).toLocaleDateString('de-DE')}`;
        break; // Show first gap
      }
    }
  }

  // Check therapist certificates
  for (const s of doneSessions) {
    const booking = s.bookings || s.booking_id || {};
    const service = booking.services || booking.service_id || booking.service || {};
    const requiredCert = service.required_certificate;
    if (requiredCert) {
      const therapistId = booking.user_id;
      const certSet = therapistCertsMap ? therapistCertsMap.get(therapistId) : null;
      if (!therapistId || !certSet || !certSet.has(requiredCert)) {
        issues.missingCert = true;
        issues.missingCertName = requiredCert;
        issues.missingCertDate = s.done_at ? new Date(s.done_at).toLocaleDateString('de-DE') : '';
        break;
      }
    }
  }

  return issues;
}

/**
 * Die Hindernisse, die NICHT übersteuert werden dürfen.
 *
 * Fehlendes Zertifikat und die 14-Tage-Unterbrechung bleiben harte Riegel: das
 * eine ist eine Frage der Leistungsberechtigung, das andere macht die Verordnung
 * nach HeilM-RL § 16 Abs. 4 ungültig. Beides lässt sich nicht durch eine
 * Begründung heilen. Ausnahme Logopädie: Dort setzt die Kasse wegen einer Pause
 * nichts ab, der Grund gehört nur in die Akte (`bereichsRegeln().pauseNurWarnung`). Ergotherapie: Riegel nur, wenn
 * vor der Pause kein Termin liegt (`ergoNichts`); sonst läuft die Teilabrechnung.
 * @param {Record<string, any> | null | undefined} issues
 * @returns {boolean}
 */
export function istHarterRiegel(issues) {
  return !!(issues && (issues.missingCert || (issues.has14DayGap && !issues.pauseNurWarnung) || issues.missingEntlassmanagement || issues.ergoNichts
    || issues.ergoFehlt?.some((/** @type {any} */ a) => a.art === 'stop')));
}

const esc = (/** @type {any} */ s) => String(s ?? '').replace(/[&<>"]/g, c => /** @type {string} */ (
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || c)
));

/**
 * Fragt die bewusste Übersteuerung ab.
 *
 * @param {Array<{id:string, name:string, status:string}>} betroffene
 * @returns {Promise<{ids:string[], grund:string}|null>} null = abgebrochen
 */
export function frageBerichtFreigabe(betroffene) {
  if (!betroffene || !betroffene.length) return Promise.resolve({ ids: [], grund: '' });

  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,.45);' +
      'display:flex;align-items:center;justify-content:center;padding:16px;';

    const liste = betroffene.map(b =>
      `<li style="margin:2px 0;">${esc(b.name)} <span style="color:var(--text-muted);">(${esc(b.status || 'offen')})</span></li>`
    ).join('');

    overlay.innerHTML = `
      <div role="dialog" aria-modal="true" aria-labelledby="tbFreigabeTitel"
           style="background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);
                  border-radius:12px;max-width:520px;width:100%;max-height:90vh;overflow:auto;padding:20px;">
        <h3 id="tbFreigabeTitel" style="margin:0 0 8px;font-size:17px;">Therapiebericht fehlt</h3>
        <p style="margin:0 0 10px;font-size:14px;line-height:1.5;">
          Bei ${betroffene.length === 1 ? fb('diesem Rezept') : `diesen ${betroffene.length}${fb(' Rezepten')}`}
          hat die Ärztin oder der Arzt einen Therapiebericht angekreuzt, geschrieben wurde keiner.
        </p>
        <ul style="margin:0 0 12px;padding-left:20px;font-size:13px;">${liste}</ul>
        <p style="margin:0 0 12px;font-size:12px;color:var(--text-muted);line-height:1.5;">
          Sie können trotzdem abrechnen. Die Kennzeichnung „Bericht angefordert“ bleibt
          dabei unverändert in der Datei. Eine abrechenbare Berichtsposition
          ${fb('(X1906 / 78530) ')}wird <strong>nicht</strong> erzeugt. Die Entscheidung wird
          mit Ihrem Namen protokolliert.
        </p>
        <label style="display:block;font-size:13px;margin-bottom:6px;">Begründung (optional)</label>
        <input id="tbFreigabeGrund" type="text" maxlength="500"
               placeholder="z. B. Kreuz versehentlich stehen geblieben"
               style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:6px;
                      border:1px solid var(--border);background:var(--bg-card);color:var(--text-main);font-size:13px;" />
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">
          <button id="tbFreigabeAbbruch" type="button"
                  style="padding:8px 14px;border-radius:6px;border:1px solid var(--border);
                         background:var(--bg-card);color:var(--text-main);font-size:13px;cursor:pointer;">Abbrechen</button>
          <button id="tbFreigabeOk" type="button" class="btn-primary"
                  style="padding:8px 14px;font-size:13px;cursor:pointer;">Trotzdem abrechnen</button>
        </div>
      </div>`;

    const schliessen = (/** @type {any} */ wert) => {
      document.removeEventListener('keydown', beiTaste);
      overlay.remove();
      resolve(wert);
    };
    const beiTaste = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Escape') schliessen(null);
      if (e.key === 'Enter' && document.activeElement?.id === 'tbFreigabeGrund') bestaetigen();
    };
    const bestaetigen = () => schliessen({
      ids: betroffene.map(b => b.id),
      grund: ((/** @type {HTMLInputElement | null} */ (overlay.querySelector('#tbFreigabeGrund')))?.value || '').trim(),
    });

    overlay.addEventListener('click', e => { if (e.target === overlay) schliessen(null); });
    overlay.querySelector('#tbFreigabeAbbruch')?.addEventListener('click', () => schliessen(null));
    overlay.querySelector('#tbFreigabeOk')?.addEventListener('click', bestaetigen);
    document.addEventListener('keydown', beiTaste);

    document.body.appendChild(overlay);
    (/** @type {HTMLElement | null} */ (overlay.querySelector('#tbFreigabeGrund')))?.focus();
  });
}
