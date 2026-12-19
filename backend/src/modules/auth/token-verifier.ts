import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';

import { UnauthorizedError } from '../../lib/errors.js';
import type { AuthIdentity } from './auth-provider.js';

export interface TokenVerifier {
  /** Valida o access token e devolve a identidade; lança UnauthorizedError se inválido. */
  verify(accessToken: string): Promise<AuthIdentity>;
}

export type TokenVerifierOptions = {
  /** Emissor esperado: `${SUPABASE_URL}/auth/v1`. */
  issuer: string;
  /** Audiência dos tokens de usuários logados no Supabase. */
  audience?: string;
  /**
   * Segredo HS256 (projetos Supabase com "Legacy JWT secret").
   * Sem ele, as chaves públicas são buscadas no JWKS do projeto.
   */
  jwtSecret?: string;
  /** Substitui o JWKS remoto (usado nos testes). */
  jwks?: JWTVerifyGetKey;
};

function identityFrom(payload: JWTPayload): AuthIdentity {
  const email = typeof payload.email === 'string' ? payload.email : '';
  if (!payload.sub || !email) {
    throw new UnauthorizedError('Token sem identificação do usuário.');
  }
  return { id: payload.sub, email: email.toLowerCase() };
}

export function createTokenVerifier(
  options: TokenVerifierOptions,
): TokenVerifier {
  const audience = options.audience ?? 'authenticated';
  const issuer = options.issuer.replace(/\/$/, '');
  const secret = options.jwtSecret
    ? new TextEncoder().encode(options.jwtSecret)
    : undefined;
  const jwks =
    options.jwks ??
    (secret
      ? undefined
      : createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)));

  return {
    async verify(accessToken) {
      try {
        const { payload } = secret
          ? await jwtVerify(accessToken, secret, {
              issuer,
              audience,
              algorithms: ['HS256'],
            })
          : await jwtVerify(accessToken, jwks as JWTVerifyGetKey, {
              issuer,
              audience,
            });
        return identityFrom(payload);
      } catch (error) {
        if (error instanceof UnauthorizedError) throw error;
        throw new UnauthorizedError('Sessão inválida ou expirada.');
      }
    },
  };
}
