import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { storeService } from '@/services';
import { ImageUploadError } from '@/services/image-upload-error';
import type {
  CreatePieceInput,
  CreateStoreInput,
  MovePieceInput,
  PricingPieceInput,
  QuickPieceInput,
} from '@/services/contracts/store-service';
import type { Store, StorePiece } from '@/types/models';

type StoreDetails = Omit<CreateStoreInput, 'ownerId'>;
type StoreSnapshot = {
  ownerId: string;
  stores: Store[];
  activePieces: StorePiece[];
  error: string | null;
};

type StoreContextValue = {
  stores: Store[];
  activeStore: Store | null;
  activePieces: StorePiece[];
  loading: boolean;
  error: string | null;
  refresh(): Promise<void>;
  createStore(input: StoreDetails): Promise<Store>;
  updateStore(storeId: string, input: StoreDetails): Promise<Store>;
  removeStore(storeId: string): Promise<void>;
  activateStore(storeId: string): Promise<void>;
  createPiece(input: CreatePieceInput): Promise<StorePiece>;
  createQuickPiece(name: string, input: QuickPieceInput): Promise<StorePiece>;
  pricePiece(pieceId: string, input: PricingPieceInput): Promise<StorePiece>;
  updatePiece(pieceId: string, input: CreatePieceInput): Promise<StorePiece>;
  setPiecePrice(pieceId: string, salePrice: number): Promise<StorePiece>;
  movePiece(pieceId: string, input: MovePieceInput): Promise<StorePiece>;
};

const StoreContext = createContext<StoreContextValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [snapshot, setSnapshot] = useState<StoreSnapshot | null>(null);

  async function load(ownerId: string) {
    const stores = await storeService.listByOwner(ownerId);
    const activeStore = stores.find((store) => store.isActive);
    const activePieces = activeStore
      ? await storeService.listPieces(ownerId, activeStore.id)
      : [];
    setSnapshot({ ownerId, stores, activePieces, error: null });
  }

  useEffect(() => {
    if (!user) return;
    let mounted = true;
    const ownerId = user.id;
    async function loadInitial() {
      try {
        const stores = await storeService.listByOwner(ownerId);
        const activeStore = stores.find((store) => store.isActive);
        const activePieces = activeStore
          ? await storeService.listPieces(ownerId, activeStore.id)
          : [];
        if (mounted)
          setSnapshot({ ownerId, stores, activePieces, error: null });
      } catch (cause) {
        if (mounted)
          setSnapshot({
            ownerId,
            stores: [],
            activePieces: [],
            error:
              cause instanceof Error
                ? cause.message
                : 'Não foi possível carregar as lojas.',
          });
      }
    }
    void loadInitial();
    return () => {
      mounted = false;
    };
  }, [user]);

  function ownerId() {
    if (!user) throw new Error('Entre na sua conta para acessar as lojas.');
    return user.id;
  }

  async function refresh() {
    await load(ownerId());
  }
  /**
   * Salva e recarrega a lista. Se só a imagem falhar, o registro já existe:
   * recarrega do mesmo jeito e repassa o aviso para a tela.
   */
  async function saveAndReload<T>(id: string, save: Promise<T>) {
    try {
      const saved = await save;
      await load(id);
      return saved;
    } catch (cause) {
      if (cause instanceof ImageUploadError) await load(id);
      throw cause;
    }
  }
  async function createStore(input: StoreDetails) {
    const id = ownerId();
    return saveAndReload(id, storeService.create({ ...input, ownerId: id }));
  }
  async function updateStore(storeId: string, input: StoreDetails) {
    const id = ownerId();
    return saveAndReload(id, storeService.update(id, storeId, input));
  }
  async function removeStore(storeId: string) {
    const id = ownerId();
    await storeService.remove(id, storeId);
    await load(id);
  }
  async function activateStore(storeId: string) {
    const id = ownerId();
    await storeService.setActive(id, storeId);
    await load(id);
  }
  async function createPiece(input: CreatePieceInput) {
    const id = ownerId();
    const storeId = stores.find((store) => store.isActive)?.id;
    if (!storeId)
      throw new Error('Selecione uma loja antes de cadastrar a peça.');
    return saveAndReload(id, storeService.createPiece(id, storeId, input));
  }
  async function createQuickPiece(name: string, input: QuickPieceInput) {
    const id = ownerId();
    const storeId = stores.find((store) => store.isActive)?.id;
    if (!storeId) throw new Error('Selecione uma loja antes de precificar.');
    const created = await storeService.createQuickPiece(
      id,
      storeId,
      name,
      input,
    );
    await load(id);
    return created;
  }
  async function pricePiece(pieceId: string, input: PricingPieceInput) {
    const id = ownerId();
    const storeId = stores.find((store) => store.isActive)?.id;
    if (!storeId) throw new Error('Selecione uma loja antes de precificar.');
    const updated = await storeService.pricePiece(id, storeId, pieceId, input);
    await load(id);
    return updated;
  }
  async function updatePiece(pieceId: string, input: CreatePieceInput) {
    const id = ownerId();
    const storeId = stores.find((store) => store.isActive)?.id;
    if (!storeId) throw new Error('Selecione uma loja antes de editar a peça.');
    return saveAndReload(
      id,
      storeService.updatePiece(id, storeId, pieceId, input),
    );
  }
  async function setPiecePrice(pieceId: string, salePrice: number) {
    const id = ownerId();
    const storeId = stores.find((store) => store.isActive)?.id;
    if (!storeId) throw new Error('Selecione uma loja antes de precificar.');
    const updated = await storeService.setPiecePrice(
      id,
      storeId,
      pieceId,
      salePrice,
    );
    await load(id);
    return updated;
  }
  async function movePiece(pieceId: string, input: MovePieceInput) {
    const id = ownerId();
    const storeId = stores.find((store) => store.isActive)?.id;
    if (!storeId) throw new Error('Selecione uma loja antes de movimentar.');
    const updated = await storeService.movePiece(id, storeId, pieceId, input);
    await load(id);
    return updated;
  }

  const current = snapshot?.ownerId === user?.id ? snapshot : null;
  const stores = current?.stores ?? [];
  const activeStore = stores.find((store) => store.isActive) ?? null;

  return (
    <StoreContext.Provider
      value={{
        stores,
        activeStore,
        activePieces: current?.activePieces ?? [],
        loading: !!user && !current,
        error: current?.error ?? null,
        refresh,
        createStore,
        updateStore,
        removeStore,
        activateStore,
        createPiece,
        createQuickPiece,
        pricePiece,
        updatePiece,
        setPiecePrice,
        movePiece,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStores() {
  const context = useContext(StoreContext);
  if (!context)
    throw new Error('useStores deve ser usado dentro de StoreProvider.');
  return context;
}
