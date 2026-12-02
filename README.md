# Market-Radar

Migros, CarrefourSA, A101, ŞOK, BİM, Happy Center, Bizim Toptan ve Tarım Kredi ürünlerini bölge, ürün çeşidi ve fiyat türüyle karşılaştırmayı amaçlayan proje.

## Mevcut durum
- Mobil uyumlu arayüz önizlemesi: [GitHub Pages](https://volkancildir.github.io/Market-Radar/)
- Arayüzde demo fiyatlar kaldırıldı; doğrulanmış canlı fiyat henüz gösterilmiyor.
- `data/offers.json` canlı teklifler için boş veri dosyasıdır; örnek fiyat içermez.
- GitHub Actions, resmî market alan adı, fiyat, kaynak bağlantısı, zaman ve demo kayıt yasağını otomatik doğrular.
- Canlı veri kaynakları ve bölgesel fiyat kuralları için [DATA-ARCHITECTURE.md](DATA-ARCHITECTURE.md) dosyasına bakın.
- Standart ürün/fiyat kayıt yapısı: [data/offer.schema.json](data/offer.schema.json).

## Temel hedefler
- Sekiz marketin ürünlerini karşılaştırmak
- Barkod, marka, ürün adı ve miktarla doğru ürün eşleştirmesi
- İl/ilçe/mahalle veya hizmet veren mağaza bazında fiyat ayrımı
- Normal fiyat ve koşullu kampanya fiyatını ayrı göstermek
- Saatlik güncelleme hedefi ve fiyat geçmişi
- Kaynak ve son kontrol zamanını görünür tutmak

Canlı fiyat entegrasyonu, marketlerin resmî/izinli veri erişim yöntemleri doğrulandıktan sonra etkinleştirilecektir. Doğrulama komutu: `node scripts/validate-data.mjs`.

- Resmî kaynak doğrulama tablosu: [data/source-registry.json](data/source-registry.json).
- Marketlerden resmî veri erişim izni istemek için iletişim planı ve hazır talep metni: [docs/official-contact-plan.md](docs/official-contact-plan.md).


## Yeni arayüz ve kategori sistemi
- İstanbul dahil 81 il ve 973 ilçe; İstanbul seçildiğinde tüm ilçeler listelenir.
- 12 ana kategori, 47 alt kategori ve 239 ürün tipiyle kademeli filtreleme.
- Marka, market, fiyat türü ve veri güveni filtreleri.
- Ürün kartlarında kaynak bağlantısı, son kontrol zamanı, barkod/konum/şube/kategori güven uyarıları.
- TÜBİTAK Market Fiyatı'nın genel karşılaştırma akışı referans alınmıştır; tasarım veya veri kopyalanmamıştır. Kullanım koşulları nedeniyle TÜBİTAK sitesinden izinsiz veri çekilmez.

**Canlı fiyat durumu:** Sekiz marketin hiçbirinde otomatik veri erişim izni doğrulanmış değildir. Bu nedenle ürün/fiyat kayıtları henüz çekilmiyor. Arayüz ve filtre sistemi çalışır; gerçek fiyatların gösterilmesi için marketlerden yetkili veri akışı veya yazılı izin gerekir.
