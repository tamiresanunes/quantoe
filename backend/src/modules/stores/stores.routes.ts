import type { FastifyInstance } from 'fastify';

import { parseInput } from '../../lib/validation.js';
import { requireAuth } from '../../plugins/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import {
  createStoreBodySchema,
  storeParamsSchema,
  updateStoreBodySchema,
} from './stores.schemas.js';
import type { StoresService } from './stores.service.js';

/**
 * Lojas do usuário logado (RF03). O proprietário vem sempre do token;
 * a loja ativa é escolha do app e não é guardada na API.
 */
export function storesRoutes(stores: StoresService, auth: AuthService) {
  return async function (app: FastifyInstance): Promise<void> {
    app.addHook('preHandler', app.authenticate);

    app.get('/stores', async (request) => {
      const { identity } = requireAuth(request);
      return { stores: await stores.list(identity.id) };
    });

    app.post('/stores', async (request, reply) => {
      const { identity } = requireAuth(request);
      const body = parseInput(createStoreBodySchema, request.body);
      // A loja referencia o perfil; garante que ele exista antes de criar.
      await auth.ensureProfile(identity);
      const store = await stores.create(identity.id, body);
      return reply.status(201).send({ store });
    });

    app.get('/stores/:storeId', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId } = parseInput(storeParamsSchema, request.params);
      return { store: await stores.get(identity.id, storeId) };
    });

    app.patch('/stores/:storeId', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId } = parseInput(storeParamsSchema, request.params);
      const body = parseInput(updateStoreBodySchema, request.body);
      return { store: await stores.update(identity.id, storeId, body) };
    });

    app.delete('/stores/:storeId', async (request, reply) => {
      const { identity } = requireAuth(request);
      const { storeId } = parseInput(storeParamsSchema, request.params);
      await stores.remove(identity.id, storeId);
      return reply.status(204).send();
    });
  };
}
