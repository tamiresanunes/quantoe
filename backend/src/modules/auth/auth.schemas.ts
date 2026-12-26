import { z } from 'zod';

/** Mesmo critério do app (frontend/src/app/auth/register.tsx). */
export const PASSWORD_MIN_LENGTH = 8;
/** Limite do bcrypt usado pelo Supabase Auth. */
export const PASSWORD_MAX_LENGTH = 72;

export const emailSchema = z
  .string({ error: 'Informe o e-mail.' })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: 'E-mail inválido.' }));

export const passwordSchema = z
  .string({ error: 'Informe a senha.' })
  .min(PASSWORD_MIN_LENGTH, {
    error: `A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`,
    abort: true,
  })
  .max(PASSWORD_MAX_LENGTH, {
    error: `A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`,
    abort: true,
  })
  .refine((value) => value.trim().length >= PASSWORD_MIN_LENGTH, {
    error: `A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`,
  });

export const nameSchema = z
  .string({ error: 'Informe o nome.' })
  .trim()
  .min(1, { error: 'Informe o nome.' })
  .max(100, { error: 'O nome deve ter no máximo 100 caracteres.' });

/** Foto opcional: URL pública http(s), por exemplo do Supabase Storage. */
export const photoUrlSchema = z
  .url({ protocol: /^https?$/, error: 'URL da foto inválida.' })
  .max(2048)
  .nullable();

export const registerBodySchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  photoUrl: photoUrlSchema.optional(),
});

export const loginBodySchema = z.object({
  email: emailSchema,
  // No login não se repete a regra de tamanho: qualquer senha errada é só "credenciais inválidas".
  password: z.string({ error: 'Informe a senha.' }).min(1, 'Informe a senha.'),
});

export const refreshBodySchema = z.object({
  refreshToken: z
    .string({ error: 'Informe o refresh token.' })
    .min(1, 'Informe o refresh token.'),
});

export const forgotPasswordBodySchema = z.object({
  email: emailSchema,
});

export const resetPasswordBodySchema = z.object({
  tokenHash: z
    .string({ error: 'Link inválido.' })
    .min(1, 'Link inválido.')
    .max(512, 'Link inválido.'),
  newPassword: passwordSchema,
});

export const updateProfileBodySchema = z
  .object({
    name: nameSchema.optional(),
    email: emailSchema.optional(),
    photoUrl: photoUrlSchema.optional(),
    currentPassword: z.string().optional(),
    newPassword: passwordSchema.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: 'Informe ao menos um campo para atualizar.',
  });

export type RegisterBody = z.infer<typeof registerBodySchema>;
export type UpdateProfileBody = z.infer<typeof updateProfileBodySchema>;
