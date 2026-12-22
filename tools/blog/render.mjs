// Baut einen Blogartikel (blog/<slug>.html) aus einer JSON-Vorlage in tools/blog/artikel/.
// Kopf, Navigation und Fuß stammen aus blog/zuzahlung-podologie.html, damit alle Artikel gleich aussehen.

export const BASIS_URL = 'https://praxura.de';
export const CSS_VERSION = '20261222q2';

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/** @param {unknown} s */
export const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** HTML-Tags entfernen und die paar benutzten Entities auflösen. @param {string} s */
export const ohneHtml = s => String(s).replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** Alle sichtbaren Textstücke eines Artikels. @param {any} a @returns {string[]} */
export function textstuecke(a) {
  const t = [a.h1, a.h1_soft, a.lede];
  for (const s of a.abschnitte) {
    t.push(s.titel, s.lede);
    if (s.tabelle) t.push(...s.tabelle.flat());
    for (const [label, text] of s.bloecke) t.push(label, text);
  }
  t.push(a.merksatz, a.cta_titel, a.cta_text);
  for (const [f, w] of a.faq) t.push(f, w);
  return t.map(x => ohneHtml(x ?? ''));
}

/** @param {any} a */
export const woerter = a => textstuecke(a).join(' ').split(/\s+/).filter(Boolean).length;

/** @param {any} a */
export const lesezeit = a => Math.max(3, Math.round(woerter(a) / 190));

/** @param {string} datum JJJJ-MM-TT */
export function datumDe(datum) {
  const [j, m, t] = datum.split('-').map(Number);
  return `${t}. ${MONATE[m - 1]} ${j}`;
}

/** 07:00 Uhr Berliner Zeit als ISO-Zeitstempel. @param {string} datum */
export function zeitstempel(datum) {
  const teil = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', timeZoneName: 'longOffset' })
    .formatToParts(new Date(`${datum}T06:00:00Z`)).find(p => p.type === 'timeZoneName')?.value ?? 'GMT+01:00';
  return `${datum}T07:00:00${teil.replace('GMT', '')}`;
}

/** @param {string} vorlage @param {RegExp} muster @param {string} name */
function ausVorlage(vorlage, muster, name) {
  const m = vorlage.match(muster);
  if (!m) throw new Error(`Blog-Vorlage: ${name} nicht gefunden`);
  return m[0];
}

/** @param {any} obj */
const ld = obj => `<script type="application/ld+json">\n${JSON.stringify(obj, null, 2).replace(/</g, '\\u003c')}\n</script>`;

/** @param {string[][]} t */
function tabelleHtml(t) {
  const zeile = (/** @type {string[]} */ r, /** @type {string} */ tag) => `<tr>${r.map(c => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
  return `      <div class="table-container" data-reveal>
        <table>
          <thead>${zeile(t[0], 'th')}</thead>
          <tbody>
${t.slice(1).map(r => `            ${zeile(r, 'td')}`).join('\n')}
          </tbody>
        </table>
      </div>`;
}

/** @param {any} a @param {string} vorlage */
export function renderArtikel(a, vorlage) {
  const org = ausVorlage(vorlage, / {2}<!-- Schema: Organization -->[\s\S]*?<\/script>\r?\n/, 'Organization');
  const nav = ausVorlage(vorlage, /<!-- NAV -->[\s\S]*?<\/nav>\r?\n/, 'Navigation');
  const fuss = ausVorlage(vorlage, /<!-- FOOTER -->[\s\S]*$/, 'Fuß');
  const url = `${BASIS_URL}/blog/${a.slug}.html`;
  const veroeffentlicht = zeitstempel(a.datum);
  const geaendert = zeitstempel(a.geaendert ?? a.datum);
  const [jahr, monat] = a.datum.split('-').map(Number);

  const artikelLd = {
    '@context': 'https://schema.org', '@type': 'Article',
    headline: a.ueberschrift, description: a.beschreibung,
    author: { '@type': 'Organization', name: 'Praxura Redaktion', url: `${BASIS_URL}/blog/` },
    publisher: { '@id': `${BASIS_URL}/#organization` },
    datePublished: veroeffentlicht, dateModified: geaendert, inLanguage: 'de-DE',
    mainEntityOfPage: url, image: `${BASIS_URL}/og-image.png`, articleSection: a.rubrik,
    citation: a.quellen.map((/** @type {any} */ q) => ({ '@type': 'CreativeWork', name: q.titel, url: q.url })),
  };
  const brotLd = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${BASIS_URL}/` },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: `${BASIS_URL}/blog/` },
      { '@type': 'ListItem', position: 3, name: a.kurzname, item: url }],
  };
  const faqLd = {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: a.faq.map((/** @type {string[]} */ [f, w]) => ({ '@type': 'Question', name: ohneHtml(f), acceptedAnswer: { '@type': 'Answer', text: ohneHtml(w) } })),
  };

  const n = a.abschnitte.length;
  const inhalt = a.abschnitte.map((/** @type {any} */ s, /** @type {number} */ i) => `    <button class="progress-item" data-target="step-${i + 1}">
      <span class="progress-num">${i + 1}</span>
      <span>${s.nav}</span>
    </button>`).join('\n');

  const abschnitte = a.abschnitte.map((/** @type {any} */ s, /** @type {number} */ i) => `    <article class="step" id="step-${i + 1}">
      <div class="step-num-row" data-reveal>
        <span class="step-num">${String(i + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}</span>
        <span class="step-num-line"></span>
        <span class="step-tag">${s.tag}</span>
      </div>
      <h2 class="step-title" data-reveal>${s.titel}</h2>
      <p class="step-lede" data-reveal>
        ${s.lede}
      </p>
${s.tabelle ? tabelleHtml(s.tabelle) : ''}
      <div class="step-grid">
${s.bloecke.map((/** @type {string[]} */ [label, text]) => `        <div class="step-block" data-reveal>
          <span class="step-block-label">${label}</span>
          <p class="step-block-text">
            ${text}
          </p>
        </div>`).join('\n')}
      </div>
    </article>`).join('\n');

  const faq = a.faq.map((/** @type {string[]} */ [f, w]) => `    <div class="faq">
      <button class="faq-btn" aria-expanded="false">
        <span>${f}</span>
        <svg class="faq-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="6 9 12 15 18 9"></polyline>
        </svg>
      </button>
      <div class="faq-body">
        <div class="faq-body-inner">
          ${w}
        </div>
      </div>
    </div>`).join('\n');

  const quellen = a.quellen.map((/** @type {any} */ q) => `      <li><a href="${esc(q.url)}" rel="noopener">${esc(q.titel)}</a>${q.stelle ? `, ${esc(q.stelle)}` : ''}</li>`).join('\n');

  return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />

  <!-- Erzeugt aus tools/blog/artikel/${a.slug}.json (tools/blog/freigabe.mjs). Änderungen dort. -->
  <title>${esc(a.titel)}</title>
  <meta name="description" content="${esc(a.beschreibung)}" />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
  <link rel="canonical" href="${url}" />
  <meta name="author" content="Praxura Redaktion" />

  <!-- Open Graph -->
  <meta property="og:type" content="article" />
  <meta property="og:locale" content="de_DE" />
  <meta property="og:site_name" content="Praxura" />
  <meta property="og:title" content="${esc(a.ueberschrift)}" />
  <meta property="og:description" content="${esc(a.beschreibung)}" />
  <meta property="og:url" content="${url}" />
  <meta property="og:image" content="${BASIS_URL}/og-image.png" />
  <meta property="article:published_time" content="${veroeffentlicht}" />
  <meta property="article:modified_time" content="${geaendert}" />
  <meta property="article:section" content="${esc(a.rubrik)}" />

  <!-- Twitter -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(a.ueberschrift)}" />
  <meta name="twitter:description" content="${esc(a.beschreibung)}" />

  <!-- Fonts & Icons -->
  <link rel="stylesheet" href="../fonts/system-fonts.css" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="alternate icon" type="image/png" href="/favicon.png" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <meta name="theme-color" content="#FAFAF9" />

  <!-- Shared stylesheets -->
  <link rel="stylesheet" href="../assets/system.css" />
  <link rel="stylesheet" href="blog.css?v=${CSS_VERSION}" />

${org}
  <!-- Structured Data -->
  ${ld(artikelLd)}
  ${ld(brotLd)}
  ${ld(faqLd)}
</head>
<body>

<div class="scroll-progress" aria-hidden="true"></div>

${nav}
<!-- HERO -->
<header class="hero">
  <div class="hero-meta" data-reveal>
    <span><strong>${a.rubrik}</strong></span>
    <span class="hero-meta-divider" aria-hidden="true"></span>
    <span>${lesezeit(a)} Minuten Lesezeit</span>
    <span class="hero-meta-divider" aria-hidden="true"></span>
    <span>Veröffentlicht ${MONATE[monat - 1]} ${jahr}</span>
  </div>
  <h1 class="hero-title" data-reveal>
    ${a.h1}<br />
    <span class="hero-title-soft">${a.h1_soft}</span>
  </h1>
  <p class="hero-lede" data-reveal>
    ${a.lede}
  </p>
</header>

<!-- ABSCHNITTE -->
<section class="steps-section">
  <aside class="progress" aria-label="Fortschritt">
    <div class="progress-head">Inhalt</div>
${inhalt}
  </aside>

  <div class="steps">
${abschnitte}
  </div>
</section>

<!-- MERKSATZ -->
<div class="pull" data-reveal>
  <p class="pull-text">
    ${a.merksatz}
  </p>
  <p class="pull-attribution">Praxura Redaktion</p>
</div>

<!-- FAQ -->
<section class="faq-section" data-reveal>
  <div class="faq-head">
    <h2 class="faq-title">Häufige Fragen</h2>
  </div>
  <div class="faq-list">
${faq}
  </div>
</section>

<!-- QUELLEN -->
<section class="quellen" aria-labelledby="quellen-titel">
  <h2 id="quellen-titel">Quellen</h2>
  <ul>
${quellen}
  </ul>
  <p>Stand der Angaben: ${datumDe(a.stand)}. Dieser Artikel ersetzt keine Rechts-, Steuer- oder Behandlungsberatung. Maßgeblich ist der jeweilige Originaltext.</p>
</section>

<!-- CTA -->
<section class="cta-section" data-reveal>
  <div class="cta">
    <div class="cta-label">Praxura kennenlernen</div>
    <h3 class="cta-title">${a.cta_titel}</h3>
    <p class="cta-text">
      ${a.cta_text}
    </p>
    <div class="cta-actions">
      <a href="/demo-booking.html" class="btn-primary">
        Gespräch buchen
        <span class="btn-primary-arrow" aria-hidden="true">↗</span>
      </a>
      <a href="${esc(a.cta_link[0])}" class="btn-quiet">${a.cta_link[1]}</a>
    </div>
  </div>
</section>

${fuss}`;
}

/** Karte für blog/index.html. @param {any} a */
export function renderKarte(a) {
  return `  <!-- ${a.slug} -->
  <a href="/blog/${a.slug}.html" class="bi-card">
    <div class="bi-card-inner">
      <div class="bi-card-meta">
        <span class="bi-card-tag">${a.rubrik}</span>
        <span class="bi-card-read">${lesezeit(a)} Min.</span>
      </div>
      <h2 class="bi-card-title">
        ${a.karte_titel}
      </h2>
      <p class="bi-card-excerpt">
        ${a.karte_text}
      </p>
      <div class="bi-card-foot">
        <span class="bi-card-date">${datumDe(a.datum)}</span>
        <span class="bi-card-arrow" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 17L17 7M9 7h8v8"/></svg>
        </span>
      </div>
    </div>
  </a>

`;
}
