import type { PrismaClient } from '../../lib/prisma.js';

export type CategoryRecord = {
  id: string;
  ownerId: string;
  name: string;
  normalizedName: string;
  icon: string | null;
  color: string | null;
  description: string | null;
  createdAt: Date;
};

export type CreateCategoryData = Omit<CategoryRecord, 'id' | 'createdAt'>;
export type UpdateCategoryData = Partial<Omit<CreateCategoryData, 'ownerId'>>;

export interface CategoriesRepository {
  listByOwner(ownerId: string): Promise<CategoryRecord[]>;
  findById(id: string): Promise<CategoryRecord | null>;
  findByNormalizedName(
    ownerId: string,
    normalizedName: string,
  ): Promise<CategoryRecord | null>;
  create(data: CreateCategoryData): Promise<CategoryRecord>;
  /** Cria várias categorias, ignorando nomes que o usuário já tem. */
  createMany(data: CreateCategoryData[]): Promise<void>;
  update(id: string, data: UpdateCategoryData): Promise<CategoryRecord>;
  delete(id: string): Promise<void>;
  /** Peças (em qualquer loja) que usam a categoria. */
  countPieces(categoryId: string): Promise<number>;
}

const categorySelect = {
  id: true,
  ownerId: true,
  name: true,
  normalizedName: true,
  icon: true,
  color: true,
  description: true,
  createdAt: true,
} as const;

export function createPrismaCategoriesRepository(
  prisma: PrismaClient,
): CategoriesRepository {
  return {
    listByOwner(ownerId) {
      return prisma.category.findMany({
        where: { ownerId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: categorySelect,
      });
    },
    findById(id) {
      return prisma.category.findUnique({
        where: { id },
        select: categorySelect,
      });
    },
    findByNormalizedName(ownerId, normalizedName) {
      return prisma.category.findUnique({
        where: { ownerId_normalizedName: { ownerId, normalizedName } },
        select: categorySelect,
      });
    },
    create(data) {
      return prisma.category.create({ data, select: categorySelect });
    },
    async createMany(data) {
      await prisma.category.createMany({ data, skipDuplicates: true });
    },
    update(id, data) {
      return prisma.category.update({
        where: { id },
        data,
        select: categorySelect,
      });
    },
    async delete(id) {
      await prisma.category.delete({ where: { id } });
    },
    countPieces(categoryId) {
      return prisma.piece.count({ where: { categoryId } });
    },
  };
}
