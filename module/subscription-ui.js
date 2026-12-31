/**
 * subscription-ui.js — die zwei Abo-Buttons in den Einstellungen.
 *
 * Auf der Box (IST_KUTU) gibt es kein Stripe-Abo: die On-Prem-Lizenz läuft
 * über einen Vertrag, nicht über Checkout, und `onboarding.html`/Stripe sind
 * bewusst nicht im Kundenpaket (`onprem/frontend.Dockerfile`). Ein Klick auf
 * „Upgrade" landete deshalb auf einer Seite, die es in der Box nicht gibt —
 * gemeldet 14.09.2026, `onprem/REGISTER.md` O-106. Verweis auf `app.praxura.de`
 * wäre keine Verbesserung: ein bestehender Kunde bekäme den SaaS-Neuanlage-Flow
 * gezeigt, und die Box hätte wieder eine fest codierte Zentraladresse (O-19
 * verbietet das ausserhalb weniger geprüfter Ausnahmen). Lösung: Buttons weg,
 * Kontakthinweis statt.
 */
// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { oeffnePlanAnfrageDialog } from './plan-anfrage.js?v=20261231ak2';
/**
 * Seit 08.12.2026 (Melih, Plan „Pläne extern“ A-1): „Upgrade" startet keinen Stripe-Checkout
 * mehr. Pläne schaltet Praxura frei; der Knopf öffnet „Plan erweitern anfragen"
 * (module/plan-anfrage.js) — im SaaS und in der Box (dort über das signierte Support-Relay).
 * @param {object} params
 * @param {boolean} params.istKutu
 * @param {EventListener} params.portalRedirect
 * @param {() => void} [params.anfrageOeffnen]  Ersatz für Tests
 */
export function wireAboButtons({ istKutu, portalRedirect, anfrageOeffnen = () => { oeffnePlanAnfrageDialog({ istKutu }); } }) {
  const up = document.getElementById('subUpgradeBtn');
  if (istKutu) {
    document.getElementById('subPortalBtn')?.remove();
    // Box: Paket, Status und Paketinhalt kommen aus dem Cloud-Plan und widersprachen dem Lizenzblock
    // darüber (Boxtest 09.12.2026). Maßgeblich ist dort nur „Lizenz“ (module/paket-abo.js).
    for (const id of ['setPlanValue', 'setStatusValue']) document.getElementById(id)?.closest('.settings-info-row')?.remove();
    document.getElementById('accPlanBadge')?.remove();
    document.getElementById('settingsPaketSection')?.remove();
    if (up) up.insertAdjacentHTML('afterend', '<span style="font-size:13px;color:var(--text-muted)">Lizenz &amp; Vertrag: läuft direkt über Praxura · kontakt@praxura.de</span>');
  } else {
    document.getElementById('subPortalBtn')?.addEventListener('click', portalRedirect);
  }
  up?.addEventListener('click', () => anfrageOeffnen());
}
