import {
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

import { SignJWT } from 'jose';

import {
  ConflictError,
  InvalidResetLinkError,
  UnauthorizedError,
} from '../lib/errors.js';
import type {
  AuthIdentity,
  AuthProvider,
  AuthSession,
} from '../modules/auth/auth-provider.js';
import {
  createTokenVerifier,
  type TokenVerifier,
} from '../modules/auth/token-verifier.js';

/**
 * Autenticação SÓ PARA DESENVOLVIMENTO, sem Supabase. Guarda as contas num
 * arquivo JSON local (senhas com scrypt) e assina tokens HS256 com um segredo
 * gerado na hora. Nunca usar em produção: o servidor local se recusa a subir
 * com NODE_ENV=production.
 */

type Account = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
};

type Data = {
  accounts: Account[];
  /** refresh token → id do usuário */
  refreshTokens: Record<string, string>;
  /** Tokens já trocados, aceitos até `until` (ms). */
  retiredRefreshTokens?: Record<string, { userId: string; until: number }>;
};

export const LOCAL_ISSUER = 'http://localhost/local-auth/v1';

function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function checkPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, Buffer.from(salt, 'hex'), 32);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createLocalAuth(options: {
  /** Arquivo onde as contas ficam salvas entre reinícios. */
  file: string;
  /** Validade do access token em segundos (curta, para testar a renovação). */
  tokenTtlSeconds: number;
  /**
   * Por quantos segundos um refresh token já trocado ainda é aceito. Imita o
   * "reuse interval" do Supabase (10 s por padrão): se o app recarregar no meio
   * de uma renovação, a resposta com o token novo se perde e o antigo ainda
   * precisa funcionar.
   */
  refreshReuseSeconds?: number;
  /** Recebe o token de redefinição de senha, no lugar do e-mail. */
  onPasswordReset?: (tokenHash: string) => void;
}): { provider: AuthProvider; verifier: TokenVerifier } {
  const reuseMs = (options.refreshReuseSeconds ?? 10) * 1000;
  const secret = randomBytes(32).toString('hex');
  const key = new TextEncoder().encode(secret);
  const revoked = new Set<string>();
  /** token de redefinição → id do usuário (só na memória, uso único) */
  const resetTokens = new Map<string, string>();

  function load(): Data {
    try {
      return JSON.parse(readFileSync(options.file, 'utf8')) as Data;
    } catch {
      return { accounts: [], refreshTokens: {} };
    }
  }

  function save(data: Data) {
    writeFileSync(options.file, JSON.stringify(data, null, 2));
  }

  function identityOf(account: Account): AuthIdentity {
    return { id: account.id, email: account.email, name: account.name };
  }

  async function newSession(account: Account): Promise<AuthSession> {
    const expiresAt = Math.floor(Date.now() / 1000) + options.tokenTtlSeconds;
    const accessToken = await new SignJWT({ email: account.email })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(account.id)
      .setIssuer(LOCAL_ISSUER)
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime(expiresAt)
      .setJti(randomUUID())
      .sign(key);
    const refreshToken = randomBytes(32).toString('hex');
    const data = load();
    data.refreshTokens[refreshToken] = account.id;
    save(data);
    return { accessToken, refreshToken, expiresAt };
  }

  const jwt = createTokenVerifier({ issuer: LOCAL_ISSUER, jwtSecret: secret });

  const provider: AuthProvider = {
    async signUp({ email, password, name }) {
      const data = load();
      if (data.accounts.some((account) => account.email === email)) {
        throw new ConflictError('Este e-mail já está cadastrado.');
      }
      const account = {
        id: randomUUID(),
        email,
        name,
        passwordHash: hashPassword(password),
      };
      data.accounts.push(account);
      save(data);
      return {
        identity: identityOf(account),
        session: await newSession(account),
      };
    },

    async signIn({ email, password }) {
      const account = load().accounts.find((item) => item.email === email);
      if (!account || !checkPassword(password, account.passwordHash)) {
        throw new UnauthorizedError('E-mail ou senha incorretos.');
      }
      return {
        identity: identityOf(account),
        session: await newSession(account),
      };
    },

    async refresh(refreshToken) {
      const data = load();
      const now = Date.now();
      const retired = Object.fromEntries(
        Object.entries(data.retiredRefreshTokens ?? {}).filter(
          ([, item]) => item.until > now,
        ),
      );
      const userId =
        data.refreshTokens[refreshToken] ?? retired[refreshToken]?.userId;
      const account = data.accounts.find((item) => item.id === userId);
      if (!account) throw new UnauthorizedError('Sessão inválida ou expirada.');
      if (data.refreshTokens[refreshToken]) {
        delete data.refreshTokens[refreshToken];
        if (reuseMs > 0) {
          retired[refreshToken] = { userId: account.id, until: now + reuseMs };
        }
      }
      data.retiredRefreshTokens = retired;
      save(data);
      return {
        identity: identityOf(account),
        session: await newSession(account),
      };
    },

    async signOut(accessToken) {
      revoked.add(accessToken);
    },

    async requestPasswordReset(email) {
      const account = load().accounts.find((item) => item.email === email);
      if (!account || !options.onPasswordReset) return;
      const tokenHash = randomBytes(32).toString('hex');
      resetTokens.set(tokenHash, account.id);
      options.onPasswordReset(tokenHash);
    },

    async verifyPasswordReset(tokenHash) {
      const userId = resetTokens.get(tokenHash);
      resetTokens.delete(tokenHash);
      const account = load().accounts.find((item) => item.id === userId);
      if (!account) throw new InvalidResetLinkError();
      return {
        identity: identityOf(account),
        session: await newSession(account),
      };
    },

    async signOutEverywhere(accessToken) {
      const { id } = await jwt.verify(accessToken);
      const data = load();
      data.refreshTokens = Object.fromEntries(
        Object.entries(data.refreshTokens).filter(([, owner]) => owner !== id),
      );
      data.retiredRefreshTokens = Object.fromEntries(
        Object.entries(data.retiredRefreshTokens ?? {}).filter(
          ([, item]) => item.userId !== id,
        ),
      );
      save(data);
      revoked.add(accessToken);
    },

    async updateCredentials(userId, changes) {
      const data = load();
      const account = data.accounts.find((item) => item.id === userId);
      if (!account) throw new UnauthorizedError();
      if (changes.email) account.email = changes.email;
      if (changes.password)
        account.passwordHash = hashPassword(changes.password);
      save(data);
    },

    async deleteUser(userId) {
      const data = load();
      data.accounts = data.accounts.filter((item) => item.id !== userId);
      save(data);
    },
  };

  const verifier: TokenVerifier = {
    async verify(accessToken) {
      if (revoked.has(accessToken)) {
        throw new UnauthorizedError('Sessão encerrada.');
      }
      return jwt.verify(accessToken);
    },
  };

  return { provider, verifier };
}
