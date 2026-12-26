import type { FastifyError, FastifyInstance } from 'fastify';

import { AppError, type ErrorBody } from '../lib/errors.js';

function body(code: string, message: string, details?: unknown): ErrorBody {
  return details === undefined
    ? { error: { code, message } }
    : { error: { code, message, details } };
}

/** Converte qualquer erro no formato padrão `{ error: { code, message, details? } }`. */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    reply
      .status(404)
      .send(
        body(
          'NOT_FOUND',
          `Rota ${request.method} ${request.url} não encontrada.`,
        ),
      );
  });

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      reply
        .status(error.statusCode)
        .send(body(error.code, error.message, error.details));
      return;
    }

    // Erros do próprio Fastify com status 4xx (JSON malformado, corpo grande demais etc.).
    const statusCode = error.statusCode ?? 500;
    if (statusCode >= 400 && statusCode < 500) {
      reply
        .status(statusCode)
        .send(body(error.code ?? 'BAD_REQUEST', error.message));
      return;
    }

    request.log.error({ err: error }, 'Erro não tratado');
    reply
      .status(500)
      .send(
        body('INTERNAL_ERROR', 'Erro interno do servidor. Tente novamente.'),
      );
  });
}
