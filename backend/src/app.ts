import cors from '@fastify/cors';
import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';

import type { PrismaClient } from './lib/prisma.js';
import type { AuthProvider } from './modules/auth/auth-provider.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { resetPasswordPageRoutes } from './modules/auth/reset-password-page.js';
import { createAuthService } from './modules/auth/auth.service.js';
import type { TokenVerifier } from './modules/auth/token-verifier.js';
import { healthRoutes } from './modules/health/health.routes.js';
import {
  createPrismaUsersRepository,
  type UsersRepository,
} from './modules/users/users.repository.js';
import { usersRoutes } from './modules/users/users.routes.js';
import {
  createPrismaStoresRepository,
  type StoresRepository,
} from './modules/stores/stores.repository.js';
import { storesRoutes } from './modules/stores/stores.routes.js';
import { createStoresService } from './modules/stores/stores.service.js';
import {
  createPrismaBrandsRepository,
  type BrandsRepository,
} from './modules/brands/brands.repository.js';
import { brandsRoutes } from './modules/brands/brands.routes.js';
import { createBrandsService } from './modules/brands/brands.service.js';
import {
  createPrismaCategoriesRepository,
  type CategoriesRepository,
} from './modules/categories/categories.repository.js';
import { categoriesRoutes } from './modules/categories/categories.routes.js';
import { createCategoriesService } from './modules/categories/categories.service.js';
import {
  createPrismaPiecesRepository,
  type PiecesRepository,
} from './modules/pieces/pieces.repository.js';
import { piecesRoutes } from './modules/pieces/pieces.routes.js';
import { createPiecesService } from './modules/pieces/pieces.service.js';
import { alertsRoutes } from './modules/alerts/alerts.routes.js';
import {
  createIndicatorsService,
  indicatorsRoutes,
} from './modules/indicators/indicators.routes.js';
import { createAlertsService } from './modules/alerts/alerts.service.js';
import {
  createPrismaPreferencesRepository,
  type PreferencesRepository,
} from './modules/alerts/preferences.repository.js';
import type { ImageStorage } from './modules/images/image-storage.js';
import {
  imagesRoutes,
  rejectManagedImageUrls,
} from './modules/images/images.routes.js';
import { createImagesService } from './modules/images/images.service.js';
import { pricingRoutes } from './modules/pricing/pricing.routes.js';
import { registerAuthentication } from './plugins/authenticate.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerRateLimit } from './plugins/rate-limit.js';

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
  }
}

export type BuildAppOptions = {
  prisma: PrismaClient;
  auth: {
    provider: AuthProvider;
    verifier: TokenVerifier;
  };
  /** Substitui repositórios (usado nos testes). Por padrão, usa o Prisma. */
  repositories?: {
    users?: UsersRepository;
    stores?: StoresRepository;
    categories?: CategoriesRepository;
    brands?: BrandsRepository;
    pieces?: PiecesRepository;
    preferences?: PreferencesRepository;
  };
  /**
   * Onde guardar fotos de perfil, logos e fotos das peças (Supabase Storage em
   * produção). Sem ele, as rotas de envio de imagem não são registradas.
   */
  imageStorage?: ImageStorage;
  /** Data de hoje (YYYY-MM-DD) para os alertas. Por padrão, o dia em São Paulo. */
  today?: () => string;
  corsOrigins?: string[];
  logger?: FastifyServerOptions['logger'];
  /**
   * Atrás de um proxy (Vercel, Render, Nginx), use `true` para o limite de
   * requisições contar pelo IP real do cliente (cabeçalho X-Forwarded-For).
   */
  trustProxy?: FastifyServerOptions['trustProxy'];
  /**
   * Limite de requisições por IP. Por padrão, 300 por minuto em toda a API,
   * com limites menores nas rotas de login e cadastro. `false` desliga (testes).
   */
  rateLimit?: false | { maxPerMinute: number };
};

/**
 * Monta a aplicação sem abrir porta, para ser usada pelo servidor e pelos testes.
 * Dependências externas (banco, provedor de autenticação) são injetadas.
 */
export async function buildApp(
  options: BuildAppOptions,
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: options.trustProxy ?? false,
  });

  app.decorate('prisma', options.prisma);
  registerErrorHandler(app);
  registerAuthentication(app, options.auth.verifier);

  await app.register(cors, {
    origin: options.corsOrigins?.length ? options.corsOrigins : false,
    // O padrão do @fastify/cors libera só GET, HEAD e POST: sem isto, o app
    // no navegador não consegue editar, mudar status nem excluir.
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
  });

  if (options.rateLimit !== false) {
    await registerRateLimit(app, options.rateLimit?.maxPerMinute ?? 300);
  }

  const repositories = options.repositories ?? {};
  const images = options.imageStorage
    ? createImagesService({ storage: options.imageStorage, logger: app.log })
    : undefined;
  const users =
    repositories.users ?? createPrismaUsersRepository(options.prisma);
  const categoriesService = createCategoriesService(
    repositories.categories ?? createPrismaCategoriesRepository(options.prisma),
  );
  const brandsService = createBrandsService(
    repositories.brands ?? createPrismaBrandsRepository(options.prisma),
    {
      // piecesService é criado abaixo; o gancho só roda depois da montagem.
      onTierChanged: (brand) => piecesService.recalculateBrand(brand),
    },
  );
  const authService = createAuthService({
    provider: options.auth.provider,
    users,
    logger: app.log,
    onProfileCreated: (userId) => categoriesService.createDefaults(userId),
    ...(images ? { images } : {}),
  });

  const piecesRepository =
    repositories.pieces ?? createPrismaPiecesRepository(options.prisma);
  const storesService = createStoresService(
    repositories.stores ?? createPrismaStoresRepository(options.prisma),
    images
      ? {
          images,
          listPiecePhotos: async (storeId) =>
            (await piecesRepository.listByStore(storeId)).map(
              (piece) => piece.photoUrl,
            ),
        }
      : {},
  );
  const piecesService = createPiecesService({
    pieces: piecesRepository,
    stores: storesService,
    categories: categoriesService,
    brands: brandsService,
    ...(images ? { images } : {}),
  });

  const alertsService = createAlertsService({
    preferences:
      repositories.preferences ??
      createPrismaPreferencesRepository(options.prisma),
    pieces: piecesRepository,
    stores: storesService,
    categories: categoriesService,
    ...(options.today ? { today: options.today } : {}),
  });

  if (images) rejectManagedImageUrls(app, images);

  await app.register(healthRoutes);
  await app.register(authRoutes(authService));
  await app.register(resetPasswordPageRoutes);
  await app.register(usersRoutes(authService));
  await app.register(storesRoutes(storesService, authService));
  await app.register(categoriesRoutes(categoriesService, authService));
  await app.register(brandsRoutes(brandsService, authService));
  await app.register(piecesRoutes(piecesService));
  if (images) {
    await app.register(
      imagesRoutes({
        images,
        auth: authService,
        stores: storesService,
        pieces: piecesService,
      }),
    );
  }
  await app.register(pricingRoutes(piecesService));
  await app.register(alertsRoutes(alertsService));
  await app.register(
    indicatorsRoutes(
      createIndicatorsService({
        pieces: piecesRepository,
        stores: storesService,
        categories: categoriesService,
      }),
    ),
  );

  return app;
}
