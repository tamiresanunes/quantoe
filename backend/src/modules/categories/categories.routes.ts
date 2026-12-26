import type { FastifyInstance } from 'fastify';

import { parseInput } from '../../lib/validation.js';
import { requireAuth } from '../../plugins/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import {
  categoryParamsSchema,
  createCategoryBodySchema,
  updateCategoryBodySchema,
} from './categories.schemas.js';
import type { CategoriesService } from './categories.service.js';

/** Categorias do usuário logado, usadas em todas as suas lojas (RF04). */
export function categoriesRoutes(
  categories: CategoriesService,
  auth: AuthService,
) {
  return async function (app: FastifyInstance): Promise<void> {
    app.addHook('preHandler', app.authenticate);

    app.get('/categories', async (request) => {
      const { identity } = requireAuth(request);
      // Garante o perfil (e as categorias padrão) de contas criadas fora da API.
      await auth.ensureProfile(identity);
      return { categories: await categories.list(identity.id) };
    });

    app.post('/categories', async (request, reply) => {
      const { identity } = requireAuth(request);
      const body = parseInput(createCategoryBodySchema, request.body);
      await auth.ensureProfile(identity);
      const category = await categories.create(identity.id, body);
      return reply.status(201).send({ category });
    });

    app.get('/categories/:categoryId', async (request) => {
      const { identity } = requireAuth(request);
      const { categoryId } = parseInput(categoryParamsSchema, request.params);
      return { category: await categories.get(identity.id, categoryId) };
    });

    app.patch('/categories/:categoryId', async (request) => {
      const { identity } = requireAuth(request);
      const { categoryId } = parseInput(categoryParamsSchema, request.params);
      const body = parseInput(updateCategoryBodySchema, request.body);
      return {
        category: await categories.update(identity.id, categoryId, body),
      };
    });

    app.delete('/categories/:categoryId', async (request, reply) => {
      const { identity } = requireAuth(request);
      const { categoryId } = parseInput(categoryParamsSchema, request.params);
      await categories.remove(identity.id, categoryId);
      return reply.status(204).send();
    });
  };
}
