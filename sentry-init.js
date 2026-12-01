// Sentry frontend init. Loads the CDN loader script itself, at runtime, only
// if telemetry is enabled — so an on-prem box with telemetryEnabled=false
// never makes a single request to sentry-cdn.com (Ops #166, O-06, onprem-
// Review 17.09.2026). DSN is baked into the loader URL; this file configures
// behavior (environment, sample rates, PII scrubbing) once it loads.
//
// Include standalone, no loader script needed in HTML anymore:
//   <script src="/sentry-init.js?v=20261201m1"></script>

(function () {
  if (typeof window === 'undefined') return;

  fetch('/api/config').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }).then(function (/** @type {any} */ cfg) {
    if (cfg.telemetryEnabled !== true) return; // safe default: off (box) unless SaaS says on

    var loader = document.createElement('script');
    loader.src = 'https://js-de.sentry-cdn.com/1247311e4965725138bca7ddb32101ce.min.js';
    loader.crossOrigin = 'anonymous';
    loader.onload = initSentry;
    document.head.appendChild(loader);
  });

  function initSentry() {
  var sentry = /** @type {any} */ (window).Sentry;
  if (!sentry || !sentry.onLoad) {
    // Loader failed to expose expected API — fail silent.
    return;
  }

  var environment = (
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname.endsWith('.vercel.app')
  ) ? 'test' : 'production';
  var isProd = environment === 'production';

  // PII patterns to scrub from event payloads (mirrors backend access-log redactor).
  var PII_PATTERNS = [
    { re: /\b[A-Z]\d{9}\b/g, sub: '[KVNR_REDACTED]' },          // KVNR
    { re: /\b[A-Z]{2}\d{2}[A-Z0-9]{12,30}\b/g, sub: '[IBAN_REDACTED]' },
    { re: /\b[A-Z]\d{2}\.\d{1,2}[A-Z]?\b/g, sub: '[ICD_REDACTED]' },
    { re: /[^\s@,;()<>"']+@[^\s@,;()<>"']+\.[A-Za-z]{2,}/g, sub: '[EMAIL_REDACTED]' },
    // Telefonnummern: mind. 7 Ziffern mit üblichen Trennern; kurze Zahlen (Statuscodes) bleiben.
    { re: /(?:\+|\b0)\d[\d\s()-]{5,}\d/g, sub: '[TEL_REDACTED]' },
  ];

  // Supabase/PostgREST trägt Filter in der Query (z. B. customer_phone_normalized=in.(…),
  // last_name=eq.…). Namen erkennt kein Muster sicher, deshalb fällt die Query bei
  // fetch/xhr-Breadcrumbs komplett weg; der Pfad reicht zum Debuggen (Befund A1, 01.12.2026).
  function ohneQuery(/** @type {any} */ url) {
    if (typeof url !== 'string') return url;
    var i = url.indexOf('?');
    return i < 0 ? url : url.slice(0, i) + '?[gefiltert]';
  }

  function crumbOhneQuery(/** @type {any} */ crumb) {
    if (crumb && crumb.data && (crumb.category === 'fetch' || crumb.category === 'xhr')) {
      crumb.data.url = ohneQuery(crumb.data.url);
    }
    // Seitenwechsel tragen z. B. ?cancel=…&token=… (Review 01.12.2026).
    if (crumb && crumb.data && crumb.category === 'navigation') {
      crumb.data.from = ohneQuery(crumb.data.from);
      crumb.data.to = ohneQuery(crumb.data.to);
    }
    return crumb;
  }

  function scrubString(/** @type {any} */ s) {
    if (typeof s !== 'string') return s;
    var out = s;
    for (var i = 0; i < PII_PATTERNS.length; i++) {
      out = out.replace(PII_PATTERNS[i].re, PII_PATTERNS[i].sub);
    }
    return out;
  }

  /**
   * @param {any} obj
   * @param {number} depth
   * @returns {any}
   */
  function deepScrub(obj, depth) {
    if (depth > 5 || obj == null) return obj;
    if (typeof obj === 'string') return scrubString(obj);
    if (Array.isArray(obj)) return obj.map(function (x) { return deepScrub(x, depth + 1); });
    if (typeof obj === 'object') {
      /** @type {Record<string, any>} */
      var out = {};
      for (var k in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, k)) {
          out[k] = deepScrub(obj[k], depth + 1);
        }
      }
      return out;
    }
    return obj;
  }

  sentry.onLoad(function () {
    sentry.init({
      environment: environment,

      // Performance tracing disabled — the lightweight CDN loader doesn't ship
      // the tracing bundle. We only need error tracking; if performance traces
      // become useful later, enable "Performance Monitoring" in Sentry dashboard
      // → Settings → Loader Script (swaps to the heavier bundle), then add
      // tracesSampleRate back here.

      // Don't capture user input from forms (could contain KVNR, names, diagnose text).
      // We re-enable per-form only where safe.
      sendDefaultPii: false,

      // Ignore noisy / actionless errors.
      ignoreErrors: [
        'ResizeObserver loop limit exceeded',
        'ResizeObserver loop completed with undelivered notifications',
        'Non-Error promise rejection captured',
        // Stripe.js network probes on slow connections
        /Failed to fetch.*stripe/i,
      ],

      // Strip PII from anything that bubbles up.
      beforeSend: function (/** @type {any} */ event) {
        try {
          if (event.message)            event.message            = scrubString(event.message);
          if (event.exception)          event.exception          = deepScrub(event.exception, 0);
          if (event.breadcrumbs)        event.breadcrumbs        = deepScrub(event.breadcrumbs.map(crumbOhneQuery), 0);
          if (event.request && event.request.data) {
            event.request.data = deepScrub(event.request.data, 0);
          }
          // Never send user email (only id — enough to debug, no PII)
          if (event.user) {
            delete event.user.email;
            delete event.user.username;
          }
        } catch (e) { /* never let scrubbing crash the SDK */ }
        return event;
      },

      // Same scrubbing for breadcrumbs (e.g. fetch URLs with KVNR in query string)
      beforeBreadcrumb: function (/** @type {any} */ crumb) {
        try {
          crumbOhneQuery(crumb);
          if (crumb.message) crumb.message = scrubString(crumb.message);
          if (crumb.data)    crumb.data    = deepScrub(crumb.data, 0);
        } catch (e) {}
        return crumb;
      },
    });

    // Attach current Supabase user id (if available) — id only, no email/name.
    try {
      var raw = localStorage.getItem('infinitymade-auth');
      if (raw) {
        var parsed = JSON.parse(raw);
        var uid = parsed && parsed.user && parsed.user.id;
        if (uid) sentry.setUser({ id: uid });
      }
    } catch (e) {}
  });
  }
})();
