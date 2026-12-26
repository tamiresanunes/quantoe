import AsyncStorage from '@react-native-async-storage/async-storage';

import type {
  PieceCondition,
  PieceStatus,
  PieceStyle,
  StorePiece,
} from '@/types/models';
import {
  isPieceCondition,
  isPieceStyle,
} from '@/features/inventory/piece-attributes';

export type PieceDraft = {
  photoUri: string | null;
  name: string;
  size: string;
  categoryId: string;
  brandId: string;
  condition: PieceCondition;
  style: PieceStyle;
  acquisitionPrice: string;
  quantity: string;
  acquisitionPlace: string;
  acquisitionDate: string;
  collection: string;
  notes: string;
  status: PieceStatus;
  /**
   * Na edição: retrato da peça quando o rascunho começou. Se a peça mudou
   * depois (venda, preço, outra edição), o rascunho é descartado para não
   * sobrescrever dados mais novos.
   */
  base?: string;
};

/** Retrato dos campos editáveis da peça, para saber se ela mudou. */
export function pieceFingerprint(piece: StorePiece): string {
  return JSON.stringify([
    piece.name,
    piece.photoUri,
    piece.size,
    piece.categoryId,
    piece.brandId,
    piece.condition,
    piece.style,
    piece.acquisitionPrice,
    piece.quantity,
    piece.acquisitionPlace,
    piece.acquisitionDate,
    piece.collection,
    piece.notes,
    piece.status,
  ]);
}

export function pieceDraftKey(
  ownerId: string,
  storeId: string,
  pieceId?: string,
) {
  const base = `@quantoe/piece-draft/v1/${encodeURIComponent(ownerId)}/${encodeURIComponent(storeId)}`;
  return pieceId ? `${base}/edit/${encodeURIComponent(pieceId)}` : base;
}

function isPieceDraft(value: unknown): value is PieceDraft {
  if (!value || typeof value !== 'object') return false;
  const draft = value as Record<string, unknown>;
  return (
    (draft.photoUri === null || typeof draft.photoUri === 'string') &&
    [
      'name',
      'size',
      'categoryId',
      'brandId',
      'acquisitionPrice',
      'quantity',
      'acquisitionPlace',
      'acquisitionDate',
      'collection',
      'notes',
    ].every((field) => typeof draft[field] === 'string') &&
    (draft.base === undefined || typeof draft.base === 'string') &&
    isPieceCondition(draft.condition) &&
    isPieceStyle(draft.style) &&
    ['available', 'reserved', 'clearance', 'sold'].includes(
      String(draft.status),
    )
  );
}

export async function readPieceDraft(key: string): Promise<PieceDraft | null> {
  const stored = await AsyncStorage.getItem(key);
  if (!stored) return null;
  try {
    const parsed: unknown = JSON.parse(stored);
    return isPieceDraft(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function savePieceDraft(key: string, draft: PieceDraft) {
  return AsyncStorage.setItem(key, JSON.stringify(draft));
}

export function removePieceDraft(key: string) {
  return AsyncStorage.removeItem(key);
}
