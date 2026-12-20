import type { Brand, BrandTier } from '@/features/brands/brand-types';
import type { Category, CategoryIcon, ID } from '@/types/models';

export type CreateCategoryInput = {
  name: string;
  icon: CategoryIcon;
  color: string;
  /** Só usado nos dados simulados; na API o mínimo é configurado por loja. */
  minimumStock: number;
  description: string;
};

/** Erro no nome da categoria, para a tela mostrar junto ao campo. */
export class CategoryNameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CategoryNameError';
  }
}

export interface CategoryService {
  list(ownerId: ID): Promise<Category[]>;
  create(ownerId: ID, input: CreateCategoryInput): Promise<Category>;
  update(ownerId: ID, categoryId: ID, name: string): Promise<Category>;
  remove(ownerId: ID, categoryId: ID): Promise<void>;
}

export type BrandInput = {
  name: string;
  tier: BrandTier;
  /** Valores em reais. */
  minValue: number;
  maxValue: number;
  country: string;
};

export interface BrandService {
  list(ownerId: ID): Promise<Brand[]>;
  create(ownerId: ID, input: BrandInput): Promise<Brand>;
  update(ownerId: ID, brandId: ID, input: BrandInput): Promise<Brand>;
  remove(ownerId: ID, brandId: ID): Promise<void>;
}
