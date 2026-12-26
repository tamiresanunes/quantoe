import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  buildTestApp,
  registerUser,
  type TestContext,
} from './support/fakes.js';

type Headers = { authorization: string };
type User = Awaited<ReturnType<typeof registerUser>>;

const TODAY = '2026-12-19';

let ctx: TestContext;
let ana: User;
let bruna: User;
let anaStore: string;
let anaOtherStore: string;
let gucci: string;
let category: Record<string, string>;

async function createStore(headers: Headers, name: string): Promise<string> {
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/stores',
    headers,
    payload: { name, state: 'RJ', city: 'Niterói' },
  });
  return response.json().store.id;
}

async function categoryIds(headers: Headers): Promise<Record<string, string>> {
  const response = await ctx.app.inject({
    method: 'GET',
    url: '/categories',
    headers,
  });
  return Object.fromEntries(
    response
      .json()
      .categories.map((c: { name: string; id: string }) => [c.name, c.id]),
  );
}

async function addPiece(
  data: {
    category: string;
    acquisitionDate?: string;
    quantity?: number;
    status?: string;
  },
  storeId = anaStore,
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
      acquisitionPriceCents: 1000,
      acquisitionDate: data.acquisitionDate ?? '2026-12-01',
      quantity: data.quantity ?? 1,
      status: data.status ?? 'available',
    },
  });
  expect(response.statusCode).toBe(201);
  return response.json().piece.id;
}

function getAlerts(storeId = anaStore, headers: Headers = ana.headers) {
  return ctx.app.inject({
    method: 'GET',
    url: `/stores/${storeId}/alerts`,
    headers,
  });
}

function patchPreferences(
  payload: unknown,
  storeId = anaStore,
  headers: Headers = ana.headers,
) {
  return ctx.app.inject({
    method: 'PATCH',
    url: `/stores/${storeId}/preferences`,
    headers,
    payload: payload as object,
  });
}

function getPreferences(storeId = anaStore, headers: Headers = ana.headers) {
  return ctx.app.inject({
    method: 'GET',
    url: `/stores/${storeId}/preferences`,
    headers,
  });
}

/** Mínimos todos zerados, para testar uma categoria por vez. */
async function zeroAllMinimums(): Promise<void> {
  await patchPreferences({
    defaultMinimum: 0,
    categoryMinimums: Object.values(category).map((categoryId) => ({
      categoryId,
      minimum: 0,
    })),
  });
}

beforeEach(async () => {
  ctx = await buildTestApp({ today: () => TODAY });
  ana = await registerUser(ctx.app, { name: 'Ana', email: 'ana@example.com' });
  bruna = await registerUser(ctx.app, {
    name: 'Bruna',
    email: 'bruna@example.com',
  });
  anaStore = await createStore(ana.headers, 'Garimpo da Ana');
  anaOtherStore = await createStore(ana.headers, 'Garimpo Online');
  category = await categoryIds(ana.headers);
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

describe('GET /stores/:storeId/preferences', () => {
  it('aplica os valores padrão quando a loja não configurou nada', async () => {
    const response = await getPreferences();

    expect(response.statusCode).toBe(200);
    const preferences = response.json().preferences;
    expect(preferences).toMatchObject({
      idleDays: 60,
      idlePieceAlerts: true,
      lowStockAlerts: true,
      defaultMinimum: 2,
      isDefault: true,
    });
    expect(
      Object.fromEntries(
        preferences.categoryMinimums.map(
          (item: { name: string; minimum: number; source: string }) => [
            item.name,
            [item.minimum, item.source],
          ],
        ),
      ),
    ).toEqual({
      Casacos: [1, 'initial'],
      Vestidos: [2, 'initial'],
      Calças: [3, 'initial'],
      Camisas: [1, 'initial'],
      Acessórios: [2, 'initial'],
      Saias: [2, 'default'],
      Malhas: [2, 'default'],
    });
  });
});

describe('PATCH /stores/:storeId/preferences', () => {
  it('grava o limite de dias e os avisos, mantendo o que não foi enviado', async () => {
    await patchPreferences({ idleDays: 90 });
    const response = await patchPreferences({ lowStockAlerts: false });

    expect(response.statusCode).toBe(200);
    expect(response.json().preferences).toMatchObject({
      idleDays: 90,
      idlePieceAlerts: true,
      lowStockAlerts: false,
      defaultMinimum: 2,
      isDefault: false,
    });
  });

  it('grava o mínimo por categoria e volta ao padrão com null', async () => {
    await patchPreferences({
      defaultMinimum: 4,
      categoryMinimums: [
        { categoryId: category.Saias, minimum: 6 },
        { categoryId: category['Calças'], minimum: 0 },
      ],
    });
    const cleared = await patchPreferences({
      categoryMinimums: [{ categoryId: category['Calças'], minimum: null }],
    });

    const minimums = Object.fromEntries(
      cleared
        .json()
        .preferences.categoryMinimums.map(
          (item: { name: string; minimum: number; source: string }) => [
            item.name,
            [item.minimum, item.source],
          ],
        ),
    );
    expect(minimums.Saias).toEqual([6, 'store']);
    expect(minimums['Calças']).toEqual([3, 'initial']);
    expect(minimums.Malhas).toEqual([4, 'default']);
  });

  it('cada loja tem as próprias preferências', async () => {
    await patchPreferences({
      idleDays: 15,
      categoryMinimums: [{ categoryId: category.Saias, minimum: 9 }],
    });

    const other = (await getPreferences(anaOtherStore)).json().preferences;

    expect(other).toMatchObject({ idleDays: 60, isDefault: true });
    expect(
      other.categoryMinimums.find(
        (item: { name: string }) => item.name === 'Saias',
      ).minimum,
    ).toBe(2);
  });

  it.each([
    ['sem campos', {}, undefined],
    ['limite zero', { idleDays: 0 }, 'idleDays'],
    ['limite acima de 3650', { idleDays: 3651 }, 'idleDays'],
    ['limite fracionado', { idleDays: 1.5 }, 'idleDays'],
    ['aviso que não é booleano', { lowStockAlerts: 'sim' }, 'lowStockAlerts'],
    ['mínimo negativo', { defaultMinimum: -1 }, 'defaultMinimum'],
    ['mínimo acima de 999', { defaultMinimum: 1000 }, 'defaultMinimum'],
    [
      'categoria fora do formato',
      { categoryMinimums: [{ categoryId: 'abc', minimum: 1 }] },
      'categoryMinimums.0.categoryId',
    ],
  ])('rejeita %s', async (_case, payload, field) => {
    const response = await patchPreferences(payload);

    expect(response.statusCode).toBe(400);
    if (field) {
      expect(response.json().error.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ field })]),
      );
    }
    expect(ctx.preferences.settings.size).toBe(0);
  });

  it('rejeita a mesma categoria repetida', async () => {
    const response = await patchPreferences({
      categoryMinimums: [
        { categoryId: category.Saias, minimum: 1 },
        { categoryId: category.Saias, minimum: 2 },
      ],
    });

    expect(response.statusCode).toBe(400);
  });

  it('rejeita categoria de outra pessoa sem gravar nada', async () => {
    const brunaSaias = (await categoryIds(bruna.headers)).Saias;

    const response = await patchPreferences({
      idleDays: 10,
      categoryMinimums: [
        { categoryId: category.Saias, minimum: 1 },
        { categoryId: brunaSaias, minimum: 1 },
      ],
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details).toEqual([
      expect.objectContaining({ field: 'categoryMinimums.1.categoryId' }),
    ]);
    expect(ctx.preferences.settings.size).toBe(0);
  });
});

describe('GET /stores/:storeId/alerts: peças paradas (RF08)', () => {
  it('alerta peças acima do limite pela data de aquisição', async () => {
    await addPiece({ category: 'Vestidos', acquisitionDate: '2026-10-20' });
    const old = await addPiece({
      category: 'Vestidos',
      acquisitionDate: '2026-10-19',
    });

    const alerts = (await getAlerts()).json().alerts;

    expect(alerts.today).toBe(TODAY);
    expect(alerts.idlePieces).toEqual([
      expect.objectContaining({
        piece: expect.objectContaining({ id: old }),
        daysInStock: 61,
        limit: 60,
        suggestClearance: true,
      }),
    ]);
  });

  it('respeita o limite configurado da loja', async () => {
    await addPiece({ category: 'Vestidos', acquisitionDate: '2026-12-01' });
    await patchPreferences({ idleDays: 17 });

    const alerts = (await getAlerts()).json().alerts;

    expect(alerts.idlePieces).toHaveLength(1);
    expect(alerts.idlePieces[0]).toMatchObject({ daysInStock: 18, limit: 17 });
  });

  it('não sugere liquidação para peça já em liquidação nem alerta vendidas', async () => {
    await addPiece({
      category: 'Vestidos',
      acquisitionDate: '2026-01-10',
      status: 'clearance',
    });
    await addPiece({
      category: 'Vestidos',
      acquisitionDate: '2026-01-10',
      status: 'sold',
    });

    const alerts = (await getAlerts()).json().alerts;

    expect(alerts.idlePieces).toHaveLength(1);
    expect(alerts.idlePieces[0]).toMatchObject({
      piece: { status: 'clearance' },
      suggestClearance: false,
    });
  });

  it('desligado, não alerta', async () => {
    await addPiece({ category: 'Vestidos', acquisitionDate: '2026-01-10' });
    await patchPreferences({ idlePieceAlerts: false });

    expect((await getAlerts()).json().alerts.idlePieces).toEqual([]);
  });
});

describe('GET /stores/:storeId/alerts: baixo estoque (RF09)', () => {
  it('conta só as unidades não vendidas da categoria nesta loja', async () => {
    await zeroAllMinimums();
    await patchPreferences({
      categoryMinimums: [{ categoryId: category['Calças'], minimum: 4 }],
    });
    await addPiece({ category: 'Calças', quantity: 2 });
    await addPiece({ category: 'Calças', quantity: 1, status: 'reserved' });
    await addPiece({ category: 'Calças', quantity: 5, status: 'sold' });
    await addPiece({ category: 'Calças', quantity: 9 }, anaOtherStore);

    const alerts = (await getAlerts()).json().alerts;

    expect(alerts.lowCategories).toEqual([
      {
        categoryId: category['Calças'],
        name: 'Calças',
        quantity: 3,
        minimum: 4,
        missing: 1,
      },
    ]);
  });

  it('não alerta quando a quantidade é igual ao mínimo', async () => {
    await zeroAllMinimums();
    await patchPreferences({
      categoryMinimums: [{ categoryId: category['Calças'], minimum: 3 }],
    });
    await addPiece({ category: 'Calças', quantity: 3 });

    expect((await getAlerts()).json().alerts.lowCategories).toEqual([]);
  });

  it('com os padrões, alerta as categorias vazias', async () => {
    const alerts = (await getAlerts()).json().alerts;

    expect(
      alerts.lowCategories.map((item: { name: string; missing: number }) => [
        item.name,
        item.missing,
      ]),
    ).toEqual([
      ['Calças', 3],
      ['Acessórios', 2],
      ['Malhas', 2],
      ['Saias', 2],
      ['Vestidos', 2],
      ['Camisas', 1],
      ['Casacos', 1],
    ]);
  });

  it('a venda que esgota a peça aparece no alerta da categoria e da peça', async () => {
    await zeroAllMinimums();
    await patchPreferences({
      categoryMinimums: [{ categoryId: category.Saias, minimum: 1 }],
    });
    const saia = await addPiece({ category: 'Saias', quantity: 1 });
    await ctx.app.inject({
      method: 'POST',
      url: `/stores/${anaStore}/pieces/${saia}/movements`,
      headers: ana.headers,
      payload: { direction: 'out', quantity: 1, reason: 'damage' },
    });

    const alerts = (await getAlerts()).json().alerts;

    expect(alerts.lowCategories).toMatchObject([
      { name: 'Saias', quantity: 0, minimum: 1 },
    ]);
    expect(alerts.pieceStock).toEqual([
      { pieceId: saia, alert: 'exhausted', quantity: 0, minimum: 1 },
    ]);
    expect(alerts.counts).toEqual({
      idlePieces: 0,
      lowCategories: 1,
      lowPieces: 0,
      exhaustedPieces: 1,
      total: 1,
    });
  });

  it('desligado, não alerta', async () => {
    await patchPreferences({ lowStockAlerts: false });

    const alerts = (await getAlerts()).json().alerts;

    expect(alerts.lowCategories).toEqual([]);
    expect(alerts.pieceStock).toEqual([]);
  });
});

describe('permissões', () => {
  it.each([
    ['GET preferences', () => getPreferences(anaStore, bruna.headers)],
    [
      'PATCH preferences',
      () => patchPreferences({ idleDays: 1 }, anaStore, bruna.headers),
    ],
    ['GET alerts', () => getAlerts(anaStore, bruna.headers)],
  ])('%s em loja de outra pessoa responde 404', async (_case, call) => {
    const response = await call();

    expect(response.statusCode).toBe(404);
    expect(ctx.preferences.settings.size).toBe(0);
  });

  it('exige login', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/stores/${anaStore}/alerts`,
    });

    expect(response.statusCode).toBe(401);
  });
});
