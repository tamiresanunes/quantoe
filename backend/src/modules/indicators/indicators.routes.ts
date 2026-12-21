import type { FastifyInstance } from 'fastify';

import { parseInput } from '../../lib/validation.js';
import { requireAuth } from '../../plugins/authenticate.js';
import type { CategoriesService } from '../categories/categories.service.js';
import type { PiecesRepository } from '../pieces/pieces.repository.js';
import { storeParamsSchema } from '../pieces/pieces.schemas.js';
import type { StoresService } from '../stores/stores.service.js';
import { calculateIndicators } from './indicators.js';

export type IndicatorsDeps = {
  pieces: PiecesRepository;
  stores: StoresService;
  categories: CategoriesService;
};

/** Indicadores do dashboard, só da loja do usuário e sem peças vendidas (RF11). */
export function createIndicatorsService({
  pieces,
  stores,
  categories,
}: IndicatorsDeps) {
  return {
    async get(ownerId: string, storeId: string) {
      await stores.getOwnedStore(ownerId, storeId);
      const [active, owned] = await Promise.all([
        pieces.listByStore(storeId, {
          statuses: ['available', 'reserved', 'clearance'],
        }),
        categories.list(ownerId),
      ]);
      return calculateIndicators(active, owned);
    },
  };
}

export type IndicatorsService = ReturnType<typeof createIndicatorsService>;

export function indicatorsRoutes(indicators: IndicatorsService) {
  return async function (app: FastifyInstance): Promise<void> {
    app.addHook('preHandler', app.authenticate);

    app.get('/stores/:storeId/indicators', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId } = parseInput(storeParamsSchema, request.params);
      return { indicators: await indicators.get(identity.id, storeId) };
    });
  };
}
