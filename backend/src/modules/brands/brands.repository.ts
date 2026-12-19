import type { PrismaClient } from '../../lib/prisma.js';
import type { BrandTier } from './brand-tiers.js';

export type BrandRecord = {
  id: string;
  /** Nulo para marcas do sistema. */
  ownerId: string | null;
  name: string;
  normalizedName: string;
  tier: BrandTier;
  country: string | null;
  minValueCents: number | null;
  maxValueCents: number | null;
};

export type CreateBrandData = Omit<BrandRecord, 'id'>;
export type UpdateBrandData = Partial<Omit<CreateBrandData, 'ownerId'>>;

export interface BrandsRepository {
  /** Marcas do sistema e as personalizadas do usuário. */
  listVisible(ownerId: string): Promise<BrandRecord[]>;
  findById(id: string): Promise<BrandRecord | null>;
  /** Marca do sistema ou do usuário com o mesmo nome normalizado. */
  findVisibleByNormalizedName(
    ownerId: string,
    normalizedName: string,
  ): Promise<BrandRecord | null>;
  create(data: CreateBrandData): Promise<BrandRecord>;
  update(id: string, data: UpdateBrandData): Promise<BrandRecord>;
  delete(id: string): Promise<void>;
  countPieces(brandId: string): Promise<number>;
}

const brandSelect = {
  id: true,
  ownerId: true,
  name: true,
  normalizedName: true,
  tier: true,
  country: true,
  minValueCents: true,
  maxValueCents: true,
} as const;

export function createPrismaBrandsRepository(
  prisma: PrismaClient,
): BrandsRepository {
  return {
    listVisible(ownerId) {
      return prisma.brand.findMany({
        where: { OR: [{ ownerId: null }, { ownerId }] },
        orderBy: [{ normalizedName: 'asc' }, { id: 'asc' }],
        select: brandSelect,
      });
    },
    findById(id) {
      return prisma.brand.findUnique({ where: { id }, select: brandSelect });
    },
    findVisibleByNormalizedName(ownerId, normalizedName) {
      return prisma.brand.findFirst({
        where: { normalizedName, OR: [{ ownerId: null }, { ownerId }] },
        select: brandSelect,
      });
    },
    create(data) {
      return prisma.brand.create({ data, select: brandSelect });
    },
    update(id, data) {
      return prisma.brand.update({
        where: { id },
        data,
        select: brandSelect,
      });
    },
    async delete(id) {
      await prisma.brand.delete({ where: { id } });
    },
    countPieces(brandId) {
      return prisma.piece.count({ where: { brandId } });
    },
  };
}
