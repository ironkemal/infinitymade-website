/**
 * lead-suche.js — Rest der früheren Apify/Google-Maps-Lead-Suche.
 *
 * Die Suche (B2B-Zuweiser-Akquise + Ärzte „In der Nähe finden") ist am
 * 08.12.2026 eingestellt (DSGVO-Audit B-15, guvenlik S-83): Läufe gingen auf
 * das Apify-Konto des Betreibers, ohne Rollenprüfung, und Praxura wäre für die
 * gefundenen Kontakte Verantwortlicher (Art. 14 DSGVO) gewesen. Kein
 * Kundennutzen belegt. Route `/api/apify/search` (Backend und Vercel) ist weg,
 * die Suchleisten in `dashboard.html` ebenso. Das Ärzte-Register
 * (`module/arzt-register.js`) bleibt unverändert.
 *
 * Übrig ist nur der Box-Teil (K4): Die Box hat kein Gmail, Mails gehen per
 * mailto (`module/mail-entwurf.js`). Der KI-Mail-Assistent bleibt.
 * Name und Rückgabe (`loadDoctors`) bleiben, damit `dashboard.js` nicht
 * angefasst werden muss.
 */

export function initLeadSuche(ctx) {
  const { istKutu } = ctx;

  if (istKutu) {
    for (const id of ['b2bFromEmail', 'b2cFromEmail']) {
      const feld = document.getElementById(id);
      if (feld) { feld.hidden = true; if (feld.previousElementSibling) feld.previousElementSibling.hidden = true; }
    }
    const gmailZeile = document.getElementById('cfgGmailBtn')?.closest('.form-group');
    if (gmailZeile) gmailZeile.hidden = true;
  }

  return { loadDoctors: () => {} };
}
