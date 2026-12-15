import { prisma } from "./client.js";
import { ensureCourseSeeded, seedHerNextCourse } from "../modules/course/course.seed.js";
import { MASTER_PRODUCTS, seedProducts } from "../modules/shop/products.seed.js";

async function ensureProductsSeeded(force: boolean): Promise<number> {
  if (force) {
    await seedProducts();
    return MASTER_PRODUCTS.length;
  }

  let created = 0;
  for (const item of MASTER_PRODUCTS) {
    const existing = await prisma.product.findUnique({
      where: { slug: item.slug },
      select: { id: true },
    });
    if (existing) continue;

    await prisma.product.create({
      data: {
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
    created += 1;
  }
  return created;
}

export async function runPlatformSeed(force = process.env.SEED_FORCE === "true" || process.argv.includes("--force")) {
  if (force) {
    await seedHerNextCourse();
  } else {
    await ensureCourseSeeded();
  }

  const createdProducts = await ensureProductsSeeded(force);
  console.log(
    force
      ? `Force-seeded HerNext course and ${MASTER_PRODUCTS.length} products.`
      : `Platform seed verified (created ${createdProducts} missing product(s)).`
  );
}

runPlatformSeed()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("Platform seed failed:", err);
    await prisma.$disconnect().catch(() => {});
    process.exit(1);
  });
