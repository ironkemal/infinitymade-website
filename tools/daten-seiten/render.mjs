// HTML-Templates für statische GEO-Datenseiten unter /daten/.
// Reine Funktionen: Seitenmodell -> HTML-String, ohne Netz- oder Dateizugriffe.

import {
  BEREICHE,
  BEREICH_REIHENFOLGE,
  formatDatumDe,
  kuerzeBeschreibung,
} from './quellen.mjs';

export const BASIS_URL = 'https://praxura.de';

const HINWEIS_TEXT =
  'Keine amtliche Fassung. Maßgeblich ist ausschließlich das Originaldokument des Herausgebers. Die Darstellung dient der allgemeinen Information und ersetzt keine Prüfung im Einzelfall.';
const HAFTUNG_TEXT =
  'Wir stellen die Inhalte mit Sorgfalt zusammen, können jedoch für Vollständigkeit und Aktualität keine Gewähr übernehmen.';
const PREIS_HINWEIS_TEXT =
  'Maßgeblich ist ausschließlich die Vergütungsvereinbarung (Anlage 2 zum Vertrag nach § 125 SGB V).';

// NAV und FOOTER aus blog/zuzahlung-podologie.html übernommen (ohne Scroll-Script, ohne Chatbot)
export const NAV_HTML = `<nav class="nav" id="nav" aria-label="Hauptnavigation">
  <a href="/" class="nav-brand">Prax<em>ura</em></a>
  <a href="/praxis.html" class="nav-link">Funktionen</a>
  <a href="/#preise" class="nav-link">Preise</a>
  <a href="/blog/" class="nav-link">Insights</a>
  <a href="https://app.praxura.de" class="nav-login">Login</a>
  <a href="/demo-booking.html" class="nav-cta" style="background:#1E3D2F;color:#FBF7EE;white-space:nowrap">Gespräch buchen<span class="nav-cta-circle" aria-hidden="true">↗</span></a>
</nav>`;

export const FOOTER_HTML = `<footer>
  <div class="footer-grid">
    <div>
      <div class="footer-brand">Prax<em>ura</em></div>
      <div class="footer-tagline">All-in-One Praxissoftware für Physiotherapie, Ergotherapie, Logopädie &amp; Podologie. Ein Produkt von Praxura (Inhaber: Yavuz Kemal Demir).</div>
    </div>
    <div class="footer-col"><h4>Produkt</h4><ul>
      <li><a href="/praxis.html">Funktionen</a></li>
      <li><a href="/#preise">Preise</a></li>
      <li><a href="/heilmittelabrechnung-software.html">§302-Abrechnung</a></li>
      <li><a href="/ti-anbindung-heilmittel.html">TI-Anbindung</a></li>
    </ul></div>
    <div class="footer-col"><h4>Fachbereiche</h4><ul>
      <li><a href="/praxissoftware-physiotherapie.html">Physiotherapie</a></li>
      <li><a href="/praxissoftware-ergotherapie.html">Ergotherapie</a></li>
      <li><a href="/praxissoftware-logopaedie.html">Logopädie</a></li>
      <li><a href="/praxissoftware-podologie.html">Podologie</a></li>
    </ul></div>
    <div class="footer-col"><h4>Rechtliches</h4><ul>
      <li><a href="/impressum.html">Impressum</a></li>
      <li><a href="/datenschutz.html">Datenschutz</a></li>
      <li><a href="/datenschutz.html#cookie-einstellungen" data-cookie-einstellungen>Cookie-Einstellungen</a></li>
      <li><a href="/agb.html">AGB</a></li>
    </ul></div>
  </div>
  <div class="footer-bottom"><span>© 2026 Yavuz Kemal Demir · Made in NRW</span></div>
</footer>`;

/**
 * Escaped Sonderzeichen sicher für HTML-Text und -Attribute.
 * @param {unknown} wert
 * @returns {string}
 */
export function escapeHtml(wert) {
  if (wert == null) return '';
  return String(wert)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Serialisiert ein JSON-LD-Objekt sicher als <script>-Tag (< wird zu \u003c).
 * @param {object} daten
 * @returns {string}
 */
export function renderJsonLd(daten) {
  const json = JSON.stringify(daten, null, 2).replace(/</g, '\\u003c');
  return `<script type="application/ld+json">\n${json}\n</script>`;
}

/**
 * Formatiert eine einzelne Quelle im rechtlich vorgegebenen Satzbau.
 */
function renderQuelleZeile(quelle) {
  let satz;
  if (quelle.volltext) {
    satz = `Quelle: ${escapeHtml(quelle.volltext)}.`;
  } else {
    const teile = [`Quelle: ${escapeHtml(quelle.herausgeber)}, ${escapeHtml(quelle.titel)}`];
    const standDe = formatDatumDe(quelle.stand);
    if (standDe) teile.push(`Stand ${escapeHtml(standDe)}`);
    const gueltigDe = formatDatumDe(quelle.gueltig_ab);
    if (gueltigDe) teile.push(`gültig ab ${escapeHtml(gueltigDe)}`);
    satz = `${teile.join(', ')}.`;
  }
  if (quelle.link) {
    const linkEsc = escapeHtml(quelle.link);
    satz += ` Originaldokument: <a href="${linkEsc}" rel="noopener noreferrer">${linkEsc}</a>.`;
  }
  return `<li>${satz}</li>`;
}

/**
 * Rendert den Quellen-, Hinweis- und Haftungsblock.
 */
function renderQuellenBlock(modell) {
  const quellen = Array.isArray(modell.quellen) ? modell.quellen : [];
  const quellenListe = quellen.map(renderQuelleZeile).join('\n      ');
  const abgleichDe = formatDatumDe(modell.abgleich_am);
  const istPreisseite = Boolean(modell.ist_preisseite || modell.familie === 'hpnr');

  return `<section class="quellen-box" aria-labelledby="quellen-heading">
  <h2 id="quellen-heading">Quellen &amp; Hinweise</h2>
  ${quellen.length > 0 ? `<ul>\n      ${quellenListe}\n  </ul>` : ''}
  ${abgleichDe ? `<p>Zuletzt mit der Quelle abgeglichen am ${escapeHtml(abgleichDe)}.</p>` : ''}
  ${istPreisseite ? `<p class="quellen-preis-hinweis">${escapeHtml(PREIS_HINWEIS_TEXT)}</p>` : ''}
  <p class="quellen-hinweis">${escapeHtml(HINWEIS_TEXT)}</p>
  <p class="quellen-haftung">${escapeHtml(HAFTUNG_TEXT)}</p>
</section>`;
}

/**
 * Rendert eine Tabelle mit <caption> und <th scope>.
 */
function renderTabelle(tabelle) {
  const kopfZellen = (tabelle.kopf || [])
    .map(k => `<th scope="col">${escapeHtml(k)}</th>`)
    .join('');

  const koerperZeilen = (tabelle.zeilen || [])
    .map(zeile => {
      const zellen = zeile
        .map((wert, idx) => {
          if (tabelle.schluessel_wert && idx === 0) {
            return `<th scope="row">${escapeHtml(wert)}</th>`;
          }
          return `<td>${escapeHtml(wert)}</td>`;
        })
        .join('');
      return `<tr>${zellen}</tr>`;
    })
    .join('\n        ');

  const hinweisHtml = tabelle.hinweis
    ? `\n  <p class="tabelle-hinweis">${escapeHtml(tabelle.hinweis)}</p>`
    : '';

  return `<div class="table-container">
  <table>
    <caption>${escapeHtml(tabelle.caption)}</caption>
    <thead>
      <tr>${kopfZellen}</tr>
    </thead>
    <tbody>
        ${koerperZeilen}
    </tbody>
  </table>${hinweisHtml}
</div>`;
}

/**
 * Rendert optionale Aufzählungslisten (z. B. vorrangige/ergänzende Heilmittel) als <ul>.
 */
function renderListen(listen) {
  if (!Array.isArray(listen) || listen.length === 0) return '';
  return listen
    .map(liste => {
      const punkte = (liste.eintraege || [])
        .map(e => `<li>${escapeHtml(e)}</li>`)
        .join('\n      ');
      return `<section class="daten-section">
  <h2>${escapeHtml(liste.titel)}</h2>
  <ul class="daten-liste">
      ${punkte}
  </ul>
</section>`;
    })
    .join('\n');
}

/**
 * Rendert den ICD-Block mit BfArM/WHO-Quellenangabe. Enthält niemals einen CTA.
 */
function renderIcdBlock(icdBlock) {
  if (!icdBlock || !Array.isArray(icdBlock.zeilen) || icdBlock.zeilen.length === 0) return '';

  const kopf = (icdBlock.kopf || ['ICD-10-Code', 'Diagnose'])
    .map(k => `<th scope="col">${escapeHtml(k)}</th>`)
    .join('');

  const zeilen = icdBlock.zeilen
    .map(zeile => {
      const zellen = zeile
        .map((wert, idx) =>
          idx === 0
            ? `<th scope="row"><code class="daten-code">${escapeHtml(wert)}</code></th>`
            : `<td>${escapeHtml(wert)}</td>`
        )
        .join('');
      return `<tr>${zellen}</tr>`;
    })
    .join('\n        ');

  const linkEsc = escapeHtml(icdBlock.quelle_link);
  const fussnoten = Array.isArray(icdBlock.fussnoten) ? icdBlock.fussnoten.filter(Boolean) : [];
  const fussnotenHtml =
    fussnoten.length > 0
      ? `\n  <ul class="icd-fussnoten">\n    ${fussnoten.map(f => `<li>${escapeHtml(f)}</li>`).join('\n    ')}\n  </ul>`
      : '';

  return `<section class="icd-block" aria-labelledby="icd-heading">
  <h2 id="icd-heading">${escapeHtml(icdBlock.titel || 'ICD-10-Codes')}</h2>
  <div class="table-container">
    <table>
      <caption>${escapeHtml(icdBlock.titel || 'ICD-10-Codes')}</caption>
      <thead>
        <tr>${kopf}</tr>
      </thead>
      <tbody>
        ${zeilen}
      </tbody>
    </table>
  </div>${fussnotenHtml}
  <p class="icd-quelle">${escapeHtml(icdBlock.quellenangabe)} (<a href="${linkEsc}" rel="noopener noreferrer">${linkEsc}</a>).</p>
</section>`;
}

/**
 * Rendert den FAQ-Bereich ohne JavaScript (<details>/<summary>).
 */
function renderFaqSection(faq) {
  if (!Array.isArray(faq) || faq.length === 0) return '';
  const punkte = faq
    .map(
      f => `<details class="daten-faq">
  <summary>${escapeHtml(f.frage)}</summary>
  <div class="daten-faq-body">${escapeHtml(f.antwort)}</div>
</details>`
    )
    .join('\n');

  return `<section class="daten-faq-section" aria-labelledby="faq-heading">
  <h2 id="faq-heading">Häufige Fragen</h2>
  ${punkte}
</section>`;
}

/**
 * Rendert die CTA-Box (voll oder sanft) klar vom Datenteil getrennt.
 */
function renderCtaBox(modell) {
  const bereichInfo = BEREICHE[modell.kategorie] || BEREICHE.genel;
  const istSanft = modell.cta_typ === 'sanft' || bereichInfo.cta_typ === 'sanft';

  if (istSanft) {
    const bereichText =
      modell.kategorie === 'ergo'
        ? 'Praxura für Ergotherapie ist in Vorbereitung.'
        : modell.kategorie === 'logo'
          ? 'Praxura für Logopädie ist in Vorbereitung.'
          : 'Praxura für Ergotherapie/Logopädie ist in Vorbereitung.';

    return `<section class="cta-section" aria-label="Praxura Produktinformation">
  <div class="cta">
    <div class="cta-label">Praxura – unser Produkt</div>
    <h3 class="cta-title">Für ${escapeHtml(bereichInfo.name)} in Vorbereitung</h3>
    <p class="cta-text">${escapeHtml(bereichText)}</p>
    <div class="cta-actions">
      <a href="/demo-booking.html" class="btn-primary">
        Interesse vormerken
        <span class="btn-primary-arrow" aria-hidden="true">↗</span>
      </a>
    </div>
  </div>
</section>`;
  }

  const zweitUrl = bereichInfo.produkt_url || '/heilmittelabrechnung-software.html';
  const zweitLabel = bereichInfo.produkt_label || 'Praxura für Heilmittelpraxen';

  return `<section class="cta-section" aria-label="Praxura Produktinformation">
  <div class="cta">
    <div class="cta-label">Praxura – unser Produkt</div>
    <h3 class="cta-title">Verordnungen formal prüfen und Abrechnung vorbereiten</h3>
    <p class="cta-text">Praxura unterstützt Sie dabei, Verordnungen formal zu prüfen und die Abrechnung vorzubereiten.</p>
    <div class="cta-actions">
      <a href="/demo-booking.html" class="btn-primary">
        Gespräch buchen
        <span class="btn-primary-arrow" aria-hidden="true">↗</span>
      </a>
      <a href="${escapeHtml(zweitUrl)}" class="btn-quiet">${escapeHtml(zweitLabel)}</a>
    </div>
  </div>
</section>`;
}

/**
 * Rendert die Breadcrumb-Navigation.
 * @param {Array<{ name: string, url: string }>} pfad
 */
function renderBreadcrumb(pfad) {
  const punkte = pfad
    .map((eintrag, idx) => {
      const istLetzter = idx === pfad.length - 1;
      if (istLetzter) {
        return `<li aria-current="page">${escapeHtml(eintrag.name)}</li>`;
      }
      return `<li><a href="${escapeHtml(eintrag.url)}">${escapeHtml(eintrag.name)}</a></li>`;
    })
    .join('\n      ');

  return `<nav class="daten-breadcrumb" aria-label="Breadcrumb">
  <ol>
      ${punkte}
  </ol>
</nav>`;
}

/**
 * Rendert "Verwandte Seiten" ausschließlich mit Links auf freigegebene Seiten (plus Bereichs-Hub).
 */
function renderVerwandteSeiten(modell, freigegebeneMap) {
  const bereichInfo = BEREICHE[modell.kategorie] || BEREICHE.genel;
  const links = [];
  const gesehen = new Set();

  if (Array.isArray(modell.verwandt) && freigegebeneMap) {
    for (const relSlug of modell.verwandt) {
      if (gesehen.has(relSlug)) continue;
      const ziel = freigegebeneMap.get(relSlug);
      if (!ziel) continue;
      gesehen.add(relSlug);
      links.push({ url: ziel.url, titel: ziel.h1 || ziel.titel });
    }
  }

  // Bereichs-Hub immer einbinden (Hubs werden bei jedem Lauf neu gebaut)
  const hubUrl = `/daten/${bereichInfo.ordner}/index.html`;
  if (modell.url !== hubUrl) {
    links.push({ url: hubUrl, titel: `Übersicht ${bereichInfo.name}` });
  }

  if (links.length === 0) return '';

  const eintraege = links
    .map(l => `<li><a href="${escapeHtml(l.url)}">${escapeHtml(l.titel)}</a></li>`)
    .join('\n      ');

  return `<nav class="verwandte-seiten" aria-label="Verwandte Seiten">
  <h2>Verwandte Seiten</h2>
  <ul class="verwandte-liste">
      ${eintraege}
  </ul>
</nav>`;
}

/**
 * Erzeugt die JSON-LD-Blöcke: Dataset, BreadcrumbList und optional FAQPage.
 */
function baueJsonLdBloecke(modell, breadcrumbPfad) {
  const canonicalUrl = `${BASIS_URL}${modell.url}`;
  const isBasedOn = (modell.quellen || []).map(q => q.link).filter(Boolean);

  /** @type {Record<string, any>} */
  const dataset = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: modell.h1 || modell.titel,
    description: modell.beschreibung,
    url: canonicalUrl,
    inLanguage: 'de',
    isBasedOn,
    creator: {
      '@type': 'Organization',
      '@id': `${BASIS_URL}/#organization`,
      name: 'Praxura',
    },
  };
  if (modell.abgleich_am) {
    dataset.dateModified = modell.abgleich_am;
  }

  const breadcrumbList = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbPfad.map((p, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: p.name,
      item: `${BASIS_URL}${p.url}`,
    })),
  };

  const bloecke = [renderJsonLd(dataset), renderJsonLd(breadcrumbList)];

  if (Array.isArray(modell.faq) && modell.faq.length > 0) {
    const faqSchema = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: modell.faq.map(f => ({
        '@type': 'Question',
        name: f.frage,
        acceptedAnswer: {
          '@type': 'Answer',
          text: f.antwort,
        },
      })),
    };
    bloecke.push(renderJsonLd(faqSchema));
  }

  return bloecke.join('\n  ');
}

/**
 * Erzeugt das vollständige HTML-Dokument für ein Gerüst.
 */
function renderDokument({ titel, beschreibung, url, jsonLdHtml, inhaltHtml }) {
  const vollTitel = titel.includes('Praxura') ? titel : `${titel} | Praxura`;
  const canonical = `${BASIS_URL}${url}`;
  const beschreibungKurz = kuerzeBeschreibung(beschreibung, 155);

  return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />

  <title>${escapeHtml(vollTitel)}</title>
  <meta name="description" content="${escapeHtml(beschreibungKurz)}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />

  <meta property="og:type" content="website" />
  <meta property="og:locale" content="de_DE" />
  <meta property="og:site_name" content="Praxura" />
  <meta property="og:title" content="${escapeHtml(titel)}" />
  <meta property="og:description" content="${escapeHtml(beschreibungKurz)}" />
  <meta property="og:url" content="${escapeHtml(canonical)}" />
  <meta property="og:image" content="${BASIS_URL}/og-image.png" />

  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(titel)}" />
  <meta name="twitter:description" content="${escapeHtml(beschreibungKurz)}" />

  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="alternate icon" type="image/png" href="/favicon.png" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <meta name="theme-color" content="#FAFAF9" />

  <link rel="stylesheet" href="/fonts/system-fonts.css" />
  <link rel="stylesheet" href="/assets/system.css" />
  <link rel="stylesheet" href="/blog/blog.css?v=20261001" />
  <link rel="stylesheet" href="/daten/daten.css?v=20261202" />

  ${jsonLdHtml}
</head>
<body>
${NAV_HTML}

<main class="daten-main">
${inhaltHtml}
</main>

${FOOTER_HTML}
<script src="/cookie-consent.js?v=20261021widerruf3"></script>
</body>
</html>
`;
}

/**
 * Rendert eine einzelne Datenseite aus ihrem Modell.
 * Struktur trennt ICD-Block und CTA-Box immer mindestens durch FAQ + Quellenblock.
 *
 * @param {any} modell
 * @param {{ freigegebeneMap?: Map<string, any> }} [optionen]
 * @returns {string}
 */
export function renderSeite(modell, { freigegebeneMap = new Map() } = {}) {
  const bereichInfo = BEREICHE[modell.kategorie] || BEREICHE.genel;
  const breadcrumbPfad = [
    { name: 'Praxura', url: '/' },
    { name: 'Heilmittel-Daten', url: '/daten/index.html' },
    { name: bereichInfo.name, url: `/daten/${bereichInfo.ordner}/index.html` },
    { name: modell.h1 || modell.titel, url: modell.url },
  ];

  const tabellenHtml = (modell.tabellen || []).map(renderTabelle).join('\n');
  const listenHtml = renderListen(modell.listen);
  const icdHtml = renderIcdBlock(modell.icd_block);
  const faqHtml = renderFaqSection(modell.faq);
  const quellenHtml = renderQuellenBlock(modell);
  const verwandteHtml = renderVerwandteSeiten(modell, freigegebeneMap);
  const ctaHtml = renderCtaBox(modell);

  const inhaltHtml = `${renderBreadcrumb(breadcrumbPfad)}
<header class="daten-hero">
  <span class="daten-kategorie-badge">${escapeHtml(bereichInfo.name)}</span>
  <h1>${escapeHtml(modell.h1 || modell.titel)}</h1>
</header>

<aside class="tldr" aria-label="Kurzfassung">
  <div class="tldr-label">Kurzfassung (TL;DR)</div>
  <p>${escapeHtml(modell.tldr)}</p>
</aside>

${tabellenHtml ? `<section class="daten-section">\n${tabellenHtml}\n</section>` : ''}
${listenHtml}
${icdHtml}
${faqHtml}
${quellenHtml}
${verwandteHtml}
${ctaHtml}`;

  return renderDokument({
    titel: modell.titel,
    beschreibung: modell.beschreibung,
    url: modell.url,
    jsonLdHtml: baueJsonLdBloecke(modell, breadcrumbPfad),
    inhaltHtml,
  });
}

const FAMILIEN_UEBERSCHRIFTEN = Object.freeze({
  diagnosegruppe: 'Diagnosegruppen (Heilmittelkatalog)',
  lhb: 'Langfristiger Heilmittelbedarf & BVB (ICD-10-Listen)',
  hpnr: 'Positionsnummern & Vergütung',
  massnahme: 'Heilmittel & Maßnahmen (Heilmittel-Richtlinie)',
  vo_aenderung: 'Verordnungsänderungen (Anlage 3 HeilM-RL)',
  nicht_verordnungsfaehig: 'Nicht verordnungsfähige Heilmittel (Anlage 1 HeilM-RL)',
  vergleich: 'Bereichsübergreifende Übersichten',
  blanko: 'Blankoverordnung',
  blanko_ergo: 'Blankoverordnung Ergotherapie (§ 125a SGB V)',
  schluessel: '§ 302 SGB V – Schlüsselverzeichnisse (Anlage 3 TP5)',
  telemedizin: 'Telemedizinische Leistungen (Videotherapie)',
  fristen: 'Fristen: Behandlungsbeginn & Unterbrechung',
  leistungsbeschreibung: 'Leistungsbeschreibung (Anlage 1 § 125-Vertrag)',
  korrekturverfahren: 'Korrekturverfahren (§ 302 SGB V, Heilmittel)',
});

/**
 * Sammelt eindeutige Quellen aus einer Liste von Seiten (für Hub-Seiten).
 */
function sammleQuellen(seiten) {
  const gesehen = new Set();
  const ergebnis = [];
  for (const s of seiten) {
    for (const q of s.quellen || []) {
      const key = q.volltext
        ? `${q.volltext}|${q.link || ''}`
        : `${q.herausgeber || ''}|${q.titel || ''}|${q.link || ''}`;
      if (gesehen.has(key)) continue;
      gesehen.add(key);
      ergebnis.push(q);
    }
  }
  if (ergebnis.length === 0) {
    ergebnis.push({
      herausgeber: 'Gemeinsamer Bundesausschuss (G-BA)',
      titel: 'Heilmittel-Richtlinie (HeilM-RL)',
      stand: null,
      gueltig_ab: null,
      link: 'https://www.g-ba.de/richtlinien/12/',
    });
  }
  return ergebnis;
}

function neuestesAbgleichDatum(seiten) {
  const daten = seiten.map(s => s.abgleich_am).filter(Boolean).sort();
  return daten.length > 0 ? daten[daten.length - 1] : null;
}

/**
 * Rendert den Bereichs-Hub (/daten/<ordner>/index.html) ausschließlich mit freigegebenen Seiten.
 */
export function renderBereichsHub(kategorie, freigegebeneSeiten) {
  const bereichInfo = BEREICHE[kategorie] || BEREICHE.genel;
  const seiten = (freigegebeneSeiten || []).filter(s => s.kategorie === kategorie);
  const url = `/daten/${bereichInfo.ordner}/index.html`;
  const abgleichAm = neuestesAbgleichDatum(seiten);

  const titel = `Heilmittel-Daten ${bereichInfo.name}: Katalog, ICD-Listen & Positionen`;
  const h1 = `Heilmittel-Daten – ${bereichInfo.name}`;
  const beschreibung = kuerzeBeschreibung(
    `Übersicht der veröffentlichten ${bereichInfo.name}-Datenseiten: ${seiten.length} Einträge zu Diagnosegruppen, ICD-10-Listen und Positionsnummern.`
  );
  const tldr =
    seiten.length > 0
      ? `In dieser Übersicht für ${bereichInfo.name} sind derzeit ${seiten.length} Datenseiten veröffentlicht. Alle Zahlen stammen aus den jeweils verlinkten Regelwerken von G-BA, KBV und GKV-Spitzenverband.`
      : `Für den Bereich ${bereichInfo.name} werden schrittweise Datenseiten zu Diagnosegruppen, ICD-Listen und Positionsnummern bereitgestellt.`;

  const nachFamilie = new Map();
  for (const s of seiten) {
    if (!nachFamilie.has(s.familie)) nachFamilie.set(s.familie, []);
    nachFamilie.get(s.familie).push(s);
  }

  let listenHtml = '';
  if (seiten.length === 0) {
    listenHtml = `<p class="hub-leer">Für ${escapeHtml(bereichInfo.name)} sind derzeit noch keine Einzelseiten freigegeben.</p>`;
  } else {
    listenHtml = [...nachFamilie.entries()]
      .map(([fam, liste]) => {
        const heading = FAMILIEN_UEBERSCHRIFTEN[fam] || fam;
        const eintraege = liste
          .map(s => `<li><a href="${escapeHtml(s.url)}">${escapeHtml(s.h1 || s.titel)}</a></li>`)
          .join('\n      ');
        return `<section class="daten-section">
  <h2>${escapeHtml(heading)} (${liste.length})</h2>
  <ul class="hub-liste">
      ${eintraege}
  </ul>
</section>`;
      })
      .join('\n');
  }

  const hubModell = {
    url,
    kategorie,
    titel,
    h1,
    beschreibung,
    tldr,
    quellen: sammleQuellen(seiten),
    abgleich_am: abgleichAm,
    cta_typ: bereichInfo.cta_typ,
    faq: [
      {
        frage: `Wie viele Datenseiten sind im Bereich ${bereichInfo.name} online?`,
        antwort: `Derzeit sind ${seiten.length} Datenseiten im Bereich ${bereichInfo.name} veröffentlicht.`,
      },
      {
        frage: 'Woher stammen die Angaben auf diesen Seiten?',
        antwort:
          'Die Angaben beruhen auf der Heilmittel-Richtlinie des G-BA, der Diagnoseliste der KBV sowie den Vergütungsvereinbarungen nach § 125 SGB V. Maßgeblich ist ausschließlich das jeweilige Originaldokument.',
      },
    ],
  };

  const breadcrumbPfad = [
    { name: 'Praxura', url: '/' },
    { name: 'Heilmittel-Daten', url: '/daten/index.html' },
    { name: bereichInfo.name, url },
  ];

  const inhaltHtml = `${renderBreadcrumb(breadcrumbPfad)}
<header class="daten-hero">
  <span class="daten-kategorie-badge">${escapeHtml(bereichInfo.name)}</span>
  <h1>${escapeHtml(h1)}</h1>
</header>

<aside class="tldr" aria-label="Kurzfassung">
  <div class="tldr-label">Kurzfassung (TL;DR)</div>
  <p>${escapeHtml(tldr)}</p>
</aside>

${listenHtml}
${renderFaqSection(hubModell.faq)}
${renderQuellenBlock(hubModell)}
<nav class="verwandte-seiten" aria-label="Verwandte Seiten">
  <h2>Weitere Bereiche</h2>
  <ul class="verwandte-liste">
    <li><a href="/daten/index.html">Alle Heilmittel-Daten (Gesamtübersicht)</a></li>
  </ul>
</nav>
${renderCtaBox(hubModell)}`;

  return renderDokument({
    titel,
    beschreibung,
    url,
    jsonLdHtml: baueJsonLdBloecke(hubModell, breadcrumbPfad),
    inhaltHtml,
  });
}

/**
 * Rendert den Gesamt-Hub (/daten/index.html) über alle fünf Bereiche.
 */
export function renderGesamtHub(freigegebeneSeiten) {
  const seiten = freigegebeneSeiten || [];
  const url = '/daten/index.html';
  const abgleichAm = neuestesAbgleichDatum(seiten);

  const titel = 'Heilmittel-Daten: Diagnosegruppen, ICD-Listen & Positionsnummern';
  const h1 = 'Heilmittel-Daten im Überblick';
  const beschreibung = kuerzeBeschreibung(
    `Strukturierte Heilmittel-Daten für Praxen: ${seiten.length} veröffentlichte Übersichten zu Diagnosegruppen, LHB/BVB-ICD-Listen und Positionsnummern.`
  );
  const tldr =
    `Der Datenbereich von Praxura bündelt derzeit ${seiten.length} veröffentlichte Einzelseiten zu Diagnosegruppen, ` +
    `ICD-10-Listen (LHB/BVB und Blankoverordnung) sowie Positionsnummern nach § 125 SGB V. ` +
    `Alle Seiten nennen die zugrundeliegende Quelle und den Stand der Daten.`;

  const kartenHtml = BEREICH_REIHENFOLGE.map(key => {
    const info = BEREICHE[key];
    const anzahl = seiten.filter(s => s.kategorie === key).length;
    return `<a class="hub-karte" href="/daten/${escapeHtml(info.ordner)}/index.html">
  <span class="hub-karte-titel">${escapeHtml(info.name)}</span>
  <span class="hub-karte-meta">${anzahl} ${anzahl === 1 ? 'Seite' : 'Seiten'} veröffentlicht</span>
</a>`;
  }).join('\n');

  const hubModell = {
    url,
    kategorie: 'genel',
    titel,
    h1,
    beschreibung,
    tldr,
    quellen: sammleQuellen(seiten),
    abgleich_am: abgleichAm,
    cta_typ: 'voll',
    faq: [
      {
        frage: 'Welche Bereiche deckt die Heilmittel-Datenbank ab?',
        antwort:
          'Die Übersicht gliedert sich in Podologie, Physiotherapie, Ergotherapie, Logopädie sowie bereichsübergreifende Übersichten.',
      },
      {
        frage: 'Ersetzen diese Seiten die Originaldokumente von G-BA, KBV oder GKV-Spitzenverband?',
        antwort:
          'Nein. Maßgeblich ist ausschließlich das jeweilige Originaldokument des Herausgebers.',
      },
    ],
  };

  const breadcrumbPfad = [
    { name: 'Praxura', url: '/' },
    { name: 'Heilmittel-Daten', url },
  ];

  const inhaltHtml = `${renderBreadcrumb(breadcrumbPfad)}
<header class="daten-hero">
  <span class="daten-kategorie-badge">Heilmittel-Daten</span>
  <h1>${escapeHtml(h1)}</h1>
</header>

<aside class="tldr" aria-label="Kurzfassung">
  <div class="tldr-label">Kurzfassung (TL;DR)</div>
  <p>${escapeHtml(tldr)}</p>
</aside>

<section class="daten-section" aria-labelledby="bereiche-heading">
  <h2 id="bereiche-heading">Fachbereiche &amp; Übersichten</h2>
  <div class="hub-grid">
    ${kartenHtml}
  </div>
</section>

${renderFaqSection(hubModell.faq)}
${renderQuellenBlock(hubModell)}
${renderCtaBox(hubModell)}`;

  return renderDokument({
    titel,
    beschreibung,
    url,
    jsonLdHtml: baueJsonLdBloecke(hubModell, breadcrumbPfad),
    inhaltHtml,
  });
}
