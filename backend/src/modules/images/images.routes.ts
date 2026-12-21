import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { ValidationError } from '../../lib/errors.js';
import { parseInput } from '../../lib/validation.js';
import { requireAuth } from '../../plugins/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import { pieceParamsSchema } from '../pieces/pieces.schemas.js';
import type { PiecesService } from '../pieces/pieces.service.js';
import { storeParamsSchema } from '../stores/stores.schemas.js';
import type { StoresService } from '../stores/stores.service.js';
import { MAX_IMAGE_BYTES, type ImageKind } from './image-storage.js';
import {
  IMAGE_TOO_LARGE_MESSAGE,
  type ImagesService,
} from './images.service.js';

const IMAGE_URL_FIELDS = ['photoUrl', 'logoUrl'] as const;
const MANAGED_URL_MESSAGE =
  'Para usar uma imagem do QuantoÉ, envie o arquivo pela rota de imagem.';

/**
 * Nas rotas JSON, `photoUrl`/`logoUrl` só aceitam `null` ou links externos.
 * Imagens do Storage entram só pelo envio de arquivo: assim ninguém aponta um
 * registro para a imagem de outra pessoa (que seria apagada ao trocar).
 */
export function rejectManagedImageUrls(
  app: FastifyInstance,
  images: Pick<ImagesService, 'isManaged'>,
): void {
  app.addHook('preValidation', async (request) => {
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return;
    const record = body as Record<string, unknown>;
    const errors = IMAGE_URL_FIELDS.filter((field) => {
      const value = record[field];
      return typeof value === 'string' && images.isManaged(value);
    }).map((field) => ({ field, message: MANAGED_URL_MESSAGE }));
    if (errors.length) throw new ValidationError(errors);
  });
}

function invalid(message: string): ValidationError {
  return new ValidationError([{ field: 'file', message }], message);
}

/** Lê o arquivo do campo `file` de um envio multipart/form-data. */
async function readImage(request: FastifyRequest): Promise<Buffer> {
  if (!request.isMultipart()) {
    throw invalid('Envie a imagem como multipart/form-data no campo "file".');
  }
  try {
    const file = await request.file();
    if (!file || file.fieldname !== 'file') {
      throw invalid('Escolha uma imagem para enviar.');
    }
    return await file.toBuffer();
  } catch (error) {
    if ((error as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      throw invalid(IMAGE_TOO_LARGE_MESSAGE);
    }
    throw error;
  }
}

/**
 * Envio e remoção de imagens (RF01, RF02, RF03, RF06). A imagem passa pela
 * API, que valida tipo e tamanho e grava no Storage: o app nunca recebe a
 * chave service_role. Ao trocar ou remover, a imagem antiga é apagada.
 */
export function imagesRoutes(deps: {
  images: ImagesService;
  auth: AuthService;
  stores: StoresService;
  pieces: PiecesService;
}) {
  const { images, auth, stores, pieces } = deps;

  /** Grava a nova imagem e, se o registro não puder ser salvo, apaga ela. */
  async function replaceWith<T>(
    kind: ImageKind,
    ownerId: string,
    request: FastifyRequest,
    save: (url: string) => Promise<T>,
  ): Promise<T> {
    const url = await images.upload(kind, ownerId, await readImage(request));
    try {
      return await save(url);
    } catch (error) {
      await images.discard(ownerId, [url]);
      throw error;
    }
  }

  return async function (app: FastifyInstance): Promise<void> {
    await app.register(multipart, {
      // Um pouco acima do limite para a mensagem vir da validação da API.
      limits: { fileSize: MAX_IMAGE_BYTES + 1, files: 1, fields: 5, parts: 6 },
    });
    app.addHook('preHandler', app.authenticate);

    app.put('/me/photo', async (request) => {
      const { identity } = requireAuth(request);
      await auth.ensureProfile(identity);
      const user = await replaceWith('profile', identity.id, request, (url) =>
        auth.updateProfile(identity, { photoUrl: url }),
      );
      return { user };
    });

    app.delete('/me/photo', async (request) => {
      const { identity } = requireAuth(request);
      return { user: await auth.updateProfile(identity, { photoUrl: null }) };
    });

    app.put('/stores/:storeId/logo', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId } = parseInput(storeParamsSchema, request.params);
      await stores.getOwnedStore(identity.id, storeId);
      const store = await replaceWith('store', identity.id, request, (url) =>
        stores.update(identity.id, storeId, { logoUrl: url }),
      );
      return { store };
    });

    app.delete('/stores/:storeId/logo', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId } = parseInput(storeParamsSchema, request.params);
      return {
        store: await stores.update(identity.id, storeId, { logoUrl: null }),
      };
    });

    app.put('/stores/:storeId/pieces/:pieceId/photo', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId, pieceId } = parseInput(
        pieceParamsSchema,
        request.params,
      );
      await pieces.get(identity.id, storeId, pieceId);
      const piece = await replaceWith('piece', identity.id, request, (url) =>
        pieces.update(identity.id, storeId, pieceId, { photoUrl: url }),
      );
      return { piece };
    });

    app.delete('/stores/:storeId/pieces/:pieceId/photo', async (request) => {
      const { identity } = requireAuth(request);
      const { storeId, pieceId } = parseInput(
        pieceParamsSchema,
        request.params,
      );
      return {
        piece: await pieces.update(identity.id, storeId, pieceId, {
          photoUrl: null,
        }),
      };
    });
  };
}
