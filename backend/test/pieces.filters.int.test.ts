import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { civilDateToDate } from '../src/lib/civil-date.js';
import { createPrismaClient, type PrismaClient } from '../src/lib/prisma.js';
import {
  createPrismaPiecesRepository,
  type PieceFilters,
  type PiecesRepository,
} from '../src/modules/pieces/pieces.repository.js';

/** Integração com PostgreSQL real; só roda com TEST_DATABASE_URL. */
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)(
  'Filtros do estoque no Prisma (integração)',
  () => {
    let prisma: PrismaClient;
    let pieces: PiecesRepository;
    const ownerId = randomUUID();
    let storeId: string;
    let otherStoreId: string;
    let vestidos: string;
    let calcas: string;
    let gucci: string;
    let zara: string;

    beforeAll(async () => {
      prisma = createPrismaClient(databaseUrl as string);
      pieces = createPrismaPiecesRepository(prisma);
      await prisma.user.create({
        data: { id: ownerId, name: 'F', email: `f.${ownerId}@example.com` },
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
      vestidos = (
        await prisma.category.create({
          data: { ownerId, name: 'Vestidos', normalizedName: 'vestidos' },
        })
      ).id;
      calcas = (
        await prisma.category.create({
          data: { ownerId, name: 'Calças', normalizedName: 'calcas' },
        })
      ).id;
      gucci = (
        await prisma.brand.create({
          data: {
            ownerId,
            name: 'Gucci F',
            normalizedName: `gucci ${ownerId}`,
            tier: 'luxury',
          },
        })
      ).id;
      zara = (
        await prisma.brand.create({
          data: {
            ownerId,
            name: 'Zara F',
            normalizedName: `zara ${ownerId}`,
            tier: 'intermediate',
          },
        })
      ).id;

      const base = {
        size: null,
        photoUrl: null,
        style: 'casual',
        acquisitionPriceCents: 2000,
        acquisitionPlace: null,
        acquisitionDate: civilDateToDate('2026-07-01'),
        collection: null,
        notes: null,
        quantity: 1,
        suggestedPriceCents: 2800,
      } as const;
      // Em sequência, para a ordem de criação ser previsível.
      for (const piece of [
        {
          name: 'Vestido Floral',
          categoryId: vestidos,
          brandId: gucci,
          condition: 'excellent',
          status: 'available',
          finalPriceCents: 24000,
        },
        {
          name: 'Calça Jeans',
          categoryId: calcas,
          brandId: zara,
          condition: 'good',
          status: 'reserved',
          finalPriceCents: 8000,
        },
        {
          name: 'Vestido de Festa',
          categoryId: vestidos,
          brandId: zara,
          condition: 'good',
          status: 'sold',
          finalPriceCents: 5000,
        },
        {
          name: 'Vestido sem preço',
          categoryId: vestidos,
          brandId: gucci,
          condition: 'fair',
          status: 'available',
          finalPriceCents: null,
        },
      ] as const) {
        await pieces.create(ownerId, { ...base, storeId, ...piece });
      }
      await pieces.create(ownerId, {
        ...base,
        storeId: otherStoreId,
        name: 'Vestido da outra loja',
        categoryId: vestidos,
        brandId: gucci,
        condition: 'excellent',
        status: 'available',
        finalPriceCents: 24000,
      });
    });

    afterAll(async () => {
      await prisma.user.delete({ where: { id: ownerId } });
      await prisma.$disconnect();
    });

    async function names(filters: PieceFilters = {}): Promise<string[]> {
      return (await pieces.listByStore(storeId, filters)).map(
        (piece) => piece.name,
      );
    }

    it('não devolve a coluna interna de busca', async () => {
      const [piece] = await pieces.listByStore(storeId);

      expect(piece).not.toHaveProperty('normalizedName');
    });

    it.each<[string, () => PieceFilters, string[]]>([
      [
        'sem filtros, mais recentes primeiro',
        () => ({}),
        [
          'Vestido sem preço',
          'Vestido de Festa',
          'Calça Jeans',
          'Vestido Floral',
        ],
      ],
      ['categoria', () => ({ categoryIds: [calcas] }), ['Calça Jeans']],
      [
        'marca',
        () => ({ brandIds: [zara] }),
        ['Vestido de Festa', 'Calça Jeans'],
      ],
      [
        'conservação',
        () => ({ conditions: ['good'] }),
        ['Vestido de Festa', 'Calça Jeans'],
      ],
      [
        'vários status',
        () => ({ statuses: ['reserved', 'sold'] }),
        ['Vestido de Festa', 'Calça Jeans'],
      ],
      [
        'faixa de preço inclusiva, sem peças sem preço',
        () => ({ minPriceCents: 5000, maxPriceCents: 8000 }),
        ['Vestido de Festa', 'Calça Jeans'],
      ],
      [
        'combinados',
        () => ({
          categoryIds: [vestidos],
          brandIds: [gucci],
          conditions: ['excellent'],
          statuses: ['available'],
          minPriceCents: 20000,
        }),
        ['Vestido Floral'],
      ],
      [
        'busca por nome sem acento',
        () => ({ search: 'calca' }),
        ['Calça Jeans'],
      ],
      [
        'busca por marca',
        () => ({ search: `zara ${ownerId}` }),
        ['Vestido de Festa', 'Calça Jeans'],
      ],
      ['busca por categoria', () => ({ search: 'calcas' }), ['Calça Jeans']],
      ['busca por "%" não vira curinga', () => ({ search: '%' }), []],
      ['busca por "_" não vira curinga', () => ({ search: '_' }), []],
      [
        'preço crescente, sem preço por último',
        () => ({ sort: 'price_asc' }),
        [
          'Vestido de Festa',
          'Calça Jeans',
          'Vestido Floral',
          'Vestido sem preço',
        ],
      ],
      [
        'preço decrescente, sem preço por último',
        () => ({ sort: 'price_desc' }),
        [
          'Vestido Floral',
          'Calça Jeans',
          'Vestido de Festa',
          'Vestido sem preço',
        ],
      ],
    ])('%s', async (_case, filters, expected) => {
      expect(await names(filters())).toEqual(expected);
    });

    it('busca pelo código sem diferenciar maiúsculas', async () => {
      const [floral] = await pieces.listByStore(storeId, {
        search: 'vestido floral',
      });

      expect(await names({ search: floral!.code.toLowerCase() })).toEqual([
        'Vestido Floral',
      ]);
    });

    it('encontra "%" quando ele faz parte do nome', async () => {
      const [floral] = await pieces.listByStore(storeId, {
        search: 'vestido floral',
      });
      await pieces.update(floral!.id, { name: 'Vestido 100% algodão' });

      expect(await names({ search: '100%' })).toEqual(['Vestido 100% algodão']);
      await pieces.update(floral!.id, { name: 'Vestido Floral' });
    });

    it('atualiza a chave de busca quando o nome muda', async () => {
      const [festa] = await pieces.listByStore(storeId, { search: 'festa' });
      await pieces.update(festa!.id, { name: 'Vestido de Gala' });

      expect(await names({ search: 'festa' })).toEqual([]);
      expect(await names({ search: 'gala' })).toEqual(['Vestido de Gala']);
    });
  },
);
