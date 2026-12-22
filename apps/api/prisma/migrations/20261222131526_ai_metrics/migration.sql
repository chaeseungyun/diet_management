-- AlterTable
ALTER TABLE "ai_usages" ADD COLUMN     "has_hint" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_retry" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "photo_count" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "meal_outside_items" ADD COLUMN     "ai_carb_g" DECIMAL(12,3),
ADD COLUMN     "ai_fat_g" DECIMAL(12,3),
ADD COLUMN     "ai_kcal" DECIMAL(12,3),
ADD COLUMN     "ai_name" TEXT,
ADD COLUMN     "ai_protein_g" DECIMAL(12,3);
