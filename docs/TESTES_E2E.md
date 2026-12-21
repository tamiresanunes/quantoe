# Testes de ponta a ponta — versão 1.0.0

Registro da validação da issue #30: jornadas principais, isolamento de dados e tamanhos de tela.

## Como repetir

**API (automático).** Com o PostgreSQL local, as migrations e o seed aplicados:

```bash
cd backend
TEST_DATABASE_URL="<url do banco local>" npm run test:e2e   # só as jornadas
TEST_DATABASE_URL="<url do banco local>" npm test           # regressão completa
```

**App (manual).** API com autenticação local e o app web apontando para ela:

```bash
cd backend && PORT=3334 npm run dev:local-auth
cd frontend && EXPO_PUBLIC_DATA_SOURCE=api EXPO_PUBLIC_API_URL=http://localhost:3334 npx expo start --web
```

Use `CORS_ORIGINS=http://localhost:8081` no `backend/.env`. Para o modo simulado, troque `EXPO_PUBLIC_DATA_SOURCE` por `mock` (contas de demonstração em `frontend/src/services/mock/mock-auth-service.ts`).

## Jornadas

| Jornada | API (teste automático) | App (navegador) |
| --- | --- | --- |
| Cadastro, login e sessão | Cadastro, e-mail repetido (409), senha errada (401), login, renovação do token (o token antigo deixa de valer), edição do perfil, acesso sem token (401), logout | Cadastro leva à criação obrigatória da loja; sessão continua depois de recarregar a página; sair da conta volta ao login |
| Lojas | Lista vazia, criação de duas lojas, validação de nome e UF, renomear | Criação da primeira loja com estado e cidade; troca de loja ativa e exclusão (#26) |
| Categorias, marcas e peças | Categoria nova, nome repetido (409), categoria em uso não pode ser excluída (409), marca personalizada, peça com código `QE-0001`/`QE-0002`, peça sem campos obrigatórios (400) | Cadastro de peça, categoria e marca (#26/#27) |
| Precificação e preço manual | Prévia igual à precificação salva, preço manual, preço inválido (400) | Prévia pela API e preço final salvo (#26) |
| Edição, status e filtros | Edição, status reservada, venda, saída maior que o saldo (400), busca por nome/marca/código, categoria, status, faixa de preço, marca + conservação, ordenação, busca sem resultado, parâmetro inválido (400) | Busca sem acento, filtros combinados, faixa inválida, ordenação, limpar filtros (#28) |
| Alertas e indicadores | Peça parada (110 dias), categoria abaixo do mínimo, mudança de preferências refletida nos alertas, indicadores em centavos, outra loja vazia | Início, Notificações e Relatórios com dados da API; atualização depois de editar e movimentar (#29) |
| Isolamento | Outra usuária recebe 404 em loja, peças, peça, alertas, indicadores, preferências, categoria e marca alheias; não vê a categoria alheia; não cadastra peça com categoria alheia (400); tem sua própria sequência de códigos | Conta nova não vê lojas, peças nem a marca personalizada de outra conta |

## Tamanhos de tela

Verificados no navegador: celular (375×812) no Início, cadastro e formulário de peça; tablet (768×1024) em Relatórios; desktop (1280×800) no Estoque. O conteúdo fica centralizado e legível nos três.

## Resultado

- Backend: 405 testes passando (22 arquivos), typecheck, lint e build.
- App: typecheck, lint e Prettier.
- Nenhum defeito crítico encontrado.

## Pontos conhecidos (não críticos)

- No desktop, o botão "+" do Estoque fica no canto da janela, longe do conteúdo centralizado (ajuste visual).
- Peça vendida até zerar o saldo vira "Vendida" e não entra em "Esgotadas", mas o card mostra "ESGOTADO" (ajuste visual).
- Fotos de peça, logo de loja e foto de perfil são enviadas pela API (#52). Os testes estão em `backend/test/images.test.ts` e foram conferidos no navegador com a API local.
- Sem projeto Supabase ainda: os testes usaram a autenticação local, que imita o Supabase.
