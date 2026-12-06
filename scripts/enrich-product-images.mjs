import { readFile, writeFile } from "node:fs/promises";
import { extractBimAktuelProducts } from "./retailer-adapters.mjs";
import { findProductImage, normalizeProductImage } from "./product-images.mjs";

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
  const tokens = value => norm(value).split(" ").filter(token => token.length > 1 && !/^\\d+$/.test(token) && token !== brand);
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
const missing = offers.filter(x => !normalizeProductImage(x.imageUrl, x.sourceUrl));
const report = { checkedAt: new Date().toISOString(), missingBefore: missing.length, bimPages: 0, detailPages: 0, imagesAdded: 0, errors: [] };
const changed = new Set();

// BİM's older Aktüel records point to the exact official catalogue page. Re-read each
// unique page once, then attach only a product card with the same name and brand.
const bimOffers = missing.filter(x => x.market === "BİM" && /bim\.com\.tr/i.test(x.sourceUrl || ""));
// Older BİM rows only retained the homepage URL, so the previous pass re-fetched
// the homepage instead of the actual Aktüel catalogue. Always read the official
// catalogue page and match its product cards by product name and brand.
const bimPages = [...new Set([
  "https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx",
  ...bimOffers.map(x => x.sourceUrl).filter(url => url && !/^https:\/\/www\.bim\.com\.tr\/$/i.test(url))
])];
for (const url of bimPages) {
  await sleep(900);
  try {
    const { html } = await fetchHtml(url);
    report.bimPages++;
    const cards = extractBimAktuelProducts(html, url).filter(x => x.image);
    for (const offer of bimOffers.filter(x => !x.imageUrl)) {
      const match = cards.find(card => sameBimProduct(offer, card));
      const image = match && normalizeProductImage(match.image, url);
      if (!image) continue;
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
  }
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

report.missingAfter = offers.filter(x => !normalizeProductImage(x.imageUrl, x.sourceUrl)).length;
report.updatedOffers = changed.size;
await writeFile(FILE, JSON.stringify(offers, null, 2) + "\n");
await writeFile("data/image-enrichment-report.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
