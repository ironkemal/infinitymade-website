#!/bin/sh
# On-prem tutarlılık kapısı — 2026-09-04
#
# Neden: ONPREM_MIGRATION_PLAYBOOK.md §3 G8 kuralı "buluta yeni zincir eklenmez" diyor
# ve 2026-07-06'da yürürlüğe girdi. Buna rağmen kural yürürlükteyken module/ altına
# dört yeni dosya açıldı ve hepsi backend adresini kodun içine gömdü. Kimse kötü
# niyetli değildi — o satırı yazarken kimse playbook'u açmadı.
#
# Kural tek başına tutmuyor. Bu yüzden kapı var.
#
# Ne yapar: yedi sayaç tutar. Sayı tabandan ARTARSA commit reddedilir.
# AZALIRSA taban otomatik sıkışır (kazanım geri alınamaz) — check-dashboard-size.sh
# ile aynı mantık.
#
# Sayım ÇALIŞMA KOPYASI değil, COMMIT EDİLECEK içerik (index) üzerinden yapılır:
# `git grep --cached`. Yani "dosyayı düzelttim ama stage etmedim" kapıyı kandırmaz.
#
# Tabanlar: tools/.onprem-baseline  ·  Gerekçeleri: onprem/REGISTER.md §8
# Devre dışı (bilinçli istisna): SKIP_ONPREM_GATE=1 git commit ...

# Çok baytlı girdide `sort`/`grep` yerel ayara takılabiliyor (check-namen.sh'te
# yaşandı). Byte olarak karşılaştır.
LC_ALL=C
export LC_ALL
set -e

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
repo_root=$(git rev-parse --show-toplevel)
baseline_file="$repo_root/tools/.onprem-baseline"

cd "$repo_root"

# O-248 (23.11.2026): Postgres-Hauptversion im Index schützen — KEIN Skip-Schalter
# und keine durak:true-Ausnahme (solange O-75 offen ist). Steht bewusst VOR
# SKIP_ONPREM_GATE, damit die Sperre nicht versehentlich mitübersprungen wird.
ERWARTETE_PG_MAJOR=17
if git cat-file -e ":onprem/.env.template" 2>/dev/null; then
  pg_ver=$(git show ":onprem/.env.template" | sed -n 's/^VERSION_POSTGRES=//p' | head -1 | tr -d ' \r')
  pg_major=${pg_ver%%.*}
  if [ -z "$pg_ver" ] || [ "$pg_major" != "$ERWARTETE_PG_MAJOR" ]; then
    cat >&2 <<EOF

  ✗ COMMIT REDDEDİLDİ — onprem O-248: Postgres-Hauptversion darf nicht ohne Upgrade-Pfad wechseln (pg_upgrade)
    Index onprem/.env.template: VERSION_POSTGRES='${pg_ver:-<leer>}' (Hauptversion '${pg_major:-<leer>}', erwartet '$ERWARTETE_PG_MAJOR').
    Kein Skip-Schalter, keine durak:true-Ausnahme (solange O-75 offen ist).

EOF
    exit 1
  fi
fi

# O-33 Schritt 4 (06.12.2026, onprem): Lizenzschluessel und Sperr-Schalter sind Code-Konstanten
# (api-backend/merkez-istemci/lizenz-schluessel.js), KEINE Umgebungsvariablen. Stuende der Schluessel in
# Compose/.env, koennte die Praxis ihren eigenen eintragen und sich selbst eine Lizenz signieren.
# Wie der PG-Schutz oben: kein Skip-Schalter.
for datei in onprem/.env.template onprem/docker-compose.yml; do
  if git cat-file -e ":$datei" 2>/dev/null && git show ":$datei" | grep -vE '^[[:space:]]*#' | grep -qE 'LIZENZ_(PUBKEY|SPERREN|SCHLUESSEL)'; then
    cat >&2 <<EOF

  ✗ COMMIT REDDEDİLDİ — onprem O-33: Lizenzschluessel/-Sperre gehoeren nicht in $datei
    LIZENZ_PUBKEY / LIZENZ_SPERREN / LIZENZ_SCHLUESSEL als Umgebungsvariable lassen sich vom Kunden aendern.
    Stattdessen: api-backend/merkez-istemci/lizenz-schluessel.js (Konstante im Image).

EOF
    exit 1
  fi
done

[ "$SKIP_ONPREM_GATE" = "1" ] && exit 0

# O-222 (4) / O-42 (01.12.2026): Lizenz-Gate bereits beim Commit, wenn Backend-
# Abhängigkeiten (package.json / package-lock.json) gestagt sind — verhindert
# CI-Splits (neues Frontend + altes API wegen abgelehnter Lizenz im Image-Bau).
if git diff --cached --name-only 2>/dev/null | grep -qE '^api-backend/package(-lock)?\.json$'; then
  if git cat-file -e ":api-backend/package-lock.json" 2>/dev/null && [ -f "$repo_root/api-backend/tools/lizenzen-erzeugen.mjs" ]; then
    tmp_lock=$(mktemp)
    git show ":api-backend/package-lock.json" > "$tmp_lock"
    if ! node "$repo_root/api-backend/tools/lizenzen-erzeugen.mjs" --wurzel "$repo_root/api-backend" --lock "$tmp_lock" --nur-lock >/dev/null; then
      rm -f "$tmp_lock"
      cat >&2 <<EOF

  ✗ COMMIT REDDEDİLDİ — onprem O-222 / O-42: Lizenz-Gate für api-backend fehlgeschlagen
    Gestagte api-backend/package-lock.json enthält eine verbotene oder unbekannte Lizenz.
    Prüfen: node api-backend/tools/lizenzen-erzeugen.mjs --wurzel api-backend --lock api-backend/package-lock.json --nur-lock

EOF
      exit 1
    fi
    rm -f "$tmp_lock"
  fi
fi

# O-200 / O-201 (01.12.2026): Windows-Starter im Index prüfen (Taban 0):
# (1) install.ps1 / Praxura-Einrichtung.cmd ohne UTF-8-BOM und reines 7-Bit-ASCII
#     (PowerShell 5.1 bricht bei BOM am ersten Zeichen ab, ohne BOM liest es ANSI).
# (2) install.ps1 ohne ungeschützte Fehlerumleitung (2>) bei externen Programmen
#     unter $ErrorActionPreference='Stop' (sonst NativeCommandError auf sauberem Win11).
ps1_pruefer="$repo_root/tools/check-install-ps1.mjs"
[ -f "$ps1_pruefer" ] || ps1_pruefer="$script_dir/check-install-ps1.mjs"
if command -v node >/dev/null 2>&1 && [ -f "$ps1_pruefer" ]; then
  ps1_ihlal=""
  if git cat-file -e ":installieren/install.ps1" 2>/dev/null; then
    if ! ps1_aus=$(git show ":installieren/install.ps1" | node "$ps1_pruefer" --stdin 2>&1); then
      ps1_ihlal="$ps1_aus"
    fi
  fi
  if git cat-file -e ":installieren/Praxura-Einrichtung.cmd" 2>/dev/null; then
    if ! cmd_aus=$(git show ":installieren/Praxura-Einrichtung.cmd" | node "$ps1_pruefer" --stdin --cmd 2>&1); then
      ps1_ihlal="${ps1_ihlal:+$ps1_ihlal
}$cmd_aus"
    fi
  fi
  if [ -n "$ps1_ihlal" ]; then
    cat >&2 <<EOF

  ✗ COMMIT REDDEDİLDİ — onprem O-200 / O-201: Windows-Starter (installieren/) verletzt PS-5.1-Regeln
$ps1_ihlal
    Prüfen: node tools/check-install-ps1.mjs installieren/install.ps1

EOF
    exit 1
  fi
fi

[ -f "$baseline_file" ] || exit 0

# Eşleşen SATIR sayısını toplar (git grep -c dosya başına satır sayısı verir).
#
# Standart hariç tutmalar fonksiyonun İÇİNDE, tek tek tırnaklı argüman olarak durur.
# Bir değişkende toplayıp tırnaksız genişletmek CAZİP ama YANLIŞ: `ai chatbot proje/`
# boşluk içeriyor, kelime bölünmesi onu üçe ayırıyor ve klasör hariç tutulmuyor.
# İlk yazımda tam olarak bu oldu — kapı temiz ağaçta kırmızı verdi (04.09.2026).
#
#   archive/          eskimiş, dokunulmuyor
#   vendor/           yerelleştirilmiş üçüncü-parti kod (Konsey 2026-08-13 S3)
#   funktionen/       üretilen fonksiyon haritası
#   onprem/           on-prem belgeleri — kendilerinden bahsederler
#   ai chatbot proje/ terk edilmiş proje (CLAUDE.md: arşivlik)
#   index-old.html    ölü kopya
# tools/fremde-hosts.mjs ist ausgenommen: Prüfer-Allowlist, nennt bestehende Hosts nur mit Begründung (23.11.2026).
zaehle() {
  muster=$1
  shift
  git grep --cached -I -E -c "$muster" -- "$@" \
    ':(exclude)archive/' \
    ':(exclude)vendor/' \
    ':(exclude)tools/vendor/' \
    ':(exclude)funktionen/' \
    ':(exclude)onprem/' \
    ':(exclude)node_modules/' \
    ':(exclude)index-old.html' \
    ':(exclude)ai chatbot proje/' \
    ':(exclude)tools/fremde-hosts.mjs' \
    2>/dev/null | awk -F: '{s+=$NF} END{print s+0}'
}

taban_oku() {
  # "anahtar=deger" satırından değeri alır; yoksa boş döner.
  sed -n "s/^$1=//p" "$baseline_file" | tr -d ' \r' | head -1
}

# --- Sayaçlar -------------------------------------------------------------

# 1) Backend adresi koda gömülü. Kutuda müşterinin tarayıcısı BİZİM sunucumuza gider.
n8n_host=$(zaehle "n8n\.infinitymade\.de" '*.js' '*.html' '*.mjs')

# 2) app.praxura.de — yalnız UYGULAMA yüzeyi. Pazarlama sayfaları hariç: onlar
#    on-prem paketine zaten girmiyor (playbook Faz 2.0), oradaki mutlak link doğru.
#    KHS K2.8 (O-150, 02.10.2026): api-backend/routes/ + module/ dazu — dort
#    stand die Mitarbeiter-Buchungslink-Adresse unbemerkt (Y4). Server baut
#    Links ueber lib/dagitim.js appBaseUrl(), Browser ueber location.origin.
#    (employee-signup.js raus: archiviert seit ecbf871.)
app_host=$(zaehle "app\.praxura\.de" dashboard.js dashboard.html \
  admin-login.js api-backend/server.js api-backend/routes/ module/)

# 3) Vercel serverless limiti 12/12 DOLU. Bir tane daha = deploy patlar (+ G8).
vercel_fn=$(git ls-files 'api/*' | grep '\.js$' | grep -v '^api/_lib/' | wc -l | tr -d ' ')

# 4) Üçüncü-parti <script src="http…">. Bugün yalnız Sentry loader (11 dosya).
#    Playbook Faz 2.6 onu koşullu hale getirecek; o zaman taban düşer.
ext_script=$(zaehle "<script[^>]+src=[\"']https?://" '*.html')

# 5) N8N_ env referansı. Hedef SIFIR (playbook Faz 1.2 kabul kriteri).
n8n_env=$(zaehle "N8N_" '*.js' '*.mjs')

# 6) Sabit Supabase proje adresi. On-prem'de kutunun kendi Supabase'i var.
#    ops/ hariç — o AYRI bir Supabase projesi (farkaejociddtgqkusvm) ve kutuya girmiyor.
supabase_co=$(zaehle "[a-z0-9]+\.supabase\.co" '*.js' '*.html' '*.mjs' ':(exclude)ops/')

# 7) CDN host'ları. Yerelleştirme kararı geri alınamaz (Konsey 2026-08-13 S3).
#    Regex URL bağlamı ister: dashboard.html:30'daki "esm.sh/jsDelivr-Sweep" bir
#    YORUM, geçmişteki temizlikten bahsediyor — gerçek yükleme değil. Protokol
#    şartı olmadan bu satır yanlış pozitif veriyordu (04.09.2026'da ölçüldü).
cdn_host=$(zaehle "https?://(fonts\.googleapis\.com|esm\.sh|unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)" \
  '*.js' '*.html' '*.mjs')

# 8) Kutu paketindeki bileşen sayısı. Güncelleme yolu olmayan her image bir
#    borçtur (O-45). Artış, onprem/NOTICE.md'de karşılık gelen lisans satırı
#    olmadan kabul edilmez (O-42). Kendi api image'ımız da sayılır.
onprem_image=$(git grep --cached -c -E "^[[:space:]]+image:" -- onprem/docker-compose.yml 2>/dev/null | awk -F: '{s+=$NF} END{print s+0}')

# 9) Koda gömülü gönderen mail adresi. Kutuda mail MÜŞTERİNİN sunucusundan
#    çıkıyor ama bizim adımıza konuşuyor. Ölçüldü (11.09.2026): praxura.de'nin
#    SPF'i `-all` (sert red), DMARC'ı `p=quarantine` → o mailler DMARC uygulayan
#    her alıcıda spam'e düşer. Gönderimde hata görünmez. Hedef 0 (O-51).
absender_fest=$(git grep --cached -c "noreply@praxura\.de" -- api-backend/ 2>/dev/null | awk -F: '{s+=$NF} END{print s+0}')

# 10) vercel.json CSP'sindeki host sayısı ("https://…" token'ı). Kapı bu
#    dosyaya bugüne kadar hiç bakmadı (*.json kapsam dışıydı) — O-52. Satır
#    sayısı değil TOKEN sayısı: CSP tek satırda durduğu için `zaehle`'nin
#    satır bazlı sayımı burada işe yaramaz, host eklense bile satır 1 kalır.
csp_host=$(git grep --cached -oE "https?://[a-zA-Z0-9.*-]+" -- vercel.json 2>/dev/null | wc -l | tr -d ' ')

# 11) Merkez istemcisinde sabit praxura.de adresi (O-161 a, K6). Merkez adresi
#    yalnızca env'den (MERKEZ_URL) gelmeli, koda sabit host yazılmaz.
merkez_istemci_host=$(git grep --cached -c "praxura\.de" -- 'api-backend/merkez-istemci/' ':(exclude)*.test.js' 2>/dev/null | awk -F: '{s+=$NF} END{print s+0}')

# --- Yıkıcı DDL kapısı (sayaç değil, doğrudan kontrol) --------------------
#
# :beta ve :stable AYNI ANDA canlı. Eski image yeni şemayla çalışabilmek zorunda.
# Kolon/tablo silmek veya yeniden adlandırmak tek adımda yapılırsa, o migration'ı
# çeken kutudaki ESKİ image aradığı kolonu bulamaz ve patlar — üstelik kutuya
# erişimimiz yok (K10).
#
# Doğru yol iki adımdır (api-backend/db/migrations/README.md, Kural 4):
#   Sürüm N   : yeni kolonu EKLE, kod ikisini de yazsın
#   Sürüm N+1 : eski kolonu SİL
#
# Kapı bunu yasaklamıyor, BİLİNÇLİ olmasını istiyor: dosyada gerekçe satırı ister.
ddl_ihlal=""
for f in $(git diff --cached --no-renames --name-only --diff-filter=AM -- 'api-backend/db/migrations/*.sql' 2>/dev/null); do
  icerik=$(git show ":$f" 2>/dev/null) || continue
  echo "$icerik" | grep -qiE "DROP[[:space:]]+(COLUMN|TABLE)|RENAME[[:space:]]+(COLUMN|TO)" || continue
  # Gerekçe işareti var mı?
  echo "$icerik" | grep -qiE "^--[[:space:]]*(zweistufig|iki-adimli|expand-contract)" && continue
  ddl_ihlal="$ddl_ihlal
      $f"
done

# --- Şema drift kapısı (sayac değil, doğrudan kontrol) ---------------------
#
# Neden: 04.09.2026'da migration zinciri kuruldu (api-backend/db/migrate.js,
# server.js açılışında koşar). Buna rağmen sonraki altı günde db/SCHEMA.sql
# YEDİ commit'te değişti ve zincire TEK dosya yazılmadı — her şema
# değişikliği canlıya elle gitti. Bedeli ölçüldü: commit a9cbb13'ün başlığı
# "rechnung_zahlung_buchen fehlte in Produktion" — RPC canlıda yoktu, fatura
# akışı bloke oldu. Tek ortamda yarım gün; 50 kutuda 50 destek çağrısı, ve
# kutuya giremeyiz (K10).
#
# SCHEMA-VERTEILUNG.md §5.4 bu kapıyı istiyordu; yıkıcı-DDL yarısı yazıldı,
# bu yarısı yazılmadı. Drift tam bu delikten geçti.
#
# Kural: döküm (db/SCHEMA.sql / SCHEMA-RLS.sql) değiştiyse aynı commit'te
# çalıştırılabilir zincire de bir dosya girmelidir.
sema_dokum=$(git diff --cached --no-renames --name-only --diff-filter=AM -- 'db/SCHEMA.sql' 'db/SCHEMA-RLS.sql' 2>/dev/null)
yeni_migration=$(git diff --cached --no-renames --name-only --diff-filter=A -- 'api-backend/db/migrations/*.sql' 2>/dev/null)

drift_ihlal=""
if [ -n "$sema_dokum" ] && [ -z "$yeni_migration" ] && [ "$SKIP_MIGRATION_GATE" != "1" ]; then
  drift_ihlal=$(echo "$sema_dokum" | sed 's/^/      /')
fi

# --- Şema-sayaç bakım kapısı (Faz 2.2 dilim 2b, 12.09.2026, O-90) ----------
#
# Neden: RELEASE-STANDARD.md §5.4/1 (10 sayaç) `api-backend/db/erwartete-
# zaehler.json`'daki değerlere karşı ölçülüyor. Yeni bir migration tablo/policy/
# index sayısını değiştirdiğinde bu dosya TAZELENMEZSE sonuç kırmızı DEĞİL griye
# düşer ("erwartung veraltet") — yani kontrol sessizce söner, hiç uyarmaz. Aynen
# şema-drift kapısının (yukarıda) yakaladığı sınıf: kural yazılıydı, kimse
# yorumu okumadan yeni migration eklemişti.
#
# Kural: yeni bir migration dosyası eklendiyse, erwartete-zaehler.json'ın
# bis_version'ı o dosyanın sürüm numarasına EŞİT olmalı (migration'lar
# ardışık ve numaraları asla küçülmez — en yüksek STAGED migration = bis_version).
zaehler_ihlal=""
yeni_migration_dosyalari=$(git diff --cached --no-renames --name-only --diff-filter=A -- 'api-backend/db/migrations/*.sql' 2>/dev/null)
if [ -n "$yeni_migration_dosyalari" ] && [ "$SKIP_ZAEHLER_GATE" != "1" ]; then
  en_yuksek_migration=$(git ls-files --cached -- 'api-backend/db/migrations/*.sql' \
    | sed -n 's#.*/\([0-9][0-9][0-9][0-9]\)_.*#\1#p' | sort | tail -1)
  bis_version_json=$(git show ":api-backend/db/erwartete-zaehler.json" 2>/dev/null \
    | sed -n 's/.*"bis_version"[[:space:]]*:[[:space:]]*"\([0-9]*\)".*/\1/p')
  if [ -n "$en_yuksek_migration" ] && [ "$bis_version_json" != "$en_yuksek_migration" ]; then
    zaehler_ihlal="erwartete-zaehler.json.bis_version=\"$bis_version_json\" ama en yüksek migration=\"$en_yuksek_migration\""
  fi
fi

# --- Seed-besleme kapısı (O-79, 13.09.2026) --------------------------------
#
# Neden: heilmittel_katalog (search_heilmittel()'in TEK kaynağı) billing/codes/
# *_positions.js'ten sync_heilmittel_katalog.js ile besleniyor — ama o betik
# SaaS'ta ELLE koşuyor. Kod (fiyat/pozisyon) değişip betik koştuğunda
# 0012_seed_heilmittel_katalog.sql OTOMATİK güncellenmez, ve uygulanmış
# migration dosyası değiştirilemez (runner SHA-256 tutar) — kutuya varmanın
# tek yolu YENİ bir seed migration'ı, ama bunu hatırlatan hiçbir şey yoktu.
# Sessiz sapma: SaaS'ta düzeltilen bir Heilmittel kodu/fiyatı kutuda eski
# kalır, hata yok, log yok — podolog yanlış pozisyon numarasıyla §302 dosyası
# üretir ve kasa reddeder.
#
# Kural: billing/codes/*_positions.js staged (A veya M) ise, aynı commit'te
# api-backend/db/migrations/ altına YENİ bir seed dosyası da girmelidir.
# `$yeni_migration` yukarıdaki şema-drift kapısında zaten hesaplandı, aynen kullanılır.
seed_ihlal=""
positions_degisti=$(git diff --cached --no-renames --name-only --diff-filter=AM -- 'api-backend/billing/codes/*_positions.js' 2>/dev/null)
if [ -n "$positions_degisti" ] && [ -z "$yeni_migration" ] && [ "$SKIP_SEED_GATE" != "1" ]; then
  seed_ihlal=$(echo "$positions_degisti" | sed 's/^/      /')
fi

# --- Kostenträger-Seed kapısı (O-118, 25.11.2026) --------------------------
#
# Neden: Kostenträgerdatei'ler (wissensbank/gemeinsam/kostentraeger/*.txt) ve
# hangisinin ne zaman geçerli olduğu (tools/kostentraeger-ausgaben.json) yalnız
# SaaS'a laden.mjs ile yazılıyordu; kutuya giden seed'i hatırlatan hiçbir şey
# yoktu. 18.11.2026'da tam bu oldu: üç dosya yalnız SaaS'a girdi, kutular
# 01.10/01.11'den beri eski alıcıyla çalıştı (O-258, düzeltme 0132).
#
# Kural: yeni/değişen bir KE dosyası ya da listede yeni/değişen bir giriş, gültig-ab
# BUGÜN veya geçmişteyse → aynı commit'te YENİ bir *_seed_kostentraeger*.sql
# girmeli ve o dosya ilgili KE dosya adını başlığında anmalı. gültig-ab gelecekteyse
# kapı geçer (O-139 Adım 2: o gün gelmeden seed üretilemez; günü gelince
# bekci-kostentraeger.yml kutu ikizinden seed'i kendisi üretir).
kt_seed_ihlal=""
if [ "$SKIP_KT_SEED_GATE" != "1" ]; then
  kt_degisen=$(git diff --cached --no-renames --name-only --diff-filter=AM -- 'wissensbank/gemeinsam/kostentraeger/*_KE*.txt' 'tools/kostentraeger-ausgaben.json' 2>/dev/null)
  if [ -n "$kt_degisen" ]; then
    kt_seed_yeni=$(git diff --cached --no-renames --name-only --diff-filter=A -- 'api-backend/db/migrations/*_seed_kostentraeger*.sql' 2>/dev/null)
    kt_seed_metin=""
    for f in $kt_seed_yeni; do kt_seed_metin="$kt_seed_metin$(git show ":$f" 2>/dev/null | head -80)"; done
    kt_gerekli=$(KT_DEGISEN="$kt_degisen" node -e '
      const { execFileSync } = require("child_process");
      const oku = ref => { try { return JSON.parse(execFileSync("git", ["show", ref], { encoding: "utf8", stdio: ["ignore","pipe","ignore"] })).ausgaben || []; } catch { return []; } };
      const yeni = oku(":tools/kostentraeger-ausgaben.json"), eski = oku("HEAD:tools/kostentraeger-ausgaben.json");
      const heute = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());
      const eskiMap = new Map(eski.map(a => [a.datei, a.gueltigAb]));
      const adaylar = new Set();
      for (const a of yeni) if (eskiMap.get(a.datei) !== a.gueltigAb) adaylar.add(a.datei);
      for (const p of process.env.KT_DEGISEN.split(/\r?\n/)) { const m = p.match(/([A-Z]{2}\d{2}\w+_KE\d\.txt)$/); if (m) adaylar.add(m[1]); }
      const tarih = new Map(yeni.map(a => [a.datei, a.gueltigAb]));
      for (const d of adaylar) { const t = tarih.get(d); if (!t || t <= heute) console.log(d + (t ? " (ab " + t + ")" : " (nicht in kostentraeger-ausgaben.json)")); }
    ' 2>/dev/null)
    while IFS= read -r satir; do
      [ -z "$satir" ] && continue
      datei="${satir%% *}"
      if [ -z "$kt_seed_yeni" ] || ! printf '%s' "$kt_seed_metin" | grep -qF "$datei"; then
        kt_seed_ihlal="$kt_seed_ihlal
      $satir"
      fi
    done <<EOF_KT
$kt_gerekli
EOF_KT
  fi
fi

# --- pg_net kapısı (sayaç değil, doğrudan kontrol) --------------------------
#
# O-49 (12.09.2026): pg_net kutuda hiç kurulmuyor artık — ama bunu sağlayan
# şey tek bir compose mount satırı + tek bir dosya. Hiçbir sayaç bunu
# tutmuyordu (O-71). Compose'u elden geçiren biri (ör. upstream sürüm
# yükseltmesinde mount listesini yeniden üretirken) o satırı fark etmeden
# düşürebilir — pg_net sessizce geri gelir, hata yok, log yok, kutu yine
# dışarı telefon edebilir hâle döner (G1 yeniden alışkanlığa iner).
#
# Sayaç değil çünkü yön ters: `kontrol()` ARTIŞI kırmızı sayar, burada
# İSTENEN şey hep-var-olmasıdır — azalma (satırın/dosyanın kaybolması) kırmızı.
pgnet_ihlal=""
if ! git show ":onprem/docker-compose.yml" 2>/dev/null | grep -q "no-pg-net"; then
  pgnet_ihlal="onprem/docker-compose.yml içinde 'no-pg-net' mount satırı yok (init-scripts/98a-no-pg-net.sql)"
fi
if ! git cat-file -e ":onprem/volumes/db/no-pg-net.sql" 2>/dev/null; then
  pgnet_ihlal="${pgnet_ihlal:+$pgnet_ihlal; }onprem/volumes/db/no-pg-net.sql commit'ten düştü"
fi

# --- O-72 kapısı: her bind-mount kaynağı manifest.json'da sayılı mı --------
#
# O-45 (b) / §7J: update.sh, onprem/docker-compose.yml'in bind-mount
# kaynaklarını YALNIZ manifest.json'un dateien[] listesinden yazıyor. Compose'a
# bir mount satırı eklenip manifest'e karşılığı eklenmezse, güncelleyici o
# dosyayı hiçbir zaman kutuya taşımaz — kutu Docker'ın kendisinin o yolda
# sessizce yarattığı BOŞ BİR DİZİN'le kalır (O-49'un webhooks.sql dersinin
# aynısı, iki dosya öteden gelen bir hata).
o72_ihlal=""
compose_icerik_o72="$(git show ":onprem/docker-compose.yml" 2>/dev/null || true)"
manifest_icerik="$(git show ":onprem/manifest.json" 2>/dev/null || true)"
if [ -n "$compose_icerik_o72" ]; then
  # Yalnız bir uzantısı olan kaynaklar (.sql/.yml/.sh) — uzantısız iki mount
  # (volumes/db/data, volumes/storage) CANLI VERİ dizinleridir, manifest'e
  # asla girmez (J2: "Dizin kopyalama yasak").
  for kaynak in $(printf '%s' "$compose_icerik_o72" | grep -oE '\./volumes/[^: "'"'"']+\.[A-Za-z0-9]+' | sed 's#^\./##' | sort -u); do
    if [ -z "$manifest_icerik" ] || ! printf '%s' "$manifest_icerik" | grep -q "\"$kaynak\""; then
      o72_ihlal="${o72_ihlal:+$o72_ihlal; }$kaynak"
    fi
  done
fi

# --- O-129 kapısı (KHS K2.10): yeni migration "SaaS'a uygulandı mı" satırı ----
#
# 14.09'da konan disiplin ("dosyanın başında SaaS durumu") iki dosya sonra
# sustu; 0030-0047 arasında 11 dosyada eksik/çelişkili (O-129/O-133). Yalnız
# YENİ eklenen dosyalar (--diff-filter=A) — eskiler değiştirilemez (runner
# SHA-256 tutar). Satır commit anında SON hâlinde olmalı: sonradan
# düzeltmek dosyanın SHA'sını değiştirir ve onu uygulamış :beta kutusu açılmaz.
# Bu yüzden "ausstehend" KABUL EDİLMEZ — önce canlıya uygula, sonra commit'le.
saas_ihlal=""
if [ "$SKIP_SAAS_ZEILE_GATE" != "1" ]; then
  # --no-renames (24.11.2026): git mv aus db/entwuerfe/ war sonst Status R statt A und schluepfte durch (0124-0128).
  for yeni_mig in $(git diff --cached --no-renames --name-only --diff-filter=A -- 'api-backend/db/migrations/*.sql'); do
    if ! git show ":$yeni_mig" 2>/dev/null | head -40 \
      | grep -qE '^-- SaaS: (angewandt|angewendet) [0-9]{2}\.[0-9]{2}\.[0-9]{4}|^-- SaaS: nicht angewandt \(box-only\): .+'; then
      saas_ihlal="${saas_ihlal:+$saas_ihlal }$(basename "$yeni_mig")"
    fi
  done
fi

# --- O-149 kapısı (KHS K2.2): manifest SHA = staged paket dosyası -------------
#
# 01.10.2026 ölçümü: manifest.json'daki compose + update.sh hash'leri bayattı —
# kutuda update.sh her gece "müşteri elle değiştirmiş" sanıp duruyordu (Y3).
# O-72 yalnız "mount kaynağı listede mi"ye bakıyordu, hash'in DOĞRULUĞUNA değil.
# Ayrıca paket listesi üç yerde elle tutuluyor (onprem-manifest.mjs ·
# api-backend/Dockerfile COPY · publish-calendar-api.yml paths) — kontrol üçünü
# birbirine bağlar. Yalnız ilgili dosya staged ise koşar (node gerekir).
o149_ihlal=""
if git diff --cached --no-renames --name-only | grep -qE '^(onprem/|VERSION$|api-backend/Dockerfile$|\.github/workflows/publish-calendar-api\.yml$|tools/onprem-manifest\.mjs$)'; then
  if command -v node >/dev/null 2>&1; then
    if ! o149_cikti="$(node tools/onprem-manifest.mjs --check 2>&1)"; then
      o149_ihlal="$o149_cikti"
    fi
  else
    echo "  [warn] node yok — O-149 manifest kapısı atlandı" >&2
  fi
fi

# --- O-25/R12 kapıları: sürüm numarası tekilliği + MAJOR/durak + manifest.surum eşitliği ---
#
# X.Y.Z (kök VERSION) tek kaynak (R1/R7): api+frontend image'ları ve
# onprem/manifest.json'ın kendi "surum" alanı hepsi ondan türer. Üç şekilde
# bozulabilir — üçü de burada, CI'a (publish-*.yml) varmadan yakalanır.
version_ihlal=""
major_ihlal=""
surum_ihlal=""

version_staged="$(git show ":VERSION" 2>/dev/null || true)"
if [ -n "$version_staged" ]; then
  yeni_surum="$(printf '%s' "$version_staged" | tr -d '[:space:]')"

  # (1) Aynı sürüm numarası ikinci kez basılamaz — X.Y.Z değişmez etiket (§2.3).
  # Yalnız VERSION BU COMMIT'TE gerçekten değişiyorsa kontrol edilir — aksi hâlde
  # zaten yayınlanmış (ve doğal olarak kendi tag'iyle eşleşen) bir VERSION,
  # ondan sonraki HER commit'te bu kapıyı tetikler (ilk yazımda tam olarak
  # olan buydu — VERSION'a hiç dokunmayan bir commit bile reddediliyordu).
  head_version_icerik="$(git show "HEAD:VERSION" 2>/dev/null | tr -d '[:space:]' || true)"
  if [ "$yeni_surum" != "$head_version_icerik" ] && git rev-parse -q --verify "refs/tags/v$yeni_surum" >/dev/null 2>&1; then
    version_ihlal="v$yeni_surum zaten bir git tag'i olarak var — sürüm numarası yeniden kullanılamaz"
  fi

  # (2) MAJOR arttıysa manifest.json durak:true + dolu elle_adim[] taşımalı (R6b).
  onceki_surum="$(git tag -l 'v*.*.*' 2>/dev/null | sed 's/^v//' | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)"
  if [ -n "$onceki_surum" ]; then
    yeni_major="${yeni_surum%%.*}"
    onceki_major="${onceki_surum%%.*}"
    if [ "$yeni_major" != "$onceki_major" ]; then
      manifest_icerik_major="$(git show ":onprem/manifest.json" 2>/dev/null || true)"
      durak_true="$(printf '%s' "$manifest_icerik_major" | grep -oE '"durak"[[:space:]]*:[[:space:]]*true' || true)"
      elle_adim_bos="$(printf '%s' "$manifest_icerik_major" | grep -oE '"elle_adim"[[:space:]]*:[[:space:]]*\[\]' || true)"
      if [ -z "$durak_true" ] || [ -n "$elle_adim_bos" ]; then
        major_ihlal="${onceki_surum} → ${yeni_surum} (durak:true + dolu elle_adim[] yok)"
      fi
    fi
  fi
fi

# (3) manifest.json'ın "surum"u kök VERSION ile birebir aynı olmalı — iki paralel
# sürüm kavramı yasak (R7: onprem-manifest.mjs kendi sayacını tutmaz).
manifest_icerik_surum="$(git show ":onprem/manifest.json" 2>/dev/null || true)"
if [ -n "$manifest_icerik_surum" ]; then
  manifest_surum="$(printf '%s' "$manifest_icerik_surum" | grep -oE '"surum"[[:space:]]*:[[:space:]]*"[^"]+"' | sed -E 's/.*"([^"]+)"$/\1/')"
  version_icerik="$(printf '%s' "$version_staged" | tr -d '[:space:]')"
  [ -n "$version_icerik" ] || version_icerik="$(cat VERSION 2>/dev/null | tr -d '[:space:]')"
  if [ -n "$version_icerik" ] && [ "$manifest_surum" != "$version_icerik" ]; then
    surum_ihlal="manifest.json surum=\"$manifest_surum\" ama VERSION=\"$version_icerik\""
  fi
fi

# --- Karşılaştır ----------------------------------------------------------
ihlal=""
sikis=""

if [ -n "$ddl_ihlal" ]; then
  ihlal="$ihlal
    ✗ yıkıcı DDL — gerekçesiz kolon/tablo silme veya yeniden adlandırma:$ddl_ihlal
      Eski image (:stable) o kolonu arar ve patlar. Kutuya giremeyiz (K10).
      Çıkış: iki adıma böl (önce ekle, bir sürüm sonra sil) — README Kural 4.
      Zaten iki adımın ikinci yarısıysa dosyanın başına şu satırı koy:
        -- zweistufig: <hangi sürümde eklendi / niye artık güvenli>
"
fi

if [ -n "$drift_ihlal" ]; then
  ihlal="$ihlal
    ✗ şema drift — döküm değişti, çalıştırılabilir zincire dosya girmedi:
$drift_ihlal
      Döküm (db/SCHEMA.sql) BELGEDİR, çalıştırılamaz. Kutuya giden gerçek SQL
      api-backend/db/migrations/NNNN_ad.sql dosyalarıdır. Zincire yazılmayan
      değişiklik müşteri kutusuna ULAŞMAZ ve sessiz şema farkı üretir.
      Çıkış: aynı commit'te sırası gelen numarayla migration dosyasını yaz.
      Baseline (0000) henüz yoksa önce o üretilir — onprem/SCHEMA-VERTEILUNG.md §2.
      Yalnızca biçimsel döküm tazelemesiyse: SKIP_MIGRATION_GATE=1 git commit ...
"
fi

if [ -n "$pgnet_ihlal" ]; then
  ihlal="$ihlal
    ✗ pg_net koruması eksik: $pgnet_ihlal
      G1 ('kutu dışarı telefon etmez') bunun üzerine yapısal hâle geldi (O-49).
      Satır/dosya kaybolursa pg_net sessizce geri kurulur — hata yok, log yok.
      Çıkış: onprem/docker-compose.yml içindeki 98a-no-pg-net.sql mount'unu
      ve onprem/volumes/db/no-pg-net.sql dosyasını geri getir (onprem/REGISTER.md O-49/O-71).
"
fi

if [ -n "$o72_ihlal" ]; then
  ihlal="$ihlal
    ✗ manifest.json'da eksik bind-mount kaynağı: $o72_ihlal
      update.sh kutuyu YALNIZ manifest.json'un dateien[] listesinden günceller
      (onprem/REGISTER.md O-45 (b) / §7J). Compose'a mount eklenip manifest
      güncellenmezse, dosya hiçbir kutuya asla ulaşmaz — Docker o yolda
      sessizce boş bir DİZİN yaratır (O-49'un webhooks.sql dersinin aynısı).
      Çıkış: 'node tools/onprem-manifest.mjs' çalıştırıp aynı commit'e ekle.
"
fi

if [ -n "$saas_ihlal" ]; then
  ihlal="$ihlal
    ✗ yeni migration'da SaaS durum satırı yok (O-129): $saas_ihlal
      İlk 40 satırdan birinde şunlardan biri olmalı:
        -- SaaS: angewandt TT.MM.JJJJ
        -- SaaS: nicht angewandt (box-only): <gerekçe>
      'ausstehend' yok: satır sonradan değişirse dosyanın SHA'sı değişir ve
      onu uygulamış :beta kutusu açılmaz. Önce canlıya uygula, sonra commit.
      Bilinçli istisna: SKIP_SAAS_ZEILE_GATE=1 git commit ...
"
fi

if [ -n "$o149_ihlal" ]; then
  ihlal="$ihlal
    ✗ onprem paketi — manifest/Dockerfile/workflow tutarsız (O-149):
$o149_ihlal
      Bayat manifest = kutuda update.sh her gece 'konflikt' ile durur.
"
fi

if [ -n "$zaehler_ihlal" ]; then
  ihlal="$ihlal
    ✗ şema-sayaç beklentisi bayat: $zaehler_ihlal
      Yeni migration §5.4/1'in beklenen tablo/policy/index sayılarını
      değiştirmiş olabilir — tazelenmezse kontrol kırmızı değil GRİYE düşer,
      yani sessizce sönmüş olur.
      Çıkış: erwartete-zaehler.json'ı taze bir on-prem kutusunda ölçüp
      bis_version'ı bu migration'a eşitle (SaaS değil — onprem/REGISTER.md O-90/O-91).
      Yalnızca biçimsel bir düzeltmeyse: SKIP_ZAEHLER_GATE=1 git commit ...
"
fi

if [ -n "$kt_seed_ihlal" ]; then
  ihlal="$ihlal
    ✗ Kostenträger-Seed kapısı (O-118) — bugün geçerli KE dosyası kutuya gitmiyor:$kt_seed_ihlal
      Kutular Kostenträger'i yalnız seed migration'ından alır; SaaS'a laden.mjs ile
      yazmak kutuya ulaşmaz (O-258: 18.11.2026'da tam bu oldu).
      Çıkış: aynı commit'e yeni bir NNNN_seed_kostentraeger_*.sql ekle; başlığında bu
      dosya adları geçsin. Üretim: tools/kostentraeger-kutu-seed.mjs (kutu ikizi) ya da
      bekci-kostentraeger.yml'nin günlük koşusu.
      Bilinçli istisna: SKIP_KT_SEED_GATE=1 git commit ...
"
fi

if [ -n "$seed_ihlal" ]; then
  ihlal="$ihlal
    ✗ seed-besleme kapısı — pozisyon/fiyat kodu değişti, yeni seed migration'ı yok:
$seed_ihlal
      Tek seed bu koddan besleniyor, elle koşuyor:
      heilmittel_katalog (0012, search_heilmittel()'in kaynağı — kutuda
      terapist seçici/rozet metni; resolvePreis() bunu OKUMAZ, asıl §302
      tutarı doğrudan physio_positions.js/podologie_positions.js'ten gelir).
      (13.09.2026, O-96: heilmittel_tarif DB-override tamamen kaldırıldı —
      resolvePreis() artık SADECE katalog dosyasından okuyor, ikinci bir seed
      yolu yok. seed_tarifs.js archive/kod/'a taşındı, koşmaya çalışma.)
      Kutuya varmanın tek yolu YENİ bir seed migration'ı (uygulanmış dosya
      değiştirilemez, runner SHA-256 tutar).
      Çıkış: sync_heilmittel_katalog.js --sql'i koş, çıktısını yeni bir
      NNNN_seed_heilmittel_katalog_update.sql'e yaz, aynı commit'e ekle
      (preise-check.yml'nin CI adımı bunu otomatik yapıyor — O-95).
      Kozmetik/testte-değişen bir düzeltmeyse: SKIP_SEED_GATE=1 git commit ...
"
fi

if [ -n "$version_ihlal" ]; then
  ihlal="$ihlal
    ✗ sürüm numarası yeniden kullanılıyor: $version_ihlal
      X.Y.Z değişmez bir etikettir (RELEASE-STANDARD.md §2.3) — üstüne yazmak
      soak edilmiş bir artefaktı sessizce başka bir digest'e çevirir.
      Çıkış: VERSION'ı henüz basılmamış bir sonraki sürüme yükselt.
"
fi

if [ -n "$major_ihlal" ]; then
  ihlal="$ihlal
    ✗ MAJOR sürüm durak+elle_adim taşımıyor: $major_ihlal
      §2.2: MAJOR = 'kutu bunu kendi başına atlayamaz' — durak:true + dolu
      elle_adim[] bu tanımın makine karşılığı (R6b).
      Çıkış: onprem/manifest.json'a --durak ile durak:true ve elle_adim[] yaz,
      ya da bu sürüm gerçekten MAJOR değilse VERSION'ı düzelt.
"
fi

# K2b.14 (O-176): Starter unter installieren/ (praxura.de/install.sh|.ps1).
# Taban 0, keine Ausnahme: jede Abweichung bringt O-157 zurück (Dateien aus
# einer anderen Version als das Image) oder legt den Starter lahm.
starter_ihlal=""
if git cat-file -e ":installieren/install.sh" 2>/dev/null; then
  st_sh=$(git show ":installieren/install.sh")
  st_ps=$(git show ":installieren/install.ps1" 2>/dev/null || true)
  tmpl_basis=$(git show ":onprem/.env.template" | sed -n 's/^PRAXURA_API_IMAGE=//p' | head -1 | tr -d ' \r')
  tmpl_basis=${tmpl_basis%:*}
  if git grep --cached -I -n -E "git clone|github\.com|--branch" -- installieren/ >/dev/null 2>&1; then
    starter_ihlal="$starter_ihlal git/github-Bezug in installieren/ (O-157 zurück);"
  fi
  sh_basis=$(printf '%s\n' "$st_sh" | sed -n 's/^API_IMAGE_BASIS="\([^"]*\)".*/\1/p' | head -1)
  ps_basis=$(printf '%s\n' "$st_ps" | awk -F"'" '/^[$]ApiImageBasis *=/ {print $2; exit}')
  [ -n "$tmpl_basis" ] && [ "$sh_basis" = "$tmpl_basis" ] || starter_ihlal="$starter_ihlal install.sh Image-Basis '$sh_basis' ≠ .env.template '$tmpl_basis';"
  [ -n "$tmpl_basis" ] && [ "$ps_basis" = "$tmpl_basis" ] || starter_ihlal="$starter_ihlal install.ps1 Image-Basis '$ps_basis' ≠ .env.template '$tmpl_basis';"
  git show ":onprem/install.sh" | grep -q -- '--kanal=\*)' || starter_ihlal="$starter_ihlal onprem/install.sh kennt --kanal= nicht mehr;"
  printf '%s\n' "$st_sh" | bash -n 2>/dev/null || starter_ihlal="$starter_ihlal bash -n installieren/install.sh schlägt fehl;"
  if git show ":.vercelignore" 2>/dev/null | tr -d '\r' | grep -qE '^/?installieren|^\*\.(sh|ps1)$'; then
    starter_ihlal="$starter_ihlal .vercelignore blendet den Starter aus;"
  fi
fi
if [ -n "$starter_ihlal" ]; then
  ihlal="$ihlal
    ✗ Starter (installieren/) inkonsistent:$starter_ihlal
      O-176: Starter und Paket kommen aus verschiedenen Quellen (praxura.de vs. Image) —
      ihre einzige Schnittstelle ist --kanal= und die Image-Basis aus onprem/.env.template.
      Çıkış: Abweichung angleichen (onprem-Agent fragen, wenn die Basis wirklich wechselt).
"
fi

# Box-Test 22.11.2026, Problem 2 (onprem 23.11.2026): kein unbekannter oder ungeschalteter
# Fremdhost in den Box-Images (Frontend + Backend), keine festen Hosts in der Box-CSP.
# Prüfer + Allowlist mit Begründungen: tools/fremde-hosts.mjs (Test: tools/fremde-hosts.test.js).
fremdhost_ihlal=""
if git diff --cached --no-renames --name-only 2>/dev/null | grep -qE '\.(js|mjs|html|css|json)$|Dockerfile$|onprem/Caddyfile$'; then
  if ! fremdhost_aus=$(node tools/fremde-hosts.mjs 2>&1); then
    fremdhost_ihlal="$fremdhost_aus"
  fi
fi
if [ -n "$fremdhost_ihlal" ]; then
  ihlal="$ihlal
    $fremdhost_ihlal
      G1: Die Box spricht nur mit gewollten Zielen (api-backend/lib/verbindungen.js).
      Çıkış: Host in tools/fremde-hosts.mjs ERLAUBT mit Klasse + Grund eintragen; lädt er
      von selbst, vorher onprem fragen.
"
fi

if [ -n "$surum_ihlal" ]; then
  ihlal="$ihlal
    ✗ manifest.json ile VERSION uyuşmuyor: $surum_ihlal
      onprem/manifest.json'ın 'surum' alanı artık kendi sayacını tutmaz (R7) —
      tek kaynak kök VERSION'dur.
      Çıkış: 'node tools/onprem-manifest.mjs' çalıştırıp aynı commit'e ekle.
"
fi

kontrol() {
  anahtar=$1
  simdi=$2
  aciklama=$3
  cikis=$4

  taban=$(taban_oku "$anahtar")
  [ -z "$taban" ] && return 0

  if [ "$simdi" -gt "$taban" ]; then
    ihlal="$ihlal
    ✗ $anahtar : $taban -> $simdi  (+$((simdi - taban)))
      $aciklama
      $cikis
"
  elif [ "$simdi" -lt "$taban" ]; then
    sikis="$sikis $anahtar:$taban->$simdi"
    tmp="$baseline_file.tmp"
    sed "s/^$anahtar=.*/$anahtar=$simdi/" "$baseline_file" > "$tmp" && mv "$tmp" "$baseline_file"
  fi
}

kontrol n8n_host    "$n8n_host"    "Backend adresi koda gömüldü. Kutuda hasta verisi BİZİM sunucumuza akar (G1)." \
                                   "Çıkış: adresi config'ten oku (window.API_BASE / veri-öznitelik), sabit yazma."
kontrol app_host    "$app_host"    "Uygulama yüzeyine sabit app.praxura.de adresi eklendi." \
                                   "Çıkış: aynı — kutu kendi adresini bilmeli, merkezinkini değil."
kontrol vercel_fn   "$vercel_fn"   "Vercel serverless limiti 12/12 DOLU — bu commit deploy'u patlatır. Ayrıca G8." \
                                   "Çıkış: yeni endpoint api-backend/server.js'e yazılır (Express)."
kontrol ext_script  "$ext_script"  "Yeni üçüncü-parti script etiketi. Kutu dışarı çıkar + CSP yüzeyi büyür." \
                                   "Çıkış: kütüphaneyi vendor/ altına al (Konsey 2026-08-13 S3)."
kontrol n8n_env     "$n8n_env"     "Yeni N8N_ referansı. n8n on-prem pakete KONMAZ (K8: lisans yasağı)." \
                                   "Çıkış: akışı Express'e yaz (playbook Faz 1.2, hedef grep N8N_ = 0)."
kontrol supabase_co "$supabase_co" "Sabit Supabase proje adresi. Kutunun kendi Supabase'i var." \
                                   "Çıkış: SUPABASE_URL env var'ından oku."
kontrol cdn_host    "$cdn_host"    "Yeni CDN bağımlılığı. Yerelleştirme kararı geri alınamaz." \
                                   "Çıkış: dosyayı vendor/ altına indir, oradan servis et."
kontrol onprem_image "$onprem_image" "Kutuya yeni bir konteyner girdi. Güncelleme yolu olmayan her bileşen borçtur (O-45)." \
                                   "Çıkış: gerçekten gerekli mi? Gerekliyse onprem/NOTICE.md'ye lisans satırı ekle (O-42)."
kontrol absender_fest "$absender_fest" "Koda gömülü yeni gönderen adresi. Kutuda o mail müşterinin sunucusundan çıkar ve DMARC yüzünden spam'e düşer (O-51)." \
                                   "Çıkış: adresi .env'den oku (SMTP_FROM, lib/mail.js getMailFrom), altı çağrıyı tek yardımcıya bağla."
kontrol csp_host    "$csp_host"    "vercel.json'ın CSP'sine yeni bir bulut adresi eklendi. Kutuya kopyalanırsa (O-52) tarayıcı onu ENGELLEMEZ." \
                                   "Çıkış: gerçekten SaaS'a mı özel? Öyleyse kabul; onprem/Caddyfile'a asla kopyalama."
kontrol merkez_istemci_host "$merkez_istemci_host" "Merkez istemcisine sabit praxura.de adresi eklendi (O-161 a, K6)." \
                                                   "Çıkış: Merkez adresi MERKEZ_URL env var'ından gelmeli, koda sabit yazılmaz."

# --- Sonuç ----------------------------------------------------------------
if [ -n "$ihlal" ]; then
  cat >&2 <<EOF

  ✗ COMMIT REDDEDİLDİ — on-prem tutarlılığı
$ihlal
  Kural: G8 — bulut zinciri büyümez (ONPREM_MIGRATION_PLAYBOOK.md §3).
  Sebep: SaaS ve on-prem TEK codebase'den çıkacak (G7). Bugün eklenen her
         zincir, paketleme sprintinde elle sökülecek demektir.

  Emin değilsen sor:  onprem ajanı  (dört soru sorar, hüküm verir)
  Tabanlar ve gerekçeleri: onprem/REGISTER.md §8

  Bilinçli istisna gerekiyorsa:  SKIP_ONPREM_GATE=1 git commit ...
  (ve tools/.onprem-baseline elle güncellenir — gerekçesiyle)

EOF
  exit 1
fi

if [ -n "$sikis" ]; then
  git add "$baseline_file" 2>/dev/null || true
  echo "  ✓ on-prem: bulut zinciri küçüldü ->$sikis. Taban sıkıştırıldı." >&2
fi

exit 0
