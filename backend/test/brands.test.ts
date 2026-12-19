import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SYSTEM_BRANDS } from '../src/data/system-brands.js';
import { BRAND_TIER_POINTS } from '../src/modules/brands/brand-tiers.js';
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

type Headers = { authorization: string };
type BrandBody = {
  id: string;
  name: string;
  tier: string;
  points: number;
  isSystem: boolean;
};

const artesanal = {
  name: 'Marca Artesanal',
  country: 'Brasil',
  minValueCents: 2000,
  maxValueCents: 15000,
};

function listBrands(headers: Headers, query = '') {
  return ctx.app.inject({ method: 'GET', url: `/brands${query}`, headers });
}

function createBrand(headers: Headers, payload: Record<string, unknown>) {
  return ctx.app.inject({ method: 'POST', url: '/brands', headers, payload });
}

async function brandByName(headers: Headers, name: string): Promise<BrandBody> {
  const { brands } = (await listBrands(headers)).json();
  return brands.find((brand: BrandBody) => brand.name === name);
}

describe('GET /brands', () => {
  it('lista todas as marcas predefinidas da especificação', async () => {
    const { brands } = (await listBrands(ana.headers)).json();
    const total = Object.values(SYSTEM_BRANDS).flat().length;

    expect(brands).toHaveLength(total);
    expect(brands.every((brand: BrandBody) => brand.isSystem)).toBe(true);
  });

  it.each(Object.entries(BRAND_TIER_POINTS))(
    'deriva os pontos da classificação %s (%i)',
    async (tier, points) => {
      const { brands } = (
        await listBrands(ana.headers, `?tier=${tier}`)
      ).json();

      expect(brands.length).toBeGreaterThan(0);
      expect(brands.every((brand: BrandBody) => brand.points === points)).toBe(
        true,
      );
    },
  );

  it('pesquisa sem diferenciar acentos e maiúsculas', async () => {
    const { brands } = (await listBrands(ana.headers, '?search=LOUIS')).json();

    expect(brands.map((brand: BrandBody) => brand.name)).toEqual([
      'Louis Vuitton',
    ]);
  });

  it('mostra marcas personalizadas só para quem as criou', async () => {
    await createBrand(ana.headers, artesanal);

    expect(await brandByName(ana.headers, 'Marca Artesanal')).toMatchObject({
      isSystem: false,
    });
    expect(await brandByName(bruna.headers, 'Marca Artesanal')).toBeUndefined();
  });
});

describe('POST /brands', () => {
  it('cria marca personalizada como Desconhecida / Outra por padrão', async () => {
    const response = await createBrand(ana.headers, artesanal);

    expect(response.statusCode).toBe(201);
    expect(response.json().brand).toMatchObject({
      name: 'Marca Artesanal',
      tier: 'other',
      points: 5,
      isSystem: false,
      country: 'Brasil',
      minValueCents: 2000,
      maxValueCents: 15000,
    });
  });

  it('aceita a classificação escolhida', async () => {
    const response = await createBrand(ana.headers, {
      ...artesanal,
      tier: 'premium',
    });

    expect(response.json().brand).toMatchObject({
      tier: 'premium',
      points: 30,
    });
  });

  it.each(['gucci', 'LOUIS  VUITTON', "levi's"])(
    'rejeita nome igual ao de uma marca do sistema ("%s")',
    async (name) => {
      const response = await createBrand(ana.headers, { ...artesanal, name });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.message).toBe(
        'Esta marca já está cadastrada.',
      );
    },
  );

  it('rejeita marca repetida do mesmo usuário, mas não de outro', async () => {
    await createBrand(ana.headers, artesanal);

    expect((await createBrand(ana.headers, artesanal)).statusCode).toBe(409);
    expect((await createBrand(bruna.headers, artesanal)).statusCode).toBe(201);
  });

  it.each([
    ['sem nome', { ...artesanal, name: ' ' }, 'name'],
    ['nome longo', { ...artesanal, name: 'a'.repeat(51) }, 'name'],
    ['classificação inválida', { ...artesanal, tier: 'ouro' }, 'tier'],
    ['sem país', { ...artesanal, country: '' }, 'country'],
    ['valor negativo', { ...artesanal, minValueCents: -1 }, 'minValueCents'],
    ['valor em reais', { ...artesanal, maxValueCents: 150.5 }, 'maxValueCents'],
    [
      'mínimo maior que o máximo',
      { ...artesanal, minValueCents: 20000, maxValueCents: 100 },
      'maxValueCents',
    ],
  ])('rejeita marca %s', async (_case, payload, field) => {
    const response = await createBrand(ana.headers, payload);

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
  });
});

describe('PATCH e DELETE /brands/:brandId', () => {
  let brandId: string;

  beforeEach(async () => {
    brandId = (await createBrand(ana.headers, artesanal)).json().brand.id;
  });

  it('reclassifica a marca e atualiza os pontos', async () => {
    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/brands/${brandId}`,
      headers: ana.headers,
      payload: { tier: 'intermediate' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().brand).toMatchObject({
      tier: 'intermediate',
      points: 20,
    });
  });

  it('valida a faixa com os valores já salvos', async () => {
    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/brands/${brandId}`,
      headers: ana.headers,
      payload: { minValueCents: 99999 },
    });

    expect(response.statusCode).toBe(400);
  });

  it('marcas do sistema não podem ser alteradas nem excluídas', async () => {
    const gucci = await brandByName(ana.headers, 'Gucci');

    const patch = await ctx.app.inject({
      method: 'PATCH',
      url: `/brands/${gucci.id}`,
      headers: ana.headers,
      payload: { tier: 'popular' },
    });
    const remove = await ctx.app.inject({
      method: 'DELETE',
      url: `/brands/${gucci.id}`,
      headers: ana.headers,
    });

    expect(patch.statusCode).toBe(403);
    expect(remove.statusCode).toBe(403);
    expect(ctx.brands.rows.get(gucci.id)?.tier).toBe('luxury');
  });

  it('exclui marca personalizada sem peças', async () => {
    const response = await ctx.app.inject({
      method: 'DELETE',
      url: `/brands/${brandId}`,
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(204);
    expect(ctx.brands.rows.has(brandId)).toBe(false);
  });

  it('impede excluir marca usada em peças', async () => {
    ctx.brands.pieceCounts.set(brandId, 1);

    const response = await ctx.app.inject({
      method: 'DELETE',
      url: `/brands/${brandId}`,
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(409);
    expect(ctx.brands.rows.has(brandId)).toBe(true);
  });

  it.each([
    ['GET', undefined],
    ['PATCH', { tier: 'luxury' }],
    ['DELETE', undefined],
  ] as const)(
    '%s em marca personalizada de outra pessoa responde 404',
    async (method, payload) => {
      const response = await ctx.app.inject({
        method,
        url: `/brands/${brandId}`,
        headers: bruna.headers,
        ...(payload ? { payload } : {}),
      });

      expect(response.statusCode).toBe(404);
      expect(ctx.brands.rows.get(brandId)?.tier).toBe('other');
    },
  );
});
