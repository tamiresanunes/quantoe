import { civilDateToDate, isValidCivilDate } from '../../lib/civil-date.js';
import { normalizeName } from '../../lib/text.js';
import type { PieceRecord } from '../pieces/pieces.repository.js';

/** Valores padrão quando a loja ainda não tem preferências (os mesmos do app). */
export const DEFAULT_IDLE_DAYS = 60;
export const DEFAULT_MINIMUM = 2;

/**
 * Mínimos iniciais das categorias que o app já conhece, pelo nome normalizado.
 * Outras categorias usam o mínimo padrão da loja.
 */
export const DEFAULT_CATEGORY_MINIMUMS: Readonly<Record<string, number>> = {
  casacos: 1,
  vestidos: 2,
  calcas: 3,
  camisas: 1,
  acessorios: 2,
};

export const MAX_IDLE_DAYS = 3650;
export const MAX_STOCK_MINIMUM = 999;

const DAY_MS = 86_400_000;

export type AlertSettings = {
  idleDays: number;
  idlePieceAlerts: boolean;
  lowStockAlerts: boolean;
  defaultMinimum: number;
};

export type CategoryRef = { id: string; name: string };

export type IdlePieceAlert = {
  piece: PieceRecord;
  daysInStock: number;
  limit: number;
  /** Sugere liquidação (RN08.03), a menos que a peça já esteja em liquidação. */
  suggestClearance: boolean;
};

export type LowCategoryAlert = {
  categoryId: string;
  name: string;
  /** Unidades não vendidas da categoria nesta loja. */
  quantity: number;
  minimum: number;
  missing: number;
};

export type PieceStockAlert = {
  piece: PieceRecord;
  alert: 'low' | 'exhausted';
  minimum: number;
};

/**
 * Dias corridos entre a aquisição e hoje (datas civis, sem fuso).
 * Devolve null para hoje inválido ou aquisição no futuro.
 */
export function daysInStock(
  acquisitionDate: Date,
  today: string,
): number | null {
  if (!isValidCivilDate(today)) return null;
  const days = Math.floor(
    (civilDateToDate(today).getTime() - acquisitionDate.getTime()) / DAY_MS,
  );
  return days >= 0 ? days : null;
}

/** Mínimo efetivo da categoria: o da loja, senão o inicial do app, senão o padrão. */
export function minimumForCategory(
  category: CategoryRef,
  overrides: ReadonlyMap<string, number>,
  settings: Pick<AlertSettings, 'defaultMinimum'>,
): { minimum: number; source: 'store' | 'initial' | 'default' } {
  const own = overrides.get(category.id);
  if (own !== undefined) return { minimum: own, source: 'store' };
  const initial = DEFAULT_CATEGORY_MINIMUMS[normalizeName(category.name)];
  if (initial !== undefined) return { minimum: initial, source: 'initial' };
  return { minimum: settings.defaultMinimum, source: 'default' };
}

/** Peças que ainda contam no estoque: não vendidas e com saldo. */
function inStock(piece: PieceRecord): boolean {
  return piece.status !== 'sold' && piece.quantity > 0;
}

/** RF08: peças acima do limite de dias, da mais antiga para a mais nova. */
export function idlePieces(
  pieces: readonly PieceRecord[],
  settings: Pick<AlertSettings, 'idleDays' | 'idlePieceAlerts'>,
  today: string,
): IdlePieceAlert[] {
  if (!settings.idlePieceAlerts) return [];
  return pieces
    .filter(inStock)
    .map((piece) => ({
      piece,
      days: daysInStock(piece.acquisitionDate, today),
    }))
    .filter(
      (item): item is { piece: PieceRecord; days: number } =>
        item.days !== null && item.days > settings.idleDays,
    )
    .sort((a, b) => b.days - a.days || a.piece.code.localeCompare(b.piece.code))
    .map(({ piece, days }) => ({
      piece,
      daysInStock: days,
      limit: settings.idleDays,
      suggestClearance: piece.status !== 'clearance',
    }));
}

/**
 * RF09: categorias com menos unidades não vendidas que o mínimo, das mais
 * distantes do mínimo para as mais próximas.
 */
export function lowCategories(
  pieces: readonly PieceRecord[],
  categories: readonly CategoryRef[],
  overrides: ReadonlyMap<string, number>,
  settings: Pick<AlertSettings, 'lowStockAlerts' | 'defaultMinimum'>,
): LowCategoryAlert[] {
  if (!settings.lowStockAlerts) return [];
  const quantities = new Map<string, number>();
  for (const piece of pieces) {
    if (piece.status === 'sold') continue;
    quantities.set(
      piece.categoryId,
      (quantities.get(piece.categoryId) ?? 0) + Math.max(0, piece.quantity),
    );
  }
  return categories
    .map((category) => {
      const quantity = quantities.get(category.id) ?? 0;
      const { minimum } = minimumForCategory(category, overrides, settings);
      return {
        categoryId: category.id,
        name: category.name,
        quantity,
        minimum,
        missing: minimum - quantity,
      };
    })
    .filter((item) => item.quantity < item.minimum)
    .sort((a, b) => b.missing - a.missing || a.name.localeCompare(b.name));
}

/**
 * Alerta de cada peça, como nos filtros "Estoque baixo" e "Esgotadas" do app:
 * saldo zero é esgotada; saldo até o mínimo da categoria é estoque baixo.
 */
export function pieceStockAlerts(
  pieces: readonly PieceRecord[],
  categories: readonly CategoryRef[],
  overrides: ReadonlyMap<string, number>,
  settings: Pick<AlertSettings, 'lowStockAlerts' | 'defaultMinimum'>,
): PieceStockAlert[] {
  if (!settings.lowStockAlerts) return [];
  const byId = new Map(categories.map((category) => [category.id, category]));
  return pieces
    .filter((piece) => piece.status !== 'sold')
    .flatMap((piece): PieceStockAlert[] => {
      const category = byId.get(piece.categoryId);
      const minimum = category
        ? minimumForCategory(category, overrides, settings).minimum
        : settings.defaultMinimum;
      if (piece.quantity === 0) {
        return [{ piece, alert: 'exhausted', minimum }];
      }
      if (piece.quantity <= minimum) return [{ piece, alert: 'low', minimum }];
      return [];
    });
}
