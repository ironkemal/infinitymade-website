import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pruefeAnfrageDokument,
  anfrageDokumentPfad,
  bereinigeDateiname,
  MAX_DOKUMENT_BYTES,
} from './anfrage-dokument.js';

const PDF_BUF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
const JPG_BUF = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01]);
const PNG_BUF = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D]);
const WEBP_BUF = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);

test('pruefeAnfrageDokument: null/undefined ist leer und ok', () => {
  assert.deepEqual(pruefeAnfrageDokument(null), { ok: true, leer: true });
  assert.deepEqual(pruefeAnfrageDokument(undefined), { ok: true, leer: true });
});

test('pruefeAnfrageDokument: akzeptiert PDF, JPG, PNG, WebP anhand Magic Bytes', () => {
  for (const [buf, ext, ct] of [
    [PDF_BUF, 'pdf', 'application/pdf'],
    [JPG_BUF, 'jpg', 'image/jpeg'],
    [PNG_BUF, 'png', 'image/png'],
    [WEBP_BUF, 'webp', 'image/webp'],
  ]) {
    const res = pruefeAnfrageDokument({
      dataBase64: `data:${ct};base64,${buf.toString('base64')}`,
      filename: `rezept.${ext}`,
    });
    assert.equal(res.ok, true);
    if (res.ok && !res.leer) {
      assert.equal(res.ext, ext);
      assert.equal(res.contentType, ct);
      assert.equal(res.dateiname, `rezept.${ext}`);
    }
  }
});

test('pruefeAnfrageDokument: lehnt HTML/SVG/Skripte trotz falscher Endung ab', () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const res = pruefeAnfrageDokument({
    dataBase64: svg.toString('base64'),
    filename: 'rezept.pdf',
  });
  assert.equal(res.ok, false);
});

test('pruefeAnfrageDokument: lehnt Dateien über 5 MB ab', () => {
  const big = Buffer.alloc(MAX_DOKUMENT_BYTES + 16, 0x41);
  big.write('%PDF-1.4');
  const res = pruefeAnfrageDokument({ dataBase64: big.toString('base64'), filename: 'gross.pdf' });
  assert.equal(res.ok, false);
});

test('bereinigeDateiname und anfrageDokumentPfad entfernen Pfad-Traversal und nutzen Tenant-Präfix', () => {
  assert.equal(bereinigeDateiname('../../etc/passwd<script>.pdf', 'pdf'), 'passwdscript.pdf');
  assert.equal(bereinigeDateiname('', 'jpg'), 'arztmeldung.jpg');
  assert.equal(anfrageDokumentPfad('owner-1', 'req-2', 'pdf'), 'owner-1/anfragen/req-2.pdf');
});
