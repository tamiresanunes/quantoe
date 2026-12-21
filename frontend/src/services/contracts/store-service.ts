import type {
  ID,
  PieceCondition,
  PieceStatus,
  PieceStyle,
  Store,
  StorePiece,
} from '@/types/models';
import type { StockPreferences } from '@/features/stores/stock-preferences';

/**
 * Logo e foto: um link (já salvo) ou o endereço de uma imagem escolhida no
 * aparelho, que o serviço envia; `null` remove. Se só o envio da imagem
 * falhar, o serviço lança ImageUploadError com o registro salvo.
 */
export interface CreateStoreInput {
  ownerId: ID;
  name: string;
  logoUrl?: string | null;
  city: string;
  state: string;
}

export interface CreatePieceInput {
  name: string;
  photoUri: string | null;
  size: string;
  categoryId: ID;
  brandId: ID;
  condition: PieceCondition;
  style: PieceStyle;
  acquisitionPrice: number;
  quantity: number;
  acquisitionPlace: string;
  acquisitionDate: string;
  collection: string;
  notes: string;
  status: PieceStatus;
}

export interface PricingPieceInput {
  brandId: ID;
  condition: PieceCondition;
  style: PieceStyle;
  acquisitionPrice: number;
  salePrice: number;
}

/** Peça avulsa criada na tela de precificar. */
export interface QuickPieceInput extends PricingPieceInput {
  categoryId: ID;
}

export type PricingPreviewInput = Omit<PricingPieceInput, 'salePrice'>;

export interface PricingPreview {
  brandPoints: number;
  conditionPoints: number;
  stylePoints: number;
  score: number;
  /** Valorização aplicada, em %. */
  percent: number;
  /** Em reais. */
  suggestedPrice: number;
}

export type PieceStockAlert = { alert: 'low' | 'exhausted'; minimum: number };

/** Alertas da loja (RF08, RF09) calculados com as preferências salvas. */
export interface StoreAlerts {
  /** Limite de dias para peça parada, das preferências da loja. */
  idleDays: number;
  idlePieces: { piece: StorePiece; days: number; limit: number }[];
  lowCategories: {
    category: { id: ID; name: string };
    quantity: number;
    minimum: number;
  }[];
  /** Alerta de estoque de cada peça, pelo id; peças sem alerta ficam de fora. */
  pieceStock: Record<ID, PieceStockAlert>;
}

export type CategoryIndicator = {
  id: string;
  name: string;
  quantity: number;
  potentialSale: number;
};

/** Indicadores do estoque ativo (RF11), em reais. */
export interface InventoryIndicators {
  totalPieces: number;
  listingCount: number;
  invested: number;
  potentialSale: number;
  potentialProfit: number;
  pricedPieces: number;
  byCategory: CategoryIndicator[];
}

export type PieceSort = 'recent' | 'price_asc' | 'price_desc';

/** Critérios da busca do estoque (RF10). Todos valem juntos. */
export interface PieceSearch {
  search?: string;
  categoryId?: ID;
  brandId?: ID;
  condition?: PieceCondition;
  status?: PieceStatus;
  /** Faixa do preço final, em reais, incluindo as pontas. */
  minPrice?: number;
  maxPrice?: number;
  sort?: PieceSort;
}

export type MovePieceInput =
  | {
      direction: 'in';
      quantity: number;
      reason: 'purchase' | 'return' | 'adjustment';
      note: string;
    }
  | {
      direction: 'out';
      quantity: number;
      reason: 'sale' | 'exchange' | 'damage' | 'adjustment';
      note: string;
    };

export interface StoreService {
  listByOwner(ownerId: ID): Promise<Store[]>;
  listPieces(ownerId: ID, storeId: ID): Promise<StorePiece[]>;
  searchPieces(
    ownerId: ID,
    storeId: ID,
    criteria: PieceSearch,
  ): Promise<StorePiece[]>;
  nextPieceCode(ownerId: ID): Promise<string>;
  createPiece(
    ownerId: ID,
    storeId: ID,
    input: CreatePieceInput,
  ): Promise<StorePiece>;
  createQuickPiece(
    ownerId: ID,
    storeId: ID,
    name: string,
    input: QuickPieceInput,
  ): Promise<StorePiece>;
  previewPricing(
    ownerId: ID,
    input: PricingPreviewInput,
  ): Promise<PricingPreview>;
  pricePiece(
    ownerId: ID,
    storeId: ID,
    pieceId: ID,
    input: PricingPieceInput,
  ): Promise<StorePiece>;
  updatePiece(
    ownerId: ID,
    storeId: ID,
    pieceId: ID,
    input: CreatePieceInput,
  ): Promise<StorePiece>;
  setPiecePrice(
    ownerId: ID,
    storeId: ID,
    pieceId: ID,
    salePrice: number,
  ): Promise<StorePiece>;
  movePiece(
    ownerId: ID,
    storeId: ID,
    pieceId: ID,
    input: MovePieceInput,
  ): Promise<StorePiece>;
  create(input: CreateStoreInput): Promise<Store>;
  update(
    ownerId: ID,
    storeId: ID,
    input: Omit<CreateStoreInput, 'ownerId'>,
  ): Promise<Store>;
  remove(ownerId: ID, storeId: ID): Promise<void>;
  setActive(ownerId: ID, storeId: ID): Promise<Store>;
  getStockPreferences(ownerId: ID, storeId: ID): Promise<StockPreferences>;
  getAlerts(ownerId: ID, storeId: ID): Promise<StoreAlerts>;
  getIndicators(ownerId: ID, storeId: ID): Promise<InventoryIndicators>;
  saveStockPreferences(
    ownerId: ID,
    storeId: ID,
    preferences: StockPreferences,
  ): Promise<StockPreferences>;
}
