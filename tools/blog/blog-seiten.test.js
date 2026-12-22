import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freigabe } from './freigabe.mjs';
import { ROOT, ladeArtikel, pruefeArtikel, ueberlappung } from './pruefen.mjs';
import { renderArtikel, zeitstempel } from './render.mjs';

const alle = ladeArtikel();
const vorlage = readFileSync(join(ROOT, 'blog/zuzahlung-podologie.html'), 'utf8');

for (const a of alle) {
  test(`Artikel besteht das Qualitätstor: ${a.slug}`, () => {
    assert.deepEqual(pruefeArtikel(a, alle), []);
  });
}

test('Seite: JSON-LD ist gültig, Quellen und Fuß sind da', () => {
  for (const a of alle) {
    const html = renderArtikel(a, vorlage);
    const bloecke = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
    assert.ok(bloecke.some(b => b['@type'] === 'Article' && b.datePublished.startsWith(a.datum)), a.slug);
    assert.ok(html.includes('id="quellen-titel"') && html.includes('</html>'), a.slug);
    assert.ok(!/undefined|\[object Object\]/.test(html), a.slug);
  }
});

test('Zeitstempel folgt der Sommerzeit', () => {
  assert.equal(zeitstempel('2027-01-05'), '2027-01-05T07:00:00+01:00');
  assert.equal(zeitstempel('2027-04-06'), '2027-04-06T07:00:00+02:00');
});

test('Überlappung erkennt Kopie und fremden Text', () => {
  const t = 'Die Verordnung ist ab dem Ausstellungsdatum achtundzwanzig Tage lang gültig und verfällt danach';
  assert.equal(ueberlappung(t, t), 1);
  assert.equal(ueberlappung(t, 'Ein ganz anderer Satz über Kassenbelege und Rechnungen für Selbstzahler im Alltag'), 0);
});

test('Freigabe: nur fällige Artikel, zweiter Lauf ändert nichts', { skip: !alle.length }, () => {
  const root = mkdtempSync(join(tmpdir(), 'blog-freigabe-'));
  try {
    for (const p of ['blog', 'daten']) cpSync(join(ROOT, p), join(root, p), { recursive: true });
    for (const p of ['sitemap.xml', 'llms.txt', 'index.html', 'praxissoftware-podologie.html', 'praxissoftware-physiotherapie.html', 'praxissoftware-ergotherapie.html', 'praxissoftware-logopaedie.html', 'heilmittelabrechnung-software.html', 'pvs-heilmittelerbringer.html', 'ti-anbindung-heilmittel.html', 'praxis.html', 'demo-booking.html', 'kontakt.html']) cpSync(join(ROOT, p), join(root, p));
    const artikelDir = join(root, 'artikel');
    mkdirSync(artikelDir);
    for (const a of alle) {
      writeFileSync(join(artikelDir, `${a.slug}.json`), JSON.stringify(a));
      rmSync(join(root, 'blog', `${a.slug}.html`), { force: true });
    }
    const erster = alle.map(a => a.datum).sort()[0];
    const lauf = freigabe({ heute: erster, root, artikelDir });
    assert.equal(lauf.neu.length, 1);
    assert.deepEqual(lauf.gestoppt, []);
    const url = lauf.neu[0];
    assert.ok(existsSync(join(root, url.replace('https://praxura.de/', ''))));
    const index = readFileSync(join(root, 'blog/index.html'), 'utf8');
    assert.ok(index.includes(url.replace('https://praxura.de', '')));
    assert.ok(readFileSync(join(root, 'sitemap.xml'), 'utf8').includes(`<loc>${url}</loc>`));
    const zweiter = freigabe({ heute: erster, root, artikelDir });
    assert.deepEqual(zweiter.neu, []);
    assert.equal(readFileSync(join(root, 'blog/index.html'), 'utf8'), index);
    const ende = freigabe({ heute: '2027-12-31', root, artikelDir });
    assert.equal(ende.neu.length, alle.length - 1);
    assert.equal(ende.vorrat, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
