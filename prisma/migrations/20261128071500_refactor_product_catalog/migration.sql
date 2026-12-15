-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('COURSE', 'EBOOK', 'BOOK', 'WORKBOOK', 'COMBO');

-- CreateEnum
CREATE TYPE "ProductFormat" AS ENUM ('DIGITAL', 'PHYSICAL', 'HYBRID');

-- Rename Book table to Product
ALTER TABLE "Book" RENAME TO "Product";

-- AlterTable Product
ALTER TABLE "Product"
  ADD COLUMN "subtitle" TEXT,
  ADD COLUMN "type" "ProductType" NOT NULL DEFAULT 'BOOK',
  ADD COLUMN "ageRange" TEXT,
  ADD COLUMN "mrp" DOUBLE PRECISION,
  ADD COLUMN "courseId" TEXT,
  ADD COLUMN "landingPageUrl" TEXT,
  ADD COLUMN "highlights" JSONB DEFAULT '[]',
  ADD COLUMN "bundleItems" JSONB DEFAULT '[]';

-- Convert format String? -> ProductFormat
ALTER TABLE "Product"
  ALTER COLUMN "format" DROP DEFAULT;

ALTER TABLE "Product"
  ALTER COLUMN "format" TYPE "ProductFormat"
  USING (
    CASE
      WHEN UPPER(COALESCE("format", '')) IN ('DIGITAL', 'EBOOK', 'COURSE') THEN 'DIGITAL'::"ProductFormat"
      WHEN UPPER(COALESCE("format", '')) = 'HYBRID' THEN 'HYBRID'::"ProductFormat"
      ELSE 'PHYSICAL'::"ProductFormat"
    END
  );

ALTER TABLE "Product"
  ALTER COLUMN "format" SET NOT NULL,
  ALTER COLUMN "format" SET DEFAULT 'PHYSICAL'::"ProductFormat";

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Product_type_isActive_idx" ON "Product"("type", "isActive");

-- AlterTable Order
ALTER TABLE "Order"
  ADD COLUMN "hasPhysicalItems" BOOLEAN NOT NULL DEFAULT true,
  ALTER COLUMN "shippingAddress" DROP NOT NULL,
  ALTER COLUMN "city" DROP NOT NULL,
  ALTER COLUMN "state" DROP NOT NULL,
  ALTER COLUMN "pincode" DROP NOT NULL;

-- AlterTable OrderItem: rename bookId -> productId
ALTER TABLE "OrderItem" RENAME COLUMN "bookId" TO "productId";
