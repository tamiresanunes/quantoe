import type { Brand, BrandTier } from '@/features/brands/brand-types';
import { ApiError, apiRequest } from '@/services/api/api-client';
import { fromCents, toCents } from '@/services/api/money';
import {
  CategoryNameError,
  type BrandService,
  type CategoryService,
} from '@/services/contracts/catalog-service';
import type { Category, CategoryIcon } from '@/types/models';

type CategoryDto = {
  id: string;
  name: string;
  icon: CategoryIcon | null;
  color: string | null;
  description: string | null;
};

type BrandDto = {
  id: string;
  name: string;
  tier: BrandTier;
  country: string | null;
  minValueCents: number | null;
  maxValueCents: number | null;
  isSystem: boolean;
};

function toCategory(dto: CategoryDto): Category {
  return {
    id: dto.id,
    name: dto.name,
    ...(dto.icon ? { icon: dto.icon } : {}),
    ...(dto.color ? { color: dto.color } : {}),
    ...(dto.description ? { description: dto.description } : {}),
  };
}

function toBrand(dto: BrandDto): Brand {
  return {
    id: dto.id,
    name: dto.name,
    tier: dto.tier,
    isSystem: dto.isSystem,
    ...(dto.minValueCents !== null
      ? { minValue: fromCents(dto.minValueCents) }
      : {}),
    ...(dto.maxValueCents !== null
      ? { maxValue: fromCents(dto.maxValueCents) }
      : {}),
    ...(dto.country ? { country: dto.country } : {}),
  };
}

/** Nome repetido (409) ou inválido vira erro do campo nome. */
async function withNameErrors<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (cause) {
    if (
      cause instanceof ApiError &&
      (cause.status === 409 ||
        cause.fields.some((field) => field.field === 'name'))
    ) {
      throw new CategoryNameError(cause.message);
    }
    throw cause;
  }
}

export const apiCategoryService: CategoryService = {
  async list() {
    const { categories } = await apiRequest<{ categories: CategoryDto[] }>(
      '/categories',
    );
    return categories.map(toCategory);
  },
  async create(_ownerId, input) {
    const { category } = await withNameErrors(
      apiRequest<{ category: CategoryDto }>('/categories', {
        method: 'POST',
        body: {
          name: input.name,
          icon: input.icon,
          color: input.color,
          description: input.description.trim() || null,
        },
      }),
    );
    return toCategory(category);
  },
  async update(_ownerId, categoryId, name) {
    const { category } = await withNameErrors(
      apiRequest<{ category: CategoryDto }>(
        `/categories/${encodeURIComponent(categoryId)}`,
        { method: 'PATCH', body: { name } },
      ),
    );
    return toCategory(category);
  },
  async remove(_ownerId, categoryId) {
    await apiRequest<void>(`/categories/${encodeURIComponent(categoryId)}`, {
      method: 'DELETE',
    });
  },
};

function brandBody(input: Parameters<BrandService['create']>[1]) {
  return {
    name: input.name,
    tier: input.tier,
    country: input.country,
    minValueCents: toCents(input.minValue),
    maxValueCents: toCents(input.maxValue),
  };
}

export const apiBrandService: BrandService = {
  async list() {
    const { brands } = await apiRequest<{ brands: BrandDto[] }>('/brands');
    return brands.map(toBrand);
  },
  async create(_ownerId, input) {
    const { brand } = await apiRequest<{ brand: BrandDto }>('/brands', {
      method: 'POST',
      body: brandBody(input),
    });
    return toBrand(brand);
  },
  async update(_ownerId, brandId, input) {
    const { brand } = await apiRequest<{ brand: BrandDto }>(
      `/brands/${encodeURIComponent(brandId)}`,
      { method: 'PATCH', body: brandBody(input) },
    );
    return toBrand(brand);
  },
  async remove(_ownerId, brandId) {
    await apiRequest<void>(`/brands/${encodeURIComponent(brandId)}`, {
      method: 'DELETE',
    });
  },
};
