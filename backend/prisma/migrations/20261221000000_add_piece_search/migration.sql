-- Busca e filtros do estoque (#22).
ALTER TABLE "pieces" ADD COLUMN "normalized_name" TEXT NOT NULL DEFAULT '';

-- Peças já cadastradas: minúsculas e espaços simples. Os acentos saem quando
-- a peça for editada (a API grava a chave completa a cada cadastro ou edição).
UPDATE "pieces"
SET "normalized_name" = lower(regexp_replace(btrim("name"), '\s+', ' ', 'g'));

CREATE INDEX "pieces_store_id_final_price_cents_idx" ON "pieces"("store_id", "final_price_cents");
