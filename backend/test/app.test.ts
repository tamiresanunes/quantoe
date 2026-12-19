import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { buildApp } from '../src/app.js';
import { NotFoundError } from '../src/lib/errors.js';
import type { PrismaClient } from '../src/lib/prisma.js';
import { parseInput } from '../src/lib/validation.js';

function fakePrisma(queryRaw: () => Promise<unknown>): PrismaClient {
  return { $queryRaw: vi.fn(queryRaw) } as unknown as PrismaClient;
}

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('GET /health', () => {
  it('retorna ok quando o banco responde', async () => {
    app = await buildApp({
      prisma: fakePrisma(async () => [{ '?column?': 1 }]),
    });

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', database: 'up' });
  });

  it('retorna 503 quando o banco está indisponível', async () => {
    app = await buildApp({
      prisma: fakePrisma(async () => {
        throw new Error('connection refused');
      }),
    });

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'degraded', database: 'down' });
  });
});

describe('tratamento de erros', () => {
  async function appWithTestRoutes(): Promise<FastifyInstance> {
    const instance = await buildApp({ prisma: fakePrisma(async () => []) });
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
