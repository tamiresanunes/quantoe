import { z } from 'zod';

import { isValidCivilDate, todayCivilDate } from '../../lib/civil-date.js';
import { collapseSpaces, normalizeName, UUID_PATTERN } from '../../lib/text.js';
import {
  MOVEMENT_REASONS,
  PIECE_CONDITIONS,
  PIECE_STATUSES,
  PIECE_STYLES,
} from './piece-enums.js';

/**
 * Teto do preço de aquisição (R$ 5 milhões). Com a maior valorização (+180%),
 * o sugerido fica em até R$ 14 milhões, dentro do INTEGER do PostgreSQL.
 */
export const MAX_ACQUISITION_PRICE_CENTS = 500_000_000;
/** Teto do preço final definido pela usuária (R$ 10 milhões, igual ao app). */
export const MAX_FINAL_PRICE_CENTS = 1_000_000_000;
const MAX_QUANTITY = 999_999;

function requiredText(label: string, max: number) {
  return z
    .string({ error: `Informe ${label}.` })
    .transform(collapseSpaces)
    .pipe(
      z
        .string()
        .min(1, { error: `Informe ${label}.` })
        .max(max, { error: `Use até ${max} caracteres.` }),
    );
}

/** Texto opcional: vazio vira null. */
function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max, { error: `Use até ${max} caracteres.` })
    .nullable()
    .transform((value) => value || null);
}

const idSchema = (label: string) =>
  z.string({ error: `Selecione ${label}.` }).min(1, `Selecione ${label}.`);

const acquisitionDateSchema = z
  .string({ error: 'Informe a data de aquisição.' })
  .refine(isValidCivilDate, {
    error: 'Informe uma data de aquisição válida (AAAA-MM-DD).',
  })
  .refine((value) => value <= todayCivilDate(), {
    error: 'A data de aquisição não pode estar no futuro.',
  });

const pieceFields = {
  name: requiredText('o nome da peça', 80),
  categoryId: idSchema('uma categoria'),
  brandId: idSchema('uma marca'),
  condition: z.enum(PIECE_CONDITIONS, {
    error: 'Selecione um estado de conservação válido.',
  }),
  style: z.enum(PIECE_STYLES, { error: 'Selecione um estilo válido.' }),
  acquisitionPriceCents: z
    .number({ error: 'Informe o preço de aquisição em centavos.' })
    .int({
      error: 'Informe o preço de aquisição em centavos (número inteiro).',
    })
    .min(0, { error: 'O preço de aquisição não pode ser negativo.' })
    .max(MAX_ACQUISITION_PRICE_CENTS, {
      error: 'O preço de aquisição pode ser de até R$ 5.000.000,00.',
    }),
  acquisitionDate: acquisitionDateSchema,
  acquisitionPlace: optionalText(100),
  size: optionalText(20),
  collection: optionalText(80),
  notes: optionalText(500),
  photoUrl: z
    .url({ protocol: /^https?$/, error: 'URL da foto inválida.' })
    .max(2048)
    .nullable(),
  status: z.enum(PIECE_STATUSES, { error: 'Selecione um status válido.' }),
};

const finalPriceSchema = z
  .number({ error: 'Informe o preço final em centavos.' })
  .int({ error: 'Informe o preço final em centavos (número inteiro).' })
  .min(1, { error: 'Informe um preço final maior que zero.' })
  .max(MAX_FINAL_PRICE_CENTS, {
    error: 'O preço final pode ser de até R$ 10.000.000,00.',
  });

const quantitySchema = z
  .number({ error: 'Informe a quantidade.' })
  .int({ error: 'Informe uma quantidade inteira.' })
  .min(1, { error: 'A quantidade mínima é 1.' })
  .max(MAX_QUANTITY, { error: `A quantidade máxima é ${MAX_QUANTITY}.` });

export const createPieceBodySchema = z.object({
  name: pieceFields.name,
  categoryId: pieceFields.categoryId,
  brandId: pieceFields.brandId,
  condition: pieceFields.condition,
  style: pieceFields.style,
  acquisitionPriceCents: pieceFields.acquisitionPriceCents,
  acquisitionDate: pieceFields.acquisitionDate,
  acquisitionPlace: pieceFields.acquisitionPlace.optional(),
  size: pieceFields.size.optional(),
  collection: pieceFields.collection.optional(),
  notes: pieceFields.notes.optional(),
  photoUrl: pieceFields.photoUrl.optional(),
  quantity: quantitySchema.default(1),
  status: pieceFields.status.default('available'),
  /** Opcional: sem ele, a peça fica sem preço final até ser precificada. */
  finalPriceCents: finalPriceSchema.optional(),
});

/**
 * Edição dos dados da peça. A quantidade muda só por movimentação de estoque,
 * para manter o histórico coerente.
 */
export const updatePieceBodySchema = z
  .object({
    name: pieceFields.name.optional(),
    categoryId: pieceFields.categoryId.optional(),
    brandId: pieceFields.brandId.optional(),
    condition: pieceFields.condition.optional(),
    style: pieceFields.style.optional(),
    acquisitionPriceCents: pieceFields.acquisitionPriceCents.optional(),
    acquisitionDate: pieceFields.acquisitionDate.optional(),
    acquisitionPlace: pieceFields.acquisitionPlace.optional(),
    size: pieceFields.size.optional(),
    collection: pieceFields.collection.optional(),
    notes: pieceFields.notes.optional(),
    photoUrl: pieceFields.photoUrl.optional(),
    status: pieceFields.status.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: 'Informe ao menos um campo para atualizar.',
  });

export const updateStatusBodySchema = z.object({
  status: pieceFields.status,
});

export const finalPriceBodySchema = z.object({
  finalPriceCents: finalPriceSchema,
});

/** Simulação antes do cadastro: só os critérios que entram no cálculo. */
export const pricingPreviewBodySchema = z.object({
  brandId: pieceFields.brandId,
  condition: pieceFields.condition,
  style: pieceFields.style,
  acquisitionPriceCents: pieceFields.acquisitionPriceCents,
});

export const movementBodySchema = z
  .object({
    direction: z.enum(['in', 'out'], {
      error: 'Informe se é entrada ou saída.',
    }),
    quantity: quantitySchema,
    reason: z.string({ error: 'Selecione um motivo.' }),
    note: optionalText(500).optional(),
  })
  .refine(
    (body) =>
      (MOVEMENT_REASONS[body.direction] as readonly string[]).includes(
        body.reason,
      ),
    {
      error: 'Selecione um motivo válido para este tipo de movimentação.',
      path: ['reason'],
    },
  );

/**
 * Aceita um valor (`?status=sold`) ou vários, repetindo o parâmetro
 * (`?status=sold&status=reserved`) ou separando por vírgula (`?status=sold,reserved`).
 */
function listParam<T extends z.ZodType<string, string>>(item: T) {
  return z
    .union([z.string(), z.array(z.string())])
    .transform((value) =>
      (Array.isArray(value) ? value : [value])
        .flatMap((entry) => entry.split(','))
        .map((entry) => entry.trim())
        .filter(Boolean),
    )
    .superRefine((values, ctx) => {
      if (values.length > 50) {
        ctx.addIssue({ code: 'custom', message: 'Use até 50 valores.' });
        return;
      }
      // O erro aponta para o parâmetro (`status`), não para a posição (`status.1`).
      const invalid = values
        .map((entry) => item.safeParse(entry))
        .find((result) => !result.success);
      if (invalid?.error) {
        ctx.addIssue({
          code: 'custom',
          message: invalid.error.issues[0]?.message ?? 'Valor inválido.',
        });
      }
    })
    .transform((values) => values as z.output<T>[])
    .optional();
}

const uuidParam = (message: string) =>
  z.string().regex(UUID_PATTERN, { error: message });

/** Preço em centavos vindo da URL (texto com dígitos). */
const priceParam = (label: string) =>
  z
    .string()
    .regex(/^\d{1,10}$/, {
      error: `Informe o preço ${label} em centavos (número inteiro).`,
    })
    .transform(Number)
    .optional();

/** Filtros do estoque (RF10): todos os informados valem ao mesmo tempo. */
export const listPiecesQuerySchema = z
  .object({
    search: z
      .string()
      .max(100, { error: 'Use até 100 caracteres na busca.' })
      .transform(normalizeName)
      .optional(),
    categoryId: listParam(uuidParam('Categoria inválida.')),
    brandId: listParam(uuidParam('Marca inválida.')),
    condition: listParam(
      z.enum(PIECE_CONDITIONS, {
        error: 'Estado de conservação inválido.',
      }),
    ),
    status: listParam(z.enum(PIECE_STATUSES, { error: 'Status inválido.' })),
    minPriceCents: priceParam('mínimo'),
    maxPriceCents: priceParam('máximo'),
    sort: z
      .enum(['recent', 'price_asc', 'price_desc'], {
        error: 'Ordenação inválida.',
      })
      .default('recent'),
  })
  .refine(
    (query) =>
      query.minPriceCents === undefined ||
      query.maxPriceCents === undefined ||
      query.minPriceCents <= query.maxPriceCents,
    {
      error: 'O preço mínimo não pode ser maior que o máximo.',
      path: ['maxPriceCents'],
    },
  );

export const storeParamsSchema = z.object({ storeId: z.string() });
export const pieceParamsSchema = z.object({
  storeId: z.string(),
  pieceId: z.string(),
});

export type CreatePieceBody = z.infer<typeof createPieceBodySchema>;
export type UpdatePieceBody = z.infer<typeof updatePieceBodySchema>;
export type MovementBody = z.infer<typeof movementBodySchema>;
export type ListPiecesQuery = z.infer<typeof listPiecesQuerySchema>;
export type PricingPreviewBody = z.infer<typeof pricingPreviewBodySchema>;
