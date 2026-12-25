/**
 * Anbindung des Kundenbereichs an diesen Server (nur SaaS/Zentrale, nie Kundenbox): Ops-Client, Mail, Lizenzende.
 * Die Logik selbst steht umziehbar in ../kundenbereich/ (onprem O-291). Erste Verwendung: ../server.js.
 */
import { createSMTPTransport, getMailFrom } from '../lib/mail.js';
import { renderePraxuraMail, baueMailOptionen } from '../lib/mail-vorlage.js';
import { powGeheimnis } from '../lib/anfrage-pow.js';
import { getOpsSupabaseFromEnv, requireCockpitRole } from './cockpit.js';
import { createLizenzLeser } from './cockpit-merkez.js';
import { createKundenRouter } from '../kundenbereich/router.js';
import { createKundenBetreiberRouter } from '../kundenbereich/betreiber.js';

const BASIS = 'https://praxura.de';
const POSTFACH = 'kontakt@praxura.de';

const mailAn = () => Boolean(process.env.SMTP_HOST);
/** Kostenloses Konto: Standard AUS. Erst einschalten, wenn die Punkte in ops/SETUP.md („Kostenloses Konto einschalten“) erledigt sind (legal-de 25.12.2026). */
const kontoAn = () => process.env.KUNDEN_KONTO === 'an';

/** @param {any} m */
async function sende(m) {
  if (!mailAn()) { console.error('[kundenbereich] mail', 'SMTP_FEHLT'); return false; } // sonst fällt der Ausfall niemandem auf
  const { html, text } = renderePraxuraMail({ praxis: 'Praxura', titel: m.titel, anrede: m.anrede, absaetze: m.absaetze, boxZeilen: m.zeilen, aktionen: m.aktion ? [m.aktion] : [], werbefreierFuss: true });
  await createSMTPTransport({ requireTLS: true }).sendMail(baueMailOptionen({ from: getMailFrom(), to: m.an, replyTo: POSTFACH, subject: m.betreff.replace(/[\r\n]+/g, ' '), html, text, autoSubmitted: true }));
  return true;
}

/** Vor dem allgemeinen JSON-Parser einhängen: beide Router lesen den Body selbst. @param {import('express').Express} app */
export function haengeKundenbereichEin(app) {
  app.use('/api/kunden', createKundenRouter({ ops: getOpsSupabaseFromEnv, basisUrl: BASIS, mail: sende, powGeheimnis: () => powGeheimnis(process.env), mailAn, kontoAn, lizenzLesen: createLizenzLeser(), betreiberMail: POSTFACH }));
  app.use('/api/cockpit/kunden', createKundenBetreiberRouter({ ops: getOpsSupabaseFromEnv, basisUrl: BASIS, mail: sende, rolle: (r) => requireCockpitRole(r) }));
}
