/* Formular-Eingang fürs Cockpit: nach dem erfolgreichen Absenden zusätzlich an /kunden-api/anfrage (Rechenaufgabe statt Captcha).
   Die E-Mail an uns ist da schon raus; scheitert dieser Teil, merkt der Besucher nichts und nichts geht verloren.
   Liest weder document.referrer noch speichert es etwas im Browser (§ 25 TDDDG). Nur Website, nie in module/ (ginge in die Box). */
(function () {
  'use strict';
  var KOPF = { 'X-Praxura-Kunden': '1' };
  var vorrat = null, pow = null;
  function bereit() {
    vorrat = vorrat || import('/module/anfrage-pow.js?v=20261225a').then(function (m) {
      pow = m;
      var v = m.powVorrat({ holeAufgabe: function () {
        return fetch('/kunden-api/aufgabe', { headers: KOPF }).then(function (r) { if (!r.ok) throw Object.assign(new Error('AUFGABE'), { status: r.status }); return r.json(); });
      } });
      v.starte();
      return v;
    });
    vorrat.catch(function () { vorrat = null; });
    return vorrat;
  }
  /* Vorrechnen, sobald jemand ein Feld anfasst: nach dem Absenden geht es dann sofort raus. */
  document.addEventListener('focusin', function (e) { if (e.target && e.target.closest && e.target.closest('[data-anfrage], #contactForm, #vrForm')) bereit(); });
  window.praxuraAnfrage = function (daten) {
    return bereit().then(function (v) {
      return pow.sendeMitPow(v, function (loesung) {
        if (!loesung) return null;
        return fetch('/kunden-api/anfrage', { method: 'POST', keepalive: true, headers: Object.assign({ 'Content-Type': 'application/json' }, KOPF), body: JSON.stringify(Object.assign({}, daten, { pow: loesung })) })
          .then(function (r) { if (r.ok) return true; return r.json().catch(function () { return {}; }).then(function (d) { throw Object.assign(new Error('ANFRAGE'), { code: d.error }); }); });
      });
    }).catch(function () { return false; });
  };
})();
