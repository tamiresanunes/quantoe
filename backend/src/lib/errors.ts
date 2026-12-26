/** Formato padrão de erro devolvido pela API. */
export type ErrorBody = {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
};

/** Erro de domínio com status HTTP e código estável, que o app pode tratar. */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class ValidationError extends AppError {
  constructor(details: unknown, message = 'Dados inválidos.') {
    super(400, 'VALIDATION_ERROR', message, details);
    this.name = 'ValidationError';
  }
}

export class InvalidResetLinkError extends AppError {
  constructor() {
    super(
      400,
      'INVALID_RESET_LINK',
      'Link inválido ou expirado. Peça um novo em "Esqueci minha senha", no aplicativo.',
    );
    this.name = 'InvalidResetLinkError';
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Autenticação necessária.') {
    super(401, 'UNAUTHORIZED', message);
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Você não tem permissão para acessar este recurso.') {
    super(403, 'FORBIDDEN', message);
    this.name = 'ForbiddenError';
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Recurso não encontrado.') {
    super(404, 'NOT_FOUND', message);
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super(409, 'CONFLICT', message, details);
    this.name = 'ConflictError';
  }
}
