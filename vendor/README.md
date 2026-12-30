# vendor/ — yerel kopyalar, CDN yok

Buradaki dosyalar tarayıcıya **kendi sunucumuzdan** gider. Daha önce
`https://esm.sh/...` üzerinden çekiliyorlardı; Konsey 2026-08-13 kararıyla
(S3) yerelleştirildi.

## Neden

`legal-de`, Art. 32(1)(b)+(c) DSGVO gerekçesiyle bunu **bu haftaya** çekti:

- **Verfügbarkeit** — CDN düşerse dashboard hiç açılmaz. Hasta verisi işleyen
  bir uygulamanın çalışabilirliği üçüncü tarafa bağlı olamaz.
- **Integrität** — CDN ele geçirilirse tarayıcıda keyfi kod çalışır ve
  oturumdaki **tüm hasta verisine** erişir. Klasik tedarik zinciri riski.
- İkincil: LG München I, 20 O 14368/19 (Google Fonts) analojisi — yerel
  barındırma mümkünken üçüncü tarafa IP aktarımı `berechtigtes Interesse`
  ile örtülemez.

Ayrıca **on-premise için sert şart**: müşterinin kendi sunucusunda çalışan
imajda tek bir dış runtime çağrısı kalamaz, yoksa "Ihre Daten bleiben auf
Ihrem Server" iddiası UWG §5 ve §434 BGB açar.

## Dosyalar

| Dosya | Kaynak | Nerede kullanılıyor |
|---|---|---|
| `supabase-js.js` | `@supabase/supabase-js@2.112.3` | ~12 sayfa/modül (`createClient`; güncel liste: `grep -rl vendor/supabase-js`) |
| `node-forge.js` | `node-forge@1.4.0` | `dashboard.js` → `loadForge()`, §302 PKCS#7 imzalama (tembel yüklenir) |
| `fullcalendar/index.global.min.js` | `fullcalendar@6.1.11` (Standard, MIT — 05.10.2026 Premium/Scheduler entfernt: NonCommercial-Key, legal-de; sha256 8b8bc35b…d481, jsDelivr = unpkg) | `kalender.html` |
| `fullcalendar/locales-all.global.min.js` | `@fullcalendar/core@6.1.11` | `kalender.html` |
| `cropperjs/cropper.min.js` + `.css` | `cropperjs@1.6.1` (cdnjs → 27.08.2026) | `dashboard.html` (cropper `<link>`/`<script>`) → Logo/Profilbild zuschneiden (`dashboard.js`, `new Cropper(`) |
| `zxing.js` | `@zxing/library@0.21.3`, npm + esbuild, pure JavaScript | `module/rezept-barcode-scan.js`, yerel PDF417 |
| `qrcode.js` | `@zxing/library@0.21.3` (yalnız QRCodeWriter, derin esm yolları — 68 KB), `node tools/vendor/build-qrcode.mjs` | `module/qr-svg.js` → Einstellungen „App für Mitarbeiter“ (22.10.2026, onprem O-214); lisans `zxing.LICENSE` |
| `pdfjs/pdf.mjs` + `pdfjs/pdf.worker.mjs` | `pdfjs-dist@4.10.38`, npm build çıktılarının birebir kopyası | aynı tarayıcı modülü, PDF sayfalarını yerelde render eder |
| `umami-tracker.js` | Mevcut Umami örneğinin `https://analytics.infinitymade.de/script.js` çıktısı, 21.12.2026; MIT lisansı `umami-tracker.LICENSE` | `cookie-consent.js` onaydan sonra Praxura’nın açık tanıtım ve demo görüşmesi sayfalarında yükler |

`umami-tracker.js` SHA-256 değeri `be444c289ac019af8486b50fe2bbf2fdb2890812fb945dc78940b6781a68ac52`.

### M3 — Barcode / PDF (07.10.2026)

```bash
node tools/vendor/build-barcode.mjs
```

Sürümler `package.json` ve lock dosyasında sabit. Çıktı commit edilir; müşteride npm,
CDN veya WASM gerekmez. PDF worker aynı origin'den gelir. `isEvalSupported:false`,
harici font/CMap yolu yok. Tarayıcı CSP'sine `unsafe-eval` eklenmedi.

Lisans dosyaları: `zxing.LICENSE` (paketin LICENSE metni Apache-2.0; npm metadata'sı
MIT yazıyor — dağıtımda gerçek LICENSE korunuyor), `zxing-ts-custom-error.LICENSE`
(MIT), `pdfjs/LICENSE` (Apache-2.0). PDF standart fontları da yereldir:
`pdfjs/standard_fonts/LICENSE_FOXIT` (BSD koşulları) ve `LICENSE_LIBERATION`
(SIL OFL 1.1), paket içinden değiştirilmeden kopyalanır. `ts-custom-error` sürümü lock dosyasında.

SHA-256:

```text
20935d8bbdb7432ac3f3a88308a3e8d85592316cde99925e0507bc8dd5efbe0b  zxing.js
27fc2a057a00f92a4334ad06e17dbd7259912954e9fb7f76400bcca5fd190a9c  pdfjs/pdf.mjs
1baa1844c89c80a5b2797c916e75ab29254be46d8e9cb53cb6364d7aad84be36  pdfjs/pdf.worker.mjs
```

Build aynı zamanda kanonik `module/podologie-heilmittel-position.js` dosyasını
`api-backend/lib/` içine byte-identik kopyalar. API Docker context'i yalnız
`api-backend/` içerir; dışarı import yapılamaz. Sync testi `npm test` içinde.

Sentetik kabul sayfası: `tools/browser-probe/rezept-barcode-probe.html`.
`npm run probe` bu sayfayı gerçek dashboard maskesiyle sınar ve bütün dış
origin'leri engeller. Fixture üretimi: `tools/browser-probe/m3-fixtures.py`
(`pdf417gen==0.8.1`, `reportlab==4.4.10`, Pillow; gerçek hasta verisi yok).
Fiziksel telefon kamerası ve gerçek kutu sertifikası bu testin kapsamı dışında.

### Lokale Texterkennung für Muster 13 (30.11.2026)

`rezept-ocr/` enthält den von Praxura gebündelten Worker aus
`tesseract-wasm@0.11.0`, dessen zwei unveränderte WASM-Dateien (`tesseract-core.wasm`
mit SIMD, sonst `tesseract-core-fallback.wasm`; das Gerät entscheidet) und
`deu.traineddata` aus [tessdata_fast 4.1.0](https://github.com/tesseract-ocr/tessdata_fast/tree/4.1.0).
Asset-Downloads erfolgen nur beim ersten Rasterbild, über dieselbe Origin.
Der Worker erhält Pixel und Bibliotheksdaten per Buffer. Seine eigene CSP
erlaubt WASM und sperrt Netzwerkzugriffe.

Reproduktion nach `npm ci`: `npm pack tesseract-wasm@0.11.0` in einem
temporären Verzeichnis ausführen und das Paket dort entpacken. Aus dem
Repository das Bundle bauen und beide WASM-Dateien unverändert kopieren:

```bash
node tools/vendor/build-rezept-worker.mjs <tesseract-wasm/package> <zxing-wasm/package> <onnxruntime-web/package>
```

SHA-256 der ausgelieferten Dateien:

```text
bc215702bd25ba2eb655c1946c69c815bbb02aa04e7b8ed476df62c05c8045be  worker.js
a2384e99b5ad92a918db202b30eb20c1e34f739e60ba2168805ae55eb7180e43  leser.js
38d123a21b7a0f2eecb2debdf3fbe78867a5a5952cdecd6cbf2f7615c4f91db8  barcode.js
98354cd653ca45dd875673c34ab4b0e995672f3eda758d6ab79a1ed8b77811f1  zxing-reader.wasm
94d9ce820d31a75814d0b4e5d099405b8738b11633bcef8c0d078a53b2b1ded2  tesseract-core-fallback.wasm
3822dc6ee83d507f2bd2f83b97a3dd5dabf3ea71a9836d951602c9054615137e  tesseract-core.wasm
19d219bbb6672c869d20a9636c6816a81eb9a71796cb93ebe0cb1530e2cdb22d  deu.traineddata
```

Buildgrundlage für die WASM-Datei:
[tesseract-wasm v0.11.0](https://github.com/robertknight/tesseract-wasm/tree/v0.11.0)
und dessen `third_party_versions.mk` für Tesseract, Leptonica und Emscripten.

Seit dem 30.12.2026 liest derselbe Worker auch PDF417 von Handyfotos: `barcode.js` und
`zxing-reader.wasm` stammen aus `zxing-wasm@3.1.9` (MIT, enthält ZXing-C++, Apache-2.0),
geladen erst beim ersten Foto. Die CDN-Voreinstellung der Bibliothek entfernt das Buildskript.
Aufrufer: `module/barcode-stark.js`. `zxing.js` bleibt für PDF und laufendes Kamerabild.

Seit dem 30.12.2026 liest zuerst `leser.js` das Foto: `onnxruntime-web@1.31.1` (MIT, nur CPU) mit den
Modellen PP-OCRv6 small (Apache-2.0). Tesseract springt ein, wenn dieser Leser nicht startet. Die vier großen Dateien
liegen in `modelle/rezept/` und dürfen im Browser ein Jahr liegen bleiben. Wer eine ändert, ändert auch
`MODELLE` in `module/rezept-leser.js`; `module/rezept-leser.test.js` prüft das. Herkunft und SHA-256:
`onprem/NOTICE-QUELLEN.txt`.

Die Lizenztexte liegen unter `rezept-ocr/` und gesammelt in `LICENSES.txt`.

### Cropper.js

Cropper.js de global (UMD) script'tir. cdnjs'ten indirilen iki dosyanın
sha256'sı **bağımsız ikinci bir kaynakla** (unpkg, yani npm artefaktının kendisi)
karşılaştırıldı ve birebir aynı çıktı — indirilen şeyin gerçekten yayınlanmış
sürüm olduğu böyle doğrulandı, "indirdim, çalışıyor" ile değil:

```
sha256  cropper.min.js   b20765dff4a5c832a07a5e86d2f46d429ba60024b2c8a0a746d7f5ef5eaad33c
sha256  cropper.min.css  f7f61b6cc4219716618f8295502eadf36f9612f4a4a8fadfce9d165bd58dbac4
```

MIT lisans başlığı iki dosyada da **korundu** — silinmesi UrhG/MIT NOTICE
yükümlülüğünü ihlal ederdi. Aynı işlemde `cdnjs.cloudflare.com`
`vercel.json`'daki CSP'nin **hem `script-src` hem `style-src`** yönergesinden
çıkarıldı; yoksa kapı açık kalır ve yerelleştirme yalnız kâğıt üzerinde olurdu.

FullCalendar dosyaları global (UMD) script'tir, ESM değil — paketlemeye gerek
yok, jsDelivr'deki dosyanın birebir kopyasıdır. Dış referans içermedikleri
doğrulandı.

> ⚠️ **`esm.sh` aramak yetmez.** `attendance.js` Supabase'i
> `cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm` üzerinden çekiyordu ve ilk
> taramada bu yüzden kaçtı. Yeni bir CDN aramasında **host adı değil kalıp**
> aranır: `grep -rnE "https?://[a-z0-9.-]+/.*\.(js|mjs)"`.

`ops/vendor/supabase-js.js` bunun kopyasıdır — Ops-Dashboard **ayrı bir Vercel
projesi** olduğu için `../vendor` yolunu göremez.

## Nasıl üretildi / nasıl güncellenir

Bu bir build adımı **değildir** — çıktı depoda durur, tarayıcı doğrudan onu
alır. Aşağıdaki komutlar yalnızca sürüm yükseltirken elle çalıştırılır.

```bash
npm install --save-dev @supabase/supabase-js@<sürüm> node-forge@<sürüm> esbuild

npx esbuild tools/vendor/supabase-entry.js \
  --bundle --format=esm --platform=browser --target=es2020 \
  --minify --legal-comments=eof --outfile=vendor/supabase-js.js

npx esbuild tools/vendor/forge-entry.js \
  --bundle --format=esm --platform=browser --target=es2020 \
  --minify --legal-comments=eof --outfile=vendor/node-forge.js

cp vendor/supabase-js.js ops/vendor/supabase-js.js
```

Sonra çağrı yerlerindeki `?v=YYYYMMDD` sürümünü **yükselt** (cache busting).

> **`--legal-comments=eof` (K2b.16, 08.10.2026):** önceden `none` idi — esbuild
> `/*! … */` lisans yorumlarını silerdi. Ölçüldü: supabase-js 2.112.3 ve
> node-forge 1.3.1'de `none` ile `eof` **birebir aynı** çıktı veriyor (bu iki
> sürümde korunacak yorum yok; depodaki dosyalar aynı komutla bit bit yeniden
> üretildi). Yine de `eof` kalır: ileride yorum taşıyan bir sürüm gelirse silinmez.
> Lisans METİNLERİ ayrıca `vendor/LICENSES.txt` ve `onprem/NOTICE.md` (+ `onprem/NOTICE-QUELLEN.txt`) içinde verilir (MIT/BSD şartı).

### ⚠️ Düz indirme çalışmaz

`curl https://esm.sh/@supabase/supabase-js@2 -o vendor/supabase-js.js` **kırık
bir dosya üretir.** esm.sh 178 baytlık bir yönlendirme parçası döner; içindeki
`/node/process.mjs` gibi göreli import'lar zincirleme devam eder
(`process → events → tty`). Bu yüzden npm paketinden esbuild ile paketliyoruz.

## Doğrulama

Yükseltmeden sonra ikisi de çalıştırılır:

```bash
# 1) Dış import kalmamış olmalı — çıktı BOŞ olmalı
grep -oE 'from"[^"]+"|import\("[^"]+"\)' vendor/supabase-js.js | sort -u

# 2) Duman testi
node -e "import('./vendor/supabase-js.js').then(m=>console.log(typeof m.createClient))"
node -e "import('./vendor/node-forge.js').then(m=>console.log(typeof (m.default||m).pkcs7))"
```

Son olarak **airgap testi**: tüm üçüncü-parti host'lar bloklanıp uygulama yine
de açılmalı. Bu, on-prem release checklist'inin zorunlu maddesidir.

```bash
for h in "https://esm.sh/**" "https://cdn.jsdelivr.net/**" \
         "https://cdnjs.cloudflare.com/**" "https://js-de.sentry-cdn.com/**" \
         "https://browser.sentry-cdn.com/**" "https://fonts.googleapis.com/**" \
         "https://fonts.gstatic.com/**" "https://fast.wistia.net/**"; do
  playwright-cli -s=praxura route "$h" --status=404
done
playwright-cli -s=praxura goto "https://app.praxura.de/login.html"
playwright-cli -s=praxura console          # ölçüt: uygulamayı durduran hata YOK
```

### Sonuç — 2026-08-14

| | |
|---|---|
| `login.html` | ✅ açıldı, giriş formu render oldu |
| `dashboard.html` | ✅ `dashboard.js` çalıştı, oturumsuz olduğu için login'e yönlendirdi |
| `vendor/supabase-js.js` | ✅ `createClient: function` |
| `vendor/node-forge.js` | ✅ `pkcs7 · pki · asn1` |
| `vendor/fullcalendar/…` | ✅ `FullCalendar.Calendar: function` |
| Konsol | **tek hata:** Sentry loader 404 |

**Bulgu:** Sentry loader artık açılış yolundaki **son dış runtime bağımlılığı.**
Bloklandığında uygulama çalışmaya devam ediyor (ölümcül değil), ama on-prem
imajında bu satırın da gitmesi gerekiyor — `legal-de`'nin sert şartı "tek bir
dış runtime çağrısı kalamaz" diyor. Ayrı kart: *"Sentry CDN loader — on-prem'de
kapatılmalı."*

> ✅ **Güncel durum:** bu bulgu giderildi — Sentry loader'ı artık `sentry-init.js` çalışma anında yükler ve yalnız `/api/config` `telemetryEnabled === true` ise (SaaS); kutuda tek istek yoktur (O-06). Yukarıdaki tablo 2026-08-14 ölçümüdür, tarihsel.

## Kapsam dışı kalanlar

Kapatılanlar: **esm.sh** (supabase-js, node-forge) ve **jsDelivr**
(FullCalendar, `attendance.js`'in Supabase'i).

Hâlâ dışarıdan gelenler — ayrı kartları var:

| Ne | Nerede | Not |
|---|---|---|
| **Sentry loader** | `sentry-init.js` (`js-de.sentry-cdn.com`) | SaaS'ta yüklenir; kutuda `telemetryEnabled=false` → tek istek yok (O-06, `sentry-init.js` başlık yorumu) |
| ~~**Google Fonts**~~ | — | ✅ **KAPANDI.** Fontlar `fonts/system-fonts.css` ile self-hosted; 27.08.2026'da CSP'den de çıkarıldı (`style-src`/`font-src`). Kodda tek referans kalmadı — tarandı. |
| **Wistia** | `index.html` (`data-wistia` yer tutucuları) | `legal-de` 27.08.2026: Wistia player boot'ta **localStorage okuyor** → § 25 Abs. 1 TDDDG Einwilligung gerektiriyor. Uygulandı: iki tıkla (Zwei-Klick) yer tutucu, tıklamadan Wistia'ya tek bayt gitmez; `datenschutz.html#wistia` bölümü yazılı. `cookie-consent.js` beyanıyla uyumun son doğrulaması `legal-de`'de. |
| **Stripe** | ödeme | **Yerelleştirilemez ve gerekmez** — PCI gereği Stripe'ın kendi alanından yüklenmek zorunda |
