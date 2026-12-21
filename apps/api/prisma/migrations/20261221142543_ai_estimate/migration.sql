-- CreateEnum
CREATE TYPE "OutsideItemSource" AS ENUM ('ai_estimate');

-- CreateEnum
CREATE TYPE "AiFeature" AS ENUM ('meal_estimate');

-- CreateEnum
CREATE TYPE "AiUsageStatus" AS ENUM ('reserved', 'succeeded', 'failed');

-- AlterTable
ALTER TABLE "meal_outside_items" ADD COLUMN     "ai_edited" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "source" "OutsideItemSource";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "ai_consent_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "ai_usages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "feature" "AiFeature" NOT NULL,
    "model" TEXT NOT NULL,
    "status" "AiUsageStatus" NOT NULL DEFAULT 'reserved',
    "reserved_usd" DECIMAL(12,6) NOT NULL,
    "cost_usd" DECIMAL(12,6),
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "latency_ms" INTEGER,
    "error_code" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_usages_created_at_idx" ON "ai_usages"("created_at");

-- CreateIndex
CREATE INDEX "ai_usages_user_id_created_at_idx" ON "ai_usages"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "ai_usages" ADD CONSTRAINT "ai_usages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
