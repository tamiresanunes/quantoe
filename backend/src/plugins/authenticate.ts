import type { FastifyInstance, FastifyRequest } from 'fastify';

import { UnauthorizedError } from '../lib/errors.js';
import type { AuthIdentity } from '../modules/auth/auth-provider.js';
import type { TokenVerifier } from '../modules/auth/token-verifier.js';

declare module 'fastify' {
  interface FastifyInstance {
    /** preHandler que exige `Authorization: Bearer <access token>` válido. */
    authenticate: (request: FastifyRequest) => Promise<void>;
  }
  interface FastifyRequest {
    auth: { identity: AuthIdentity; accessToken: string } | null;
  }
}

function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

/**
 * Registra a autenticação na instância raiz (sem encapsulamento), para que
 * todos os módulos possam usar `preHandler: app.authenticate`.
 */
export function registerAuthentication(
  app: FastifyInstance,
  verifier: TokenVerifier,
): void {
  app.decorateRequest('auth', null);

  app.decorate('authenticate', async (request: FastifyRequest) => {
    const token = bearerToken(request);
    if (!token) throw new UnauthorizedError();

    const identity = await verifier.verify(token);
    request.auth = { identity, accessToken: token };
  });
}

/** Lê a identidade de uma rota protegida por `app.authenticate`. */
export function requireAuth(request: FastifyRequest): {
  identity: AuthIdentity;
  accessToken: string;
} {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}
