import type { PrismaClient } from '../../lib/prisma.js';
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

export type MovementData = {
  direction: StockMovementDirection;
  quantity: number;
  reason: StockMovementReason;
  note: string | null;
};

export interface PiecesRepository {
  listByStore(storeId: string): Promise<PieceRecord[]>;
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

export function createPrismaPiecesRepository(
  prisma: PrismaClient,
): PiecesRepository {
  return {
    listByStore(storeId) {
      return prisma.piece.findMany({
        where: { storeId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
    },

    findById(id) {
      return prisma.piece.findUnique({ where: { id } });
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
          data: { ...data, code: formatPieceCode(pieceSequence) },
        });
      });
    },

    update(id, data) {
      return prisma.piece.update({ where: { id }, data });
    },

    async delete(id) {
      await prisma.piece.delete({ where: { id } });
    },

    listUnsoldByBrand(brandId) {
      return prisma.piece.findMany({
        where: { brandId, status: { not: 'sold' } },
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
        return tx.piece.findUnique({ where: { id: pieceId } });
      });
    },
  };
}
