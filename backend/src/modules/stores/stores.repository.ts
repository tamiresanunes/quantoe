import type { PrismaClient } from '../../lib/prisma.js';

export type StoreRecord = {
  id: string;
  ownerId: string;
  name: string;
  logoUrl: string | null;
  city: string;
  state: string;
  /** Peças ainda não vendidas na loja. */
  pieceCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type CreateStoreData = {
  ownerId: string;
  name: string;
  logoUrl: string | null;
  city: string;
  state: string;
};

export type UpdateStoreData = Partial<Omit<CreateStoreData, 'ownerId'>>;

export interface StoresRepository {
  listByOwner(ownerId: string): Promise<StoreRecord[]>;
  findById(id: string): Promise<StoreRecord | null>;
  create(data: CreateStoreData): Promise<StoreRecord>;
  update(id: string, data: UpdateStoreData): Promise<StoreRecord>;
  delete(id: string): Promise<void>;
}

const storeSelect = {
  id: true,
  ownerId: true,
  name: true,
  logoUrl: true,
  city: true,
  state: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { pieces: { where: { status: { not: 'sold' } } } } },
} as const;

type SelectedStore = Omit<StoreRecord, 'pieceCount'> & {
  _count: { pieces: number };
};

function toRecord({ _count, ...store }: SelectedStore): StoreRecord {
  return { ...store, pieceCount: _count.pieces };
}

export function createPrismaStoresRepository(
  prisma: PrismaClient,
): StoresRepository {
  return {
    async listByOwner(ownerId) {
      const stores = await prisma.store.findMany({
        where: { ownerId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: storeSelect,
      });
      return stores.map(toRecord);
    },

    async findById(id) {
      const store = await prisma.store.findUnique({
        where: { id },
        select: storeSelect,
      });
      return store ? toRecord(store) : null;
    },

    async create(data) {
      return toRecord(await prisma.store.create({ data, select: storeSelect }));
    },

    async update(id, data) {
      return toRecord(
        await prisma.store.update({ where: { id }, data, select: storeSelect }),
      );
    },

    async delete(id) {
      await prisma.store.delete({ where: { id } });
    },
  };
}
