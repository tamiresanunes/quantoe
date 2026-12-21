import type {
  PieceCondition,
  PieceStatus,
  PieceStyle,
  StockMovementDirection,
  StockMovementReason,
} from '../../generated/prisma/enums.js';

export type {
  PieceCondition,
  PieceStatus,
  PieceStyle,
  StockMovementDirection,
  StockMovementReason,
};

export const PIECE_CONDITIONS = [
  'new_with_tag',
  'excellent',
  'very_good',
  'good',
  'fair',
] as const satisfies readonly PieceCondition[];

export const PIECE_STYLES = [
  'vintage',
  'old_money',
  'y2k',
  'retro',
  'streetwear',
  'cottagecore',
  'boho',
  'classic',
  'minimalist',
  'sporty',
  'social',
  'casual',
] as const satisfies readonly PieceStyle[];

export const PIECE_STATUSES = [
  'available',
  'reserved',
  'clearance',
  'sold',
] as const satisfies readonly PieceStatus[];

/** Motivos permitidos em cada sentido da movimentação (os mesmos do app). */
export const MOVEMENT_REASONS = {
  in: ['purchase', 'return', 'adjustment'],
  out: ['sale', 'exchange', 'damage', 'adjustment'],
} as const satisfies Record<
  StockMovementDirection,
  readonly StockMovementReason[]
>;
