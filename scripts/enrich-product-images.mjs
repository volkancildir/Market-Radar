import { readFile, writeFile } from "node:fs/promises";
import { extractBimAktuelProducts } from "./retailer-adapters.mjs";
import { findBimProductDetailImage, findProductImage, normalizeProductImage } from "./product-images.mjs";

const FILE = "data/offers.json";
const UA = "MarketRadarImageEnricher/1.0 (+https://volkancildir.github.io/Market-Radar/)";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function norm(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
}
function sameBimProduct(offer, product) {
  const a = norm(offer.productName), b = norm(product.name);
  if (!a || !b) return false;
  if (a === b) return true;
  const brand = norm(offer.brand);
  if (!brand || brand !== norm(product.brand)) return false;
  const tokens = value => norm(value).split(" ").filter(token => token.length > 1 && !/^\d+$/.test(token) && token !== brand);
  const left = tokens(a), right = tokens(b);
  const common = left.filter(token => right.includes(token)).length;
  return common >= 2 && common / Math.max(left.length, right.length, 1) >= 0.8;
}
async function fetchHtml(url) {
  const response = await fetch(url, {
    headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,*/*;q=0.8" },
    redirect: "follow", signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("HTTP " + response.status);
  const html = await response.text();
  if (html.length > 8_000_000) throw new Error("HTML size limit exceeded");
  return { html, finalUrl: response.url || url };
}

const offers = JSON.parse(await readFile(FILE, "utf8"));
function isTrustedRetailerImage(offer) {
  const normalized = normalizeProductImage(offer.imageUrl, offer.sourceUrl);
  if (!normalized) return false;
  try {
    const url = new URL(normalized);
    const path = decodeURIComponent(url.pathname);
    if (offer.market === "BİM") {
      return url.hostname === "cdn1.bim.com.tr" &&
        /\.(?:jpe?g|png|webp)$/i.test(path) &&
        /\/uploads\/aktuel-urunler\//i.test(path) &&
        !/(?:logo|placeholder|banner|hero|category|icon|sprite)/i.test(path);
    }
    if (offer.market === "Tarım Kredi") {
      return url.hostname === "www.tkkoop.com.tr" &&
        /\/assets\/images\/urun\//i.test(path) &&
        /\.(?:jpe?g|png|webp)$/i.test(path);
    }
    return true;
  } catch { return false; }
}
const missing = offers.filter(x => !isTrustedRetailerImage(x));
const report = { checkedAt: new Date().toISOString(), missingBefore: missing.length, bimPages: 0, detailPages: 0, imagesAdded: 0, errors: [] };
const changed = new Set();

// BİM records can carry a category-page URL as if it were a product photo.
// Treat only the retailer's actual product-packshot CDN images as valid, then
// recover the exact image from each product's own official detail page.
const bimOffers = missing.filter(x => x.market === "BİM" && /bim\.com\.tr/i.test(x.sourceUrl || ""));
for (const offer of bimOffers) {
  if (!isTrustedRetailerImage(offer)) offer.imageUrl = null;
}
const bimCategoryPages = [...new Set([
  "https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx",
  ...bimOffers.map(x => x.sourceUrl).filter(url => /\/Categories\/\d+\/aktuel-urunler\.aspx/i.test(url || ""))
])];
for (const url of bimCategoryPages) {
  await sleep(700);
  try {
    const { html } = await fetchHtml(url);
    report.bimPages++;
    const cards = extractBimAktuelProducts(html, url).filter(x => x.image);
    for (const offer of bimOffers.filter(x => !x.imageUrl)) {
      const match = cards.find(card => sameBimProduct(offer, card));
      const image = match && normalizeProductImage(match.image, url);
      if (!image || !isTrustedRetailerImage({ ...offer, imageUrl: image })) continue;
      offer.imageUrl = image;
      if (match.url && match.url !== url) offer.sourceUrl = match.url;
      if (!offer.sourceSku && match.sku) offer.sourceSku = match.sku;
      offer.imageSource = "BİM resmî ürün kataloğu";
      offer.imageAttribution = "BİM resmî ürün kartı";
      offer.imageVerifiedAt = report.checkedAt;
      changed.add(offer.id);
      report.imagesAdded++;
    }
  } catch (error) {
    report.errors.push({ market: "BİM", url, error: String(error.message ?? error) });
    if (/HTTP (?:403|429)/.test(String(error.message ?? error))) break;
  }
}

// Product detail pages expose the exact product pack shot more reliably than
// the broad catalogue cards. Fetch each unique public product URL only once.
const bimDetailPages = [...new Set(bimOffers
  .filter(x => !x.imageUrl && /bim\.com\.tr\/aktuel-urunler\/.+\/aktuel\.aspx/i.test(x.sourceUrl || ""))
  .map(x => x.sourceUrl))];
// Keep the same two-request concurrency as the official catalogue crawler.
for (let offset = 0; offset < bimDetailPages.length; offset += 2) {
  const batch = bimDetailPages.slice(offset, offset + 2);
  await Promise.all(batch.map(async url => {
    await sleep(700);
    try {
      const { html, finalUrl } = await fetchHtml(url);
      report.detailPages++;
      const pageOffers = bimOffers.filter(x => !x.imageUrl && x.sourceUrl === url);
      for (const offer of pageOffers) {
        const found = findBimProductDetailImage(html, finalUrl) || findProductImage(html, finalUrl, offer.productName, offer.sourceSku);
        const image = normalizeProductImage(found, finalUrl);
        if (!image || !isTrustedRetailerImage({ ...offer, imageUrl: image })) continue;
        offer.imageUrl = image;
        offer.imageSource = "BİM resmî ürün detay sayfası";
        offer.imageAttribution = "BİM resmî ürün sayfası";
        offer.imageVerifiedAt = report.checkedAt;
        changed.add(offer.id);
        report.imagesAdded++;
      }
    } catch (error) {
      report.errors.push({ market: "BİM", url, error: String(error.message ?? error) });
    }
  }));
}
// For Tarım Kredi and other records that have a product-specific official URL,
// inspect the actual detail page. Never borrow a homepage banner or another card's image.
const detailOffers = missing.filter(x => !x.imageUrl && x.sourceUrl &&
  /tkkoop\.com\.tr\/urun\//i.test(x.sourceUrl));
for (const offer of detailOffers) {
  await sleep(900);
  try {
    const { html, finalUrl } = await fetchHtml(offer.sourceUrl);
    report.detailPages++;
    const image = findProductImage(html, finalUrl, offer.productName, offer.sourceSku);
    const safe = normalizeProductImage(image, finalUrl);
    if (!safe) continue;
    offer.imageUrl = safe;
    offer.imageSource = "Tarım Kredi resmî ürün sayfası";
    offer.imageAttribution = "Tarım Kredi resmî ürün sayfası";
    offer.imageVerifiedAt = report.checkedAt;
    changed.add(offer.id);
    report.imagesAdded++;
  } catch (error) {
    report.errors.push({ market: offer.market, url: offer.sourceUrl, error: String(error.message ?? error) });
  }
}

report.missingAfter = offers.filter(x => !isTrustedRetailerImage(x)).length;
report.updatedOffers = changed.size;
await writeFile(FILE, JSON.stringify(offers, null, 2) + "\n");
await writeFile("data/image-enrichment-report.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
