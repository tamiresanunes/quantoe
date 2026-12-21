import type { FastifyInstance } from 'fastify';

import { buildApp } from './app.js';
import { loadEnv, type Env } from './config/env.js';
import { createPrismaClient } from './lib/prisma.js';
import { createSupabaseAuthProvider } from './modules/auth/supabase-auth-provider.js';
import { createTokenVerifier } from './modules/auth/token-verifier.js';
import { createSupabaseImageStorage } from './modules/images/supabase-image-storage.js';

/**
 * Monta a API real (Supabase Auth, Supabase Storage e Postgres) a partir das
 * variáveis de ambiente. Usada pelo servidor (`server.ts`) e pela função
 * serverless da Vercel (`api/index.js`).
 */
export async function createProductionApp(
  env: Env = loadEnv(),
): Promise<FastifyInstance> {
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
    trustProxy: env.TRUST_PROXY,
    rateLimit: { maxPerMinute: env.RATE_LIMIT_PER_MINUTE },
    logger:
      env.NODE_ENV === 'development'
        ? { level: env.LOG_LEVEL, transport: { target: 'pino-pretty' } }
        : { level: env.LOG_LEVEL },
  });

  app.addHook('onClose', async () => {
    await prisma.$disconnect();
  });
  return app;
}
