import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Guarda só o refresh token: o access token fica em memória e é renovado ao
 * abrir o app. No celular, o refresh token vai para o Keychain/Keystore
 * (expo-secure-store); no navegador, que não tem esse cofre, para o
 * AsyncStorage (localStorage).
 */
const REFRESH_TOKEN_KEY = 'quantoe.refreshToken';

const useSecureStore = Platform.OS !== 'web';

export const tokenStorage = {
  async getRefreshToken(): Promise<string | null> {
    return useSecureStore
      ? SecureStore.getItemAsync(REFRESH_TOKEN_KEY)
      : AsyncStorage.getItem(REFRESH_TOKEN_KEY);
  },

  async setRefreshToken(token: string): Promise<void> {
    if (useSecureStore) {
      await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
    } else {
      await AsyncStorage.setItem(REFRESH_TOKEN_KEY, token);
    }
  },

  async clear(): Promise<void> {
    if (useSecureStore) {
      await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
    } else {
      await AsyncStorage.removeItem(REFRESH_TOKEN_KEY);
    }
  },
};
