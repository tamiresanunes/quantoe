import { NotFoundError } from '../../lib/errors.js';
import type { CreateStoreBody, UpdateStoreBody } from './stores.schemas.js';
import type { StoreRecord, StoresRepository } from './stores.repository.js';

export type StoreDto = {
  id: string;
  ownerId: string;
  name: string;
  logoUrl: string | null;
  city: string;
  state: string;
  pieceCount: number;
  createdAt: string;
};

function toDto(store: StoreRecord): StoreDto {
  return {
    id: store.id,
    ownerId: store.ownerId,
    name: store.name,
    logoUrl: store.logoUrl,
    city: store.city,
    state: store.state,
    pieceCount: store.pieceCount,
    createdAt: store.createdAt.toISOString(),
  };
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createStoresService(stores: StoresRepository) {
  /**
   * Carrega a loja garantindo que pertence ao usuário. Lojas de outros
   * proprietários respondem 404, sem revelar que existem.
   * Use em todo módulo que recebe um `storeId` (peças, preferências, alertas...).
   */
  async function getOwnedStore(
    ownerId: string,
    storeId: string,
  ): Promise<StoreRecord> {
    const store = UUID_PATTERN.test(storeId)
      ? await stores.findById(storeId)
      : null;
    if (!store || store.ownerId !== ownerId) {
      throw new NotFoundError('Loja não encontrada.');
    }
    return store;
  }

  return {
    getOwnedStore,

    async list(ownerId: string): Promise<StoreDto[]> {
      return (await stores.listByOwner(ownerId)).map(toDto);
    },

    async get(ownerId: string, storeId: string): Promise<StoreDto> {
      return toDto(await getOwnedStore(ownerId, storeId));
    },

    async create(ownerId: string, input: CreateStoreBody): Promise<StoreDto> {
      const store = await stores.create({
        ownerId,
        name: input.name,
        logoUrl: input.logoUrl ?? null,
        city: input.city,
        state: input.state,
      });
      return toDto(store);
    },

    async update(
      ownerId: string,
      storeId: string,
      input: UpdateStoreBody,
    ): Promise<StoreDto> {
      await getOwnedStore(ownerId, storeId);
      return toDto(
        await stores.update(storeId, {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
          ...(input.state !== undefined ? { state: input.state } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
        }),
      );
    },

    /** Exclui a loja e, em cascata, suas peças e preferências. */
    async remove(ownerId: string, storeId: string): Promise<void> {
      await getOwnedStore(ownerId, storeId);
      await stores.delete(storeId);
    },
  };
}

export type StoresService = ReturnType<typeof createStoresService>;
