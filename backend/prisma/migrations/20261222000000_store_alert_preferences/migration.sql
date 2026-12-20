-- Preferências de alerta por loja (#23).
ALTER TABLE "store_preferences" ALTER COLUMN "stale_after_days" SET DEFAULT 60;
ALTER TABLE "store_preferences" ADD COLUMN "idle_piece_alerts" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "store_preferences" ADD COLUMN "low_stock_alerts" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "store_preferences" ADD COLUMN "default_minimum" INTEGER NOT NULL DEFAULT 2;
