/**
 * Função serverless da Vercel: todas as rotas chegam aqui (veja vercel.json)
 * e são repassadas para a API Fastify compilada em dist/ (`npm run build`).
 * A aplicação é montada uma vez por instância e reaproveitada entre chamadas.
 */
import { createProductionApp } from '../dist/production-app.js';

let ready;

function getApp() {
  ready ??= createProductionApp().then(async (app) => {
    await app.ready();
    return app;
  });
  // Se a montagem falhar (ex.: variável faltando), tenta de novo na próxima chamada.
  ready.catch(() => {
    ready = undefined;
  });
  return ready;
}

export default async function handler(request, response) {
  const app = await getApp();
  app.server.emit('request', request, response);
}
