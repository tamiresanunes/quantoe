import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createPrismaClient } from './lib/prisma.js';
import { createSupabaseAuthProvider } from './modules/auth/supabase-auth-provider.js';
import { createSupabaseImageStorage } from './modules/images/supabase-image-storage.js';
import { createTokenVerifier } from './modules/auth/token-verifier.js';

const env = loadEnv();
const prisma = createPrismaClient(env.DATABASE_URL);

const app = await buildApp({
  prisma,
  auth: {
    provider: createSupabaseAuthProvider({
      url: env.SUPABASE_URL,
      anonKey: env.SUPABASE_ANON_KEY,
      serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
      passwordResetRedirectUrl: env.PASSWORD_RESET_REDIRECT_URL,
    }),
    verifier: createTokenVerifier({
      issuer: `${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1`,
      jwtSecret: env.SUPABASE_JWT_SECRET,
    }),
  },
  imageStorage: createSupabaseImageStorage({
    url: env.SUPABASE_URL,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
  }),
  corsOrigins: env.CORS_ORIGINS,
  logger:
    env.NODE_ENV === 'development'
      ? { level: env.LOG_LEVEL, transport: { target: 'pino-pretty' } }
      : { level: env.LOG_LEVEL },
});

app.addHook('onClose', async () => {
  await prisma.$disconnect();
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info(`${signal} recebido, encerrando...`);
    void app.close().then(() => process.exit(0));
  });
}

try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (error) {
  app.log.error(error);
  await prisma.$disconnect();
  process.exit(1);
}
