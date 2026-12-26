import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(3333),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  /**
   * Atrás de proxy (Vercel, Render, Nginx): `true` para o limite de
   * requisições usar o IP real do cliente (X-Forwarded-For).
   */
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** Requisições por minuto por IP em toda a API. */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  DATABASE_URL: z.url({ message: 'DATABASE_URL deve ser uma URL válida' }),

  SUPABASE_URL: z.url({ message: 'SUPABASE_URL deve ser uma URL válida' }),
  SUPABASE_ANON_KEY: z.string().min(1, 'Informe SUPABASE_ANON_KEY'),
  SUPABASE_SERVICE_ROLE_KEY: z
    .string()
    .min(1, 'Informe SUPABASE_SERVICE_ROLE_KEY'),
  /** Só para projetos que ainda assinam tokens com o "Legacy JWT secret" (HS256). */
  SUPABASE_JWT_SECRET: z
    .string()
    .optional()
    .transform((value) => value || undefined),
  PASSWORD_RESET_REDIRECT_URL: z
    .union([z.url(), z.literal('')])
    .optional()
    .transform((value) => value || undefined),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Variáveis de ambiente inválidas:\n${details}`);
  }

  return result.data;
}
