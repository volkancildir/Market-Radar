import test from "node:test";
import assert from "node:assert/strict";
import { extractBimAktuelProducts } from "./retailer-adapters.mjs";

test("BİM Aktüel parser selects a populated lazy image attribute when src is empty", () => {
  const html = '<div class="product card"><h2 class="subTitle">SEK</h2><h2 class="title">%0,5 Yağlı Süt</h2><div class="text quantify">39</div><div class="number">90</div><div class="gramajadet">1 L</div><img src="" data-src="/Content/Images/sek-sut.webp"><a href="/Categories/100/aktuel-urunler/sek/aktuel.aspx">Ürün</a></div>';
  const rows = extractBimAktuelProducts(html, "https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].image, "https://www.bim.com.tr/Content/Images/sek-sut.webp");
});
