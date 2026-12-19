import type { FastifyInstance } from 'fastify';

import { parseInput } from '../../lib/validation.js';
import { requireAuth } from '../../plugins/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import {
  brandParamsSchema,
  createBrandBodySchema,
  listBrandsQuerySchema,
  updateBrandBodySchema,
} from './brands.schemas.js';
import type { BrandsService } from './brands.service.js';

/** Catálogo de marcas: do sistema (somente leitura) e personalizadas do usuário (RF05). */
export function brandsRoutes(brands: BrandsService, auth: AuthService) {
  return async function (app: FastifyInstance): Promise<void> {
    app.addHook('preHandler', app.authenticate);

    app.get('/brands', async (request) => {
      const { identity } = requireAuth(request);
      const query = parseInput(listBrandsQuerySchema, request.query);
      return { brands: await brands.list(identity.id, query) };
    });

    app.post('/brands', async (request, reply) => {
      const { identity } = requireAuth(request);
      const body = parseInput(createBrandBodySchema, request.body);
      await auth.ensureProfile(identity);
      const brand = await brands.create(identity.id, body);
      return reply.status(201).send({ brand });
    });

    app.get('/brands/:brandId', async (request) => {
      const { identity } = requireAuth(request);
      const { brandId } = parseInput(brandParamsSchema, request.params);
      return { brand: await brands.get(identity.id, brandId) };
    });

    app.patch('/brands/:brandId', async (request) => {
      const { identity } = requireAuth(request);
      const { brandId } = parseInput(brandParamsSchema, request.params);
      const body = parseInput(updateBrandBodySchema, request.body);
      return { brand: await brands.update(identity.id, brandId, body) };
    });

    app.delete('/brands/:brandId', async (request, reply) => {
      const { identity } = requireAuth(request);
      const { brandId } = parseInput(brandParamsSchema, request.params);
      await brands.remove(identity.id, brandId);
      return reply.status(204).send();
    });
  };
}
