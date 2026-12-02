// Jede Rechtsangabe (§ / Anlage / lit.) in regelwerk-meta.json braucht einen Beleg in
// daten/rechtsbelege.json, und jedes Beleg-Zitat muss wörtlich im Originaltext stehen.
// Anlass (02.12.2026): „HeilM-RL § 7 Abs. 6“ wurde für LHB UND BVB zitiert, BVB steht aber in
// Abs. 7 — die Angabe kam aus einem Übergabetext, nicht aus dem Original. Diese Prüfung macht
// solche Fehler zu einem roten Test statt zu einer Live-Seite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HIER, '..', '..');
const meta = JSON.parse(readFileSync(join(HIER, 'daten', 'regelwerk-meta.json'), 'utf8'));
const { belege } = JSON.parse(readFileSync(join(HIER, 'daten', 'rechtsbelege.json'), 'utf8'));

// PDF-Text: Zeilenumbrüche, Silbentrennung, Seitenköpfe — nur Buchstaben/Ziffern vergleichen.
const norm = s => s.toLowerCase().normalize('NFKC').replace(/[^a-z0-9äöüß]/g, '');
const RECHTSANGABE = /§|Anlage \d|\blit\./;

function texteMitRechtsangabe(obj, pfad = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const p = pfad ? `${pfad}.${k}` : k;
    if (p === 'quellen' || p === '_meta') continue; // Dokumenttitel, keine Rechtsaussagen
    if (typeof v === 'string' && RECHTSANGABE.test(v)) out.push([p, v]);
    else if (v && typeof v === 'object') out.push(...texteMitRechtsangabe(v, p));
  }
  return out;
}

test('jede Rechtsangabe in regelwerk-meta.json hat einen Beleg', () => {
  const angaben = belege.map(b => b.angabe).sort((a, b) => b.length - a.length);
  for (const [pfad, text] of texteMitRechtsangabe(meta)) {
    let rest = text;
    for (const a of angaben) rest = rest.split(a).join('');
    assert.ok(!RECHTSANGABE.test(rest),
      `${pfad}: Rechtsangabe ohne Beleg in rechtsbelege.json → „${text}“`);
  }
});

const cache = new Map();
const lies = datei => {
  if (!cache.has(datei)) cache.set(datei, readFileSync(join(ROOT, datei), 'utf8'));
  return cache.get(datei);
};

for (const b of belege) {
  test(`Beleg: ${b.angabe}`, () => {
    if (b.extern) {
      assert.match(b.extern.url, /^https:\/\//);
      assert.match(b.extern.geprueft_am, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(b.extern.zitat.length > 20);
      return;
    }
    assert.ok(b.pruefungen?.length, 'keine Prüfungen');
    for (const p of b.pruefungen) {
      const text = lies(p.datei);
      // letztes Vorkommen der Überschrift (das erste ist meist das Inhaltsverzeichnis)
      const start = text.lastIndexOf(p.abschnitt);
      assert.ok(start >= 0, `${p.datei}: Abschnitt „${p.abschnitt}“ nicht gefunden`);
      let ende = p.bis ? text.indexOf(p.bis, start + p.abschnitt.length) : start + 6000;
      if (ende < 0) ende = text.length;
      const bereich = norm(text.slice(start, ende));
      assert.ok(bereich.includes(norm(p.zitat)),
        `${b.angabe}: Zitat nicht im Abschnitt „${p.abschnitt}“ von ${p.datei}: „${p.zitat}“`);
    }
  });
}
