import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { civilDateToDate } from '../src/lib/civil-date.js';
import {
  calculateIndicators,
  type InventoryIndicators,
} from '../src/modules/indicators/indicators.js';
import type { PieceRecord } from '../src/modules/pieces/pieces.repository.js';
import {
  buildTestApp,
  registerUser,
  type TestContext,
} from './support/fakes.js';

let sequence = 0;

function piece(overrides: Partial<PieceRecord> = {}): PieceRecord {
  sequence += 1;
  return {
    id: `piece-${sequence}`,
    storeId: 'store',
    categoryId: 'vestidos',
    brandId: 'brand',
    code: `QE-${String(sequence).padStart(4, '0')}`,
    name: `Peça ${sequence}`,
    size: null,
    photoUrl: null,
    condition: 'good',
    style: 'casual',
    acquisitionPriceCents: 1000,
    acquisitionPlace: null,
    acquisitionDate: civilDateToDate('2026-12-01'),
    collection: null,
    notes: null,
    quantity: 1,
    status: 'available',
    suggestedPriceCents: 1400,
    finalPriceCents: 1400,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

const categories = [
  { id: 'vestidos', name: 'Vestidos' },
  { id: 'jaquetas', name: 'Jaquetas' },
  { id: 'saias', name: 'Saias' },
];

/** Os totais precisam bater com a soma das categorias. */
function expectConsistent(result: InventoryIndicators) {
  const sum = (key: keyof (typeof result.byCategory)[number]) =>
    result.byCategory.reduce((total, item) => total + Number(item[key]), 0);
  expect(sum('quantity')).toBe(result.totalPieces);
  expect(sum('listingCount')).toBe(result.listingCount);
  expect(sum('investedCents')).toBe(result.investedCents);
  expect(sum('potentialSaleCents')).toBe(result.potentialSaleCents);
  expect(sum('potentialProfitCents')).toBe(result.potentialProfitCents);
  expect(result.pricedPieces + result.unpricedPieces).toBe(result.totalPieces);
  expect(
    result.byStatus.available +
      result.byStatus.reserved +
      result.byStatus.clearance,
  ).toBe(result.totalPieces);
}

describe('calculateIndicators (RF11)', () => {
  it('estoque vazio dá tudo zero', () => {
    const result = calculateIndicators([], categories);

    expect(result).toEqual({
      totalPieces: 0,
      listingCount: 0,
      investedCents: 0,
      potentialSaleCents: 0,
      potentialProfitCents: 0,
      pricedPieces: 0,
      unpricedPieces: 0,
      byStatus: { available: 0, reserved: 0, clearance: 0 },
      byCategory: [],
    });
  });

  it('confere com os exemplos do MOCK_DATA, sem a peça vendida', () => {
    const result = calculateIndicators(
      [
        piece({
          categoryId: 'vestidos',
          acquisitionPriceCents: 10000,
          finalPriceCents: 24000,
        }),
        piece({
          categoryId: 'jaquetas',
          acquisitionPriceCents: 4000,
          finalPriceCents: 5000,
          status: 'clearance',
        }),
        piece({
          categoryId: 'vestidos',
          acquisitionPriceCents: 8000,
          finalPriceCents: 15000,
          status: 'sold',
        }),
      ],
      categories,
    );

    expect(result).toMatchObject({
      totalPieces: 2,
      investedCents: 14000,
      potentialSaleCents: 29000,
      potentialProfitCents: 15000,
      byStatus: { available: 1, reserved: 0, clearance: 1 },
    });
    expectConsistent(result);
  });

  it('multiplica valores pela quantidade e agrupa por categoria', () => {
    const result = calculateIndicators(
      [
        piece({
          categoryId: 'saias',
          quantity: 3,
          acquisitionPriceCents: 1500,
          finalPriceCents: 3000,
        }),
        piece({
          categoryId: 'vestidos',
          quantity: 2,
          acquisitionPriceCents: 5000,
          finalPriceCents: 9000,
          status: 'reserved',
        }),
        piece({
          categoryId: 'vestidos',
          quantity: 1,
          acquisitionPriceCents: 2000,
          finalPriceCents: 2500,
        }),
        piece({
          categoryId: 'jaquetas',
          quantity: 1,
          acquisitionPriceCents: 7000,
          finalPriceCents: 6000,
        }),
      ],
      categories,
    );

    expect(result).toMatchObject({
      totalPieces: 7,
      listingCount: 4,
      investedCents: 3 * 1500 + 2 * 5000 + 2000 + 7000,
      potentialSaleCents: 3 * 3000 + 2 * 9000 + 2500 + 6000,
      // A jaqueta vendida abaixo do custo reduz o lucro.
      potentialProfitCents: 3 * 1500 + 2 * 4000 + 500 - 1000,
    });
    expect(
      result.byCategory.map((item) => [
        item.name,
        item.quantity,
        item.potentialSaleCents,
      ]),
    ).toEqual([
      ['Saias', 3, 9000],
      ['Vestidos', 3, 20500],
      ['Jaquetas', 1, 6000],
    ]);
    expectConsistent(result);
  });

  it('ignora vendidas e peças sem saldo', () => {
    const result = calculateIndicators(
      [
        piece({ status: 'sold', quantity: 4 }),
        piece({ quantity: 0 }),
        piece({ status: 'reserved', quantity: 0 }),
      ],
      categories,
    );

    expect(result.totalPieces).toBe(0);
    expect(result.byCategory).toEqual([]);
  });

  it('peça sem preço final entra no investido, mas não na venda nem no lucro', () => {
    const result = calculateIndicators(
      [
        piece({
          quantity: 2,
          acquisitionPriceCents: 1000,
          finalPriceCents: 1500,
        }),
        piece({
          quantity: 3,
          acquisitionPriceCents: 700,
          finalPriceCents: null,
        }),
      ],
      categories,
    );

    expect(result).toMatchObject({
      totalPieces: 5,
      investedCents: 2 * 1000 + 3 * 700,
      potentialSaleCents: 3000,
      potentialProfitCents: 1000,
      pricedPieces: 2,
      unpricedPieces: 3,
    });
    expectConsistent(result);
  });

  it('agrupa em "Sem categoria" a peça cuja categoria não está na lista', () => {
    const result = calculateIndicators(
      [piece({ categoryId: 'apagada' })],
      categories,
    );

    expect(result.byCategory).toMatchObject([
      { categoryId: 'uncategorized', name: 'Sem categoria', quantity: 1 },
    ]);
  });

  it('empate na quantidade ordena pelo nome', () => {
    const result = calculateIndicators(
      [piece({ categoryId: 'vestidos' }), piece({ categoryId: 'jaquetas' })],
      categories,
    );

    expect(result.byCategory.map((item) => item.name)).toEqual([
      'Jaquetas',
      'Vestidos',
    ]);
  });

  it('soma valores grandes em centavos sem perder precisão', () => {
    const result = calculateIndicators(
      [
        piece({
          quantity: 999_999,
          acquisitionPriceCents: 500_000_000,
          finalPriceCents: 1_000_000_000,
        }),
        piece({ quantity: 1, acquisitionPriceCents: 1, finalPriceCents: 3 }),
      ],
      categories,
    );

    expect(result.investedCents).toBe(499_999_500_000_001);
    expect(result.potentialSaleCents).toBe(999_999_000_000_003);
    expect(result.potentialProfitCents).toBe(499_999_500_000_002);
  });
});

describe('GET /stores/:storeId/indicators', () => {
  type User = Awaited<ReturnType<typeof registerUser>>;
  let ctx: TestContext;
  let ana: User;
  let bruna: User;
  let anaStore: string;
  let anaOtherStore: string;
  let category: Record<string, string>;
  let gucci: string;

  async function createStore(headers: User['headers'], name: string) {
    return (
      await ctx.app.inject({
        method: 'POST',
        url: '/stores',
        headers,
        payload: { name, state: 'RJ', city: 'Niterói' },
      })
    ).json().store.id as string;
  }

  async function addPiece(
    storeId: string,
    data: {
      category: string;
      cost: number;
      final: number;
      quantity?: number;
      status?: string;
    },
  ): Promise<string> {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/stores/${storeId}/pieces`,
      headers: ana.headers,
      payload: {
        name: 'Peça',
        categoryId: category[data.category],
        brandId: gucci,
        condition: 'good',
        style: 'casual',
        acquisitionPriceCents: data.cost,
        acquisitionDate: '2026-12-01',
        quantity: data.quantity ?? 1,
        status: data.status ?? 'available',
        finalPriceCents: data.final,
      },
    });
    expect(response.statusCode).toBe(201);
    return response.json().piece.id;
  }

  function getIndicators(storeId: string, headers = ana.headers) {
    return ctx.app.inject({
      method: 'GET',
      url: `/stores/${storeId}/indicators`,
      headers,
    });
  }

  beforeEach(async () => {
    ctx = await buildTestApp();
    ana = await registerUser(ctx.app, {
      name: 'Ana',
      email: 'ana@example.com',
    });
    bruna = await registerUser(ctx.app, {
      name: 'Bruna',
      email: 'bruna@example.com',
    });
    anaStore = await createStore(ana.headers, 'Garimpo da Ana');
    anaOtherStore = await createStore(ana.headers, 'Garimpo Online');
    category = Object.fromEntries(
      (
        await ctx.app.inject({
          method: 'GET',
          url: '/categories',
          headers: ana.headers,
        })
      )
        .json()
        .categories.map((c: { name: string; id: string }) => [c.name, c.id]),
    );
    gucci = (
      await ctx.app.inject({
        method: 'GET',
        url: '/brands?search=Gucci',
        headers: ana.headers,
      })
    ).json().brands[0].id;
  });

  afterEach(async () => {
    await ctx.app.close();
  });

  it('loja nova tem indicadores zerados', async () => {
    const response = await getIndicators(anaStore);

    expect(response.statusCode).toBe(200);
    expect(response.json().indicators).toMatchObject({
      totalPieces: 0,
      investedCents: 0,
      potentialSaleCents: 0,
      potentialProfitCents: 0,
      byCategory: [],
    });
  });

  it('calcula só a loja consultada e sem as peças vendidas', async () => {
    await addPiece(anaStore, {
      category: 'Vestidos',
      cost: 10000,
      final: 24000,
    });
    await addPiece(anaStore, {
      category: 'Saias',
      cost: 2000,
      final: 3500,
      quantity: 2,
      status: 'reserved',
    });
    await addPiece(anaStore, {
      category: 'Vestidos',
      cost: 8000,
      final: 15000,
      status: 'sold',
    });
    await addPiece(anaOtherStore, {
      category: 'Vestidos',
      cost: 99900,
      final: 199900,
    });

    const indicators = (await getIndicators(anaStore)).json().indicators;

    expect(indicators).toMatchObject({
      totalPieces: 3,
      listingCount: 2,
      investedCents: 14000,
      potentialSaleCents: 31000,
      potentialProfitCents: 17000,
      byStatus: { available: 1, reserved: 2, clearance: 0 },
    });
    expect(
      indicators.byCategory.map((item: { name: string; quantity: number }) => [
        item.name,
        item.quantity,
      ]),
    ).toEqual([
      ['Saias', 2],
      ['Vestidos', 1],
    ]);
  });

  it('acompanha vendas e preço final registrados pela API', async () => {
    const saia = await addPiece(anaStore, {
      category: 'Saias',
      cost: 2000,
      final: 3500,
      quantity: 2,
    });

    await ctx.app.inject({
      method: 'POST',
      url: `/stores/${anaStore}/pieces/${saia}/movements`,
      headers: ana.headers,
      payload: { direction: 'out', quantity: 1, reason: 'sale' },
    });
    await ctx.app.inject({
      method: 'PUT',
      url: `/stores/${anaStore}/pieces/${saia}/price`,
      headers: ana.headers,
      payload: { finalPriceCents: 4000 },
    });
    const afterPartial = (await getIndicators(anaStore)).json().indicators;
    await ctx.app.inject({
      method: 'POST',
      url: `/stores/${anaStore}/pieces/${saia}/movements`,
      headers: ana.headers,
      payload: { direction: 'out', quantity: 1, reason: 'sale' },
    });
    const afterSoldOut = (await getIndicators(anaStore)).json().indicators;

    expect(afterPartial).toMatchObject({
      totalPieces: 1,
      investedCents: 2000,
      potentialSaleCents: 4000,
      potentialProfitCents: 2000,
    });
    expect(afterSoldOut.totalPieces).toBe(0);
  });

  it('loja de outra pessoa responde 404', async () => {
    await addPiece(anaStore, {
      category: 'Vestidos',
      cost: 10000,
      final: 24000,
    });

    const response = await getIndicators(anaStore, bruna.headers);

    expect(response.statusCode).toBe(404);
  });

  it('exige login', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/stores/${anaStore}/indicators`,
    });

    expect(response.statusCode).toBe(401);
  });
});
