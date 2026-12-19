# QuantoÉ — API

API do QuantoÉ em **Node.js + Fastify + TypeScript**, com **PostgreSQL** e **Prisma 7**.

## Requisitos

- Node.js 22 ou mais recente (testado com o 24)
- Um PostgreSQL: o servidor local do Prisma (`prisma dev`, sem Docker), um Postgres próprio ou o banco do Supabase

## Rodando localmente

```bash
cd backend
npm install                 # também gera o cliente Prisma
cp .env.example .env        # depois ajuste DATABASE_URL
```

### Banco local sem Docker

```bash
npx prisma dev --name quantoe --detach   # sobe um Postgres local em segundo plano
npx prisma dev ls                        # mostra a DATABASE_URL desse banco
```

Copie a URL mostrada para `DATABASE_URL` no `.env` (sem os parâmetros depois de `sslmode=disable`). Para parar: `npx prisma dev stop quantoe`.

### Aplicar migrations e subir a API

```bash
npm run db:deploy   # aplica as migrations existentes
npm run dev         # API em http://localhost:3333 com recarga automática
```

Confira em `GET http://localhost:3333/health`. A resposta esperada é `{"status":"ok","database":"up"}`; se o banco estiver fora do ar, a rota devolve 503.

## Scripts

| Script | O que faz |
| --- | --- |
| `npm run dev` | Sobe a API com recarga automática (tsx) |
| `npm run build` / `npm start` | Compila para `dist/` e executa a versão compilada |
| `npm test` | Roda os testes (Vitest) |
| `npm run typecheck` | Verifica os tipos |
| `npm run lint` / `npm run format` | ESLint e Prettier |
| `npm run db:migrate` | Cria uma nova migration a partir de mudanças no `schema.prisma` |
| `npm run db:deploy` | Aplica as migrations pendentes (uso em produção/CI) |
| `npm run db:generate` | Regera o cliente Prisma |
| `npm run db:studio` | Abre o Prisma Studio |

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `DATABASE_URL` | sim | Conexão usada pela API. No Supabase, use o pooler (porta 6543) com `?pgbouncer=true`. |
| `DIRECT_URL` | não | Conexão direta usada pelo Prisma CLI nas migrations. No Supabase, a porta 5432. Se vazia, usa `DATABASE_URL`. |
| `PORT` / `HOST` | não | Padrão `3333` / `0.0.0.0`. |
| `CORS_ORIGINS` | não | Origens permitidas, separadas por vírgula. |
| `LOG_LEVEL` | não | Nível de log do Pino (padrão `info`). |
| `NODE_ENV` | não | `development`, `test` ou `production`. |

A configuração é validada na inicialização (`src/config/env.ts`); a API não sobe se faltar algo obrigatório.

## Estrutura

```text
backend/
├── prisma/
│   ├── schema.prisma       # Modelos do banco
│   └── migrations/         # Migrations versionadas
├── src/
│   ├── app.ts              # Monta a aplicação (usado pelo servidor e pelos testes)
│   ├── server.ts           # Sobe o servidor HTTP
│   ├── config/env.ts       # Leitura e validação das variáveis de ambiente
│   ├── lib/                # Prisma, erros e validação
│   ├── plugins/            # Plugins Fastify (tratamento de erros)
│   ├── modules/            # Um diretório por domínio: rotas, serviços e repositórios
│   └── generated/          # Cliente Prisma gerado (não versionado)
└── test/                   # Testes Vitest
```

Cada domínio fica em `src/modules/<dominio>/` com `<dominio>.routes.ts` (HTTP), `<dominio>.service.ts` (regras de negócio) e, quando precisar, `<dominio>.repository.ts` (acesso ao Prisma). Pastas são criadas junto com o código real de cada issue.

## Padrões

**Erros.** Toda resposta de erro segue o formato:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Dados inválidos.", "details": [{ "field": "name", "message": "..." }] } }
```

Os serviços lançam as classes de `src/lib/errors.ts` (`ValidationError` 400, `UnauthorizedError` 401, `ForbiddenError` 403, `NotFoundError` 404, `ConflictError` 409). Erros inesperados viram 500 sem expor detalhes internos.

**Validação.** Body, params e query são validados com Zod via `parseInput(schema, dados)` (`src/lib/validation.ts`).

**Testes.** Use `buildApp({ prisma })` com `app.inject(...)`; o `PrismaClient` é injetado, então os testes podem usar um cliente falso ou um banco de teste.

## Decisões do schema inicial

- **Dinheiro em centavos** (`Int`): `acquisitionPriceCents`, `suggestedPriceCents`, `finalPriceCents`.
- **Enums em minúsculas**, iguais aos do app (`frontend/src/types/models.ts`), para não precisar de conversão na integração.
- **Usuário = Supabase Auth.** `users.id` é o mesmo UUID do Supabase; senhas ficam só no Supabase.
- **Categorias por usuário**, com `normalizedName` único por dono. Peças bloqueiam a exclusão da categoria e da marca (`onDelete: Restrict`).
- **Marcas do sistema** têm `ownerId` nulo; marcas personalizadas pertencem ao usuário e começam como `other` (Desconhecida/Outra).
- **Preço sugerido e preço final** são campos separados (RF07).
- **Preferências de alerta por loja** (`store_preferences`, `category_stock_minimums`). Sem registro, os serviços aplicam os valores padrão (#23).
- **Data de aquisição** é `DATE` (data civil, sem fuso).

## Pendências para as próximas issues

- Popular as marcas predefinidas (#19) e definir as regras de autenticação com Supabase (#17).
- Validar o deploy da API Fastify na Vercel (a stack prevê Vercel; ainda não configurado).
