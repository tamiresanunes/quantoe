import type { BrandTier } from '../../generated/prisma/enums.js';

export type { BrandTier };

/** Pontos de cada classificação de marca no índice de valorização (RF05/RF07). */
export const BRAND_TIER_POINTS: Record<BrandTier, number> = {
  luxury: 40,
  premium: 30,
  intermediate: 20,
  popular: 10,
  other: 5,
};

export const BRAND_TIERS = Object.keys(BRAND_TIER_POINTS) as BrandTier[];

/** Classificação de marcas novas: Desconhecida / Outra. */
export const DEFAULT_BRAND_TIER: BrandTier = 'other';
