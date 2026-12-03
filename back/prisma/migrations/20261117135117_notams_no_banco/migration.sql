-- CreateTable
CREATE TABLE "notam" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "fonte" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "fir" TEXT NOT NULL,
    "item" JSONB NOT NULL,
    "geometria" JSONB,
    "valido_de" TIMESTAMPTZ(6),
    "valido_ate" TIMESTAMPTZ(6),
    "removido" BOOLEAN NOT NULL DEFAULT false,
    "recebido_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "visto_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notam_sync" (
    "fonte" TEXT NOT NULL,
    "ultima_completa" TIMESTAMPTZ(6),
    "ultima_parcial" TIMESTAMPTZ(6),
    "ultimo_erro" TEXT,

    CONSTRAINT "notam_sync_pkey" PRIMARY KEY ("fonte")
);

-- CreateIndex
CREATE INDEX "notam_fonte_removido_idx" ON "notam"("fonte", "removido");

-- CreateIndex
CREATE INDEX "notam_valido_ate_idx" ON "notam"("valido_ate");

-- CreateIndex
CREATE INDEX "notam_seq_idx" ON "notam"("seq");
