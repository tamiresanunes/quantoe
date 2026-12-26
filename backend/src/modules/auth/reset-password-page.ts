import { createHash } from 'node:crypto';

import type { FastifyInstance } from 'fastify';

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './auth.schemas.js';

/** Endereço da página aberta pelo link do e-mail de redefinição de senha. */
export const RESET_PASSWORD_PATH = '/redefinir-senha';

const STYLE = `
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#FAF6EF;color:#332A25;font:16px/1.5 system-ui,sans-serif}
main{width:100%;max-width:400px;padding:32px 24px;background:#FFFCF8;border:1px solid #F5E4DD;border-radius:16px}
h1{margin:0 0 8px;font:28px/1.2 Georgia,serif;color:#A6533D}
label{display:block;margin:16px 0 4px;font-weight:600}
input{width:100%;padding:12px;font:inherit;color:inherit;background:#fff;border:1px solid #887165;border-radius:8px}
button{width:100%;margin-top:24px;padding:14px;font:inherit;font-weight:600;color:#fff;background:#A6533D;border:0;border-radius:8px;cursor:pointer}
button:disabled{opacity:.6;cursor:default}
:focus-visible{outline:3px solid #D18A6A;outline-offset:2px}
#message{margin:16px 0 0}
#message.error{color:#A13F3A}
#message.success{color:#426B50}
`;

// O token vem depois do "#": essa parte do endereço não é enviada ao servidor,
// então não aparece em logs. Ele só é usado quando a pessoa envia o formulário.
const SCRIPT = `
(function () {
  var form = document.getElementById('form');
  var message = document.getElementById('message');
  var button = document.getElementById('submit');
  var tokenHash = new URLSearchParams(location.hash.slice(1)).get('token_hash');
  history.replaceState(null, '', location.pathname);

  function show(text, kind) {
    message.textContent = text;
    message.className = kind;
  }

  if (!tokenHash) {
    form.hidden = true;
    show('Link inválido. Peça um novo em "Esqueci minha senha", no aplicativo.', 'error');
    return;
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    var password = document.getElementById('password').value;
    if (password.trim().length < ${PASSWORD_MIN_LENGTH}) {
      show('A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.', 'error');
      return;
    }
    if (password !== document.getElementById('confirmation').value) {
      show('As senhas não são iguais.', 'error');
      return;
    }
    button.disabled = true;
    show('Salvando...', '');
    try {
      var response = await fetch('/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokenHash: tokenHash, newPassword: password }),
      });
      if (response.ok) {
        form.hidden = true;
        show('Senha alterada. Volte ao aplicativo e entre com a nova senha.', 'success');
        return;
      }
      var body = await response.json().catch(function () { return null; });
      var error = body && body.error;
      var detail = error && Array.isArray(error.details) && error.details[0];
      show((detail && detail.message) || (error && error.message) || 'Não foi possível alterar a senha. Tente novamente.', 'error');
    } catch (cause) {
      show('Sem conexão. Verifique a internet e tente novamente.', 'error');
    }
    button.disabled = false;
  });
})();
`;

const HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Redefinir senha | QuantoÉ</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Redefinir senha</h1>
<form id="form" novalidate>
<label for="password">Nova senha</label>
<input id="password" type="password" autocomplete="new-password" maxlength="${PASSWORD_MAX_LENGTH}" required>
<label for="confirmation">Repita a nova senha</label>
<input id="confirmation" type="password" autocomplete="new-password" maxlength="${PASSWORD_MAX_LENGTH}" required>
<button id="submit" type="submit">Salvar nova senha</button>
</form>
<p id="message" role="status"></p>
<noscript>Ative o JavaScript do navegador para redefinir a senha.</noscript>
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;

function cspHash(content: string): string {
  return `'sha256-${createHash('sha256').update(content).digest('base64')}'`;
}

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  `style-src ${cspHash(STYLE)}`,
  `script-src ${cspHash(SCRIPT)}`,
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Página simples, servida pela própria API, para criar a nova senha. */
export async function resetPasswordPageRoutes(
  app: FastifyInstance,
): Promise<void> {
  app.get(RESET_PASSWORD_PATH, async (_request, reply) =>
    reply
      .type('text/html; charset=utf-8')
      .headers({
        'content-security-policy': CONTENT_SECURITY_POLICY,
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
      })
      .send(HTML),
  );
}
