import { readFile, writeFile } from "node:fs/promises";

const registry = JSON.parse(await readFile("data/source-registry.json", "utf8"));
const offers = JSON.parse(await readFile("data/offers.json", "utf8"));
const report = { checkedAt: new Date().toISOString(), sources: [] };

function parsePrice(value) {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return null;
  const normalized = value.replace(/[^0-9,.-]/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? n : null;
}
function walk(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) { for (const item of node) walk(item, out); return out; }
  const type = node["@type"];
  const isProduct = type === "Product" || (Array.isArray(type) && type.includes("Product"));
  if (isProduct && node.name) {
    const rawOffers = Array.isArray(node.offers) ? node.offers : [node.offers ?? {}];
    const priceOffer = rawOffers.find(x => x && (x.price != null || x.lowPrice != null));
    const price = parsePrice(priceOffer?.price ?? priceOffer?.lowPrice ?? node.price);
    const currency = String(priceOffer?.priceCurrency ?? "TRY").toUpperCase();
    if (price != null && currency === "TRY") out.push({
      name: String(node.name).trim(),
      price,
      sku: node.sku ?? node.gtin13 ?? node.productID ?? null,
      url: node.url ?? priceOffer?.url ?? null,
      brand: typeof node.brand === "string" ? node.brand : node.brand?.name ?? null,
      image: Array.isArray(node.image) ? node.image[0] : (typeof node.image === "string" ? node.image : node.image?.url ?? null),
      currency
    });
  }
  for (const value of Object.values(node)) if (value && typeof value === "object") walk(value, out);
  return out;
}

async function findPageImage(url) {
  try {
    const response = await fetch(url, {
      headers: { "user-agent": "MarketRadarPublicPriceReader/1.0 (+https://volkancildir.github.io/Market-Radar/)", "accept": "text/html" },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) return null;
    const html = (await response.text()).slice(0, 2_000_000);
    const match = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    if (!match?.[1]) return null;
    const imageUrl = new URL(match[1], url).href;
    return imageUrl.startsWith("https://") ? imageUrl : null;
  } catch { return null; }
}

for (const retailer of registry.retailers) {
  const url = retailer.fetchUrl ?? retailer.officialUrl;
  const row = { id: retailer.id, name: retailer.name, url, status: "failed", httpStatus: null, productsFound: 0, added: 0, error: null };
  try {
    const response = await fetch(url, {
      headers: {
        "user-agent": "MarketRadarPublicPriceReader/1.0 (+https://volkancildir.github.io/Market-Radar/)",
        "accept": "text/html,application/xhtml+xml"
      },
      signal: AbortSignal.timeout(25000)
    });
    row.httpStatus = response.status;
    if (!response.ok) throw new Error("HTTP " + response.status);
    const html = await response.text();
    if (html.length > 8_000_000) throw new Error("HTML size limit exceeded");
    const scripts = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    const found = [];
    for (const match of scripts) {
      try { walk(JSON.parse(match[1]), found); } catch { /* invalid JSON-LD is ignored, not guessed */ }
    }
    const unique = [...new Map(found.map(p => [p.sku || p.name, p])).values()];
    row.productsFound = unique.length;
    const checkedAt = new Date().toISOString();
    for (const p of unique) {
      const productUrl = p.url ? new URL(p.url, url).href : url;
      const key = p.name.toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
      let imageUrl = p.image && /^https:\/\//i.test(p.image) ? p.image : null;
      if (!imageUrl && productUrl !== url) imageUrl = await findPageImage(productUrl);
      const duplicate = offers.find(o => o.market === retailer.name && o.productName.toLocaleLowerCase("tr").replace(/\s+/g, " ").trim() === key && (!o.packSize || !p.packSize || o.packSize === p.packSize));
      if (duplicate) {
        if (duplicate.price !== p.price) {
          duplicate.previousPrice = duplicate.price;
          duplicate.priceChangedAt = checkedAt;
        }
        duplicate.price = p.price;
        duplicate.currency = "TRY";
        duplicate.checkedAt = checkedAt;
        duplicate.sourceUrl = productUrl;
        duplicate.sourceMethod = "official-jsonld-product-offer";
        duplicate.sourceNote = "Otomatik okuyucu tarafından resmî sayfadaki JSON-LD Product/Offer alanından son kontrolde güncellendi.";
        duplicate.verification = "official-structured-data";
        duplicate.automatedRefresh = "public-jsonld";
        if (imageUrl) duplicate.imageUrl = imageUrl;
        if (p.brand) duplicate.brand = p.brand;
        if (p.sku) duplicate.sourceSku = p.sku;
        row.added++;
        continue;
      }
      offers.push({
        id: "auto-" + retailer.id + "-" + (p.sku || Buffer.from(key).toString("base64url").slice(0, 18)),
        market: retailer.name,
        productName: p.name,
        packSize: null,
        sourceSku: p.sku,
        brand: p.brand,
        imageUrl,
        price: p.price,
        originalPrice: null,
        currency: "TRY",
        priceType: "normal",
        sourceUrl: productUrl,
        checkedAt,
        region: "Resmî sayfanın herkese açık görünümü; ilçe/şube kapsamı doğrulanmadı",
        district: null,
        sourceMethod: "official-jsonld-product-offer",
        sourceNote: "Otomatik okuyucu tarafından resmî sayfadaki JSON-LD Product/Offer alanından alındı.",
        verification: "official-structured-data",
        automatedRefresh: "public-jsonld"
      });
      row.added++;
    }
    row.status = unique.length ? "structured_products_found" : "page_reached_no_public_product_schema";
    row.note = unique.length
      ? "Resmî JSON-LD Product/Offer alanları bulundu; otomatik kayıtlar eklendi."
      : "Sayfa açıldı ancak güvenilir Product+Offer şeması bulunamadı. Fiyat üretilmedi.";
    row.sampleProducts = unique.slice(0, 5).map(p => ({ name: p.name, price: p.price }));
  } catch (error) {
    row.error = String(error?.message ?? error);
    row.status = "fetch_failed";
  }
  report.sources.push(row);
}
await writeFile("data/offers.json", JSON.stringify(offers, null, 2) + "\n");
await writeFile("data/fetch-report.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
