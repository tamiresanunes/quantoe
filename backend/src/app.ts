import cors from '@fastify/cors';
import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';

import type { PrismaClient } from './lib/prisma.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { registerErrorHandler } from './plugins/error-handler.js';

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
  }
}

export type BuildAppOptions = {
  prisma: PrismaClient;
  corsOrigins?: string[];
  logger?: FastifyServerOptions['logger'];
};

/**
 * Monta a aplicação sem abrir porta, para ser usada pelo servidor e pelos testes.
 * O PrismaClient é injetado, o que permite trocar o banco nos testes.
 */
export async function buildApp(
  options: BuildAppOptions,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });

  app.decorate('prisma', options.prisma);
  registerErrorHandler(app);

  await app.register(cors, {
    origin: options.corsOrigins?.length ? options.corsOrigins : false,
  });

  await app.register(healthRoutes);

  return app;
}
