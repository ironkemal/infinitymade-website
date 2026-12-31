import { mountKimBetaEinstellungen } from './kim-beta-einstellungen.js?v=20261231kim2';

const BEISPIELE = {
  eingang: [
    { partner: 'Hausarztpraxis Beispiel', betreff: 'Rückfrage zum Therapiebericht', zeit: 'Heute, 09:14',
      text: 'Guten Morgen, vielen Dank für die Rückmeldung. Könnten Sie uns nach Ende der Behandlungsserie einen kurzen Abschlussbericht zukommen lassen?' },
    { partner: 'Praxis für Orthopädie Muster', betreff: 'Bestätigung der Rückfrage', zeit: 'Gestern, 14:32',
      text: 'Vielen Dank für Ihre Nachricht. Wir haben die Rückfrage zur Verordnung geprüft und melden uns mit einer Bestätigung.' },
    { partner: 'Beispielpraxis für Ergotherapie', betreff: 'Abstimmung zum Therapieverlauf', zeit: 'Gestern, 10:06',
      text: 'Für die weitere Terminplanung können wir uns gern zum Therapieverlauf abstimmen.' },
  ],
  ausgang: [
    { partner: 'Hausarztpraxis Beispiel', betreff: 'Zwischenstand zur Behandlung', zeit: 'Gestern, 11:20',
      text: 'Guten Tag, die Behandlungsserie ist angelaufen. Nach dem Abschluss reichen wir den Therapiebericht nach.' },
  ],
};
const montiert = new WeakSet();

export function mountKimAnsicht(panel, { istKutu, istOwner, apiBase, getToken, oeffneEinstellungen }) {
  if (!panel) return;
  const einstellung = panel.querySelector('#kimEinstellungen');
  einstellung.hidden = !istOwner;
  void mountKimBetaEinstellungen(panel, { istKutu, istOwner, apiBase, getToken });
  if (montiert.has(panel)) return;
  montiert.add(panel);
  einstellung.addEventListener('click', () => oeffneEinstellungen());

  const ordner = [...panel.querySelectorAll('[data-kim-ordner]')];
  const liste = panel.querySelector('#kimDemoListe');
  const titel = panel.querySelector('#kimDemoBetreff');
  const partner = panel.querySelector('#kimDemoPartner');
  const zeit = panel.querySelector('#kimDemoZeit');
  const inhalt = panel.querySelector('#kimDemoInhalt');

  function zeige(typ, nachricht, aktiv) {
    for (const knopf of liste.children) {
      if (knopf === aktiv) knopf.setAttribute('aria-current', 'true');
      else knopf.removeAttribute('aria-current');
    }
    titel.textContent = nachricht.betreff;
    partner.textContent = (typ === 'eingang' ? 'Von ' : 'An ') + nachricht.partner;
    zeit.textContent = nachricht.zeit;
    inhalt.textContent = nachricht.text;
  }

  function oeffneOrdner(aktiv) {
    const typ = aktiv.dataset.kimOrdner;
    for (const knopf of ordner) knopf.setAttribute('aria-pressed', String(knopf === aktiv));
    const nachrichten = BEISPIELE[typ];
    const knoepfe = nachrichten.map((nachricht) => {
      const knopf = panel.ownerDocument.createElement('button');
      knopf.type = 'button';
      knopf.className = 'kim-nachricht';
      const absender = panel.ownerDocument.createElement('span');
      absender.textContent = nachricht.partner;
      const betreff = panel.ownerDocument.createElement('strong');
      betreff.textContent = nachricht.betreff;
      const datum = panel.ownerDocument.createElement('span');
      datum.className = 'kim-nachricht-zeit';
      datum.textContent = nachricht.zeit;
      knopf.append(absender, betreff, datum);
      knopf.addEventListener('click', () => zeige(typ, nachricht, knopf));
      return knopf;
    });
    liste.replaceChildren(...knoepfe);
    zeige(typ, nachrichten[0], knoepfe[0]);
  }

  for (const knopf of ordner) knopf.addEventListener('click', () => oeffneOrdner(knopf));
  oeffneOrdner(ordner[0]);
}
