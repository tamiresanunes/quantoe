import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import { createLocalAuth } from '../src/dev/local-auth-provider.js';
import { createPrismaClient, type PrismaClient } from '../src/lib/prisma.js';

/**
 * Jornadas principais do app de ponta a ponta (#30): a API completa, com o
 * PostgreSQL real e o login local, na ordem em que uma lojista usa o app.
 * Só roda com TEST_DATABASE_URL; os dados criados são removidos ao final.
 */
const databaseUrl = process.env.TEST_DATABASE_URL;
const TODAY = '2026-12-20';
const PASSWORD = 'senha-forte-123';

type Headers = { authorization: string };

describe.skipIf(!databaseUrl)('Jornadas principais (ponta a ponta)', () => {
  let prisma: PrismaClient;
  let app: FastifyInstance;
  let authDir: string;
  const run = Date.now().toString(36);
  const anaEmail = `ana.e2e.${run}@example.com`;
  const brunaEmail = `bruna.e2e.${run}@example.com`;
  const userIds: string[] = [];

  let ana: Headers;
  let bruna: Headers;
  let anaRefresh: string;
  let lojaCentro: string;
  let lojaFeira: string;
  let brunaStore: string;
  let saias: string;
  let jaquetas: string;
  let gucci: string;
  let ateliê: string;
  let saia: { id: string; code: string };
  let jaqueta: { id: string; code: string };

  async function call(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    headers?: Headers,
    payload?: Record<string, unknown>,
  ) {
    return app.inject({
      method,
      url,
      ...(headers ? { headers } : {}),
      ...(payload ? { payload } : {}),
    });
  }

  async function register(name: string, email: string) {
    const response = await call('POST', '/auth/register', undefined, {
      name,
      email,
      password: PASSWORD,
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    userIds.push(body.user.id);
    return body as {
      user: { id: string };
      session: { accessToken: string; refreshToken: string };
    };
  }

  const bearer = (token: string): Headers => ({
    authorization: `Bearer ${token}`,
  });

  beforeAll(async () => {
    authDir = mkdtempSync(join(tmpdir(), 'quantoe-e2e-'));
    prisma = createPrismaClient(databaseUrl as string);
    app = await buildApp({
      prisma,
      auth: createLocalAuth({
        file: join(authDir, 'auth.json'),
        tokenTtlSeconds: 3600,
        refreshReuseSeconds: 0,
      }),
      today: () => TODAY,
    });
  });

  afterAll(async () => {
    await app?.close();
    if (prisma) {
      // Lojas primeiro: as peças restringem a exclusão de categorias e marcas.
      await prisma.store.deleteMany({ where: { ownerId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.$disconnect();
    }
    if (authDir) rmSync(authDir, { recursive: true, force: true });
  });

  it('cadastro, login e sessão', async () => {
    const created = await register('Ana E2E', anaEmail);
    ana = bearer(created.session.accessToken);

    const me = await call('GET', '/me', ana);
    expect(me.statusCode).toBe(200);
    expect(me.json().user).toMatchObject({ name: 'Ana E2E', email: anaEmail });

    const duplicate = await call('POST', '/auth/register', undefined, {
      name: 'Outra',
      email: anaEmail.toUpperCase(),
      password: PASSWORD,
    });
    expect(duplicate.statusCode).toBe(409);

    const wrong = await call('POST', '/auth/login', undefined, {
      email: anaEmail,
      password: 'senha-errada-000',
    });
    expect(wrong.statusCode).toBe(401);

    const login = await call('POST', '/auth/login', undefined, {
      email: anaEmail,
      password: PASSWORD,
    });
    expect(login.statusCode).toBe(200);
    ana = bearer(login.json().session.accessToken);
    anaRefresh = login.json().session.refreshToken;

    const refreshed = await call('POST', '/auth/refresh', undefined, {
      refreshToken: anaRefresh,
    });
    expect(refreshed.statusCode).toBe(200);
    ana = bearer(refreshed.json().session.accessToken);
    // O refresh token usado não vale de novo.
    const reused = await call('POST', '/auth/refresh', undefined, {
      refreshToken: anaRefresh,
    });
    expect(reused.statusCode).toBe(401);

    const profile = await call('PATCH', '/me', ana, { name: 'Ana Lojista' });
    expect(profile.json().user.name).toBe('Ana Lojista');

    expect((await call('GET', '/me')).statusCode).toBe(401);
  });

  it('criação e alternância entre lojas', async () => {
    expect((await call('GET', '/stores', ana)).json().stores).toEqual([]);

    const centro = await call('POST', '/stores', ana, {
      name: 'Brechó Centro',
      city: 'Alegrete',
      state: 'RS',
    });
    expect(centro.statusCode).toBe(201);
    lojaCentro = centro.json().store.id;

    const feira = await call('POST', '/stores', ana, {
      name: 'Bazar da Feira',
      city: 'Uruguaiana',
      state: 'RS',
    });
    lojaFeira = feira.json().store.id;

    const invalid = await call('POST', '/stores', ana, {
      name: ' ',
      city: 'Alegrete',
      state: 'XX',
    });
    expect(invalid.statusCode).toBe(400);

    const renamed = await call('PATCH', `/stores/${lojaFeira}`, ana, {
      name: 'Bazar da Feira Livre',
    });
    expect(renamed.json().store.name).toBe('Bazar da Feira Livre');

    const names = (await call('GET', '/stores', ana))
      .json()
      .stores.map((store: { name: string }) => store.name);
    expect(names).toEqual(
      expect.arrayContaining(['Brechó Centro', 'Bazar da Feira Livre']),
    );
  });

  it('categorias, marcas e cadastro de peças', async () => {
    const categories = (await call('GET', '/categories', ana)).json()
      .categories as { id: string; name: string }[];
    saias = categories.find((category) => category.name === 'Saias')!.id;

    const created = await call('POST', '/categories', ana, {
      name: 'Jaquetas',
    });
    expect(created.statusCode).toBe(201);
    jaquetas = created.json().category.id;
    expect(
      (await call('POST', '/categories', ana, { name: 'jaquetas' })).statusCode,
    ).toBe(409);

    gucci = (await call('GET', '/brands?search=Gucci', ana)).json().brands[0]
      .id;
    const brand = await call('POST', '/brands', ana, {
      name: 'Ateliê Local',
      country: 'Brasil',
      minValueCents: 0,
      maxValueCents: 8000,
    });
    expect(brand.statusCode).toBe(201);
    ateliê = brand.json().brand.id;

    const first = await call('POST', `/stores/${lojaCentro}/pieces`, ana, {
      name: 'Jaqueta de couro',
      categoryId: jaquetas,
      brandId: gucci,
      condition: 'excellent',
      style: 'vintage',
      acquisitionPriceCents: 12000,
      acquisitionDate: '2026-12-01',
      acquisitionPlace: 'Feira',
      size: 'M',
      quantity: 1,
    });
    expect(first.statusCode).toBe(201);
    jaqueta = first.json().piece;
    expect(jaqueta.code).toBe('QE-0001');

    const second = await call('POST', `/stores/${lojaCentro}/pieces`, ana, {
      name: 'Saia plissada',
      categoryId: saias,
      brandId: ateliê,
      condition: 'good',
      style: 'casual',
      acquisitionPriceCents: 3000,
      acquisitionDate: '2026-09-01',
      size: 'P',
      quantity: 3,
    });
    expect(second.statusCode).toBe(201);
    saia = second.json().piece;
    expect(saia.code).toBe('QE-0002');

    const missing = await call('POST', `/stores/${lojaCentro}/pieces`, ana, {
      name: 'Sem categoria',
    });
    expect(missing.statusCode).toBe(400);

    // Categoria em uso não pode ser excluída.
    expect(
      (await call('DELETE', `/categories/${jaquetas}`, ana)).statusCode,
    ).toBe(409);
  });

  it('precificação sugerida e preço manual', async () => {
    const preview = await call('POST', '/pricing/preview', ana, {
      brandId: gucci,
      condition: 'excellent',
      style: 'vintage',
      acquisitionPriceCents: 12000,
    });
    expect(preview.statusCode).toBe(200);
    const { suggestedPriceCents } = preview.json().pricing;
    expect(suggestedPriceCents).toBeGreaterThan(12000);

    const pricing = await call(
      'GET',
      `/stores/${lojaCentro}/pieces/${jaqueta.id}/pricing`,
      ana,
    );
    expect(pricing.statusCode).toBe(200);
    expect(pricing.json().pricing.suggestedPriceCents).toBe(
      suggestedPriceCents,
    );

    const manual = await call(
      'PUT',
      `/stores/${lojaCentro}/pieces/${jaqueta.id}/price`,
      ana,
      { finalPriceCents: 29990 },
    );
    expect(manual.statusCode).toBe(200);
    expect(manual.json().piece.finalPriceCents).toBe(29990);

    const saiaPrice = await call(
      'PUT',
      `/stores/${lojaCentro}/pieces/${saia.id}/price`,
      ana,
      { finalPriceCents: 6000 },
    );
    expect(saiaPrice.statusCode).toBe(200);

    const tooLow = await call(
      'PUT',
      `/stores/${lojaCentro}/pieces/${jaqueta.id}/price`,
      ana,
      { finalPriceCents: 0 },
    );
    expect(tooLow.statusCode).toBe(400);
  });

  it('edição, status, movimentações e filtros', async () => {
    const edited = await call(
      'PATCH',
      `/stores/${lojaCentro}/pieces/${saia.id}`,
      ana,
      { name: 'Saia plissada midi', size: 'M' },
    );
    expect(edited.statusCode).toBe(200);
    expect(edited.json().piece).toMatchObject({
      name: 'Saia plissada midi',
      size: 'M',
    });

    const reserved = await call(
      'PUT',
      `/stores/${lojaCentro}/pieces/${jaqueta.id}/status`,
      ana,
      { status: 'reserved' },
    );
    expect(reserved.json().piece.status).toBe('reserved');

    const sale = await call(
      'POST',
      `/stores/${lojaCentro}/pieces/${saia.id}/movements`,
      ana,
      { direction: 'out', quantity: 1, reason: 'sale' },
    );
    expect(sale.statusCode).toBe(201);
    const tooMany = await call(
      'POST',
      `/stores/${lojaCentro}/pieces/${saia.id}/movements`,
      ana,
      { direction: 'out', quantity: 99, reason: 'sale' },
    );
    expect(tooMany.statusCode).toBe(400);
    expect(tooMany.json().error.details[0].field).toBe('quantity');

    const list = async (query: string) =>
      (await call('GET', `/stores/${lojaCentro}/pieces?${query}`, ana))
        .json()
        .pieces.map((piece: { code: string }) => piece.code);

    expect(await list('search=PLISSADA')).toEqual(['QE-0002']);
    expect(await list('search=gucci')).toEqual(['QE-0001']);
    expect(await list('search=qe-0001')).toEqual(['QE-0001']);
    expect(await list(`categoryId=${saias}`)).toEqual(['QE-0002']);
    expect(await list('status=reserved')).toEqual(['QE-0001']);
    expect(await list('minPriceCents=10000&maxPriceCents=30000')).toEqual([
      'QE-0001',
    ]);
    expect(await list(`brandId=${ateliê}&condition=good`)).toEqual(['QE-0002']);
    expect(await list('sort=price_asc')).toEqual(['QE-0002', 'QE-0001']);
    expect(await list('sort=price_desc')).toEqual(['QE-0001', 'QE-0002']);
    expect(await list('search=inexistente')).toEqual([]);
    expect(
      (await call('GET', `/stores/${lojaCentro}/pieces?sort=x`, ana))
        .statusCode,
    ).toBe(400);
  });

  it('alertas, preferências e indicadores com os dados salvos', async () => {
    const alerts = (
      await call('GET', `/stores/${lojaCentro}/alerts`, ana)
    ).json().alerts;
    // Saia comprada em 01/09: 110 dias, acima do limite padrão.
    expect(
      alerts.idlePieces.map(
        (item: { piece: { code: string } }) => item.piece.code,
      ),
    ).toEqual(['QE-0002']);
    expect(alerts.idlePieces[0].daysInStock).toBe(110);
    // Jaquetas: 1 unidade, abaixo do mínimo padrão.
    expect(
      alerts.lowCategories.some(
        (item: { categoryId: string }) => item.categoryId === jaquetas,
      ),
    ).toBe(true);

    const preferences = await call(
      'PATCH',
      `/stores/${lojaCentro}/preferences`,
      ana,
      {
        idleDays: 200,
        categoryMinimums: [{ categoryId: jaquetas, minimum: 1 }],
      },
    );
    expect(preferences.statusCode).toBe(200);
    const after = (
      await call('GET', `/stores/${lojaCentro}/alerts`, ana)
    ).json().alerts;
    expect(after.idlePieces).toEqual([]);
    expect(
      after.lowCategories.some(
        (item: { categoryId: string }) => item.categoryId === jaquetas,
      ),
    ).toBe(false);

    const indicators = (
      await call('GET', `/stores/${lojaCentro}/indicators`, ana)
    ).json().indicators;
    // Jaqueta 1 × R$ 299,90 + saia 2 × R$ 60,00 (uma foi vendida).
    expect(indicators).toMatchObject({
      totalPieces: 3,
      listingCount: 2,
      investedCents: 12000 + 2 * 3000,
      potentialSaleCents: 29990 + 2 * 6000,
      potentialProfitCents: 29990 + 2 * 6000 - (12000 + 2 * 3000),
    });

    // A outra loja da mesma lojista continua vazia.
    const feira = (
      await call('GET', `/stores/${lojaFeira}/indicators`, ana)
    ).json().indicators;
    expect(feira.totalPieces).toBe(0);
    expect(
      (await call('GET', `/stores/${lojaFeira}/pieces`, ana)).json().pieces,
    ).toEqual([]);
  });

  it('isolamento entre usuárias e lojas', async () => {
    const created = await register('Bruna E2E', brunaEmail);
    bruna = bearer(created.session.accessToken);
    brunaStore = (
      await call('POST', '/stores', bruna, {
        name: 'Loja da Bruna',
        city: 'Bagé',
        state: 'RS',
      })
    ).json().store.id;

    expect((await call('GET', '/stores', bruna)).json().stores).toHaveLength(1);
    for (const [method, url] of [
      ['GET', `/stores/${lojaCentro}`],
      ['GET', `/stores/${lojaCentro}/pieces`],
      ['GET', `/stores/${lojaCentro}/pieces/${saia.id}`],
      ['GET', `/stores/${lojaCentro}/alerts`],
      ['GET', `/stores/${lojaCentro}/indicators`],
      ['GET', `/stores/${lojaCentro}/preferences`],
      ['GET', `/categories/${jaquetas}`],
      ['GET', `/brands/${ateliê}`],
      ['DELETE', `/stores/${lojaCentro}`],
    ] as const) {
      const response = await call(method, url, bruna);
      expect(response.statusCode, `${method} ${url}`).toBe(404);
    }

    const names = (await call('GET', '/categories', bruna))
      .json()
      .categories.map((category: { name: string }) => category.name);
    expect(names).not.toContain('Jaquetas');

    const stolen = await call('POST', `/stores/${brunaStore}/pieces`, bruna, {
      name: 'Peça com categoria alheia',
      categoryId: jaquetas,
      brandId: ateliê,
      condition: 'good',
      style: 'casual',
      acquisitionPriceCents: 1000,
      acquisitionDate: TODAY,
    });
    expect(stolen.statusCode).toBe(400);

    const ownPiece = await call('POST', `/stores/${brunaStore}/pieces`, bruna, {
      name: 'Vestido da Bruna',
      categoryId: (await call('GET', '/categories', bruna))
        .json()
        .categories.find((c: { name: string }) => c.name === 'Vestidos').id,
      brandId: gucci,
      condition: 'good',
      style: 'casual',
      acquisitionPriceCents: 1000,
      acquisitionDate: TODAY,
    });
    expect(ownPiece.statusCode).toBe(201);
    // Cada usuária tem a sua sequência de códigos.
    expect(ownPiece.json().piece.code).toBe('QE-0001');

    // Nada da Bruna aparece para a Ana.
    expect(
      (await call('GET', `/stores/${brunaStore}/pieces`, ana)).statusCode,
    ).toBe(404);
    expect(
      (await call('GET', `/stores/${lojaCentro}/pieces`, ana)).json().pieces,
    ).toHaveLength(2);
  });

  it('logout encerra a sessão', async () => {
    const login = await call('POST', '/auth/login', undefined, {
      email: brunaEmail,
      password: PASSWORD,
    });
    const headers = bearer(login.json().session.accessToken);
    const logout = await call('POST', '/auth/logout', headers);
    expect([200, 204]).toContain(logout.statusCode);
    expect((await call('GET', '/me', headers)).statusCode).toBe(401);
  });
});
