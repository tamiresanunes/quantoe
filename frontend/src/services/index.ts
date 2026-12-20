import { appConfig } from '@/config/env';
import { apiAuthService } from '@/services/api/api-auth-service';
import type { AuthService } from '@/services/contracts/auth-service';
import type { StoreService } from '@/services/contracts/store-service';
import { mockAuthService } from '@/services/mock/mock-auth-service';
import { mockStoreService } from '@/services/mock/mock-store-service';

const dataSources = ['mock', 'api'] as const;

if (!(dataSources as readonly string[]).includes(appConfig.dataSource)) {
  throw new Error(
    `EXPO_PUBLIC_DATA_SOURCE inválido: "${appConfig.dataSource}". Use "mock" ou "api".`,
  );
}

export const usesApi = appConfig.dataSource === 'api';

/**
 * Com EXPO_PUBLIC_DATA_SOURCE=api, a autenticação e o perfil usam a API (#25).
 * Lojas, catálogos, peças, alertas e indicadores ainda vêm dos mocks até as
 * issues #26 a #29.
 */
export const authService: AuthService = usesApi
  ? apiAuthService
  : mockAuthService;
export const storeService: StoreService = mockStoreService;
