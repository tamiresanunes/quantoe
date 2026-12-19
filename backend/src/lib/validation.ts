import type { z } from 'zod';

import { ValidationError } from './errors.js';

/**
 * Valida dados externos (body, params, query) com um schema Zod.
 * Em caso de falha, lança ValidationError (HTTP 400) com a lista de campos.
 */
export function parseInput<T extends z.ZodType>(
  schema: T,
  data: unknown,
): z.infer<T> {
  const result = schema.safeParse(data);

  if (!result.success) {
    throw new ValidationError(
      result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }

  return result.data;
}
