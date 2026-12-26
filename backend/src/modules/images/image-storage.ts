/** Pastas (buckets) de imagens, uma por tipo de registro. */
export const IMAGE_BUCKETS = {
  profile: 'profile-photos',
  store: 'store-logos',
  piece: 'piece-photos',
} as const;

export type ImageKind = keyof typeof IMAGE_BUCKETS;
export type ImageBucket = (typeof IMAGE_BUCKETS)[ImageKind];

/**
 * Tamanho máximo de cada imagem enviada pelo app. Fica abaixo dos 4,5 MB que
 * a Vercel aceita por requisição (acima disso, ela recusa antes da API).
 */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export const IMAGE_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type ImageContentType = (typeof IMAGE_CONTENT_TYPES)[number];

/**
 * Onde as imagens ficam guardadas. Em produção é o Supabase Storage; no
 * desenvolvimento local e nos testes, uma pasta no disco.
 */
export interface ImageStorage {
  /** Grava a imagem e devolve a URL pública dela. */
  upload(input: {
    bucket: ImageBucket;
    path: string;
    data: Buffer;
    contentType: ImageContentType;
  }): Promise<string>;
  /**
   * Devolve bucket e caminho quando a URL é de uma imagem guardada aqui.
   * Links externos (de antes do upload existir) devolvem null e nunca são apagados.
   */
  locate(url: string): { bucket: ImageBucket; path: string } | null;
  remove(bucket: ImageBucket, paths: string[]): Promise<void>;
}

const BUCKET_NAMES = new Set<string>(Object.values(IMAGE_BUCKETS));

export function isImageBucket(value: string): value is ImageBucket {
  return BUCKET_NAMES.has(value);
}
