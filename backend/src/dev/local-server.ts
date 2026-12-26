/**
 * API com autenticação local, para desenvolver o app sem um projeto Supabase.
 * Uso: `npm run dev:local-auth`. Banco, rotas e regras são os mesmos do
 * servidor real; só o login muda (veja local-auth-provider.ts).
 */
import { resolve } from 'node:path';

import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { createPrismaClient } from '../lib/prisma.js';
import { RESET_PASSWORD_PATH } from '../modules/auth/reset-password-page.js';
import { createLocalAuth } from './local-auth-provider.js';
import { createLocalImageStorage } from './local-image-storage.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('A autenticação local é só para desenvolvimento.');
}

const env = loadEnv({
  ...process.env,
  // O Supabase não é usado aqui; valores fictícios só para passar na validação.
  SUPABASE_URL: process.env.SUPABASE_URL || 'http://localhost',
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || 'local',
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || 'local',
});
const prisma = createPrismaClient(env.DATABASE_URL);
const auth = createLocalAuth({
  file: resolve(process.env.LOCAL_AUTH_FILE ?? '.local-auth.json'),
  tokenTtlSeconds: Number(process.env.LOCAL_AUTH_TOKEN_TTL ?? 3600),
  // Sem e-mail no modo local: o link aparece no terminal.
  onPasswordReset: (tokenHash) =>
    console.log(
      `Redefinir senha: http://localhost:${env.PORT}${RESET_PASSWORD_PATH}#token_hash=${tokenHash}`,
    ),
});

const imageStorage = createLocalImageStorage({
  dir: resolve(process.env.LOCAL_STORAGE_DIR ?? '.local-storage'),
  publicBaseUrl:
    process.env.LOCAL_STORAGE_PUBLIC_URL ?? `http://localhost:${env.PORT}`,
});

const app = await buildApp({
  prisma,
  auth,
  imageStorage,
  corsOrigins: env.CORS_ORIGINS,
  logger: { level: env.LOG_LEVEL, transport: { target: 'pino-pretty' } },
});

await app.register(imageStorage.routes);

app.addHook('onClose', async () => {
  await prisma.$disconnect();
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ host: env.HOST, port: env.PORT });
app.log.warn(
  'Autenticação LOCAL ativa (sem Supabase). Use só em desenvolvimento.',
);
