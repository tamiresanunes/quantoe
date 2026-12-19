import { ConflictError, NotFoundError } from '../../lib/errors.js';
import {
  isForeignKeyViolation,
  isUniqueViolation,
  normalizeName,
  UUID_PATTERN,
} from '../../lib/text.js';
import type {
  CategoriesRepository,
  CategoryRecord,
} from './categories.repository.js';
import type {
  CreateCategoryBody,
  UpdateCategoryBody,
} from './categories.schemas.js';

export type CategoryDto = {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  description: string | null;
};

/** Categorias com que todo usuário começa (as mesmas do app). */
export const DEFAULT_CATEGORIES = [
  'Casacos',
  'Vestidos',
  'Calças',
  'Camisas',
  'Acessórios',
  'Saias',
  'Malhas',
] as const;

const DUPLICATE_MESSAGE = 'Você já cadastrou uma categoria com esse nome.';
const IN_USE_MESSAGE =
  'Esta categoria está vinculada a peças e não pode ser excluída.';

function toDto(category: CategoryRecord): CategoryDto {
  return {
    id: category.id,
    name: category.name,
    icon: category.icon,
    color: category.color,
    description: category.description,
  };
}

export function createCategoriesService(categories: CategoriesRepository) {
  /** Categoria do usuário; de outra pessoa ou inexistente responde 404. */
  async function getOwnedCategory(
    ownerId: string,
    categoryId: string,
  ): Promise<CategoryRecord> {
    const category = UUID_PATTERN.test(categoryId)
      ? await categories.findById(categoryId)
      : null;
    if (!category || category.ownerId !== ownerId) {
      throw new NotFoundError('Categoria não encontrada.');
    }
    return category;
  }

  async function assertNameFree(
    ownerId: string,
    name: string,
    exceptId?: string,
  ): Promise<void> {
    const existing = await categories.findByNormalizedName(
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
      // Duas requisições simultâneas com o mesmo nome: a do banco decide.
      if (isUniqueViolation(error)) throw new ConflictError(DUPLICATE_MESSAGE);
      throw error;
    }
  }

  return {
    getOwnedCategory,

    async createDefaults(ownerId: string): Promise<void> {
      await categories.createMany(
        DEFAULT_CATEGORIES.map((name) => ({
          ownerId,
          name,
          normalizedName: normalizeName(name),
          icon: null,
          color: null,
          description: null,
        })),
      );
    },

    async list(ownerId: string): Promise<CategoryDto[]> {
      return (await categories.listByOwner(ownerId)).map(toDto);
    },

    async get(ownerId: string, categoryId: string): Promise<CategoryDto> {
      return toDto(await getOwnedCategory(ownerId, categoryId));
    },

    async create(
      ownerId: string,
      input: CreateCategoryBody,
    ): Promise<CategoryDto> {
      await assertNameFree(ownerId, input.name);
      const category = await withDuplicateCheck(() =>
        categories.create({
          ownerId,
          name: input.name,
          normalizedName: normalizeName(input.name),
          icon: input.icon ?? null,
          color: input.color ?? null,
          description: input.description || null,
        }),
      );
      return toDto(category);
    },

    async update(
      ownerId: string,
      categoryId: string,
      input: UpdateCategoryBody,
    ): Promise<CategoryDto> {
      await getOwnedCategory(ownerId, categoryId);
      if (input.name !== undefined) {
        await assertNameFree(ownerId, input.name, categoryId);
      }
      const category = await withDuplicateCheck(() =>
        categories.update(categoryId, {
          ...(input.name !== undefined
            ? { name: input.name, normalizedName: normalizeName(input.name) }
            : {}),
          ...(input.icon !== undefined ? { icon: input.icon } : {}),
          ...(input.color !== undefined ? { color: input.color } : {}),
          ...(input.description !== undefined
            ? { description: input.description || null }
            : {}),
        }),
      );
      return toDto(category);
    },

    /** Exclui a categoria se nenhuma peça, em nenhuma loja do usuário, a usa (RF04). */
    async remove(ownerId: string, categoryId: string): Promise<void> {
      await getOwnedCategory(ownerId, categoryId);
      if ((await categories.countPieces(categoryId)) > 0) {
        throw new ConflictError(IN_USE_MESSAGE);
      }
      try {
        await categories.delete(categoryId);
      } catch (error) {
        // Uma peça pode ter sido vinculada entre a contagem e a exclusão.
        if (isForeignKeyViolation(error))
          throw new ConflictError(IN_USE_MESSAGE);
        throw error;
      }
    },
  };
}

export type CategoriesService = ReturnType<typeof createCategoriesService>;
