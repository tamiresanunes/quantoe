import cors from '@fastify/cors';
import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';

import type { PrismaClient } from './lib/prisma.js';
import type { AuthProvider } from './modules/auth/auth-provider.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import type { TokenVerifier } from './modules/auth/token-verifier.js';
import { healthRoutes } from './modules/health/health.routes.js';
import {
  createPrismaUsersRepository,
  type UsersRepository,
} from './modules/users/users.repository.js';
import { usersRoutes } from './modules/users/users.routes.js';
import {
  createPrismaStoresRepository,
  type StoresRepository,
} from './modules/stores/stores.repository.js';
import { storesRoutes } from './modules/stores/stores.routes.js';
import { createStoresService } from './modules/stores/stores.service.js';
import { registerAuthentication } from './plugins/authenticate.js';
import { registerErrorHandler } from './plugins/error-handler.js';

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
  }
}

export type BuildAppOptions = {
  prisma: PrismaClient;
  auth: {
    provider: AuthProvider;
    verifier: TokenVerifier;
  };
  /** Substitui repositórios (usado nos testes). Por padrão, usa o Prisma. */
  repositories?: {
    users?: UsersRepository;
    stores?: StoresRepository;
  };
  corsOrigins?: string[];
  logger?: FastifyServerOptions['logger'];
};

/**
 * Monta a aplicação sem abrir porta, para ser usada pelo servidor e pelos testes.
 * Dependências externas (banco, provedor de autenticação) são injetadas.
 */
export async function buildApp(
  options: BuildAppOptions,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });

  app.decorate('prisma', options.prisma);
  registerErrorHandler(app);
  registerAuthentication(app, options.auth.verifier);

  await app.register(cors, {
    origin: options.corsOrigins?.length ? options.corsOrigins : false,
  });

  const users =
    options.repositories?.users ?? createPrismaUsersRepository(options.prisma);
  const authService = createAuthService({
    provider: options.auth.provider,
    users,
    logger: app.log,
  });

  const storesService = createStoresService(
    options.repositories?.stores ??
      createPrismaStoresRepository(options.prisma),
  );

  await app.register(healthRoutes);
  await app.register(authRoutes(authService));
  await app.register(usersRoutes(authService));
  await app.register(storesRoutes(storesService, authService));

  return app;
}
