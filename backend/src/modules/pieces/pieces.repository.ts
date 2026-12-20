import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../lib/prisma.js';
import { normalizeName } from '../../lib/text.js';
import type {
  PieceCondition,
  PieceStatus,
  PieceStyle,
  StockMovementDirection,
  StockMovementReason,
} from './piece-enums.js';

export type PieceRecord = {
  id: string;
  storeId: string;
  categoryId: string;
  brandId: string;
  code: string;
  name: string;
  size: string | null;
  photoUrl: string | null;
  condition: PieceCondition;
  style: PieceStyle;
  acquisitionPriceCents: number;
  acquisitionPlace: string | null;
  /** Data civil, sem horário (armazenada como DATE). */
  acquisitionDate: Date;
  collection: string | null;
  notes: string | null;
  quantity: number;
  status: PieceStatus;
  suggestedPriceCents: number | null;
  finalPriceCents: number | null;
  createdAt: Date;
  updatedAt: Date;
};

export type StockMovementRecord = {
  id: string;
  direction: StockMovementDirection;
  quantity: number;
  reason: StockMovementReason;
  note: string | null;
  balanceAfter: number;
  createdAt: Date;
};

export type CreatePieceData = Omit<
  PieceRecord,
  'id' | 'code' | 'createdAt' | 'updatedAt'
>;

export type UpdatePieceData = Partial<
  Omit<CreatePieceData, 'storeId' | 'quantity'>
>;

export type PieceSort = 'recent' | 'price_asc' | 'price_desc';

/**
 * Filtros do estoque (RF10). Todos os critérios informados valem juntos (E);
 * numa lista, basta a peça bater com um dos valores (OU).
 */
export type PieceFilters = {
  /** Texto já normalizado (sem acentos, minúsculas). */
  search?: string;
  categoryIds?: string[];
  brandIds?: string[];
  conditions?: PieceCondition[];
  statuses?: PieceStatus[];
  /** Faixa do preço final, inclusive nas pontas. */
  minPriceCents?: number;
  maxPriceCents?: number;
  sort?: PieceSort;
};

export type MovementData = {
  direction: StockMovementDirection;
  quantity: number;
  reason: StockMovementReason;
  note: string | null;
};

export interface PiecesRepository {
  listByStore(storeId: string, filters?: PieceFilters): Promise<PieceRecord[]>;
  findById(id: string): Promise<PieceRecord | null>;
  listMovements(pieceId: string): Promise<StockMovementRecord[]>;
  /** Cria a peça com o próximo código do usuário (QE-0001, QE-0002...). */
  create(ownerId: string, data: CreatePieceData): Promise<PieceRecord>;
  update(id: string, data: UpdatePieceData): Promise<PieceRecord>;
  delete(id: string): Promise<void>;
  /** Peças não vendidas da marca, em todas as lojas (recálculo de sugestão). */
  listUnsoldByBrand(brandId: string): Promise<PieceRecord[]>;
  /** Grava novos preços sugeridos de várias peças numa transação só. */
  setSuggestedPrices(
    updates: { id: string; suggestedPriceCents: number }[],
  ): Promise<void>;
  /**
   * Registra a movimentação e grava o novo saldo e status juntos.
   * Só aplica se o saldo ainda for `expectedQuantity`; caso contrário devolve
   * `null` (outra movimentação aconteceu ao mesmo tempo).
   */
  applyMovement(
    pieceId: string,
    expectedQuantity: number,
    next: { quantity: number; status: PieceStatus },
    movement: MovementData,
  ): Promise<PieceRecord | null>;
}

export function formatPieceCode(sequence: number): string {
  return `QE-${String(sequence).padStart(4, '0')}`;
}

/** A coluna de busca é interna: não sai nas respostas. */
const omitSearch = { normalizedName: true } as const;

/**
 * O `contains` do Prisma vira LIKE sem escapar os curingas: sem isso, buscar
 * "%" ou "_" traria todas as peças.
 */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function whereFromFilters(
  storeId: string,
  filters: PieceFilters,
): Prisma.PieceWhereInput {
  const where: Prisma.PieceWhereInput = { storeId };
  if (filters.categoryIds?.length) {
    where.categoryId = { in: filters.categoryIds };
  }
  if (filters.brandIds?.length) where.brandId = { in: filters.brandIds };
  if (filters.conditions?.length) {
    where.condition = { in: filters.conditions };
  }
  if (filters.statuses?.length) where.status = { in: filters.statuses };
  if (
    filters.minPriceCents !== undefined ||
    filters.maxPriceCents !== undefined
  ) {
    where.finalPriceCents = {
      not: null,
      ...(filters.minPriceCents !== undefined
        ? { gte: filters.minPriceCents }
        : {}),
      ...(filters.maxPriceCents !== undefined
        ? { lte: filters.maxPriceCents }
        : {}),
    };
  }
  if (filters.search) {
    const search = escapeLike(filters.search);
    where.OR = [
      { normalizedName: { contains: search } },
      { code: { contains: search, mode: 'insensitive' } },
      { brand: { normalizedName: { contains: search } } },
      { category: { normalizedName: { contains: search } } },
    ];
  }
  return where;
}

function orderFromSort(
  sort: PieceSort = 'recent',
): Prisma.PieceOrderByWithRelationInput[] {
  const recent: Prisma.PieceOrderByWithRelationInput[] = [
    { createdAt: 'desc' },
    { id: 'desc' },
  ];
  if (sort === 'recent') return recent;
  return [
    {
      finalPriceCents: {
        sort: sort === 'price_asc' ? 'asc' : 'desc',
        nulls: 'last',
      },
    },
    ...recent,
  ];
}

export function createPrismaPiecesRepository(
  prisma: PrismaClient,
): PiecesRepository {
  return {
    listByStore(storeId, filters = {}) {
      return prisma.piece.findMany({
        where: whereFromFilters(storeId, filters),
        orderBy: orderFromSort(filters.sort),
        omit: omitSearch,
      });
    },

    findById(id) {
      return prisma.piece.findUnique({ where: { id }, omit: omitSearch });
    },

    listMovements(pieceId) {
      return prisma.stockMovement.findMany({
        where: { pieceId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          direction: true,
          quantity: true,
          reason: true,
          note: true,
          balanceAfter: true,
          createdAt: true,
        },
      });
    },

    create(ownerId, data) {
      return prisma.$transaction(async (tx) => {
        // O incremento bloqueia a linha do usuário: dois cadastros ao mesmo
        // tempo recebem números diferentes.
        const { pieceSequence } = await tx.user.update({
          where: { id: ownerId },
          data: { pieceSequence: { increment: 1 } },
          select: { pieceSequence: true },
        });
        return tx.piece.create({
          data: {
            ...data,
            normalizedName: normalizeName(data.name),
            code: formatPieceCode(pieceSequence),
          },
          omit: omitSearch,
        });
      });
    },

    update(id, data) {
      return prisma.piece.update({
        where: { id },
        data: {
          ...data,
          ...(data.name !== undefined
            ? { normalizedName: normalizeName(data.name) }
            : {}),
        },
        omit: omitSearch,
      });
    },

    async delete(id) {
      await prisma.piece.delete({ where: { id } });
    },

    listUnsoldByBrand(brandId) {
      return prisma.piece.findMany({
        where: { brandId, status: { not: 'sold' } },
        omit: omitSearch,
      });
    },

    async setSuggestedPrices(updates) {
      if (updates.length === 0) return;
      await prisma.$transaction(
        updates.map(({ id, suggestedPriceCents }) =>
          prisma.piece.update({
            where: { id },
            data: { suggestedPriceCents },
          }),
        ),
      );
    },

    applyMovement(pieceId, expectedQuantity, next, movement) {
      return prisma.$transaction(async (tx) => {
        const { count } = await tx.piece.updateMany({
          where: { id: pieceId, quantity: expectedQuantity },
          data: next,
        });
        if (count === 0) return null;

        await tx.stockMovement.create({
          data: { ...movement, pieceId, balanceAfter: next.quantity },
        });
        return tx.piece.findUnique({
          where: { id: pieceId },
          omit: omitSearch,
        });
      });
    },
  };
}
