import { prisma } from "../../db/client.js";
import { ProductFormat, ProductType } from "@prisma/client";

export interface SeedBundleItem {
  slug: string;
  title: string;
  type: ProductType;
  format: ProductFormat;
}

export interface SeedProductInput {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  type: ProductType;
  format: ProductFormat;
  ageRange: string;
  totalPages?: number | null;
  price: number;
  mrp?: number | null;
  imageUrl: string;
  stock: number;
  isActive: boolean;
  courseId?: string | null;
  landingPageUrl?: string | null;
  highlights: string[];
  bundleItems: SeedBundleItem[];
  shippingIN: number;
  codChargeIN: number;
}

export const MASTER_PRODUCTS: SeedProductInput[] = [
  // ─── Individual Products ─────────────────────────────────────────────────
  {
    id: "prod-girlhood-hernext-foundation",
    slug: "girlhood-hernext-foundation",
    title: "Girlhood: HerNext (Foundation)",
    subtitle: "Gamified expert-led puberty & confidence course",
    description:
      "4 worlds, 15 Hinglish video lessons, interactive games after every lesson, badges, a private diary, and a Certificate of Confidence — designed with doctors and child psychologists for girls aged 9–15.",
    type: ProductType.COURSE,
    format: ProductFormat.DIGITAL,
    ageRange: "10–14",
    price: 499,
    mrp: 999,
    imageUrl: "/all-products-template/img/hernext-screen.webp",
    stock: 99999,
    isActive: true,
    courseId: "hernext-foundation",
    landingPageUrl: "/course/girlhood-hernext",
    highlights: [
      "4 worlds · 15 Hinglish video lessons",
      "Interactive games, badges & Certificate of Confidence",
      "Private diary for her · lifetime access on any device",
      "Instant access right after payment",
    ],
    bundleItems: [],
    shippingIN: 0,
    codChargeIN: 0,
  },
  {
    id: "prod-the-awkward-age-ebook",
    slug: "the-awkward-age-ebook",
    title: "The Awkward Age eBook",
    subtitle: "Interactive digital puberty guide with tap-to-do activities",
    description:
      "The complete illustrated Gigi story on phone, tablet, or laptop, paired with interactive myth-busting, sorting, and reflection activities after every chapter.",
    type: ProductType.EBOOK,
    format: ProductFormat.DIGITAL,
    ageRange: "10–14",
    totalPages: 230,
    price: 299,
    mrp: 499,
    imageUrl: "/all-products-template/img/cover-aa.webp",
    stock: 99999,
    isActive: true,
    landingPageUrl: "/gigi-the-awkward-age-ebook",
    highlights: [
      "Full illustrated book on phone, tablet, or laptop",
      "Tap-to-do interactive activities after each chapter",
      "Opens immediately after payment",
    ],
    bundleItems: [],
    shippingIN: 0,
    codChargeIN: 0,
  },
  {
    id: "prod-my-body-my-bubble-ebook",
    slug: "my-body-my-bubble-ebook",
    title: "My Body, My Bubble eBook",
    subtitle: "Gentle picture story & body-safety activities for ages 6–10",
    description:
      "Tara's warm, age-appropriate picture story teaching body boundaries and the No, Go, Tell rule with interactive tap activities made to read side-by-side on any device.",
    type: ProductType.EBOOK,
    format: ProductFormat.DIGITAL,
    ageRange: "6–10",
    price: 199,
    mrp: 299,
    imageUrl: "/all-products-template/img/cover-bb.webp",
    stock: 99999,
    isActive: true,
    landingPageUrl: "/my-body-my-bubble",
    highlights: [
      "Tara's picture story about body safety & boundaries",
      "Practise No, Go, Tell with interactive tap activities",
      "Made to read together on any device · instant access",
    ],
    bundleItems: [],
    shippingIN: 0,
    codChargeIN: 0,
  },
  {
    id: "prod-the-awkward-age-book",
    slug: "the-awkward-age-book",
    title: "The Awkward Age Book",
    subtitle: "Gigi's 230-page illustrated paperback guide",
    description:
      "India's first illustrated puberty guidebook for girls aged 10–14. 230 pages across 9 chapters covering periods, emotions, friendships, body changes, and online life with scientific clarity.",
    type: ProductType.BOOK,
    format: ProductFormat.PHYSICAL,
    ageRange: "10–14",
    totalPages: 230,
    price: 499,
    mrp: 599,
    imageUrl: "/all-products-template/img/cover-aa.webp",
    stock: 500,
    isActive: true,
    landingPageUrl: "/gigi-the-awkward-age-book",
    highlights: [
      "230 illustrated pages, 9 chapters (Paperback)",
      "Periods, feelings, friends, and online life",
      "Ships across India in 6–7 days · COD available",
    ],
    bundleItems: [],
    shippingIN: 0,
    codChargeIN: 40,
  },
  {
    id: "prod-the-awkward-age-workbook",
    slug: "the-awkward-age-workbook",
    title: "The Awkward Age Workbook",
    subtitle: "Gigi's 90-page hands-on Activity Field Guide",
    description:
      "90 pages of hands-on activities, period planner, mood tracker, calm quest grid, crosswords, and sticker sheets so she can write, draw, and make the guide her own.",
    type: ProductType.WORKBOOK,
    format: ProductFormat.PHYSICAL,
    ageRange: "10–14",
    totalPages: 90,
    price: 349,
    mrp: 449,
    imageUrl: "/all-products-template/img/cover-fg.webp",
    stock: 500,
    isActive: true,
    highlights: [
      "90 pages of hands-on activities & sticker sheets",
      "Period planner, mood tracker, and calm quest grid",
      "Paperback workbook · ships across India in 6–7 days",
      "Best Paired With: The Awkward Age book — unlock the full guided experience!",
    ],
    bundleItems: [],
    shippingIN: 0,
    codChargeIN: 40,
  },

  // ─── Combo Bundles ───────────────────────────────────────────────────────
  {
    id: "combo-complete-growth-bundle",
    slug: "complete-growth-bundle",
    title: "Complete Growth Bundle",
    subtitle: "The Awkward Age Book + Workbook + Girlhood: HerNext (Foundation)",
    description:
      "Our complete paperback + digital growth kit: The Awkward Age illustrated paperback, the 90-page Activity Workbook delivered to your door, plus instant lifetime access to the Girlhood: HerNext (Foundation) course.",
    type: ProductType.COMBO,
    format: ProductFormat.HYBRID,
    ageRange: "10–14",
    price: 1099,
    mrp: 1347,
    imageUrl: "/Products/book+ebook+course.png",
    stock: 500,
    isActive: true,
    courseId: "hernext-foundation",
    highlights: [
      "Includes The Awkward Age Book (Paperback, ₹499)",
      "Includes The Awkward Age Workbook (Paperback, ₹349)",
      "Includes Girlhood: HerNext (Foundation) Course (Digital, ₹499)",
      "Course unlocks immediately; paperback items ship across India in 6–7 days",
    ],
    bundleItems: [
      {
        slug: "the-awkward-age-book",
        title: "The Awkward Age Book",
        type: ProductType.BOOK,
        format: ProductFormat.PHYSICAL,
      },
      {
        slug: "the-awkward-age-workbook",
        title: "The Awkward Age Workbook",
        type: ProductType.WORKBOOK,
        format: ProductFormat.PHYSICAL,
      },
      {
        slug: "girlhood-hernext-foundation",
        title: "Girlhood: HerNext (Foundation)",
        type: ProductType.COURSE,
        format: ProductFormat.DIGITAL,
      },
    ],
    shippingIN: 0,
    codChargeIN: 40,
  },
  {
    id: "combo-print-reader-bundle",
    slug: "print-reader-bundle",
    title: "Paperback Reader Bundle",
    subtitle: "The Awkward Age Book + The Awkward Age Workbook",
    description:
      "Read Gigi's story, then make it hers in the 90-page Activity Field Guide & Workbook. Both paperback books delivered together with bundle savings.",
    type: ProductType.COMBO,
    format: ProductFormat.PHYSICAL,
    ageRange: "10–14",
    price: 799,
    mrp: 848,
    imageUrl: "/Products/book+workbook.png",
    stock: 500,
    isActive: true,
    highlights: [
      "Includes The Awkward Age Book (230 pages, Paperback)",
      "Includes The Awkward Age Workbook (90 pages, Paperback)",
      "Ships together across India · COD available",
    ],
    bundleItems: [
      {
        slug: "the-awkward-age-book",
        title: "The Awkward Age Book",
        type: ProductType.BOOK,
        format: ProductFormat.PHYSICAL,
      },
      {
        slug: "the-awkward-age-workbook",
        title: "The Awkward Age Workbook",
        type: ProductType.WORKBOOK,
        format: ProductFormat.PHYSICAL,
      },
    ],
    shippingIN: 0,
    codChargeIN: 40,
  },
  {
    id: "combo-digital-starter-bundle",
    slug: "digital-starter-bundle",
    title: "Digital Starter Bundle",
    subtitle: "The Awkward Age eBook + Girlhood: HerNext (Foundation)",
    description:
      "Start today with zero waiting: instant access to The Awkward Age interactive eBook and the complete Girlhood: HerNext (Foundation) gamified video course.",
    type: ProductType.COMBO,
    format: ProductFormat.DIGITAL,
    ageRange: "10–14",
    price: 699,
    mrp: 798,
    imageUrl: "/Products/ebook+course.png",
    stock: 99999,
    isActive: true,
    courseId: "hernext-foundation",
    highlights: [
      "Includes The Awkward Age eBook (Digital, ₹299)",
      "Includes Girlhood: HerNext (Foundation) Course (Digital, ₹499)",
      "100% digital · instant access with no shipping required",
    ],
    bundleItems: [
      {
        slug: "the-awkward-age-ebook",
        title: "The Awkward Age eBook",
        type: ProductType.EBOOK,
        format: ProductFormat.DIGITAL,
      },
      {
        slug: "girlhood-hernext-foundation",
        title: "Girlhood: HerNext (Foundation)",
        type: ProductType.COURSE,
        format: ProductFormat.DIGITAL,
      },
    ],
    shippingIN: 0,
    codChargeIN: 0,
  },
];

export async function seedProducts() {
  for (const item of MASTER_PRODUCTS) {
    await prisma.product.upsert({
      where: { slug: item.slug },
      update: {
        title: item.title,
        subtitle: item.subtitle,
        description: item.description,
        type: item.type,
        format: item.format,
        ageRange: item.ageRange,
        totalPages: item.totalPages ?? null,
        price: item.price,
        mrp: item.mrp ?? null,
        imageUrl: item.imageUrl,
        stock: item.stock,
        isActive: item.isActive,
        courseId: item.courseId ?? null,
        landingPageUrl: item.landingPageUrl ?? null,
        highlights: item.highlights,
        bundleItems: item.bundleItems as any,
        shippingIN: item.shippingIN,
        codChargeIN: item.codChargeIN,
      },
      create: {
        id: item.id,
        slug: item.slug,
        title: item.title,
        subtitle: item.subtitle,
        description: item.description,
        type: item.type,
        format: item.format,
        ageRange: item.ageRange,
        totalPages: item.totalPages ?? null,
        price: item.price,
        mrp: item.mrp ?? null,
        imageUrl: item.imageUrl,
        stock: item.stock,
        isActive: item.isActive,
        courseId: item.courseId ?? null,
        landingPageUrl: item.landingPageUrl ?? null,
        highlights: item.highlights,
        bundleItems: item.bundleItems as any,
        shippingIN: item.shippingIN,
        codChargeIN: item.codChargeIN,
      },
    });
  }

  // Keep Course price aligned with Foundation catalog price (₹499)
  await prisma.course.updateMany({
    where: { id: "hernext-foundation" },
    data: { price: 499, mrp: 999 },
  });

  console.log(`Seeded ${MASTER_PRODUCTS.length} products (5 individual + 3 combos).`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("products.seed.ts")) {
  seedProducts()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Failed to seed products:", err);
      process.exit(1);
    });
}
