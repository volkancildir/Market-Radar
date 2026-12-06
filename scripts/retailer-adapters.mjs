const CATEGORY_WORDS = /meyve|sebze|et|tavuk|balik|balık|süt|sut|peynir|kahvalti|kahvaltı|temel gida|temel gıda|atistirmalik|atıştırmalık|icecek|içecek|temizlik|kisisel bakim|kişisel bakım|bebek|ev yasam|ev yaşam|dondurma|donuk|firin|fırın|bakliyat|makarna|kahve|cay|çay|pet shop|evcil hayvan|kozmetik|elektronik|kirtasiye|kırtasiye|aktüel|aktuel/i;
const PRODUCT_NAME_KEYS = ["name", "productName", "title", "displayName", "product_title", "label"];
const PRODUCT_ID_KEYS = ["sku", "productId", "product_id", "gtin", "gtin13", "barcode", "ean", "productCode", "itemId", "variantId"];
const PRICE_KEYS = ["memberPrice", "cardPrice", "cartPrice", "campaignPrice", "discountedPrice", "salePrice", "finalPrice", "currentPrice", "sellingPrice", "price", "unitPrice"];
const IMAGE_KEYS = ["image", "imageUrl", "imageURL", "thumbnail", "thumbnailUrl", "mainImage", "primaryImage"];
const URL_KEYS = ["url", "productUrl", "canonicalUrl", "href", "link", "pdpUrl"];

function textValue(value) {
  if (typeof value === "string" || typeof value === "number") return String(value).replace(/\s+/g, " ").trim();
  return "";
}
function priceValue(value) {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 && value < 1e7 ? value : null;
  if (typeof value === "object" && value) {
    for (const key of ["value", "amount", "formattedValue", "formatted", "gross", "current"]) {
      const result = priceValue(value[key]);
      if (result) return result;
    }
    return null;
  }
  if (typeof value !== "string") return null;
  const s = value.replace(/[^\d,.-]/g, "").trim();
  if (!s) return null;
  let normalized = s;
  if (s.includes(",") && s.includes(".")) normalized = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) normalized = s.replace(/\./g, "").replace(",", ".");
  else normalized = s.replace(/\.(?=\d{3}(?:\D|$))/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 && n < 1e7 ? n : null;
}
function firstValue(object, keys) {
  for (const key of keys) if (object[key] != null && object[key] !== "") return object[key];
  return null;
}
function imageUrl(value) {
  if (Array.isArray(value)) return imageUrl(value[0]);
  if (value && typeof value === "object") return imageUrl(value.url ?? value.src ?? value.contentUrl);
  return typeof value === "string" && /^(https?:)?\/\//i.test(value) ? value : null;
}
function brandName(value) {
  if (typeof value === "string") return value.trim() || null;
  if (value && typeof value === "object") return textValue(value.name ?? value.label) || null;
  return null;
}
function isProductObject(object) {
  const name = textValue(firstValue(object, PRODUCT_NAME_KEYS));
  if (name.length < 3 || name.length > 240) return false;
  const price = firstValue(object, PRICE_KEYS);
  if (!priceValue(price)) return false;
  const hasIdentity = PRODUCT_ID_KEYS.some(key => object[key] != null) ||
    URL_KEYS.some(key => typeof object[key] === "string" && object[key].length > 2) ||
    IMAGE_KEYS.some(key => imageUrl(object[key])) ||
    object.brand != null || object.manufacturer != null;
  return hasIdentity;
}
function sourcePriceType(object) {
  const keys = Object.keys(object).map(x => x.toLowerCase());
  if (keys.some(x => /member|loyalty|cardprice|clubprice/.test(x))) return "kartli";
  if (keys.some(x => /cart|basket|sepette/.test(x))) return "kosullu";
  if (keys.some(x => /campaign|discount|saleprice|finalprice/.test(x))) return "indirimli";
  return "normal";
}
function parseScriptJson(html) {
  const values = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = match[1];
    if (!/(?:application\/(?:ld\+json|json)|__NEXT_DATA__|__NUXT_DATA__|__INITIAL_STATE__|__APOLLO_STATE__)/i.test(attrs)) continue;
    const raw = match[2].trim().replace(/^\s*<!--|-->\s*$/g, "");
    if (!raw || raw.length > 12_000_000) continue;
    try { values.push(JSON.parse(raw)); } catch {}
  }
  return values;
}
export function extractEmbeddedCatalogProducts(html, pageUrl, retailerId) {
  const output = [];
  const seenObjects = new WeakSet();
  let visited = 0;
  const visit = (node, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 32 || visited++ > 150_000) return;
    if (seenObjects.has(node)) return;
    seenObjects.add(node);
    if (Array.isArray(node)) {
      for (const child of node) visit(child, depth + 1);
      return;
    }
    if (isProductObject(node)) {
      const rawUrl = firstValue(node, URL_KEYS);
      let url = pageUrl;
      if (typeof rawUrl === "string") {
        try { const parsed = new URL(rawUrl, pageUrl); if (parsed.protocol === "https:" && parsed.origin === new URL(pageUrl).origin) url = parsed.href; } catch {}
      }
      const rawImage = firstValue(node, IMAGE_KEYS);
      const rawPriceKey = PRICE_KEYS.find(key => node[key] != null && priceValue(node[key]));
      const brand = brandName(node.brand ?? node.manufacturer ?? node.brandName);
      const sku = textValue(firstValue(node, PRODUCT_ID_KEYS)) || null;
      const name = textValue(firstValue(node, PRODUCT_NAME_KEYS));
      const packSize = textValue(node.packSize ?? node.size ?? node.netWeight ?? node.unitSize) || null;
      const currency = String(node.currency ?? node.priceCurrency ?? node.currencyCode ?? "TRY").toUpperCase();
      if (currency === "TRY") output.push({
        name, price: priceValue(node[rawPriceKey]), originalPrice: priceValue(node.originalPrice ?? node.listPrice ?? node.oldPrice), currency: "TRY", sku, brand,
        image: imageUrl(rawImage), url, packSize,
        priceType: sourcePriceType(node),
        sourceMethod: "official-embedded-catalog-data-" + retailerId
      });
    }
    for (const value of Object.values(node)) visit(value, depth + 1);
  };
  for (const value of parseScriptJson(html)) visit(value);
  const unique = new Map();
  for (const item of output) {
    const key = [item.sku || item.url, item.name.toLocaleLowerCase("tr"), item.price].join("|");
    if (!unique.has(key)) unique.set(key, item);
  }
  return [...unique.values()];
}

export function extractRetailerCategoryLinks(html, pageUrl, retailerId) {
  const page = new URL(pageUrl);
  const found = new Set();
  for (const match of html.matchAll(/<a\b([^>]*)href=["']([^"'#]+)["']([^>]*)>/gi)) {
    const attrs = match[1] + " " + match[3];
    let target;
    try { target = new URL(match[2], pageUrl); } catch { continue; }
    if (target.protocol !== "https:" || target.origin !== page.origin) continue;
    const path = target.pathname;
    if (/(?:_p-|[-_]p-)[a-z0-9]{4,}/i.test(path) || /\/(?:urun|product|p)\//i.test(path)) continue;
    const pagination = /(?:^|[?&])(?:page|currentPage|pageNo|sayfa|offset|startIndex|pageindex)=/i.test(target.search) || /\brel=["']?next/i.test(attrs);
    const anchorText = match[0].replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    let category = false;
    if (retailerId === "a101") category = /^\/kapida\/(?!product(?:[/?]|$)|search(?:[/?]|$)|kampanyalar)/i.test(path);
    if (retailerId === "sok") category = /-(?:c|sgrp|pgrp)-[a-z0-9-]+$/i.test(path);
    if (retailerId === "carrefoursa") category = /\/c\/\d+\/?$/i.test(path) || /-c-\d+\/?$/i.test(path);
    if (retailerId === "migros") category = /(?:-c-\d+|\/kategori\/|[?&](?:categoryId|category)=)/i.test(path + target.search) || (CATEGORY_WORDS.test(anchorText) && path.split("/").filter(Boolean).length <= 5);
    if (retailerId === "bim") category = /\/(?:Categories|Products)\/\d+/i.test(path) || (CATEGORY_WORDS.test(anchorText) && path.split("/").filter(Boolean).length <= 5);
    if (retailerId === "tarim-kredi") category = /\/(?:kategori|urun-kategori|urunler|kategoriler)\//i.test(path) || (CATEGORY_WORDS.test(anchorText) && path.split("/").filter(Boolean).length <= 5);
    if (pagination || category) {
      target.hash = "";
      found.add(target.href);
    }
  }
  return [...found];
}

export function isRetailerProductUrl(url, retailerId) {
  const path = new URL(url).pathname;
  if (/\/(?:urun|product|p)\//i.test(path)) return true;
  if (retailerId === "a101") return /_p-\d+/i.test(path);
  if (retailerId === "migros") return /-p-[a-z0-9]+$/i.test(path) || /-p[a-z0-9]{5,}$/i.test(path);
  if (retailerId === "sok") return /-p-[a-z0-9-]+$/i.test(path) || /\/p-\d+/i.test(path);
  if (retailerId === "carrefoursa") return /-p-\d+$/i.test(path) || /\/p\/\d+/i.test(path);
  if (retailerId === "bim") return /\/(?:urun|product)\//i.test(path);
  if (retailerId === "tarim-kredi") return /\/urun\//i.test(path);
  return false;
}


function bimClean(value) {
  return String(value ?? "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function bimPrice(whole, cents) {
  const lira = String(whole ?? "").replace(/[^0-9]/g, "");
  const kurus = String(cents ?? "").replace(/[^0-9]/g, "");
  if (!lira || !kurus) return null;
  const price = Number(lira + "." + kurus.padStart(2, "0").slice(0, 2));
  return Number.isFinite(price) && price > 0 ? price : null;
}

/**
 * BİM's official Aktüel catalogue renders each priced product as a
 * <div class="product ..."> card. The card itself binds brand, title,
 * size, split TL price, image, product URL and BİM item ID.
 */
export function extractBimAktuelProducts(html, pageUrl) {
  if (!/bim\.com\.tr$/i.test(new URL(pageUrl).hostname)) return [];
  const output = [];
  const blocks = String(html).split(/<div class="product /i).slice(1);
  for (const block of blocks) {
    const classes = block.slice(0, 180);
    if (/^justImage\b/i.test(classes)) continue;
    const name = bimClean(block.match(/<h2 class="title">\s*([\s\S]*?)\s*<\/h2>/i)?.[1]);
    const whole = block.match(/class="text quantify">\s*([^<]*)/i)?.[1];
    const cents = block.match(/class="number">\s*([^<]*)/i)?.[1];
    const price = bimPrice(whole, cents);
    if (!name || !price) continue;
    const brand = bimClean(block.match(/<h2 class="subTitle">\s*([\s\S]*?)\s*<\/h2>/i)?.[1]);
    const size = bimClean(block.match(/class="gramajadet">\s*•?\s*([^<]*)/i)?.[1]);
    const imageTag = block.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const imageAttrs = {};
    for (const attr of imageTag.matchAll(/([a-z:-]+)\s*=\s*["']([^"']*)["']/gi)) imageAttrs[attr[1].toLowerCase()] = attr[2];
    const imageRaw = imageAttrs["data-zoom-image"] || imageAttrs["data-large_image"] ||
      imageAttrs["data-src"] || imageAttrs["data-lazy-src"] || imageAttrs["data-original"] ||
      imageAttrs.src || imageAttrs.srcset?.split(",")[0]?.trim().split(/\s+/)[0] || "";
    let image = null;
    try {
      const parsed = new URL(imageRaw, pageUrl);
      if (parsed.protocol === "https:" &&
          !/(?:logo|sprite|placeholder|no[-_ ]?image|default[-_ ]?image|banner|hero|campaign|category|favicon|icon|loading)/i.test(decodeURIComponent(parsed.pathname)) &&
          !/\\.(?:svg|gif)(?:$|\\?)/i.test(parsed.pathname)) image = parsed.href;
    } catch {}
    const href = block.match(/<a[^>]+href="([^"]*\/aktuel-urunler\/[^"]+)"[^>]*>/i)?.[1] ?? "";
    let url = pageUrl;
    try {
      const parsed = new URL(href, pageUrl);
      if (parsed.protocol === "https:" && parsed.hostname.endsWith("bim.com.tr") && /\/aktuel-urunler\/.+\/aktuel\.aspx$/i.test(parsed.pathname)) url = parsed.href;
    } catch {}
    const bimId = block.match(/data-id="(\d+)"/i)?.[1] ?? null;
    output.push({
      name, brand: brand || null, packSize: size || null, price,
      currency: "TRY", sku: bimId, image, url,
      sourceMethod: "official-bim-aktuel-product-card",
      priceType: "aktuel"
    });
  }
  const unique = new Map();
  for (const item of output) {
    const key = item.sku || item.url || item.name.toLocaleLowerCase("tr");
    if (!unique.has(key)) unique.set(key, item);
  }
  return [...unique.values()];
}
