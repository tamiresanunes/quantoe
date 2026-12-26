import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildTestApp,
  signAccessToken,
  type TestContext,
} from './support/fakes.js';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await buildTestApp();
});

afterEach(async () => {
  await ctx.app.close();
});

const ana = {
  name: 'Ana Silva',
  email: 'ana@example.com',
  password: 'senha-forte-123',
};

async function register(body: Record<string, unknown> = ana) {
  return ctx.app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: body,
  });
}

async function login(email = ana.email, password = ana.password) {
  return ctx.app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email, password },
  });
}

function bearer(token: string) {
  return { authorization: `Bearer ${token}` };
}

describe('POST /auth/register', () => {
  it('cadastra o usuário, cria o perfil e devolve a sessão', async () => {
    const response = await register({
      ...ana,
      email: '  ANA@Example.com ',
      photoUrl: 'https://cdn.example.com/ana.jpg',
    });

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.user).toMatchObject({
      name: 'Ana Silva',
      email: 'ana@example.com',
      photoUrl: 'https://cdn.example.com/ana.jpg',
    });
    expect(body.session.accessToken).toEqual(expect.any(String));
    expect(body.session.refreshToken).toEqual(expect.any(String));
    expect(ctx.users.rows.get(body.user.id)?.email).toBe('ana@example.com');
  });

  it('aceita cadastro sem foto', async () => {
    const response = await register();

    expect(response.statusCode).toBe(201);
    expect(response.json().user.photoUrl).toBeNull();
  });

  it('não devolve a senha em nenhum campo', async () => {
    const response = await register();

    expect(response.body).not.toContain(ana.password);
  });

  it('rejeita e-mail já cadastrado, sem diferenciar maiúsculas', async () => {
    await register();

    const response = await register({ ...ana, email: 'Ana@Example.com' });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('CONFLICT');
    expect(ctx.auth.provider.signUp).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['nome vazio', { ...ana, name: '   ' }, 'name'],
    ['e-mail inválido', { ...ana, email: 'ana@' }, 'email'],
    ['senha curta', { ...ana, password: '1234567' }, 'password'],
    ['senha só com espaços', { ...ana, password: '         ' }, 'password'],
    ['senha longa demais', { ...ana, password: 'a'.repeat(73) }, 'password'],
    ['foto sem http(s)', { ...ana, photoUrl: 'file:///foto.jpg' }, 'photoUrl'],
  ])('rejeita %s', async (_case, body, field) => {
    const response = await register(body);

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
    expect(response.json().error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
    expect(ctx.auth.provider.signUp).not.toHaveBeenCalled();
  });

  it('mostra uma única mensagem por problema de senha', async () => {
    const response = await register({ ...ana, password: '123' });

    const passwordErrors = response
      .json()
      .error.details.filter((d: { field: string }) => d.field === 'password');
    expect(passwordErrors).toHaveLength(1);
  });

  it('desfaz a conta no provedor se o perfil não puder ser salvo', async () => {
    ctx.users.create = async () => {
      throw new Error('banco fora do ar');
    };

    const response = await register();

    expect(response.statusCode).toBe(500);
    expect(ctx.auth.provider.deleteUser).toHaveBeenCalledTimes(1);
    expect(ctx.auth.accounts.size).toBe(0);
  });
});

describe('POST /auth/login', () => {
  beforeEach(async () => {
    await register();
  });

  it('autentica com e-mail e senha corretos', async () => {
    const response = await login('ANA@example.com');

    expect(response.statusCode).toBe(200);
    expect(response.json().user.email).toBe('ana@example.com');
    expect(response.json().session.accessToken).toEqual(expect.any(String));
  });

  it('rejeita senha incorreta com 401', async () => {
    const response = await login(ana.email, 'senha-errada');

    expect(response.statusCode).toBe(401);
    expect(response.json().error).toEqual({
      code: 'UNAUTHORIZED',
      message: 'E-mail ou senha incorretos.',
    });
  });

  it('rejeita e-mail inexistente com a mesma mensagem', async () => {
    const response = await login('nao-existe@example.com');

    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toBe('E-mail ou senha incorretos.');
  });

  it('exige e-mail e senha', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {},
    });

    expect(response.statusCode).toBe(400);
  });

  it('cria o perfil se a conta existir só no provedor', async () => {
    ctx.users.rows.clear();

    const response = await login();

    expect(response.statusCode).toBe(200);
    expect(response.json().user).toMatchObject({
      name: 'Ana Silva',
      email: 'ana@example.com',
    });
    expect(ctx.users.rows.size).toBe(1);
  });
});

describe('POST /auth/refresh e /auth/logout', () => {
  it('troca o refresh token por uma nova sessão', async () => {
    const { session } = (await register()).json();

    const response = await ctx.app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().session.refreshToken).not.toBe(session.refreshToken);
  });

  it('rejeita refresh token inválido', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken: 'invalido' },
    });

    expect(response.statusCode).toBe(401);
  });

  it('encerra a sessão do token enviado', async () => {
    const { session } = (await register()).json();

    const response = await ctx.app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: bearer(session.accessToken),
    });

    expect(response.statusCode).toBe(204);
    expect(ctx.auth.revokedTokens.has(session.accessToken)).toBe(true);
  });

  it('exige autenticação para sair', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/auth/logout',
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('POST /auth/forgot-password', () => {
  it('responde 204 mesmo para e-mail não cadastrado', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/auth/forgot-password',
      payload: { email: 'quem@example.com' },
    });

    expect(response.statusCode).toBe(204);
    expect(ctx.auth.provider.requestPasswordReset).toHaveBeenCalledWith(
      'quem@example.com',
    );
  });
});

describe('POST /auth/reset-password', () => {
  const newPassword = 'senha-nova-456';

  function reset(tokenHash: string, password = newPassword) {
    return ctx.app.inject({
      method: 'POST',
      url: '/auth/reset-password',
      payload: { tokenHash, newPassword: password },
    });
  }

  it('troca a senha, encerra as sessões e só aceita o link uma vez', async () => {
    const { user, session } = (await register()).json();
    ctx.auth.resetTokens.set('token-do-email', user.id);

    expect((await reset('token-do-email')).statusCode).toBe(204);

    expect((await login()).statusCode).toBe(401);
    expect((await login(ana.email, newPassword)).statusCode).toBe(200);
    const refreshed = await ctx.app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    expect(refreshed.statusCode).toBe(401);

    const again = await reset('token-do-email', 'outra-senha-789');
    expect(again.statusCode).toBe(400);
    expect(again.json().error.code).toBe('INVALID_RESET_LINK');
  });

  it('não aceita um access token comum no lugar do token do e-mail', async () => {
    const { session } = (await register()).json();

    const response = await reset(session.accessToken);

    expect(response.statusCode).toBe(400);
    expect(ctx.auth.provider.updateCredentials).not.toHaveBeenCalled();
  });

  it('recusa senha curta sem gastar o link', async () => {
    const response = await reset('token-do-email', 'curta');

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details[0].field).toBe('newPassword');
    expect(ctx.auth.provider.verifyPasswordReset).not.toHaveBeenCalled();
  });

  it('conclui a troca mesmo se não conseguir encerrar as sessões', async () => {
    const { user } = (await register()).json();
    ctx.auth.resetTokens.set('token-do-email', user.id);
    vi.mocked(ctx.auth.provider.signOutEverywhere).mockRejectedValueOnce(
      new Error('fora do ar'),
    );

    expect((await reset('token-do-email')).statusCode).toBe(204);
    expect((await login(ana.email, newPassword)).statusCode).toBe(200);
  });
});

describe('GET /redefinir-senha', () => {
  it('serve a página com CSP restrita e sem cache', async () => {
    const response = await ctx.app.inject('/redefinir-senha');

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['content-security-policy']).toContain(
      "default-src 'none'",
    );
    expect(response.body).toContain('Nova senha');
  });
});

describe('rotas protegidas', () => {
  it('rejeita requisição sem token', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/me' });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHORIZED');
  });

  it.each([
    ['formato errado', 'Token abc'],
    ['token qualquer', 'Bearer abc.def.ghi'],
  ])('rejeita cabeçalho com %s', async (_case, authorization) => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/me',
      headers: { authorization },
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejeita token expirado', async () => {
    const { user } = (await register()).json();
    const token = await signAccessToken(user, { expiresIn: '-1m' });

    const response = await ctx.app.inject({
      method: 'GET',
      url: '/me',
      headers: bearer(token),
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejeita token assinado com outra chave', async () => {
    const { user } = (await register()).json();
    const token = await signAccessToken(user, {
      secret: 'outro-segredo-qualquer-com-32-caracteres!',
    });

    const response = await ctx.app.inject({
      method: 'GET',
      url: '/me',
      headers: bearer(token),
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejeita token de outro emissor', async () => {
    const { user } = (await register()).json();
    const token = await signAccessToken(user, {
      issuer: 'https://outro-projeto.supabase.co/auth/v1',
    });

    const response = await ctx.app.inject({
      method: 'GET',
      url: '/me',
      headers: bearer(token),
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('GET /me e PATCH /me', () => {
  let token: string;
  let userId: string;

  beforeEach(async () => {
    const body = (await register()).json();
    token = body.session.accessToken;
    userId = body.user.id;
  });

  it('devolve somente o perfil do dono do token', async () => {
    const bruna = (
      await register({
        name: 'Bruna Costa',
        email: 'bruna@example.com',
        password: 'outra-senha-123',
      })
    ).json();

    const response = await ctx.app.inject({
      method: 'GET',
      url: '/me',
      headers: bearer(token),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().user.id).toBe(userId);
    expect(response.json().user.id).not.toBe(bruna.user.id);
  });

  it('ignora tentativa de trocar o id pelo corpo da requisição', async () => {
    const response = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: bearer(token),
      payload: { id: 'outro-id', name: 'Ana S.' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().user).toMatchObject({ id: userId, name: 'Ana S.' });
  });

  it('atualiza nome e foto sem pedir senha', async () => {
    const response = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: bearer(token),
      payload: { name: 'Ana Souza', photoUrl: null },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().user).toMatchObject({
      name: 'Ana Souza',
      photoUrl: null,
    });
    expect(ctx.auth.provider.updateCredentials).not.toHaveBeenCalled();
  });

  it('exige a senha atual para trocar a senha', async () => {
    const response = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: bearer(token),
      payload: { newPassword: 'nova-senha-456' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details[0].field).toBe('currentPassword');
  });

  it('rejeita senha atual incorreta', async () => {
    const response = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: bearer(token),
      payload: { currentPassword: 'errada', newPassword: 'nova-senha-456' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details[0].message).toBe(
      'Senha atual incorreta.',
    );
  });

  it('troca a senha e permite login com a nova', async () => {
    const response = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: bearer(token),
      payload: { currentPassword: ana.password, newPassword: 'nova-senha-456' },
    });

    expect(response.statusCode).toBe(200);
    expect((await login(ana.email, 'nova-senha-456')).statusCode).toBe(200);
    expect((await login(ana.email, ana.password)).statusCode).toBe(401);
  });

  it('troca o e-mail no perfil e no provedor', async () => {
    const response = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: bearer(token),
      payload: { email: 'ana.nova@example.com', currentPassword: ana.password },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().user.email).toBe('ana.nova@example.com');
    expect((await login('ana.nova@example.com')).statusCode).toBe(200);
  });

  it('não permite usar o e-mail de outro usuário', async () => {
    await register({
      name: 'Bruna Costa',
      email: 'bruna@example.com',
      password: 'outra-senha-123',
    });

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: bearer(token),
      payload: { email: 'bruna@example.com', currentPassword: ana.password },
    });

    expect(response.statusCode).toBe(409);
    expect(ctx.users.rows.get(userId)?.email).toBe('ana@example.com');
  });

  it('rejeita corpo vazio', async () => {
    const response = await ctx.app.inject({
      method: 'PATCH',
      url: '/me',
      headers: bearer(token),
      payload: {},
    });

    expect(response.statusCode).toBe(400);
  });
});
