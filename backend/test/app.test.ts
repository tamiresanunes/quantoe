import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { NotFoundError } from '../src/lib/errors.js';
import { parseInput } from '../src/lib/validation.js';
import {
  AUTH_RATE_LIMITS,
  TOO_MANY_REQUESTS_MESSAGE,
} from '../src/plugins/rate-limit.js';
import { buildTestApp, fakePrisma } from './support/fakes.js';

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('GET /health', () => {
  it('retorna ok quando o banco responde', async () => {
    app = (await buildTestApp()).app;

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', database: 'up' });
  });

  it('retorna 503 quando o banco está indisponível', async () => {
    app = (
      await buildTestApp({
        prisma: fakePrisma(async () => {
          throw new Error('connection refused');
        }),
      })
    ).app;

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'degraded', database: 'down' });
  });
});

describe('tratamento de erros', () => {
  async function appWithTestRoutes(): Promise<FastifyInstance> {
    const { app: instance } = await buildTestApp();
    const bodySchema = z.object({ name: z.string().min(1, 'Informe o nome') });

    instance.post('/test/validation', async (request) => {
      const input = parseInput(bodySchema, request.body);
      return input;
    });
    instance.get('/test/not-found', async () => {
      throw new NotFoundError('Loja não encontrada.');
    });
    instance.get('/test/crash', async () => {
      throw new Error('segredo interno');
    });

    return instance;
  }

  it('devolve 400 com os campos inválidos', async () => {
    app = await appWithTestRoutes();

    const response = await app.inject({
      method: 'POST',
      url: '/test/validation',
      payload: { name: '' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Dados inválidos.',
        details: [{ field: 'name', message: 'Informe o nome' }],
      },
    });
  });

  it('devolve o status e o código de erros de domínio', async () => {
    app = await appWithTestRoutes();

    const response = await app.inject({
      method: 'GET',
      url: '/test/not-found',
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'Loja não encontrada.' },
    });
  });

  it('esconde detalhes de erros inesperados', async () => {
    app = await appWithTestRoutes();

    const response = await app.inject({ method: 'GET', url: '/test/crash' });

    expect(response.statusCode).toBe(500);
    expect(response.json().error.code).toBe('INTERNAL_ERROR');
    expect(response.body).not.toContain('segredo interno');
  });

  it('devolve 400 para JSON malformado', async () => {
    app = await appWithTestRoutes();

    const response = await app.inject({
      method: 'POST',
      url: '/test/validation',
      headers: { 'content-type': 'application/json' },
      payload: '{"name":',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBeTypeOf('string');
  });

  it('devolve 404 padronizado para rotas inexistentes', async () => {
    app = await appWithTestRoutes();

    const response = await app.inject({ method: 'GET', url: '/nao-existe' });

    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('NOT_FOUND');
  });
});

describe('CORS', () => {
  it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])(
    'libera %s para a origem configurada (app no navegador)',
    async (method) => {
      app = (await buildTestApp({ corsOrigins: ['http://localhost:8081'] }))
        .app;

      const response = await app.inject({
        method: 'OPTIONS',
        url: '/me',
        headers: {
          origin: 'http://localhost:8081',
          'access-control-request-method': method,
          'access-control-request-headers': 'authorization,content-type',
        },
      });

      expect(response.statusCode).toBe(204);
      expect(response.headers['access-control-allow-origin']).toBe(
        'http://localhost:8081',
      );
      expect(
        String(response.headers['access-control-allow-methods']).split(/,\s*/),
      ).toContain(method);
    },
  );

  it('não libera origens desconhecidas', async () => {
    app = (await buildTestApp({ corsOrigins: ['http://localhost:8081'] })).app;

    const response = await app.inject({
      method: 'OPTIONS',
      url: '/me',
      headers: {
        origin: 'https://outro-site.example',
        'access-control-request-method': 'PATCH',
      },
    });

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('limite de requisições', () => {
  it('bloqueia tentativas demais de login com 429 em português', async () => {
    const ctx = await buildTestApp();
    const attempt = () =>
      ctx.app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { email: 'ninguem@example.com', password: 'senha-errada' },
      });

    for (let i = 0; i < AUTH_RATE_LIMITS.login.max; i += 1) {
      expect((await attempt()).statusCode).toBe(401);
    }
    const blocked = await attempt();
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toEqual({
      error: { code: 'TOO_MANY_REQUESTS', message: TOO_MANY_REQUESTS_MESSAGE },
    });

    // Outras rotas seguem o limite geral, bem maior.
    const health = await ctx.app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).not.toBe(429);
    await ctx.app.close();
  });
});
