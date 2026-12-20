import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { civilDateToDate, dateToCivilDate } from '../src/lib/civil-date.js';
import { createPrismaClient, type PrismaClient } from '../src/lib/prisma.js';
import { createPrismaPiecesRepository } from '../src/modules/pieces/pieces.repository.js';

/** Integração com PostgreSQL real; só roda com TEST_DATABASE_URL. */
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('PrismaPiecesRepository (integração)', () => {
  let prisma: PrismaClient;
  const ownerId = randomUUID();
  let base: {
    storeId: string;
    categoryId: string;
    brandId: string;
  };

  beforeAll(async () => {
    prisma = createPrismaClient(databaseUrl as string);
    await prisma.user.create({
      data: { id: ownerId, name: 'P', email: `p.${ownerId}@example.com` },
    });
    const store = await prisma.store.create({
      data: { ownerId, name: 'Loja', city: 'Niterói', state: 'RJ' },
    });
    const category = await prisma.category.create({
      data: { ownerId, name: 'Vestidos', normalizedName: 'vestidos' },
    });
    const brand = await prisma.brand.create({
      data: { ownerId, name: 'Marca', normalizedName: `marca ${ownerId}` },
    });
    base = { storeId: store.id, categoryId: category.id, brandId: brand.id };
  });

  afterAll(async () => {
    await prisma.user.delete({ where: { id: ownerId } });
    await prisma.$disconnect();
  });

  function pieceData() {
    return {
      ...base,
      name: 'Vestido',
      size: null,
      photoUrl: null,
      condition: 'good',
      style: 'casual',
      acquisitionPriceCents: 4000,
      acquisitionPlace: null,
      acquisitionDate: civilDateToDate('2026-10-01'),
      collection: null,
      notes: null,
      quantity: 1,
      status: 'available',
      suggestedPriceCents: 5600,
      finalPriceCents: 5000,
    } as const;
  }

  it('gera códigos sequenciais únicos mesmo com cadastros simultâneos', async () => {
    const pieces = createPrismaPiecesRepository(prisma);

    const created = await Promise.all(
      Array.from({ length: 5 }, () => pieces.create(ownerId, pieceData())),
    );

    const codes = created.map((piece) => piece.code).sort();
    expect(codes).toEqual([
      'QE-0001',
      'QE-0002',
      'QE-0003',
      'QE-0004',
      'QE-0005',
    ]);
  });

  it('guarda a data de aquisição sem mudar o dia', async () => {
    const pieces = createPrismaPiecesRepository(prisma);
    const piece = await pieces.create(ownerId, pieceData());

    const stored = await pieces.findById(piece.id);

    expect(dateToCivilDate(stored!.acquisitionDate)).toBe('2026-10-01');
  });

  it('aplica a movimentação só se o saldo esperado não mudou', async () => {
    const pieces = createPrismaPiecesRepository(prisma);
    const piece = await pieces.create(ownerId, pieceData());
    const movement = {
      direction: 'out',
      quantity: 1,
      reason: 'sale',
      note: null,
    } as const;

    const applied = await pieces.applyMovement(
      piece.id,
      1,
      { quantity: 0, status: 'sold' },
      movement,
    );
    const stale = await pieces.applyMovement(
      piece.id,
      1,
      { quantity: 0, status: 'sold' },
      movement,
    );

    expect(applied).toMatchObject({ quantity: 0, status: 'sold' });
    expect(stale).toBeNull();
    expect(await pieces.listMovements(piece.id)).toHaveLength(1);
  });

  it('lista as peças não vendidas da marca e grava novas sugestões', async () => {
    const pieces = createPrismaPiecesRepository(prisma);
    const open = await pieces.create(ownerId, pieceData());
    const sold = await pieces.create(ownerId, {
      ...pieceData(),
      status: 'sold',
    });

    const unsold = (await pieces.listUnsoldByBrand(base.brandId)).map(
      (piece) => piece.id,
    );
    await pieces.setSuggestedPrices([
      { id: open.id, suggestedPriceCents: 6800 },
    ]);

    expect(unsold).toContain(open.id);
    expect(unsold).not.toContain(sold.id);
    expect(await pieces.findById(open.id)).toMatchObject({
      suggestedPriceCents: 6800,
      finalPriceCents: 5000,
    });
  });

  it('exclui a peça junto com o histórico', async () => {
    const pieces = createPrismaPiecesRepository(prisma);
    const piece = await pieces.create(ownerId, pieceData());
    await pieces.applyMovement(
      piece.id,
      1,
      { quantity: 2, status: 'available' },
      { direction: 'in', quantity: 1, reason: 'purchase', note: null },
    );

    await pieces.delete(piece.id);

    expect(await pieces.findById(piece.id)).toBeNull();
    expect(
      await prisma.stockMovement.count({ where: { pieceId: piece.id } }),
    ).toBe(0);
  });
});
