import { describe, expect, it } from 'vitest';

import { loadEnv } from '../src/config/env.js';

const required = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/quantoe',
  SUPABASE_URL: 'https://projeto.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
};

describe('loadEnv', () => {
  it('aplica valores padrão e separa as origens do CORS', () => {
    const env = loadEnv({
      ...required,
      CORS_ORIGINS: 'http://localhost:8081, http://localhost:19006',
    });

    expect(env.PORT).toBe(3333);
    expect(env.NODE_ENV).toBe('development');
    expect(env.CORS_ORIGINS).toEqual([
      'http://localhost:8081',
      'http://localhost:19006',
    ]);
  });

  it('trata variáveis opcionais vazias como ausentes', () => {
    const env = loadEnv({
      ...required,
      SUPABASE_JWT_SECRET: '',
      PASSWORD_RESET_REDIRECT_URL: '',
    });

    expect(env.SUPABASE_JWT_SECRET).toBeUndefined();
    expect(env.PASSWORD_RESET_REDIRECT_URL).toBeUndefined();
  });

  it('falha com mensagem clara quando DATABASE_URL está ausente', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it('exige as chaves do Supabase', () => {
    expect(() => loadEnv({ DATABASE_URL: required.DATABASE_URL })).toThrow(
      /SUPABASE_URL[\s\S]*SUPABASE_ANON_KEY[\s\S]*SUPABASE_SERVICE_ROLE_KEY/,
    );
  });
});
