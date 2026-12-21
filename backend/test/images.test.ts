import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MAX_IMAGE_BYTES } from '../src/modules/images/image-storage.js';
import {
  createImagesService,
  detectImageType,
} from '../src/modules/images/images.service.js';
import {
  TEST_STORAGE_URL,
  buildTestApp,
  createInMemoryImageStorage,
  registerUser,
  type TestContext,
} from './support/fakes.js';

type Headers = { authorization: string };
type User = Awaited<ReturnType<typeof registerUser>>;

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('resto do png'),
]);
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.from('resto do jpeg'),
]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0, 0, 0, 0]),
  Buffer.from('WEBPVP8 '),
]);

/** Monta um corpo multipart/form-data com um arquivo. */
function multipart(
  data: Buffer,
  options: { field?: string; filename?: string; type?: string } = {},
) {
  const boundary = '----quantoe-teste';
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="${options.field ?? 'file'}"; filename="${options.filename ?? 'foto.png'}"\r\n` +
    `Content-Type: ${options.type ?? 'image/png'}\r\n\r\n`;
  return {
    payload: Buffer.concat([
      Buffer.from(head),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

let ctx: TestContext;
let ana: User;
let bruna: User;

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

function send(
  method: 'PUT' | 'DELETE',
  url: string,
  headers: Headers,
  data?: Buffer,
  options?: Parameters<typeof multipart>[1],
) {
  const body = data ? multipart(data, options) : undefined;
  return ctx.app.inject({
    method,
    url,
    headers: { ...headers, ...(body?.headers ?? {}) },
    ...(body ? { payload: body.payload } : {}),
  });
}

const stored = () => [...ctx.images.files.keys()];

describe('detectImageType', () => {
  it('reconhece JPG, PNG e WEBP pelo conteúdo', () => {
    expect(detectImageType(JPEG)).toBe('image/jpeg');
    expect(detectImageType(PNG)).toBe('image/png');
    expect(detectImageType(WEBP)).toBe('image/webp');
  });

  it('recusa outros formatos, mesmo com nome de imagem', () => {
    expect(detectImageType(Buffer.from('GIF89a...'))).toBeNull();
    expect(detectImageType(Buffer.from('<svg></svg>'))).toBeNull();
    expect(detectImageType(Buffer.from([0xff, 0xd8]))).toBeNull();
    expect(detectImageType(Buffer.alloc(0))).toBeNull();
  });
});

describe('PUT/DELETE /me/photo', () => {
  it('envia, troca e remove a foto de perfil apagando a anterior', async () => {
    const first = await send('PUT', '/me/photo', ana.headers, PNG);
    expect(first.statusCode).toBe(200);
    const firstUrl = first.json().user.photoUrl as string;
    expect(firstUrl).toMatch(
      new RegExp(`^${TEST_STORAGE_URL}profile-photos/${ana.user.id}/.+\\.png$`),
    );
    expect(stored()).toHaveLength(1);
    expect(ctx.images.files.get(stored()[0]!)?.contentType).toBe('image/png');

    const second = await send('PUT', '/me/photo', ana.headers, JPEG, {
      filename: 'foto.jpg',
      type: 'image/jpeg',
    });
    expect(second.statusCode).toBe(200);
    const secondUrl = second.json().user.photoUrl as string;
    expect(secondUrl).toMatch(/\.jpg$/);
    expect(stored()).toEqual([secondUrl.slice(TEST_STORAGE_URL.length)]);

    const me = await ctx.app.inject({
      method: 'GET',
      url: '/me',
      headers: ana.headers,
    });
    expect(me.json().user.photoUrl).toBe(secondUrl);

    const removed = await send('DELETE', '/me/photo', ana.headers);
    expect(removed.statusCode).toBe(200);
    expect(removed.json().user.photoUrl).toBeNull();
    expect(stored()).toEqual([]);
  });

  it('valida o tipo e o tamanho da imagem', async () => {
    const text = await send(
      'PUT',
      '/me/photo',
      ana.headers,
      Buffer.from('não é imagem'),
    );
    expect(text.statusCode).toBe(400);
    expect(text.json().error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Envie uma imagem JPG, PNG ou WEBP.',
      details: [{ field: 'file' }],
    });

    const big = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]);
    const tooLarge = await send('PUT', '/me/photo', ana.headers, big);
    expect(tooLarge.statusCode).toBe(400);
    expect(tooLarge.json().error.message).toBe(
      'A imagem deve ter no máximo 5 MB.',
    );

    const empty = await send('PUT', '/me/photo', ana.headers, Buffer.alloc(0));
    expect(empty.statusCode).toBe(400);

    const json = await ctx.app.inject({
      method: 'PUT',
      url: '/me/photo',
      headers: ana.headers,
      payload: { photoUrl: 'https://exemplo.com/a.png' },
    });
    expect(json.statusCode).toBe(400);
    expect(json.json().error.details[0].field).toBe('file');

    const wrongField = await send('PUT', '/me/photo', ana.headers, PNG, {
      field: 'foto',
    });
    expect(wrongField.statusCode).toBe(400);

    expect(stored()).toEqual([]);
  });

  it('exige login', async () => {
    const response = await send('PUT', '/me/photo', { authorization: '' }, PNG);
    expect(response.statusCode).toBe(401);
    expect(stored()).toEqual([]);
  });

  it('não apaga links externos antigos e segue se o Storage falhar ao apagar', async () => {
    const external = 'https://cdn.example.com/foto-antiga.png';
    await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: ana.headers,
      payload: { photoUrl: external },
    });

    const uploaded = await send('PUT', '/me/photo', ana.headers, PNG);
    expect(uploaded.statusCode).toBe(200);
    expect(stored()).toHaveLength(1);

    ctx.images.failRemovals = true;
    const replaced = await send('PUT', '/me/photo', ana.headers, WEBP);
    expect(replaced.statusCode).toBe(200);
    expect(replaced.json().user.photoUrl).toMatch(/\.webp$/);
  });
});

describe('logo da loja', () => {
  async function createStore(headers: Headers) {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/stores',
      headers,
      payload: { name: 'Garimpo', state: 'RJ', city: 'Niterói' },
    });
    return response.json().store.id as string;
  }

  it('envia, troca e remove o logo', async () => {
    const storeId = await createStore(ana.headers);

    const first = await send(
      'PUT',
      `/stores/${storeId}/logo`,
      ana.headers,
      PNG,
    );
    expect(first.statusCode).toBe(200);
    expect(first.json().store.logoUrl).toContain(`store-logos/${ana.user.id}/`);

    const second = await send(
      'PUT',
      `/stores/${storeId}/logo`,
      ana.headers,
      JPEG,
    );
    expect(stored()).toEqual([
      (second.json().store.logoUrl as string).slice(TEST_STORAGE_URL.length),
    ]);

    const removed = await send(
      'DELETE',
      `/stores/${storeId}/logo`,
      ana.headers,
    );
    expect(removed.json().store.logoUrl).toBeNull();
    expect(stored()).toEqual([]);
  });

  it('não deixa enviar logo para a loja de outra pessoa', async () => {
    const storeId = await createStore(ana.headers);
    const response = await send(
      'PUT',
      `/stores/${storeId}/logo`,
      bruna.headers,
      PNG,
    );
    expect(response.statusCode).toBe(404);
    expect(stored()).toEqual([]);
  });

  it('apaga o logo antigo quando a edição troca a URL', async () => {
    const storeId = await createStore(ana.headers);
    await send('PUT', `/stores/${storeId}/logo`, ana.headers, PNG);

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/stores/${storeId}`,
      headers: ana.headers,
      payload: { logoUrl: null },
    });
    expect(response.statusCode).toBe(200);
    expect(stored()).toEqual([]);
  });
});

describe('fotos das peças', () => {
  let storeId: string;
  let pieceBody: Record<string, unknown>;

  beforeEach(async () => {
    const store = await ctx.app.inject({
      method: 'POST',
      url: '/stores',
      headers: ana.headers,
      payload: { name: 'Garimpo', state: 'RJ', city: 'Niterói' },
    });
    storeId = store.json().store.id;
    const categories = await ctx.app.inject({
      method: 'GET',
      url: '/categories',
      headers: ana.headers,
    });
    const brands = await ctx.app.inject({
      method: 'GET',
      url: '/brands?search=Gucci',
      headers: ana.headers,
    });
    pieceBody = {
      name: 'Vestido midi',
      categoryId: categories.json().categories[0].id,
      brandId: brands.json().brands[0].id,
      condition: 'excellent',
      style: 'vintage',
      acquisitionPriceCents: 10000,
      acquisitionDate: '2026-07-01',
    };
  });

  async function createPiece() {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/stores/${storeId}/pieces`,
      headers: ana.headers,
      payload: pieceBody,
    });
    return response.json().piece.id as string;
  }

  it('envia, troca e remove a foto da peça', async () => {
    const pieceId = await createPiece();
    const url = `/stores/${storeId}/pieces/${pieceId}/photo`;

    const first = await send('PUT', url, ana.headers, PNG);
    expect(first.statusCode).toBe(200);
    expect(first.json().piece.photoUrl).toContain(
      `piece-photos/${ana.user.id}/`,
    );

    const second = await send('PUT', url, ana.headers, WEBP);
    expect(stored()).toEqual([
      (second.json().piece.photoUrl as string).slice(TEST_STORAGE_URL.length),
    ]);

    const removed = await send('DELETE', url, ana.headers);
    expect(removed.statusCode).toBe(200);
    expect(removed.json().piece.photoUrl).toBeNull();
    expect(stored()).toEqual([]);
  });

  it('responde 404 para peça de outra pessoa ou inexistente', async () => {
    const pieceId = await createPiece();
    const other = await send(
      'PUT',
      `/stores/${storeId}/pieces/${pieceId}/photo`,
      bruna.headers,
      PNG,
    );
    expect(other.statusCode).toBe(404);

    const missing = await send(
      'PUT',
      `/stores/${storeId}/pieces/00000000-0000-4000-8000-000000000000/photo`,
      ana.headers,
      PNG,
    );
    expect(missing.statusCode).toBe(404);
    expect(stored()).toEqual([]);
  });

  it('apaga a foto ao excluir a peça', async () => {
    const pieceId = await createPiece();
    await send(
      'PUT',
      `/stores/${storeId}/pieces/${pieceId}/photo`,
      ana.headers,
      PNG,
    );
    expect(stored()).toHaveLength(1);

    const response = await ctx.app.inject({
      method: 'DELETE',
      url: `/stores/${storeId}/pieces/${pieceId}`,
      headers: ana.headers,
    });
    expect(response.statusCode).toBe(204);
    expect(stored()).toEqual([]);
  });

  it('apaga o logo e as fotos das peças ao excluir a loja', async () => {
    const first = await createPiece();
    const second = await createPiece();
    await send('PUT', `/stores/${storeId}/logo`, ana.headers, PNG);
    for (const pieceId of [first, second]) {
      await send(
        'PUT',
        `/stores/${storeId}/pieces/${pieceId}/photo`,
        ana.headers,
        JPEG,
      );
    }
    expect(stored()).toHaveLength(3);

    const response = await ctx.app.inject({
      method: 'DELETE',
      url: `/stores/${storeId}`,
      headers: ana.headers,
    });
    expect(response.statusCode).toBe(204);
    expect(stored()).toEqual([]);
  });
});

describe('imagens de outra pessoa', () => {
  it('não aceita URL do Storage no JSON, nem a de outra pessoa', async () => {
    const uploaded = await send('PUT', '/me/photo', ana.headers, PNG);
    const anaPhoto = uploaded.json().user.photoUrl as string;

    const store = await ctx.app.inject({
      method: 'POST',
      url: '/stores',
      headers: bruna.headers,
      payload: { name: 'Da Bruna', state: 'RJ', city: 'Niterói' },
    });
    expect(store.statusCode).toBe(201);
    const storeId = store.json().store.id as string;

    for (const request of [
      {
        method: 'PATCH' as const,
        url: `/stores/${storeId}`,
        payload: { logoUrl: anaPhoto },
      },
      { method: 'PATCH' as const, url: '/me', payload: { photoUrl: anaPhoto } },
      {
        method: 'POST' as const,
        url: '/stores',
        payload: {
          name: 'Outra',
          state: 'RJ',
          city: 'Niterói',
          logoUrl: anaPhoto,
        },
      },
    ]) {
      const response = await ctx.app.inject({
        ...request,
        headers: bruna.headers,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.details[0].field).toMatch(/Url$/);
    }

    const ownUrl = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: ana.headers,
      payload: { photoUrl: anaPhoto },
    });
    expect(ownUrl.statusCode).toBe(400);

    // Links externos e null continuam aceitos.
    const external = await ctx.app.inject({
      method: 'PATCH',
      url: `/stores/${storeId}`,
      headers: bruna.headers,
      payload: { logoUrl: 'https://cdn.example.com/logo.png' },
    });
    expect(external.statusCode).toBe(200);

    expect(stored()).toEqual([anaPhoto.slice(TEST_STORAGE_URL.length)]);
  });

  it('discard só apaga arquivos da pasta do dono', async () => {
    const storage = createInMemoryImageStorage();
    const images = createImagesService({
      storage,
      logger: ctx.app.log,
    });
    const anaUrl = await images.upload('piece', 'ana-id', PNG);
    const brunaUrl = await images.upload('piece', 'bruna-id', PNG);

    await images.discard('bruna-id', [anaUrl, brunaUrl]);

    expect([...storage.files.keys()]).toEqual([
      anaUrl.slice(TEST_STORAGE_URL.length),
    ]);
  });
});
