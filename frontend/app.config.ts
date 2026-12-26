import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Lê o app.json e barra builds da EAS que usariam a API sem um endereço
 * HTTPS válido: sem isso, o aplicativo sairia apontando para lugar nenhum
 * (e o Android bloqueia HTTP sem criptografia nos builds de release).
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const isEasBuild = !!(process.env.EAS_BUILD || process.env.EAS_BUILD_PROFILE);
  const usesApi = process.env.EXPO_PUBLIC_DATA_SOURCE === 'api';
  const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? '';

  if (isEasBuild && usesApi && !/^https:\/\/[^/]+/i.test(apiUrl)) {
    throw new Error(
      'Defina EXPO_PUBLIC_API_URL com o endereço HTTPS da API no ambiente da EAS ' +
        '(ex.: npx eas-cli env:create --environment production --name EXPO_PUBLIC_API_URL ' +
        '--value https://sua-api.vercel.app --visibility plaintext). Veja docs/RELEASE.md.',
    );
  }

  return config as ExpoConfig;
};
