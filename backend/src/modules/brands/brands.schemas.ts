import { z } from 'zod';

import { collapseSpaces } from '../../lib/text.js';
import { BRAND_TIERS } from './brand-tiers.js';

/** Limite de valor do app (R$ 10 milhões), em centavos. */
const MAX_VALUE_CENTS = 1_000_000_000;

const nameSchema = z
  .string({ error: 'Informe o nome da marca.' })
  .transform(collapseSpaces)
  .pipe(
    z
      .string()
      .min(1, { error: 'Informe o nome da marca.' })
      .max(50, { error: 'Use até 50 caracteres no nome.' }),
  );

const tierSchema = z.enum(BRAND_TIERS as [string, ...string[]], {
  error: 'Selecione uma classificação válida.',
});

const countrySchema = z
  .string({ error: 'Informe o país de origem.' })
  .transform(collapseSpaces)
  .pipe(
    z
      .string()
      .min(1, { error: 'Informe o país de origem.' })
      .max(60, { error: 'Use até 60 caracteres no país.' }),
  );

const centsSchema = z
  .number({ error: 'Informe um valor em centavos.' })
  .int({ error: 'Informe o valor em centavos (número inteiro).' })
  .min(0, { error: 'O valor não pode ser negativo.' })
  .max(MAX_VALUE_CENTS, { error: 'Valor acima do permitido.' });

/** Faixa de valorização da marca: valor mínimo e máximo de revenda. */
const rangeIsValid = (body: {
  minValueCents?: number;
  maxValueCents?: number;
}) =>
  body.minValueCents === undefined ||
  body.maxValueCents === undefined ||
  body.minValueCents <= body.maxValueCents;

const rangeError = {
  error: 'O valor mínimo não pode ser maior que o máximo.',
  path: ['maxValueCents'],
};

export const createBrandBodySchema = z
  .object({
    name: nameSchema,
    // Sem classificação, a marca começa como Desconhecida / Outra.
    tier: tierSchema.optional(),
    country: countrySchema,
    minValueCents: centsSchema,
    maxValueCents: centsSchema,
  })
  .refine(rangeIsValid, rangeError);

export const updateBrandBodySchema = z
  .object({
    name: nameSchema.optional(),
    tier: tierSchema.optional(),
    country: countrySchema.optional(),
    minValueCents: centsSchema.optional(),
    maxValueCents: centsSchema.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: 'Informe ao menos um campo para atualizar.',
  })
  .refine(rangeIsValid, rangeError);

export const listBrandsQuerySchema = z.object({
  search: z.string().trim().max(50).optional(),
  tier: tierSchema.optional(),
});

export const brandParamsSchema = z.object({ brandId: z.string() });

export type CreateBrandBody = z.infer<typeof createBrandBodySchema>;
export type UpdateBrandBody = z.infer<typeof updateBrandBodySchema>;
export type ListBrandsQuery = z.infer<typeof listBrandsQuerySchema>;
