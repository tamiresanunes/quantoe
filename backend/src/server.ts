import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createPrismaClient } from './lib/prisma.js';

const env = loadEnv();
const prisma = createPrismaClient(env.DATABASE_URL);

const app = await buildApp({
  prisma,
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
