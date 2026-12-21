import type { User } from '@/types/models';

/**
 * Fotos: um link (já salvo) ou o endereço de uma imagem escolhida no aparelho,
 * que o serviço envia. `null` remove; omitido mantém como está.
 * Se só o envio da foto falhar, o serviço lança ImageUploadError com o usuário salvo.
 */
export interface SignUpInput {
  name: string;
  email: string;
  password: string;
  photoUrl?: string | null;
}

export interface UpdateProfileInput {
  name: string;
  email: string;
  photoUrl?: string | null;
  currentPassword?: string;
  newPassword?: string;
}

export interface AuthService {
  signIn(email: string, password: string): Promise<User>;
  signUp(input: SignUpInput): Promise<User>;
  updateProfile(input: UpdateProfileInput): Promise<User>;
  requestPasswordReset(email: string): Promise<void>;
  signOut(): Promise<void>;
  getCurrentUser(): Promise<User | null>;
}
