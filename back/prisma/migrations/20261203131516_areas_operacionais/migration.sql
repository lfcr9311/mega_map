-- CreateTable
CREATE TABLE "area_operacional" (
    "id" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "coords" JSONB NOT NULL,
    "observacao" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "area_operacional_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "area_operacional_nome_key" ON "area_operacional"("nome");
