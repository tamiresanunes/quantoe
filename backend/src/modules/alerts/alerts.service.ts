import { todayCivilDate } from '../../lib/civil-date.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import type { CategoriesService } from '../categories/categories.service.js';
import type { PiecesRepository } from '../pieces/pieces.repository.js';
import { pieceToDto, type PieceDto } from '../pieces/pieces.service.js';
import type { StoresService } from '../stores/stores.service.js';
import {
  DEFAULT_IDLE_DAYS,
  DEFAULT_MINIMUM,
  idlePieces,
  lowCategories,
  minimumForCategory,
  pieceStockAlerts,
  type AlertSettings,
  type LowCategoryAlert,
} from './alert-rules.js';
import type { UpdatePreferencesBody } from './alerts.schemas.js';
import type { PreferencesRepository } from './preferences.repository.js';

export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  idleDays: DEFAULT_IDLE_DAYS,
  idlePieceAlerts: true,
  lowStockAlerts: true,
  defaultMinimum: DEFAULT_MINIMUM,
};

export type PreferencesDto = AlertSettings & {
  /** true enquanto a loja usa só os valores padrão. */
  isDefault: boolean;
  /** Mínimo efetivo de cada categoria do usuário nesta loja. */
  categoryMinimums: {
    categoryId: string;
    name: string;
    minimum: number;
    /** store: definido para esta loja; initial: valor inicial do app; default: mínimo padrão. */
    source: 'store' | 'initial' | 'default';
  }[];
};

export type AlertsDto = {
  today: string;
  settings: AlertSettings;
  idlePieces: {
    piece: PieceDto;
    daysInStock: number;
    limit: number;
    suggestClearance: boolean;
  }[];
  lowCategories: LowCategoryAlert[];
  pieceStock: {
    pieceId: string;
    alert: 'low' | 'exhausted';
    quantity: number;
    minimum: number;
  }[];
  counts: {
    idlePieces: number;
    lowCategories: number;
    lowPieces: number;
    exhaustedPieces: number;
    /** Total de avisos exibidos (peças paradas + categorias com baixo estoque). */
    total: number;
  };
};

export type AlertsServiceDeps = {
  preferences: PreferencesRepository;
  pieces: PiecesRepository;
  stores: StoresService;
  categories: CategoriesService;
  /** Data de hoje (YYYY-MM-DD). Injetável para testes. */
  today?: () => string;
};

export function createAlertsService({
  preferences,
  pieces,
  stores,
  categories,
  today = () => todayCivilDate(),
}: AlertsServiceDeps) {
  async function load(storeId: string) {
    const stored = await preferences.get(storeId);
    return {
      settings: stored.settings ?? DEFAULT_ALERT_SETTINGS,
      isDefault: stored.settings === null && stored.minimums.size === 0,
      minimums: stored.minimums,
    };
  }

  async function getPreferences(
    ownerId: string,
    storeId: string,
  ): Promise<PreferencesDto> {
    await stores.getOwnedStore(ownerId, storeId);
    const [current, owned] = await Promise.all([
      load(storeId),
      categories.list(ownerId),
    ]);
    return {
      ...current.settings,
      isDefault: current.isDefault,
      categoryMinimums: owned.map((category) => ({
        categoryId: category.id,
        name: category.name,
        ...minimumForCategory(category, current.minimums, current.settings),
      })),
    };
  }

  return {
    getPreferences,

    async updatePreferences(
      ownerId: string,
      storeId: string,
      input: UpdatePreferencesBody,
    ): Promise<PreferencesDto> {
      await stores.getOwnedStore(ownerId, storeId);
      const current = await load(storeId);

      const changes = input.categoryMinimums ?? [];
      const details: { field: string; message: string }[] = [];
      await Promise.all(
        changes.map(({ categoryId }, index) =>
          categories
            .getOwnedCategory(ownerId, categoryId)
            .catch((error: unknown) => {
              if (!(error instanceof NotFoundError)) throw error;
              details.push({
                field: `categoryMinimums.${index}.categoryId`,
                message: 'Categoria não encontrada.',
              });
            }),
        ),
      );
      if (details.length > 0) {
        throw new ValidationError(
          details.sort((a, b) => a.field.localeCompare(b.field)),
        );
      }

      await preferences.save(storeId, {
        settings: {
          idleDays: input.idleDays ?? current.settings.idleDays,
          idlePieceAlerts:
            input.idlePieceAlerts ?? current.settings.idlePieceAlerts,
          lowStockAlerts:
            input.lowStockAlerts ?? current.settings.lowStockAlerts,
          defaultMinimum:
            input.defaultMinimum ?? current.settings.defaultMinimum,
        },
        setMinimums: changes.flatMap(({ categoryId, minimum }) =>
          minimum === null ? [] : [{ categoryId, minimum }],
        ),
        clearMinimums: changes
          .filter((change) => change.minimum === null)
          .map((change) => change.categoryId),
      });
      return getPreferences(ownerId, storeId);
    },

    /** Alertas da loja (RF08 e RF09) com as preferências dela. */
    async getAlerts(ownerId: string, storeId: string): Promise<AlertsDto> {
      await stores.getOwnedStore(ownerId, storeId);
      const [current, owned, active] = await Promise.all([
        load(storeId),
        categories.list(ownerId),
        pieces.listByStore(storeId, {
          statuses: ['available', 'reserved', 'clearance'],
        }),
      ]);
      const date = today();

      const idle = idlePieces(active, current.settings, date);
      const low = lowCategories(
        active,
        owned,
        current.minimums,
        current.settings,
      );
      const stock = pieceStockAlerts(
        active,
        owned,
        current.minimums,
        current.settings,
      );
      const exhausted = stock.filter((item) => item.alert === 'exhausted');

      return {
        today: date,
        settings: current.settings,
        idlePieces: idle.map((item) => ({
          ...item,
          piece: pieceToDto(item.piece),
        })),
        lowCategories: low,
        pieceStock: stock.map((item) => ({
          pieceId: item.piece.id,
          alert: item.alert,
          quantity: item.piece.quantity,
          minimum: item.minimum,
        })),
        counts: {
          idlePieces: idle.length,
          lowCategories: low.length,
          lowPieces: stock.length - exhausted.length,
          exhaustedPieces: exhausted.length,
          total: idle.length + low.length,
        },
      };
    },
  };
}

export type AlertsService = ReturnType<typeof createAlertsService>;
