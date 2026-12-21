import type { FastifyInstance } from 'fastify';

import { parseInput } from '../../lib/validation.js';
import { requireAuth } from '../../plugins/authenticate.js';
import {
  createPieceBodySchema,
  finalPriceBodySchema,
  listPiecesQuerySchema,
  movementBodySchema,
  pieceParamsSchema,
  storeParamsSchema,
  updatePieceBodySchema,
  updateStatusBodySchema,
} from './pieces.schemas.js';
import type { PiecesService } from './pieces.service.js';

/** Peças de uma loja do usuário logado (RF06), com busca e filtros (RF10). */
export function piecesRoutes(pieces: PiecesService) {
  return async function (app: FastifyInstance): Promise<void> {
    app.addHook('preHandler', app.authenticate);

    app.get('/stores/:storeId/pieces', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId } = parseInput(storeParamsSchema, request.params);
      const query = parseInput(listPiecesQuerySchema, request.query);
      return { pieces: await pieces.list(identity.id, storeId, query) };
    });

    app.post('/stores/:storeId/pieces', async (request, reply) => {
      const { identity } = requireAuth(request);
      const { storeId } = parseInput(storeParamsSchema, request.params);
      const body = parseInput(createPieceBodySchema, request.body);
      const piece = await pieces.create(identity.id, storeId, body);
      return reply.status(201).send({ piece });
    });

    app.get('/stores/:storeId/pieces/:pieceId', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId, pieceId } = parseInput(
        pieceParamsSchema,
        request.params,
      );
      return { piece: await pieces.get(identity.id, storeId, pieceId) };
    });

    app.patch('/stores/:storeId/pieces/:pieceId', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId, pieceId } = parseInput(
        pieceParamsSchema,
        request.params,
      );
      const body = parseInput(updatePieceBodySchema, request.body);
      return {
        piece: await pieces.update(identity.id, storeId, pieceId, body),
      };
    });

    app.put('/stores/:storeId/pieces/:pieceId/status', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId, pieceId } = parseInput(
        pieceParamsSchema,
        request.params,
      );
      const { status } = parseInput(updateStatusBodySchema, request.body);
      return {
        piece: await pieces.setStatus(identity.id, storeId, pieceId, status),
      };
    });

    app.get('/stores/:storeId/pieces/:pieceId/pricing', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId, pieceId } = parseInput(
        pieceParamsSchema,
        request.params,
      );
      return {
        pricing: await pieces.getPricing(identity.id, storeId, pieceId),
      };
    });

    app.put('/stores/:storeId/pieces/:pieceId/price', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId, pieceId } = parseInput(
        pieceParamsSchema,
        request.params,
      );
      const { finalPriceCents } = parseInput(
        finalPriceBodySchema,
        request.body,
      );
      return {
        piece: await pieces.setFinalPrice(
          identity.id,
          storeId,
          pieceId,
          finalPriceCents,
        ),
      };
    });

    app.post(
      '/stores/:storeId/pieces/:pieceId/movements',
      async (request, reply) => {
        const { identity } = requireAuth(request);
        const { storeId, pieceId } = parseInput(
          pieceParamsSchema,
          request.params,
        );
        const body = parseInput(movementBodySchema, request.body);
        const piece = await pieces.move(identity.id, storeId, pieceId, body);
        return reply.status(201).send({ piece });
      },
    );

    app.delete('/stores/:storeId/pieces/:pieceId', async (request, reply) => {
      const { identity } = requireAuth(request);
      const { storeId, pieceId } = parseInput(
        pieceParamsSchema,
        request.params,
      );
      await pieces.remove(identity.id, storeId, pieceId);
      return reply.status(204).send();
    });
  };
}
