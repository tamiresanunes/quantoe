import type { BrandTier } from '../generated/prisma/enums.js';

/**
 * Marcas predefinidas da especificação, por classificação.
 * É a mesma lista do app (frontend/src/mocks/fixtures/brands.ts).
 * Inseridas no banco por `npm run db:seed`.
 */
export const SYSTEM_BRANDS: Record<BrandTier, readonly string[]> = {
  luxury: [
    'Prada',
    'Gucci',
    'Louis Vuitton',
    'Chanel',
    'Dior',
    'Valentino',
    'Burberry',
    'Balenciaga',
    'Saint Laurent',
    'Versace',
  ],
  premium: [
    'Tommy Hilfiger',
    'Calvin Klein',
    'Lacoste',
    'Hugo Boss',
    'Ralph Lauren',
    'Armani Exchange',
    'Michael Kors',
  ],
  intermediate: [
    'Farm',
    'Zara',
    "Levi's",
    'Nike',
    'Adidas',
    'Vans',
    'Converse',
    'Puma',
    'Colcci',
    'Shoulder',
  ],
  popular: [
    'Renner',
    'C&A',
    'Riachuelo',
    'Marisa',
    'Hering',
    'YouCom',
    'Pernambucanas',
  ],
  other: ['Desconhecida / Outra'],
};
