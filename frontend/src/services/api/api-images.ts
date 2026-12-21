import { Platform } from 'react-native';

import { apiRequest } from '@/services/api/api-client';
import { ImageUploadError } from '@/services/image-upload-error';

/** Imagem já publicada (no Storage ou outro link): não precisa ser enviada. */
export function isRemoteImage(uri: string | null | undefined): uri is string {
  return !!uri && /^https?:\/\//i.test(uri);
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Monta o campo `file` a partir da imagem escolhida no aparelho. */
async function imageForm(uri: string): Promise<FormData> {
  const form = new FormData();
  if (Platform.OS === 'web') {
    // No navegador, o seletor devolve um blob: ou data: que vira arquivo.
    const blob = await (await fetch(uri)).blob();
    form.append('file', blob, `imagem.${EXTENSIONS[blob.type] ?? 'jpg'}`);
  } else {
    const name = uri.split('/').pop()?.split('?')[0] || 'imagem.jpg';
    const extension = name.split('.').pop()?.toLowerCase();
    const type =
      extension === 'png'
        ? 'image/png'
        : extension === 'webp'
          ? 'image/webp'
          : 'image/jpeg';
    // O React Native aceita { uri, name, type } como arquivo no FormData.
    form.append('file', { uri, name, type } as unknown as Blob);
  }
  return form;
}

/**
 * Deixa a imagem do registro igual à escolhida na tela: envia se for uma
 * imagem nova do aparelho, remove se foi tirada e não faz nada se não mudou.
 * `path` é a rota da imagem (ex.: `/me/photo`). Devolve a resposta da API,
 * ou `null` quando não houve envio nem remoção.
 */
export async function syncImage<T>(
  path: string,
  current: string | null,
  next: string | null | undefined,
): Promise<T | null> {
  if (next === undefined) return null;
  if (next && !isRemoteImage(next)) {
    return apiRequest<T>(path, { method: 'PUT', body: await imageForm(next) });
  }
  if (!next && current) return apiRequest<T>(path, { method: 'DELETE' });
  return null;
}

/**
 * Envia a imagem depois de salvar o registro. Se o envio falhar, o registro
 * continua salvo: o erro leva o resultado salvo para a tela seguir em frente.
 */
export async function withImage<T, R>(
  saved: T,
  upload: () => Promise<R | null>,
  apply: (response: R) => T,
  failure: string,
): Promise<T> {
  try {
    const response = await upload();
    return response ? apply(response) : saved;
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : '';
    throw new ImageUploadError(
      saved,
      reason ? `${failure} ${reason}` : failure,
    );
  }
}
