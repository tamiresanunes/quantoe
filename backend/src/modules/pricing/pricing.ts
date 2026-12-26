import { BRAND_TIER_POINTS, type BrandTier } from '../brands/brand-tiers.js';
import type { PieceCondition, PieceStyle } from '../pieces/piece-enums.js';

/** Pontos do estado de conservação no índice de valorização (RF07). */
export const CONDITION_POINTS: Record<PieceCondition, number> = {
  new_with_tag: 35,
  excellent: 30,
  very_good: 25,
  good: 20,
  fair: 10,
};

/** Pontos do estilo no índice de valorização (RF07). */
export const STYLE_POINTS: Record<PieceStyle, number> = {
  vintage: 20,
  old_money: 20,
  y2k: 18,
  retro: 15,
  streetwear: 15,
  cottagecore: 15,
  boho: 12,
  classic: 12,
  minimalist: 10,
  sporty: 10,
  social: 10,
  casual: 8,
};

/**
 * Faixas de valorização, da maior para a menor: a primeira cuja pontuação
 * mínima for atingida define o percentual.
 */
export const APPRECIATION_BANDS = [
  { minScore: 100, percent: 180 },
  { minScore: 80, percent: 140 },
  { minScore: 60, percent: 100 },
  { minScore: 40, percent: 70 },
  { minScore: 0, percent: 40 },
] as const;

export type PricingInput = {
  acquisitionPriceCents: number;
  brandTier: BrandTier;
  condition: PieceCondition;
  style: PieceStyle;
};

export type PricingResult = {
  brandPoints: number;
  conditionPoints: number;
  stylePoints: number;
  /** Soma dos três critérios. */
  score: number;
  /** Percentual de valorização aplicado sobre o preço de aquisição. */
  percent: number;
  suggestedPriceCents: number;
  estimatedProfitCents: number;
};

export function appreciationPercent(score: number): number {
  const band = APPRECIATION_BANDS.find((item) => score >= item.minScore);
  if (!band || !Number.isInteger(score)) {
    throw new RangeError(`Pontuação de valorização inválida: ${score}`);
  }
  return band.percent;
}

/**
 * Aplica o percentual em centavos só com inteiros, sem ponto flutuante.
 * Frações de centavo são arredondadas meio para cima (8,5 → 9).
 */
export function applyAppreciation(priceCents: number, percent: number): number {
  if (!Number.isSafeInteger(priceCents) || priceCents < 0) {
    throw new RangeError(`Preço em centavos inválido: ${priceCents}`);
  }
  const result = Math.floor((priceCents * (100 + percent) + 50) / 100);
  if (!Number.isSafeInteger(result)) {
    throw new RangeError('Preço sugerido fora do intervalo seguro.');
  }
  return result;
}

/** Motor de precificação (RF07): pontuação, faixa, preço sugerido e lucro. */
export function calculatePricing(input: PricingInput): PricingResult {
  const brandPoints = BRAND_TIER_POINTS[input.brandTier];
  const conditionPoints = CONDITION_POINTS[input.condition];
  const stylePoints = STYLE_POINTS[input.style];
  if (
    brandPoints === undefined ||
    conditionPoints === undefined ||
    stylePoints === undefined
  ) {
    throw new RangeError('Critério de valorização desconhecido.');
  }

  const score = brandPoints + conditionPoints + stylePoints;
  const percent = appreciationPercent(score);
  const suggestedPriceCents = applyAppreciation(
    input.acquisitionPriceCents,
    percent,
  );
  return {
    brandPoints,
    conditionPoints,
    stylePoints,
    score,
    percent,
    suggestedPriceCents,
    estimatedProfitCents: suggestedPriceCents - input.acquisitionPriceCents,
  };
}

/**
 * Valorização real do preço final sobre o custo, em pontos percentuais
 * inteiros (arredondado meio para cima). `null` quando o custo é zero.
 */
export function finalAppreciationPercent(
  acquisitionPriceCents: number,
  finalPriceCents: number,
): number | null {
  if (acquisitionPriceCents === 0) return null;
  const diff = finalPriceCents - acquisitionPriceCents;
  return Math.round((diff * 100) / acquisitionPriceCents);
}
