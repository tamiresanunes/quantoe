import { civilDateToDate, dateToCivilDate } from '../../lib/civil-date.js';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../lib/errors.js';
import { UUID_PATTERN } from '../../lib/text.js';
import type { BrandsService } from '../brands/brands.service.js';
import type { CategoriesService } from '../categories/categories.service.js';
import type { StoresService } from '../stores/stores.service.js';
import type { PieceStatus, StockMovementReason } from './piece-enums.js';
import type {
  PieceRecord,
  PiecesRepository,
  StockMovementRecord,
} from './pieces.repository.js';
import type {
  CreatePieceBody,
  MovementBody,
  UpdatePieceBody,
} from './pieces.schemas.js';

export type PieceDto = Omit<
  PieceRecord,
  'acquisitionDate' | 'createdAt' | 'updatedAt'
> & {
  acquisitionDate: string;
  createdAt: string;
  updatedAt: string;
};

export type StockMovementDto = Omit<StockMovementRecord, 'createdAt'> & {
  createdAt: string;
};

export type PieceDetailDto = PieceDto & { movements: StockMovementDto[] };

const MAX_QUANTITY = 999_999;

function toDto(piece: PieceRecord): PieceDto {
  return {
    ...piece,
    acquisitionDate: dateToCivilDate(piece.acquisitionDate),
    createdAt: piece.createdAt.toISOString(),
    updatedAt: piece.updatedAt.toISOString(),
  };
}

function movementToDto(movement: StockMovementRecord): StockMovementDto {
  return { ...movement, createdAt: movement.createdAt.toISOString() };
}

/** Mesma regra do app: venda que zera o saldo marca como vendida; entrada reabre. */
export function statusAfterMovement(
  current: PieceStatus,
  direction: 'in' | 'out',
  reason: StockMovementReason,
  nextQuantity: number,
): PieceStatus {
  if (direction === 'in' && current === 'sold') return 'available';
  if (direction === 'out' && reason === 'sale' && nextQuantity === 0) {
    return 'sold';
  }
  return current;
}

export type PiecesServiceDeps = {
  pieces: PiecesRepository;
  stores: StoresService;
  categories: CategoriesService;
  brands: BrandsService;
};

export function createPiecesService({
  pieces,
  stores,
  categories,
  brands,
}: PiecesServiceDeps) {
  /**
   * Peça da loja informada, que precisa ser do usuário. Peça de outra loja,
   * de outra pessoa ou inexistente responde 404.
   */
  async function getOwnedPiece(
    ownerId: string,
    storeId: string,
    pieceId: string,
  ): Promise<PieceRecord> {
    await stores.getOwnedStore(ownerId, storeId);
    const piece = UUID_PATTERN.test(pieceId)
      ? await pieces.findById(pieceId)
      : null;
    if (!piece || piece.storeId !== storeId) {
      throw new NotFoundError('Peça não encontrada nesta loja.');
    }
    return piece;
  }

  /** Categoria e marca precisam poder ser usadas pelo dono da loja. */
  async function assertReferences(
    ownerId: string,
    refs: { categoryId?: string; brandId?: string },
  ): Promise<void> {
    const details: { field: string; message: string }[] = [];
    if (refs.categoryId !== undefined) {
      await categories
        .getOwnedCategory(ownerId, refs.categoryId)
        .catch((error: unknown) => {
          if (!(error instanceof NotFoundError)) throw error;
          details.push({
            field: 'categoryId',
            message: 'Categoria não encontrada.',
          });
        });
    }
    if (refs.brandId !== undefined) {
      await brands
        .getUsableBrand(ownerId, refs.brandId)
        .catch((error: unknown) => {
          if (!(error instanceof NotFoundError)) throw error;
          details.push({ field: 'brandId', message: 'Marca não encontrada.' });
        });
    }
    if (details.length > 0) throw new ValidationError(details);
  }

  return {
    getOwnedPiece,

    async list(ownerId: string, storeId: string): Promise<PieceDto[]> {
      await stores.getOwnedStore(ownerId, storeId);
      return (await pieces.listByStore(storeId)).map(toDto);
    },

    async get(
      ownerId: string,
      storeId: string,
      pieceId: string,
    ): Promise<PieceDetailDto> {
      const piece = await getOwnedPiece(ownerId, storeId, pieceId);
      const movements = await pieces.listMovements(piece.id);
      return { ...toDto(piece), movements: movements.map(movementToDto) };
    },

    async create(
      ownerId: string,
      storeId: string,
      input: CreatePieceBody,
    ): Promise<PieceDto> {
      await stores.getOwnedStore(ownerId, storeId);
      await assertReferences(ownerId, input);

      const piece = await pieces.create(ownerId, {
        storeId,
        categoryId: input.categoryId,
        brandId: input.brandId,
        name: input.name,
        size: input.size ?? null,
        photoUrl: input.photoUrl ?? null,
        condition: input.condition,
        style: input.style,
        acquisitionPriceCents: input.acquisitionPriceCents,
        acquisitionPlace: input.acquisitionPlace ?? null,
        acquisitionDate: civilDateToDate(input.acquisitionDate),
        collection: input.collection ?? null,
        notes: input.notes ?? null,
        quantity: input.quantity,
        status: input.status,
      });
      return toDto(piece);
    },

    async update(
      ownerId: string,
      storeId: string,
      pieceId: string,
      input: UpdatePieceBody,
    ): Promise<PieceDto> {
      await getOwnedPiece(ownerId, storeId, pieceId);
      await assertReferences(ownerId, input);

      const { acquisitionDate, ...rest } = input;
      const changes = Object.fromEntries(
        Object.entries(rest).filter(([, value]) => value !== undefined),
      );
      const piece = await pieces.update(pieceId, {
        ...changes,
        ...(acquisitionDate !== undefined
          ? { acquisitionDate: civilDateToDate(acquisitionDate) }
          : {}),
      });
      return toDto(piece);
    },

    async setStatus(
      ownerId: string,
      storeId: string,
      pieceId: string,
      status: PieceStatus,
    ): Promise<PieceDto> {
      await getOwnedPiece(ownerId, storeId, pieceId);
      return toDto(await pieces.update(pieceId, { status }));
    },

    async move(
      ownerId: string,
      storeId: string,
      pieceId: string,
      input: MovementBody,
    ): Promise<PieceDetailDto> {
      const piece = await getOwnedPiece(ownerId, storeId, pieceId);
      const reason = input.reason as StockMovementReason;
      const nextQuantity =
        piece.quantity +
        (input.direction === 'in' ? input.quantity : -input.quantity);

      if (nextQuantity < 0) {
        throw new ValidationError([
          {
            field: 'quantity',
            message: 'A saída não pode superar o saldo atual.',
          },
        ]);
      }
      if (nextQuantity > MAX_QUANTITY) {
        throw new ValidationError([
          {
            field: 'quantity',
            message: 'O saldo não pode superar 999.999 unidades.',
          },
        ]);
      }

      const updated = await pieces.applyMovement(
        piece.id,
        piece.quantity,
        {
          quantity: nextQuantity,
          status: statusAfterMovement(
            piece.status,
            input.direction,
            reason,
            nextQuantity,
          ),
        },
        {
          direction: input.direction,
          quantity: input.quantity,
          reason,
          note: input.note ?? null,
        },
      );
      if (!updated) {
        throw new ConflictError(
          'O saldo desta peça mudou enquanto você registrava a movimentação. Confira e tente de novo.',
        );
      }

      const movements = await pieces.listMovements(piece.id);
      return { ...toDto(updated), movements: movements.map(movementToDto) };
    },

    /** Exclui a peça e seu histórico de movimentações. */
    async remove(
      ownerId: string,
      storeId: string,
      pieceId: string,
    ): Promise<void> {
      await getOwnedPiece(ownerId, storeId, pieceId);
      await pieces.delete(pieceId);
    },
  };
}

export type PiecesService = ReturnType<typeof createPiecesService>;
