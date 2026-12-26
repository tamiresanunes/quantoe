import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createLocalAuth } from '../src/dev/local-auth-provider.js';

describe('autenticação local de desenvolvimento', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'quantoe-local-auth-'));
    file = join(dir, 'accounts.json');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const account = {
    email: 'ana@example.com',
    password: 'senha-forte-123',
    name: 'Ana',
  };

  it('cadastra, entra e valida o token', async () => {
    const { provider, verifier } = createLocalAuth({
      file,
      tokenTtlSeconds: 60,
    });

    const { identity } = await provider.signUp(account);
    const { session } = await provider.signIn(account);

    expect(await verifier.verify(session.accessToken)).toEqual({
      id: identity.id,
      email: account.email,
    });
    expect(readFileSync(file, 'utf8')).not.toContain(account.password);
  });

  it('recusa senha errada e e-mail repetido', async () => {
    const { provider } = createLocalAuth({ file, tokenTtlSeconds: 60 });
    await provider.signUp(account);

    await expect(
      provider.signIn({ email: account.email, password: 'outra-senha' }),
    ).rejects.toMatchObject({ statusCode: 401 });
    await expect(provider.signUp(account)).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('o refresh token trocado deixa de valer depois do intervalo de reuso', async () => {
    const { provider } = createLocalAuth({
      file,
      tokenTtlSeconds: 60,
      refreshReuseSeconds: 0,
    });
    const { session } = (await provider.signUp(account)) as {
      session: { refreshToken: string };
    };

    await provider.refresh(session.refreshToken);

    await expect(provider.refresh(session.refreshToken)).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('aceita o refresh token trocado dentro do intervalo de reuso', async () => {
    // Ex.: o app recarregou no meio da renovação e não recebeu o token novo.
    const { provider } = createLocalAuth({
      file,
      tokenTtlSeconds: 60,
      refreshReuseSeconds: 10,
    });
    const { session } = (await provider.signUp(account)) as {
      session: { refreshToken: string };
    };

    await provider.refresh(session.refreshToken);

    await expect(provider.refresh(session.refreshToken)).resolves.toBeDefined();
  });

  it('mantém as contas depois de reiniciar', async () => {
    await createLocalAuth({ file, tokenTtlSeconds: 60 }).provider.signUp(
      account,
    );

    const restarted = createLocalAuth({ file, tokenTtlSeconds: 60 });

    await expect(restarted.provider.signIn(account)).resolves.toBeDefined();
  });

  it('não aceita o token depois do logout', async () => {
    const { provider, verifier } = createLocalAuth({
      file,
      tokenTtlSeconds: 60,
    });
    const { session } = await provider.signIn(
      (await provider.signUp(account), account),
    );

    await provider.signOut(session.accessToken);

    await expect(verifier.verify(session.accessToken)).rejects.toMatchObject({
      statusCode: 401,
    });
  });
});
