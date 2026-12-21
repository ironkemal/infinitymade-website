/** Einstellungen-Navigation (Pflichtpunkt 8, 23.11.2026): linke Navigation am Desktop, Auswahlliste am Handy.
 *  Synthetische App ohne Login über HTTP (redesign-harness). Prüft: Navigation da, Kategorie filtert
 *  Abschnitte, gemerkte Wahl, Sprung gehZuEinstellung öffnet die richtige Kategorie, kein Querscrollen bei 390 px,
 *  keine Konsolenfehler. Exit 1 bei Befund. Aufruf: node tools/browser-probe/einstellungen-nav-probe.mjs */
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18524';
const server = await starteServer(); const browser = await starteBrowser();
const befunde = []; let sauber = true;
const sichtbar = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none'; }, sel);

const inSchublade = async (page, titel) => {
  await page.locator('.einst-schublade-knopf').click();
  await page.locator('.einst-schublade[open] .einst-nav-eintrag', { hasText: titel }).click();
};

try {
  for (const breite of [1280, 390]) {
    const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite, hoehe: breite === 390 ? 844 : 900, rolle: 'owner' });
    const konsole = konsoleBeobachten(page);
    try {
      await wechsle(page, 'settings'); await ruhe(page, 600);
      await page.locator('.einst-nav').waitFor({ state: 'attached', timeout: 8000 });
      const eintraege = await page.locator('.einst-nav-eintrag').allTextContents();
      if (eintraege.length < 5) befunde.push(`${breite}px: nur ${eintraege.length} Kategorien (${eintraege.join(', ')})`);
      for (const muss of ['Mein Konto', 'Praxisdaten', 'Termine & Online-Buchung', 'Ärzte', 'Paket & Abo']) if (!eintraege.includes(muss)) befunde.push(`${breite}px: Bereich „${muss}“ fehlt`);
      const ober = await page.locator('.einst-nav-ober').allTextContents();
      if (breite === 1280 && !(ober.includes('PERSÖNLICH') && ober.includes('PRAXIS'))) befunde.push(`1280px: Obergruppen fehlen (${ober.join(', ')})`);
      if (breite === 1280) {
        if (!(await sichtbar(page, '.einst-nav-liste'))) befunde.push('1280px: Navigation nicht sichtbar');
        await page.locator('.einst-nav-eintrag', { hasText: 'Paket & Abo' }).click();
      } else {
        if (await sichtbar(page, '.einst-nav-liste')) befunde.push('390px: Desktop-Liste statt Auswahl sichtbar');
        if (!(await sichtbar(page, '.einst-schublade-knopf'))) befunde.push('390px: Knopf für die Bereiche nicht sichtbar');
        await inSchublade(page, 'Paket & Abo');
      }
      await ruhe(page, 200);
      if (!(await sichtbar(page, '#settingsAccountSection'))) befunde.push(`${breite}px: „Paket & Abo“ zeigt den Abo-Abschnitt nicht`);
      if (await sichtbar(page, '#settingsProfileSection')) befunde.push(`${breite}px: „Paket & Abo“ zeigt weiterhin Praxisdaten`);
      // Sprung von außen (gehZuEinstellung) muss die Kategorie wechseln
      await page.evaluate(() => window.gehZuEinstellung?.('settingsProfileSection'));
      await ruhe(page, 500);
      if (!(await sichtbar(page, '#settingsProfileSection'))) befunde.push(`${breite}px: gehZuEinstellung öffnet „Allgemein“ nicht`);
      // KI-Bereich zeigt den KI-Abschnitt (Altfehler: offener „Integrationen“-Abschnitt schluckte KI/System/DSGVO)
      if (breite === 1280) await page.locator('.einst-nav-eintrag', { hasText: 'KI-Unterstützung' }).click();
      else await inSchublade(page, 'KI-Unterstützung');
      await ruhe(page, 200);
      if (!(await sichtbar(page, '#settingsKiSection'))) befunde.push(`${breite}px: Bereich „KI-Unterstützung“ zeigt den KI-Abschnitt nicht`);
      // Suche über alle Bereiche
      await page.locator('.einst-suche').fill('datev');
      await ruhe(page, 200);
      if (!(await sichtbar(page, '#settingsDatevSection'))) befunde.push(`${breite}px: Suche „datev“ findet DATEV-Export nicht`);
      if (await sichtbar(page, '#settingsKiSection')) befunde.push(`${breite}px: Suche „datev“ zeigt weiter KI`);
      // Suche über Feldbeschriftungen (Live-Test 23.11.: „iban“ fand nichts)
      await page.locator('.einst-suche').fill('iban');
      await ruhe(page, 200);
      if (!(await sichtbar(page, '#settingsBillingSection'))) befunde.push(`${breite}px: Suche „iban“ findet „Bank & Steuer“ nicht`);
      await page.locator('.einst-suche').fill('');
      await page.evaluate(() => { location.hash = '#settings/dokumentation'; });
      const dokumentation = page.locator('#settingsDokumentationVerweis a');
      await dokumentation.click();
      const eigenerBereich = page.locator('#panel-notizen.active #notizenDokumentation[open]');
      await eigenerBereich.locator('#settingsFormulareSection').waitFor();
      if (!(await eigenerBereich.locator('#settingsLegendeSection').isVisible())) befunde.push(`${breite}px: Fußgrafik-Legende fehlt bei Notizen`);
      if (await page.locator('#panel-settings :is(#settingsFormulareSection, #settingsLegendeSection)').count()) befunde.push(`${breite}px: Praxisformulare sind doppelt eingebunden`);
      if (!(await eigenerBereich.locator('summary').evaluate(el => el === document.activeElement))) befunde.push(`${breite}px: Fokus fehlt nach dem Sprung`);
      await page.goBack();
      await dokumentation.waitFor();
      // Deep-Link
      // „Mein Profil“ (Inhaber): Vor-/Nachname-Felder, oben in „Mein Konto“
      await page.evaluate(() => { location.hash = '#settings/konto'; });
      await ruhe(page, 300);
      if (!(await sichtbar(page, '#settingsMeinProfilSection #meinProfil_vorname'))) befunde.push(`${breite}px: „Mein Profil“ (Inhaber) ohne Vorname-Feld`);
      if (await page.evaluate(() => !!document.getElementById('meinProfil_anzeigename'))) befunde.push(`${breite}px: Inhaber bekommt das Mitarbeiter-Namensfeld (würde Praxisnamen überschreiben)`);
      if (breite === 1280) {
        // Erfolgsweg im echten DOM mit Attrappe (Fixture ist nur lesend): Inhaber-Patch nur Vor-/Nachname, Profil lokal nachgezogen
        const erg = await page.evaluate(async () => {
          const m = await import('/module/mein-profil.js?v=20261124cx1');
          const patches = []; const toasts = []; const profil = { role: 'owner', owner_first_name: 'Ines', owner_last_name: 'Inhaberin', business_name: 'Praxis X' };
          const sb = { from: (t) => ({ update: (p) => ({ eq: async (k, v) => { patches.push({ t, p, k, v }); return { error: null }; } }) }) };
          let nach = 0;
          m.renderMeinProfil({ supabase: sb, profile: () => profil, userId: () => '11111111-1111-4111-8111-111111111111', showToast: (x, y) => toasts.push([x, y]), nachSpeichern: () => { nach++; } });
          document.getElementById('meinProfil_vorname').value = ' Ina ';
          document.getElementById('meinProfilSpeichern').click();
          await new Promise((r) => setTimeout(r, 50));
          return { patches, toasts, profil, nach };
        });
        const p0 = erg.patches[0];
        if (!p0 || p0.t !== 'profiles' || JSON.stringify(Object.keys(p0.p).sort()) !== JSON.stringify(['owner_first_name', 'owner_last_name']) || p0.p.owner_first_name !== 'Ina') befunde.push(`Mein Profil Erfolgsweg: falscher Patch ${JSON.stringify(erg.patches)}`);
        if (erg.profil.business_name !== 'Praxis X' || erg.profil.owner_first_name !== 'Ina' || erg.nach !== 1) befunde.push(`Mein Profil Erfolgsweg: Profil/Neuzeichnen falsch ${JSON.stringify(erg.profil)} nach=${erg.nach}`);
        if (!erg.toasts.some(([x, y]) => /Profil gespeichert/.test(x) && y === 'success')) befunde.push(`Mein Profil Erfolgsweg: keine Bestätigung ${JSON.stringify(erg.toasts)}`);
        // Foto entfernen: Datei im eigenen Ordner löschen, DANN Verweis leeren (Live-Test 24.11.: Datei blieb öffentlich)
        const weg = await page.evaluate(async () => {
          const m = await import('/module/mein-profil.js?v=20261124cx1');
          const schritte = []; const uid = '11111111-1111-4111-8111-111111111111';
          const basis = location.origin + '/storage/v1/object/public/avatars/';
          const profil = { role: 'employee', business_name: 'Mia', avatar_url: basis + uid + '/1732000000000.jpg' };
          const sb = { storage: { from: (b) => ({ getPublicUrl: (pfad) => ({ data: { publicUrl: basis + pfad } }), remove: async (pfade) => { schritte.push(['remove', b, pfade]); return { error: null }; } }) },
            from: (t) => ({ update: (p) => ({ eq: async () => { schritte.push(['update', t, p]); return { error: null }; } }) }) };
          m.renderMeinProfil({ supabase: sb, profile: () => profil, userId: () => uid, showToast: () => {} });
          document.getElementById('meinProfilFotoWeg').click();
          await new Promise((r) => setTimeout(r, 50));
          return { schritte, profil };
        });
        const [s1, s2] = weg.schritte;
        if (!s1 || s1[0] !== 'remove' || s1[1] !== 'avatars' || JSON.stringify(s1[2]) !== JSON.stringify(['11111111-1111-4111-8111-111111111111/profilfoto.jpg', '11111111-1111-4111-8111-111111111111/1732000000000.jpg'])) befunde.push(`Foto entfernen löscht die Datei nicht (${JSON.stringify(weg.schritte)})`);
        if (!s2 || s2[0] !== 'update' || s2[2].avatar_url !== null || weg.profil.avatar_url !== null) befunde.push(`Foto entfernen leert den Verweis nicht nach dem Löschen (${JSON.stringify(weg.schritte)})`);
        await wechsle(page, 'settings'); await ruhe(page, 300);
      }
      await page.evaluate(() => { location.hash = '#settings/abo'; });
      await ruhe(page, 300);
      if (!(await sichtbar(page, '#settingsAccountSection'))) befunde.push(`${breite}px: #settings/abo öffnet „Paket & Abo“ nicht`);
      if (breite === 1280) {
        const imListenfenster = await page.evaluate(() => { const l = document.querySelector('.einst-nav-liste'); const a = l?.querySelector('[aria-current="page"]'); if (!l || !a) return false; const lr = l.getBoundingClientRect(), ar = a.getBoundingClientRect(); return ar.top >= lr.top - 1 && ar.bottom <= lr.bottom + 1; });
        if (!imListenfenster) befunde.push('1280px: aktiver Eintrag „Paket & Abo“ liegt außerhalb des sichtbaren Teils der Navigation');
      }
      // alter Link (bis Phase 7b) wird weitergeleitet
      await page.evaluate(() => { location.hash = '#settings/allgemein'; });
      await ruhe(page, 300);
      if (!(await sichtbar(page, '#settingsProfileSection'))) befunde.push(`${breite}px: alter Link #settings/allgemein landet nicht in „Praxisdaten“`);
      // Gefahrenzone (SaaS-Harness: Löschen vorhanden)
      await page.evaluate(() => { location.hash = '#settings/datenschutz'; });
      await ruhe(page, 300);
      if (!(await sichtbar(page, '.einst-gefahrenzone #dsgvoDeleteBtn'))) befunde.push(`${breite}px: Gefahrenzone mit „Konto & Daten löschen“ nicht sichtbar`);
      // Box-Fall: ohne Lösch-Knopf (dsgvo-client entfernt ihn) — Zone aus, Seite bleibt bedienbar (Review 23.11.: Endlosschleife)
      if (breite === 1280) {
        await page.evaluate(() => document.getElementById('dsgvoDeleteBtn')?.remove());
        const antwort = await Promise.race([
          page.evaluate(() => new Promise((r) => setTimeout(() => r(document.querySelector('.einst-gefahrenzone')?.hidden === true ? 'aus' : 'sichtbar'), 300))),
          new Promise((r) => setTimeout(() => r('haengt'), 5000)),
        ]);
        if (antwort !== 'aus') befunde.push(`Box-Fall Gefahrenzone ohne Knopf: ${antwort === 'haengt' ? 'Seite hängt (Endlosschleife)' : 'Zone bleibt sichtbar'}`);
        if (antwort === 'haengt') throw new Error('Seite hängt — Probe abgebrochen');
      }
      // Verweis „Auch hier einstellen“ springt in den Arbeitsbereich
      await page.evaluate(() => { location.hash = '#settings/termine'; });
      await ruhe(page, 300);
      const vk = page.locator('#settingsVerweis-termine [data-panel="hours"]');
      if (!(await vk.isVisible())) befunde.push(`${breite}px: Verweis „Öffnungszeiten“ fehlt in „Termine“`);
      else {
        await vk.click(); await ruhe(page, 500);
        const aktiv = await page.evaluate(() => { const p = document.getElementById('panel-hours'); return !!p && (p.classList.contains('active') || getComputedStyle(p).display !== 'none'); });
        if (!aktiv) befunde.push(`${breite}px: Verweis öffnet „Öffnungszeiten“ nicht`);
        await wechsle(page, 'settings'); await ruhe(page, 400);
      }
      const quer = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      if (quer) befunde.push(`${breite}px: horizontales Scrollen`);
    } finally {
      sauber = konsoleAuswerten(konsole, `einstellungen-nav ${breite}px`) && sauber;
      await kontext.close();
    }
  }
  // Sprünge aus anderen Bereichen (Regression 23.11.2026): Ziel muss sichtbar UND im Bild sein, Feld fokussiert.
  {
    const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1280, hoehe: 900, rolle: 'owner' });
    const konsole = konsoleBeobachten(page);
    const imBild = (id) => page.evaluate((i) => { const e = document.getElementById(i); if (!e || !e.getClientRects().length || getComputedStyle(e).display === 'none') return false; const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }, id);
    try {
      await wechsle(page, 'settings'); await ruhe(page, 600);
      // a) „Was fehlt noch?“ im Briefkopf: jeden Link prüfen, der in einen ANDEREN Bereich zeigt
      // Liste „Was fehlt noch?“ entsteht erst, wenn „Briefkopf & Belege“ sichtbar ist
      await page.evaluate(() => { location.hash = '#settings/briefkopf'; }); await ruhe(page, 500);
      const links = await page.evaluate(() => [...document.querySelectorAll('#settingsBrandingSection [data-sprung]')].map((a) => ({ ziel: a.dataset.sprung, feld: a.dataset.feld || '' })));
      let geprueft = 0;
      for (const l of links) {
        await page.evaluate(() => { location.hash = '#settings/briefkopf'; });
        await ruhe(page, 250);
        const link = page.locator(`#settingsBrandingSection [data-sprung="${l.ziel}"][data-feld="${l.feld}"]`).first();
        if (!(await link.isVisible())) continue;
        await link.click(); await ruhe(page, 700);
        geprueft++;
        if (!(await imBild(l.ziel))) befunde.push(`„Was fehlt noch?“ → ${l.ziel}: Ziel nicht sichtbar/im Bild`);
        if (l.feld) {
          const fokus = await page.evaluate(() => document.activeElement?.id || '');
          if (fokus !== l.feld) befunde.push(`„Was fehlt noch?“ → ${l.ziel}: Feld ${l.feld} nicht fokussiert (aktiv: ${fokus || '—'})`);
        }
      }
      console.log(`Sprünge „Was fehlt noch?“ geprüft: ${geprueft}`);
      if (!geprueft) befunde.push('„Was fehlt noch?“: kein Sprung-Link im Szenario — Probe greift nicht');
      // b) Einrichtungsring (Kopfzeile): jeden offenen Punkt anklicken
      await wechsle(page, 'overview'); await ruhe(page, 400);
      const ringZiele = await page.evaluate(() => [...document.querySelectorAll('#einrichtungPopover [data-ziel]')].map((b) => b.dataset.ziel));
      let ring = 0;
      for (const ziel of [...new Set(ringZiele)]) {
        await wechsle(page, 'overview'); await ruhe(page, 300);
        const knopf = page.locator('#einrichtungRing, [aria-controls="einrichtungPopover"]').first();
        if (!(await knopf.isVisible().catch(() => false))) break;
        await knopf.click(); await ruhe(page, 200);
        await page.locator(`#einrichtungPopover [data-ziel="${ziel}"]`).first().click(); await ruhe(page, 800);
        ring++;
        if (!(await imBild(ziel))) befunde.push(`Einrichtungsring → ${ziel}: Ziel nicht sichtbar/im Bild`);
      }
      console.log(`Sprünge Einrichtungsring geprüft: ${ring}`);
    } finally {
      sauber = konsoleAuswerten(konsole, 'einstellungen-nav Sprünge') && sauber;
      await kontext.close();
    }
  }
  // Mitarbeiter (Melih 23.11.2026): Einstellungen erreichbar, nur persönliche Abschnitte
  {
    const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1280, hoehe: 900, rolle: 'employee' });
    const konsole = konsoleBeobachten(page);
    try {
      await wechsle(page, 'settings'); await ruhe(page, 600);
      const aktiv = await page.evaluate(() => document.getElementById('panel-settings')?.classList.contains('active') || getComputedStyle(document.getElementById('panel-settings')).display !== 'none');
      if (!aktiv) befunde.push('Mitarbeiter: Einstellungen nicht erreichbar');
      await page.locator('.einst-nav').waitFor({ state: 'attached', timeout: 8000 });
      const bereiche = await page.locator('.einst-nav-eintrag').allTextContents();
      for (const verboten of ['Praxisdaten', 'Rechnung', 'Krankenkasse', 'Buchhaltung', 'System', 'Termine & Online-Buchung', 'Ärzte', 'Team', 'Paket & Abo', 'Behandlung & Dokumentation']) if (bereiche.includes(verboten)) befunde.push(`Mitarbeiter sieht Bereich „${verboten}“`);
      if (!bereiche.includes('Mein Konto')) befunde.push(`Mitarbeiter sieht „Mein Konto“ nicht (${bereiche.join(', ')})`);
      await page.evaluate(() => { location.hash = '#settings/konto'; }); await ruhe(page, 300);
      const name = await page.evaluate(() => document.getElementById('meinProfil_anzeigename')?.value ?? null);
      if (name === null || !(await sichtbar(page, '#settingsMeinProfilSection'))) befunde.push('Mitarbeiter: „Mein Profil“ mit Namensfeld fehlt');
      else if (!name.trim()) befunde.push('Mitarbeiter: Namensfeld in „Mein Profil“ nicht vorbefüllt');
      if (await page.evaluate(() => !!document.getElementById('meinProfil_vorname'))) befunde.push('Mitarbeiter bekommt Inhaber-Felder');
      // Speichern: genau ein update auf profiles + Bestätigung
      const vorher = await page.evaluate(() => (window.__rsFixture?.writes || []).length);
      await page.fill('#meinProfil_anzeigename', 'Mia M. (Probe)');
      await page.click('#meinProfilSpeichern'); await ruhe(page, 500);
      const neu = await page.evaluate((v) => (window.__rsFixture?.writes || []).slice(v), vorher);
      if (!neu.some((w) => w.tabelle === 'profiles' && w.art === 'update')) befunde.push(`Mitarbeiter: „Mein Profil“ speichert nicht (${JSON.stringify(neu)})`);
      if (neu.some((w) => w.tabelle !== 'profiles')) befunde.push(`Mitarbeiter: „Mein Profil“ schreibt in fremde Tabellen (${JSON.stringify(neu)})`);
      // Fixture ist absichtlich nur lesend (RS_READONLY) → der Fehlerweg muss sauber melden, Knopf wieder frei
      const meldung = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent || '').join(' | '));
      if (!/Profil konnte nicht gespeichert werden/.test(meldung)) befunde.push(`Mitarbeiter: Fehlerweg ohne verständliche Meldung (${meldung})`);
      if (await page.evaluate(() => document.getElementById('meinProfilSpeichern')?.hasAttribute('disabled'))) befunde.push('Mitarbeiter: Speichern-Knopf bleibt nach Fehler gesperrt');
      await page.locator('.einst-suche').fill('a');
      await ruhe(page, 200);
      for (const id of ['settingsProfileSection', 'settingsBillingSection', 'settingsBrandingSection', 'settingsDsgvoSection']) if (await sichtbar(page, '#' + id)) befunde.push(`Mitarbeiter sieht ${id}`);
      await page.locator('.einst-suche').fill('iban');
      await ruhe(page, 200);
      if (await sichtbar(page, '#settingsBillingSection')) befunde.push('Mitarbeiter findet über die Suche „iban“ die Bankdaten');
      await page.locator('.einst-suche').fill('passwort');
      await ruhe(page, 200);
      const pw = await page.evaluate(() => [...document.querySelectorAll('.settings-section-title[data-i18n="set_password"]')].some((t) => t.closest('.settings-section').getClientRects().length > 0));
      if (!pw) befunde.push('Mitarbeiter findet „Passwort“ nicht');
    } finally {
      sauber = konsoleAuswerten(konsole, 'einstellungen-nav Mitarbeiter') && sauber;
      await kontext.close();
    }
  }
} finally { await browser.close(); await server.stop?.(); server.close?.(); }

console.log(JSON.stringify({ befunde }));
if (befunde.length || !sauber) { for (const b of befunde) console.error('FAIL:', b); process.exitCode = 1; }
else console.log('PASS: Einstellungen-Navigation Desktop + 390 px');
