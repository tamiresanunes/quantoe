/**
 * Cria (ou ajusta) os buckets de imagens no Supabase Storage.
 * Uso: `npm run storage:setup`, com SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env.
 */
import { loadEnv } from '../config/env.js';
import { IMAGE_BUCKETS } from '../modules/images/image-storage.js';
import { createSupabaseImageStorage } from '../modules/images/supabase-image-storage.js';

const env = loadEnv();
const storage = createSupabaseImageStorage({
  url: env.SUPABASE_URL,
  serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
});

const created = await storage.ensureBuckets();
for (const bucket of Object.values(IMAGE_BUCKETS)) {
  console.log(
    `${created.includes(bucket) ? 'Criado' : 'Atualizado'}: ${bucket}`,
  );
}
console.log(
  'Buckets prontos: leitura pública, só JPG/PNG/WEBP de até 5 MB. Gravar e apagar só pela API.',
);
