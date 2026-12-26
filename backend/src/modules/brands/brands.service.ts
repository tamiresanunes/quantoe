import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../lib/errors.js';
import {
  isForeignKeyViolation,
  isUniqueViolation,
  normalizeName,
  UUID_PATTERN,
} from '../../lib/text.js';
import {
  BRAND_TIER_POINTS,
  DEFAULT_BRAND_TIER,
  type BrandTier,
} from './brand-tiers.js';
import type { BrandRecord, BrandsRepository } from './brands.repository.js';
import type {
  CreateBrandBody,
  ListBrandsQuery,
  UpdateBrandBody,
} from './brands.schemas.js';

export type BrandDto = {
  id: string;
  name: string;
  tier: BrandTier;
  /** Pontos da classificação no índice de valorização. */
  points: number;
  isSystem: boolean;
  country: string | null;
  minValueCents: number | null;
  maxValueCents: number | null;
};

const DUPLICATE_MESSAGE = 'Esta marca já está cadastrada.';
const IN_USE_MESSAGE =
  'Esta marca está vinculada a peças e não pode ser excluída.';

function toDto(brand: BrandRecord): BrandDto {
  return {
    id: brand.id,
    name: brand.name,
    tier: brand.tier,
    points: BRAND_TIER_POINTS[brand.tier],
    isSystem: brand.ownerId === null,
    country: brand.country,
    minValueCents: brand.minValueCents,
    maxValueCents: brand.maxValueCents,
  };
}

export type BrandsServiceHooks = {
  /** Chamado depois que a classificação de uma marca personalizada muda. */
  onTierChanged?: (brand: BrandRecord) => Promise<void>;
};

export function createBrandsService(
  brands: BrandsRepository,
  hooks: BrandsServiceHooks = {},
) {
  /**
   * Marca que o usuário pode usar em peças: do sistema ou criada por ele.
   * Marcas personalizadas de outras pessoas respondem 404.
   */
  async function getUsableBrand(
    ownerId: string,
    brandId: string,
  ): Promise<BrandRecord> {
    const brand = UUID_PATTERN.test(brandId)
      ? await brands.findById(brandId)
      : null;
    if (!brand || (brand.ownerId !== null && brand.ownerId !== ownerId)) {
      throw new NotFoundError('Marca não encontrada.');
    }
    return brand;
  }

  /** Marca personalizada do usuário; marcas do sistema não podem ser alteradas. */
  async function getEditableBrand(
    ownerId: string,
    brandId: string,
  ): Promise<BrandRecord> {
    const brand = await getUsableBrand(ownerId, brandId);
    if (brand.ownerId === null) {
      throw new ForbiddenError(
        'Marcas do sistema não podem ser alteradas ou excluídas.',
      );
    }
    return brand;
  }

  async function assertNameFree(
    ownerId: string,
    name: string,
    exceptId?: string,
  ): Promise<void> {
    const existing = await brands.findVisibleByNormalizedName(
      ownerId,
      normalizeName(name),
    );
    if (existing && existing.id !== exceptId) {
      throw new ConflictError(DUPLICATE_MESSAGE);
    }
  }

  async function withDuplicateCheck<T>(operation: () => Promise<T>) {
    try {
      return await operation();
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictError(DUPLICATE_MESSAGE);
      throw error;
    }
  }

  return {
    getUsableBrand,

    async list(
      ownerId: string,
      query: ListBrandsQuery = {},
    ): Promise<BrandDto[]> {
      const search = query.search ? normalizeName(query.search) : '';
      return (await brands.listVisible(ownerId))
        .filter((brand) => !search || brand.normalizedName.includes(search))
        .filter((brand) => !query.tier || brand.tier === query.tier)
        .map(toDto);
    },

    async get(ownerId: string, brandId: string): Promise<BrandDto> {
      return toDto(await getUsableBrand(ownerId, brandId));
    },

    async create(ownerId: string, input: CreateBrandBody): Promise<BrandDto> {
      await assertNameFree(ownerId, input.name);
      const brand = await withDuplicateCheck(() =>
        brands.create({
          ownerId,
          name: input.name,
          normalizedName: normalizeName(input.name),
          tier: (input.tier as BrandTier | undefined) ?? DEFAULT_BRAND_TIER,
          country: input.country,
          minValueCents: input.minValueCents,
          maxValueCents: input.maxValueCents,
        }),
      );
      return toDto(brand);
    },

    async update(
      ownerId: string,
      brandId: string,
      input: UpdateBrandBody,
    ): Promise<BrandDto> {
      const current = await getEditableBrand(ownerId, brandId);
      if (input.name !== undefined) {
        await assertNameFree(ownerId, input.name, brandId);
      }

      const minValueCents = input.minValueCents ?? current.minValueCents;
      const maxValueCents = input.maxValueCents ?? current.maxValueCents;
      if (
        minValueCents !== null &&
        maxValueCents !== null &&
        minValueCents > maxValueCents
      ) {
        throw new ValidationError([
          {
            field: 'maxValueCents',
            message: 'O valor mínimo não pode ser maior que o máximo.',
          },
        ]);
      }

      const brand = await withDuplicateCheck(() =>
        brands.update(brandId, {
          ...(input.name !== undefined
            ? { name: input.name, normalizedName: normalizeName(input.name) }
            : {}),
          ...(input.tier !== undefined
            ? { tier: input.tier as BrandTier }
            : {}),
          ...(input.country !== undefined ? { country: input.country } : {}),
          ...(input.minValueCents !== undefined
            ? { minValueCents: input.minValueCents }
            : {}),
          ...(input.maxValueCents !== undefined
            ? { maxValueCents: input.maxValueCents }
            : {}),
        }),
      );
      if (brand.tier !== current.tier) await hooks.onTierChanged?.(brand);
      return toDto(brand);
    },

    async remove(ownerId: string, brandId: string): Promise<void> {
      await getEditableBrand(ownerId, brandId);
      if ((await brands.countPieces(brandId)) > 0) {
        throw new ConflictError(IN_USE_MESSAGE);
      }
      try {
        await brands.delete(brandId);
      } catch (error) {
        if (isForeignKeyViolation(error))
          throw new ConflictError(IN_USE_MESSAGE);
        throw error;
      }
    },
  };
}

export type BrandsService = ReturnType<typeof createBrandsService>;
