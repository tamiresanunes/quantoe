/**
 * Imagens numa pasta do disco, para desenvolver sem um projeto Supabase.
 * A própria API serve os arquivos em `/local-files/...`. Só para desenvolvimento.
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { FastifyInstance } from 'fastify';

import {
  isImageBucket,
  type ImageStorage,
} from '../modules/images/image-storage.js';

const ROUTE_PREFIX = '/local-files/';
const SEGMENT = /^[A-Za-z0-9-]+$/;
const FILE = /^[A-Za-z0-9-]+\.(jpg|png|webp)$/;
const CONTENT_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** Aceita só `<dono>/<arquivo>.<ext>`, sem `..` nem outras pastas. */
function isSafePath(path: string): boolean {
  const [owner, file, ...rest] = path.split('/');
  return (
    rest.length === 0 &&
    !!owner &&
    SEGMENT.test(owner) &&
    !!file &&
    FILE.test(file)
  );
}

export function createLocalImageStorage(options: {
  /** Pasta onde os arquivos são gravados. */
  dir: string;
  /** Endereço público da API, por exemplo http://localhost:3333. */
  publicBaseUrl: string;
}): ImageStorage & { routes(app: FastifyInstance): Promise<void> } {
  const base = `${options.publicBaseUrl.replace(/\/$/, '')}${ROUTE_PREFIX}`;
  const fileOf = (bucket: string, path: string) =>
    join(options.dir, bucket, ...path.split('/'));

  return {
    async upload({ bucket, path, data }) {
      const file = fileOf(bucket, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, data);
      return `${base}${bucket}/${path}`;
    },

    locate(url) {
      if (!url.startsWith(base)) return null;
      const [bucket, ...rest] = url.slice(base.length).split('/');
      const path = rest.join('/');
      return bucket && isImageBucket(bucket) && isSafePath(path)
        ? { bucket, path }
        : null;
    },

    async remove(bucket, paths) {
      await Promise.all(
        paths.map((path) => rm(fileOf(bucket, path), { force: true })),
      );
    },

    async routes(app) {
      app.get<{ Params: { bucket: string; owner: string; file: string } }>(
        `${ROUTE_PREFIX}:bucket/:owner/:file`,
        async (request, reply) => {
          const { bucket, owner, file } = request.params;
          const path = `${owner}/${file}`;
          if (!isImageBucket(bucket) || !isSafePath(path)) {
            return reply.callNotFound();
          }
          try {
            const data = await readFile(fileOf(bucket, path));
            const ext = file.split('.').pop() as keyof typeof CONTENT_TYPES;
            return reply
              .header('content-type', CONTENT_TYPES[ext])
              .header('cache-control', 'public, max-age=31536000, immutable')
              .send(data);
          } catch {
            return reply.callNotFound();
          }
        },
      );
    },
  };
}
