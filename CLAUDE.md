# Praxura — Proje Kuralları

> Yalnız koddan çıkarılamayan bilgi. Eski uzun sürüm (gerekçeler, tarihçe):
> `archive/CLAUDE_MD_2026-12-04.md`. Bu dosyaya sayı yazılmaz — sayımlar üreticilerde.

## Ürün
- Praxura: Almanya'da **yalnız Heilmittel praxis'leri** (Physio · Ergo · Logopädie · Podologie)
  için praxis yazılımı. Doktor/diş hekimi/kuaför/diğer sektörler kapsam dışı.
- Eski adı InfinityMade (genel KOBİ, 2026-06'da bırakıldı) — ürün için "InfinityMade" eskidir.
  Ama backend/n8n/status kasten hâlâ `n8n.infinitymade.de`'de. Sözleşme tarafı:
  **Yavuz Kemal Demir** (Kleingewerbe, Siegburg); "InfinityMade" yalnız adın yanında iş adı.
- Domainler: pazarlama `praxura.de` · uygulama `app.praxura.de` · backend
  `https://n8n.infinitymade.de/api` · ödeme `pay.praxura.de`. `infinitymade.de` ayrı repo.
- Durum: beta, ödeyen müşteri yok. Satılan tek ürün kutu ("Praxura Lokal"); **SaaS satılmaz**
  (K1). Aşağıdaki bulut yığını bugün çalışan sistemdir, satılan ürün değil.
- **Fiyat henüz belirlenmedi.** Stripe/`pricing.js` rakamları yer tutucu. Belgeye/metne fiyat
  rakamı yazılmaz, fiyata dayalı hesap (birim ekonomi, başabaş) yapılmaz.

## Yığın
- Frontend: vanilla HTML/CSS/JS (ES modules). praxura.de/www ve ops kendi sunucumuz kobi'de (`hosting/`);
  app/admin ve `api/` fonksiyonları şimdilik Vercel'de. Ana uygulama `dashboard.html` + `dashboard.js`.
- Backend: Express, `api-backend/`, Hetzner VPS'te Docker. Container adı `calendar-api` yanıltıcı —
  bütün backend odur. `node start.mjs` (cluster) ile açılır; PM2 yok.
- DB/Auth: Supabase `njvuclullotbksskpwgk`. Hasta tablosu **`leads`** (`patients` değil).
  SQL yazmadan önce `db/README.md`.
- AI: Azure OpenAI doğrudan, tek kapı `api-backend/ai/ki-gateway.js`. Rezept OCR kapalı
  (503 `AI_OCR_DISABLED`). Kutuda `AI_MODE` varsayılan `aus`; jeton modu yazıldı, açılmadı (O-169).
- Stripe **LIVE** (gerçek ödeme). Mail: nodemailer + SMTP — Resend/Postmark kullanılmaz.

## Deploy
- `git push` main → Vercel (app/admin) + image build'ler → VPS (Watchtower) ve kobi (praxura.de, ops) ~60 sn'de yenilenir.
  Push = canlı; yarım iş push edilmez. Bozuk image da 60 sn'de canlıdadır.
- Host'a dosya kopyalamak (WinSCP) işe yaramaz — kod image içinde.
- SSH/VPS ayrıntısı `INFRASTRUCTURE.md`'de (gitignore'lu). Depo **public**: bu dosyaya SSH,
  host yolu, anahtar yazılmaz.
- `git push` ana context'te, ön planda — subagent/arka planda credential manager'a erişemez, asılı kalır.

## Env tuzakları (uzak env, hiçbir kapı göremez)
- Anahtar adı `SUPABASE_SERVICE_ROLE_KEY` (`SUPABASE_SERVICE_KEY` prod'u crash-loop'a soktu).
- Vercel `NEXT_PUBLIC_URL` set edilmişse tam `https://app.praxura.de` olmalı.
- ⛔ `PUBLIC_API_BASE` (Vercel) **set edilmez** — yanlış değer bütün trafiği yanlış backend'e yollar (O-54).
- ⛔ `SETUP_TOKEN` SaaS VPS'te **set edilmez** — canlıda owner-yaratma ucunu açar (O-66/O-67).

## Git
- Doğrudan `main` üzerinde çalışılır, feature branch açılmaz (Melih kararı) — kullanıcı
  belirli bir iş için açıkça istemedikçe.
- 🚩 **[AUTO-COMMIT]** Bitmiş, testi geçen her adımdan sonra sormadan commit (`git add <dosya>`,
  `-A` değil). Başta ve sonda `git fetch && git status -sb`; geride ise önce `git pull --rebase`.
  Commit'e girmez: `Claude outputs/`, log, sır, başka oturumun yarım işi.
- Bir kez: `git config core.hooksPath .githooks` (pre-commit bütün kapıları ve fonksiyon
  haritası tazelemesini çalıştırır).

## Şema
- Sıra bağlayıcı: (1) `api-backend/db/migrations/NNNN_ad.sql` yaz → (2) aynı commit'te
  `db/SCHEMA.sql` + `db/SCHEMA-RLS.sql` tazele → (3) MCP ile canlıya uygula.
  Yalnız MCP ile yapılan değişiklik müşteri kutusuna hiç ulaşmaz.
- `0000_baseline.sql` canlıda çalıştırılmaz. Uygulanmış migration değiştirilmez (runner SHA-256
  tutar) — düzeltme yeni dosyayla. Kolon silme/yeniden adlandırma iki adımda (`:beta` ve
  `:stable` aynı anda canlı).
- `supabase/migrations/` arşivdir; `supabase/functions/` (Fahrtenbuch Edge Functions) **CANLI**.
- Döküm yalnız yapı içerir, tek satır veri yok (public repo).
- Yeni tablo: aynı commit'te `db/REGISTER.md` kaydı; kişisel veri taşıyorsa
  `api-backend/dsgvo/klassifikation.js`'e de. Auth kullanıcısı asla silinmez (CASCADE kilitli
  veriyi götürür) — banlanır; saklama zorunlu veri `aufbewahrung_sperre` ile kilitlenir.
- "Tablo kullanılmıyor" hükmü dört kaynak birden boşsa verilir: kod + ham grep +
  `SCHEMA-RLS.sql` (trigger/policy/RPC) + `klassifikation.js`. Tuzaklar: `nummernkreise` yalnız
  trigger'dan · `icd10_titles` yalnız `search_diagnosen()` RPC'sinden · `demo_bookings` PostgREST
  yolu · `heilmittel_position` aynı zamanda kolon adı · `"fußstatus"` ASCII değil.
- Bütün Verordnung'lar tek tablo `prescriptions` (`therapie_bereich` ayırır; podoloji sınır modülü
  `module/verordnung-topf.js`). İkinci Rezept/Verordnung tablosu açılmaz.
- Owner seviyesi ayar `profiles`'a yazılır, `businesses`'a değil (tek-praxis owner'da `businesses` kaydı yok).
- `sql-melih/` canlı iş kuyruğu (Melih'in SQL'i) — onunla koordine etmeden dokunulmaz.
- Ops-Dashboard ayrı Supabase projesi (`farkaejociddtgqkusvm`); Supabase MCP ürün projesine
  bağlı, ops'a MCP ile SQL çalıştırılmaz.

## Mimari korkuluklar
- **G8 — On-Prem uyumluluğu:** buluta yeni zincir eklenmez — yeni Vercel fonksiyonu, Supabase
  cloud-only özellik, üçüncü-parti CDN script'i, n8n workflow'u yok. Yeni HTTP ucu →
  `api-backend/server.js`.
- Vercel planı en fazla 12 serverless fonksiyon, `api/` sınırda (`api/_lib/` sayılmaz).
  Mecburen Vercel'de olacaksa var olan fonksiyona `?action=`.
- Kütüphaneler `vendor/`'dan; CDN'e dönmek yasak.
- n8n kutu paketine girmez (lisans, K8). Kodda tek n8n bağı env-guard'lı `N8N_WEBHOOK_URL`.
- Dış çağrı · şema · env var · zamanlanmış iş · sabit adres · yetki kontrolü yazmadan önce `onprem`'e sor.
- WhatsApp/Twilio/AI resepsiyonist kalıcı rafta: pazarlamada kullanılmaz,
  `business_lookup_for_twilio` RPC'sine dokunulmaz.
- **Yayın yüzeyi:** `.vercelignore` klasör bazlı. Yayına girmeyecek yeni klasör aynı commit'te
  eklenir (ölçüt runtime).

## Frontend
- `dashboard.js` büyümez (kapı: `tools/.dashboard-baseline`). Yeni kod `module/<alan>.js` + tek
  `import`. Göç tek yönlü: modülden `dashboard.js`'e geri taşınmaz.
- Var olanı kullan: `katalog-suche.js` · `patient-suche.js` · `calendar-widget.js`; `<datalist>`
  yok. Sidebar modülü `nav-registry.js`'e.
- Renk CSS değişkeniyle (`--bg-card-solid`, `--text-main`); sabit `#fff` vb. yok (dark theme).
- Ürün yalnız Almanca; metin `dashboard.js` içindeki `T.de` sözlüğünde (`data-i18n` HTML'i ezer).
- Cache busting `?v=YYYYMMDD`, aynı sürüm tekrar kullanılmaz.
- Yerel: `node dev_server.cjs` → http://localhost:8081 (`/api/config`'i de verir).
  Login'siz tarayıcı probu: `npm run probe`.
- **İş tamamlığı:** kullanıcıya dokunan her özellikte kodlamadan önce akış kartı, sonra ana sayfadan uçtan uca yürüyüş
  (`canli-test/AKIS-KURALLARI.md`, ajan `akis-ustasi`). Girişi ya da çıkışı eksik özellik bitmiş sayılmaz.
- Yeni ekran ya da büyük test turu: `canli-test/PRUEFREGELN.md` (13 evet/hayır kuralı) uygulanır.

## Vertikal sıralaması
Önce Podoloji, uçtan uca. Physio/Ergo/Logo ortak özellikleri kullanır, ince ayarları ertelendi.
İnce ayarı bitmemiş alanda müşteri alınmaz; başka alanda bulunan eksik not edilir, hemen yapılmaz.

## Belge arşivi (wissensbank)
- İndirilen resmî belgelerin tek yeri `wissensbank/`. İçerik haritası `INDEX.md`; köken, sürüm,
  geçerlilik ve neyi beslediği `REGISTER.md`. Yeni belge → `wissensbank` ajanı.
- Geçerli: Anlage 1 ve 3 TP5 = **V21**. V22/V10 01.02.2027'den önce kullanılırsa dosya reddedilir.
- Sayı taşıyan tablo (fiyat, pozisyon no, IK, Schlüssel, ICD) tek YZ okumasıyla girilmez: bir
  bacak deterministik ayrıştırma (XML/XLSX), öteki bağımsız YZ okuması; tutmazsa Kemal'e sorulur
  (K-A1, `tools/bekci-ajan/SPEC.md`).
- Fatura/hukuk iddiası orijinal + bölüm + sürüme dayanır; md/csv/json türev otorite değildir.

## Kişi adı — depo public
- Beta müşteri adı depoya (kod, `fortschritte/`, commit mesajı) yazılmaz. Rumuz: `Beta-1`
  (podolog, 08.08.2026 görüşmeleri), `Beta-2` (12.08.2026). `B1`/`B2` kullanılmaz — GKV
  Schlüsselwert'i. Kapı: `tools/check-namen.sh`.
- Demo adları (`Stefan Wolff`, `Dr. med. Stefan Hoffmann`) uydurmadır, dokunulmaz —
  `capture_flows.py` bu dizgiye bağlı.
- `PODOLOGIE_ORCHESTRATOR_PROMPT.md` kökte kalır, taşınmaz, düzenlenmez (guvenlik A-08).
- `guvenlik/` gitignore'lu; public repoya çıkmaz, aktarım Drive üzerinden.

## Ajanlar
- `fonksiyon-ustasi`, `db-ustasi`, `onprem`, `akis-ustasi` ve `/konsey` kalıcı yetkilidir — izin sorulmadan
  çağrılır (genel "kullanıcı istemedikçe ajan çağırma" kısıtını ezer). Fonksiyon/tablo yazmadan
  önce sor; yazdıktan sonra "niye yazıldı + ilk nerede kullanıldı" bildir.
- `legal-de` ve `gkv-302` ⛔'ü sert vetodur. `guvenlik` dört konuda veto eder: sırrı yayına
  çıkaran · mandant sınırını gevşeten · var olan güvenlik kontrolünü kaldıran · PHI'yi yeni
  yere taşıyan karar.
- `konsey/KARARLAR.md`'deki kapanmış karar yeniden açılmaz.

## Nerede ne
- Açık işler yalnız Ops-Dashboard'da (https://ops.infinitymade.de, yazma `ops/tools/ingest.mjs`).
  `TODO.md` yapılacaklar listesi değildir.
- Günlük kayıt: `fortschritte/JJJJ-MM-TT.md`, bir gün = bir dosya (`fortschritte/REGELN.md`).
- Aktif iş planı: `Physio/PILOT-PLAN.md`. On-prem rehberi: `ONPREM_MIGRATION_PLAYBOOK.md`
  ("bu dosyayı uygula" tetikleyici).
- Paylaşılan Drive (`I:\My Drive\Ops Praxura gitnogo\`): yalnız belge; kod, `.git` ve sır girmez.
- `archive/` eskimiştir; güncel bilgi için bakılmaz, oradaki audit bulguları doğrulanmamış iddiadır.
- `komponenten.html` elle tutulur ve drift eder — iddialarını koda karşı doğrula.

## Bulut oturumu (claude.ai/code)
Yok: gitignore'lu dosyalar (`INFRASTRUCTURE.md`, `guvenlik/`, `.env*`), Supabase MCP, `agy`,
kullanıcı hafızası. Migration dosyası yazılabilir; canlıya uygulama ve döküm tazeleme yerel
oturuma kalır, not `fortschritte/`'ye yazılır.
