import type { PrismaClient } from '../../lib/prisma.js';
import type { AlertSettings } from './alert-rules.js';

export type StoredPreferences = {
  /** null quando a loja ainda não salvou preferências (valem os padrões). */
  settings: AlertSettings | null;
  /** Mínimo próprio de cada categoria nesta loja. */
  minimums: Map<string, number>;
};

export type SavePreferencesData = {
  settings: AlertSettings;
  /** Categorias com mínimo próprio a gravar. */
  setMinimums: { categoryId: string; minimum: number }[];
  /** Categorias que voltam a usar o mínimo inicial ou padrão. */
  clearMinimums: string[];
};

export interface PreferencesRepository {
  get(storeId: string): Promise<StoredPreferences>;
  /** Grava tudo numa transação só. */
  save(storeId: string, data: SavePreferencesData): Promise<void>;
}

export function createPrismaPreferencesRepository(
  prisma: PrismaClient,
): PreferencesRepository {
  return {
    async get(storeId) {
      const [preference, minimums] = await Promise.all([
        prisma.storePreference.findUnique({ where: { storeId } }),
        prisma.categoryStockMinimum.findMany({ where: { storeId } }),
      ]);
      return {
        settings: preference
          ? {
              idleDays: preference.staleAfterDays,
              idlePieceAlerts: preference.idlePieceAlerts,
              lowStockAlerts: preference.lowStockAlerts,
              defaultMinimum: preference.defaultMinimum,
            }
          : null,
        minimums: new Map(
          minimums.map((row) => [row.categoryId, row.minimumQuantity]),
        ),
      };
    },

    async save(storeId, { settings, setMinimums, clearMinimums }) {
      const values = {
        staleAfterDays: settings.idleDays,
        idlePieceAlerts: settings.idlePieceAlerts,
        lowStockAlerts: settings.lowStockAlerts,
        defaultMinimum: settings.defaultMinimum,
      };
      await prisma.$transaction([
        prisma.storePreference.upsert({
          where: { storeId },
          create: { storeId, ...values },
          update: values,
        }),
        prisma.categoryStockMinimum.deleteMany({
          where: { storeId, categoryId: { in: clearMinimums } },
        }),
        ...setMinimums.map(({ categoryId, minimum }) =>
          prisma.categoryStockMinimum.upsert({
            where: { storeId_categoryId: { storeId, categoryId } },
            create: { storeId, categoryId, minimumQuantity: minimum },
            update: { minimumQuantity: minimum },
          }),
        ),
      ]);
    },
  };
}
