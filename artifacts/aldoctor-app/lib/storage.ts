import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

function isWebStorageAvailable() {
  return Platform.OS === 'web' && typeof globalThis.localStorage !== 'undefined';
}

export async function getStoredValue(key: string): Promise<string | null> {
  if (isWebStorageAvailable()) {
    return globalThis.localStorage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

export async function setStoredValue(key: string, value: string): Promise<void> {
  if (isWebStorageAvailable()) {
    globalThis.localStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function deleteStoredValue(key: string): Promise<void> {
  if (isWebStorageAvailable()) {
    globalThis.localStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}