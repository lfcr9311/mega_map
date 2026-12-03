-- CreateTable
CREATE TABLE "notam_read_state" (
    "id" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "numero_notam" TEXT NOT NULL,
    "fir" TEXT,
    "lido" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notam_read_state_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rpl_import_control" (
    "id" UUID NOT NULL,
    "filename" TEXT,
    "total_flights" INTEGER NOT NULL DEFAULT 0,
    "imported_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rpl_import_control_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rpl_flight" (
    "id" UUID NOT NULL,
    "flight_number" TEXT NOT NULL,
    "equipment" TEXT,
    "start_date" DATE,
    "end_date" DATE,
    "is_monday" BOOLEAN NOT NULL DEFAULT false,
    "is_tuesday" BOOLEAN NOT NULL DEFAULT false,
    "is_wednesday" BOOLEAN NOT NULL DEFAULT false,
    "is_thursday" BOOLEAN NOT NULL DEFAULT false,
    "is_friday" BOOLEAN NOT NULL DEFAULT false,
    "is_saturday" BOOLEAN NOT NULL DEFAULT false,
    "is_sunday" BOOLEAN NOT NULL DEFAULT false,
    "departure" TEXT NOT NULL,
    "arrival" TEXT NOT NULL,
    "eobt" TEXT,
    "speed" TEXT,
    "flight_level" TEXT,
    "route" TEXT,
    "eet" TEXT,
    "remarks" TEXT,
    "original_line" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rpl_flight_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notam_read_state_fir_idx" ON "notam_read_state"("fir");

-- CreateIndex
CREATE UNIQUE INDEX "notam_read_state_source_id_numero_notam_key" ON "notam_read_state"("source_id", "numero_notam");

-- CreateIndex
CREATE INDEX "rpl_flight_flight_number_idx" ON "rpl_flight"("flight_number");

-- CreateIndex
CREATE INDEX "rpl_flight_departure_arrival_idx" ON "rpl_flight"("departure", "arrival");

-- CreateIndex
CREATE INDEX "rpl_flight_eobt_idx" ON "rpl_flight"("eobt");
