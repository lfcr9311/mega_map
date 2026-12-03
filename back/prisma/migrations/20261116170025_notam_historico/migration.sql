-- CreateTable
CREATE TABLE "notam_history" (
    "id" UUID NOT NULL,
    "chave" TEXT NOT NULL,
    "numero_notam" TEXT NOT NULL,
    "fir" TEXT NOT NULL,
    "fonte" TEXT NOT NULL,
    "dados" JSONB NOT NULL,
    "valido_de" TIMESTAMPTZ(6),
    "valido_ate" TIMESTAMPTZ(6),
    "primeiro_visto" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimo_visto" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notam_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "notam_history_chave_key" ON "notam_history"("chave");

-- CreateIndex
CREATE INDEX "notam_history_valido_de_valido_ate_idx" ON "notam_history"("valido_de", "valido_ate");

-- CreateIndex
CREATE INDEX "notam_history_ultimo_visto_idx" ON "notam_history"("ultimo_visto");
