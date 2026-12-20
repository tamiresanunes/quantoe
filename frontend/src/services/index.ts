import { appConfig } from '@/config/env';
import { apiAuthService } from '@/services/api/api-auth-service';
import {
  apiBrandService,
  apiCategoryService,
} from '@/services/api/api-catalog-service';
import { apiStoreService } from '@/services/api/api-store-service';
import type { AuthService } from '@/services/contracts/auth-service';
import type {
  BrandService,
  CategoryService,
} from '@/services/contracts/catalog-service';
import type { StoreService } from '@/services/contracts/store-service';
import { mockAuthService } from '@/services/mock/mock-auth-service';
import { mockBrandService } from '@/services/mock/mock-brand-service';
import { mockCategoryService } from '@/services/mock/mock-category-service';
import { mockStoreService } from '@/services/mock/mock-store-service';

const dataSources = ['mock', 'api'] as const;

if (!(dataSources as readonly string[]).includes(appConfig.dataSource)) {
  throw new Error(
    `EXPO_PUBLIC_DATA_SOURCE inválido: "${appConfig.dataSource}". Use "mock" ou "api".`,
  );
}

export const usesApi = appConfig.dataSource === 'api';

/**
 * Com EXPO_PUBLIC_DATA_SOURCE=api, autenticação, perfil, lojas, catálogos,
 * peças, precificação e preferências de estoque usam a API.
 */
export const authService: AuthService = usesApi
  ? apiAuthService
  : mockAuthService;
export const storeService: StoreService = usesApi
  ? apiStoreService
  : mockStoreService;
export const categoryService: CategoryService = usesApi
  ? apiCategoryService
  : mockCategoryService;
export const brandService: BrandService = usesApi
  ? apiBrandService
  : mockBrandService;
