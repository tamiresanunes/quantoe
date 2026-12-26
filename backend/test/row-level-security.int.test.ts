import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient, type PrismaClient } from '../src/lib/prisma.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('Row Level Security (integração)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient(databaseUrl as string);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('está ligado em todas as tabelas do schema public', async () => {
    const tables = await prisma.$queryRaw<
      { name: string; enabled: boolean }[]
    >`SELECT c.relname::text AS name, c.relrowsecurity AS enabled
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'`;

    expect(tables.length).toBeGreaterThanOrEqual(8);
    expect(tables.filter((table) => !table.enabled)).toEqual([]);
  });
});
