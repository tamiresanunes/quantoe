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
npm run db:seed     # insere as marcas predefinidas
npm run dev         # API em http://localhost:3333 com recarga automática
```

Confira em `GET http://localhost:3333/health`. A resposta esperada é `{"status":"ok","database":"up"}`; se o banco estiver fora do ar, a rota devolve 503.

## Scripts

| Script                            | O que faz                                                       |
| --------------------------------- | --------------------------------------------------------------- |
| `npm run dev`                     | Sobe a API com recarga automática (tsx)                         |
| `npm run dev:local-auth`          | Sobe a API com login local, sem Supabase (só desenvolvimento)   |
| `npm run build` / `npm start`     | Compila para `dist/` e executa a versão compilada               |
| `npm test`                        | Roda os testes (Vitest)                                         |
| `npm run typecheck`               | Verifica os tipos                                               |
| `npm run lint` / `npm run format` | ESLint e Prettier                                               |
| `npm run db:migrate`              | Cria uma nova migration a partir de mudanças no `schema.prisma` |
| `npm run db:deploy`               | Aplica as migrations pendentes (uso em produção/CI)             |
| `npm run db:seed`                 | Insere as marcas predefinidas (pode ser repetido)               |
| `npm run db:generate`             | Regera o cliente Prisma                                         |
| `npm run db:studio`               | Abre o Prisma Studio                                            |
| `npm run storage:setup`           | Cria ou ajusta os buckets de imagens no Supabase Storage        |

## Variáveis de ambiente

| Variável                      | Obrigatória | Descrição                                                                                                                                             |
| ----------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                | sim         | Conexão usada pela API. No Supabase, use o pooler (porta 6543) com `?pgbouncer=true`.                                                                 |
| `DIRECT_URL`                  | não         | Conexão direta usada pelo Prisma CLI nas migrations. No Supabase, a porta 5432. Se vazia, usa `DATABASE_URL`.                                         |
| `PORT` / `HOST`               | não         | Padrão `3333` / `0.0.0.0`.                                                                                                                            |
| `CORS_ORIGINS`                | não         | Origens permitidas, separadas por vírgula.                                                                                                            |
| `LOG_LEVEL`                   | não         | Nível de log do Pino (padrão `info`).                                                                                                                 |
| `NODE_ENV`                    | não         | `development`, `test` ou `production`.                                                                                                                |
| `SUPABASE_URL`                | sim         | URL do projeto Supabase (`https://<projeto>.supabase.co`).                                                                                            |
| `SUPABASE_ANON_KEY`           | sim         | Chave pública (anon/publishable).                                                                                                                     |
| `SUPABASE_SERVICE_ROLE_KEY`   | sim         | Chave secreta (service_role/secret). Também é usada para gravar e apagar imagens no Storage. Fica só no backend, nunca no app.                        |
| `SUPABASE_JWT_SECRET`         | não         | Só para projetos que ainda assinam tokens com o "Legacy JWT secret" (HS256). Sem ela, a API valida os tokens pelas chaves públicas (JWKS) do projeto. |
| `PASSWORD_RESET_REDIRECT_URL` | não         | Página aberta pelo link do e-mail de redefinição de senha.                                                                                            |
| `TRUST_PROXY`                 | não         | `true` quando a API roda atrás de proxy (Vercel, Render, Nginx), para o limite de requisições usar o IP real do cliente. Padrão `false`.              |
| `RATE_LIMIT_PER_MINUTE`       | não         | Requisições por minuto, por IP, em toda a API (padrão `300`).                                                                                         |
| `TEST_DATABASE_URL`           | não         | Banco usado pelos testes de integração (`*.int.test.ts`). Sem ela, esses testes são pulados.                                                          |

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

## Autenticação (RF01, RF02)

A identidade fica no **Supabase Auth**; o perfil (nome, e-mail, foto) fica na tabela `users`, com o mesmo id do Supabase. O app fala só com a API: quem chama o Supabase é o backend.

| Rota                         | Autenticada | O que faz                                                                                                                                                                       |
| ---------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/register`        | não         | Cadastro com `name`, `email`, `password` e `photoUrl` opcional. Devolve `201 { user, session }`. `session` é `null` se o projeto exigir confirmação de e-mail.                  |
| `POST /auth/login`           | não         | Login com `email` e `password`. Devolve `{ user, session }`.                                                                                                                    |
| `POST /auth/refresh`         | não         | Troca `refreshToken` por uma nova sessão.                                                                                                                                       |
| `POST /auth/logout`          | sim         | Encerra a sessão do token enviado. `204`.                                                                                                                                       |
| `POST /auth/forgot-password` | não         | Envia o e-mail de redefinição. Sempre `204`, para não revelar quais e-mails existem.                                                                                            |
| `POST /auth/reset-password`  | não         | Troca a senha com `tokenHash` (do link do e-mail, uso único) e `newPassword`, e encerra as sessões abertas. `204`; link inválido ou expirado responde `400 INVALID_RESET_LINK`. |
| `GET /redefinir-senha`       | não         | Página aberta pelo link do e-mail, onde a pessoa cria a nova senha.                                                                                                             |
| `GET /me`                    | sim         | Perfil do usuário logado.                                                                                                                                                       |
| `PATCH /me`                  | sim         | Altera `name`, `photoUrl`, `email` ou `newPassword`. Trocar e-mail ou senha exige `currentPassword`.                                                                            |

`session` tem `accessToken`, `refreshToken` e `expiresAt` (segundos Unix). Rotas autenticadas exigem o cabeçalho `Authorization: Bearer <accessToken>`; sem ele, ou com token inválido, expirado ou de outro projeto, a resposta é `401`.

**Regras:**

- E-mail é guardado em minúsculas e é único (`409 CONFLICT` se já existir).
- Senha com 8 a 72 caracteres (o mesmo mínimo do app; 72 é o limite do Supabase).
- A foto de perfil é enviada pela rota `PUT /me/photo` (veja [Imagens](#imagens-rf01-rf02-rf03-rf06)). No JSON, `photoUrl` aceita só `null` (remove) ou um link externo; links do próprio Storage são recusados (veja as regras de Imagens).
- O id do usuário vem sempre do token, nunca do corpo da requisição.
- Se o perfil não puder ser salvo depois do cadastro no Supabase, a conta criada no Supabase é apagada. Se alguém logar com uma conta que existe só no Supabase, o perfil é criado no login.

### Configurar o Supabase (passo a passo)

1. **Criar o projeto.** Em [supabase.com](https://supabase.com), crie uma organização (o plano gratuito serve) e um projeto. Guarde a senha do banco que você definir: ela vai nas URLs de conexão.
2. **Copiar as chaves.** Em _Project Settings → API Keys_ (ou _API_, nos projetos antigos):
   - a **Project URL** vai em `SUPABASE_URL`;
   - a chave **anon/publishable** vai em `SUPABASE_ANON_KEY`;
   - a chave **service_role/secret** vai em `SUPABASE_SERVICE_ROLE_KEY`. Ela dá acesso total ao projeto: fica só no `backend/.env`, nunca no app, no Git ou em mensagens.
3. **Assinatura dos tokens.** Em _Project Settings → JWT Keys_: se o projeto usa chaves assimétricas (padrão nos projetos novos), não precisa de mais nada, porque a API busca as chaves públicas (JWKS). Se ainda usa o _Legacy JWT secret_, copie-o para `SUPABASE_JWT_SECRET`.
4. **Confirmação de e-mail.** Em _Authentication → Sign In / Providers → Email_, decida sobre **Confirm email**:
   - desligado: o cadastro já devolve a sessão e o app entra direto (mais simples para testar);
   - ligado: o app avisa que é preciso confirmar o e-mail e a pessoa entra depois de confirmar.
5. **Redefinição de senha.** Em _Authentication → URL Configuration_, cadastre em _Redirect URLs_ o endereço `https://<sua-api>/redefinir-senha` e use a mesma URL em `PASSWORD_RESET_REDIRECT_URL`. Depois, em _Authentication → Emails → Reset password_, troque o link do modelo por este (sem isso, a página não recebe o token e mostra "Link inválido"):

   ```html
   <a href="{{ .RedirectTo }}#token_hash={{ .TokenHash }}">Redefinir senha</a>
   ```

   O plano gratuito limita os envios de e-mail por hora; para uso real, configure um SMTP próprio em _Authentication → Emails_.

6. **Banco (opcional, mas recomendado).** Em _Connect_, copie a conexão do pooler (porta 6543) para `DATABASE_URL`, acrescentando `?pgbouncer=true`, e a conexão direta (porta 5432) para `DIRECT_URL`. Depois rode `npm run db:deploy` e `npm run db:seed`.
7. **CORS.** Em `CORS_ORIGINS`, liste as origens do app no navegador (ex.: `http://localhost:8081`). O app nativo não precisa disso.
8. **Storage de imagens.** Com `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` no `.env`, rode `npm run storage:setup`. Ele cria os buckets `profile-photos`, `store-logos` e `piece-photos` (detalhes em [Imagens](#imagens-rf01-rf02-rf03-rf06)).
9. **Conferir.** `npm run dev`, depois `GET /health` e um `POST /auth/register` de teste (ou pelo app, como abaixo).

### Sem Supabase: autenticação local (só desenvolvimento)

Para testar o app de ponta a ponta antes de ter o projeto Supabase:

```bash
npm run dev:local-auth
```

Sobe a mesma API, com o mesmo banco e as mesmas regras, trocando só o login: as contas ficam em `backend/.local-auth.json` (senhas com hash scrypt, arquivo ignorado pelo Git) e os tokens são assinados com um segredo gerado a cada início. Por isso, ao reiniciar o servidor, o app renova a sessão sozinho pelo refresh token. Não envia e-mails: o link de "esqueci minha senha" aparece no terminal da API.

| Variável                   | Padrão                    | Para quê                                                                                                          |
| -------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `LOCAL_AUTH_FILE`          | `.local-auth.json`        | Onde guardar as contas                                                                                            |
| `LOCAL_AUTH_TOKEN_TTL`     | `3600`                    | Validade do access token, em segundos (use algo curto, como `90`, para testar a renovação)                        |
| `LOCAL_STORAGE_DIR`        | `.local-storage`          | Pasta onde ficam as imagens enviadas (ignorada pelo Git)                                                          |
| `LOCAL_STORAGE_PUBLIC_URL` | `http://localhost:<PORT>` | Endereço usado nas URLs das imagens. Num celular físico, use o IP do computador (ex.: `http://192.168.0.10:3333`) |

Nesse modo, as imagens vão para a pasta local, e a própria API as serve em `GET /local-files/<bucket>/<dono>/<arquivo>`.

Como no Supabase, um refresh token já trocado ainda é aceito por 10 segundos. Assim, recarregar o app no meio de uma renovação não derruba a sessão.

As variáveis `SUPABASE_*` podem ficar vazias nesse modo. O servidor se recusa a subir com `NODE_ENV=production`.

## Imagens (RF01, RF02, RF03, RF06)

Foto de perfil, logo da loja e foto da peça ficam no **Supabase Storage**. O app envia a imagem para a API, e a API confere o arquivo e grava no Storage com a chave service_role. Assim, essa chave nunca vai para o app.

| Método   | Rota                                     | O que faz                                           |
| -------- | ---------------------------------------- | --------------------------------------------------- |
| `PUT`    | `/me/photo`                              | Envia ou troca a foto de perfil; devolve `{ user }` |
| `DELETE` | `/me/photo`                              | Remove a foto de perfil                             |
| `PUT`    | `/stores/:storeId/logo`                  | Envia ou troca o logo; devolve `{ store }`          |
| `DELETE` | `/stores/:storeId/logo`                  | Remove o logo                                       |
| `PUT`    | `/stores/:storeId/pieces/:pieceId/photo` | Envia ou troca a foto da peça; devolve `{ piece }`  |
| `DELETE` | `/stores/:storeId/pieces/:pieceId/photo` | Remove a foto da peça                               |

**Envio:** `multipart/form-data`, com um arquivo no campo `file`.

```bash
curl -X PUT http://localhost:3333/me/photo \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@foto.jpg;type=image/jpeg"
```

**Regras:**

- Aceita só **JPG, PNG ou WEBP de até 4 MB** (a Vercel recusa requisições acima de 4,5 MB). O tipo é conferido pelo conteúdo do arquivo, não pelo nome. Fora disso, a resposta é `400 VALIDATION_ERROR`, com `field: "file"`.
- Loja ou peça de outra pessoa responde `404`, e nada é gravado.
- Cada tipo de imagem tem seu bucket (`profile-photos`, `store-logos`, `piece-photos`). O arquivo fica em `<id do dono>/<uuid>.<ext>`, com nome novo a cada envio, então não há problema de cache.
- **Limpeza:** a imagem antiga é apagada do Storage quando é trocada ou removida, e quando a peça ou a loja é excluída. A loja leva junto o logo e as fotos de todas as suas peças. Só são apagados arquivos da pasta do próprio dono; links externos nunca são apagados. Se apagar falhar, a operação continua e o erro fica no log.
- **Links do Storage só pelo envio:** nas rotas JSON (`POST`/`PATCH` de perfil, loja e peça), `photoUrl` e `logoUrl` aceitam `null` ou um link externo. Um link do próprio Storage é recusado com `400`, o que impede apontar um registro para a imagem de outra pessoa.
- Se o registro não puder ser salvo depois do envio, a imagem nova é apagada.

**Buckets e políticas:** `npm run storage:setup` cria (ou ajusta) os três buckets com estas configurações:

- leitura pública, para o app exibir a imagem pela URL;
- só `image/jpeg`, `image/png` e `image/webp`;
- limite de 4 MB.

Não crie políticas de `INSERT`, `UPDATE` ou `DELETE` em `storage.objects` para `anon` ou `authenticated`. Sem elas, só a chave service_role (a API) grava e apaga arquivos. Para criar os buckets pelo painel, use os mesmos nomes e as mesmas configurações em _Storage → New bucket_ (marque _Public bucket_).

No app, se o registro for salvo mas a imagem falhar, o app avisa e não repete o cadastro. A pessoa pode tentar de novo editando o registro.

## Lojas (RF03)

Todas as rotas exigem `Authorization: Bearer <accessToken>`. O proprietário é sempre o usuário do token.

| Rota                      | O que faz                                                                        |
| ------------------------- | -------------------------------------------------------------------------------- |
| `GET /stores`             | Lista as lojas do usuário, na ordem de criação.                                  |
| `POST /stores`            | Cria uma loja com `name`, `state`, `city` e `logoUrl` opcional. `201 { store }`. |
| `GET /stores/:storeId`    | Detalhes de uma loja.                                                            |
| `PATCH /stores/:storeId`  | Altera `name`, `logoUrl`, ou `state` e `city` juntos.                            |
| `DELETE /stores/:storeId` | Exclui a loja, com suas peças e preferências. `204`.                             |

`store` tem `id`, `ownerId`, `name`, `logoUrl`, `city`, `state`, `pieceCount` (peças não vendidas) e `createdAt`.

**Regras:**

- Nome obrigatório, até 80 caracteres.
- `state` é uma UF válida e `city` precisa ser um município dessa UF, pela mesma lista do IBGE usada no app (`src/data/municipalities.json`). A cidade é aceita sem acento ou com outra caixa e gravada com o nome oficial.
- Loja de outra pessoa, ou id inexistente, responde `404 Loja não encontrada.`, sem revelar se a loja existe.
- A loja ativa é escolha do app; a API não guarda essa informação.
- Outros módulos que recebem `storeId` (peças, preferências, alertas) devem validar a propriedade com `storesService.getOwnedStore(ownerId, storeId)`.

## Categorias e marcas (RF04, RF05)

Rotas autenticadas. Erros de nome repetido e de exclusão bloqueada respondem `409`.

**Categorias** são do usuário e valem para todas as suas lojas. Todo usuário novo começa com as categorias padrão do app (Casacos, Vestidos, Calças, Camisas, Acessórios, Saias e Malhas).

| Rota                             | O que faz                                                                                           |
| -------------------------------- | --------------------------------------------------------------------------------------------------- |
| `GET /categories`                | Lista as categorias do usuário.                                                                     |
| `POST /categories`               | Cria com `name` (até 40), `icon`, `color` (`#RRGGBB`) e `description` (até 200), os três opcionais. |
| `GET /categories/:categoryId`    | Detalhes.                                                                                           |
| `PATCH /categories/:categoryId`  | Altera qualquer um dos campos.                                                                      |
| `DELETE /categories/:categoryId` | Exclui, se nenhuma peça de nenhuma loja do usuário usar a categoria.                                |

- O nome é único por usuário, sem diferenciar maiúsculas, acentos e espaços ("Calcas" = "Calças"). A regra também existe no banco (`owner_id + normalized_name`).
- O estoque mínimo por categoria é configurado por loja na #23 (`category_stock_minimums`), não na categoria.

**Marcas** são as predefinidas do sistema (somente leitura) mais as personalizadas de cada usuário, visíveis só para quem as criou.

| Rota                      | O que faz                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `GET /brands`             | Lista marcas do sistema e do usuário. Filtros opcionais `?search=` (sem acentos/maiúsculas) e `?tier=`.      |
| `POST /brands`            | Cria marca personalizada com `name` (até 50), `country`, `minValueCents`, `maxValueCents` e `tier` opcional. |
| `GET /brands/:brandId`    | Detalhes.                                                                                                    |
| `PATCH /brands/:brandId`  | Altera uma marca personalizada. Marcas do sistema respondem `403`.                                           |
| `DELETE /brands/:brandId` | Exclui marca personalizada sem peças.                                                                        |

- `brand` traz `tier`, `points` (pontos da classificação: luxo 40, premium 30, intermediária 20, popular 10, desconhecida/outra 5) e `isSystem`.
- Sem `tier`, a marca nova começa como `other` (Desconhecida / Outra).
- A faixa de valorização (`minValueCents`/`maxValueCents`) é em centavos, com mínimo ≤ máximo.
- O nome não pode repetir o de uma marca do sistema nem de outra marca do próprio usuário.
- Reclassificar uma marca não recalcula o preço sugerido das peças já cadastradas; isso fica para a precificação (#21).

**Marcas predefinidas:** ficam em `src/data/system-brands.ts` (a mesma lista do app) e entram no banco com `npm run db:seed`, que pode ser repetido sem duplicar nada. Rode depois de `npm run db:deploy` em todo banco novo.

Para os próximos módulos: `categoriesService.getOwnedCategory()` e `brandsService.getUsableBrand()` validam se a categoria/marca pode ser usada pelo usuário.

## Peças (RF06)

Rotas autenticadas, sempre dentro de uma loja do usuário. Loja ou peça de outra pessoa, peça de outra loja e ids inexistentes respondem `404`.

| Rota                                              | O que faz                                                              |
| ------------------------------------------------- | ---------------------------------------------------------------------- |
| `GET /stores/:storeId/pieces`                     | Lista as peças da loja, com busca e filtros (veja Consulta e filtros). |
| `POST /stores/:storeId/pieces`                    | Cadastra uma peça. `201 { piece }`.                                    |
| `GET /stores/:storeId/pieces/:pieceId`            | Detalhes, com o histórico de movimentações (`movements`).              |
| `PATCH /stores/:storeId/pieces/:pieceId`          | Edita os dados da peça (qualquer campo do cadastro, menos quantidade). |
| `PUT /stores/:storeId/pieces/:pieceId/status`     | Altera o status: `available`, `reserved`, `clearance` ou `sold`.       |
| `POST /stores/:storeId/pieces/:pieceId/movements` | Registra entrada ou saída de estoque e devolve a peça atualizada.      |
| `DELETE /stores/:storeId/pieces/:pieceId`         | Exclui a peça e o histórico. `204`.                                    |

**Cadastro:**

| Campo                                             | Regra                                                                                                                                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                                            | Obrigatório, até 80 caracteres.                                                                                                       |
| `categoryId`                                      | Categoria do usuário.                                                                                                                 |
| `brandId`                                         | Marca do sistema ou personalizada do usuário.                                                                                         |
| `condition`                                       | `new_with_tag`, `excellent`, `very_good`, `good` ou `fair`.                                                                           |
| `style`                                           | `vintage`, `old_money`, `y2k`, `retro`, `streetwear`, `cottagecore`, `boho`, `classic`, `minimalist`, `sporty`, `social` ou `casual`. |
| `acquisitionPriceCents`                           | Inteiro em centavos, de 0 a 500.000.000 (R$ 5 milhões).                                                                               |
| `acquisitionDate`                                 | `AAAA-MM-DD`, data válida e não futura (fuso de São Paulo).                                                                           |
| `quantity`                                        | Opcional, padrão 1, de 1 a 999.999.                                                                                                   |
| `status`                                          | Opcional, padrão `available`.                                                                                                         |
| `acquisitionPlace`, `size`, `collection`, `notes` | Opcionais (até 100, 20, 80 e 500 caracteres). Texto vazio vira `null`.                                                                |
| `photoUrl`                                        | Opcional, URL `http(s)`.                                                                                                              |
| `finalPriceCents`                                 | Opcional, inteiro em centavos > 0. Sem ele, começa igual ao sugerido.                                                                 |

- Cada peça recebe um código sequencial por usuário (`QE-0001`, `QE-0002`...), compartilhado entre as lojas. O contador fica em `users.piece_sequence` e é incrementado na mesma transação do cadastro, então cadastros simultâneos não repetem número.
- `suggestedPriceCents` é calculado no cadastro (veja Precificação).
- A loja e o código de uma peça não mudam depois do cadastro.

**Movimentações:** `direction` (`in` ou `out`), `quantity` (≥ 1), `reason` e `note` opcional (até 500).

- Motivos de entrada: `purchase`, `return`, `adjustment`. De saída: `sale`, `exchange`, `damage`, `adjustment`.
- A saída não pode passar do saldo.
- Venda que zera o saldo marca a peça como `sold`; uma entrada em peça vendida volta para `available` (mesma regra do app).
- O saldo só é gravado se não mudou desde a leitura; se outra movimentação aconteceu ao mesmo tempo, a resposta é `409` e nada é salvo.

Para os próximos módulos: `piecesService.getOwnedPiece(ownerId, storeId, pieceId)` valida loja e peça de uma vez.

## Precificação (RF07)

O motor fica em `src/modules/pricing/pricing.ts`, como função pura (`calculatePricing`), com as mesmas tabelas do app.

| Critério    | Pontos                                                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Marca       | Luxo 40, Premium 30, Intermediária 20, Popular 10, Desconhecida/Outra 5                                                              |
| Conservação | Novo com etiqueta 35, Excelente 30, Muito bom 25, Bom 20, Regular 10                                                                 |
| Estilo      | Vintage e Old Money 20, Y2K 18, Retrô, Streetwear e Cottagecore 15, Boho e Clássico 12, Minimalista, Esportivo e Social 10, Casual 8 |

| Pontuação total | Valorização |
| --------------- | ----------- |
| 100 ou mais     | +180%       |
| 80 a 99         | +140%       |
| 60 a 79         | +100%       |
| 40 a 59         | +70%        |
| até 39          | +40%        |

- Preço sugerido = aquisição × (100 + percentual) / 100.
- Lucro estimado = sugerido − aquisição.
- Tudo em centavos inteiros, sem ponto flutuante.
- Fração de centavo é arredondada meio para cima (5 centavos + 70% = 8,5 → 9).
- Com as tabelas atuais, a pontuação máxima é 95 (Luxo + Novo com etiqueta + Vintage/Old Money), então a faixa de +180% ainda não é alcançada.

| Rota                                           | O que faz                                                                                                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /pricing/preview`                        | Simula antes do cadastro. Corpo: `brandId`, `condition`, `style`, `acquisitionPriceCents`. Devolve pontos, `score`, `percent`, `suggestedPriceCents` e `estimatedProfitCents`. |
| `GET /stores/:storeId/pieces/:pieceId/pricing` | Cálculo da peça com o preço final: além do acima, `finalPriceCents`, `finalProfitCents` e `finalPercent` (null quando o custo é zero).                                         |
| `PUT /stores/:storeId/pieces/:pieceId/price`   | Grava o preço final escolhido (`{ finalPriceCents }`, inteiro > 0, até R$ 10 milhões). Devolve a peça com `pricing`.                                                           |

Quando cada preço muda:

| Evento                                                     | Preço sugerido                              | Preço final                                       |
| ---------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------- |
| Cadastro                                                   | Calculado                                   | Igual ao sugerido, ou o `finalPriceCents` enviado |
| Edição de marca, conservação, estilo ou preço de aquisição | Recalculado                                 | Não muda                                          |
| Edição de outros campos                                    | Não muda                                    | Não muda                                          |
| `PUT .../price`                                            | Atualizado                                  | O valor enviado                                   |
| Classificação de uma marca personalizada muda              | Recalculado nas peças não vendidas da marca | Não muda                                          |

## Consulta e filtros do estoque (RF10)

`GET /stores/:storeId/pieces` aceita estes parâmetros, todos opcionais:

| Parâmetro                        | Filtra por                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `search`                         | Texto no nome, no código (`QE-0001`), na marca ou na categoria. Sem diferenciar acentos e maiúsculas. Até 100 caracteres. |
| `categoryId`                     | Categoria.                                                                                                                |
| `brandId`                        | Marca.                                                                                                                    |
| `condition`                      | Estado de conservação (`new_with_tag`, `excellent`, `very_good`, `good`, `fair`).                                         |
| `status`                         | Status (`available`, `reserved`, `clearance`, `sold`).                                                                    |
| `minPriceCents`, `maxPriceCents` | Faixa do **preço final**, em centavos, incluindo as pontas. Peças sem preço final ficam de fora quando a faixa é usada.   |
| `sort`                           | `recent` (padrão, mais recentes primeiro), `price_asc` ou `price_desc` (peças sem preço final por último).                |

- Critérios diferentes valem juntos (E): `?categoryId=...&status=available` traz só as peças livres daquela categoria.
- Um critério aceita vários valores (OU), repetindo o parâmetro (`?status=available&status=reserved`) ou separando por vírgula (`?status=available,reserved`), até 50.
- Valor desconhecido, id fora do formato, preço que não é inteiro e mínimo maior que o máximo respondem `400`, com o nome do parâmetro em `field`.
- A consulta sempre fica restrita à loja da rota, que precisa ser do usuário (`404` se não for). Filtrar pela categoria de outra pessoa só não encontra nada.
- A busca usa a coluna `pieces.normalized_name`, gravada a cada cadastro ou edição. A migration `20261221000000_add_piece_search` preenche as peças existentes sem tirar acentos; eles saem na próxima edição da peça.
- Os curingas `%` e `_` da busca são tratados como texto.
- Os alertas do app (paradas, estoque baixo, esgotadas) vêm de `GET /stores/:storeId/alerts` (veja Preferências e alertas).

## Preferências e alertas de estoque (RF08, RF09)

Cada loja tem as próprias preferências. Sem configuração, valem os padrões do app.

| Rota                                 | O que faz                                                                     |
| ------------------------------------ | ----------------------------------------------------------------------------- |
| `GET /stores/:storeId/preferences`   | Preferências da loja, com o mínimo efetivo de cada categoria do usuário.      |
| `PATCH /stores/:storeId/preferences` | Altera só os campos enviados.                                                 |
| `GET /stores/:storeId/alerts`        | Peças paradas, categorias com baixo estoque, alerta de cada peça e contagens. |

| Preferência        | Padrão      | Regra                                                                                             |
| ------------------ | ----------- | ------------------------------------------------------------------------------------------------- |
| `idleDays`         | 60          | Dias desde a aquisição para a peça ser considerada parada. De 1 a 3650.                           |
| `idlePieceAlerts`  | `true`      | Liga ou desliga o aviso de peças paradas.                                                         |
| `lowStockAlerts`   | `true`      | Liga ou desliga o aviso de baixo estoque.                                                         |
| `defaultMinimum`   | 2           | Mínimo das categorias sem valor próprio. De 0 a 999.                                              |
| `categoryMinimums` | veja abaixo | Lista de `{ categoryId, minimum }`; `minimum: null` volta a categoria ao valor inicial ou padrão. |

Mínimo efetivo de uma categoria (campo `source`):

1. `store`: o definido para esta loja;
2. `initial`: o valor inicial do app para Casacos (1), Vestidos (2), Calças (3), Camisas (1) e Acessórios (2);
3. `default`: o `defaultMinimum` da loja.

**Peças paradas (RF08)**

- Dias em estoque = hoje (fuso de São Paulo) − data de aquisição, em dias corridos.
- Alerta quando os dias passam do limite (`daysInStock > idleDays`), em peças não vendidas e com saldo.
- `suggestClearance` sugere colocar a peça em liquidação; é `false` se ela já estiver em liquidação.
- Ordem: das mais antigas para as mais novas.

**Baixo estoque (RF09)**

- `lowCategories`: categorias com menos unidades não vendidas **nesta loja** que o mínimo (`quantity < minimum`), incluindo categorias sem peças. Mínimo 0 nunca alerta.
- `pieceStock`: alerta de cada peça, igual aos filtros "Estoque baixo" e "Esgotadas" do app. Saldo 0 é `exhausted`; saldo até o mínimo da categoria é `low`.
- `counts.total` soma peças paradas e categorias com baixo estoque.

As preferências ficam em `store_preferences` e `category_stock_minimums` (migration `20261222000000_store_alert_preferences`). Apagar uma categoria apaga os mínimos dela.

## Indicadores do estoque (RF11)

`GET /stores/:storeId/indicators` devolve os números do dashboard da loja. Loja de outra pessoa responde `404`.

O estoque ativo são as peças não vendidas e com saldo (RN11.02). Valores em centavos inteiros.

| Campo                            | O que é                                                                                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `totalPieces`                    | Unidades em estoque (soma das quantidades).                                                                                                                                                      |
| `listingCount`                   | Peças cadastradas com saldo.                                                                                                                                                                     |
| `investedCents`                  | Custo de aquisição × quantidade de todo o estoque ativo.                                                                                                                                         |
| `potentialSaleCents`             | Preço final × quantidade das peças com preço final.                                                                                                                                              |
| `potentialProfitCents`           | Venda potencial − custo dessas mesmas peças.                                                                                                                                                     |
| `pricedPieces`, `unpricedPieces` | Unidades com e sem preço final. As sem preço entram no investido, mas não na venda nem no lucro (igual ao app).                                                                                  |
| `byStatus`                       | Unidades livres, reservadas e em liquidação.                                                                                                                                                     |
| `byCategory`                     | Por categoria: `quantity`, `listingCount`, `investedCents`, `potentialSaleCents`, `potentialProfitCents`. Só categorias com peças, da maior quantidade para a menor; empate em ordem alfabética. |

- Os totais sempre batem com a soma das categorias.
- As somas são verificadas para continuar exatas (inteiros seguros).

## Limite de requisições

Cada IP pode fazer até `RATE_LIMIT_PER_MINUTE` requisições por minuto (padrão 300). As rotas de autenticação têm limites menores, para segurar força bruta e o abuso do envio de e-mails:

| Rota                         | Limite por IP        |
| ---------------------------- | -------------------- |
| `POST /auth/login`           | 10 por minuto        |
| `POST /auth/register`        | 5 a cada 10 minutos  |
| `POST /auth/refresh`         | 30 por minuto        |
| `POST /auth/forgot-password` | 5 a cada 15 minutos  |
| `POST /auth/reset-password`  | 10 a cada 15 minutos |

Acima do limite, a resposta é `429 TOO_MANY_REQUESTS` com mensagem em português e o cabeçalho `retry-after`. A contagem fica na memória de cada instância: com várias instâncias (serverless), cada uma conta a sua. Atrás de proxy, ligue `TRUST_PROXY=true`; sem isso, todos os clientes parecem vir do mesmo IP e dividem o limite.

O Supabase também limita login, cadastro e recuperação de senha por IP. Como essas chamadas saem do servidor da API, todos os usuários contam no limite do mesmo IP: confira os valores em _Authentication → Rate Limits_ no painel e aumente se precisar.

## Deploy na Vercel

A pasta `backend/` já está pronta para a Vercel:

- `api/index.js` é a função serverless: monta a API (`src/production-app.ts`, compilada em `dist/`) uma vez por instância e repassa cada requisição para o Fastify.
- `vercel.json` compila com `npm run build`, manda todas as rotas para essa função e publica só `public/` como arquivos estáticos (um `robots.txt`).

Passo a passo (feito por você, com a sua conta):

1. Na Vercel, crie um projeto a partir do repositório e defina **Root Directory** = `backend`.
2. Em _Settings → Environment Variables_, cadastre as mesmas variáveis do `.env` de produção: `DATABASE_URL` (pooler, porta 6543, com `?pgbouncer=true`), `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CORS_ORIGINS`, `NODE_ENV=production` e `TRUST_PROXY=true`. Para o "esqueci minha senha", cadastre também `PASSWORD_RESET_REDIRECT_URL=https://<seu-projeto>.vercel.app/redefinir-senha`. As opcionais (`SUPABASE_JWT_SECRET`, `RATE_LIMIT_PER_MINUTE`, `LOG_LEVEL`) só se precisar.
3. Antes do primeiro deploy, aplique as migrations e o seed a partir do seu computador, apontando para o banco do Supabase: `npm run db:deploy`, `npm run db:seed` e `npm run storage:setup`.
4. Faça o deploy e confira `GET https://<seu-projeto>.vercel.app/health`, que deve responder `{"status":"ok","database":"up"}`.
5. Use essa URL em `EXPO_PUBLIC_API_URL` no ambiente da EAS (veja `docs/RELEASE.md`).

A função foi testada localmente com um servidor HTTP (saúde, 401 e 404), mas ainda não num deploy real da Vercel.

Fora da Vercel (Render, Railway, VPS), basta `npm run build` e `npm start`, que sobe `dist/server.js` na porta `PORT`.

## Padrões

**Erros.** Toda resposta de erro segue o formato:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dados inválidos.",
    "details": [{ "field": "name", "message": "..." }]
  }
}
```

Os serviços lançam as classes de `src/lib/errors.ts` (`ValidationError` 400, `UnauthorizedError` 401, `ForbiddenError` 403, `NotFoundError` 404, `ConflictError` 409). Erros inesperados viram 500 sem expor detalhes internos.

**Validação.** Body, params e query são validados com Zod via `parseInput(schema, dados)` (`src/lib/validation.ts`).

**Testes.** Use `buildTestApp()` (`test/support/fakes.ts`), que monta a API com um provedor de autenticação em memória, um repositório de usuários em memória e tokens assinados de verdade. Testes que precisam de PostgreSQL têm o sufixo `.int.test.ts` e só rodam com `TEST_DATABASE_URL`:

```bash
TEST_DATABASE_URL="<url do banco local>" npm test
```

**Jornadas de ponta a ponta.** `test/journeys.e2e.int.test.ts` percorre a API inteira na ordem de uso do app, com o PostgreSQL real e a autenticação local: cadastro, login e renovação de sessão; lojas; categorias, marcas e peças; precificação e preço manual; edição, status, movimentações e filtros; alertas, preferências e indicadores; isolamento entre duas usuárias; logout. Os dados criados são apagados ao final. Precisa das migrations e do seed (`npm run db:seed`, para as marcas do sistema):

```bash
TEST_DATABASE_URL="<url do banco local>" npm run test:e2e
```

## Decisões do schema inicial

- **Dinheiro em centavos** (`Int`): `acquisitionPriceCents`, `suggestedPriceCents`, `finalPriceCents`.
- **Enums em minúsculas**, iguais aos do app (`frontend/src/types/models.ts`), para não precisar de conversão na integração.
- **Usuário = Supabase Auth.** `users.id` é o mesmo UUID do Supabase; senhas ficam só no Supabase.
- **Categorias por usuário**, com `normalizedName` único por dono. Peças bloqueiam a exclusão da categoria e da marca (`onDelete: Restrict`).
- **Marcas do sistema** têm `ownerId` nulo; marcas personalizadas pertencem ao usuário e começam como `other` (Desconhecida/Outra).
- **Preço sugerido e preço final** são campos separados (RF07).
- **Preferências de alerta por loja** (`store_preferences`, `category_stock_minimums`). Sem registro, os serviços aplicam os valores padrão (#23).
- **RLS ligado em todas as tabelas, sem políticas**: a API automática do Supabase (chave anon) não acessa os dados; só o backend, que conecta como dono das tabelas. Toda tabela nova precisa de `ENABLE ROW LEVEL SECURITY` na migration (há um teste que confere).
- **Data de aquisição** é `DATE` (data civil, sem fuso).

## Pendências para as próximas issues

- Fazer o primeiro deploy na Vercel e validar com o app (a configuração já está em `vercel.json` e `api/index.js`).
