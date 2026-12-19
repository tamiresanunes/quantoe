import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_CATEGORIES } from '../src/modules/categories/categories.service.js';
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

function listCategories(headers: Headers) {
  return ctx.app.inject({ method: 'GET', url: '/categories', headers });
}

function createCategory(headers: Headers, payload: Record<string, unknown>) {
  return ctx.app.inject({
    method: 'POST',
    url: '/categories',
    headers,
    payload,
  });
}

async function categoryId(headers: Headers, name: string): Promise<string> {
  const { categories } = (await listCategories(headers)).json();
  return categories.find((c: { name: string }) => c.name === name).id;
}

describe('categorias padrão', () => {
  it('todo usuário novo começa com as categorias do app', async () => {
    const response = await listCategories(ana.headers);

    expect(response.statusCode).toBe(200);
    expect(
      response.json().categories.map((c: { name: string }) => c.name),
    ).toEqual([...DEFAULT_CATEGORIES]);
  });

  it('cada usuário tem as próprias categorias', async () => {
    const anaIds = (await listCategories(ana.headers))
      .json()
      .categories.map((c: { id: string }) => c.id);
    const brunaIds = (await listCategories(bruna.headers))
      .json()
      .categories.map((c: { id: string }) => c.id);

    expect(anaIds.some((id: string) => brunaIds.includes(id))).toBe(false);
  });
});

describe('POST /categories', () => {
  it('cria a categoria com ícone, cor e descrição', async () => {
    const response = await createCategory(ana.headers, {
      name: '  Bolsas   de couro ',
      icon: 'bag',
      color: '#B5562F',
      description: ' Bolsas grandes ',
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().category).toMatchObject({
      name: 'Bolsas de couro',
      icon: 'bag',
      color: '#B5562F',
      description: 'Bolsas grandes',
    });
  });

  it.each(['vestidos', 'VESTIDOS', ' Vestidos ', 'Calcas', 'acessorios'])(
    'rejeita nome repetido do mesmo usuário ("%s")',
    async (name) => {
      const response = await createCategory(ana.headers, { name });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.message).toBe(
        'Você já cadastrou uma categoria com esse nome.',
      );
    },
  );

  it('permite o mesmo nome para usuários diferentes', async () => {
    await createCategory(ana.headers, { name: 'Bolsas' });

    const response = await createCategory(bruna.headers, { name: 'Bolsas' });

    expect(response.statusCode).toBe(201);
  });

  it.each([
    ['sem nome', { name: '   ' }, 'name'],
    ['nome longo', { name: 'a'.repeat(41) }, 'name'],
    ['ícone inválido', { name: 'X', icon: 'rocket' }, 'icon'],
    ['cor inválida', { name: 'X', color: 'vermelho' }, 'color'],
    [
      'descrição longa',
      { name: 'X', description: 'a'.repeat(201) },
      'description',
    ],
  ])('rejeita categoria %s', async (_case, payload, field) => {
    const response = await createCategory(ana.headers, payload);

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details[0].field).toBe(field);
  });

  it('exige autenticação', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/categories',
      payload: { name: 'X' },
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('PATCH /categories/:categoryId', () => {
  it('renomeia e altera o ícone', async () => {
    const id = await categoryId(ana.headers, 'Casacos');

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/categories/${id}`,
      headers: ana.headers,
      payload: { name: 'Casacos e jaquetas', icon: 'clothing' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().category).toMatchObject({
      id,
      name: 'Casacos e jaquetas',
      icon: 'clothing',
    });
  });

  it('permite mudar só maiúsculas/acentos do próprio nome', async () => {
    const id = await categoryId(ana.headers, 'Calças');

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/categories/${id}`,
      headers: ana.headers,
      payload: { name: 'CALÇAS' },
    });

    expect(response.statusCode).toBe(200);
  });

  it('não permite renomear para o nome de outra categoria', async () => {
    const id = await categoryId(ana.headers, 'Casacos');

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/categories/${id}`,
      headers: ana.headers,
      payload: { name: 'Vestidos' },
    });

    expect(response.statusCode).toBe(409);
  });
});

describe('DELETE /categories/:categoryId', () => {
  it('exclui categoria sem peças', async () => {
    const id = await categoryId(ana.headers, 'Saias');

    const response = await ctx.app.inject({
      method: 'DELETE',
      url: `/categories/${id}`,
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(204);
    expect(ctx.categories.rows.has(id)).toBe(false);
  });

  it('impede excluir categoria vinculada a peças', async () => {
    const id = await categoryId(ana.headers, 'Vestidos');
    ctx.categories.pieceCounts.set(id, 2);

    const response = await ctx.app.inject({
      method: 'DELETE',
      url: `/categories/${id}`,
      headers: ana.headers,
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toBe(
      'Esta categoria está vinculada a peças e não pode ser excluída.',
    );
    expect(ctx.categories.rows.has(id)).toBe(true);
  });
});

describe('isolamento entre usuários', () => {
  it.each([
    ['GET', undefined],
    ['PATCH', { name: 'Invadida' }],
    ['DELETE', undefined],
  ] as const)(
    '%s em categoria de outra pessoa responde 404',
    async (method, payload) => {
      const id = await categoryId(ana.headers, 'Vestidos');

      const response = await ctx.app.inject({
        method,
        url: `/categories/${id}`,
        headers: bruna.headers,
        ...(payload ? { payload } : {}),
      });

      expect(response.statusCode).toBe(404);
      expect(ctx.categories.rows.get(id)?.name).toBe('Vestidos');
    },
  );

  it('responde 404 para id inexistente ou fora do formato', async () => {
    for (const id of [randomUUID(), 'abc']) {
      const response = await ctx.app.inject({
        method: 'GET',
        url: `/categories/${id}`,
        headers: ana.headers,
      });
      expect(response.statusCode).toBe(404);
    }
  });
});
