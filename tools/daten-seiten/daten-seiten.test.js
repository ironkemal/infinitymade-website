// Tests für den statischen GEO-Datenseiten-Generator (node:test, ohne Netzwerk).

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  erzeugeSeitenModelle,
  ladeAlleSeiten,
  standardQuellenPfade,
} from './quellen.mjs';
import {
  escapeHtml,
  renderBereichsHub,
  renderGesamtHub,
  renderJsonLd,
  renderSeite,
} from './render.mjs';
import {
  fuehreLaufAus,
  pruefeQuellenHashes,
  waehleTagesfreigabe,
} from './freigabe.mjs';

const VERBOTENE_WOERTER = [
  /offiziell/i,
  /immer\s+aktuell/i,
  /garantiert/i,
  /rechtssicher/i,
  /abrechnen\s+Sie/i,
  /Mit\s+Praxura\s+abrechnen/i,
  /n8n/i,
];

/**
 * Prüft alle rechtlichen und technischen Pflichtvorgaben auf einer gerenderten HTML-Seite.
 */
function pruefeHtmlPflichten(html, { erwartetUrl, istPreisseite = false, istIcdSeite = false, ctaTyp = null }) {
  assert.match(html, /<html lang="de">/);
  assert.ok(
    html.includes(`<link rel="canonical" href="https://praxura.de${erwartetUrl}" />`),
    `Canonical fehlt oder weicht ab für ${erwartetUrl}`
  );
  assert.ok(html.includes('<aside class="tldr"'), 'TL;DR-Box fehlt');
  assert.ok(html.includes('Quelle:'), 'Quellenblock fehlt');
  assert.ok(html.includes('Keine amtliche Fassung.'), 'Hinweis „Keine amtliche Fassung." fehlt');
  assert.ok(
    html.includes(
      'Wir stellen die Inhalte mit Sorgfalt zusammen, können jedoch für Vollständigkeit und Aktualität keine Gewähr übernehmen.'
    ),
    'Haftungssatz fehlt'
  );

  // Meta-Beschreibung <= 155 Zeichen (nach HTML-Entity-Dekodierung)
  const descMatch = html.match(/<meta name="description" content="([^"]*)" \/>/);
  assert.ok(descMatch, 'Meta-Description fehlt');
  const descDecoded = descMatch[1]
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>');
  assert.ok(descDecoded.length <= 155, `Meta-Description zu lang (${descDecoded.length})`);

  // Keine externen Skripte, keine Inline-Event-Handler
  assert.doesNotMatch(html, /<script[^>]+src="https?:/i, 'Externes Script verboten');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'Inline-Event-Handler verboten');

  // Verbotene Wörter (inkl. "amtlich" außerhalb von "Keine amtliche Fassung")
  const ohneAusnahme = html.replaceAll('Keine amtliche Fassung', '');
  assert.doesNotMatch(ohneAusnahme, /amtlich/i, 'Verbotenes Wort „amtlich" außerhalb der Ausnahme');
  for (const muster of VERBOTENE_WOERTER) {
    assert.doesNotMatch(html, muster, `Verbotenes Wort gefunden: ${muster}`);
  }

  // JSON-LD vollständig parsebar
  const jsonLdMatches = [...html.matchAll(/<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/g)];
  assert.ok(jsonLdMatches.length >= 2, 'Mindestens Dataset + BreadcrumbList JSON-LD erwartet');
  const typen = new Set();
  for (const m of jsonLdMatches) {
    const parsed = JSON.parse(m[1]);
    typen.add(parsed['@type']);
    if (parsed['@type'] === 'Dataset') {
      assert.equal(parsed.inLanguage, 'de');
      assert.equal(parsed.creator?.['@id'], 'https://praxura.de/#organization');
      assert.equal('license' in parsed, false, 'Dataset darf kein license-Feld tragen');
    }
  }
  assert.ok(typen.has('Dataset'), 'Dataset JSON-LD fehlt');
  assert.ok(typen.has('BreadcrumbList'), 'BreadcrumbList JSON-LD fehlt');

  if (istPreisseite) {
    assert.ok(
      html.includes('Maßgeblich ist ausschließlich die Vergütungsvereinbarung (Anlage 2 zum Vertrag nach § 125 SGB V).'),
      'Vergütungsvereinbarungs-Hinweis auf Preisseite fehlt'
    );
  }

  if (istIcdSeite) {
    assert.ok(
      html.includes(
        'ICD-10-GM Version 2026, Systematisches Verzeichnis, hrsg. vom BfArM im Auftrag des BMG; © WHO 1992 / Commonwealth of Australia 1998'
      ),
      'BfArM/WHO-Quellenangabe fehlt'
    );
    assert.ok(
      html.includes('https://www.bfarm.de/DE/Kodiersysteme/Klassifikationen/ICD/ICD-10-GM/_node.html'),
      'BfArM-Link fehlt'
    );
    const icdBlockMatch = html.match(/<section class="icd-block"[\s\S]*?<\/section>/);
    assert.ok(icdBlockMatch, 'icd-block Abschnitt fehlt');
    assert.equal(icdBlockMatch[0].includes('cta-section'), false, 'Kein CTA im ICD-Block erlaubt');

    // Zwischen ICD-Block und CTA muss mindestens ein anderer Abschnitt liegen
    const icdEnde = html.indexOf('</section>', html.indexOf('<section class="icd-block"')) + '</section>'.length;
    const ctaStart = html.indexOf('<section class="cta-section"');
    assert.ok(ctaStart > icdEnde, 'CTA muss nach ICD-Block folgen');
    const dazwischen = html.slice(icdEnde, ctaStart);
    assert.ok(dazwischen.includes('<section class="quellen-box"'), 'Quellen-Abschnitt muss ICD-Block und CTA trennen');
  }

  if (ctaTyp === 'sanft') {
    const ctaMatch = html.match(/<section class="cta-section"[\s\S]*?<\/section>/);
    assert.ok(ctaMatch, 'CTA-Section fehlt');
    assert.ok(ctaMatch[0].includes('ist in Vorbereitung.'), 'Sanfter CTA-Text fehlt');
    assert.ok(ctaMatch[0].includes('Interesse vormerken'), 'Sanfter CTA-Button fehlt');
    assert.equal(ctaMatch[0].includes('Gespräch buchen'), false, 'Sanfter CTA darf kein Gespräch buchen enthalten');
  } else if (ctaTyp === 'voll') {
    const ctaMatch = html.match(/<section class="cta-section"[\s\S]*?<\/section>/);
    assert.ok(ctaMatch, 'CTA-Section fehlt');
    assert.ok(ctaMatch[0].includes('Gespräch buchen'), 'Voller CTA-Button fehlt');
    assert.ok(ctaMatch[0].includes('Praxura – unser Produkt'), 'Produkt-Label im CTA fehlt');
  }
}

/**
 * Kleine, deterministische Fixture-Rohdaten über alle 4 Bereiche und alle Familien.
 */
function erstelleFixtureRohdaten() {
  return {
    diagnosegruppen: {
      _meta: {
        abgleich_am: '2026-12-01',
        quelle: 'Heilmittel-Richtlinie, Anlage 1 Heilmittelkatalog',
        quellen_hashes: {},
      },
      gruppen: [
        {
          bereich: 'podologie',
          code: 'DF',
          bezeichnung: 'Diabetisches Fußsyndrom',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Hyperkeratose' }],
          heilmittel_vorrangig: ['Podologische Komplexbehandlung'],
          heilmittel_ergaenzend: [],
          hoechstmenge_je_vo: 6,
          orientierende_behandlungsmenge: null,
          frequenzempfehlung: 'alle 4 bis 6 Wochen',
          besonderheiten: 'Nur Wagner-Stadium 0.',
          zeilen: '10-40',
        },
        {
          bereich: 'physio',
          code: 'WS',
          bezeichnung: 'Wirbelsäulenerkrankungen',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Gelenkfunktionsstörungen' }],
          heilmittel_vorrangig: ['Krankengymnastik', 'Manuelle Therapie'],
          heilmittel_ergaenzend: ['Wärmetherapie'],
          hoechstmenge_je_vo: 6,
          orientierende_behandlungsmenge: 18,
          frequenzempfehlung: '1-3 x wöchentlich',
          besonderheiten: null,
          zeilen: '50-90',
        },
        {
          bereich: 'physio',
          code: 'EX',
          bezeichnung: 'Erkrankungen der Extremitäten und des Beckens',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Bewegungseinschränkung' }],
          heilmittel_vorrangig: ['Krankengymnastik'],
          heilmittel_ergaenzend: [],
          hoechstmenge_je_vo: 6,
          orientierende_behandlungsmenge: 18,
          frequenzempfehlung: '1-3 x wöchentlich',
          besonderheiten: null,
          zeilen: '91-120',
        },
        {
          bereich: 'ergo',
          code: 'SB1',
          bezeichnung: 'Erkrankungen der Wirbelsäule, Gelenke und Extremitäten',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Störungen der Motorik' }],
          heilmittel_vorrangig: ['Motorisch-funktionelle Behandlung'],
          heilmittel_ergaenzend: ['Thermische Anwendungen'],
          hoechstmenge_je_vo: 10,
          orientierende_behandlungsmenge: 20,
          frequenzempfehlung: '1-3 x wöchentlich',
          besonderheiten: null,
          zeilen: '130-160',
        },
        {
          bereich: 'logo',
          code: 'ST1',
          bezeichnung: 'Organisch bedingte Erkrankungen der Stimme',
          leitsymptomatik: [{ buchstabe: 'a', text: 'Heiserkeit' }],
          heilmittel_vorrangig: ['Stimmtherapie'],
          heilmittel_ergaenzend: [],
          hoechstmenge_je_vo: 10,
          orientierende_behandlungsmenge: 20,
          frequenzempfehlung: '1-3 x wöchentlich',
          besonderheiten: null,
          zeilen: '170-195',
        },
      ],
    },
    katalog: {
      _meta: {
        edition: 'Stand 1. Januar 2026',
        generated_at_utc: '2026-11-13T21:52:12Z',
      },
      lhb_bvb: {
        'M45.00': {
          icd: 'M45.00',
          diagnosegruppen: ['WS', 'SB1'],
          physio: true,
          ergo: true,
          stimm: false,
          hinweis: null,
          diagnose: 'Spondylitis ankylosans: Mehrere Lokalisationen der Wirbelsäule',
          second_icd: null,
        },
        'B94.1': {
          icd: 'B94.1',
          diagnosegruppen: ['ST1'],
          physio: false,
          ergo: false,
          stimm: true,
          hinweis: 'längstens 1 Jahr nach Akutereignis',
          diagnose: 'Folgezustände der Virusenzephalitis',
          second_icd: 'R49.0',
        },
      },
      blanko_physio_shoulder: {
        'M75.1': {
          diagnosegruppe: 'EX',
          diagnose: 'Läsionen der Rotatorenmanschette',
          second_icd: null,
        },
        'Z96.60': {
          diagnosegruppe: 'EX',
          diagnose: 'Vorhandensein von orthopädischen Gelenkimplantaten',
          second_icd: 'Z98.88',
        },
      },
    },
    podologie: {
      PREISSTAND: '01-07-26',
      PODOLOGIE_POSITIONS_2025: [
        {
          hpnr: '78010',
          label: 'Podologische Behandlung (klein)',
          diagnosegruppen: ['DF'],
          preis: 35.16,
          zuzahlung: 3.52,
          dauer: '35',
          gueltig_ab: '2025-07-01',
          gueltig_bis: '2026-06-30',
        },
      ],
      PODOLOGIE_POSITIONS_2026: [
        {
          hpnr: '78010',
          label: 'Podologische Behandlung (klein)',
          diagnosegruppen: ['DF'],
          preis: 36.1,
          zuzahlung: 3.61,
          dauer: '35',
          gueltig_ab: '2026-07-01',
          gueltig_bis: '9999-12-31',
        },
      ],
    },
    physio: {
      PREISSTAND: '01-01-26',
      PHYSIO_PREISFENSTER: [
        {
          gueltig_ab: '2026-01-01',
          gueltig_bis: '9999-12-31',
          positionen: [
            {
              x: 'X0501',
              label: 'Allgemeine Krankengymnastik (KG) Einzel',
              preis: 29.63,
              zuzahlung: 2.96,
              dauer: '15-25',
              kat: 'Krankengymnastik',
            },
          ],
        },
      ],
    },
  };
}

test('escapeHtml escaped <, >, &, " und \' zuverlässig', () => {
  assert.equal(
    escapeHtml(`<script a="1" b='2'>&</script>`),
    '&lt;script a=&quot;1&quot; b=&#39;2&#39;&gt;&amp;&lt;/script&gt;'
  );
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(42), '42');
});

test('renderJsonLd escaped < als \\u003c und bleibt valides JSON', () => {
  const html = renderJsonLd({ '@type': 'Dataset', name: 'Test </script><tag>' });
  assert.equal(html.includes('</script><tag>'), false);
  assert.ok(html.includes('\\u003c/script>\\u003ctag>'));
  const inner = html.match(/<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/)[1];
  assert.equal(JSON.parse(inner).name, 'Test </script><tag>');
});

test('Tagesauswahl: Rotation, Auffüllen, Reihenfolge und Idempotenz am selben Tag', () => {
  const dummy = (kategorie, familie, nr) => ({
    slug: `${kategorie}/${familie}-${nr}`,
    url: `/daten/${kategorie}/${familie}-${nr}.html`,
    kategorie,
    familie,
    datenfamilie: 'test',
  });

  const seiten = [
    dummy('podologie', 'diagnosegruppe', 1),
    dummy('podologie', 'hpnr', 1),
    dummy('physio', 'diagnosegruppe', 1),
    dummy('physio', 'diagnosegruppe', 2),
    dummy('physio', 'lhb', 1),
    dummy('ergo', 'diagnosegruppe', 1),
    dummy('logo', 'diagnosegruppe', 1),
    dummy('genel', 'vergleich', 1),
  ];

  const plan = {
    start: '2026-12-03',
    genel_pro_tag: 2,
    bereich_pro_tag: 2,
    rotation: ['podologie', 'physio', 'ergo', 'logo'],
    auffuellen: true,
  };

  // Tag 0 (2026-12-03): Tagesbereich podologie, Budget = 4 (1 genel + 2 podo + 1 physio aufgefüllt)
  const freigegeben = {};
  const tag0 = waehleTagesfreigabe({ seiten, plan, freigegeben, heute: '2026-12-03' });
  assert.equal(tag0.tagesbereich, 'podologie');
  assert.equal(tag0.neu.length, 4);
  assert.deepEqual(
    tag0.neu.map(s => s.slug),
    ['genel/vergleich-1', 'podologie/diagnosegruppe-1', 'podologie/hpnr-1', 'physio/diagnosegruppe-1']
  );

  for (const s of tag0.neu) freigegeben[s.slug] = '2026-12-03';

  // Idempotenz: zweiter Lauf am selben Tag gibt nichts Neues frei
  const tag0Wiederholt = waehleTagesfreigabe({ seiten, plan, freigegeben, heute: '2026-12-03' });
  assert.equal(tag0Wiederholt.neu.length, 0);

  // Tag 1 (2026-12-04): Tagesbereich physio, genel leer -> alle 4 aus Rotation (2 physio + 1 ergo + 1 logo)
  const tag1 = waehleTagesfreigabe({ seiten, plan, freigegeben, heute: '2026-12-04' });
  assert.equal(tag1.tagesbereich, 'physio');
  assert.equal(tag1.neu.length, 4);
  assert.deepEqual(
    tag1.neu.map(s => s.slug),
    ['physio/diagnosegruppe-2', 'physio/lhb-1', 'ergo/diagnosegruppe-1', 'logo/diagnosegruppe-1']
  );

  // Rotation Tag 2 = ergo, Tag 3 = logo, Tag 4 = podologie
  assert.equal(waehleTagesfreigabe({ seiten, plan, freigegeben: {}, heute: '2026-12-05' }).tagesbereich, 'ergo');
  assert.equal(waehleTagesfreigabe({ seiten, plan, freigegeben: {}, heute: '2026-12-06' }).tagesbereich, 'logo');
  assert.equal(waehleTagesfreigabe({ seiten, plan, freigegeben: {}, heute: '2026-12-07' }).tagesbereich, 'podologie');

  // Ohne Auffüllen: genel (1) + nur Tagesbereich podologie (2) = 3, kein Überlauf nach physio
  const ohneAuffuellen = waehleTagesfreigabe({
    seiten,
    plan: { ...plan, auffuellen: false },
    freigegeben: {},
    heute: '2026-12-03',
  });
  assert.deepEqual(
    ohneAuffuellen.neu.map(s => s.slug),
    ['genel/vergleich-1', 'podologie/diagnosegruppe-1', 'podologie/hpnr-1']
  );
});

test('Bremse: geänderter Quellen-Hash stoppt nur die betroffene Familie', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-daten-bremse-'));
  try {
    const quelleTxt = join(tmp, 'heilmittel-rl.txt');
    writeFileSync(quelleTxt, 'Ursprungstext V1', 'utf8');
    const hashV1 = createHash('sha256').update('Ursprungstext V1').digest('hex');

    const dgPfad = join(tmp, 'diagnosegruppen-geprueft.json');
    const dgDaten = {
      _meta: {
        abgleich_am: '2026-12-01',
        quellen_hashes: { 'heilmittel-rl.txt': hashV1 },
      },
      gruppen: [],
    };
    writeFileSync(dgPfad, JSON.stringify(dgDaten), 'utf8');

    const katPfad = join(tmp, 'katalog.json');
    writeFileSync(katPfad, '{"lhb_bvb":{}}', 'utf8');
    const katHash = createHash('sha256').update('{"lhb_bvb":{}}').digest('hex');

    // Unverändert: nichts gestoppt
    const ok = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: { diagnosegruppen: dgDaten },
      pfade: { diagnosegruppen: dgPfad, katalog: katPfad },
      gespeicherteHashes: { katalog: katHash },
    });
    assert.equal(ok.gestoppteFamilien.size, 0);

    // Quelldatei der Diagnosegruppen ändern -> diagnosegruppen gestoppt, katalog läuft weiter
    writeFileSync(quelleTxt, 'Geänderter Text V2', 'utf8');
    const stop1 = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: { diagnosegruppen: dgDaten },
      pfade: { diagnosegruppen: dgPfad, katalog: katPfad },
      gespeicherteHashes: { katalog: katHash },
    });
    assert.ok(stop1.gestoppteFamilien.has('diagnosegruppen'));
    assert.equal(stop1.gestoppteFamilien.has('katalog'), false);
    assert.ok(stop1.meldungen.includes('gestoppt: diagnosegruppen – Quelle geändert, bitte prüfen'));

    // Katalog ändern -> katalog ebenfalls gestoppt
    writeFileSync(katPfad, '{"lhb_bvb":{"A00":{}}}', 'utf8');
    const stop2 = pruefeQuellenHashes({
      rootDir: tmp,
      rohdaten: { diagnosegruppen: dgDaten },
      pfade: { diagnosegruppen: dgPfad, katalog: katPfad },
      gespeicherteHashes: { katalog: katHash },
    });
    assert.ok(stop2.gestoppteFamilien.has('katalog'));
    assert.ok(stop2.meldungen.includes('gestoppt: katalog – Quelle geändert, bitte prüfen'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Render: alle Seitenfamilien erfüllen rechtliche Pflichten, Preise, ICD-Trennung und CTA-Regeln', () => {
  const rohdaten = erstelleFixtureRohdaten();
  const seiten = erzeugeSeitenModelle(rohdaten, { heute: '2026-12-03' });
  const alleMap = new Map(seiten.map(s => [s.slug, s]));

  // Prüfe, dass alle erwarteten Familien erzeugt wurden
  const familien = new Set(seiten.map(s => s.familie));
  assert.deepEqual(
    [...familien].sort(),
    ['blanko', 'diagnosegruppe', 'hpnr', 'lhb', 'vergleich']
  );

  for (const s of seiten) {
    const html = renderSeite(s, { freigegebeneMap: alleMap });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: s.familie === 'hpnr',
      istIcdSeite: Boolean(s.icd_block),
      ctaTyp: s.kategorie === 'ergo' || s.kategorie === 'logo' ? 'sanft' : 'voll',
    });
  }

  // Podologie-HPNR zeigt aktuellen 2026-Preis + 2025-Historie
  const podoHpnr = seiten.find(s => s.slug === 'podologie/positionsnummer-78010');
  assert.ok(podoHpnr);
  const podoHtml = renderSeite(podoHpnr, { freigegebeneMap: alleMap });
  assert.ok(podoHtml.includes('36,10 €'), 'Aktueller Preis 2026 fehlt');
  assert.ok(podoHtml.includes('35,16 €'), 'Historischer Preis 2025 fehlt');
  assert.ok(podoHtml.includes('/praxissoftware-podologie.html'), 'Podologie-Produktlink im CTA fehlt');

  // Physio-HPNR löst X0501 zu 20501 auf
  const physioHpnr = seiten.find(s => s.slug === 'physiotherapie/positionsnummer-20501');
  assert.ok(physioHpnr);
  const physioHtml = renderSeite(physioHpnr, { freigegebeneMap: alleMap });
  assert.ok(physioHtml.includes('29,63 €'));
  assert.ok(physioHtml.includes('X0501'));
  assert.ok(physioHtml.includes('/praxissoftware-physiotherapie.html'));

  // Preis außerhalb gültigen Zeitfensters -> Standardtext statt Preis
  const vorGueltigkeit = erzeugeSeitenModelle(rohdaten, { heute: '2024-01-01' });
  const podoOhnePreis = vorGueltigkeit.find(s => s.slug === 'podologie/positionsnummer-78010');
  const ohnePreisHtml = renderSeite(podoOhnePreis);
  assert.ok(ohnePreisHtml.includes('Derzeit keine gültige Preisangabe hinterlegt.'));
  assert.equal(ohnePreisHtml.includes('36,10 €'), false);

  // Hubs erfüllen ebenfalls alle Pflichten
  const gesamtHubHtml = renderGesamtHub(seiten);
  pruefeHtmlPflichten(gesamtHubHtml, { erwartetUrl: '/daten/index.html', ctaTyp: 'voll' });
  const ergoHubHtml = renderBereichsHub('ergo', seiten);
  pruefeHtmlPflichten(ergoHubHtml, { erwartetUrl: '/daten/ergotherapie/index.html', ctaTyp: 'sanft' });
});

test('Verwandte Links verweisen ausschließlich auf freigegebene Seiten', () => {
  const seiten = erzeugeSeitenModelle(erstelleFixtureRohdaten(), { heute: '2026-12-03' });
  const wsSeite = seiten.find(s => s.slug === 'physiotherapie/diagnosegruppe-ws');
  const wsLhb = seiten.find(s => s.slug === 'physiotherapie/langfristiger-heilmittelbedarf-ws');
  const vergleich = seiten.find(s => s.slug === 'allgemein/hoechstmengen-heilmittel-diagnosegruppen');

  assert.ok(wsSeite.verwandt.includes(wsLhb.slug));
  assert.ok(wsSeite.verwandt.includes(vergleich.slug));

  // Nur WS + WS-LHB sind freigegeben, Vergleich NICHT
  const freigegebeneMap = new Map([
    [wsSeite.slug, wsSeite],
    [wsLhb.slug, wsLhb],
  ]);

  const html = renderSeite(wsSeite, { freigegebeneMap });
  const navMatch = html.match(/<nav class="verwandte-seiten" aria-label="Verwandte Seiten">[\s\S]*?<\/nav>/);
  assert.ok(navMatch, 'Verwandte-Seiten-Nav fehlt');
  assert.ok(navMatch[0].includes(wsLhb.url), 'Freigegebene verwandte Seite muss verlinkt sein');
  assert.equal(navMatch[0].includes(vergleich.url), false, 'Nicht freigegebene Seite darf nicht verlinkt sein');
});

test('End-to-End Freigabelauf schreibt nur freigegebene Seiten, erhält daten.css und ist idempotent', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-daten-e2e-'));
  try {
    const datenDir = join(tmp, 'daten');
    mkdirSync(datenDir, { recursive: true });
    writeFileSync(join(datenDir, 'daten.css'), '/* test css */', 'utf8');

    const roh = erstelleFixtureRohdaten();
    const dgPfad = join(tmp, 'diagnosegruppen-geprueft.json');
    const katPfad = join(tmp, 'heilmittel-catalog.json');
    const podoPfad = join(tmp, 'podologie_positions.js');
    const physioPfad = join(tmp, 'physio_positions.js');

    writeFileSync(dgPfad, JSON.stringify(roh.diagnosegruppen), 'utf8');
    writeFileSync(katPfad, JSON.stringify(roh.katalog), 'utf8');
    writeFileSync(
      podoPfad,
      `export const PREISSTAND = '01-07-26';\n` +
        `export const PODOLOGIE_POSITIONS_2025 = ${JSON.stringify(roh.podologie.PODOLOGIE_POSITIONS_2025)};\n` +
        `export const PODOLOGIE_POSITIONS_2026 = ${JSON.stringify(roh.podologie.PODOLOGIE_POSITIONS_2026)};\n`,
      'utf8'
    );
    writeFileSync(
      physioPfad,
      `export const PREISSTAND = '01-01-26';\n` +
        `export const PHYSIO_PREISFENSTER = ${JSON.stringify(roh.physio.PHYSIO_PREISFENSTER)};\n`,
      'utf8'
    );

    const planPfad = join(tmp, 'plan.json');
    const freigabePfad = join(tmp, 'freigabe.json');
    const sitemapPfad = join(tmp, 'sitemap-daten.xml');
    const laufPfad = join(tmp, '_lauf.json');

    writeFileSync(
      planPfad,
      JSON.stringify({
        start: '2026-12-03',
        genel_pro_tag: 1,
        bereich_pro_tag: 2,
        rotation: ['podologie', 'physio', 'ergo', 'logo'],
        auffuellen: true,
      }),
      'utf8'
    );
    writeFileSync(freigabePfad, JSON.stringify({ freigegeben: {} }), 'utf8');

    const gemeinsameOpts = {
      rootDir: tmp,
      pfade: {
        diagnosegruppen: dgPfad,
        katalog: katPfad,
        podologie: podoPfad,
        physio: physioPfad,
      },
      planPfad,
      freigabePfad,
      datenDir,
      sitemapPfad,
      laufPfad,
    };

    // --dry schreibt nichts
    const dryErg = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-03', dry: true });
    assert.equal(dryErg.lauf.neu.length, 3);
    assert.equal(existsSync(sitemapPfad), false);
    assert.equal(existsSync(laufPfad), false);

    // Erster echter Lauf
    const lauf1 = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-03' });
    assert.equal(lauf1.lauf.neu.length, 3);
    assert.equal(lauf1.lauf.gesamt_frei, 3);
    assert.ok(lauf1.lauf.neu.every(u => u.startsWith('https://praxura.de/daten/')));
    assert.ok(existsSync(join(datenDir, 'daten.css')), 'daten.css muss erhalten bleiben');
    assert.ok(existsSync(join(datenDir, 'index.html')), 'Gesamt-Hub fehlt');
    assert.ok(existsSync(join(datenDir, 'podologie', 'diagnosegruppe-df.html')));
    assert.equal(existsSync(join(datenDir, 'logopaedie', 'diagnosegruppe-st1.html')), false);
    assert.ok(readFileSync(sitemapPfad, 'utf8').includes('https://praxura.de/daten/podologie/diagnosegruppe-df.html'));

    // Zweiter Lauf am selben Tag -> 0 neue Seiten (Idempotenz)
    const lauf1b = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-03' });
    assert.equal(lauf1b.lauf.neu.length, 0);
    assert.equal(lauf1b.lauf.gesamt_frei, 3);

    // Quelldatei ändern -> Bremse greift, --quellen-bestaetigen entsperrt
    writeFileSync(katPfad, `${JSON.stringify(roh.katalog)}\n`, 'utf8');
    const laufStop = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-04' });
    assert.ok(laufStop.lauf.gestoppt.some(m => m.includes('gestoppt: katalog')));

    await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-04', quellenBestaetigen: true });
    const laufFrei = await fuehreLaufAus({ ...gemeinsameOpts, heute: '2026-12-05' });
    assert.equal(laufFrei.lauf.gestoppt.length, 0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Smoke-Test: lädt die echten Repo-Quellen fehlerfrei', async (t) => {
  const pfade = standardQuellenPfade();
  if (!existsSync(pfade.diagnosegruppen)) {
    t.skip('tools/daten-seiten/daten/diagnosegruppen-geprueft.json fehlt noch');
    return;
  }

  const { seiten } = await ladeAlleSeiten({ heute: '2026-12-03' });
  assert.ok(seiten.length > 0, 'Mindestens eine Seite aus echten Quellen erwartet');
  const map = new Map(seiten.map(s => [s.slug, s]));
  for (const s of seiten.slice(0, 10)) {
    const html = renderSeite(s, { freigegebeneMap: map });
    pruefeHtmlPflichten(html, {
      erwartetUrl: s.url,
      istPreisseite: s.familie === 'hpnr',
      istIcdSeite: Boolean(s.icd_block),
      ctaTyp: s.kategorie === 'ergo' || s.kategorie === 'logo' ? 'sanft' : 'voll',
    });
  }
});
