import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  defaultStockPreferences,
  stockCategories,
  type StockPreferences,
} from '@/features/stores/stock-preferences';
import { apiRequest } from '@/services/api/api-client';
import { syncImage, withImage } from '@/services/api/api-images';
import { fromCents, toCents } from '@/services/api/money';
import type {
  CreatePieceInput,
  StoreService,
} from '@/services/contracts/store-service';
import type {
  PieceCondition,
  PieceStatus,
  PieceStyle,
  Store,
  StorePiece,
} from '@/types/models';

type StoreDto = {
  id: string;
  ownerId: string;
  name: string;
  logoUrl: string | null;
  city: string;
  state: string;
  pieceCount: number;
};

type PieceDto = {
  id: string;
  storeId: string;
  categoryId: string;
  brandId: string;
  code: string;
  name: string;
  size: string | null;
  photoUrl: string | null;
  condition: PieceCondition;
  style: PieceStyle;
  acquisitionPriceCents: number;
  acquisitionPlace: string | null;
  acquisitionDate: string;
  collection: string | null;
  notes: string | null;
  quantity: number;
  status: PieceStatus;
  finalPriceCents: number | null;
};

type PreferencesDto = {
  idleDays: number;
  idlePieceAlerts: boolean;
  lowStockAlerts: boolean;
  defaultMinimum: number;
  categoryMinimums: { categoryId: string; name: string; minimum: number }[];
};

type PricingDto = {
  brandPoints: number;
  conditionPoints: number;
  stylePoints: number;
  score: number;
  percent: number;
  suggestedPriceCents: number;
};

/** A loja ativa é escolha do aparelho: a API não guarda essa informação. */
function activeStoreKey(ownerId: string) {
  return `@quantoe/active-store/v1/${encodeURIComponent(ownerId)}`;
}

async function readActiveStoreId(ownerId: string) {
  try {
    return await AsyncStorage.getItem(activeStoreKey(ownerId));
  } catch {
    return null;
  }
}

async function writeActiveStoreId(ownerId: string, storeId: string | null) {
  try {
    if (storeId) await AsyncStorage.setItem(activeStoreKey(ownerId), storeId);
    else await AsyncStorage.removeItem(activeStoreKey(ownerId));
  } catch {
    // Sem armazenamento, o app volta a usar a primeira loja.
  }
}

function storePath(storeId: string) {
  return `/stores/${encodeURIComponent(storeId)}`;
}

function piecePath(storeId: string, pieceId: string) {
  return `${storePath(storeId)}/pieces/${encodeURIComponent(pieceId)}`;
}

function toStore(dto: StoreDto, activeId: string | null): Store {
  return {
    id: dto.id,
    ownerId: dto.ownerId,
    name: dto.name,
    logoUrl: dto.logoUrl,
    city: dto.city,
    state: dto.state,
    pieceCount: dto.pieceCount,
    isActive: dto.id === activeId,
  };
}

function toPiece(dto: PieceDto): StorePiece {
  return {
    id: dto.id,
    storeId: dto.storeId,
    categoryId: dto.categoryId,
    name: dto.name,
    code: dto.code,
    photoUri: dto.photoUrl,
    size: dto.size ?? '',
    brandId: dto.brandId,
    condition: dto.condition,
    style: dto.style,
    acquisitionPrice: fromCents(dto.acquisitionPriceCents),
    quantity: dto.quantity,
    acquisitionPlace: dto.acquisitionPlace ?? '',
    acquisitionDate: dto.acquisitionDate,
    collection: dto.collection ?? '',
    notes: dto.notes ?? '',
    status: dto.status,
    ...(dto.finalPriceCents !== null
      ? { salePrice: fromCents(dto.finalPriceCents) }
      : {}),
  };
}

const LOGO_FAILED = 'O logo da loja não foi enviado.';
const PHOTO_FAILED = 'A foto da peça não foi enviada.';

/** Envia, troca ou remove a foto depois de salvar a peça. */
function withPiecePhoto(
  saved: PieceDto,
  storeId: string,
  photoUri: string | null,
) {
  return withImage(
    toPiece(saved),
    () =>
      syncImage<{ piece: PieceDto }>(
        `${piecePath(storeId, saved.id)}/photo`,
        saved.photoUrl,
        photoUri,
      ),
    (response) => toPiece(response.piece),
    PHOTO_FAILED,
  );
}

/** Envia, troca ou remove o logo depois de salvar a loja. */
function withLogo(
  saved: StoreDto,
  activeId: string | null,
  logoUrl: string | null | undefined,
) {
  return withImage(
    toStore(saved, activeId),
    () =>
      syncImage<{ store: StoreDto }>(
        `${storePath(saved.id)}/logo`,
        saved.logoUrl,
        logoUrl,
      ),
    (response) => toStore(response.store, activeId),
    LOGO_FAILED,
  );
}

function pieceFields(input: CreatePieceInput) {
  return {
    name: input.name.trim(),
    categoryId: input.categoryId,
    brandId: input.brandId,
    condition: input.condition,
    style: input.style,
    acquisitionPriceCents: toCents(input.acquisitionPrice),
    acquisitionDate: input.acquisitionDate,
    acquisitionPlace: input.acquisitionPlace,
    size: input.size,
    collection: input.collection,
    notes: input.notes,
    status: input.status,
  };
}

/** Data de hoje no aparelho, no formato AAAA-MM-DD. */
function today() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function listStores(ownerId: string) {
  const [{ stores }, savedId] = await Promise.all([
    apiRequest<{ stores: StoreDto[] }>('/stores'),
    readActiveStoreId(ownerId),
  ]);
  const activeId = stores.some((store) => store.id === savedId)
    ? savedId
    : (stores[0]?.id ?? null);
  return { stores, activeId };
}

async function getPiece(storeId: string, pieceId: string) {
  const { piece } = await apiRequest<{ piece: PieceDto }>(
    piecePath(storeId, pieceId),
  );
  return piece;
}

async function setFinalPrice(storeId: string, pieceId: string, price: number) {
  const { piece } = await apiRequest<{ piece: PieceDto }>(
    `${piecePath(storeId, pieceId)}/price`,
    { method: 'PUT', body: { finalPriceCents: toCents(price) } },
  );
  return toPiece(piece);
}

export const apiStoreService: StoreService = {
  async listByOwner(ownerId) {
    const { stores, activeId } = await listStores(ownerId);
    return stores.map((store) => toStore(store, activeId));
  },

  async create(input) {
    const { stores: before } = await listStores(input.ownerId);
    const { store } = await apiRequest<{ store: StoreDto }>('/stores', {
      method: 'POST',
      body: {
        name: input.name.trim(),
        state: input.state,
        city: input.city,
      },
    });
    // A primeira loja já começa ativa, como nos dados simulados.
    if (before.length === 0) await writeActiveStoreId(input.ownerId, store.id);
    return withLogo(
      store,
      before.length === 0 ? store.id : null,
      input.logoUrl,
    );
  },

  async update(ownerId, storeId, input) {
    const { store } = await apiRequest<{ store: StoreDto }>(
      storePath(storeId),
      {
        method: 'PATCH',
        body: {
          name: input.name.trim(),
          state: input.state,
          city: input.city,
        },
      },
    );
    return withLogo(store, await readActiveStoreId(ownerId), input.logoUrl);
  },

  async remove(ownerId, storeId) {
    await apiRequest<void>(storePath(storeId), { method: 'DELETE' });
    if ((await readActiveStoreId(ownerId)) === storeId) {
      await writeActiveStoreId(ownerId, null);
    }
  },

  async setActive(ownerId, storeId) {
    const { store } = await apiRequest<{ store: StoreDto }>(storePath(storeId));
    await writeActiveStoreId(ownerId, store.id);
    return toStore(store, store.id);
  },

  async listPieces(_ownerId, storeId) {
    const { pieces } = await apiRequest<{ pieces: PieceDto[] }>(
      `${storePath(storeId)}/pieces`,
    );
    return pieces.map(toPiece);
  },

  async searchPieces(_ownerId, storeId, criteria) {
    // Sem URLSearchParams: a versão do React Native não implementa set().
    const params: [string, string | undefined][] = [
      ['search', criteria.search?.trim().slice(0, 100) || undefined],
      ['categoryId', criteria.categoryId],
      ['brandId', criteria.brandId],
      ['condition', criteria.condition],
      ['status', criteria.status],
      [
        'minPriceCents',
        criteria.minPrice === undefined
          ? undefined
          : String(toCents(criteria.minPrice)),
      ],
      [
        'maxPriceCents',
        criteria.maxPrice === undefined
          ? undefined
          : String(toCents(criteria.maxPrice)),
      ],
      ['sort', criteria.sort],
    ];
    const query = params
      .filter((param): param is [string, string] => !!param[1])
      .map(
        ([name, value]) =>
          `${encodeURIComponent(name)}=${encodeURIComponent(value)}`,
      )
      .join('&');
    const suffix = query ? `?${query}` : '';
    const { pieces } = await apiRequest<{ pieces: PieceDto[] }>(
      `${storePath(storeId)}/pieces${suffix}`,
    );
    return pieces.map(toPiece);
  },

  async nextPieceCode() {
    // O código é gerado pela API no cadastro, sem reservar número antes.
    return 'Gerado ao salvar';
  },

  async createPiece(_ownerId, storeId, input) {
    const { piece } = await apiRequest<{ piece: PieceDto }>(
      `${storePath(storeId)}/pieces`,
      {
        method: 'POST',
        body: { ...pieceFields(input), quantity: input.quantity },
      },
    );
    return withPiecePhoto(piece, storeId, input.photoUri);
  },

  async createQuickPiece(_ownerId, storeId, name, input) {
    const { piece } = await apiRequest<{ piece: PieceDto }>(
      `${storePath(storeId)}/pieces`,
      {
        method: 'POST',
        body: {
          name: name.trim(),
          categoryId: input.categoryId,
          brandId: input.brandId,
          condition: input.condition,
          style: input.style,
          acquisitionPriceCents: toCents(input.acquisitionPrice),
          acquisitionDate: today(),
          quantity: 1,
          finalPriceCents: toCents(input.salePrice),
        },
      },
    );
    return toPiece(piece);
  },

  async pricePiece(_ownerId, storeId, pieceId, input) {
    await apiRequest<{ piece: PieceDto }>(piecePath(storeId, pieceId), {
      method: 'PATCH',
      body: {
        brandId: input.brandId,
        condition: input.condition,
        style: input.style,
        acquisitionPriceCents: toCents(input.acquisitionPrice),
      },
    });
    return setFinalPrice(storeId, pieceId, input.salePrice);
  },

  async updatePiece(_ownerId, storeId, pieceId, input) {
    const current = await getPiece(storeId, pieceId);
    const { piece } = await apiRequest<{ piece: PieceDto }>(
      piecePath(storeId, pieceId),
      { method: 'PATCH', body: pieceFields(input) },
    );
    // A API não edita o saldo direto: a diferença vira um ajuste de estoque,
    // para ficar no histórico de movimentações.
    const difference = input.quantity - current.quantity;
    if (difference === 0) return withPiecePhoto(piece, storeId, input.photoUri);
    const { piece: adjusted } = await apiRequest<{ piece: PieceDto }>(
      `${piecePath(storeId, pieceId)}/movements`,
      {
        method: 'POST',
        body: {
          direction: difference > 0 ? 'in' : 'out',
          quantity: Math.abs(difference),
          reason: 'adjustment',
          note: 'Quantidade alterada na edição da peça.',
        },
      },
    );
    return withPiecePhoto(adjusted, storeId, input.photoUri);
  },

  async setPiecePrice(_ownerId, storeId, pieceId, salePrice) {
    return setFinalPrice(storeId, pieceId, salePrice);
  },

  async movePiece(_ownerId, storeId, pieceId, input) {
    const { piece } = await apiRequest<{ piece: PieceDto }>(
      `${piecePath(storeId, pieceId)}/movements`,
      {
        method: 'POST',
        body: {
          direction: input.direction,
          quantity: input.quantity,
          reason: input.reason,
          note: input.note.trim() || undefined,
        },
      },
    );
    return toPiece(piece);
  },

  async previewPricing(_ownerId, input) {
    const { pricing } = await apiRequest<{ pricing: PricingDto }>(
      '/pricing/preview',
      {
        method: 'POST',
        body: {
          brandId: input.brandId,
          condition: input.condition,
          style: input.style,
          acquisitionPriceCents: toCents(input.acquisitionPrice),
        },
      },
    );
    return {
      brandPoints: pricing.brandPoints,
      conditionPoints: pricing.conditionPoints,
      stylePoints: pricing.stylePoints,
      score: pricing.score,
      percent: pricing.percent,
      suggestedPrice: fromCents(pricing.suggestedPriceCents),
    };
  },

  async getAlerts(_ownerId, storeId) {
    const { alerts } = await apiRequest<{ alerts: AlertsDto }>(
      `${storePath(storeId)}/alerts`,
    );
    return {
      idleDays: alerts.settings.idleDays,
      idlePieces: alerts.idlePieces.map((item) => ({
        piece: toPiece(item.piece),
        days: item.daysInStock,
        limit: item.limit,
      })),
      lowCategories: alerts.lowCategories.map((item) => ({
        category: { id: item.categoryId, name: item.name },
        quantity: item.quantity,
        minimum: item.minimum,
      })),
      pieceStock: Object.fromEntries(
        alerts.pieceStock.map((item) => [
          item.pieceId,
          { alert: item.alert, minimum: item.minimum },
        ]),
      ),
    };
  },

  async getIndicators(_ownerId, storeId) {
    const { indicators } = await apiRequest<{ indicators: IndicatorsDto }>(
      `${storePath(storeId)}/indicators`,
    );
    return {
      totalPieces: indicators.totalPieces,
      listingCount: indicators.listingCount,
      invested: fromCents(indicators.investedCents),
      potentialSale: fromCents(indicators.potentialSaleCents),
      potentialProfit: fromCents(indicators.potentialProfitCents),
      pricedPieces: indicators.pricedPieces,
      byCategory: indicators.byCategory.map((item) => ({
        id: item.categoryId,
        name: item.name,
        quantity: item.quantity,
        potentialSale: fromCents(item.potentialSaleCents),
      })),
    };
  },

  async getStockPreferences(_ownerId, storeId) {
    const { preferences } = await apiRequest<{ preferences: PreferencesDto }>(
      `${storePath(storeId)}/preferences`,
    );
    return toStockPreferences(preferences);
  },

  async saveStockPreferences(_ownerId, storeId, preferences) {
    const { preferences: current } = await apiRequest<{
      preferences: PreferencesDto;
    }>(`${storePath(storeId)}/preferences`);
    const { preferences: saved } = await apiRequest<{
      preferences: PreferencesDto;
    }>(`${storePath(storeId)}/preferences`, {
      method: 'PATCH',
      body: {
        idleDays: preferences.idleDays,
        idlePieceAlerts: preferences.idlePieceAlerts,
        lowStockAlerts: preferences.lowStockAlerts,
        defaultMinimum: preferences.defaultMinimum,
        // A tela de preferências edita as categorias pelo nome.
        categoryMinimums: current.categoryMinimums.flatMap((category) => {
          const name = stockCategories.find((item) => item === category.name);
          return name
            ? [
                {
                  categoryId: category.categoryId,
                  minimum: preferences.minimumByCategory[name],
                },
              ]
            : [];
        }),
      },
    });
    return toStockPreferences(saved);
  },
};

type AlertsDto = {
  settings: { idleDays: number };
  idlePieces: { piece: PieceDto; daysInStock: number; limit: number }[];
  lowCategories: {
    categoryId: string;
    name: string;
    quantity: number;
    minimum: number;
  }[];
  pieceStock: {
    pieceId: string;
    alert: 'low' | 'exhausted';
    minimum: number;
  }[];
};

type IndicatorsDto = {
  totalPieces: number;
  listingCount: number;
  investedCents: number;
  potentialSaleCents: number;
  potentialProfitCents: number;
  pricedPieces: number;
  byCategory: {
    categoryId: string;
    name: string;
    quantity: number;
    potentialSaleCents: number;
  }[];
};

function toStockPreferences(dto: PreferencesDto): StockPreferences {
  const defaults = defaultStockPreferences();
  const minimumByCategory = { ...defaults.minimumByCategory };
  for (const name of stockCategories) {
    const category = dto.categoryMinimums.find((item) => item.name === name);
    if (category) minimumByCategory[name] = category.minimum;
  }
  return {
    defaultMinimum: dto.defaultMinimum,
    minimumByCategory,
    lowStockAlerts: dto.lowStockAlerts,
    idlePieceAlerts: dto.idlePieceAlerts,
    idleDays: dto.idleDays,
  };
}
