import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createLocalImageStorage } from '../src/dev/local-image-storage.js';
import { createSupabaseImageStorage } from '../src/modules/images/supabase-image-storage.js';

describe('createSupabaseImageStorage.locate', () => {
  const storage = createSupabaseImageStorage({
    url: 'https://projeto.supabase.co/',
    serviceRoleKey: 'chave-de-teste',
  });
  const base = 'https://projeto.supabase.co/storage/v1/object/public/';

  it('reconhece imagens dos buckets do app', () => {
    expect(storage.locate(`${base}piece-photos/dono/foto.jpg`)).toEqual({
      bucket: 'piece-photos',
      path: 'dono/foto.jpg',
    });
    expect(storage.locate(`${base}store-logos/dono/logo.png?v=2`)).toEqual({
      bucket: 'store-logos',
      path: 'dono/logo.png',
    });
  });

  it('ignora links externos e buckets desconhecidos', () => {
    expect(storage.locate('https://cdn.example.com/foto.jpg')).toBeNull();
    expect(storage.locate(`${base}outro-bucket/dono/foto.jpg`)).toBeNull();
    expect(storage.locate(`${base}piece-photos/`)).toBeNull();
    expect(
      storage.locate(
        'https://outro.supabase.co/storage/v1/object/public/piece-photos/a/b.jpg',
      ),
    ).toBeNull();
  });
});

describe('createLocalImageStorage', () => {
  let dir: string;
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'quantoe-imagens-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('grava, serve e apaga o arquivo', async () => {
    const storage = createLocalImageStorage({
      dir,
      publicBaseUrl: 'http://localhost:3333/',
    });
    const app = Fastify();
    await app.register(storage.routes);

    const url = await storage.upload({
      bucket: 'profile-photos',
      path: 'dono-1/abc-123.png',
      data: png,
      contentType: 'image/png',
    });
    expect(url).toBe(
      'http://localhost:3333/local-files/profile-photos/dono-1/abc-123.png',
    );

    const served = await app.inject({
      method: 'GET',
      url: '/local-files/profile-photos/dono-1/abc-123.png',
    });
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.rawPayload.equals(png)).toBe(true);

    const location = storage.locate(url);
    expect(location).toEqual({
      bucket: 'profile-photos',
      path: 'dono-1/abc-123.png',
    });
    await storage.remove(location!.bucket, [location!.path]);
    expect(await readdir(join(dir, 'profile-photos', 'dono-1'))).toEqual([]);

    const missing = await app.inject({
      method: 'GET',
      url: '/local-files/profile-photos/dono-1/abc-123.png',
    });
    expect(missing.statusCode).toBe(404);
    await app.close();
  });

  it('não sai da pasta nem aceita caminhos estranhos', async () => {
    const storage = createLocalImageStorage({
      dir,
      publicBaseUrl: 'http://localhost:3333',
    });
    const base = 'http://localhost:3333/local-files/';
    expect(storage.locate(`${base}piece-photos/../segredo.png`)).toBeNull();
    expect(storage.locate(`${base}piece-photos/a/b/c.png`)).toBeNull();
    expect(storage.locate(`${base}piece-photos/a/arquivo.txt`)).toBeNull();
    expect(storage.locate(`${base}outro/a/b.png`)).toBeNull();

    const app = Fastify();
    await app.register(storage.routes);
    const response = await app.inject({
      method: 'GET',
      url: '/local-files/piece-photos/..%2F..%2Fsegredo/x.png',
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });
});
