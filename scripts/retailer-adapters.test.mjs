import test from "node:test";
import assert from "node:assert/strict";
import {
  extractEmbeddedCatalogProducts,
  extractBimAktuelProducts,
  extractRetailerCategoryLinks,
  isRetailerProductUrl
} from "./retailer-adapters.mjs";

test("extracts official embedded product, brand, size, image and promotional price", () => {
  const payload = {
    products: [{
      productId: "SKU-77",
      name: "Örnek Süt 1 L",
      brand: { name: "Örnek" },
      size: "1 L",
      price: 89.9,
      salePrice: "79,90",
      originalPrice: "99,90",
      image: { url: "https://shop.example.test/images/milk.jpg" },
      url: "/urun/ornek-sut"
    }]
  };
  const html = '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify(payload) + '</script>';
  const [product] = extractEmbeddedCatalogProducts(html, "https://shop.example.test/kategori/sut", "migros");
  assert.equal(product.name, "Örnek Süt 1 L");
  assert.equal(product.brand, "Örnek");
  assert.equal(product.price, 79.9);
  assert.equal(product.originalPrice, 99.9);
  assert.equal(product.priceType, "indirimli");
  assert.equal(product.url, "https://shop.example.test/urun/ornek-sut");
  assert.equal(product.image, "https://shop.example.test/images/milk.jpg");
});

test("does not treat category totals or unrelated price objects as products", () => {
  const payload = { category: { name: "Süt", price: 20 }, summary: { total: 10 } };
  const html = '<script type="application/json">' + JSON.stringify(payload) + '</script>';
  assert.deepEqual(extractEmbeddedCatalogProducts(html, "https://shop.example.test/", "sok"), []);
});

test("recognizes each retailer's category URL pattern", () => {
  const cases = [
    ["migros", "https://www.migros.com.tr/", "/meyve-sebze-c-123"],
    ["carrefoursa", "https://www.carrefoursa.com/", "/online-alisverisi-tum-urunler/c/9577"],
    ["a101", "https://www.a101.com.tr/", "/kapida/meyve-sebze"],
    ["sok", "https://www.sokmarket.com.tr/", "/market-c-10"],
    ["bim", "https://www.bim.com.tr/", "/Categories/100/aktuel-urunler.aspx"],
    ["tarim-kredi", "https://www.tkkoop.com.tr/", "/kategori/gida"]
  ];
  for (const [retailer, base, path] of cases) {
    const html = '<a href="' + path + '">Meyve Sebze</a>';
    assert.ok(extractRetailerCategoryLinks(html, base, retailer).length > 0, retailer);
  }
});

test("recognizes product paths and never follows external category links", () => {
  assert.equal(isRetailerProductUrl("https://www.a101.com.tr/kapida/sut_p-12345", "a101"), true);
  assert.equal(isRetailerProductUrl("https://www.migros.com.tr/ornek-urun-p-a12345", "migros"), true);
  const html = '<a href="https://outside.example.test/category">Süt</a><a href="/market-c-10">Market</a>';
  assert.deepEqual(extractRetailerCategoryLinks(html, "https://www.sokmarket.com.tr/", "sok"), ["https://www.sokmarket.com.tr/market-c-10"]);
});

test("preserves pagination query links", () => {
  const html = '<a rel="next" href="?page=2">Sonraki</a>';
  assert.deepEqual(extractRetailerCategoryLinks(html, "https://www.carrefoursa.com/c/9577", "carrefoursa"), ["https://www.carrefoursa.com/c/9577?page=2"]);
});


test("extracts BİM's real Aktüel product card fields and ignores image-only banners", () => {
  const html = `
    <div class="product col-xl-3">
      <h2 class="subTitle">TURNA</h2>
      <h2 class="title">AYÇİÇEK YAĞI PET ŞİŞE</h2>
      <div class="gramajadet">• 5 L</div>
      <div class="text quantify">1.299,</div><span class="number">00</span><span class="curr">₺</span>
      <img src="https://cdn1.bim.com.tr/uploads/aktuel-urunler/oil_kucuk.jpg">
      <a href="/aktuel-urunler/aycicek-yagi-pet-sise/aktuel.aspx">Ürünü incele</a>
      <span data-id="72460"></span>
    </div>
    <div class="product justImage"><img src="https://cdn1.bim.com.tr/uploads/banner.jpg"></div>
    <div class="product col-xl-3">
      <h2 class="title">Fiyatı olmayan görsel</h2>
    </div>`;
  const products = extractBimAktuelProducts(html, "https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx");
  assert.equal(products.length, 1);
  assert.equal(products[0].brand, "TURNA");
  assert.equal(products[0].name, "AYÇİÇEK YAĞI PET ŞİŞE");
  assert.equal(products[0].packSize, "5 L");
  assert.equal(products[0].price, 1299);
  assert.equal(products[0].sku, "72460");
  assert.equal(products[0].image, "https://cdn1.bim.com.tr/uploads/aktuel-urunler/oil_kucuk.jpg");
  assert.equal(products[0].url, "https://www.bim.com.tr/aktuel-urunler/aycicek-yagi-pet-sise/aktuel.aspx");
  assert.equal(products[0].sourceMethod, "official-bim-aktuel-product-card");
});
