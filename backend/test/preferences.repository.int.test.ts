import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient, type PrismaClient } from '../src/lib/prisma.js';
import { createPrismaPreferencesRepository } from '../src/modules/alerts/preferences.repository.js';

/** Integração com PostgreSQL real; só roda com TEST_DATABASE_URL. */
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)(
  'PrismaPreferencesRepository (integração)',
  () => {
    let prisma: PrismaClient;
    const ownerId = randomUUID();
    let storeId: string;
    let otherStoreId: string;
    let saias: string;
    let calcas: string;

    beforeAll(async () => {
      prisma = createPrismaClient(databaseUrl as string);
      await prisma.user.create({
        data: { id: ownerId, name: 'P', email: `pref.${ownerId}@example.com` },
      });
      storeId = (
        await prisma.store.create({
          data: { ownerId, name: 'Loja', city: 'Niterói', state: 'RJ' },
        })
      ).id;
      otherStoreId = (
        await prisma.store.create({
          data: { ownerId, name: 'Outra', city: 'Niterói', state: 'RJ' },
        })
      ).id;
      saias = (
        await prisma.category.create({
          data: { ownerId, name: 'Saias', normalizedName: 'saias' },
        })
      ).id;
      calcas = (
        await prisma.category.create({
          data: { ownerId, name: 'Calças', normalizedName: 'calcas' },
        })
      ).id;
    });

    afterAll(async () => {
      await prisma.user.delete({ where: { id: ownerId } });
      await prisma.$disconnect();
    });

    const settings = {
      idleDays: 45,
      idlePieceAlerts: false,
      lowStockAlerts: true,
      defaultMinimum: 3,
    };

    it('sem registro, devolve configurações vazias', async () => {
      const repository = createPrismaPreferencesRepository(prisma);

      const stored = await repository.get(storeId);

      expect(stored.settings).toBeNull();
      expect(stored.minimums.size).toBe(0);
    });

    it('grava, atualiza e remove mínimos numa transação', async () => {
      const repository = createPrismaPreferencesRepository(prisma);

      await repository.save(storeId, {
        settings,
        setMinimums: [
          { categoryId: saias, minimum: 5 },
          { categoryId: calcas, minimum: 1 },
        ],
        clearMinimums: [],
      });
      await repository.save(storeId, {
        settings: { ...settings, idleDays: 30 },
        setMinimums: [{ categoryId: saias, minimum: 7 }],
        clearMinimums: [calcas],
      });

      const stored = await repository.get(storeId);
      expect(stored.settings).toEqual({ ...settings, idleDays: 30 });
      expect([...stored.minimums]).toEqual([[saias, 7]]);
      expect((await repository.get(otherStoreId)).settings).toBeNull();
    });

    it('não grava nada se um mínimo falhar', async () => {
      const repository = createPrismaPreferencesRepository(prisma);

      await expect(
        repository.save(otherStoreId, {
          settings,
          setMinimums: [{ categoryId: randomUUID(), minimum: 1 }],
          clearMinimums: [],
        }),
      ).rejects.toThrow();

      expect((await repository.get(otherStoreId)).settings).toBeNull();
    });

    it('apagar a categoria remove o mínimo dela', async () => {
      const repository = createPrismaPreferencesRepository(prisma);
      const temporary = await prisma.category.create({
        data: { ownerId, name: 'Temporária', normalizedName: 'temporaria' },
      });
      await repository.save(storeId, {
        settings,
        setMinimums: [{ categoryId: temporary.id, minimum: 2 }],
        clearMinimums: [],
      });

      await prisma.category.delete({ where: { id: temporary.id } });

      expect((await repository.get(storeId)).minimums.has(temporary.id)).toBe(
        false,
      );
    });
  },
);
