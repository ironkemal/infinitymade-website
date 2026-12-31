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
const DEMO_ADRESSBUCH = Object.freeze([
  { name: 'Hausarztpraxis Beispiel', ort: 'Beispielstadt', adresse: 'hausarzt@beispiel.kim.telematik-test' },
  { name: 'Praxis für Orthopädie Muster', ort: 'Musterstadt', adresse: 'orthopaedie@muster.kim.telematik-test' },
  { name: 'Beispielpraxis für Ergotherapie', ort: 'Beispielstadt', adresse: 'ergotherapie@beispiel.kim.telematik-test' },
]);
const DEMO_BERICHT = Object.freeze({
  betreff: 'Therapiebericht · Beispiel',
  zeit: 'Gerade eben · Demo',
  text: 'Der Versand wurde simuliert. Hier können Sie den Beispielbericht erneut öffnen.',
  bericht: true,
});
const DEMO_EMPFANG = Object.freeze({
  partner: 'Hausarztpraxis Beispiel',
  betreff: 'Befund zur Therapie · Beispiel',
  zeit: 'Gerade eben · Demo',
  text: 'Im Anhang finden Sie einen fiktiven Kurzbefund für die Beispielakte DEMO-01.',
  empfangsanlage: true,
});
const montiert = new WeakSet();

function verdrahteDemoEmpfang(panel, { postfach, oeffneEingang, status }) {
  const abrufen = panel.querySelector('#kimDemoAbrufen');
  const oeffnen = panel.querySelector('#kimDemoEmpfangsanlage');
  const anlageDialog = panel.querySelector('#kimEmpfangAnlageDialog');
  const akte = panel.querySelector('#kimAkteDialog');
  const ablegen = panel.querySelector('#kimEmpfangAblegen');

  abrufen.addEventListener('click', () => {
    if (!postfach.includes(DEMO_EMPFANG)) postfach.unshift(DEMO_EMPFANG);
    oeffneEingang();
    status.hidden = false;
    status.textContent = 'Beispielnachricht mit Anlage im Posteingang.';
  });
  oeffnen.addEventListener('click', () => anlageDialog.showModal());
  panel.querySelector('#kimAkteStart').addEventListener('click', () => akte.showModal());
  panel.querySelector('#kimAkteAnlageOeffnen').addEventListener('click', () => {
    akte.close();
    anlageDialog.showModal();
  });
  ablegen.addEventListener('click', () => {
    if (ablegen.disabled) return;
    ablegen.disabled = true;
    ablegen.textContent = 'In Beispielakte abgelegt';
    panel.querySelector('#kimAkteLeer').hidden = true;
    panel.querySelector('#kimAkteAnlage').hidden = false;
    anlageDialog.close();
    akte.showModal();
    status.hidden = false;
    status.textContent = 'Beispielbefund in DEMO-01 abgelegt.';
  });
}



function verdrahteDemoAdressbuch(panel) {
  const adressbuch = panel.querySelector('#kimDemoAdressbuch');
  const suche = panel.querySelector('#kimDemoAdressbuchSuche');
  const treffer = panel.querySelector('#kimDemoAdressbuchTreffer');
  const leer = panel.querySelector('#kimDemoAdressbuchLeer');
  const empfaenger = panel.querySelector('#kimBerichtEmpfaenger');
  const adresse = panel.querySelector('#kimBerichtAdresse');
  let auswahl = DEMO_ADRESSBUCH[0];

  function waehle(eintrag) {
    auswahl = eintrag;
    empfaenger.textContent = eintrag.name;
    adresse.textContent = eintrag.adresse;
  }

  function zeichneTreffer() {
    const term = suche.value.trim().toLocaleLowerCase('de-DE');
    const passend = DEMO_ADRESSBUCH.filter(({ name, ort }) => (name + ' ' + ort).toLocaleLowerCase('de-DE').includes(term));
    treffer.replaceChildren(...passend.map((eintrag) => {
      const knop = panel.ownerDocument.createElement('button');
      knop.type = 'button';
      knop.className = 'btn-secondary';
      knop.textContent = eintrag.name + ' · ' + eintrag.ort;
      knop.addEventListener('click', () => {
        waehle(eintrag);
        suche.value = '';
        zeichneTreffer();
        adressbuch.open = false;
        adressbuch.querySelector('summary').focus();
      });
      return knop;
    }));
    leer.hidden = passend.length > 0;
  }

  suche.addEventListener('input', zeichneTreffer);
  suche.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') event.preventDefault();
  });
  waehle(auswahl);
  zeichneTreffer();
  return () => {
    adressbuch.hidden = true;
    return auswahl;
  };
}

export function mountKimAnsicht(panel, { istKutu, istOwner, apiBase, getToken, oeffneEinstellungen }) {
  if (!panel) return;
  const einstellung = panel.querySelector('#kimEinstellungen');
  const start = panel.querySelector('#kimBerichtStart');
  start.hidden = istKutu;
  panel.querySelector('#kimDemoAbrufen').hidden = istKutu;
  panel.querySelector('#kimAkteStart').hidden = istKutu;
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
  const eingang = [...BEISPIELE.eingang];
  const ausgang = [...BEISPIELE.ausgang];
  const empfangsanlage = panel.querySelector('#kimDemoEmpfangsanlage');
  const anlage = panel.querySelector('#kimDemoAnlage');

  function zeige(typ, nachricht, aktiv) {
    for (const knopf of liste.children) {
      if (knopf === aktiv) knopf.setAttribute('aria-current', 'true');
      else knopf.removeAttribute('aria-current');
    }
    titel.textContent = nachricht.betreff;
    partner.textContent = (typ === 'eingang' ? 'Von ' : 'An ') + nachricht.partner;
    zeit.textContent = nachricht.zeit;
    inhalt.textContent = nachricht.text;
    anlage.hidden = !nachricht.bericht;
    empfangsanlage.hidden = !nachricht.empfangsanlage;
  }

  function oeffneOrdner(aktiv) {
    const typ = aktiv.dataset.kimOrdner;
    for (const knopf of ordner) knopf.setAttribute('aria-pressed', String(knopf === aktiv));
    const nachrichten = typ === 'ausgang' ? ausgang : eingang;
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
  if (istKutu) return;

  const dialog = panel.querySelector('#kimBerichtDialog');
  const status = panel.querySelector('#kimBerichtStatus');
  verdrahteDemoEmpfang(panel, { postfach: eingang, oeffneEingang: () => oeffneOrdner(ordner[0]), status });
  const simulieren = panel.querySelector('#kimBerichtSimulieren');
  const uebernehmeEmpfaenger = verdrahteDemoAdressbuch(panel);
  panel.querySelector('#kimBerichtBetreff').textContent = DEMO_BERICHT.betreff;
  start.addEventListener('click', () => dialog.showModal());
  anlage.addEventListener('click', () => dialog.showModal());
  simulieren.addEventListener('click', () => {
    if (simulieren.disabled) return;
    const empfaenger = uebernehmeEmpfaenger();
    ausgang.unshift({ ...DEMO_BERICHT, partner: empfaenger.name });
    simulieren.disabled = true;
    simulieren.textContent = 'Bereits simuliert';
    dialog.close();
    oeffneOrdner(panel.querySelector('[data-kim-ordner="ausgang"]'));
    status.hidden = false;
    status.textContent = 'Versand simuliert. Der Beispielbericht steht unter „Gesendet“.';
  });
}
