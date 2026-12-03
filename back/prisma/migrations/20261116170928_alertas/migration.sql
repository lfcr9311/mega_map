-- CreateTable
CREATE TABLE "alerta_enviado" (
    "id" UUID NOT NULL,
    "chave" TEXT NOT NULL,
    "enviado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alerta_enviado_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "alerta_enviado_chave_key" ON "alerta_enviado"("chave");

-- CreateIndex
CREATE INDEX "alerta_enviado_enviado_em_idx" ON "alerta_enviado"("enviado_em");
