-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "BrandTier" AS ENUM ('luxury', 'premium', 'intermediate', 'popular', 'other');

-- CreateEnum
CREATE TYPE "PieceCondition" AS ENUM ('new_with_tag', 'excellent', 'very_good', 'good', 'fair');

-- CreateEnum
CREATE TYPE "PieceStyle" AS ENUM ('vintage', 'old_money', 'y2k', 'retro', 'streetwear', 'cottagecore', 'boho', 'classic', 'minimalist', 'sporty', 'social', 'casual');

-- CreateEnum
CREATE TYPE "PieceStatus" AS ENUM ('available', 'reserved', 'clearance', 'sold');

-- CreateEnum
CREATE TYPE "StockMovementDirection" AS ENUM ('in', 'out');

-- CreateEnum
CREATE TYPE "StockMovementReason" AS ENUM ('purchase', 'return', 'sale', 'exchange', 'damage', 'adjustment');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "photo_url" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stores" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "logo_url" TEXT,
    "city" TEXT NOT NULL,
    "state" CHAR(2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_preferences" (
    "store_id" UUID NOT NULL,
    "stale_after_days" INTEGER NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_preferences_pkey" PRIMARY KEY ("store_id")
);

-- CreateTable
CREATE TABLE "category_stock_minimums" (
    "store_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "minimum_quantity" INTEGER NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "category_stock_minimums_pkey" PRIMARY KEY ("store_id","category_id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "icon" TEXT,
    "color" TEXT,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brands" (
    "id" UUID NOT NULL,
    "owner_id" UUID,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "tier" "BrandTier" NOT NULL DEFAULT 'other',
    "country" TEXT,
    "min_value_cents" INTEGER,
    "max_value_cents" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "brands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pieces" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" TEXT,
    "photo_url" TEXT,
    "condition" "PieceCondition" NOT NULL,
    "style" "PieceStyle" NOT NULL,
    "acquisition_price_cents" INTEGER NOT NULL,
    "acquisition_place" TEXT,
    "acquisition_date" DATE NOT NULL,
    "collection" TEXT,
    "notes" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "status" "PieceStatus" NOT NULL DEFAULT 'available',
    "suggested_price_cents" INTEGER,
    "final_price_cents" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pieces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "piece_id" UUID NOT NULL,
    "direction" "StockMovementDirection" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" "StockMovementReason" NOT NULL,
    "note" TEXT,
    "balance_after" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "stores_owner_id_idx" ON "stores"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_owner_id_normalized_name_key" ON "categories"("owner_id", "normalized_name");

-- CreateIndex
CREATE INDEX "brands_normalized_name_idx" ON "brands"("normalized_name");

-- CreateIndex
CREATE UNIQUE INDEX "brands_owner_id_normalized_name_key" ON "brands"("owner_id", "normalized_name");

-- CreateIndex
CREATE INDEX "pieces_store_id_status_idx" ON "pieces"("store_id", "status");

-- CreateIndex
CREATE INDEX "pieces_store_id_category_id_idx" ON "pieces"("store_id", "category_id");

-- CreateIndex
CREATE INDEX "pieces_store_id_brand_id_idx" ON "pieces"("store_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "pieces_store_id_code_key" ON "pieces"("store_id", "code");

-- CreateIndex
CREATE INDEX "stock_movements_piece_id_created_at_idx" ON "stock_movements"("piece_id", "created_at");

-- AddForeignKey
ALTER TABLE "stores" ADD CONSTRAINT "stores_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_preferences" ADD CONSTRAINT "store_preferences_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_stock_minimums" ADD CONSTRAINT "category_stock_minimums_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_stock_minimums" ADD CONSTRAINT "category_stock_minimums_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brands" ADD CONSTRAINT "brands_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pieces" ADD CONSTRAINT "pieces_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pieces" ADD CONSTRAINT "pieces_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pieces" ADD CONSTRAINT "pieces_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_piece_id_fkey" FOREIGN KEY ("piece_id") REFERENCES "pieces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
