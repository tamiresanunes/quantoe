import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  buildTestApp,
  registerUser,
  type TestContext,
} from './support/fakes.js';

type Headers = { authorization: string };
type User = Awaited<ReturnType<typeof registerUser>>;

let ctx: TestContext;
let ana: User;
let bruna: User;
let anaStore: string;
let anaOtherStore: string;
let brunaStore: string;
let vestidos: string;
let gucci: string;

async function createStore(headers: Headers, name: string): Promise<string> {
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/stores',
    headers,
    payload: { name, state: 'RJ', city: 'Niterói' },
  });
  return response.json().store.id;
}

async function categoryId(headers: Headers, name: string): Promise<string> {
  const response = await ctx.app.inject({
    method: 'GET',
    url: '/categories',
    headers,
  });
  return response
    .json()
    .categories.find((c: { name: string }) => c.name === name).id;
}

async function brandId(headers: Headers, name: string): Promise<string> {
  const response = await ctx.app.inject({
    method: 'GET',
    url: `/brands?search=${encodeURIComponent(name)}`,
    headers,
  });
  return response.json().brands[0].id;
}

function vestido(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Vestido midi floral',
    categoryId: vestidos,
    brandId: gucci,
    condition: 'excellent',
    style: 'vintage',
    acquisitionPriceCents: 10000,
    acquisitionDate: '2026-07-01',
    acquisitionPlace: 'Feira local',
    size: 'M',
    ...overrides,
  };
}

function createPiece(
  storeId: string,
  payload: Record<string, unknown> = vestido(),
  headers: Headers = ana.headers,
) {
  return ctx.app.inject({
    method: 'POST',
    url: `/stores/${storeId}/pieces`,
    headers,
    payload,
  });
}

async function createdPiece(
  overrides: Record<string, unknown> = {},
  storeId = anaStore,
) {
  const response = await createPiece(storeId, vestido(overrides));
  expect(response.statusCode).toBe(201);
  return response.json().piece as {
    id: string;
    code: string;
    quantity: number;
  };
}

function move(pieceId: string, payload: Record<string, unknown>) {
  return ctx.app.inject({
    method: 'POST',
    url: `/stores/${anaStore}/pieces/${pieceId}/movements`,
    headers: ana.headers,
    payload,
  });
}

beforeEach(async () => {
  ctx = await buildTestApp();
  ana = await registerUser(ctx.app, { name: 'Ana', email: 'ana@example.com' });
  bruna = await registerUser(ctx.app, {
    name: 'Bruna',
    email: 'bruna@example.com',
  });
  anaStore = await createStore(ana.headers, 'Garimpo da Ana');
  anaOtherStore = await createStore(ana.headers, 'Garimpo Online');
  brunaStore = await createStore(bruna.headers, 'Brechó da Bruna');
  vestidos = await categoryId(ana.headers, 'Vestidos');
  gucci = await brandId(ana.headers, 'Gucci');
});

afterEach(async () => {
  await ctx.app.close();
});

describe('POST /stores/:storeId/pieces', () => {
  it('cadastra a peça com características e dados de aquisição', async () => {
    const response = await createPiece(anaStore, {
      ...vestido(),
      name: '  Vestido   midi floral ',
      collection: 'Inverno',
      notes: '',
      photoUrl: 'https://cdn.example.com/vestido.jpg',
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().piece).toMatchObject({
      storeId: anaStore,
      categoryId: vestidos,
      brandId: gucci,
      code: 'QE-0001',
      name: 'Vestido midi floral',
      condition: 'excellent',
      style: 'vintage',
      acquisitionPriceCents: 10000,
      acquisitionDate: '2026-07-01',
      acquisitionPlace: 'Feira local',
      size: 'M',
      collection: 'Inverno',
      notes: null,
      photoUrl: 'https://cdn.example.com/vestido.jpg',
      quantity: 1,
      status: 'available',
      // Gucci (luxo, 40) + excelente (30) + vintage (20) = 90 → +140%.
      suggestedPriceCents: 24000,
      // Só cadastrar não precifica: o preço final fica em aberto.
      finalPriceCents: null,
    });
  });

  it('numera os códigos por usuário, em todas as lojas', async () => {
    const first = await createdPiece();
    const second = await createdPiece({}, anaOtherStore);
    const brunaPiece = (
      await createPiece(
        brunaStore,
        vestido({
          categoryId: await categoryId(bruna.headers, 'Vestidos'),
        }),
        bruna.headers,
      )
    ).json().piece;

    expect([first.code, second.code]).toEqual(['QE-0001', 'QE-0002']);
    expect(brunaPiece.code).toBe('QE-0001');
  });

  it('aceita marca personalizada do próprio usuário', async () => {
    const custom = (
      await ctx.app.inject({
        method: 'POST',
        url: '/brands',
        headers: ana.headers,
        payload: {
          name: 'Ateliê da Ana',
          country: 'Brasil',
          minValueCents: 0,
          maxValueCents: 5000,
        },
      })
    ).json().brand.id;

    const response = await createPiece(anaStore, vestido({ brandId: custom }));

    expect(response.statusCode).toBe(201);
  });

  it.each([
    ['sem nome', { name: ' ' }, 'name'],
    ['sem categoria', { categoryId: undefined }, 'categoryId'],
    ['sem marca', { brandId: undefined }, 'brandId'],
    ['conservação inválida', { condition: 'usado' }, 'condition'],
    ['estilo inválido', { style: 'punk' }, 'style'],
    ['status inválido', { status: 'perdida' }, 'status'],
    ['preço negativo', { acquisitionPriceCents: -1 }, 'acquisitionPriceCents'],
    [
      'preço em reais',
      { acquisitionPriceCents: 99.9 },
      'acquisitionPriceCents',
    ],
    ['data inválida', { acquisitionDate: '2026-02-30' }, 'acquisitionDate'],
    [
      'data em outro formato',
      { acquisitionDate: '01/07/2026' },
      'acquisitionDate',
    ],
    ['data futura', { acquisitionDate: '2999-01-01' }, 'acquisitionDate'],
    ['quantidade zero', { quantity: 0 }, 'quantity'],
    ['tamanho longo', { size: 'x'.repeat(21) }, 'size'],
    ['observação longa', { notes: 'x'.repeat(501) }, 'notes'],
  ])('rejeita peça %s', async (_case, overrides, field) => {
    const response = await createPiece(anaStore, vestido(overrides));

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
    expect(ctx.pieces.rows.size).toBe(0);
  });

  it('rejeita categoria de outro usuário e marca personalizada alheia', async () => {
    const brunaCategory = await categoryId(bruna.headers, 'Vestidos');
    const brunaBrand = (
      await ctx.app.inject({
        method: 'POST',
        url: '/brands',
        headers: bruna.headers,
        payload: {
          name: 'Marca da Bruna',
          country: 'Brasil',
          minValueCents: 0,
          maxValueCents: 100,
        },
      })
    ).json().brand.id;

    const response = await createPiece(
      anaStore,
      vestido({ categoryId: brunaCategory, brandId: brunaBrand }),
    );

    expect(response.statusCode).toBe(400);
    expect(
      response.json().error.details.map((d: { field: string }) => d.field),
    ).toEqual(['categoryId', 'brandId']);
  });
});

describe('listagem e consulta', () => {
  it('lista só as peças da loja informada, mais recentes primeiro', async () => {
    const first = await createdPiece({ name: 'Primeira' });
    const second = await createdPiece({ name: 'Segunda' });
    await createdPiece({ name: 'Outra loja' }, anaOtherStore);

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/stores/${anaStore}/pieces`,
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().pieces.map((p: { id: string }) => p.id)).toEqual([
      second.id,
      first.id,
    ]);
  });

  it('devolve os detalhes com o histórico de movimentações', async () => {
    const piece = await createdPiece();
    await move(piece.id, { direction: 'in', quantity: 2, reason: 'purchase' });

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/stores/${anaStore}/pieces/${piece.id}`,
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().piece).toMatchObject({
      id: piece.id,
      quantity: 3,
      movements: [
        { direction: 'in', quantity: 2, reason: 'purchase', balanceAfter: 3 },
      ],
    });
  });

  it('não encontra a peça pela rota de outra loja do mesmo usuário', async () => {
    const piece = await createdPiece();

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/stores/${anaOtherStore}/pieces/${piece.id}`,
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(404);
  });
});

describe('edição e status', () => {
  it('edita os dados da peça', async () => {
    const piece = await createdPiece();

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/stores/${anaStore}/pieces/${piece.id}`,
      headers: ana.headers,
      payload: {
        name: 'Vestido longo',
        condition: 'good',
        acquisitionDate: '2026-06-15',
        size: null,
        categoryId: await categoryId(ana.headers, 'Saias'),
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().piece).toMatchObject({
      name: 'Vestido longo',
      condition: 'good',
      acquisitionDate: '2026-06-15',
      size: null,
      code: piece.code,
      storeId: anaStore,
    });
  });

  it('não permite mudar a quantidade nem a loja pela edição', async () => {
    const piece = await createdPiece();

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/stores/${anaStore}/pieces/${piece.id}`,
      headers: ana.headers,
      payload: { name: 'X', quantity: 50, storeId: anaOtherStore },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().piece).toMatchObject({
      quantity: 1,
      storeId: anaStore,
    });
  });

  it.each(['reserved', 'clearance', 'sold', 'available'])(
    'altera o status para %s',
    async (status) => {
      const piece = await createdPiece();

      const response = await ctx.app.inject({
        method: 'PUT',
        url: `/stores/${anaStore}/pieces/${piece.id}/status`,
        headers: ana.headers,
        payload: { status },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().piece.status).toBe(status);
    },
  );

  it('rejeita status desconhecido', async () => {
    const piece = await createdPiece();

    const response = await ctx.app.inject({
      method: 'PUT',
      url: `/stores/${anaStore}/pieces/${piece.id}/status`,
      headers: ana.headers,
      payload: { status: 'perdida' },
    });

    expect(response.statusCode).toBe(400);
  });

  it('exclui a peça', async () => {
    const piece = await createdPiece();

    const response = await ctx.app.inject({
      method: 'DELETE',
      url: `/stores/${anaStore}/pieces/${piece.id}`,
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(204);
    expect(ctx.pieces.rows.has(piece.id)).toBe(false);
  });
});

describe('movimentações de estoque', () => {
  it('venda que zera o saldo marca a peça como vendida', async () => {
    const piece = await createdPiece({ quantity: 2 });

    await move(piece.id, { direction: 'out', quantity: 1, reason: 'sale' });
    const last = await move(piece.id, {
      direction: 'out',
      quantity: 1,
      reason: 'sale',
      note: 'Pix',
    });

    expect(last.statusCode).toBe(201);
    expect(last.json().piece).toMatchObject({ quantity: 0, status: 'sold' });
    expect(last.json().piece.movements).toHaveLength(2);
    expect(last.json().piece.movements[1]).toMatchObject({
      note: 'Pix',
      balanceAfter: 0,
    });
  });

  it('saída que não é venda mantém o status', async () => {
    const piece = await createdPiece();

    const response = await move(piece.id, {
      direction: 'out',
      quantity: 1,
      reason: 'damage',
    });

    expect(response.json().piece).toMatchObject({
      quantity: 0,
      status: 'available',
    });
  });

  it('entrada reabre peça vendida', async () => {
    const piece = await createdPiece();
    await move(piece.id, { direction: 'out', quantity: 1, reason: 'sale' });

    const response = await move(piece.id, {
      direction: 'in',
      quantity: 1,
      reason: 'return',
    });

    expect(response.json().piece).toMatchObject({
      quantity: 1,
      status: 'available',
    });
  });

  it('não deixa a saída passar do saldo', async () => {
    const piece = await createdPiece();

    const response = await move(piece.id, {
      direction: 'out',
      quantity: 2,
      reason: 'sale',
    });

    expect(response.statusCode).toBe(400);
    expect(ctx.pieces.rows.get(piece.id)?.quantity).toBe(1);
  });

  it.each([
    ['entrada', 'in', 'sale'],
    ['saída', 'out', 'purchase'],
  ])('rejeita motivo inválido para %s', async (_case, direction, reason) => {
    const piece = await createdPiece();

    const response = await move(piece.id, { direction, quantity: 1, reason });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details[0].field).toBe('reason');
  });

  it('responde 409 se o saldo mudou durante o registro', async () => {
    const piece = await createdPiece();
    const original = ctx.pieces.applyMovement;
    ctx.pieces.applyMovement = async () => null;

    const response = await move(piece.id, {
      direction: 'in',
      quantity: 1,
      reason: 'purchase',
    });

    ctx.pieces.applyMovement = original;
    expect(response.statusCode).toBe(409);
  });
});

describe('isolamento entre usuários e lojas', () => {
  let anaPiece: string;

  beforeEach(async () => {
    anaPiece = (await createdPiece()).id;
  });

  it('não lista nem cadastra peças em loja de outra pessoa', async () => {
    const list = await ctx.app.inject({
      method: 'GET',
      url: `/stores/${anaStore}/pieces`,
      headers: bruna.headers,
    });
    const create = await createPiece(
      anaStore,
      vestido({ categoryId: await categoryId(bruna.headers, 'Vestidos') }),
      bruna.headers,
    );

    expect(list.statusCode).toBe(404);
    expect(create.statusCode).toBe(404);
    expect(ctx.pieces.rows.size).toBe(1);
  });

  it.each([
    ['GET', '', undefined],
    ['PATCH', '', { name: 'Invadida' }],
    ['PUT', '/status', { status: 'sold' }],
    ['POST', '/movements', { direction: 'out', quantity: 1, reason: 'sale' }],
    ['DELETE', '', undefined],
  ] as const)(
    '%s%s em peça de outra pessoa responde 404 e não altera nada',
    async (method, suffix, payload) => {
      // Mesmo usando a loja da Bruna na rota, a peça da Ana não é encontrada.
      for (const storeId of [anaStore, brunaStore]) {
        const response = await ctx.app.inject({
          method,
          url: `/stores/${storeId}/pieces/${anaPiece}${suffix}`,
          headers: bruna.headers,
          ...(payload ? { payload } : {}),
        });
        expect(response.statusCode).toBe(404);
      }

      expect(ctx.pieces.rows.get(anaPiece)).toMatchObject({
        name: 'Vestido midi floral',
        status: 'available',
        quantity: 1,
      });
    },
  );

  it('responde 404 para peça inexistente ou id fora do formato', async () => {
    for (const pieceId of [randomUUID(), 'abc']) {
      const response = await ctx.app.inject({
        method: 'GET',
        url: `/stores/${anaStore}/pieces/${pieceId}`,
        headers: ana.headers,
      });
      expect(response.statusCode).toBe(404);
    }
  });
});
