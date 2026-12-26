import type { FastifyInstance } from 'fastify';

import { parseInput } from '../../lib/validation.js';
import { requireAuth } from '../../plugins/authenticate.js';
import { updateProfileBodySchema } from '../auth/auth.schemas.js';
import type { AuthService } from '../auth/auth.service.js';

/** Perfil do usuário logado. O id vem sempre do token, nunca da requisição. */
export function usersRoutes(auth: AuthService) {
  return async function (app: FastifyInstance): Promise<void> {
    app.addHook('preHandler', app.authenticate);

    app.get('/me', async (request) => {
      const { identity } = requireAuth(request);
      return { user: await auth.ensureProfile(identity) };
    });

    app.patch('/me', async (request) => {
      const { identity } = requireAuth(request);
      const body = parseInput(updateProfileBodySchema, request.body);
      return { user: await auth.updateProfile(identity, body) };
    });
  };
}
