import type { FastifyInstance } from 'fastify';

import { AUTH_RATE_LIMITS } from '../../plugins/rate-limit.js';
import { parseInput } from '../../lib/validation.js';
import { requireAuth } from '../../plugins/authenticate.js';
import {
  forgotPasswordBodySchema,
  loginBodySchema,
  refreshBodySchema,
  registerBodySchema,
  resetPasswordBodySchema,
} from './auth.schemas.js';
import type { AuthService } from './auth.service.js';

export function authRoutes(service: AuthService) {
  return async function (app: FastifyInstance): Promise<void> {
    /** Cadastro (RF02). `session` é nulo se o Supabase exigir confirmação de e-mail. */
    app.post(
      '/auth/register',
      { config: { rateLimit: AUTH_RATE_LIMITS.register } },
      async (request, reply) => {
        const body = parseInput(registerBodySchema, request.body);
        const result = await service.register(body);
        return reply.status(201).send(result);
      },
    );

    /** Login com e-mail e senha (RF01). */
    app.post(
      '/auth/login',
      { config: { rateLimit: AUTH_RATE_LIMITS.login } },
      async (request) => {
        const body = parseInput(loginBodySchema, request.body);
        return service.login(body);
      },
    );

    /** Troca o refresh token por uma nova sessão. */
    app.post(
      '/auth/refresh',
      { config: { rateLimit: AUTH_RATE_LIMITS.refresh } },
      async (request) => {
        const { refreshToken } = parseInput(refreshBodySchema, request.body);
        return service.refresh(refreshToken);
      },
    );

    /** Encerra a sessão atual. */
    app.post(
      '/auth/logout',
      { preHandler: app.authenticate },
      async (request, reply) => {
        await service.logout(requireAuth(request).accessToken);
        return reply.status(204).send();
      },
    );

    /** Envia o e-mail de redefinição. Responde 204 mesmo se o e-mail não existir. */
    app.post(
      '/auth/forgot-password',
      { config: { rateLimit: AUTH_RATE_LIMITS.forgotPassword } },
      async (request, reply) => {
        const { email } = parseInput(forgotPasswordBodySchema, request.body);
        await service.requestPasswordReset(email);
        return reply.status(204).send();
      },
    );

    /** Cria a nova senha com o token do link enviado por e-mail. */
    app.post(
      '/auth/reset-password',
      { config: { rateLimit: AUTH_RATE_LIMITS.resetPassword } },
      async (request, reply) => {
        const body = parseInput(resetPasswordBodySchema, request.body);
        await service.resetPassword(body);
        return reply.status(204).send();
      },
    );
  };
}
