const GENERIC_IMAGE = /(?:logo|sprite|placeholder|spinner|no[-_ ]?image|default[-_ ]?image|banner|hero|campaign|category|favicon|icon|loading|\bseo\b)/i;

function asText(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
}

export function normalizeProductImage(value, baseUrl) {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = normalizeProductImage(item, baseUrl);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === "object") {
    return normalizeProductImage(value.url ?? value.contentUrl ?? value.src ?? value.href, baseUrl);
  }
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.trim();
  if (/^(?:data:|blob:|javascript:|#|about:blank)/i.test(raw) || /(?:^|\/)(?:null|undefined)(?:$|[?#])/i.test(raw)) return null;
  try {
    const url = new URL(raw, baseUrl);
    if (url.protocol !== "https:" || GENERIC_IMAGE.test(decodeURIComponent(url.pathname))) return null;
    if (/\.(?:svg|gif)(?:$|\?)/i.test(url.pathname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

function safeDecode(value) { try { return decodeURIComponent(value); } catch { return value; } }

function imageTags(html) {
  const rows = [];
  for (const match of html.matchAll(/<(?:img|source)\b[^>]*>/gi)) {
    const attrs = {};
    for (const item of match[0].matchAll(/([a-z:-]+)\s*=\s*["']([^"']*)["']/gi)) {
      attrs[item[1].toLowerCase()] = item[2];
    }
    const raw = attrs["data-zoom-image"] ?? attrs["data-large_image"] ?? attrs["data-src"] ??
      attrs["data-lazy-src"] ?? attrs["data-original"] ?? attrs.src ??
      attrs.srcset?.split(",")[0]?.trim().split(/\s+/)[0];
    if (!raw) continue;
    rows.push({
      raw,
      evidence: [attrs.alt, attrs.title, attrs["data-product-name"], attrs["aria-label"], attrs.class, attrs.itemprop]
        .filter(Boolean).join(" "),
      strong: !!(attrs["data-zoom-image"] || attrs["data-large_image"] || attrs.itemprop === "image")
    });
  }
  // Some retailer product pages expose the pack shot as a linked image rather than an <img src>.
  // Keep the surrounding product text as evidence so unrelated page images are never selected.
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+\.(?:jpe?g|png|webp)(?:\?[^"']*)?)["'][^>]*>[\s\S]*?<\/a>/gi)) {
    const start = Math.max(0, match.index - 500);
    const end = Math.min(html.length, match.index + match[0].length + 500);
    const evidence = html.slice(start, end).replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    rows.push({ raw: match[1], evidence, strong: true });
  }
  const metaValues = {};
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = {};
    for (const item of match[0].matchAll(/([a-z:-]+)\s*=\s*["']([^"']*)["']/gi)) attrs[item[1].toLowerCase()] = item[2];
    const key = attrs.property ?? attrs.name;
    if (key && attrs.content) metaValues[key] = attrs.content;
  }
  // Product detail pages often expose the exact pack shot in JSON-LD even when
  // the HTML image has no useful alt text. Keep the Product name as evidence.
  const visitProductJson = node => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { for (const child of node) visitProductJson(child); return; }
    const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
    if (types.includes("Product") && node.name && node.image) {
      rows.push({
        raw: node.image,
        evidence: [node.name, node.sku, node.gtin, node.gtin13, node.productID].filter(Boolean).join(" "),
        strong: true
      });
    }
    for (const value of Object.values(node)) if (value && typeof value === "object") visitProductJson(value);
  };
  for (const script of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visitProductJson(JSON.parse(script[1].trim())); } catch {}
  }
  for (const key of ["og:image", "twitter:image"]) {
    if (metaValues[key]) rows.push({
      raw: metaValues[key],
      evidence: [metaValues["og:title"], metaValues["twitter:title"]].filter(Boolean).join(" "),
      strong: true
    });
  }
  return rows;
}

export function findProductImage(html, pageUrl, productName, productSku = null) {
  const nameTokens = asText(productName).split(" ").filter(x => x.length >= 4 && !/^\d+$/.test(x))
    .filter(x => !["adet", "gram", "litre", "litre", "paket", "boy", "yeni", "urun"].includes(x));
  const sku = asText(productSku).replace(/\s/g, "");
  const candidates = [];

  for (const item of imageTags(html)) {
    const url = normalizeProductImage(item.raw, pageUrl);
    if (!url) continue;
    const searchable = asText(item.evidence + " " + safeDecode(new URL(url).pathname));
    const skuMatch = !!sku && sku.length >= 4 && searchable.replace(/\s/g, "").includes(sku);
    const matched = nameTokens.filter(token => searchable.includes(token)).length;
    const threshold = nameTokens.length <= 1 ? 1 : Math.max(2, Math.ceil(nameTokens.length * 0.8));
    const score = (skuMatch ? 100 : 0) + matched * 10 + (item.strong ? 2 : 0);
    if (skuMatch || matched >= threshold) candidates.push({ url, score });
  }



  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.url ?? null;
}

export function findBimProductDetailImage(html, pageUrl) {
  let page;
  try { page = new URL(pageUrl); } catch { return null; }
  if (!/(?:^|\\.)bim\\.com\\.tr$/i.test(page.hostname) ||
      !/\\/aktuel-urunler\\/.+\\/aktuel\\.aspx$/i.test(page.pathname)) return null;
  for (const item of imageTags(html)) {
    const url = normalizeProductImage(item.raw, pageUrl);
    if (!url) continue;
    try {
      const image = new URL(url);
      if (image.hostname === "cdn1.bim.com.tr" &&
          /\\/uploads\\/aktuel-urunler\\/.+\\.(?:jpe?g|png|webp)$/i.test(image.pathname) &&
          !GENERIC_IMAGE.test(decodeURIComponent(image.pathname))) return image.href;
    } catch {}
  }
  return null;
}
