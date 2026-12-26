import type { FastifyInstance } from 'fastify';

import { parseInput } from '../../lib/validation.js';
import { requireAuth } from '../../plugins/authenticate.js';
import { storeParamsSchema } from '../pieces/pieces.schemas.js';
import { updatePreferencesBodySchema } from './alerts.schemas.js';
import type { AlertsService } from './alerts.service.js';

/** Preferências de alerta e alertas de estoque de uma loja (RF08, RF09). */
export function alertsRoutes(alerts: AlertsService) {
  return async function (app: FastifyInstance): Promise<void> {
    app.addHook('preHandler', app.authenticate);

    app.get('/stores/:storeId/preferences', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId } = parseInput(storeParamsSchema, request.params);
      return {
        preferences: await alerts.getPreferences(identity.id, storeId),
      };
    });

    app.patch('/stores/:storeId/preferences', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId } = parseInput(storeParamsSchema, request.params);
      const body = parseInput(updatePreferencesBodySchema, request.body);
      return {
        preferences: await alerts.updatePreferences(identity.id, storeId, body),
      };
    });

    app.get('/stores/:storeId/alerts', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId } = parseInput(storeParamsSchema, request.params);
      return { alerts: await alerts.getAlerts(identity.id, storeId) };
    });
  };
}
