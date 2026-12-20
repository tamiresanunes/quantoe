import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { useStores } from '@/features/stores/store-context';
import { storeService } from '@/services';
import type {
  InventoryIndicators,
  StoreAlerts,
} from '@/services/contracts/store-service';

type Insights = {
  storeId: string;
  alerts: StoreAlerts | null;
  indicators: InventoryIndicators | null;
  error: string | null;
};

/**
 * Alertas e indicadores da loja ativa, calculados pelo serviço (API ou dados
 * simulados). Recarrega ao abrir a tela e sempre que as peças mudam.
 */
export function useStoreInsights(load: {
  alerts?: boolean;
  indicators?: boolean;
}) {
  const { user } = useAuth();
  const { activeStore, activePieces } = useStores();
  const [insights, setInsights] = useState<Insights | null>(null);
  const ownerId = user?.id;
  const storeId = activeStore?.id;
  const withAlerts = !!load.alerts;
  const withIndicators = !!load.indicators;

  useFocusEffect(
    useCallback(() => {
      if (!ownerId || !storeId) return;
      let active = true;
      Promise.all([
        withAlerts ? storeService.getAlerts(ownerId, storeId) : null,
        withIndicators ? storeService.getIndicators(ownerId, storeId) : null,
      ])
        .then(([alerts, indicators]) => {
          if (active) setInsights({ storeId, alerts, indicators, error: null });
        })
        .catch((cause: unknown) => {
          if (active)
            setInsights((current) => ({
              storeId,
              // Mantém os últimos dados desta loja, se houver.
              alerts: current?.storeId === storeId ? current.alerts : null,
              indicators:
                current?.storeId === storeId ? current.indicators : null,
              error:
                cause instanceof Error
                  ? cause.message
                  : 'Não foi possível carregar os dados do estoque.',
            }));
        });
      return () => {
        active = false;
      };
      // activePieces não é lido aqui: está nas dependências para recalcular
      // depois de cadastrar, editar ou movimentar peças.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ownerId, storeId, withAlerts, withIndicators, activePieces]),
  );

  const current = insights?.storeId === storeId ? insights : null;
  return {
    alerts: current?.alerts ?? null,
    indicators: current?.indicators ?? null,
    error: current?.error ?? null,
    loading: !!storeId && !current,
  };
}
