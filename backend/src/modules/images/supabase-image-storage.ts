import { createClient } from '@supabase/supabase-js';

import {
  IMAGE_BUCKETS,
  IMAGE_CONTENT_TYPES,
  MAX_IMAGE_BYTES,
  isImageBucket,
  type ImageStorage,
} from './image-storage.js';

export type SupabaseImageStorageOptions = {
  url: string;
  /** Chave secreta (service_role/secret). Só o backend grava e apaga imagens. */
  serviceRoleKey: string;
};

/**
 * Imagens no Supabase Storage. Os buckets são públicos só para leitura: o app
 * exibe a imagem pela URL pública, mas gravar e apagar passa sempre pela API.
 */
export function createSupabaseImageStorage(
  options: SupabaseImageStorageOptions,
): ImageStorage & { ensureBuckets(): Promise<string[]> } {
  const client = createClient(options.url, options.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const publicPrefix = `${options.url.replace(/\/$/, '')}/storage/v1/object/public/`;

  return {
    async upload({ bucket, path, data, contentType }) {
      const { error } = await client.storage.from(bucket).upload(path, data, {
        contentType,
        cacheControl: '31536000',
        upsert: false,
      });
      if (error) throw error;
      return client.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    },

    locate(url) {
      if (!url.startsWith(publicPrefix)) return null;
      const [bucket, ...rest] = url
        .slice(publicPrefix.length)
        .split('?')[0]!
        .split('/');
      const path = rest.map(decodeURIComponent).join('/');
      return bucket && isImageBucket(bucket) && path ? { bucket, path } : null;
    },

    async remove(bucket, paths) {
      if (!paths.length) return;
      const { error } = await client.storage.from(bucket).remove(paths);
      if (error) throw error;
    },

    /**
     * Cria os buckets que ainda não existem (leitura pública, só imagens, até
     * 5 MB) e ajusta os que já existem. Devolve os nomes criados.
     */
    async ensureBuckets() {
      const settings = {
        public: true,
        fileSizeLimit: MAX_IMAGE_BYTES,
        allowedMimeTypes: [...IMAGE_CONTENT_TYPES],
      };
      const created: string[] = [];
      for (const bucket of Object.values(IMAGE_BUCKETS)) {
        const { data } = await client.storage.getBucket(bucket);
        const { error } = data
          ? await client.storage.updateBucket(bucket, settings)
          : await client.storage.createBucket(bucket, settings);
        if (error) throw error;
        if (!data) created.push(bucket);
      }
      return created;
    },
  };
}
