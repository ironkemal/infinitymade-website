import { anfrage } from './mailversand.js?v=20261221b1';

const MELDUNG = {
  ok: 'Anmeldung erfolgreich',
  anmeldung: 'Anmeldung abgelehnt',
  nicht_erreichbar: 'Testserver nicht erreichbar',
  zertifikat: 'Zertifikat nicht vertrauenswürdig',
};
const API_FEHLER = {
  TEST_INAKTIV: 'Die Testumgebung ist gerade nicht verfügbar.',
  TEST_LAEUFT: 'Ein Test läuft bereits. Bitte warten Sie kurz.',
  TEST_LIMIT: 'Zu viele Tests. Bitte warten Sie eine Minute.',
};
const mounts = new WeakMap();

export async function mountKimBetaEinstellungen(section, { istKutu, istOwner, apiBase, getToken, fetchImpl }) {
  if (!section) return;

  const card = section.querySelector('#kimBeta');
  if (!card) return;
  card.hidden = !istKutu || !istOwner;
  if (card.hidden || mounts.has(card)) return;

  const pruefung = card.querySelector('#kimBetaPruefung');
  const status = card.querySelector('#kimBetaStatus');
  const formular = card.querySelector('#kimBetaForm');
  const fall = card.querySelector('#kimBetaSzenario');
  const knopf = card.querySelector('#kimBetaStart');
  const ergebnisse = card.querySelector('#kimBetaErgebnisse');
  const smtp = card.querySelector('#kimBetaSmtp');
  const pop = card.querySelector('#kimBetaPop');
  const deps = { apiBase, getToken, fetchImpl };

  mounts.set(card, true);
  try {
    const { testAktiv } = await anfrage(deps, 'GET', '/kim-beta');
    if (!testAktiv) {
      status.textContent = 'Der Verbindungstest steht auf freigeschalteten Testboxen zur Verfügung.';
      mounts.delete(card);
      return;
    }
  } catch {
    status.textContent = 'Der lokale Verbindungstest ist gerade nicht verfügbar.';
    mounts.delete(card);
    return;
  }

  status.textContent = 'Der Test prüft die Anmeldung am lokalen Testserver mit Beispieldaten.';
  pruefung.hidden = false;
  knopf.addEventListener('click', async () => {
    knopf.disabled = true;
    fall.disabled = true;
    formular.setAttribute('aria-busy', 'true');
    ergebnisse.hidden = true;
    status.textContent = 'SMTP und POP3 werden geprüft …';
    try {
      const daten = await anfrage(deps, 'POST', '/kim-beta/verbindung', { szenario: fall.value });
      smtp.textContent = MELDUNG[daten.smtp] || 'Unbekannt';
      pop.textContent = MELDUNG[daten.pop3] || 'Unbekannt';
      ergebnisse.hidden = false;
      status.textContent = daten.smtp === 'ok' && daten.pop3 === 'ok'
        ? 'Der lokale Verbindungstest war erfolgreich.'
        : 'Der lokale Test hat einen Verbindungsfehler erkannt.';
    } catch (error) {
      status.textContent = API_FEHLER[error.code] || 'Der lokale Verbindungstest konnte nicht abgeschlossen werden.';
    } finally {
      formular.setAttribute('aria-busy', 'false');
      fall.disabled = false;
      knopf.disabled = false;
    }
  });
}
