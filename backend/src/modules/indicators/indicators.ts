import type { PieceStatus } from '../pieces/piece-enums.js';
import type { PieceRecord } from '../pieces/pieces.repository.js';

export const UNCATEGORIZED = 'uncategorized';

export type CategoryIndicator = {
  /** Id da categoria, ou `uncategorized` se ela não estiver na lista. */
  categoryId: string;
  name: string;
  /** Unidades em estoque. */
  quantity: number;
  /** Peças (cadastros) com saldo. */
  listingCount: number;
  investedCents: number;
  potentialSaleCents: number;
  potentialProfitCents: number;
};

export type InventoryIndicators = {
  /** Unidades em estoque ativo (RN11.01: total de peças em estoque). */
  totalPieces: number;
  /** Peças (cadastros) com saldo. */
  listingCount: number;
  /** Custo de aquisição × quantidade de todo o estoque ativo. */
  investedCents: number;
  /** Preço final × quantidade das peças com preço final. */
  potentialSaleCents: number;
  /** Venda potencial − custo das mesmas peças (só as que têm preço final). */
  potentialProfitCents: number;
  /** Unidades com preço final; as demais não entram na venda nem no lucro. */
  pricedPieces: number;
  unpricedPieces: number;
  /** Unidades por status do estoque ativo. */
  byStatus: Record<Exclude<PieceStatus, 'sold'>, number>;
  byCategory: CategoryIndicator[];
};

/** Soma em centavos que precisa continuar exata. */
function add(total: number, value: number): number {
  const result = total + value;
  if (!Number.isSafeInteger(result)) {
    throw new RangeError('Total do estoque fora do intervalo seguro.');
  }
  return result;
}

/** Peça que conta no estoque ativo (RN11.02): não vendida e com saldo. */
export function isActive(piece: PieceRecord): boolean {
  return piece.status !== 'sold' && piece.quantity > 0;
}

/** Indicadores do estoque ativo de uma loja (RF11), em centavos inteiros. */
export function calculateIndicators(
  pieces: readonly PieceRecord[],
  categories: readonly { id: string; name: string }[],
): InventoryIndicators {
  const names = new Map(
    categories.map((category) => [category.id, category.name]),
  );
  const byCategory = new Map<string, CategoryIndicator>();
  const result: Omit<InventoryIndicators, 'byCategory'> = {
    totalPieces: 0,
    listingCount: 0,
    investedCents: 0,
    potentialSaleCents: 0,
    potentialProfitCents: 0,
    pricedPieces: 0,
    unpricedPieces: 0,
    byStatus: { available: 0, reserved: 0, clearance: 0 },
  };

  for (const piece of pieces) {
    if (!isActive(piece)) continue;
    const status = piece.status as Exclude<PieceStatus, 'sold'>;
    const quantity = piece.quantity;
    const cost = piece.acquisitionPriceCents * quantity;
    const sale =
      piece.finalPriceCents === null ? null : piece.finalPriceCents * quantity;

    const name = names.get(piece.categoryId);
    const key = name === undefined ? UNCATEGORIZED : piece.categoryId;
    const category = byCategory.get(key) ?? {
      categoryId: key,
      name: name ?? 'Sem categoria',
      quantity: 0,
      listingCount: 0,
      investedCents: 0,
      potentialSaleCents: 0,
      potentialProfitCents: 0,
    };

    result.totalPieces += quantity;
    result.listingCount += 1;
    result.byStatus[status] += quantity;
    result.investedCents = add(result.investedCents, cost);
    category.quantity += quantity;
    category.listingCount += 1;
    category.investedCents = add(category.investedCents, cost);

    if (sale === null) {
      result.unpricedPieces += quantity;
    } else {
      result.pricedPieces += quantity;
      result.potentialSaleCents = add(result.potentialSaleCents, sale);
      result.potentialProfitCents = add(
        result.potentialProfitCents,
        sale - cost,
      );
      category.potentialSaleCents = add(category.potentialSaleCents, sale);
      category.potentialProfitCents = add(
        category.potentialProfitCents,
        sale - cost,
      );
    }
    byCategory.set(key, category);
  }

  return {
    ...result,
    byCategory: [...byCategory.values()].sort(
      (a, b) =>
        b.quantity - a.quantity || a.name.localeCompare(b.name, 'pt-BR'),
    ),
  };
}
