import { z } from 'zod';

import { UUID_PATTERN } from '../../lib/text.js';
import { MAX_IDLE_DAYS, MAX_STOCK_MINIMUM } from './alert-rules.js';

const minimumSchema = z
  .number({ error: 'Informe a quantidade mínima.' })
  .int({ error: 'Informe uma quantidade mínima inteira.' })
  .min(0, { error: 'A quantidade mínima não pode ser negativa.' })
  .max(MAX_STOCK_MINIMUM, {
    error: `A quantidade mínima pode ser de até ${MAX_STOCK_MINIMUM}.`,
  });

/**
 * Alteração das preferências de alerta da loja. Campos ausentes ficam como
 * estão. Em `categoryMinimums`, `minimum: null` volta a categoria para o
 * mínimo inicial ou padrão.
 */
export const updatePreferencesBodySchema = z
  .object({
    idleDays: z
      .number({ error: 'Informe o limite de dias.' })
      .int({ error: 'Informe um número inteiro de dias.' })
      .min(1, { error: 'O limite mínimo é 1 dia.' })
      .max(MAX_IDLE_DAYS, {
        error: `O limite máximo é ${MAX_IDLE_DAYS} dias.`,
      })
      .optional(),
    idlePieceAlerts: z
      .boolean({ error: 'Informe se o alerta de peças paradas fica ativo.' })
      .optional(),
    lowStockAlerts: z
      .boolean({ error: 'Informe se o alerta de baixo estoque fica ativo.' })
      .optional(),
    defaultMinimum: minimumSchema.optional(),
    categoryMinimums: z
      .array(
        z.object({
          categoryId: z
            .string({ error: 'Selecione uma categoria.' })
            .regex(UUID_PATTERN, { error: 'Categoria inválida.' }),
          minimum: minimumSchema.nullable(),
        }),
      )
      .max(200, { error: 'Envie até 200 categorias por vez.' })
      .refine(
        (items) =>
          new Set(items.map((item) => item.categoryId)).size === items.length,
        { error: 'Cada categoria pode aparecer uma vez só.' },
      )
      .optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: 'Informe ao menos uma preferência para atualizar.',
  });

export type UpdatePreferencesBody = z.infer<typeof updatePreferencesBodySchema>;
