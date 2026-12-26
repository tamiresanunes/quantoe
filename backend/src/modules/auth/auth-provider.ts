/**
 * Contrato do provedor de identidade. A implementação real usa o Supabase Auth
 * (supabase-auth-provider.ts); os testes usam uma implementação em memória.
 *
 * As implementações lançam os erros de src/lib/errors.ts (ex.: UnauthorizedError
 * para credenciais inválidas, ConflictError para e-mail já cadastrado).
 */

export type AuthIdentity = {
  /** UUID do usuário no provedor; é também o id do perfil em `users`. */
  id: string;
  email: string;
  /** Nome informado no cadastro, quando o provedor o devolve. */
  name?: string;
};

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  /** Instante de expiração do access token, em segundos desde a época Unix. */
  expiresAt: number;
};

export type SignUpResult = {
  identity: AuthIdentity;
  /** Nulo quando o provedor exige confirmação de e-mail antes do primeiro login. */
  session: AuthSession | null;
};

export type SignInResult = {
  identity: AuthIdentity;
  session: AuthSession;
};

export interface AuthProvider {
  signUp(input: {
    email: string;
    password: string;
    name: string;
  }): Promise<SignUpResult>;
  signIn(input: { email: string; password: string }): Promise<SignInResult>;
  refresh(refreshToken: string): Promise<SignInResult>;
  /** Encerra a sessão do token informado (as demais sessões continuam válidas). */
  signOut(accessToken: string): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  /**
   * Confere o token do link de redefinição, que só vale uma vez. Lança
   * AppError INVALID_RESET_LINK se for inválido, usado ou expirado.
   */
  verifyPasswordReset(tokenHash: string): Promise<SignInResult>;
  /** Encerra todas as sessões do usuário dono do token. */
  signOutEverywhere(accessToken: string): Promise<void>;
  updateCredentials(
    userId: string,
    changes: { email?: string; password?: string },
  ): Promise<void>;
  deleteUser(userId: string): Promise<void>;
}
