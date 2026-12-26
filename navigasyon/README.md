# AK Navigasyon

Telefona uygulama gibi eklenebilen, radar uyarılı ve trafik durumlu sesli navigasyon. Puantaj uygulamasından ayrıdır, onun verisine dokunmaz.

- **Yol tarifi:** en çok üç seçenek, durak ekleme, ücretli yol/otoyol istemiyorum, yoldan çıkınca yeniden hesaplama, Türkçe ses
- **Radarlar:** hız radarı, kırmızı ışık kamerası, ortalama hız koridoru (ortalama hızını hesaplar); yaklaşırken ses ve ekran uyarısı
- **Hedefsiz sürüş:** rota olmadan öndeki radarları haber verir
- **Hız:** anlık hız, yolun sınırı, aşımda kırmızı gösterge
- **Canlı trafik:** yoğunluk renkleri, kaza/çalışma/kapalı yol, trafiğe göre süre, 5 dakikada bir daha hızlı yol kontrolü
- **Yol üstünde:** benzinlik, şarj, mola, yemek; ev, iş ve kayıtlı yerler; kendi radar/kaza bildirimlerin (yalnızca bu telefonda)
- 3B harita (pencereli binalar, çatı, gölge), TomTom anahtarıyla uydu görünümü ya da düz harita; gece otomatik koyu, ekranı açık tutma, konum paylaşma bağlantısı (`?hedef=enlem,boylam&ad=...`)

## Canlı trafik anahtarı
Trafik verisi TomTom'dan gelir ve ücretsiz bir anahtar ister. Anahtar uygulamada **Ayarlar → Canlı trafik** bölümüne girilir, yalnızca o telefonda saklanır. Depoya anahtar yazmayın. Anahtar yoksa uygulama trafiksiz çalışır ve bunu rotada açıkça yazar.

## Veri kaynakları
| İş | Kaynak |
|---|---|
| Harita | OpenFreeMap (yedek: OpenStreetMap) |
| Arama | Photon (yedek: Nominatim); anahtar varsa TomTom |
| Rota | OSRM, Valhalla (FOSSGIS); anahtar varsa TomTom |
| Radar, hız sınırı, benzinlik vb. | OpenStreetMap (Overpass) |
| Trafik | TomTom |

OSRM, Valhalla, Photon ve Overpass gönüllü sunuculardır; kişisel kullanım içindir, çok kullanıcılı yayında kendi sunucunuz ya da ücretli servis gerekir. Radar kayıtları eksik olabilir. Web uygulaması olduğu için ekran kapanınca yönlendirme durur.

## Radar listesi
Türkiye'nin radar listesi her yayında `radar-indir.js` ile OpenStreetMap'ten indirilir ve `radarlar.json` olarak siteye konur; bu sayede sunucular meşgulken de çalışır. Tazelemek için GitHub'da **Actions → Web uygulamasını yayınla → Run workflow**. Liste bir aydan eskiyse ya da yoksa uygulama noktaları doğrudan sunucudan ister.

## Yapı ve test
`geo.js` hesaplar ve metinler, `veri.js` ağ istekleri, `app.js` ekranlar ve sürüş, `vendor/` MapLibre GL 5. Dosya listesi değişirse `sw.js` içindeki sürümü artırın.

Test (internete çıkmaz, Playwright gerekir): `node test/navigasyon.js`

Yayın: GitHub Pages, `pages.yml` iş akışı ile `/navigasyon/` adresinde.
