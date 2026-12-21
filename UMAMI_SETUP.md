# Umami Analytics — Self-Host Kurulum

> ⚠️ **29.08.2026 — bu belge kurulum için geçerli, hukuki değerlendirmesi için DEĞİL.**
> Aşağıdaki "Cookie banner gerektirmez" cümlesi **yanlıştır** ve düzeltildi.
> `legal-de` değerlendirmesi (29.08.2026): § 25 Abs. 1 TDDDG teknoloji-nötrdür ve yalnız
> çerezleri değil, uç cihazda **zaten kayıtlı bilgiye erişimi** de kapsar. Umami script'i
> `screen`, `navigator.language` ve `document.referrer` alanlarını aktif olarak okur, yani
> kapsama girer. § 25 Abs. 2 Nr. 2 istisnası uymuyor: reichweitenmessung sayfanın
> sunulması için zorunlu değil, ve Almanya'da ayrı bir ölçüm istisnası yok.
> **En önemlisi:** § 25, kişisel veri işlenip işlenmediğinden **bağımsız** çalışır — yani
> "cookie-free" ve "anonim" olması muafiyet sağlamaz.
>
> Bu yüzden Umami **onay kapısının arkasındadır** (`cookie-consent.js`) ve öyle kalacaktır.
> Karar: `compliance/LEGAL_DECISIONS.md`, 29.08.2026.

DSGVO-dostu, cookie-free analytics — **ama einwilligungspflichtig** (yukarıya bakınız).

## VPS'te yapılacaklar (SSH ile n8n.infinitymade.de'ye bağlan)

### 1. DNS kaydı

Cloudflare/Hetzner DNS panelinde:
```
A record: analytics.infinitymade.de → <VPS_IP>  (proxy: off → Traefik LE için)
```

### 2. Env vars (`/opt/calendar-api/.env` veya stack root)

```bash
UMAMI_DB_PASSWORD=$(openssl rand -hex 24)
UMAMI_APP_SECRET=$(openssl rand -hex 32)
```

`.env` dosyasına ekle (docker-compose root'ta).

### 3. Deploy

```bash
cd /opt/calendar-api
docker compose pull umami umami-db
docker compose up -d umami umami-db
docker compose logs -f umami   # "Listening on port 3000" gör
```

### 4. İlk login

- `https://analytics.infinitymade.de` → default admin: `admin` / `umami`
- **İLK İŞ:** Şifreyi değiştir (Settings → Profile)
- Website ekle: Name=`infinitymade.de`, Domain=`infinitymade.de`
- Tracking code'u kopyala (Settings → Websites → Edit → Tracking code)

### 5. Tracking script'i siteye ekle

Herkese açık tanıtım sayfalarında ortak `cookie-consent.js` kullanılır. Bu dosya Umami betiğini ziyaretçi onay verdikten sonra Praxura’nın kendi adresinden yükler, istatistikleri mevcut Umami sunucusuna gönderir. Demo görüşmesi sayfası da aynı akışı kullanır. Randevu değiştirme bağlantıları, uygulama ve hasta randevusu sayfaları kapsam dışındadır.

Umami’de demo görüşmesi için üç olay bulunur:

1. `demo_buchung_klick` — Görüşme sayfasına giden bağlantıya tıklama.
2. `demo_buchung_zeit_gewaehlt` — Saat seçme.
3. `demo_buchung_bestaetigt` — Rezervasyon API’sinden başarılı yanıt alma.

Olaylar sadece adlarıyla gönderilir. Form içeriği, seçilen saat ve rezervasyon kodu ölçüm verisine girmez.

### 6. Doğrulama

- Gizli pencerede `praxura.de` aç. Onaydan önce Umami’ye ağ isteği gitmediğini kontrol et.
- Onay verildiğinde tarayıcının Ağ sekmesinde `/vendor/umami-tracker.js` dosyasının yüklendiğini ve Umami sunucusuna giden `/api/send` isteğinin başarılı olduğunu doğrula. Umami panelinde aynı sayfa görüntülemesi görünmeli.
- Onayı geri alıp sayfayı yenile. Umami’ye yeni istek gitmediğini kontrol et.
- Rezervasyon onay olayını test ortamında, sahte rezervasyon yanıtıyla doğrula.

## Notlar

*(legal-de 11.10.2026)*

- Umami setzt keine Cookies, greift aber auf das Endgerät zu (screen, language, referrer) → § 25 Abs. 1 TDDDG, **einwilligungspflichtig**; Skript lädt nur nach Zustimmung über `cookie-consent.js` (Entscheidung 29.08.2026).
- IP wird mit Tages-Salt gehasht → **pseudonym, nicht anonym** (ErwG 26 DSGVO).
- Daten auf eigenem Hetzner-VPS (Verantwortlicher: Yavuz Kemal Demir); Hetzner ist Auftragsverarbeiter — durch den bestehenden Hetzner-AVV abgedeckt, kein eigener Umami-AVV.
- Datenschutztext: maßgeblich ist `datenschutz.html` (legal-de-Fassung 29.08.2026).
