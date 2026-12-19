import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  buildTestApp,
  registerUser,
  type TestContext,
} from './support/fakes.js';

let ctx: TestContext;
let ana: Awaited<ReturnType<typeof registerUser>>;
let bruna: Awaited<ReturnType<typeof registerUser>>;

beforeEach(async () => {
  ctx = await buildTestApp();
  ana = await registerUser(ctx.app, { name: 'Ana', email: 'ana@example.com' });
  bruna = await registerUser(ctx.app, {
    name: 'Bruna',
    email: 'bruna@example.com',
  });
});

afterEach(async () => {
  await ctx.app.close();
});

const garimpo = {
  name: 'Garimpo da Ana',
  state: 'RJ',
  city: 'Rio de Janeiro',
};

async function createStore(
  headers: { authorization: string },
  payload: Record<string, unknown> = garimpo,
) {
  return ctx.app.inject({ method: 'POST', url: '/stores', headers, payload });
}

async function createdStoreId(
  headers: { authorization: string },
  payload?: Record<string, unknown>,
) {
  const response = await createStore(headers, payload);
  expect(response.statusCode).toBe(201);
  return response.json().store.id as string;
}

describe('POST /stores', () => {
  it('cria a loja do usuário logado', async () => {
    const response = await createStore(ana.headers, {
      ...garimpo,
      name: '  Garimpo da Ana  ',
      logoUrl: 'https://cdn.example.com/logo.png',
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().store).toMatchObject({
      ownerId: ana.user.id,
      name: 'Garimpo da Ana',
      logoUrl: 'https://cdn.example.com/logo.png',
      state: 'RJ',
      city: 'Rio de Janeiro',
      pieceCount: 0,
    });
  });

  it('ignora um ownerId enviado no corpo', async () => {
    const response = await createStore(ana.headers, {
      ...garimpo,
      ownerId: bruna.user.id,
    });

    expect(response.json().store.ownerId).toBe(ana.user.id);
  });

  it('aceita a cidade sem acento e grava o nome oficial do IBGE', async () => {
    const response = await createStore(ana.headers, {
      name: 'Loja',
      state: 'rj',
      city: 'niteroi',
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().store).toMatchObject({
      state: 'RJ',
      city: 'Niterói',
    });
  });

  it.each([
    ['sem nome', { ...garimpo, name: '  ' }, 'name'],
    ['estado inexistente', { ...garimpo, state: 'XX' }, 'state'],
    ['cidade de outro estado', { ...garimpo, city: 'São Paulo' }, 'city'],
    ['sem cidade', { name: 'Loja', state: 'RJ' }, 'city'],
    [
      'logo sem http(s)',
      { ...garimpo, logoUrl: 'file:///logo.png' },
      'logoUrl',
    ],
  ])('rejeita loja %s', async (_case, payload, field) => {
    const response = await createStore(ana.headers, payload);

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
  });

  it('exige autenticação', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/stores',
      payload: garimpo,
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('GET /stores', () => {
  it('lista várias lojas do usuário, na ordem de criação', async () => {
    await createStore(ana.headers);
    await createStore(ana.headers, {
      name: 'Garimpo Online',
      state: 'RJ',
      city: 'Niterói',
    });

    const response = await ctx.app.inject({
      method: 'GET',
      url: '/stores',
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(
      response.json().stores.map((store: { name: string }) => store.name),
    ).toEqual(['Garimpo da Ana', 'Garimpo Online']);
  });

  it('devolve lista vazia para quem não tem lojas', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/stores',
      headers: bruna.headers,
    });

    expect(response.json()).toEqual({ stores: [] });
  });

  it('informa a quantidade de peças não vendidas', async () => {
    const storeId = await createdStoreId(ana.headers);
    ctx.stores.pieceCounts.set(storeId, 7);

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/stores/${storeId}`,
      headers: ana.headers,
    });

    expect(response.json().store.pieceCount).toBe(7);
  });
});

describe('PATCH e DELETE /stores/:storeId', () => {
  it('atualiza nome, logo e localização', async () => {
    const storeId = await createdStoreId(ana.headers);

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/stores/${storeId}`,
      headers: ana.headers,
      payload: {
        name: 'Novo nome',
        logoUrl: null,
        state: 'SP',
        city: 'Campinas',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().store).toMatchObject({
      name: 'Novo nome',
      logoUrl: null,
      state: 'SP',
      city: 'Campinas',
    });
  });

  it('exige estado e cidade juntos', async () => {
    const storeId = await createdStoreId(ana.headers);

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/stores/${storeId}`,
      headers: ana.headers,
      payload: { state: 'SP' },
    });

    expect(response.statusCode).toBe(400);
  });

  it('exclui a loja', async () => {
    const storeId = await createdStoreId(ana.headers);

    const response = await ctx.app.inject({
      method: 'DELETE',
      url: `/stores/${storeId}`,
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(204);
    expect(ctx.stores.rows.has(storeId)).toBe(false);
  });
});

describe('isolamento entre proprietários', () => {
  let anaStoreId: string;

  beforeEach(async () => {
    anaStoreId = await createdStoreId(ana.headers);
    await createdStoreId(bruna.headers, {
      name: 'Brechó da Bruna',
      state: 'SP',
      city: 'São Paulo',
    });
  });

  it('cada usuário lista só as próprias lojas', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/stores',
      headers: bruna.headers,
    });

    const stores = response.json().stores;
    expect(stores).toHaveLength(1);
    expect(stores[0].name).toBe('Brechó da Bruna');
  });

  it.each([
    ['GET', undefined],
    ['PATCH', { name: 'Invadida' }],
    ['DELETE', undefined],
  ] as const)(
    '%s em loja de outra pessoa responde 404 e não altera nada',
    async (method, payload) => {
      const response = await ctx.app.inject({
        method,
        url: `/stores/${anaStoreId}`,
        headers: bruna.headers,
        ...(payload ? { payload } : {}),
      });

      expect(response.statusCode).toBe(404);
      expect(response.json().error.message).toBe('Loja não encontrada.');
      expect(ctx.stores.rows.get(anaStoreId)?.name).toBe('Garimpo da Ana');
    },
  );

  it.each([
    ['id inexistente', randomUUID()],
    ['id fora do formato', 'abc'],
  ])('responde 404 para %s', async (_case, storeId) => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/stores/${storeId}`,
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(404);
  });
});
