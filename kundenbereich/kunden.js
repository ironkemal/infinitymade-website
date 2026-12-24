/**
 * Kundenbereich-Oberfläche (praxura.de/kundenbereich). Spricht nur mit /kunden-api (Rewrite → api-backend/kundenbereich/).
 * Kein innerHTML: alle Texte gehen als Text in die Seite. Sprache nur Deutsch.
 */
const API = '/kunden-api';
const $ = (id) => document.getElementById(id);

/** Element bauen: h('p.klasse', { attr }, ...kinder) */
function h(tag, attr = {}, ...kinder) {
  const [name, ...klassen] = tag.split('.');
  const el = document.createElement(name);
  if (klassen.length) el.className = klassen.join(' ');
  for (const [k, v] of Object.entries(attr)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kinder.flat(Infinity).filter((k) => k != null && k !== false));
  return el;
}

const FEHLER = {
  ANMELDUNG_FEHLGESCHLAGEN: 'E-Mail-Adresse oder Passwort stimmt nicht. Nach mehreren Versuchen ist die Anmeldung 15 Minuten gesperrt.',
  LINK_UNGUELTIG: 'Dieser Link ist abgelaufen oder wurde schon benutzt. Haben Sie schon ein Passwort festgelegt, melden Sie sich einfach an. Sonst fordern Sie einen neuen Link an.',
  PASSWORT_ZU_KURZ: 'Das Passwort braucht 12 bis 128 Zeichen.',
  PASSWORT_FALSCH: 'Das bisherige Passwort stimmt nicht.',
  PATIENTENDATEN: 'Ihr Text enthält offenbar Patientendaten (z. B. Versichertennummer oder Geburtsdatum). Bitte entfernen Sie diese. Es wurde nichts gesendet.',
  FRIST_ABGELAUFEN: 'Die 60-Tage-Frist ist abgelaufen. Bitte wählen Sie eine andere Art der Kündigung.',
  WUNSCHTERMIN_FEHLT: 'Bitte geben Sie den gewünschten Termin an.',
  WUNSCHTERMIN_ZU_FRUEH: 'Der gewünschte Termin liegt vor dem nächstmöglichen Vertragsende.',
  BEREITS_EINGEGANGEN: 'Diese Kündigung ist bereits bei uns eingegangen. Sie müssen nichts weiter tun.',
  ZU_VIELE_ANFRAGEN: 'Sie haben gerade viele Anfragen gesendet. Bitte versuchen Sie es in einer Stunde erneut.',
  DATEI_NICHT_ABRUFBAR: 'Die Datei lässt sich gerade nicht laden. Bitte versuchen Sie es später erneut.',
  EINGABE_UNGUELTIG: 'Bitte füllen Sie alle Felder aus und prüfen Sie die Länge der Texte.',
  FELD_UNGUELTIG: 'Bitte füllen Sie alle Felder aus.',
};
const fehlertext = (e) => FEHLER[e?.code] || 'Das hat nicht geklappt. Bitte versuchen Sie es erneut oder schreiben Sie an kontakt@praxura.de.';

async function api(weg, { method = 'GET', body } = {}) {
  const r = await fetch(API + weg, { method, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Praxura-Kunden': '1' }) }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) {
    if (r.status === 401 && weg !== '/login') { zeigeLogin('Ihre Sitzung ist beendet. Bitte melden Sie sich erneut an.'); throw Object.assign(new Error('401'), { code: 'NICHT_ANGEMELDET', still: true }); }
    throw Object.assign(new Error('api'), { code: d?.error });
  }
  return d;
}

const datum = (iso) => (iso ? new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso)) : '—');
const zeit = (iso) => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const euro = (cent) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cent / 100);
let meldeUhr;
function melde(text) { const m = $('meldung'); m.textContent = text; m.hidden = false; clearTimeout(meldeUhr); meldeUhr = setTimeout(() => { m.hidden = true; }, 6000); }
function zeige(...kinder) { $('inhalt').replaceChildren(...kinder.filter(Boolean)); window.scrollTo(0, 0); }
const karte = (titel, ...k) => h('section.kb-karte', {}, titel && h('h2', {}, titel), ...k);
const liste = (paare) => h('dl', {}, paare.filter(([, v]) => v).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])); // Unbekanntes weglassen: ein „—“ sieht nach Fehler aus

/** Offensichtliche Patientendaten schon im Browser abfangen (Server prüft erneut, api-backend/lib/support-phi-sperre.js). */
const PATIENT = [/(^|[^A-Za-z0-9])[A-Za-z][0-9]{9}(?![0-9])/, /(geb\.?|geboren|geburtsdatum|geburtstag|\*)\s*(am|:|vom)?\s*(\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{2,4}|\d{4}-\d{2}-\d{2})/i];
const pruefeText = (...t) => { if (PATIENT.some((r) => r.test(t.join('\n')))) throw Object.assign(new Error('phi'), { code: 'PATIENTENDATEN' }); };

/** Formular mit Fehlerzeile und gesperrtem Knopf während des Sendens. */
function formular(knopf, felder, senden, nebenbei) {
  const fehler = h('p.kb-fehler', { role: 'alert', hidden: true });
  const btn = h('button.kb-btn', { type: 'submit' }, knopf);
  return h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); fehler.hidden = true; btn.disabled = true;
    try { await senden(Object.fromEntries(new FormData(e.target))); } catch (x) { if (!x.still) { fehler.textContent = x.text || fehlertext(x); fehler.hidden = false; } } finally { btn.disabled = false; }
  } }, felder, fehler, h('div.kb-zeile', {}, btn, nebenbei));
}
let nr = 0;
function feld(name, titel, attr = {}, tag = 'input', kinder = []) { const id = `f${++nr}`; const e = h(tag, { id, name, ...attr }, kinder); if (tag === 'textarea' && attr.value) e.value = attr.value; return [h('label', { for: id }, titel), e]; }
const passwortNeu = (name = 'neu', titel = 'Neues Passwort (mindestens 12 Zeichen)') => feld(name, titel, { type: 'password', autocomplete: 'new-password', required: true, maxlength: 128 });
const passwortZeigen = () => h('label.kb-wahl', {}, h('input', { type: 'checkbox', onchange: (e) => { for (const f of e.target.closest('form').querySelectorAll('[autocomplete="new-password"]')) f.type = e.target.checked ? 'text' : 'password'; } }), h('span', {}, 'Passwort anzeigen'));
const gleich = (a, b) => { if (a !== b) throw Object.assign(new Error('x'), { text: 'Die beiden Passwörter sind nicht gleich.' }); };

// ── Ohne Anmeldung ─────────────────────────────────────────────────────────
function rahmenAus() { $('nav').hidden = true; $('abmelden').hidden = true; }
function zeigeLogin(hinweis) {
  rahmenAus();
  zeige(h('div.kb-schmal', {}, h('h1', {}, 'Anmelden'), hinweis && h('p.kb-hinweis', { role: 'status' }, hinweis),
    karte(null, formular('Anmelden', [feld('email', 'E-Mail-Adresse', { type: 'email', autocomplete: 'username', required: true }), feld('passwort', 'Passwort', { type: 'password', autocomplete: 'current-password', required: true })],
      async (d) => { await api('/login', { method: 'POST', body: d }); await start(); },
      h('button.kb-link', { type: 'button', onclick: zeigeVergessen }, 'Passwort vergessen'))),
    h('p.kb-leise', {}, 'Hier geht es um Vertrag, Rechnungen und Support. Noch kein Zugang? Schreiben Sie an ', h('a', { href: 'mailto:kontakt@praxura.de' }, 'kontakt@praxura.de'), '.'),
    h('p.kb-leise', {}, 'Ihre Praxissoftware öffnen Sie über die Adresse Ihrer Praxis oder unter ', h('a', { href: 'https://app.praxura.de' }, 'app.praxura.de'), '. Nur ansehen? ', h('a', { href: '/demo-dashboard.html#tour' }, 'Zur Demo'), '.')));
}
function zeigeVergessen() {
  zeige(h('div.kb-schmal', {}, h('h1', {}, 'Passwort vergessen'), karte(null, formular('Link senden', feld('email', 'E-Mail-Adresse', { type: 'email', autocomplete: 'username', required: true }),
    async (d) => {
      const { mailAus } = await api('/passwort-vergessen', { method: 'POST', body: d });
      zeigeLogin(mailAus ? 'Den Link für ein neues Passwort können wir gerade nicht automatisch senden. Bitte schreiben Sie uns von Ihrer hinterlegten E-Mail-Adresse an kontakt@praxura.de. Den Link senden wir nur an diese Adresse.'
        : 'Wenn es zu dieser Adresse einen Zugang gibt, haben wir Ihnen einen Link geschickt. Er gilt 60 Minuten. Nichts angekommen? Bitte auch im Spam-Ordner nachsehen.');
    },
    h('button.kb-link', { type: 'button', onclick: () => zeigeLogin() }, 'Zurück')))));
}
function zeigeSetzen(token) {
  rahmenAus();
  zeige(h('div.kb-schmal', {}, h('h1', {}, 'Passwort festlegen'), karte(null, formular('Passwort speichern', [passwortNeu(), passwortZeigen(), passwortNeu('nochmal', 'Passwort wiederholen')],
    async (d) => {
      gleich(d.neu, d.nochmal);
      try { await api('/passwort-setzen', { method: 'POST', body: { token, passwort: d.neu } }); } catch (e) { if (e.code === 'LINK_UNGUELTIG') return zeigeLinkTot(); throw e; }
      zeigeLogin('Ihr Passwort ist gespeichert. Melden Sie sich jetzt mit der E-Mail-Adresse an, an die Ihr Link ging.');
    }))));
}
/** Alter oder benutzter Link: nicht noch einmal tippen lassen, sondern den Weg weiter zeigen. */
function zeigeLinkTot() {
  zeige(h('div.kb-schmal', {}, h('h1', {}, 'Dieser Link gilt nicht mehr'), karte(null,
    h('p', { role: 'alert' }, 'Er ist abgelaufen oder wurde schon benutzt. Haben Sie Ihr Passwort bereits festgelegt, melden Sie sich einfach an. Sonst fordern Sie einen neuen Link an.'),
    h('div.kb-zeile', {}, h('button.kb-btn', { type: 'button', onclick: zeigeVergessen }, 'Neuen Link anfordern'), h('button.kb-btn.kb-btn--still', { type: 'button', onclick: () => zeigeLogin() }, 'Anmelden')))));
}

// ── Bereiche ───────────────────────────────────────────────────────────────
let ich;
const BEREICHE = { uebersicht: ['Übersicht', uebersicht], rechnungen: ['Rechnungen', rechnungen], dokumente: ['Dokumente', dokumente], support: ['Support', support], vertrag: ['Vertrag', vertrag], konto: ['Konto', konto] };
async function oeffne(name) {
  for (const b of $('nav').children) b.toggleAttribute('aria-current', b.dataset.b === name);
  zeige(h('p.kb-leise', {}, 'Wird geladen …'));
  try { await BEREICHE[name][1](); $('inhalt').focus({ preventScroll: true }); } catch (e) { if (!e.still) zeige(h('p.kb-fehler', { role: 'alert' }, fehlertext(e)), h('button.kb-btn', { type: 'button', onclick: () => oeffne(name) }, 'Erneut versuchen')); }
}
async function start() {
  ich = await api('/ich');
  $('nav').replaceChildren(...Object.entries(BEREICHE).map(([k, [titel]]) => h('button', { type: 'button', 'data-b': k, onclick: () => oeffne(k) }, titel)));
  $('nav').hidden = false; $('abmelden').hidden = false;
  await oeffne('uebersicht');
}
const paket = () => (ich.vertrag.paket ? ich.vertrag.paket.charAt(0).toUpperCase() + ich.vertrag.paket.slice(1) : null);
const lizenz = () => (ich.vertrag.lizenzBis ? datum(ich.vertrag.lizenzBis) : ich.vertrag.lizenzAbrufbar ? null : 'gerade nicht abrufbar');

async function uebersicht() {
  const { rechnungen: r } = await api('/rechnungen');
  const offen = r.filter((x) => x.status === 'offen');
  zeige(h('h1', {}, `Guten Tag, ${ich.person.name}`),
    ich.kuendigung && h('p.kb-hinweis', {}, `Ihre Kündigung ist am ${zeit(ich.kuendigung.eingegangenAm)} Uhr eingegangen.${ich.kuendigung.ende ? ` Vertragsende nach unserer Berechnung: ${datum(ich.kuendigung.ende)}.` : ''}`),
    h('div.kb-raster', {},
      karte('Ihr Vertrag', liste([['Praxis', ich.praxis.name], ['Paket', paket()], ['Lizenz gültig bis', lizenz()]]), h('button.kb-link', { type: 'button', onclick: () => oeffne('vertrag') }, 'Vertrag ansehen')),
      karte('Rechnungen', h('p', {}, offen.length ? `${offen.length} offen, zusammen ${euro(offen.reduce((s, x) => s + x.betrag_cent, 0))}` : r.length ? 'Alles bezahlt.' : 'Noch keine Rechnungen.'), h('button.kb-link', { type: 'button', onclick: () => oeffne('rechnungen') }, 'Rechnungen ansehen')),
      karte('Hilfe', h('p', {}, 'Fragen zu Technik, Vertrag oder Rechnung beantworten wir hier.'), h('button.kb-link', { type: 'button', onclick: () => oeffne('support') }, 'Anfrage stellen'))));
}

async function lade(weg, name, btn) {
  btn.disabled = true;
  try {
    const r = await fetch(API + weg, { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) { if (r.status === 401) return zeigeLogin('Ihre Sitzung ist beendet. Bitte melden Sie sich erneut an.'); throw Object.assign(new Error('x'), { code: 'DATEI_NICHT_ABRUFBAR' }); }
    const url = URL.createObjectURL(await r.blob());
    h('a', { href: url, download: `${name.replace(/[^\p{L}\p{N}._-]+/gu, '-')}.pdf` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (e) { melde(fehlertext(e)); } finally { btn.disabled = false; }
}
const ladeKnopf = (weg, name) => h('button.kb-btn.kb-btn--still', { type: 'button', 'aria-label': `${name} als PDF laden`, onclick: (e) => lade(weg, name, e.currentTarget) }, 'PDF laden');

async function rechnungen() {
  const { rechnungen: r } = await api('/rechnungen');
  const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
  const faellig = (x) => (!x.faellig_am ? ['Offen', ''] : x.faellig_am < heute ? [`Überfällig seit ${datum(x.faellig_am)}`, '.kb-status--offen'] : [`Offen, fällig am ${datum(x.faellig_am)}`, '']);
  const nummer = (x) => (x.art === 'storno' ? `Stornorechnung ${x.rechnungs_nr}${r.some((a) => a.id === x.storno_zu) ? ` zu Rechnung ${r.find((a) => a.id === x.storno_zu).rechnungs_nr}` : ''}` : `Nr. ${x.rechnungs_nr}`);
  const status = (x) => (x.art === 'storno' ? ['', ''] : x.status === 'bezahlt' ? [`Bezahlt am ${datum(x.bezahlt_am)}`, '.kb-status--gut'] : x.status === 'storniert' ? ['Storniert', ''] : faellig(x));
  const spaet = r.some((x) => x.art === 'rechnung' && x.status === 'offen' && x.faellig_am && x.faellig_am < heute);
  zeige(h('h1', {}, 'Rechnungen'), spaet && h('p.kb-leise', {}, 'Schon bezahlt? Dann ist Ihre Zahlung bei uns nur noch nicht eingetragen, und Sie müssen nichts tun.'), karte(null, r.length ? h('ul.kb-liste', {}, r.map((x) => { const [s, k] = status(x); return h('li', {}, h('span.kb-haupt', {}, `${nummer(x)} · ${euro(x.art === 'storno' ? -x.betrag_cent : x.betrag_cent)}`, h('small', {}, `${datum(x.rechnungsdatum)}${x.zeitraum ? ` · ${x.zeitraum}` : ''}`)), s && h(`span.kb-status${k}`, {}, s), ladeKnopf(`/rechnungen/${x.id}/pdf`, `Rechnung-${x.rechnungs_nr}`)); })) : h('p', {}, 'Noch keine Rechnungen. Neue Rechnungen erscheinen hier automatisch.')));
}
async function dokumente() {
  const { dokumente: d } = await api('/dokumente');
  const art = { avv: 'Auftragsverarbeitung (AVV)', vertrag: 'Vertrag', sonstiges: 'Dokument' };
  zeige(h('h1', {}, 'Dokumente'), karte(null, d.length ? h('ul.kb-liste', {}, d.map((x) => h('li', {}, h('span.kb-haupt', {}, x.titel, h('small', {}, `${art[x.art]} · ${datum(x.created_at)}`)), ladeKnopf(`/dokumente/${x.id}/pdf`, x.titel)))) : h('p', {}, 'Noch keine Dokumente hinterlegt.')));
}

const TSTATUS = { neu: 'Eingegangen', in_arbeit: 'In Bearbeitung', wartet: 'Wartet auf Ihre Antwort', geloest: 'Gelöst' };
const KEINE_PATIENTEN = 'Bitte keine Patientendaten eingeben, auch keine Namen. Geht es um einen bestimmten Fall, beschreiben Sie nur, was auf dem Bildschirm passiert.';
async function support() {
  const { tickets } = await api('/tickets');
  zeige(h('h1', {}, 'Support'),
    karte('Neue Anfrage', h('p.kb-hinweis', {}, KEINE_PATIENTEN), formular('Anfrage senden', [
      feld('art', 'Worum geht es?', {}, 'select', [['support', 'Hilfe zur Software'], ['abrechnung', 'Rechnung und Vertrag'], ['sonstiges', 'Etwas anderes']].map(([v, t]) => h('option', { value: v }, t))),
      feld('betreff', 'Betreff', { required: true, maxlength: 200 }), feld('nachricht', 'Ihre Nachricht', { required: true, maxlength: 5000 }, 'textarea')],
    async (d) => { pruefeText(d.betreff, d.nachricht); const t = await api('/tickets', { method: 'POST', body: d }); melde(`Ihre Anfrage #${t.nummer} ist eingegangen.`); await ticket(t.id); })),
    karte('Ihre Anfragen', tickets.length ? h('ul.kb-liste', {}, tickets.map((t) => h('li', {}, h('span.kb-haupt', {}, t.subject, h('small', {}, `#${t.ticket_no} · ${datum(t.created_at)}`)), h('span.kb-status', {}, TSTATUS[t.status] || t.status), h('button.kb-btn.kb-btn--still', { type: 'button', 'aria-label': `Anfrage ${t.ticket_no} öffnen`, onclick: () => ticket(t.id).catch((e) => melde(fehlertext(e))) }, 'Öffnen')))) : h('p', {}, 'Sie haben noch keine Anfrage gestellt.')));
}
async function ticket(id) {
  const { ticket: t, nachrichten } = await api(`/tickets/${id}`);
  zeige(h('button.kb-link', { type: 'button', onclick: () => oeffne('support') }, '← Alle Anfragen'), h('h1', {}, t.subject), h('p.kb-leise', {}, `#${t.ticket_no} · ${TSTATUS[t.status] || t.status}`),
    karte(null, nachrichten.map((m) => h('div.kb-nachricht', {}, h('strong', {}, m.sender_type === 'praxis' ? m.sender_name || 'Sie' : 'Praxura-Team'), ' ', h('small.kb-leise', {}, zeit(m.created_at)), h('p', {}, m.body)))),
    karte('Antworten', h('p.kb-hinweis', {}, KEINE_PATIENTEN), formular('Nachricht senden', feld('nachricht', 'Ihre Nachricht', { required: true, maxlength: 5000 }, 'textarea'), async (d) => { pruefeText(d.nachricht); await api(`/tickets/${id}/nachrichten`, { method: 'POST', body: d }); melde('Nachricht gesendet.'); await ticket(id); })));
}

async function vertrag() {
  const v = ich.vertrag;
  zeige(h('h1', {}, 'Vertrag'), karte('Vertragsdaten', liste([['Praxis', ich.praxis.name], ['Paket', paket()], ['Behandelnde', v.behandler], ['Zahlweise', { monthly: 'monatlich', annual: 'jährlich' }[v.zahlweise]], ['Übergabe am', v.uebergabeAm && datum(v.uebergabeAm)], ['Lizenz gültig bis', lizenz()], ['AVV unterzeichnet am', v.avvUnterzeichnetAm && datum(v.avvUnterzeichnetAm)]])),
    ich.sepa && karte('SEPA-Lastschrift', liste([['Mandatsreferenz', ich.sepa.referenz], ['Unterzeichnet am', ich.sepa.unterzeichnetAm && datum(ich.sepa.unterzeichnetAm)], ['Konto', ich.sepa.ibanEnde && `endet auf ${ich.sepa.ibanEnde}`]])),
    ich.kuendigung ? karte('Kündigung', liste([['Eingegangen am', `${zeit(ich.kuendigung.eingegangenAm)} Uhr`], ['Art', ich.kuendigung.art], ['Vertragsende', ich.kuendigung.ende ? datum(ich.kuendigung.ende) : 'teilen wir Ihnen per E-Mail mit']]))
      : karte('Vertrag kündigen', h('p', {}, 'Sie können hier oder per E-Mail an kontakt@praxura.de kündigen.'), h('div.kb-zeile', {}, h('button.kb-btn.kb-btn--still', { type: 'button', onclick: kuendigen }, 'Vertrag kündigen'))));
}
function kuendigen() {
  const v = ich.vertrag;
  const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
  const arten = [['ordentlich', `Ordentlich, zum nächstmöglichen Zeitpunkt${v.naechstesEnde ? ` (nach unserer Berechnung ${datum(v.naechstesEnde)})` : ''}`], ['ordentlich_spaeter', 'Ordentlich, zu einem späteren Termin'],
    ...(!v.geldZurueckBis || v.geldZurueckBis >= heute ? [['geld_zurueck', `60 Tage Geld zurück (${v.geldZurueckBis ? `möglich bis ${datum(v.geldZurueckBis)}; ` : ''}der Vertrag endet mit Zugang)`]] : []),
    ['umsatzsteuer', 'Wegen Wegfalls der Kleinunternehmerregelung (AGB § 5 Abs. 5)'], ['ausserordentlich', 'Außerordentlich aus wichtigem Grund']];
  const termin = h('div', { hidden: true }, feld('wunschtermin', 'Gewünschter Termin', { type: 'date', min: v.naechstesEnde }));
  zeige(h('h1', {}, 'Vertrag kündigen'), karte(null, h('p', {}, `Sie kündigen im Namen von ${ich.praxis.name} den Vertrag über Praxura.`),
    formular('Jetzt kündigen', [h('fieldset', { onchange: (e) => { if (e.target.name === 'art') termin.hidden = e.target.value !== 'ordentlich_spaeter'; } }, h('legend', {}, 'Art der Kündigung'), arten.map(([w, t], i) => h('label.kb-wahl', {}, h('input', { type: 'radio', name: 'art', value: w, checked: i === 0 }), h('span', {}, t)))), termin,
      feld('grund', 'Grund (freiwillig, bitte keine Patientendaten)', { maxlength: 2000 }, 'textarea'),
      !v.naechstesEnde && h('p.kb-leise', {}, 'Das Vertragsende teilen wir Ihnen per E-Mail mit. Ihre Kündigung ist davon unabhängig eingegangen.'),
      h('p', {}, 'Ihre Daten bleiben auf Ihrem Server. Nach Vertragsende können Sie sie im Lesemodus einsehen und exportieren.'), h('p', {}, 'Sie können auch per E-Mail an kontakt@praxura.de kündigen.')].filter(Boolean),
    async (d) => {
      pruefeText(d.grund);
      const r = await api('/kuendigung', { method: 'POST', body: { art: d.art, grund: d.grund, wunschtermin: d.art === 'ordentlich_spaeter' ? d.wunschtermin : null } });
      ich.kuendigung = { art: r.art, eingegangenAm: r.eingegangenAm, ende: r.ende };
      zeige(h('h1', {}, 'Kündigung eingegangen'), karte(null, h('p', {}, `Ihre Kündigung ist am ${zeit(r.eingegangenAm)} Uhr eingegangen.`), liste([['Praxis', ich.praxis.name], ['Art', r.art], ['Vertragsende', r.ende ? datum(r.ende) : 'teilen wir Ihnen per E-Mail mit']]),
        h('p', {}, r.bestaetigungGesendet ? `Eine Bestätigung haben wir an ${r.email} gesendet.` : 'Die Bestätigung per E-Mail senden wir Ihnen nach. Ihre Kündigung ist trotzdem wirksam eingegangen.'), h('div.kb-zeile', {}, h('button.kb-btn', { type: 'button', onclick: () => window.print() }, 'Als PDF speichern'))));
    }, h('button.kb-link', { type: 'button', onclick: () => oeffne('vertrag') }, 'Abbrechen'))));
}

async function konto() {
  const p = ich.praxis;
  zeige(h('h1', {}, 'Konto'),
    karte('Kontaktdaten der Praxis', formular('Kontaktdaten speichern', [feld('kontaktName', 'Ansprechperson', { value: p.kontaktName, autocomplete: 'name', maxlength: 120 }), feld('telefon', 'Telefon', { type: 'tel', value: p.telefon, autocomplete: 'tel', maxlength: 40 }), feld('strasse', 'Straße und Hausnummer', { value: p.strasse, autocomplete: 'street-address', maxlength: 160 }), feld('plz', 'PLZ', { value: p.plz, autocomplete: 'postal-code', maxlength: 10, inputmode: 'numeric' }), feld('ort', 'Ort', { value: p.ort, autocomplete: 'address-level2', maxlength: 120 })],
      async (d) => { const neu = Object.fromEntries(Object.entries(d).filter(([k, w]) => w.trim() !== (p[k] || ''))); if (!Object.keys(neu).length) return melde('Es hat sich nichts geändert.'); await api('/kontakt', { method: 'PATCH', body: neu }); Object.assign(p, neu); melde('Kontaktdaten gespeichert.'); })),
    karte('Passwort ändern', h('p.kb-leise', {}, `Angemeldet als ${ich.person.email}. Zum Ändern der E-Mail-Adresse schreiben Sie uns bitte über Support.`), formular('Passwort ändern', [feld('alt', 'Bisheriges Passwort', { type: 'password', autocomplete: 'current-password', required: true }), passwortNeu(), passwortZeigen(), passwortNeu('nochmal', 'Neues Passwort wiederholen')],
      async (d) => { gleich(d.neu, d.nochmal); await api('/passwort-aendern', { method: 'POST', body: { alt: d.alt, neu: d.neu } }); zeigeLogin('Ihr Passwort ist geändert. Bitte melden Sie sich neu an.'); })));
}

$('abmelden').addEventListener('click', async () => { try { await api('/logout', { method: 'POST' }); zeigeLogin('Sie sind abgemeldet.'); } catch (e) { melde(fehlertext(e)); } });

// Einmal-Link: Token sofort aus Adresszeile und Verlauf nehmen (steht hinter #, erreicht also keinen Server).
function nimmLink() {
  const token = new URLSearchParams(location.hash.slice(1)).get('token');
  if (!token) return false;
  history.replaceState(null, '', location.pathname);
  zeigeSetzen(token);
  return true;
}
window.addEventListener('hashchange', nimmLink); // Link angeklickt, während die Seite schon offen ist
if (!nimmLink()) {
  fetch(`${API}/ich`, { credentials: 'same-origin', cache: 'no-store' })
    .then((r) => (r.ok ? start() : r.status === 401 ? zeigeLogin() : Promise.reject(new Error('x'))))
    .catch((e) => { if (!e.still) zeigeLogin('Der Kundenbereich ist gerade nicht erreichbar. Bitte versuchen Sie es später erneut oder schreiben Sie an kontakt@praxura.de.'); });
}
