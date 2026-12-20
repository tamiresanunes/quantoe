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
const category: Record<string, string> = {};
const brand: Record<string, string> = {};
const code: Record<string, string> = {};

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

async function brandId(headers: Headers, name: string): Promise<string> {
  const response = await ctx.app.inject({
    method: 'GET',
    url: `/brands?search=${encodeURIComponent(name)}`,
    headers,
  });
  return response.json().brands[0].id;
}

async function addPiece(
  storeId: string,
  data: {
    name: string;
    category: string;
    brand: string;
    condition: string;
    status: string;
    finalPriceCents: number;
  },
  headers: Headers = ana.headers,
): Promise<void> {
  const response = await ctx.app.inject({
    method: 'POST',
    url: `/stores/${storeId}/pieces`,
    headers,
    payload: {
      name: data.name,
      categoryId: data.category,
      brandId: data.brand,
      condition: data.condition,
      style: 'casual',
      acquisitionPriceCents: 2000,
      acquisitionDate: '2026-07-01',
      status: data.status,
      finalPriceCents: data.finalPriceCents,
    },
  });
  expect(response.statusCode).toBe(201);
  code[data.name] = response.json().piece.code;
}

/** Lista a loja da Ana com a query informada. */
function list(query = '', headers: Headers = ana.headers, storeId = anaStore) {
  return ctx.app.inject({
    method: 'GET',
    url: `/stores/${storeId}/pieces${query ? `?${query}` : ''}`,
    headers,
  });
}

/** Nomes das peças encontradas, em ordem alfabética. */
async function names(query = ''): Promise<string[]> {
  const response = await list(query);
  expect(response.statusCode).toBe(200);
  return response
    .json()
    .pieces.map((piece: { name: string }) => piece.name)
    .sort();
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

  Object.assign(category, await categoryIds(ana.headers));
  for (const name of ['Gucci', "Levi's", 'Zara', 'Renner']) {
    brand[name] = await brandId(ana.headers, name);
  }

  // Criadas nesta ordem: a mais recente é a última.
  await addPiece(anaStore, {
    name: 'Vestido midi floral',
    category: category.Vestidos!,
    brand: brand.Gucci!,
    condition: 'excellent',
    status: 'available',
    finalPriceCents: 24000,
  });
  await addPiece(anaStore, {
    name: 'Calça jeans reta',
    category: category['Calças']!,
    brand: brand["Levi's"]!,
    condition: 'good',
    status: 'reserved',
    finalPriceCents: 8000,
  });
  await addPiece(anaStore, {
    name: 'Casaco de lã',
    category: category.Casacos!,
    brand: brand.Zara!,
    condition: 'very_good',
    status: 'clearance',
    finalPriceCents: 15000,
  });
  await addPiece(anaStore, {
    name: 'Vestido de festa',
    category: category.Vestidos!,
    brand: brand.Zara!,
    condition: 'good',
    status: 'sold',
    finalPriceCents: 5000,
  });
  await addPiece(anaStore, {
    name: 'Saia plissada',
    category: category.Saias!,
    brand: brand.Renner!,
    condition: 'fair',
    status: 'available',
    finalPriceCents: 3000,
  });

  // Mesma categoria e marca, mas em outra loja da Ana e na loja da Bruna.
  await addPiece(anaOtherStore, {
    name: 'Vestido da outra loja',
    category: category.Vestidos!,
    brand: brand.Gucci!,
    condition: 'excellent',
    status: 'available',
    finalPriceCents: 24000,
  });
  await addPiece(
    brunaStore,
    {
      name: 'Vestido da Bruna',
      category: (await categoryIds(bruna.headers)).Vestidos!,
      brand: brand.Gucci!,
      condition: 'excellent',
      status: 'available',
      finalPriceCents: 24000,
    },
    bruna.headers,
  );
});

afterEach(async () => {
  await ctx.app.close();
});

describe('consulta por loja', () => {
  it('sem filtros, traz só as peças da loja, mais recentes primeiro', async () => {
    const response = await list();

    expect(
      response.json().pieces.map((piece: { name: string }) => piece.name),
    ).toEqual([
      'Saia plissada',
      'Vestido de festa',
      'Casaco de lã',
      'Calça jeans reta',
      'Vestido midi floral',
    ]);
  });
});

describe('filtros isolados', () => {
  it('por categoria', async () => {
    expect(await names(`categoryId=${category.Vestidos}`)).toEqual([
      'Vestido de festa',
      'Vestido midi floral',
    ]);
  });

  it('por marca', async () => {
    expect(await names(`brandId=${brand.Zara}`)).toEqual([
      'Casaco de lã',
      'Vestido de festa',
    ]);
  });

  it('por estado de conservação', async () => {
    expect(await names('condition=good')).toEqual([
      'Calça jeans reta',
      'Vestido de festa',
    ]);
  });

  it.each([
    ['available', ['Saia plissada', 'Vestido midi floral']],
    ['reserved', ['Calça jeans reta']],
    ['clearance', ['Casaco de lã']],
    ['sold', ['Vestido de festa']],
  ])('por status %s', async (status, expected) => {
    expect(await names(`status=${status}`)).toEqual(expected);
  });

  it.each([
    [
      'mínimo',
      'minPriceCents=8000',
      ['Calça jeans reta', 'Casaco de lã', 'Vestido midi floral'],
    ],
    [
      'máximo',
      'maxPriceCents=8000',
      ['Calça jeans reta', 'Saia plissada', 'Vestido de festa'],
    ],
    [
      'entre',
      'minPriceCents=5000&maxPriceCents=15000',
      ['Calça jeans reta', 'Casaco de lã', 'Vestido de festa'],
    ],
    ['exato', 'minPriceCents=3000&maxPriceCents=3000', ['Saia plissada']],
    ['sem peças', 'minPriceCents=3001&maxPriceCents=4999', []],
  ])('por preço final: %s', async (_case, query, expected) => {
    expect(await names(query)).toEqual(expected);
  });

  it('o filtro de preço ignora peças sem preço final', async () => {
    const [saia] = [...ctx.pieces.rows.values()].filter(
      (row) => row.name === 'Saia plissada',
    );
    ctx.pieces.rows.set(saia!.id, { ...saia!, finalPriceCents: null });

    expect(await names('maxPriceCents=4000')).toEqual([]);
    expect(await names()).toContain('Saia plissada');
  });
});

describe('vários valores no mesmo filtro', () => {
  it('aceita valores separados por vírgula', async () => {
    expect(await names('status=available,reserved')).toEqual([
      'Calça jeans reta',
      'Saia plissada',
      'Vestido midi floral',
    ]);
  });

  it('aceita o parâmetro repetido', async () => {
    expect(
      await names(`brandId=${brand.Gucci}&brandId=${brand.Renner}`),
    ).toEqual(['Saia plissada', 'Vestido midi floral']);
  });
});

describe('filtros combinados', () => {
  it.each([
    [
      'categoria + status',
      () => `categoryId=${category.Vestidos}&status=available`,
      ['Vestido midi floral'],
    ],
    [
      'categoria + preço',
      () => `categoryId=${category.Vestidos}&maxPriceCents=10000`,
      ['Vestido de festa'],
    ],
    [
      'marca + conservação + status + preço',
      () =>
        `brandId=${brand.Zara}&condition=good&status=sold&minPriceCents=4000&maxPriceCents=6000`,
      ['Vestido de festa'],
    ],
    [
      'todos os critérios',
      () =>
        `search=vestido&categoryId=${category.Vestidos}&brandId=${brand.Gucci}&condition=excellent&status=available&minPriceCents=20000&maxPriceCents=30000`,
      ['Vestido midi floral'],
    ],
    [
      'critérios sem interseção',
      () => `brandId=${brand.Gucci}&status=sold`,
      [],
    ],
  ])('%s', async (_case, query, expected) => {
    expect(await names(query())).toEqual(expected);
  });
});

describe('busca por texto', () => {
  it.each([
    ['nome', 'vestido', ['Vestido de festa', 'Vestido midi floral']],
    ['nome sem acento', 'calca', ['Calça jeans reta']],
    ['nome com acento e maiúsculas', '  CASACO DE LÃ ', ['Casaco de lã']],
    ['marca', 'zara', ['Casaco de lã', 'Vestido de festa']],
    ['categoria', 'saias', ['Saia plissada']],
    ['sem resultado', 'bolsa', []],
  ])('por %s', async (_case, search, expected) => {
    expect(await names(`search=${encodeURIComponent(search)}`)).toEqual(
      expected,
    );
  });

  it('pelo código da peça', async () => {
    const casaco = code['Casaco de lã']!;

    expect(await names(`search=${casaco.toLowerCase()}`)).toEqual([
      'Casaco de lã',
    ]);
  });
});

describe('ordenação', () => {
  it.each([
    [
      'price_asc',
      [
        'Saia plissada',
        'Vestido de festa',
        'Calça jeans reta',
        'Casaco de lã',
        'Vestido midi floral',
      ],
    ],
    [
      'price_desc',
      [
        'Vestido midi floral',
        'Casaco de lã',
        'Calça jeans reta',
        'Vestido de festa',
        'Saia plissada',
      ],
    ],
  ])('%s', async (sort, expected) => {
    const response = await list(`sort=${sort}`);

    expect(
      response.json().pieces.map((piece: { name: string }) => piece.name),
    ).toEqual(expected);
  });

  it('peças sem preço final ficam por último', async () => {
    const [vestido] = [...ctx.pieces.rows.values()].filter(
      (row) => row.name === 'Vestido midi floral',
    );
    ctx.pieces.rows.set(vestido!.id, { ...vestido!, finalPriceCents: null });

    for (const sort of ['price_asc', 'price_desc']) {
      const pieces = (await list(`sort=${sort}`)).json().pieces;
      expect(pieces.at(-1).name).toBe('Vestido midi floral');
    }
  });
});

describe('validação dos filtros', () => {
  it.each([
    ['status desconhecido', 'status=perdida', 'status'],
    ['um dos status desconhecido', 'status=sold,perdida', 'status'],
    ['conservação desconhecida', 'condition=usado', 'condition'],
    ['categoria fora do formato', 'categoryId=abc', 'categoryId'],
    ['marca fora do formato', 'brandId=abc', 'brandId'],
    ['preço com vírgula', 'minPriceCents=10,5', 'minPriceCents'],
    ['preço negativo', 'maxPriceCents=-1', 'maxPriceCents'],
    [
      'mínimo maior que o máximo',
      'minPriceCents=9000&maxPriceCents=100',
      'maxPriceCents',
    ],
    ['ordenação desconhecida', 'sort=name', 'sort'],
    ['busca longa', `search=${'x'.repeat(101)}`, 'search'],
  ])('rejeita %s', async (_case, query, field) => {
    const response = await list(query);

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
  });
});

describe('permissões', () => {
  it('não lista, nem com filtros, a loja de outra pessoa', async () => {
    const response = await list(
      `categoryId=${category.Vestidos}&status=available`,
      bruna.headers,
    );

    expect(response.statusCode).toBe(404);
  });

  it('filtrar pela categoria de outra pessoa não traz peças dela', async () => {
    const brunaVestidos = (await categoryIds(bruna.headers)).Vestidos;

    expect(await names(`categoryId=${brunaVestidos}`)).toEqual([]);
  });

  it('a mesma categoria em outra loja não entra no resultado', async () => {
    const response = await list(
      `categoryId=${category.Vestidos}`,
      ana.headers,
      anaOtherStore,
    );

    expect(
      response.json().pieces.map((piece: { name: string }) => piece.name),
    ).toEqual(['Vestido da outra loja']);
  });

  it('a busca não encontra peças de outras lojas', async () => {
    expect(await names('search=outra loja')).toEqual([]);
    expect(await names('search=bruna')).toEqual([]);
  });
});
