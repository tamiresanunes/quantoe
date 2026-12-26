import { z } from 'zod';

import { findCity, isBrazilState } from '../../lib/brazil-locations.js';

const nameSchema = z
  .string({ error: 'Informe o nome da loja.' })
  .trim()
  .min(1, { error: 'Informe o nome da loja.' })
  .max(80, { error: 'O nome deve ter no máximo 80 caracteres.' });

/** Logo opcional: URL pública http(s), por exemplo do Supabase Storage. */
const logoUrlSchema = z
  .url({ protocol: /^https?$/, error: 'URL do logo inválida.' })
  .max(2048)
  .nullable();

const stateSchema = z
  .string({ error: 'Selecione o estado.' })
  .trim()
  .toUpperCase()
  .refine(isBrazilState, { error: 'Estado inválido.' });

const citySchema = z
  .string({ error: 'Selecione a cidade.' })
  .trim()
  .min(1, { error: 'Selecione a cidade.' });

/** Confere se a cidade é do estado e troca pelo nome oficial do IBGE. */
function withOfficialCity<T extends { city?: string; state?: string }>(
  value: T,
  ctx: z.RefinementCtx,
): T {
  if (value.city === undefined || value.state === undefined) return value;
  const city = findCity(value.state, value.city);
  if (!city) {
    ctx.addIssue({
      code: 'custom',
      path: ['city'],
      message: 'Cidade não encontrada neste estado.',
    });
    return z.NEVER;
  }
  return { ...value, city };
}

export const createStoreBodySchema = z
  .object({
    name: nameSchema,
    logoUrl: logoUrlSchema.optional(),
    state: stateSchema,
    city: citySchema,
  })
  .transform(withOfficialCity);

export const updateStoreBodySchema = z
  .object({
    name: nameSchema.optional(),
    logoUrl: logoUrlSchema.optional(),
    state: stateSchema.optional(),
    city: citySchema.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: 'Informe ao menos um campo para atualizar.',
  })
  .refine((body) => (body.state === undefined) === (body.city === undefined), {
    error: 'Informe estado e cidade juntos.',
    path: ['city'],
  })
  .transform(withOfficialCity);

export const storeParamsSchema = z.object({
  storeId: z.string(),
});

export type CreateStoreBody = z.infer<typeof createStoreBodySchema>;
export type UpdateStoreBody = z.infer<typeof updateStoreBodySchema>;
