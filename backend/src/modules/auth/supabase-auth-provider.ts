import {
  createClient,
  isAuthError,
  type AuthError,
  type Session,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js';

import {
  AppError,
  ConflictError,
  InvalidResetLinkError,
  UnauthorizedError,
  ValidationError,
} from '../../lib/errors.js';
import type {
  AuthIdentity,
  AuthProvider,
  AuthSession,
} from './auth-provider.js';

export type SupabaseAuthProviderOptions = {
  url: string;
  /** Chave pública (anon/publishable): cadastro, login, refresh e recuperação de senha. */
  anonKey: string;
  /** Chave secreta (service_role/secret): operações administrativas. Nunca vai para o app. */
  serviceRoleKey: string;
  /** Página para onde o link de redefinição de senha aponta. */
  passwordResetRedirectUrl?: string;
};

const clientOptions = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};

function toIdentity(user: User): AuthIdentity {
  const name: unknown = user.user_metadata?.name;
  return {
    id: user.id,
    email: (user.email ?? '').toLowerCase(),
    ...(typeof name === 'string' && name.trim() ? { name: name.trim() } : {}),
  };
}

function toSession(session: Session): AuthSession {
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt:
      session.expires_at ?? Math.floor(Date.now() / 1000) + session.expires_in,
  };
}

/** Traduz erros do Supabase Auth para os erros padronizados da API. */
export function mapAuthError(error: AuthError | Error): AppError {
  if (!isAuthError(error)) {
    return new AppError(
      503,
      'AUTH_UNAVAILABLE',
      'Serviço de autenticação indisponível.',
    );
  }

  switch (error.code) {
    case 'invalid_credentials':
      return new UnauthorizedError('E-mail ou senha incorretos.');
    case 'email_not_confirmed':
      return new AppError(
        403,
        'EMAIL_NOT_CONFIRMED',
        'Confirme seu e-mail antes de entrar.',
      );
    case 'email_exists':
    case 'user_already_exists':
      return new ConflictError('Este e-mail já está cadastrado.');
    case 'weak_password':
      return new ValidationError(
        [{ field: 'password', message: 'A senha é muito fraca.' }],
        'Senha não atende aos requisitos.',
      );
    case 'email_address_invalid':
      return new ValidationError([
        { field: 'email', message: 'E-mail inválido.' },
      ]);
    case 'same_password':
      return new ValidationError([
        {
          field: 'newPassword',
          message: 'A nova senha deve ser diferente da atual.',
        },
      ]);
    case 'otp_expired':
      return new InvalidResetLinkError();
    case 'refresh_token_not_found':
    case 'refresh_token_already_used':
    case 'session_not_found':
    case 'session_expired':
    case 'bad_jwt':
      return new UnauthorizedError('Sessão inválida ou expirada.');
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return new AppError(
        429,
        'TOO_MANY_REQUESTS',
        'Muitas tentativas. Aguarde um pouco e tente novamente.',
      );
    case 'signup_disabled':
      return new AppError(
        403,
        'SIGNUP_DISABLED',
        'Novos cadastros estão desativados.',
      );
    default:
      if (error.status === 400 || error.status === 422) {
        return new ValidationError(undefined, error.message);
      }
      return new AppError(
        503,
        'AUTH_UNAVAILABLE',
        'Serviço de autenticação indisponível.',
      );
  }
}

export function createSupabaseAuthProvider(
  options: SupabaseAuthProviderOptions,
): AuthProvider {
  // Um cliente novo por operação pública evita que a sessão de uma requisição
  // fique guardada no cliente e vaze para outra.
  const publicClient = (): SupabaseClient =>
    createClient(options.url, options.anonKey, clientOptions);
  const admin = createClient(options.url, options.serviceRoleKey, clientOptions)
    .auth.admin;

  return {
    async signUp({ email, password, name }) {
      const { data, error } = await publicClient().auth.signUp({
        email,
        password,
        options: { data: { name } },
      });
      if (error) throw mapAuthError(error);
      if (!data.user) throw mapAuthError(new Error('Cadastro sem usuário'));

      // Com confirmação de e-mail ativa, o Supabase devolve um usuário "falso",
      // sem identidades, quando o e-mail já existe.
      if (data.user.identities?.length === 0) {
        throw new ConflictError('Este e-mail já está cadastrado.');
      }

      return {
        identity: toIdentity(data.user),
        session: data.session ? toSession(data.session) : null,
      };
    },

    async signIn({ email, password }) {
      const { data, error } = await publicClient().auth.signInWithPassword({
        email,
        password,
      });
      if (error) throw mapAuthError(error);
      return {
        identity: toIdentity(data.user),
        session: toSession(data.session),
      };
    },

    async refresh(refreshToken) {
      const { data, error } = await publicClient().auth.refreshSession({
        refresh_token: refreshToken,
      });
      if (error) throw mapAuthError(error);
      if (!data.user || !data.session) {
        throw new UnauthorizedError('Sessão inválida ou expirada.');
      }
      return {
        identity: toIdentity(data.user),
        session: toSession(data.session),
      };
    },

    async signOut(accessToken) {
      const { error } = await admin.signOut(accessToken, 'local');
      // Sessão já encerrada não é erro para quem está saindo.
      if (
        error &&
        !['session_not_found', 'bad_jwt'].includes(error.code ?? '')
      ) {
        throw mapAuthError(error);
      }
    },

    async requestPasswordReset(email) {
      const { error } = await publicClient().auth.resetPasswordForEmail(email, {
        redirectTo: options.passwordResetRedirectUrl,
      });
      // Só falhas de infraestrutura sobem; "e-mail não encontrado" não é revelado.
      if (error && (error.status ?? 500) >= 500) throw mapAuthError(error);
      if (error?.code === 'over_email_send_rate_limit')
        throw mapAuthError(error);
    },

    async verifyPasswordReset(tokenHash) {
      const { data, error } = await publicClient().auth.verifyOtp({
        type: 'recovery',
        token_hash: tokenHash,
      });
      if (error) {
        const mapped = mapAuthError(error);
        // Token malformado também é só um link inválido para a pessoa.
        throw mapped instanceof ValidationError
          ? new InvalidResetLinkError()
          : mapped;
      }
      if (!data.user || !data.session) throw new InvalidResetLinkError();
      return {
        identity: toIdentity(data.user),
        session: toSession(data.session),
      };
    },

    async signOutEverywhere(accessToken) {
      const { error } = await admin.signOut(accessToken, 'global');
      if (error) throw mapAuthError(error);
    },

    async updateCredentials(userId, changes) {
      const { error } = await admin.updateUserById(userId, {
        ...(changes.email ? { email: changes.email, email_confirm: true } : {}),
        ...(changes.password ? { password: changes.password } : {}),
      });
      if (error) throw mapAuthError(error);
    },

    async deleteUser(userId) {
      const { error } = await admin.deleteUser(userId);
      if (error && error.code !== 'user_not_found') throw mapAuthError(error);
    },
  };
}
