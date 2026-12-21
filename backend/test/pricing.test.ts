import { describe, expect, it } from 'vitest';

import {
  BRAND_TIER_POINTS,
  BRAND_TIERS,
} from '../src/modules/brands/brand-tiers.js';
import {
  PIECE_CONDITIONS,
  PIECE_STYLES,
} from '../src/modules/pieces/piece-enums.js';
import {
  APPRECIATION_BANDS,
  applyAppreciation,
  appreciationPercent,
  calculatePricing,
  CONDITION_POINTS,
  finalAppreciationPercent,
  STYLE_POINTS,
} from '../src/modules/pricing/pricing.js';

describe('tabelas de pontos', () => {
  it('usa os mesmos pontos do app', () => {
    expect(BRAND_TIER_POINTS).toEqual({
      luxury: 40,
      premium: 30,
      intermediate: 20,
      popular: 10,
      other: 5,
    });
    expect(CONDITION_POINTS).toEqual({
      new_with_tag: 35,
      excellent: 30,
      very_good: 25,
      good: 20,
      fair: 10,
    });
    expect(STYLE_POINTS).toEqual({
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
    });
  });

  it('tem pontos para todas as conservações e estilos aceitos', () => {
    expect(Object.keys(CONDITION_POINTS).sort()).toEqual(
      [...PIECE_CONDITIONS].sort(),
    );
    expect(Object.keys(STYLE_POINTS).sort()).toEqual([...PIECE_STYLES].sort());
  });
});

describe('appreciationPercent', () => {
  it.each([
    [0, 40],
    [23, 40],
    [39, 40],
    [40, 70],
    [59, 70],
    [60, 100],
    [79, 100],
    [80, 140],
    [99, 140],
    [100, 180],
    [150, 180],
  ])('pontuação %i → +%i%%', (score, percent) => {
    expect(appreciationPercent(score)).toBe(percent);
  });

  it.each([-1, 40.5, Number.NaN])('rejeita pontuação %s', (score) => {
    expect(() => appreciationPercent(score)).toThrow(RangeError);
  });
});

describe('applyAppreciation', () => {
  it.each([
    [10000, 140, 24000],
    [0, 180, 0],
    // 5 × 1,7 = 8,5 centavos → meio para cima.
    [5, 70, 9],
    // 1 × 1,4 = 1,4 centavo → para baixo.
    [1, 40, 1],
    // 1001 × 1,7 = 1701,7 → 1702.
    [1001, 70, 1702],
    // 3 × 1,4 = 4,2 → 4 (em ponto flutuante daria 4.199999...).
    [3, 40, 4],
    [500_000_000, 180, 1_400_000_000],
  ])('%i centavos + %i%% = %i', (cents, percent, expected) => {
    expect(applyAppreciation(cents, percent)).toBe(expected);
  });

  it('é exata em todos os valores de 0 a 10.000 centavos', () => {
    for (const { percent } of APPRECIATION_BANDS) {
      for (let cents = 0; cents <= 10_000; cents += 1) {
        const exactTimes100 = cents * (100 + percent);
        const floor = Math.floor(exactTimes100 / 100);
        const remainder = exactTimes100 % 100;
        expect(applyAppreciation(cents, percent)).toBe(
          remainder >= 50 ? floor + 1 : floor,
        );
      }
    }
  });

  it.each([-1, 10.5])('rejeita preço %s', (cents) => {
    expect(() => applyAppreciation(cents, 40)).toThrow(RangeError);
  });
});

describe('calculatePricing', () => {
  it('soma os critérios e calcula sugestão e lucro', () => {
    expect(
      calculatePricing({
        acquisitionPriceCents: 10000,
        brandTier: 'luxury',
        condition: 'excellent',
        style: 'vintage',
      }),
    ).toEqual({
      brandPoints: 40,
      conditionPoints: 30,
      stylePoints: 20,
      score: 90,
      percent: 140,
      suggestedPriceCents: 24000,
      estimatedProfitCents: 14000,
    });
  });

  // Exemplos conferidos em docs/MOCK_DATA.md.
  it.each([
    ['other', 'good', 'casual', 4000, 33, 40, 5600],
    ['premium', 'very_good', 'classic', 8000, 67, 100, 16000],
    ['other', 'fair', 'casual', 1000, 23, 40, 1400],
  ] as const)(
    '%s + %s + %s sobre %i centavos',
    (brandTier, condition, style, cents, score, percent, suggested) => {
      const result = calculatePricing({
        acquisitionPriceCents: cents,
        brandTier,
        condition,
        style,
      });
      expect(result).toMatchObject({
        score,
        percent,
        suggestedPriceCents: suggested,
        estimatedProfitCents: suggested - cents,
      });
    },
  );

  // Pontuações alcançáveis logo abaixo e no início de cada faixa.
  it.each([
    ['popular', 'good', 'casual', 38, 40],
    ['popular', 'good', 'minimalist', 40, 70],
    ['premium', 'good', 'casual', 58, 70],
    ['premium', 'good', 'minimalist', 60, 100],
    ['luxury', 'excellent', 'casual', 78, 100],
    ['luxury', 'excellent', 'minimalist', 80, 140],
    ['luxury', 'new_with_tag', 'vintage', 95, 140],
  ] as const)(
    '%s + %s + %s = %i pontos → +%i%%',
    (brandTier, condition, style, score, percent) => {
      const result = calculatePricing({
        acquisitionPriceCents: 10000,
        brandTier,
        condition,
        style,
      });
      expect(result.score).toBe(score);
      expect(result.percent).toBe(percent);
    },
  );

  it('é coerente em todas as combinações de marca, conservação e estilo', () => {
    let maxScore = 0;
    for (const brandTier of BRAND_TIERS) {
      for (const condition of PIECE_CONDITIONS) {
        for (const style of PIECE_STYLES) {
          const result = calculatePricing({
            acquisitionPriceCents: 12345,
            brandTier,
            condition,
            style,
          });
          const band = APPRECIATION_BANDS.find(
            (item) => result.score >= item.minScore,
          );
          expect(result.percent).toBe(band?.percent);
          expect(result.suggestedPriceCents - 12345).toBe(
            result.estimatedProfitCents,
          );
          // Reproduzível: o mesmo cálculo dá sempre o mesmo resultado.
          expect(
            calculatePricing({
              acquisitionPriceCents: 12345,
              brandTier,
              condition,
              style,
            }),
          ).toEqual(result);
          maxScore = Math.max(maxScore, result.score);
        }
      }
    }
    // Com as tabelas atuais, a faixa de +180% (100 pontos) não é alcançada.
    expect(maxScore).toBe(95);
  });
});

describe('finalAppreciationPercent', () => {
  it.each([
    [10000, 24000, 140],
    [4000, 5000, 25],
    [3000, 3000, 0],
    [4000, 3000, -25],
    [3, 4, 33],
    [0, 500, null],
  ])('custo %i e final %i → %s%%', (cost, final, expected) => {
    expect(finalAppreciationPercent(cost, final)).toBe(expected);
  });
});
