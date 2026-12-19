import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SYSTEM_BRANDS } from '../src/data/system-brands.js';
import { ConflictError } from '../src/lib/errors.js';
import { createPrismaClient, type PrismaClient } from '../src/lib/prisma.js';
import { createPrismaBrandsRepository } from '../src/modules/brands/brands.repository.js';
import { createBrandsService } from '../src/modules/brands/brands.service.js';
import { seedSystemBrands } from '../src/modules/brands/seed-system-brands.js';
import { createPrismaCategoriesRepository } from '../src/modules/categories/categories.repository.js';
import {
  createCategoriesService,
  DEFAULT_CATEGORIES,
} from '../src/modules/categories/categories.service.js';

/** Integração com PostgreSQL real; só roda com TEST_DATABASE_URL. */
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('categorias e marcas (integração)', () => {
  let prisma: PrismaClient;
  const ownerId = randomUUID();

  beforeAll(async () => {
    prisma = createPrismaClient(databaseUrl as string);
    await prisma.user.create({
      data: { id: ownerId, name: 'Teste', email: `cat.${ownerId}@example.com` },
    });
  });

  afterAll(async () => {
    // Categorias, marcas personalizadas, lojas e peças saem em cascata.
    await prisma.user.delete({ where: { id: ownerId } });
    await prisma.$disconnect();
  });

  it('o seed das marcas do sistema pode rodar várias vezes', async () => {
    await seedSystemBrands(prisma);
    const second = await seedSystemBrands(prisma);

    expect(second).toEqual({ created: 0, updated: 0 });
    expect(await prisma.brand.count({ where: { ownerId: null } })).toBe(
      Object.values(SYSTEM_BRANDS).flat().length,
    );
  });

  it('cria as categorias padrão uma única vez', async () => {
    const categories = createCategoriesService(
      createPrismaCategoriesRepository(prisma),
    );

    await categories.createDefaults(ownerId);
    await categories.createDefaults(ownerId);

    const names = (await categories.list(ownerId)).map((c) => c.name);
    expect(names.sort()).toEqual([...DEFAULT_CATEGORIES].sort());
  });

  it('bloqueia exclusão de categoria e marca usadas por peças', async () => {
    const categories = createCategoriesService(
      createPrismaCategoriesRepository(prisma),
    );
    const brands = createBrandsService(createPrismaBrandsRepository(prisma));

    const category = await categories.create(ownerId, { name: 'Bolsas' });
    const brand = await brands.create(ownerId, {
      name: `Marca ${ownerId}`,
      country: 'Brasil',
      minValueCents: 0,
      maxValueCents: 1000,
    });
    const store = await prisma.store.create({
      data: { ownerId, name: 'Loja', city: 'Niterói', state: 'RJ' },
    });
    await prisma.piece.create({
      data: {
        storeId: store.id,
        categoryId: category.id,
        brandId: brand.id,
        code: 'P1',
        name: 'Bolsa',
        condition: 'good',
        style: 'classic',
        acquisitionPriceCents: 5000,
        acquisitionDate: new Date('2026-10-01'),
      },
    });

    await expect(
      categories.remove(ownerId, category.id),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(brands.remove(ownerId, brand.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('a unicidade do nome da categoria também é garantida pelo banco', async () => {
    const repo = createPrismaCategoriesRepository(prisma);
    const data = {
      ownerId,
      name: 'Duplicada',
      normalizedName: 'duplicada',
      icon: null,
      color: null,
      description: null,
    };
    await repo.create(data);

    await expect(repo.create(data)).rejects.toMatchObject({ code: 'P2002' });
  });
});
