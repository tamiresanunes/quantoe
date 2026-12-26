import { SYSTEM_BRANDS } from '../../data/system-brands.js';
import type { PrismaClient } from '../../lib/prisma.js';
import { normalizeName } from '../../lib/text.js';
import type { BrandTier } from './brand-tiers.js';

export type SeedResult = { created: number; updated: number };

/**
 * Insere as marcas predefinidas da especificação. Pode rodar várias vezes:
 * marcas que já existem só têm a classificação corrigida, se mudou.
 */
export async function seedSystemBrands(
  prisma: PrismaClient,
): Promise<SeedResult> {
  const result: SeedResult = { created: 0, updated: 0 };

  const existing = await prisma.brand.findMany({
    where: { ownerId: null },
    select: { id: true, normalizedName: true, tier: true },
  });
  const byName = new Map(
    existing.map((brand) => [brand.normalizedName, brand]),
  );

  for (const [tier, names] of Object.entries(SYSTEM_BRANDS) as [
    BrandTier,
    readonly string[],
  ][]) {
    for (const name of names) {
      const normalizedName = normalizeName(name);
      const current = byName.get(normalizedName);

      if (!current) {
        await prisma.brand.create({
          data: { name, normalizedName, tier, ownerId: null },
        });
        result.created += 1;
      } else if (current.tier !== tier) {
        await prisma.brand.update({
          where: { id: current.id },
          data: { name, tier },
        });
        result.updated += 1;
      }
    }
  }

  return result;
}
