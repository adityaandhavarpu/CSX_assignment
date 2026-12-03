-- CreateTable
CREATE TABLE "leads" (
    "id" TEXT NOT NULL,
    "external_id" TEXT,
    "source" TEXT NOT NULL DEFAULT 'form',
    "raw_text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEEDS_REVIEW',
    "extracted" JSONB NOT NULL,
    "enrichment" JSONB NOT NULL,
    "routing_reason" TEXT NOT NULL DEFAULT '',
    "dedup_hash" TEXT NOT NULL DEFAULT '',
    "outbound_status" TEXT,
    "outbound_attempts" INTEGER NOT NULL DEFAULT 0,
    "trace" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "leads_status_idx" ON "leads"("status");

-- CreateIndex
CREATE INDEX "leads_dedup_hash_idx" ON "leads"("dedup_hash");
