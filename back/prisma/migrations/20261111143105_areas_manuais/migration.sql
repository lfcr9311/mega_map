-- CreateTable
CREATE TABLE "manual_area" (
    "id" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "coords" JSONB NOT NULL,
    "origem" TEXT NOT NULL DEFAULT 'MANUAL',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "manual_area_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "manual_area_created_at_idx" ON "manual_area"("created_at");
