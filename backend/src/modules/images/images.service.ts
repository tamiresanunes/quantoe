import { randomUUID } from 'node:crypto';

import type { FastifyBaseLogger } from 'fastify';

import { ValidationError } from '../../lib/errors.js';
import {
  IMAGE_BUCKETS,
  MAX_IMAGE_BYTES,
  type ImageBucket,
  type ImageContentType,
  type ImageKind,
  type ImageStorage,
} from './image-storage.js';

const EXTENSIONS: Record<ImageContentType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const INVALID_IMAGE_MESSAGE = 'Envie uma imagem JPG, PNG ou WEBP.';
export const IMAGE_TOO_LARGE_MESSAGE = `A imagem deve ter no máximo ${
  MAX_IMAGE_BYTES / 1024 / 1024
} MB.`;

/**
 * Descobre o tipo pelo conteúdo do arquivo (assinatura), não pelo nome nem
 * pelo tipo informado pelo app, que podem estar errados.
 */
export function detectImageType(data: Buffer): ImageContentType | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8) {
    return data[2] === 0xff ? 'image/jpeg' : null;
  }
  if (
    data.length >= 8 &&
    data
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    data.length >= 12 &&
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function invalid(message: string): ValidationError {
  return new ValidationError([{ field: 'file', message }], message);
}

export function createImagesService(deps: {
  storage: ImageStorage;
  logger: FastifyBaseLogger;
}) {
  const { storage, logger } = deps;

  return {
    /** Valida e grava a imagem na pasta do tipo, separada por proprietário. */
    async upload(
      kind: ImageKind,
      ownerId: string,
      data: Buffer,
    ): Promise<string> {
      if (data.length === 0) throw invalid('Escolha uma imagem para enviar.');
      if (data.length > MAX_IMAGE_BYTES) throw invalid(IMAGE_TOO_LARGE_MESSAGE);
      const contentType = detectImageType(data);
      if (!contentType) throw invalid(INVALID_IMAGE_MESSAGE);

      return storage.upload({
        bucket: IMAGE_BUCKETS[kind],
        path: `${ownerId}/${randomUUID()}.${EXTENSIONS[contentType]}`,
        data,
        contentType,
      });
    },

    /** Indica se a URL é de uma imagem guardada pelo próprio app. */
    isManaged(url: string): boolean {
      return storage.locate(url) !== null;
    },

    /**
     * Apaga imagens que deixaram de ser usadas (trocadas ou de registros
     * excluídos). Só apaga arquivos da pasta do próprio dono: links externos
     * e imagens de outra pessoa são ignorados. Uma falha aqui não desfaz a
     * operação da usuária: só fica registrada no log.
     */
    async discard(
      ownerId: string,
      urls: (string | null | undefined)[],
    ): Promise<void> {
      const byBucket = new Map<ImageBucket, string[]>();
      for (const url of urls) {
        const location = url ? storage.locate(url) : null;
        if (!location?.path.startsWith(`${ownerId}/`)) continue;
        byBucket.set(location.bucket, [
          ...(byBucket.get(location.bucket) ?? []),
          location.path,
        ]);
      }

      await Promise.all(
        [...byBucket].map(([bucket, paths]) =>
          storage.remove(bucket, paths).catch((error: unknown) => {
            logger.error(
              { err: error, bucket, paths },
              'Falha ao apagar imagens do Storage',
            );
          }),
        ),
      );
    },
  };
}

export type ImagesService = ReturnType<typeof createImagesService>;

/** Para serviços que só precisam apagar imagens antigas. */
export type ImageDiscarder = Pick<ImagesService, 'discard'>;
