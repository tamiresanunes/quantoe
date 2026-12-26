import type { FastifyBaseLogger } from 'fastify';

import {
  ConflictError,
  UnauthorizedError,
  ValidationError,
} from '../../lib/errors.js';
import type { ImageDiscarder } from '../images/images.service.js';
import type {
  UserProfile,
  UsersRepository,
} from '../users/users.repository.js';
import type {
  AuthIdentity,
  AuthProvider,
  AuthSession,
} from './auth-provider.js';
import type { RegisterBody, UpdateProfileBody } from './auth.schemas.js';

export type AuthResult = { user: UserProfile; session: AuthSession };
export type RegisterResult = { user: UserProfile; session: AuthSession | null };

export type AuthServiceDeps = {
  provider: AuthProvider;
  users: UsersRepository;
  logger: FastifyBaseLogger;
  /** Chamado depois que um perfil novo é salvo (ex.: criar as categorias padrão). */
  onProfileCreated?: (userId: string) => Promise<void>;
  /** Apaga do Storage a foto substituída ou removida. */
  images?: ImageDiscarder;
};

export function createAuthService({
  provider,
  users,
  logger,
  onProfileCreated,
  images,
}: AuthServiceDeps) {
  /** Uma falha aqui não desfaz o cadastro: o perfil já existe e pode ser usado. */
  async function afterProfileCreated(userId: string): Promise<void> {
    if (!onProfileCreated) return;
    await onProfileCreated(userId).catch((error: unknown) => {
      logger.error({ err: error, userId }, 'Falha ao preparar o novo perfil');
    });
  }

  /**
   * Garante que o usuário autenticado tenha perfil no banco. Cobre contas criadas
   * fora da API (ex.: painel do Supabase) ou um cadastro interrompido.
   */
  async function ensureProfile(identity: AuthIdentity): Promise<UserProfile> {
    const existing = await users.findById(identity.id);
    if (existing) return existing;

    const profile = await users.create({
      id: identity.id,
      email: identity.email,
      name: identity.name ?? identity.email.split('@')[0] ?? identity.email,
      photoUrl: null,
    });
    await afterProfileCreated(profile.id);
    return profile;
  }

  return {
    ensureProfile,

    async register(input: RegisterBody): Promise<RegisterResult> {
      if (await users.findByEmail(input.email)) {
        throw new ConflictError('Este e-mail já está cadastrado.');
      }

      const { identity, session } = await provider.signUp({
        email: input.email,
        password: input.password,
        name: input.name,
      });

      try {
        const user = await users.create({
          id: identity.id,
          name: input.name,
          email: identity.email,
          photoUrl: input.photoUrl ?? null,
        });
        await afterProfileCreated(user.id);
        return { user, session };
      } catch (error) {
        // Desfaz a conta no provedor para o e-mail não ficar "preso" sem perfil.
        await provider
          .deleteUser(identity.id)
          .catch((rollbackError: unknown) => {
            logger.error(
              { err: rollbackError, userId: identity.id },
              'Falha ao desfazer cadastro no provedor de autenticação',
            );
          });
        throw error;
      }
    },

    async login(input: {
      email: string;
      password: string;
    }): Promise<AuthResult> {
      const { identity, session } = await provider.signIn(input);
      return { user: await ensureProfile(identity), session };
    },

    async refresh(refreshToken: string): Promise<AuthResult> {
      const { identity, session } = await provider.refresh(refreshToken);
      return { user: await ensureProfile(identity), session };
    },

    async logout(accessToken: string): Promise<void> {
      await provider.signOut(accessToken);
    },

    async requestPasswordReset(email: string): Promise<void> {
      await provider.requestPasswordReset(email);
    },

    /**
     * Troca a senha a partir do link do e-mail. Só aceita o token de
     * recuperação: um access token comum não serve (para isso há `PATCH /me`,
     * que exige a senha atual). As sessões abertas são encerradas.
     */
    async resetPassword(input: {
      tokenHash: string;
      newPassword: string;
    }): Promise<void> {
      const { identity, session } = await provider.verifyPasswordReset(
        input.tokenHash,
      );
      await provider.updateCredentials(identity.id, {
        password: input.newPassword,
      });
      await provider
        .signOutEverywhere(session.accessToken)
        .catch((error: unknown) => {
          logger.error(
            { err: error, userId: identity.id },
            'Falha ao encerrar as sessões após redefinir a senha',
          );
        });
    },

    async updateProfile(
      identity: AuthIdentity,
      input: UpdateProfileBody,
    ): Promise<UserProfile> {
      const current = await ensureProfile(identity);
      const emailChanged =
        input.email !== undefined && input.email !== current.email;

      if (emailChanged || input.newPassword !== undefined) {
        await confirmCurrentPassword(current.email, input.currentPassword);
      }

      if (emailChanged) {
        const owner = await users.findByEmail(input.email as string);
        if (owner && owner.id !== current.id) {
          throw new ConflictError('Este e-mail já está cadastrado.');
        }
      }

      if (emailChanged || input.newPassword !== undefined) {
        await provider.updateCredentials(current.id, {
          ...(emailChanged ? { email: input.email } : {}),
          ...(input.newPassword ? { password: input.newPassword } : {}),
        });
      }

      try {
        const updated = await users.update(current.id, {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.photoUrl !== undefined ? { photoUrl: input.photoUrl } : {}),
          ...(emailChanged ? { email: input.email } : {}),
        });
        if (current.photoUrl !== updated.photoUrl) {
          await images?.discard(current.id, [current.photoUrl]);
        }
        return updated;
      } catch (error) {
        if (emailChanged) {
          // Mantém o e-mail do provedor igual ao do perfil.
          await provider
            .updateCredentials(current.id, { email: current.email })
            .catch((rollbackError: unknown) => {
              logger.error(
                { err: rollbackError, userId: current.id },
                'Falha ao restaurar o e-mail no provedor de autenticação',
              );
            });
        }
        throw error;
      }
    },
  };

  async function confirmCurrentPassword(
    email: string,
    currentPassword: string | undefined,
  ): Promise<void> {
    if (!currentPassword) {
      throw new ValidationError([
        {
          field: 'currentPassword',
          message: 'Informe a senha atual para alterar e-mail ou senha.',
        },
      ]);
    }

    try {
      await provider.signIn({ email, password: currentPassword });
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        throw new ValidationError([
          { field: 'currentPassword', message: 'Senha atual incorreta.' },
        ]);
      }
      throw error;
    }
  }
}

export type AuthService = ReturnType<typeof createAuthService>;
