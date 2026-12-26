import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConflictError } from '../src/lib/errors.js';
import { createPrismaClient, type PrismaClient } from '../src/lib/prisma.js';
import { createPrismaUsersRepository } from '../src/modules/users/users.repository.js';

/**
 * Teste de integração com PostgreSQL real. Só roda com TEST_DATABASE_URL definida
 * (um banco com as migrations aplicadas). Os registros criados são removidos ao final.
 */
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('PrismaUsersRepository (integração)', () => {
  let prisma: PrismaClient;
  const createdIds: string[] = [];
  const suffix = randomUUID().slice(0, 8);

  beforeAll(() => {
    prisma = createPrismaClient(databaseUrl as string);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: createdIds } } });
    await prisma.$disconnect();
  });

  function newUser(email: string) {
    const id = randomUUID();
    createdIds.push(id);
    return { id, name: 'Teste', email, photoUrl: null };
  }

  it('cria e encontra o usuário por id e por e-mail (sem diferenciar maiúsculas)', async () => {
    const users = createPrismaUsersRepository(prisma);
    const data = newUser(`Ana.${suffix}@Example.com`);

    const created = await users.create(data);

    expect(created.email).toBe(`ana.${suffix}@example.com`);
    expect(await users.findById(data.id)).toEqual(created);
    expect(await users.findByEmail(`ANA.${suffix}@example.com`)).toEqual(
      created,
    );
  });

  it('converte e-mail duplicado em ConflictError', async () => {
    const users = createPrismaUsersRepository(prisma);
    await users.create(newUser(`dup.${suffix}@example.com`));

    await expect(
      users.create(newUser(`dup.${suffix}@example.com`)),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('atualiza nome, foto e e-mail', async () => {
    const users = createPrismaUsersRepository(prisma);
    const data = newUser(`upd.${suffix}@example.com`);
    await users.create(data);

    const updated = await users.update(data.id, {
      name: 'Novo Nome',
      photoUrl: 'https://cdn.example.com/foto.jpg',
      email: `Upd2.${suffix}@example.com`,
    });

    expect(updated).toEqual({
      id: data.id,
      name: 'Novo Nome',
      photoUrl: 'https://cdn.example.com/foto.jpg',
      email: `upd2.${suffix}@example.com`,
    });
  });
});
