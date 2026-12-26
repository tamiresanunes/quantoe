-- O Supabase publica o schema "public" numa API própria, acessível com a chave
-- anon. Com o RLS ligado e nenhuma política, essa API não lê nem grava nada.
-- A API do QuantoÉ não é afetada: ela conecta como dona das tabelas.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stores" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "store_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "category_stock_minimums" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "brands" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pieces" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_movements" ENABLE ROW LEVEL SECURITY;

-- Tabela de controle do Prisma (não existe no banco temporário do `migrate dev`).
ALTER TABLE IF EXISTS "_prisma_migrations" ENABLE ROW LEVEL SECURITY;
