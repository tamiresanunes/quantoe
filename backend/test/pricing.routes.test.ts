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
let vestidos: string;
let gucci: string;

async function brandId(headers: Headers, name: string): Promise<string> {
  const response = await ctx.app.inject({
    method: 'GET',
    url: `/brands?search=${encodeURIComponent(name)}`,
    headers,
  });
  return response.json().brands[0].id;
}

async function createBrand(
  headers: Headers,
  name: string,
  tier: string,
): Promise<string> {
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/brands',
    headers,
    payload: {
      name,
      tier,
      country: 'Brasil',
      minValueCents: 0,
      maxValueCents: 10000,
    },
  });
  return response.json().brand.id;
}

async function createPiece(overrides: Record<string, unknown> = {}) {
  const response = await ctx.app.inject({
    method: 'POST',
    url: `/stores/${anaStore}/pieces`,
    headers: ana.headers,
    payload: {
      name: 'Vestido midi floral',
      categoryId: vestidos,
      brandId: gucci,
      condition: 'excellent',
      style: 'vintage',
      acquisitionPriceCents: 10000,
      acquisitionDate: '2026-07-01',
      ...overrides,
    },
  });
  expect(response.statusCode).toBe(201);
  return response.json().piece as { id: string };
}

function pieceUrl(pieceId: string, suffix = '') {
  return `/stores/${anaStore}/pieces/${pieceId}${suffix}`;
}

beforeEach(async () => {
  ctx = await buildTestApp();
  ana = await registerUser(ctx.app, { name: 'Ana', email: 'ana@example.com' });
  bruna = await registerUser(ctx.app, {
    name: 'Bruna',
    email: 'bruna@example.com',
  });
  anaStore = (
    await ctx.app.inject({
      method: 'POST',
      url: '/stores',
      headers: ana.headers,
      payload: { name: 'Garimpo da Ana', state: 'RJ', city: 'Niterói' },
    })
  ).json().store.id;
  vestidos = (
    await ctx.app.inject({
      method: 'GET',
      url: '/categories',
      headers: ana.headers,
    })
  )
    .json()
    .categories.find((c: { name: string }) => c.name === 'Vestidos').id;
  gucci = await brandId(ana.headers, 'Gucci');
});

afterEach(async () => {
  await ctx.app.close();
});

describe('POST /pricing/preview', () => {
  it('simula o preço antes do cadastro', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/pricing/preview',
      headers: ana.headers,
      payload: {
        brandId: await brandId(ana.headers, 'Renner'),
        condition: 'good',
        style: 'casual',
        acquisitionPriceCents: 4000,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().pricing).toEqual({
      brandPoints: 10,
      conditionPoints: 20,
      stylePoints: 8,
      score: 38,
      percent: 40,
      suggestedPriceCents: 5600,
      estimatedProfitCents: 1600,
    });
  });

  it('rejeita marca personalizada de outra pessoa e critérios inválidos', async () => {
    const brunaBrand = await createBrand(bruna.headers, 'Da Bruna', 'luxury');

    const response = await ctx.app.inject({
      method: 'POST',
      url: '/pricing/preview',
      headers: ana.headers,
      payload: {
        brandId: brunaBrand,
        condition: 'good',
        style: 'casual',
        acquisitionPriceCents: 4000,
      },
    });
    const invalid = await ctx.app.inject({
      method: 'POST',
      url: '/pricing/preview',
      headers: ana.headers,
      payload: {
        brandId: gucci,
        condition: 'usado',
        style: 'casual',
        acquisitionPriceCents: 10.5,
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details[0].field).toBe('brandId');
    expect(invalid.statusCode).toBe(400);
    expect(
      invalid.json().error.details.map((d: { field: string }) => d.field),
    ).toEqual(['condition', 'acquisitionPriceCents']);
  });

  it('exige login', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/pricing/preview',
      payload: {},
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('preço no cadastro e na edição', () => {
  it('só cadastrar calcula a sugestão, mas não define o preço final', async () => {
    const piece = await createPiece();

    expect(ctx.pieces.rows.get(piece.id)).toMatchObject({
      suggestedPriceCents: 24000,
      finalPriceCents: null,
    });
  });

  it('editar uma peça sem preço não define o preço final', async () => {
    const piece = await createPiece();

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: pieceUrl(piece.id),
      headers: ana.headers,
      payload: { condition: 'fair' },
    });

    expect(response.json().piece).toMatchObject({
      suggestedPriceCents: 20000,
      finalPriceCents: null,
    });
  });

  it('aceita preço final diferente já no cadastro', async () => {
    const piece = await createPiece({ finalPriceCents: 19990 });

    expect(ctx.pieces.rows.get(piece.id)).toMatchObject({
      suggestedPriceCents: 24000,
      finalPriceCents: 19990,
    });
  });

  it('rejeita preço de aquisição acima de R$ 5 milhões', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/stores/${anaStore}/pieces`,
      headers: ana.headers,
      payload: {
        name: 'Bolsa',
        categoryId: vestidos,
        brandId: gucci,
        condition: 'excellent',
        style: 'vintage',
        acquisitionPriceCents: 500_000_001,
        acquisitionDate: '2026-07-01',
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details[0].field).toBe(
      'acquisitionPriceCents',
    );
  });

  it.each([
    ['conservação', { condition: 'fair' }, 20000],
    ['estilo', { style: 'casual' }, 20000],
    ['preço de aquisição', { acquisitionPriceCents: 5000 }, 12000],
  ])(
    'recalcula a sugestão ao editar %s, sem mexer no preço final',
    async (_case, changes, suggested) => {
      const piece = await createPiece({ finalPriceCents: 22000 });

      const response = await ctx.app.inject({
        method: 'PATCH',
        url: pieceUrl(piece.id),
        headers: ana.headers,
        payload: changes,
      });

      expect(response.json().piece).toMatchObject({
        suggestedPriceCents: suggested,
        finalPriceCents: 22000,
      });
    },
  );

  it('recalcula a sugestão ao trocar a marca', async () => {
    const piece = await createPiece();

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: pieceUrl(piece.id),
      headers: ana.headers,
      payload: { brandId: await brandId(ana.headers, 'Zara') },
    });

    // Zara (20) + excelente (30) + vintage (20) = 70 → +100%.
    expect(response.json().piece.suggestedPriceCents).toBe(20000);
  });

  it('não recalcula ao editar campos que não entram no cálculo', async () => {
    const piece = await createPiece();
    ctx.pieces.rows.set(piece.id, {
      ...ctx.pieces.rows.get(piece.id)!,
      suggestedPriceCents: 1,
    });

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: pieceUrl(piece.id),
      headers: ana.headers,
      payload: { name: 'Vestido longo', size: 'G' },
    });

    expect(response.json().piece.suggestedPriceCents).toBe(1);
  });
});

describe('GET /stores/:storeId/pieces/:pieceId/pricing', () => {
  it('detalha o cálculo e o lucro com o preço final', async () => {
    const piece = await createPiece({ finalPriceCents: 20000 });

    const response = await ctx.app.inject({
      method: 'GET',
      url: pieceUrl(piece.id, '/pricing'),
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().pricing).toEqual({
      brandPoints: 40,
      conditionPoints: 30,
      stylePoints: 20,
      score: 90,
      percent: 140,
      suggestedPriceCents: 24000,
      estimatedProfitCents: 14000,
      acquisitionPriceCents: 10000,
      finalPriceCents: 20000,
      finalProfitCents: 10000,
      finalPercent: 100,
    });
  });

  it('sem preço final, mostra a sugestão e deixa o lucro final vazio', async () => {
    const piece = await createPiece();

    const response = await ctx.app.inject({
      method: 'GET',
      url: pieceUrl(piece.id, '/pricing'),
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().pricing).toMatchObject({
      suggestedPriceCents: 24000,
      finalPriceCents: null,
      finalProfitCents: null,
      finalPercent: null,
    });
  });

  it('sem custo de aquisição, não calcula a valorização final', async () => {
    const piece = await createPiece({
      acquisitionPriceCents: 0,
      finalPriceCents: 3000,
    });

    const response = await ctx.app.inject({
      method: 'GET',
      url: pieceUrl(piece.id, '/pricing'),
      headers: ana.headers,
    });

    expect(response.json().pricing).toMatchObject({
      suggestedPriceCents: 0,
      finalProfitCents: 3000,
      finalPercent: null,
    });
  });
});

describe('PUT /stores/:storeId/pieces/:pieceId/price', () => {
  it('grava o preço final escolhido e mantém a sugestão', async () => {
    const piece = await createPiece();

    const response = await ctx.app.inject({
      method: 'PUT',
      url: pieceUrl(piece.id, '/price'),
      headers: ana.headers,
      payload: { finalPriceCents: 21990 },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().piece).toMatchObject({
      suggestedPriceCents: 24000,
      finalPriceCents: 21990,
      pricing: { finalProfitCents: 11990, finalPercent: 120 },
    });
    expect(ctx.pieces.rows.get(piece.id)?.finalPriceCents).toBe(21990);
  });

  it.each([
    ['zero', 0],
    ['negativo', -100],
    ['em reais', 219.9],
    ['acima do limite', 1_000_000_001],
    ['em texto', '21990'],
  ])('rejeita preço final %s', async (_case, finalPriceCents) => {
    const piece = await createPiece({ finalPriceCents: 24000 });

    const response = await ctx.app.inject({
      method: 'PUT',
      url: pieceUrl(piece.id, '/price'),
      headers: ana.headers,
      payload: { finalPriceCents },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details[0].field).toBe('finalPriceCents');
    expect(ctx.pieces.rows.get(piece.id)?.finalPriceCents).toBe(24000);
  });

  it('não altera nem mostra o preço de peça de outra pessoa', async () => {
    const piece = await createPiece({ finalPriceCents: 24000 });

    const put = await ctx.app.inject({
      method: 'PUT',
      url: pieceUrl(piece.id, '/price'),
      headers: bruna.headers,
      payload: { finalPriceCents: 1 },
    });
    const get = await ctx.app.inject({
      method: 'GET',
      url: pieceUrl(piece.id, '/pricing'),
      headers: bruna.headers,
    });

    expect(put.statusCode).toBe(404);
    expect(get.statusCode).toBe(404);
    expect(ctx.pieces.rows.get(piece.id)?.finalPriceCents).toBe(24000);
  });
});

describe('mudança na classificação da marca', () => {
  it('recalcula a sugestão das peças não vendidas e preserva o preço final', async () => {
    const custom = await createBrand(ana.headers, 'Ateliê da Ana', 'popular');
    // Popular (10) + excelente (30) + vintage (20) = 60 → +100%.
    const open = await createPiece({ brandId: custom, finalPriceCents: 15000 });
    const sold = await createPiece({ brandId: custom, status: 'sold' });
    const other = await createPiece();

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/brands/${custom}`,
      headers: ana.headers,
      payload: { tier: 'premium' },
    });

    expect(response.statusCode).toBe(200);
    // Premium (30) + 30 + 20 = 80 → +140%.
    expect(ctx.pieces.rows.get(open.id)).toMatchObject({
      suggestedPriceCents: 24000,
      finalPriceCents: 15000,
    });
    expect(ctx.pieces.rows.get(sold.id)?.suggestedPriceCents).toBe(20000);
    expect(ctx.pieces.rows.get(other.id)?.suggestedPriceCents).toBe(24000);
  });

  it('não recalcula quando a classificação não muda', async () => {
    const custom = await createBrand(ana.headers, 'Ateliê da Ana', 'popular');
    const piece = await createPiece({ brandId: custom });
    ctx.pieces.rows.set(piece.id, {
      ...ctx.pieces.rows.get(piece.id)!,
      suggestedPriceCents: 1,
    });

    await ctx.app.inject({
      method: 'PATCH',
      url: `/brands/${custom}`,
      headers: ana.headers,
      payload: { tier: 'popular', country: 'Portugal' },
    });

    expect(ctx.pieces.rows.get(piece.id)?.suggestedPriceCents).toBe(1);
  });
});
