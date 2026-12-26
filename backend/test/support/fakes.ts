import { randomUUID } from 'node:crypto';

import type { FastifyInstance } from 'fastify';
import { SignJWT } from 'jose';
import { vi } from 'vitest';

import { buildApp } from '../../src/app.js';
import {
  ConflictError,
  InvalidResetLinkError,
  UnauthorizedError,
} from '../../src/lib/errors.js';
import type { PrismaClient } from '../../src/lib/prisma.js';
import type {
  AuthIdentity,
  AuthProvider,
  AuthSession,
} from '../../src/modules/auth/auth-provider.js';
import { createTokenVerifier } from '../../src/modules/auth/token-verifier.js';
import { SYSTEM_BRANDS } from '../../src/data/system-brands.js';
import { normalizeName } from '../../src/lib/text.js';
import type { BrandTier } from '../../src/modules/brands/brand-tiers.js';
import type {
  BrandRecord,
  BrandsRepository,
} from '../../src/modules/brands/brands.repository.js';
import type {
  CategoriesRepository,
  CategoryRecord,
} from '../../src/modules/categories/categories.repository.js';
import {
  formatPieceCode,
  type PieceRecord,
  type PiecesRepository,
  type StockMovementRecord,
} from '../../src/modules/pieces/pieces.repository.js';
import type { AlertSettings } from '../../src/modules/alerts/alert-rules.js';
import {
  isImageBucket,
  type ImageStorage,
} from '../../src/modules/images/image-storage.js';
import type { PreferencesRepository } from '../../src/modules/alerts/preferences.repository.js';
import type {
  StoreRecord,
  StoresRepository,
} from '../../src/modules/stores/stores.repository.js';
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
  /** token do link de redefinição → id do usuário */
  const resetTokens = new Map<string, string>();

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

    verifyPasswordReset: vi.fn(async (tokenHash) => {
      const account = accounts.get(resetTokens.get(tokenHash) ?? '');
      resetTokens.delete(tokenHash);
      if (!account) throw new InvalidResetLinkError();
      return {
        identity: identityOf(account),
        session: await newSession(account),
      };
    }),

    signOutEverywhere: vi.fn(async (accessToken) => {
      revokedTokens.add(accessToken);
      refreshTokens.clear();
    }),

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

  return { provider, accounts, revokedTokens, resetTokens };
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

/** Repositório de lojas em memória. `pieceCounts` simula as peças não vendidas. */
export function createInMemoryStoresRepository(): StoresRepository & {
  rows: Map<string, Omit<StoreRecord, 'pieceCount'>>;
  pieceCounts: Map<string, number>;
} {
  const rows = new Map<string, Omit<StoreRecord, 'pieceCount'>>();
  const pieceCounts = new Map<string, number>();
  let clock = Date.UTC(2026, 0, 1);

  const withCount = (row: Omit<StoreRecord, 'pieceCount'>): StoreRecord => ({
    ...row,
    pieceCount: pieceCounts.get(row.id) ?? 0,
  });

  return {
    rows,
    pieceCounts,
    async listByOwner(ownerId) {
      return [...rows.values()]
        .filter((row) => row.ownerId === ownerId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map(withCount);
    },
    async findById(id) {
      const row = rows.get(id);
      return row ? withCount(row) : null;
    },
    async create(data) {
      const now = new Date((clock += 1000));
      const row = { ...data, id: randomUUID(), createdAt: now, updatedAt: now };
      rows.set(row.id, row);
      return withCount(row);
    },
    async update(id, data) {
      const current = rows.get(id);
      if (!current) throw new Error(`Loja ${id} não existe`);
      const next = {
        ...current,
        ...data,
        updatedAt: new Date((clock += 1000)),
      };
      rows.set(id, next);
      return withCount(next);
    },
    async delete(id) {
      rows.delete(id);
      pieceCounts.delete(id);
    },
  };
}

/** Repositório de categorias em memória. `pieceCounts` simula peças vinculadas. */
export function createInMemoryCategoriesRepository(): CategoriesRepository & {
  rows: Map<string, CategoryRecord>;
  pieceCounts: Map<string, number>;
} {
  const rows = new Map<string, CategoryRecord>();
  const pieceCounts = new Map<string, number>();
  let clock = Date.UTC(2026, 0, 1);

  const assertUnique = (
    ownerId: string,
    normalizedName: string,
    id?: string,
  ) => {
    const clash = [...rows.values()].find(
      (row) =>
        row.ownerId === ownerId &&
        row.normalizedName === normalizedName &&
        row.id !== id,
    );
    if (clash) throw Object.assign(new Error('unique'), { code: 'P2002' });
  };

  const repo: CategoriesRepository = {
    async listByOwner(ownerId) {
      return [...rows.values()]
        .filter((row) => row.ownerId === ownerId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    },
    async findById(id) {
      return rows.get(id) ?? null;
    },
    async findByNormalizedName(ownerId, normalizedName) {
      return (
        [...rows.values()].find(
          (row) =>
            row.ownerId === ownerId && row.normalizedName === normalizedName,
        ) ?? null
      );
    },
    async create(data) {
      assertUnique(data.ownerId, data.normalizedName);
      const row = {
        ...data,
        id: randomUUID(),
        createdAt: new Date((clock += 1000)),
      };
      rows.set(row.id, row);
      return { ...row };
    },
    async createMany(data) {
      for (const item of data) {
        if (
          !(await repo.findByNormalizedName(item.ownerId, item.normalizedName))
        ) {
          await repo.create(item);
        }
      }
    },
    async update(id, data) {
      const current = rows.get(id);
      if (!current) throw new Error(`Categoria ${id} não existe`);
      const next = { ...current, ...data };
      assertUnique(next.ownerId, next.normalizedName, id);
      rows.set(id, next);
      return { ...next };
    },
    async delete(id) {
      rows.delete(id);
    },
    async countPieces(categoryId) {
      return pieceCounts.get(categoryId) ?? 0;
    },
  };

  return Object.assign(repo, { rows, pieceCounts });
}

/** Repositório de marcas em memória, já com as marcas do sistema. */
export function createInMemoryBrandsRepository(): BrandsRepository & {
  rows: Map<string, BrandRecord>;
  pieceCounts: Map<string, number>;
} {
  const rows = new Map<string, BrandRecord>();
  const pieceCounts = new Map<string, number>();

  for (const [tier, names] of Object.entries(SYSTEM_BRANDS) as [
    BrandTier,
    readonly string[],
  ][]) {
    for (const name of names) {
      const id = randomUUID();
      rows.set(id, {
        id,
        ownerId: null,
        name,
        normalizedName: normalizeName(name),
        tier,
        country: null,
        minValueCents: null,
        maxValueCents: null,
      });
    }
  }

  const visible = (ownerId: string) =>
    [...rows.values()].filter(
      (row) => row.ownerId === null || row.ownerId === ownerId,
    );

  return {
    rows,
    pieceCounts,
    async listVisible(ownerId) {
      return visible(ownerId).sort((a, b) =>
        a.normalizedName.localeCompare(b.normalizedName),
      );
    },
    async findById(id) {
      return rows.get(id) ?? null;
    },
    async findVisibleByNormalizedName(ownerId, normalizedName) {
      return (
        visible(ownerId).find((row) => row.normalizedName === normalizedName) ??
        null
      );
    },
    async create(data) {
      const row = { ...data, id: randomUUID() };
      rows.set(row.id, row);
      return { ...row };
    },
    async update(id, data) {
      const current = rows.get(id);
      if (!current) throw new Error(`Marca ${id} não existe`);
      const next = { ...current, ...data };
      rows.set(id, next);
      return { ...next };
    },
    async delete(id) {
      rows.delete(id);
    },
    async countPieces(brandId) {
      return pieceCounts.get(brandId) ?? 0;
    },
  };
}

/**
 * Repositório de peças em memória, com a mesma numeração de códigos por usuário
 * e os mesmos filtros do Prisma. `names` dá os nomes normalizados de marca e
 * categoria usados na busca.
 */
export function createInMemoryPiecesRepository(
  names: {
    category?: (id: string) => string | undefined;
    brand?: (id: string) => string | undefined;
  } = {},
): PiecesRepository & {
  rows: Map<string, PieceRecord>;
  movements: Map<string, StockMovementRecord[]>;
} {
  const rows = new Map<string, PieceRecord>();
  const movements = new Map<string, StockMovementRecord[]>();
  const sequences = new Map<string, number>();
  let clock = Date.UTC(2026, 0, 1);
  const tick = () => new Date((clock += 1000));

  return {
    rows,
    movements,
    async listByStore(storeId, filters = {}) {
      const has = <T>(list: T[] | undefined, value: T) =>
        !list?.length || list.includes(value);
      const priced =
        filters.minPriceCents !== undefined ||
        filters.maxPriceCents !== undefined;
      const search = filters.search;
      const recent = (a: PieceRecord, b: PieceRecord) =>
        b.createdAt.getTime() - a.createdAt.getTime();

      return [...rows.values()]
        .filter((row) => row.storeId === storeId)
        .filter((row) => has(filters.categoryIds, row.categoryId))
        .filter((row) => has(filters.brandIds, row.brandId))
        .filter((row) => has(filters.conditions, row.condition))
        .filter((row) => has(filters.statuses, row.status))
        .filter((row) => {
          if (!priced) return true;
          const price = row.finalPriceCents;
          return (
            price !== null &&
            price >= (filters.minPriceCents ?? -Infinity) &&
            price <= (filters.maxPriceCents ?? Infinity)
          );
        })
        .filter(
          (row) =>
            !search ||
            normalizeName(row.name).includes(search) ||
            row.code.toLowerCase().includes(search) ||
            (names.brand?.(row.brandId) ?? '').includes(search) ||
            (names.category?.(row.categoryId) ?? '').includes(search),
        )
        .sort((a, b) => {
          const sort = filters.sort ?? 'recent';
          if (sort === 'recent') return recent(a, b);
          const pa = a.finalPriceCents;
          const pb = b.finalPriceCents;
          if (pa === pb) return recent(a, b);
          if (pa === null) return 1;
          if (pb === null) return -1;
          return sort === 'price_asc' ? pa - pb : pb - pa;
        })
        .map((row) => ({ ...row }));
    },
    async findById(id) {
      const row = rows.get(id);
      return row ? { ...row } : null;
    },
    async listMovements(pieceId) {
      return [...(movements.get(pieceId) ?? [])];
    },
    async create(ownerId, data) {
      const sequence = (sequences.get(ownerId) ?? 0) + 1;
      sequences.set(ownerId, sequence);
      const now = tick();
      const row: PieceRecord = {
        ...data,
        id: randomUUID(),
        code: formatPieceCode(sequence),
        createdAt: now,
        updatedAt: now,
      };
      rows.set(row.id, row);
      return { ...row };
    },
    async update(id, data) {
      const current = rows.get(id);
      if (!current) throw new Error(`Peça ${id} não existe`);
      const next = { ...current, ...data, updatedAt: tick() };
      rows.set(id, next);
      return { ...next };
    },
    async delete(id) {
      rows.delete(id);
      movements.delete(id);
    },
    async listUnsoldByBrand(brandId) {
      return [...rows.values()]
        .filter((row) => row.brandId === brandId && row.status !== 'sold')
        .map((row) => ({ ...row }));
    },
    async setSuggestedPrices(updates) {
      for (const { id, suggestedPriceCents } of updates) {
        const current = rows.get(id);
        if (current) rows.set(id, { ...current, suggestedPriceCents });
      }
    },
    async applyMovement(pieceId, expectedQuantity, next, movement) {
      const current = rows.get(pieceId);
      if (!current || current.quantity !== expectedQuantity) return null;
      const updated = { ...current, ...next, updatedAt: tick() };
      rows.set(pieceId, updated);
      movements.set(pieceId, [
        ...(movements.get(pieceId) ?? []),
        {
          ...movement,
          id: randomUUID(),
          balanceAfter: next.quantity,
          createdAt: tick(),
        },
      ]);
      return { ...updated };
    },
  };
}

/** Preferências de alerta em memória, por loja. */
export function createInMemoryPreferencesRepository(): PreferencesRepository & {
  settings: Map<string, AlertSettings>;
  minimums: Map<string, Map<string, number>>;
} {
  const settings = new Map<string, AlertSettings>();
  const minimums = new Map<string, Map<string, number>>();
  return {
    settings,
    minimums,
    async get(storeId) {
      return {
        settings: settings.has(storeId) ? { ...settings.get(storeId)! } : null,
        minimums: new Map(minimums.get(storeId) ?? []),
      };
    },
    async save(storeId, data) {
      settings.set(storeId, { ...data.settings });
      const own = new Map(minimums.get(storeId) ?? []);
      for (const categoryId of data.clearMinimums) own.delete(categoryId);
      for (const { categoryId, minimum } of data.setMinimums) {
        own.set(categoryId, minimum);
      }
      minimums.set(storeId, own);
    },
  };
}

/** Cadastra um usuário pela API e devolve o perfil e o cabeçalho de autorização. */
export async function registerUser(
  app: FastifyInstance,
  data: { name: string; email: string; password?: string },
): Promise<{ user: UserProfile; headers: { authorization: string } }> {
  const response = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { password: 'senha-forte-123', ...data },
  });
  if (response.statusCode !== 201) {
    throw new Error(`Cadastro falhou: ${response.body}`);
  }
  const body = response.json();
  return {
    user: body.user,
    headers: { authorization: `Bearer ${body.session.accessToken}` },
  };
}

export const TEST_STORAGE_URL = 'https://storage.test/public/';

/** Storage de imagens em memória. `files` usa a chave `<bucket>/<caminho>`. */
export function createInMemoryImageStorage(): ImageStorage & {
  files: Map<string, { data: Buffer; contentType: string }>;
  failRemovals: boolean;
} {
  const files = new Map<string, { data: Buffer; contentType: string }>();
  const storage = {
    files,
    failRemovals: false,
    async upload({ bucket, path, data, contentType }) {
      files.set(`${bucket}/${path}`, { data, contentType });
      return `${TEST_STORAGE_URL}${bucket}/${path}`;
    },
    locate(url) {
      if (!url.startsWith(TEST_STORAGE_URL)) return null;
      const [bucket, ...rest] = url.slice(TEST_STORAGE_URL.length).split('/');
      return bucket && isImageBucket(bucket)
        ? { bucket, path: rest.join('/') }
        : null;
    },
    async remove(bucket, paths) {
      if (storage.failRemovals) throw new Error('Storage indisponível');
      for (const path of paths) files.delete(`${bucket}/${path}`);
    },
  } satisfies ImageStorage & { files: unknown; failRemovals: boolean };
  return storage;
}

export type TestContext = {
  app: FastifyInstance;
  auth: ReturnType<typeof createFakeAuthProvider>;
  users: ReturnType<typeof createInMemoryUsersRepository>;
  stores: ReturnType<typeof createInMemoryStoresRepository>;
  categories: ReturnType<typeof createInMemoryCategoriesRepository>;
  brands: ReturnType<typeof createInMemoryBrandsRepository>;
  pieces: ReturnType<typeof createInMemoryPiecesRepository>;
  preferences: ReturnType<typeof createInMemoryPreferencesRepository>;
  images: ReturnType<typeof createInMemoryImageStorage>;
};

/** Monta a API com provedor de auth, verificador de token e repositórios de teste. */
export async function buildTestApp(
  options: {
    prisma?: PrismaClient;
    today?: () => string;
    corsOrigins?: string[];
  } = {},
): Promise<TestContext> {
  const auth = createFakeAuthProvider();
  const users = createInMemoryUsersRepository();
  const stores = createInMemoryStoresRepository();
  const categories = createInMemoryCategoriesRepository();
  const brands = createInMemoryBrandsRepository();
  const pieces = createInMemoryPiecesRepository({
    category: (id) => categories.rows.get(id)?.normalizedName,
    brand: (id) => brands.rows.get(id)?.normalizedName,
  });
  const preferences = createInMemoryPreferencesRepository();
  const images = createInMemoryImageStorage();
  const app = await buildApp({
    prisma: options.prisma ?? fakePrisma(),
    auth: {
      provider: auth.provider,
      verifier: createTokenVerifier({
        issuer: TEST_ISSUER,
        jwtSecret: TEST_JWT_SECRET,
      }),
    },
    repositories: { users, stores, categories, brands, pieces, preferences },
    imageStorage: images,
    ...(options.today ? { today: options.today } : {}),
    ...(options.corsOrigins ? { corsOrigins: options.corsOrigins } : {}),
  });
  return {
    app,
    auth,
    users,
    stores,
    categories,
    brands,
    pieces,
    preferences,
    images,
  };
}
