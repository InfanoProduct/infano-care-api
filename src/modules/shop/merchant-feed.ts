import { prisma } from "../../db/client.js";
import { formatProductCode } from "../support/support.service.js";

function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toAbsoluteUrl(url: string | null | undefined, siteBaseUrl: string, apiBaseUrl: string): string {
  if (!url || !url.trim()) {
    return `${siteBaseUrl}/logo/infano-logo-for-light-bg.png`;
  }
  const clean = url.trim();
  if (clean.startsWith("http://") || clean.startsWith("https://")) {
    return clean;
  }
  if (clean.startsWith("/uploads")) {
    return `${apiBaseUrl}${clean}`;
  }
  return `${siteBaseUrl}${clean.startsWith("/") ? "" : "/"}${clean}`;
}

function getGoogleCategory(type: string): { id: string; label: string } {
  const t = type.toUpperCase();
  if (t === "EBOOK") {
    return { id: "543683", label: "Media &gt; Books &gt; E-books" };
  }
  if (t === "COURSE" || t === "PROGRAM") {
    return { id: "5032", label: "Media &gt; Digital Educational Courses" };
  }
  if (t === "COMBO") {
    return { id: "784", label: "Media &gt; Books &amp; Educational Bundles" };
  }
  return { id: "784", label: "Media &gt; Books &gt; Print Books" };
}

export async function buildMerchantFeedXml(
  siteBaseUrl = process.env.FRONTEND_URL || "https://infano.care",
  apiBaseUrl = process.env.API_PUBLIC_URL || "https://api-dev.infano.care"
): Promise<string> {
  const cleanSiteBase = siteBaseUrl.replace(/\/+$/, "");
  const cleanApiBase = apiBaseUrl.replace(/\/+$/, "");

  const [products, programs] = await Promise.all([
    prisma.product.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.program.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const itemXmlBlocks: string[] = [];

  for (const prod of products) {
    const prodType = String(prod.type || "BOOK").toUpperCase();
    const isDigital = prod.format === "DIGITAL" || prodType === "EBOOK" || prodType === "COURSE";
    const gid = formatProductCode(prod.id, prodType) || prod.id;
    const link = prod.landingPageUrl
      ? toAbsoluteUrl(prod.landingPageUrl, cleanSiteBase, cleanApiBase)
      : `${cleanSiteBase}/all-products#${encodeURIComponent(prod.slug || prod.id)}`;
    const imageLink = toAbsoluteUrl(prod.imageUrl, cleanSiteBase, cleanApiBase);
    const availability = isDigital || prod.stock > 0 ? "in_stock" : "out_of_stock";
    const price = Number(prod.price || 0).toFixed(2);
    const shipping = Number(prod.shippingIN || 0).toFixed(2);
    const desc = (prod.description || prod.subtitle || prod.title).trim().slice(0, 5000);
    const gCat = getGoogleCategory(prodType);

    itemXmlBlocks.push(`    <item>
      <g:id>${escapeXml(gid)}</g:id>
      <g:title>${escapeXml(prod.title.slice(0, 150))}</g:title>
      <g:description>${escapeXml(desc)}</g:description>
      <g:link>${escapeXml(link)}</g:link>
      <g:image_link>${escapeXml(imageLink)}</g:image_link>
      <g:availability>${availability}</g:availability>
      <g:price>${price} INR</g:price>
      <g:brand>Infano Care</g:brand>
      <g:condition>new</g:condition>
      <g:identifier_exists>no</g:identifier_exists>
      <g:google_product_category>${gCat.id}</g:google_product_category>
      <g:product_type>${gCat.label}</g:product_type>
      <g:shipping>
        <g:country>IN</g:country>
        <g:service>Standard</g:service>
        <g:price>${shipping} INR</g:price>
      </g:shipping>
      <g:age_group>kids</g:age_group>
      <g:gender>female</g:gender>
      <g:custom_label_0>${escapeXml(prod.format || (isDigital ? "DIGITAL" : "PHYSICAL"))}</g:custom_label_0>
      <g:custom_label_1>${escapeXml(prodType)}</g:custom_label_1>
    </item>`);
  }

  for (const prog of programs) {
    const gid = formatProductCode(prog.id, "PROGRAM") || prog.id;
    const link = `${cleanSiteBase}/parents`;
    const imageLink = toAbsoluteUrl(prog.thumbnailUrl, cleanSiteBase, cleanApiBase);
    const price = Number(prog.price || 0).toFixed(2);
    const desc = (prog.description || prog.tagline || prog.title).trim().slice(0, 5000);
    const gCat = getGoogleCategory("PROGRAM");

    itemXmlBlocks.push(`    <item>
      <g:id>${escapeXml(gid)}</g:id>
      <g:title>${escapeXml(prog.title.slice(0, 150))}</g:title>
      <g:description>${escapeXml(desc)}</g:description>
      <g:link>${escapeXml(link)}</g:link>
      <g:image_link>${escapeXml(imageLink)}</g:image_link>
      <g:availability>in_stock</g:availability>
      <g:price>${price} INR</g:price>
      <g:brand>Infano Care</g:brand>
      <g:condition>new</g:condition>
      <g:identifier_exists>no</g:identifier_exists>
      <g:google_product_category>${gCat.id}</g:google_product_category>
      <g:product_type>${gCat.label}</g:product_type>
      <g:shipping>
        <g:country>IN</g:country>
        <g:service>Digital Access</g:service>
        <g:price>0.00 INR</g:price>
      </g:shipping>
      <g:age_group>kids</g:age_group>
      <g:gender>female</g:gender>
      <g:custom_label_0>DIGITAL</g:custom_label_0>
      <g:custom_label_1>PROGRAM</g:custom_label_1>
    </item>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">
  <channel>
    <title>Infano Care Product Feed</title>
    <link>${escapeXml(cleanSiteBase)}</link>
    <description>All active Infano Care books, interactive eBooks, video courses, bundles, and cohort programs.</description>
${itemXmlBlocks.join("\n")}
  </channel>
</rss>
`;
}
