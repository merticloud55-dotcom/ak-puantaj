# AK Puantaj

Şantiyeler için puantaj, personel ve maliyet takibi yapan Android uygulaması. Android 5.0 ve üzerinde çalışır, Android 16 (API 36) hedeflidir.

**v2.0:** Veriler bulutta (Firebase) tutulur ve tüm telefonlarda anında eşitlenir. Telefon numarası + şifre ile giriş vardır, üç ayrı rol bulunur:

| Rol | Yetki |
|---|---|
| **Yönetici** | Her şey: şantiyeler, personel, ücretler, puantaj, giderler, avans/ödemeler, raporlar, kullanıcı onayı |
| **Şantiye şefi** | Sadece atandığı şantiyelerin puantajını girer ve gider ekler. Ücretleri ve ödemeleri **göremez**. |
| **Çalışan** | Sadece **kendi** çalıştığı günleri, mesaisini, hakedişini ve aldığı avansları görür. Değiştiremez. |

Yetkiler sadece ekranda gizlenmiyor, sunucudaki güvenlik kurallarıyla ([`firebase/firestore.rules`](firebase/firestore.rules)) da zorunlu tutuluyor.

> **Kurulum:** Uygulamanın çalışması için bir kerelik Firebase projesi açılması gerekir. Adımlar [FIREBASE_KURULUM.md](FIREBASE_KURULUM.md) dosyasında.

**Hazır APK:** [`dist/AK-Puantaj.apk`](dist/AK-Puantaj.apk). Telefona indirip kurun. İlk kurulumda "Bilinmeyen kaynaklardan yüklemeye izin ver" seçeneğini açmanız gerekir.

## Özellikler
- **Özet ekranı:** bugün çalışan sayısı, aktif şantiyeler, bu ayın işçilik ve gider toplamı, son hareketler, hızlı işlemler
- **Şantiyeler:** ad, işveren, adres, bütçe, aktif/kapalı durumu, şantiye bazında maliyet ve bütçe kullanımı
- **Personel:** ad, telefon, TC, görev, şantiye, günlük yevmiye veya aylık maaş, mesai ücreti, IBAN, aktif/ayrıldı durumu
- **Günlük puantaj:** Tam / Yarım / Gelmedi / İzinli / Raporlu / Tatil, fazla mesai saati, not, "Hepsi Tam" ve "Dünü kopyala" kısayolları
- **Aylık çizelge:** personel × gün tablosu. Hücreye dokunarak durum değiştirilir, uzun basınca mesai ve not girilir.
- **Finans:** şantiye giderleri (kategori, ödeme şekli, tedarikçi) ve personel avans, maaş ödemesi, prim, kesinti kayıtları
- **Raporlar:** aylık personel hakedişi (gün, mesai, hakediş, ödenen, kalan) ve şantiye maliyet raporu. PDF çıktısı/yazdırma, Excel (CSV) dışa aktarma, WhatsApp vb. ile paylaşma.
- **Ayarlar:** firma adı, para birimi, günlük çalışma saati, mesai çarpanı, aylık maaş gün böleni, JSON yedek alma ve geri yükleme
- **Kullanıcılar:** firma kodu ile katılım, onay/ret, rol ve şantiye atama, şifre sıfırlama, firmadan çıkarma
- **Hesabım:** şifre değiştirme, çıkış
- Önceki çevrimdışı sürümün verileri, yönetici ilk girişte buluta aktarılabilir.

### Hesaplama kuralları
- Yevmiyeli personel: (Tam + 0,5 × Yarım) × yevmiye. "Tatil" günü isteğe bağlı olarak ücretli sayılabilir.
- Aylık maaşlı personel: maaş ÷ 30 × (Tam + 0,5 × Yarım + İzinli + Tatil). "Gelmedi" ve "Raporlu" günler ücretten düşülür.
- Fazla mesai: girilen saat ücreti veya (günlük ücret ÷ 8 × 1,5)
- Kalan = Hakediş + Prim − Kesinti − Avans − Ödenen

## Yapı
- `app/src/assets/` içinde uygulamanın kendisi (HTML/CSS/JS). `config.js` Firebase proje ayarlarını, `cloud.bundle.js` paketlenmiş Firebase kütüphanesini içerir.
- `web/cloud.js` Firebase bağlantısıdır: `npx esbuild web/cloud.js --bundle --minify --format=iife --target=es2017 --outfile=app/src/assets/cloud.bundle.js`
- `firebase/` güvenlik kurallarını ve emülatör ayarlarını içerir.
- `test/e2e.js` uçtan uca testtir: 3 kullanıcı ile kayıt, onay, puantaj ve 40 güvenlik/işlev kontrolü yapar. Çalıştırmak için `cd firebase && npx firebase emulators:exec --project demo-akp "node ../test/e2e.js"`.
- `app/src/java/.../MainActivity.java` içinde Android WebView kabuğu: dosya kaydetme/açma, PDF yazdırma, paylaşma, arama
- `build.sh` Gradle olmadan APK derler

## Derleme
```bash
sudo apt-get install android-sdk-platform-23 aapt zipalign apksigner dalvik-exchange openjdk-17-jdk curl
./build.sh   # çıktı: dist/AK-Puantaj.apk
```
İmza anahtarı (`release.keystore`) ilk derlemede oluşturulur ve git'e eklenmez. Güncellemelerin eskisinin üzerine kurulabilmesi için aynı anahtarı saklayın.
