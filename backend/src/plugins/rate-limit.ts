import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';

/**
 * Limites das rotas de autenticação, por IP. Seguram força bruta no login e
 * o abuso do "esqueci minha senha" (cada chamada envia um e-mail).
 */
export const AUTH_RATE_LIMITS = {
  login: { max: 10, timeWindow: '1 minute' },
  register: { max: 5, timeWindow: '10 minutes' },
  refresh: { max: 30, timeWindow: '1 minute' },
  forgotPassword: { max: 5, timeWindow: '15 minutes' },
  resetPassword: { max: 10, timeWindow: '15 minutes' },
} as const;

export const TOO_MANY_REQUESTS_MESSAGE =
  'Muitas tentativas em pouco tempo. Aguarde um pouco e tente de novo.';

/**
 * Limite de requisições por IP em toda a API, com os limites menores acima
 * nas rotas que os declaram. A contagem fica na memória de cada instância:
 * com várias instâncias (serverless), cada uma conta a sua.
 */
export async function registerRateLimit(
  app: FastifyInstance,
  maxPerMinute: number,
): Promise<void> {
  await app.register(rateLimit, {
    global: true,
    max: maxPerMinute,
    timeWindow: '1 minute',
    errorResponseBuilder: () =>
      Object.assign(new Error(TOO_MANY_REQUESTS_MESSAGE), {
        statusCode: 429,
        code: 'TOO_MANY_REQUESTS',
      }),
  });
}
