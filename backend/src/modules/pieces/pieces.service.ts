import { civilDateToDate, dateToCivilDate } from '../../lib/civil-date.js';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../lib/errors.js';
import { UUID_PATTERN } from '../../lib/text.js';
import type { BrandRecord } from '../brands/brands.repository.js';
import type { BrandsService } from '../brands/brands.service.js';
import type { CategoriesService } from '../categories/categories.service.js';
import type { ImageDiscarder } from '../images/images.service.js';
import {
  calculatePricing,
  finalAppreciationPercent,
  type PricingResult,
} from '../pricing/pricing.js';
import type { StoresService } from '../stores/stores.service.js';
import type { PieceStatus, StockMovementReason } from './piece-enums.js';
import type {
  PieceRecord,
  PiecesRepository,
  StockMovementRecord,
} from './pieces.repository.js';
import type {
  CreatePieceBody,
  ListPiecesQuery,
  MovementBody,
  PricingPreviewBody,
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

/** Cálculo da peça com o preço final escolhido pela usuária. */
export type PiecePricingDto = PricingResult & {
  acquisitionPriceCents: number;
  finalPriceCents: number | null;
  /** Lucro com o preço final (preço final − aquisição). */
  finalProfitCents: number | null;
  /** Valorização real do preço final; null quando o custo é zero. */
  finalPercent: number | null;
};

const MAX_QUANTITY = 999_999;

export function pieceToDto(piece: PieceRecord): PieceDto {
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
  /** Apaga do Storage a foto substituída e a de peças excluídas. */
  images?: ImageDiscarder;
};

export function createPiecesService({
  pieces,
  stores,
  categories,
  brands,
  images,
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

  /**
   * Categoria e marca precisam poder ser usadas pelo dono da loja.
   * Devolve a marca, quando informada, para o cálculo do preço.
   */
  async function assertReferences(
    ownerId: string,
    refs: { categoryId?: string; brandId?: string },
  ): Promise<BrandRecord | undefined> {
    const details: { field: string; message: string }[] = [];
    let brand: BrandRecord | undefined;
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
      brand = await brands
        .getUsableBrand(ownerId, refs.brandId)
        .catch((error: unknown) => {
          if (!(error instanceof NotFoundError)) throw error;
          details.push({ field: 'brandId', message: 'Marca não encontrada.' });
          return undefined;
        });
    }
    if (details.length > 0) throw new ValidationError(details);
    return brand;
  }

  /** Cálculo com os dados atuais da peça e a classificação atual da marca. */
  async function pricingFor(
    ownerId: string,
    piece: PieceRecord,
  ): Promise<PricingResult> {
    const brand = await brands.getUsableBrand(ownerId, piece.brandId);
    return calculatePricing({
      acquisitionPriceCents: piece.acquisitionPriceCents,
      brandTier: brand.tier,
      condition: piece.condition,
      style: piece.style,
    });
  }

  function pricingDto(
    piece: PieceRecord,
    pricing: PricingResult,
  ): PiecePricingDto {
    const final = piece.finalPriceCents;
    return {
      ...pricing,
      acquisitionPriceCents: piece.acquisitionPriceCents,
      finalPriceCents: final,
      finalProfitCents:
        final === null ? null : final - piece.acquisitionPriceCents,
      finalPercent:
        final === null
          ? null
          : finalAppreciationPercent(piece.acquisitionPriceCents, final),
    };
  }

  return {
    getOwnedPiece,

    /** Peças da loja, com os filtros do estoque (RF10) aplicados juntos. */
    async list(
      ownerId: string,
      storeId: string,
      query: Partial<ListPiecesQuery> = {},
    ): Promise<PieceDto[]> {
      await stores.getOwnedStore(ownerId, storeId);
      const found = await pieces.listByStore(storeId, {
        search: query.search || undefined,
        categoryIds: query.categoryId,
        brandIds: query.brandId,
        conditions: query.condition,
        statuses: query.status,
        minPriceCents: query.minPriceCents,
        maxPriceCents: query.maxPriceCents,
        sort: query.sort,
      });
      return found.map(pieceToDto);
    },

    async get(
      ownerId: string,
      storeId: string,
      pieceId: string,
    ): Promise<PieceDetailDto> {
      const piece = await getOwnedPiece(ownerId, storeId, pieceId);
      const movements = await pieces.listMovements(piece.id);
      return { ...pieceToDto(piece), movements: movements.map(movementToDto) };
    },

    async create(
      ownerId: string,
      storeId: string,
      input: CreatePieceBody,
    ): Promise<PieceDto> {
      await stores.getOwnedStore(ownerId, storeId);
      const brand = (await assertReferences(ownerId, input)) as BrandRecord;
      const { suggestedPriceCents } = calculatePricing({
        acquisitionPriceCents: input.acquisitionPriceCents,
        brandTier: brand.tier,
        condition: input.condition,
        style: input.style,
      });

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
        suggestedPriceCents,
        finalPriceCents: input.finalPriceCents ?? suggestedPriceCents,
      });
      return pieceToDto(piece);
    },

    async update(
      ownerId: string,
      storeId: string,
      pieceId: string,
      input: UpdatePieceBody,
    ): Promise<PieceDto> {
      const current = await getOwnedPiece(ownerId, storeId, pieceId);
      const newBrand = await assertReferences(ownerId, input);

      // A sugestão acompanha os critérios; o preço final é escolha da usuária
      // e só muda pela rota de preço.
      const criteriaChanged =
        input.brandId !== undefined ||
        input.condition !== undefined ||
        input.style !== undefined ||
        input.acquisitionPriceCents !== undefined;
      const suggestion = criteriaChanged
        ? calculatePricing({
            acquisitionPriceCents:
              input.acquisitionPriceCents ?? current.acquisitionPriceCents,
            brandTier: (
              newBrand ??
              (await brands.getUsableBrand(ownerId, current.brandId))
            ).tier,
            condition: input.condition ?? current.condition,
            style: input.style ?? current.style,
          }).suggestedPriceCents
        : undefined;

      const { acquisitionDate, ...rest } = input;
      const changes = Object.fromEntries(
        Object.entries(rest).filter(([, value]) => value !== undefined),
      );
      const piece = await pieces.update(pieceId, {
        ...changes,
        ...(suggestion !== undefined
          ? { suggestedPriceCents: suggestion }
          : {}),
        ...(acquisitionDate !== undefined
          ? { acquisitionDate: civilDateToDate(acquisitionDate) }
          : {}),
      });
      if (current.photoUrl !== piece.photoUrl) {
        await images?.discard(ownerId, [current.photoUrl]);
      }
      return pieceToDto(piece);
    },

    async setStatus(
      ownerId: string,
      storeId: string,
      pieceId: string,
      status: PieceStatus,
    ): Promise<PieceDto> {
      await getOwnedPiece(ownerId, storeId, pieceId);
      return pieceToDto(await pieces.update(pieceId, { status }));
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
      return {
        ...pieceToDto(updated),
        movements: movements.map(movementToDto),
      };
    },

    /** Simula o preço antes do cadastro, com uma marca que a usuária pode usar. */
    async preview(
      ownerId: string,
      input: PricingPreviewBody,
    ): Promise<PricingResult> {
      const brand = (await assertReferences(ownerId, {
        brandId: input.brandId,
      })) as BrandRecord;
      return calculatePricing({
        acquisitionPriceCents: input.acquisitionPriceCents,
        brandTier: brand.tier,
        condition: input.condition,
        style: input.style,
      });
    },

    async getPricing(
      ownerId: string,
      storeId: string,
      pieceId: string,
    ): Promise<PiecePricingDto> {
      const piece = await getOwnedPiece(ownerId, storeId, pieceId);
      return pricingDto(piece, await pricingFor(ownerId, piece));
    },

    /** Grava o preço final escolhido e atualiza a sugestão junto. */
    async setFinalPrice(
      ownerId: string,
      storeId: string,
      pieceId: string,
      finalPriceCents: number,
    ): Promise<PieceDto & { pricing: PiecePricingDto }> {
      const current = await getOwnedPiece(ownerId, storeId, pieceId);
      const pricing = await pricingFor(ownerId, current);
      const piece = await pieces.update(pieceId, {
        finalPriceCents,
        suggestedPriceCents: pricing.suggestedPriceCents,
      });
      return { ...pieceToDto(piece), pricing: pricingDto(piece, pricing) };
    },

    /**
     * Recalcula a sugestão das peças não vendidas de uma marca depois que a
     * classificação dela mudou. Os preços finais não são alterados.
     */
    async recalculateBrand(brand: BrandRecord): Promise<void> {
      const affected = await pieces.listUnsoldByBrand(brand.id);
      await pieces.setSuggestedPrices(
        affected.map((piece) => ({
          id: piece.id,
          suggestedPriceCents: calculatePricing({
            acquisitionPriceCents: piece.acquisitionPriceCents,
            brandTier: brand.tier,
            condition: piece.condition,
            style: piece.style,
          }).suggestedPriceCents,
        })),
      );
    },

    /** Exclui a peça e seu histórico de movimentações. */
    async remove(
      ownerId: string,
      storeId: string,
      pieceId: string,
    ): Promise<void> {
      const piece = await getOwnedPiece(ownerId, storeId, pieceId);
      await pieces.delete(pieceId);
      await images?.discard(ownerId, [piece.photoUrl]);
    },
  };
}

export type PiecesService = ReturnType<typeof createPiecesService>;
