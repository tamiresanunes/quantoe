import { z } from 'zod';

import { collapseSpaces } from '../../lib/text.js';

/** Mesmos ícones do app (frontend/src/features/categories/category-options.ts). */
export const CATEGORY_ICONS = [
  'clothing',
  'jewelry',
  'bag',
  'shoes',
  'watch',
  'sparkles',
] as const;

const nameSchema = z
  .string({ error: 'Informe o nome da categoria.' })
  .transform(collapseSpaces)
  .pipe(
    z
      .string()
      .min(1, { error: 'Informe o nome da categoria.' })
      .max(40, { error: 'Use até 40 caracteres no nome.' }),
  );

const iconSchema = z.enum(CATEGORY_ICONS, {
  error: 'Selecione um ícone válido.',
});

/** Cor em hexadecimal (#RRGGBB), como as opções do app. */
const colorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, { error: 'Selecione uma cor válida.' });

const descriptionSchema = z
  .string()
  .trim()
  .max(200, { error: 'Use até 200 caracteres na descrição.' });

export const createCategoryBodySchema = z.object({
  name: nameSchema,
  icon: iconSchema.nullable().optional(),
  color: colorSchema.nullable().optional(),
  description: descriptionSchema.nullable().optional(),
});

export const updateCategoryBodySchema = createCategoryBodySchema
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: 'Informe ao menos um campo para atualizar.',
  });

export const categoryParamsSchema = z.object({ categoryId: z.string() });

export type CreateCategoryBody = z.infer<typeof createCategoryBodySchema>;
export type UpdateCategoryBody = z.infer<typeof updateCategoryBodySchema>;
