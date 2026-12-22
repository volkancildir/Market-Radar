import test from "node:test";
import assert from "node:assert/strict";
import { findBimProductDetailImage, findProductImage, normalizeProductImage } from "./product-images.mjs";

test("normalizes product image URLs and rejects generic assets", () => {
  assert.equal(normalizeProductImage("//cdn.example.test/products/milk.jpg", "https://shop.example.test/"), "https://cdn.example.test/products/milk.jpg");
  assert.equal(normalizeProductImage("/assets/logo-main.png", "https://shop.example.test/"), null);
  assert.equal(normalizeProductImage("data:image/png;base64,abc", "https://shop.example.test/"), null);
});

test("selects an image whose alt text identifies the exact product", () => {
  const html = '<img src="/images/123.jpg" alt="Duru Yerli Koçbaşı Nohut 1 Kg">';
  assert.equal(findProductImage(html, "https://shop.example.test/duru-nohut", "Duru Yerli Koçbaşı Nohut 1 Kg"),
    "https://shop.example.test/images/123.jpg");
});

test("does not reuse an unrelated logo or category hero as a product image", () => {
  const html = '<meta property="og:image" content="https://shop.example.test/assets/logo.png">' +
    '<img src="/images/hero.jpg" alt="Haftanın fırsatları">';
  assert.equal(findProductImage(html, "https://shop.example.test/urun/sut", "Örnek Süt 1 L"), null);
});

test("uses SKU evidence when the product image filename carries its SKU", () => {
  const html = '<img src="https://cdn.example.test/product/sku-ABC123.jpg" alt="Örnek Ürün">';
  assert.equal(findProductImage(html, "https://shop.example.test/urun/ornek", "Örnek Ürün", "ABC123"),
    "https://cdn.example.test/product/sku-ABC123.jpg");
});

test("does not choose a different product image just because it is the first image", () => {
  const html = '<img src="/images/chocolate.jpg" alt="Sütlü Çikolata">' +
    '<img src="/images/milk.jpg" alt="Tam Yağlı Süt 1 L">';
  assert.equal(findProductImage(html, "https://shop.example.test/urun/sut", "Tam Yağlı Süt 1 L"),
    "https://shop.example.test/images/milk.jpg");
});

test("finds a product pack shot linked by its image URL when the anchor sits beside the product title", () => {
  const html = '<h1>TK ANADOLU ÜZÜM SİRKESİ 750 ML</h1><a href="/assets/images/urun/base22/114962.jpg"><img src="/assets/images/urun/base22/114962-thumb.jpg" alt=""></a>';
  assert.equal(findProductImage(html, "https://www.tkkoop.com.tr/urun/tk-anadolu-uzum-sirkesi-750-ml", "TK ANADOLU ÜZÜM SİRKESİ 750 ML"),
    "https://www.tkkoop.com.tr/assets/images/urun/base22/114962.jpg");
});


test("finds the exact pack shot from Product JSON-LD when image tags lack alt text", () => {
  const html = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"TK Anadolu Üzüm Sirkesi 750 ML","image":["https://cdn.example.test/products/114962.jpg"]}</script>';
  assert.equal(findProductImage(html, "https://www.tkkoop.com.tr/urun/tk-anadolu-uzum-sirkesi-750-ml", "TK ANADOLU ÜZÜM SİRKESİ 750 ML"),
    "https://cdn.example.test/products/114962.jpg");
});

test("rejects a one-token overlap when there is no matching SKU", () => {
  const html = '<img src="/images/milk.jpg" alt="Süt">';
  assert.equal(findProductImage(html, "https://shop.example.test/urun/sut", "Sütlü Çikolata Aromalı Kahve 250 G"), null);
});

test("rejects an image that matches only a small part of a different product name", () => {
  const html = '<img src="/images/chocolate-milk.jpg" alt="Sütlü Çikolata">';
  assert.equal(findProductImage(html, "https://shop.example.test/urun/kahve", "Sütlü Çikolata Aromalı Kahve 250 G"), null);
});

test("recovers the official BİM product pack shot from its own detail page", () => {
  const html = '<div class="product-image"><img src="https://cdn1.bim.com.tr/uploads/aktuel-urunler/1731_buyuk_543X467_7343_sut.jpg"></div><h2>%0,5 Yağlı Süt</h2>';
  assert.equal(findBimProductDetailImage(html, "https://www.bim.com.tr/aktuel-urunler/-0-5-yagli-sut/aktuel.aspx"),
    "https://cdn1.bim.com.tr/uploads/aktuel-urunler/1731_buyuk_543X467_7343_sut.jpg");
});

test("does not use a BİM banner or a non-product page as a product image", () => {
  const banner = '<img src="https://cdn1.bim.com.tr/uploads/aktuel-urunler/banner.jpg">';
  assert.equal(findBimProductDetailImage(banner, "https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx"), null);
  assert.equal(findBimProductDetailImage(banner, "https://www.bim.com.tr/aktuel-urunler/ornek/aktuel.aspx"), null);
});
