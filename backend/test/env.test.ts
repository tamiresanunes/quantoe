import { describe, expect, it } from 'vitest';

import { loadEnv } from '../src/config/env.js';

describe('loadEnv', () => {
  it('aplica valores padrão e separa as origens do CORS', () => {
    const env = loadEnv({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/quantoe',
      CORS_ORIGINS: 'http://localhost:8081, http://localhost:19006',
    });

    expect(env.PORT).toBe(3333);
    expect(env.NODE_ENV).toBe('development');
    expect(env.CORS_ORIGINS).toEqual([
      'http://localhost:8081',
      'http://localhost:19006',
    ]);
  });

  it('falha com mensagem clara quando DATABASE_URL está ausente', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });
});
