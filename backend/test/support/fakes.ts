import { randomUUID } from 'node:crypto';

import type { FastifyInstance } from 'fastify';
import { SignJWT } from 'jose';
import { vi } from 'vitest';

import { buildApp } from '../../src/app.js';
import { ConflictError, UnauthorizedError } from '../../src/lib/errors.js';
import type { PrismaClient } from '../../src/lib/prisma.js';
import type {
  AuthIdentity,
  AuthProvider,
  AuthSession,
} from '../../src/modules/auth/auth-provider.js';
import { createTokenVerifier } from '../../src/modules/auth/token-verifier.js';
import type {
  UserProfile,
  UsersRepository,
} from '../../src/modules/users/users.repository.js';

export const TEST_ISSUER = 'https://test-project.supabase.co/auth/v1';
export const TEST_JWT_SECRET = 'segredo-de-teste-com-pelo-menos-32-caracteres';

/** Assina um access token no mesmo formato do Supabase (HS256). */
export async function signAccessToken(
  identity: { id: string; email: string },
  options: { expiresIn?: string; secret?: string; issuer?: string } = {},
): Promise<string> {
  return new SignJWT({ email: identity.email, role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(identity.id)
    .setIssuer(options.issuer ?? TEST_ISSUER)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? '1h')
    .sign(new TextEncoder().encode(options.secret ?? TEST_JWT_SECRET));
}

type FakeAccount = AuthIdentity & { password: string };

/** Provedor de autenticação em memória com o mesmo comportamento do Supabase. */
export function createFakeAuthProvider() {
  const accounts = new Map<string, FakeAccount>();
  const refreshTokens = new Map<string, string>();
  const revokedTokens = new Set<string>();

  async function newSession(account: FakeAccount): Promise<AuthSession> {
    const refreshToken = randomUUID();
    refreshTokens.set(refreshToken, account.id);
    return {
      accessToken: await signAccessToken(account),
      refreshToken,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    };
  }

  function findByEmail(email: string): FakeAccount | undefined {
    return [...accounts.values()].find((account) => account.email === email);
  }

  function identityOf(account: FakeAccount): AuthIdentity {
    return { id: account.id, email: account.email, name: account.name };
  }

  const provider: AuthProvider = {
    signUp: vi.fn(async ({ email, password, name }) => {
      if (findByEmail(email)) {
        throw new ConflictError('Este e-mail já está cadastrado.');
      }
      const account = { id: randomUUID(), email, password, name };
      accounts.set(account.id, account);
      return {
        identity: identityOf(account),
        session: await newSession(account),
      };
    }),

    signIn: vi.fn(async ({ email, password }) => {
      const account = findByEmail(email);
      if (!account || account.password !== password) {
        throw new UnauthorizedError('E-mail ou senha incorretos.');
      }
      return {
        identity: identityOf(account),
        session: await newSession(account),
      };
    }),

    refresh: vi.fn(async (refreshToken) => {
      const userId = refreshTokens.get(refreshToken);
      const account = userId ? accounts.get(userId) : undefined;
      if (!account) throw new UnauthorizedError('Sessão inválida ou expirada.');
      refreshTokens.delete(refreshToken);
      return {
        identity: identityOf(account),
        session: await newSession(account),
      };
    }),

    signOut: vi.fn(async (accessToken) => {
      revokedTokens.add(accessToken);
    }),

    requestPasswordReset: vi.fn(async () => undefined),

    updateCredentials: vi.fn(async (userId, changes) => {
      const account = accounts.get(userId);
      if (!account) throw new UnauthorizedError();
      if (changes.email) account.email = changes.email;
      if (changes.password) account.password = changes.password;
    }),

    deleteUser: vi.fn(async (userId) => {
      accounts.delete(userId);
    }),
  };

  return { provider, accounts, revokedTokens };
}

/** Repositório de usuários em memória, com a mesma regra de e-mail único do banco. */
export function createInMemoryUsersRepository(): UsersRepository & {
  rows: Map<string, UserProfile>;
} {
  const rows = new Map<string, UserProfile>();

  const assertEmailFree = (email: string, exceptId?: string) => {
    const owner = [...rows.values()].find((row) => row.email === email);
    if (owner && owner.id !== exceptId) {
      throw new ConflictError('Este e-mail já está cadastrado.');
    }
  };

  return {
    rows,
    async findById(id) {
      return rows.get(id) ?? null;
    },
    async findByEmail(email) {
      const normalized = email.toLowerCase();
      return [...rows.values()].find((row) => row.email === normalized) ?? null;
    },
    async create(data) {
      const row = { ...data, email: data.email.toLowerCase() };
      assertEmailFree(row.email);
      rows.set(row.id, row);
      return { ...row };
    },
    async update(id, data) {
      const current = rows.get(id);
      if (!current) throw new Error(`Usuário ${id} não existe`);
      const next = {
        ...current,
        ...data,
        ...(data.email ? { email: data.email.toLowerCase() } : {}),
      };
      assertEmailFree(next.email, id);
      rows.set(id, next);
      return { ...next };
    },
  };
}

export function fakePrisma(
  queryRaw: () => Promise<unknown> = async () => [{ '?column?': 1 }],
): PrismaClient {
  return { $queryRaw: vi.fn(queryRaw) } as unknown as PrismaClient;
}

export type TestContext = {
  app: FastifyInstance;
  auth: ReturnType<typeof createFakeAuthProvider>;
  users: ReturnType<typeof createInMemoryUsersRepository>;
};

/** Monta a API com provedor de auth, verificador de token e repositórios de teste. */
export async function buildTestApp(
  options: { prisma?: PrismaClient } = {},
): Promise<TestContext> {
  const auth = createFakeAuthProvider();
  const users = createInMemoryUsersRepository();
  const app = await buildApp({
    prisma: options.prisma ?? fakePrisma(),
    auth: {
      provider: auth.provider,
      verifier: createTokenVerifier({
        issuer: TEST_ISSUER,
        jwtSecret: TEST_JWT_SECRET,
      }),
    },
    repositories: { users },
  });
  return { app, auth, users };
}
