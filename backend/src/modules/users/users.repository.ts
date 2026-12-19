import { ConflictError } from '../../lib/errors.js';
import type { PrismaClient } from '../../lib/prisma.js';

export type UserProfile = {
  id: string;
  name: string;
  email: string;
  photoUrl: string | null;
};

export type CreateUserData = UserProfile;

export type UpdateUserData = Partial<
  Pick<UserProfile, 'name' | 'email' | 'photoUrl'>
>;

export interface UsersRepository {
  findById(id: string): Promise<UserProfile | null>;
  findByEmail(email: string): Promise<UserProfile | null>;
  create(data: CreateUserData): Promise<UserProfile>;
  update(id: string, data: UpdateUserData): Promise<UserProfile>;
}

const profileSelect = {
  id: true,
  name: true,
  email: true,
  photoUrl: true,
} as const;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}

export function createPrismaUsersRepository(
  prisma: PrismaClient,
): UsersRepository {
  return {
    findById(id) {
      return prisma.user.findUnique({ where: { id }, select: profileSelect });
    },

    findByEmail(email) {
      return prisma.user.findUnique({
        where: { email: email.toLowerCase() },
        select: profileSelect,
      });
    },

    async create(data) {
      try {
        return await prisma.user.create({
          data: { ...data, email: data.email.toLowerCase() },
          select: profileSelect,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictError('Este e-mail já está cadastrado.');
        }
        throw error;
      }
    },

    async update(id, data) {
      try {
        return await prisma.user.update({
          where: { id },
          data: data.email
            ? { ...data, email: data.email.toLowerCase() }
            : data,
          select: profileSelect,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictError('Este e-mail já está cadastrado.');
        }
        throw error;
      }
    },
  };
}
