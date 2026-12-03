-- CreateTable
CREATE TABLE "notam_comment" (
    "id" UUID NOT NULL,
    "numero_notam" TEXT NOT NULL,
    "autor" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notam_comment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notam_comment_numero_notam_idx" ON "notam_comment"("numero_notam");
