import {
  apiRequest,
  clearSession,
  refreshSession,
  saveSession,
  type ApiAuthResult,
  type ApiSession,
} from '@/services/api/api-client';
import { syncImage, withImage } from '@/services/api/api-images';
import type {
  AuthService,
  SignUpInput,
  UpdateProfileInput,
} from '@/services/contracts/auth-service';
import type { User } from '@/types/models';

/** Mensagem para quando o projeto exige confirmar o e-mail antes do primeiro login. */
export const CONFIRM_EMAIL_MESSAGE =
  'Conta criada! Enviamos um link de confirmação para o seu e-mail. Confirme e depois entre.';

const PHOTO_FAILED = 'A foto de perfil não foi enviada.';

function toUser(user: User): User {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    photoUrl: user.photoUrl ?? null,
  };
}

/** Autenticação e perfil com a API do QuantoÉ (RF01, RF02). */
export const apiAuthService: AuthService = {
  async signIn(email, password) {
    const result = await apiRequest<ApiAuthResult>('/auth/login', {
      method: 'POST',
      auth: false,
      body: { email: email.trim(), password },
    });
    await saveSession(result.session);
    return toUser(result.user);
  },

  async signUp(input: SignUpInput) {
    const result = await apiRequest<{
      user: User;
      session: ApiSession | null;
    }>('/auth/register', {
      method: 'POST',
      auth: false,
      body: {
        name: input.name.trim(),
        email: input.email.trim(),
        password: input.password,
      },
    });
    if (!result.session) throw new Error(CONFIRM_EMAIL_MESSAGE);
    await saveSession(result.session);
    // A foto é enviada com a sessão já criada.
    return withImage(
      toUser(result.user),
      () => syncImage<{ user: User }>('/me/photo', null, input.photoUrl),
      (response) => toUser(response.user),
      PHOTO_FAILED,
    );
  },

  async updateProfile(input: UpdateProfileInput) {
    const result = await apiRequest<{ user: User }>('/me', {
      method: 'PATCH',
      body: {
        name: input.name.trim(),
        email: input.email.trim(),
        ...(input.currentPassword
          ? { currentPassword: input.currentPassword }
          : {}),
        ...(input.newPassword ? { newPassword: input.newPassword } : {}),
      },
    });
    const saved = toUser(result.user);
    return withImage(
      saved,
      () =>
        syncImage<{ user: User }>('/me/photo', saved.photoUrl, input.photoUrl),
      (response) => toUser(response.user),
      PHOTO_FAILED,
    );
  },

  async requestPasswordReset(email) {
    await apiRequest<void>('/auth/forgot-password', {
      method: 'POST',
      auth: false,
      body: { email: email.trim() },
    });
  },

  async signOut() {
    try {
      await apiRequest<void>('/auth/logout', { method: 'POST' });
    } catch {
      // Sem conexão ou sessão já vencida: a sessão local sai do mesmo jeito.
    } finally {
      await clearSession();
    }
  },

  async getCurrentUser() {
    const user = await refreshSession();
    return user ? toUser(user) : null;
  },
};
