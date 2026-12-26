import type { Brand } from '@/features/brands/brand-types';
import type { PieceSearch } from '@/services/contracts/store-service';
import type { Category, StorePiece } from '@/types/models';

export function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('pt-BR');
}

/**
 * Mesma regra da API (GET /stores/:storeId/pieces), usada com os dados
 * simulados: texto no nome, código, marca ou categoria, sem acentos; demais
 * critérios valem juntos; faixa de preço só com preço final definido.
 */
export function searchPiecesLocally(
  pieces: readonly StorePiece[],
  criteria: PieceSearch,
  catalog: { brands: readonly Brand[]; categories: readonly Category[] },
): StorePiece[] {
  const text = normalizeSearch(criteria.search ?? '');
  const brandName = (piece: StorePiece) =>
    catalog.brands.find((brand) => brand.id === piece.brandId)?.name ?? '';
  const categoryName = (piece: StorePiece) =>
    catalog.categories.find((category) => category.id === piece.categoryId)
      ?.name ?? '';
  const inRange = (piece: StorePiece) =>
    (criteria.minPrice === undefined && criteria.maxPrice === undefined) ||
    (piece.salePrice !== undefined &&
      (criteria.minPrice === undefined ||
        piece.salePrice >= criteria.minPrice) &&
      (criteria.maxPrice === undefined ||
        piece.salePrice <= criteria.maxPrice));

  const found = pieces.filter(
    (piece) =>
      (!text ||
        normalizeSearch(
          `${piece.name} ${piece.code ?? ''} ${brandName(piece)} ${categoryName(piece)}`,
        ).includes(text)) &&
      (!criteria.categoryId || piece.categoryId === criteria.categoryId) &&
      (!criteria.brandId || piece.brandId === criteria.brandId) &&
      (!criteria.condition || piece.condition === criteria.condition) &&
      (!criteria.status || piece.status === criteria.status) &&
      inRange(piece),
  );

  if (criteria.sort !== 'price_asc' && criteria.sort !== 'price_desc') {
    return found;
  }
  const direction = criteria.sort === 'price_asc' ? 1 : -1;
  return [...found].sort((a, b) => {
    if (a.salePrice === undefined) return b.salePrice === undefined ? 0 : 1;
    if (b.salePrice === undefined) return -1;
    return (a.salePrice - b.salePrice) * direction;
  });
}
