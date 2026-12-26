# Build da versão inicial (Expo EAS)

O app é gerado com o EAS Build a partir de `frontend/`. O projeto nativo não fica no repositório (`frontend/android/` é ignorado): o EAS o gera a partir do `app.json`, com o pacote Android `com.quantoe.app` e a versão `1.0.0`.

## Perfis (`frontend/eas.json`)

| Perfil | Para quê | Dados | Arquivo |
| --- | --- | --- | --- |
| `demo` | Avaliação sem servidor | Simulados (`mock`), salvos no aparelho | APK |
| `api` | Avaliação com o backend | API em `EXPO_PUBLIC_API_URL` (ambiente `preview` da EAS) | APK |
| `development` | Desenvolvimento com *development build* | Simulados | APK de desenvolvimento |
| `production` | Publicação na loja | API em `EXPO_PUBLIC_API_URL` (ambiente `production` da EAS) | AAB |

O APK dos perfis `demo` e `api` é instalado direto no celular Android (distribuição interna, sem Play Store).

No `demo`, entre com uma das contas de demonstração de `frontend/src/services/mock/mock-auth-service.ts` ou crie uma conta na própria tela de cadastro; os dados ficam só naquele aparelho.

## Primeiro build

É preciso uma conta Expo (gratuita). O login é feito por você:

```bash
cd frontend
npx eas-cli login
npx eas-cli build:configure --platform android   # liga o projeto à conta; aceite gravar o projectId no app.json
npx eas-cli build --platform android --profile demo
```

O build roda nos servidores da Expo e termina com um link e um QR code para baixar o APK. Para instalar por cabo: `adb install caminho/do/arquivo.apk`.

## Perfis `api` e `production`

1. O endereço da API não fica no `eas.json`: ele vem das variáveis de ambiente da EAS. Cadastre uma vez para cada ambiente, com a URL HTTPS da API (por exemplo, a da Vercel):

   ```bash
   npx eas-cli env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://sua-api.vercel.app --visibility plaintext
   npx eas-cli env:create --environment production --name EXPO_PUBLIC_API_URL --value https://sua-api.vercel.app --visibility plaintext
   ```

   Se a variável faltar ou não for HTTPS, o `app.config.ts` interrompe o build com uma mensagem explicando o que fazer, em vez de gerar um app que não conecta. As variáveis `EXPO_PUBLIC_` vão para dentro do app: não coloque segredos nelas.
2. Use **HTTPS**. O Android bloqueia HTTP comum em builds de release, então `http://192.168.x.x:3333` não funciona no APK; para testar contra o computador, use o app em modo de desenvolvimento (Expo Go ou *development build*) como no README.
3. A API precisa do Supabase configurado (veja `backend/README.md`); a autenticação local é só para desenvolvimento e se recusa a rodar com `NODE_ENV=production`.
4. `npx eas-cli build --platform android --profile api` (ou `--profile production` para a Play Store).

## Antes de cada versão

```bash
cd backend && TEST_DATABASE_URL="<url>" npm test && npm run typecheck && npm run lint && npm run build
cd frontend && npm run typecheck && npm run lint && npm run format:check
```

Atualize `version` no `frontend/app.json` quando mudar a versão exibida (ex.: `1.1.0`). O número interno do Android (`versionCode`) fica nos servidores da EAS (`appVersionSource: remote`) e sobe sozinho a cada build de `production` (`autoIncrement`), então a Play Store não recusa envios repetidos. Registre a validação em `docs/TESTES_E2E.md`.

Para enviar à Play Store: `npx eas-cli submit --platform android --profile production`, que manda para a trilha de teste interno (`submit.production` no `eas.json`). O primeiro envio precisa ser feito à mão no Play Console.
