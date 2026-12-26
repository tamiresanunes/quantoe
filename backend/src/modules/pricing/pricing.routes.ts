import type { FastifyInstance } from 'fastify';

import { parseInput } from '../../lib/validation.js';
import { requireAuth } from '../../plugins/authenticate.js';
import { pricingPreviewBodySchema } from '../pieces/pieces.schemas.js';
import type { PiecesService } from '../pieces/pieces.service.js';

/** Simulação do motor de precificação antes de cadastrar a peça (RF07). */
export function pricingRoutes(pieces: PiecesService) {
  return async function (app: FastifyInstance): Promise<void> {
    app.addHook('preHandler', app.authenticate);

    app.post('/pricing/preview', async (request) => {
      const { identity } = requireAuth(request);
      const body = parseInput(pricingPreviewBodySchema, request.body);
      return { pricing: await pieces.preview(identity.id, body) };
    });
  };
}
