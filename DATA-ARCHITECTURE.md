# MarketRadar — yeni veri mimarisi

## Ürün hedefi
İstanbul'da 39 ilçe seçimiyle sekiz marketin fiyatlarını karşılaştırmak: Migros, CarrefourSA, A101, ŞOK, BİM, Happy Center, Bizim Toptan ve Tarım Kredi.

## Veri ilkeleri
- Kaynak yalnızca marketin kendi resmî alan adıdır.
- Ürün adı, gramaj, marka/varyant ve paket adedi ayrı tutulur. Aynı ürün olduğu doğrulanmadan fiyatlar kıyaslanmaz.
- Normal fiyat, indirimli fiyat, kart fiyatı, sepet koşullu fiyat ve koli/paket fiyatı farklı türlerdir.
- İlçe/şube fiyatı teyit edilmediyse fiyat İstanbul geneli veya seçili şube fiyatı gibi sunulmaz.
- Kaynakta fiyat bulunamazsa boş bırakılır; tahmin veya üçüncü taraf fiyatı kullanılmaz.
- Her gözlemde kaynak URL'si ve kontrol zamanı bulunur.

## Uygulama
`index.html` yeni mobil uyumlu arayüzdür. `data/offers.json` resmî kaynaklardan gözlemlenen fiyatları tutar. `data/source-registry.json` her marketin resmî sayfasını ve erişim durumunu kaydeder. `scripts/fetch-offers.mjs` herkese açık sayfalardaki JSON-LD Product/Offer verilerini kontrol edip yalnızca açıkça sunulan fiyatları ekler. `.github/workflows/sync-official-prices.yml` altı saatte bir kontrol yapar.

## Kamuya açık resmî fiyat karşılaştırma kaynağı
TÜBİTAK'ın Market Fiyatı platformu (https://marketfiyati.org.tr/) şube bazlı fiyatlar sunan resmî referans olarak arayüze eklendi. Platformun kendi açıklamasına göre seçili listemizdeki Migros, CarrefourSA, A101, ŞOK, BİM ve Tarım Kredi burada bulunuyor; Happy Center ve Bizim Toptan için bu platform veri sağlamıyor. Belgelenmiş/izinli API erişimi doğrulanmadan gizli uç nokta veya oturum verisi kullanılmaz.

## Otomatik çekim sınırı
Bu sürüm CAPTCHA, oturum açma, özel API veya erişim kısıtlaması aşmaz. Sayfa erişilebilir ama yapılandırılmış fiyat verisi yoksa bunu raporlar; HTML metninden tahmini ürün/fiyat eşleştirmesi yapmaz. Marketlerden otomatik veri paylaşım izni ve bölgesel fiyat kapsamı ayrıca teyit edilmelidir.

## Mevcut kaynak durumu
- CarrefourSA, A101, ŞOK, Happy Center, Bizim Toptan ve Tarım Kredi: resmî sayfalarda fiyat örnekleri gözlemlendi.
- Migros: ürün detayları görüldü, bu kontrolde fiyat herkese açık sayfa çıktısında bulunamadı.
- BİM: resmî aktüel katalog sayfası mevcut; sürekli gıda kataloğu ve mağaza bazlı fiyat kapsamı ayrıca test ediliyor.
