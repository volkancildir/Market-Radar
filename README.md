# Market-Radar

ŞOK, A101, BİM, Migros ve CarrefourSA ürünlerini bölge, ürün çeşidi ve fiyat türüyle karşılaştırmayı amaçlayan proje.

## Mevcut durum
- Mobil uyumlu arayüz önizlemesi: [GitHub Pages](https://volkancildir.github.io/Market-Radar/)
- Arayüzde demo fiyatlar kaldırıldı; doğrulanmış canlı fiyat henüz gösterilmiyor.
- `data/offers.json` canlı teklifler için boş veri dosyasıdır; örnek fiyat içermez.
- GitHub Actions, resmî market alan adı, fiyat, kaynak bağlantısı, zaman ve demo kayıt yasağını otomatik doğrular.
- Canlı veri kaynakları ve bölgesel fiyat kuralları için [DATA-ARCHITECTURE.md](DATA-ARCHITECTURE.md) dosyasına bakın.
- Standart ürün/fiyat kayıt yapısı: [data/offer.schema.json](data/offer.schema.json).

## Temel hedefler
- Beş marketin ürünlerini karşılaştırmak
- Barkod, marka, ürün adı ve miktarla doğru ürün eşleştirmesi
- İl/ilçe/mahalle veya hizmet veren mağaza bazında fiyat ayrımı
- Normal fiyat ve koşullu kampanya fiyatını ayrı göstermek
- Saatlik güncelleme hedefi ve fiyat geçmişi
- Kaynak ve son kontrol zamanını görünür tutmak

Canlı fiyat entegrasyonu, marketlerin resmî/izinli veri erişim yöntemleri doğrulandıktan sonra etkinleştirilecektir. Doğrulama komutu: `node scripts/validate-data.mjs`.

- Resmî kaynak doğrulama tablosu: [data/source-registry.json](data/source-registry.json).
- Marketlerden resmî veri erişim izni istemek için iletişim planı ve hazır talep metni: [docs/official-contact-plan.md](docs/official-contact-plan.md).
