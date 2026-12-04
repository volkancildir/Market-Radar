import test from "node:test";
import assert from "node:assert/strict";
import { findProductImage, normalizeProductImage } from "./product-images.mjs";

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
  const html = '<meta property="og:image" content="https://cdn.example.test/product/sku-ABC123.jpg">';
  assert.equal(findProductImage(html, "https://shop.example.test/urun/ornek", "Örnek Ürün", "ABC123"),
    "https://cdn.example.test/product/sku-ABC123.jpg");
});

test("does not choose a different product image just because it is the first image", () => {
  const html = '<img src="/images/chocolate.jpg" alt="Sütlü Çikolata">' +
    '<img src="/images/milk.jpg" alt="Tam Yağlı Süt 1 L">';
  assert.equal(findProductImage(html, "https://shop.example.test/urun/sut", "Tam Yağlı Süt 1 L"),
    "https://shop.example.test/images/milk.jpg");
});
