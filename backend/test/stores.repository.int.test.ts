import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient, type PrismaClient } from '../src/lib/prisma.js';
import { createPrismaStoresRepository } from '../src/modules/stores/stores.repository.js';

/** Integração com PostgreSQL real; só roda com TEST_DATABASE_URL. */
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('PrismaStoresRepository (integração)', () => {
  let prisma: PrismaClient;
  const ownerA = randomUUID();
  const ownerB = randomUUID();

  beforeAll(async () => {
    prisma = createPrismaClient(databaseUrl as string);
    await prisma.user.createMany({
      data: [
        { id: ownerA, name: 'A', email: `a.${ownerA}@example.com` },
        { id: ownerB, name: 'B', email: `b.${ownerB}@example.com` },
      ],
    });
  });

  afterAll(async () => {
    // Lojas, peças e categorias saem em cascata.
    await prisma.user.deleteMany({ where: { id: { in: [ownerA, ownerB] } } });
    await prisma.brand.deleteMany({ where: { name: `Marca ${ownerA}` } });
    await prisma.$disconnect();
  });

  it('lista só as lojas do proprietário e conta peças não vendidas', async () => {
    const stores = createPrismaStoresRepository(prisma);
    const first = await stores.create({
      ownerId: ownerA,
      name: 'Loja 1',
      logoUrl: null,
      city: 'Niterói',
      state: 'RJ',
    });
    await stores.create({
      ownerId: ownerA,
      name: 'Loja 2',
      logoUrl: null,
      city: 'Campinas',
      state: 'SP',
    });
    await stores.create({
      ownerId: ownerB,
      name: 'Loja da B',
      logoUrl: null,
      city: 'São Paulo',
      state: 'SP',
    });

    const category = await prisma.category.create({
      data: { ownerId: ownerA, name: 'Vestidos', normalizedName: 'vestidos' },
    });
    const brand = await prisma.brand.create({
      data: { name: `Marca ${ownerA}`, normalizedName: `marca ${ownerA}` },
    });
    const piece = {
      storeId: first.id,
      categoryId: category.id,
      brandId: brand.id,
      name: 'Vestido',
      condition: 'good',
      style: 'casual',
      acquisitionPriceCents: 1000,
      acquisitionDate: new Date('2026-10-01'),
    } as const;
    await prisma.piece.createMany({
      data: [
        { ...piece, code: 'P1' },
        { ...piece, code: 'P2', status: 'reserved' },
        { ...piece, code: 'P3', status: 'sold' },
      ],
    });

    const listed = await stores.listByOwner(ownerA);

    expect(listed.map((store) => store.name)).toEqual(['Loja 1', 'Loja 2']);
    expect(listed[0]?.pieceCount).toBe(2);
    expect((await stores.findById(first.id))?.pieceCount).toBe(2);
  });

  it('atualiza e exclui (com as peças em cascata)', async () => {
    const stores = createPrismaStoresRepository(prisma);
    const store = await stores.create({
      ownerId: ownerB,
      name: 'Temporária',
      logoUrl: null,
      city: 'Santos',
      state: 'SP',
    });

    const updated = await stores.update(store.id, { name: 'Renomeada' });
    expect(updated.name).toBe('Renomeada');

    await stores.delete(store.id);
    expect(await stores.findById(store.id)).toBeNull();
  });
});
