import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { CloudPlayer } from '@/platform/cloudApi';
import { CloudApiError, CloudUnavailableError, cloudApi } from '@/platform/cloudApi';

const describeError = (thrown: unknown): string => {
  if (thrown instanceof CloudUnavailableError) return 'Сервер недоступен — проверьте, что бэкенд запущен.';
  if (thrown instanceof CloudApiError) return thrown.message;
  return 'Неизвестная ошибка';
};

/** Аккаунт облака (не прогресс игры — это по-прежнему слоты `saveStorage`). */
export const useCloudStore = defineStore('cloud', () => {
  const player = ref<CloudPlayer | null>(null);
  const checking = ref(false);
  const checked = ref(false);
  const error = ref<string | null>(null);
  const loggedIn = computed(() => player.value !== null);

  /** Спрашивает бэкенд, есть ли активная сессия, но не чаще одного раза за жизнь стора. */
  const ensureChecked = async (): Promise<void> => {
    if (checked.value) return;
    checked.value = true;
    checking.value = true;
    try {
      player.value = await cloudApi.me();
    } catch {
      player.value = null;
    } finally {
      checking.value = false;
    }
  };

  const register = async (username: string, password: string, displayName: string): Promise<void> => {
    error.value = null;
    try {
      player.value = await cloudApi.register(username, password, displayName);
      checked.value = true;
    } catch (thrown) {
      error.value = describeError(thrown);
      throw thrown;
    }
  };

  const login = async (username: string, password: string): Promise<void> => {
    error.value = null;
    try {
      player.value = await cloudApi.login(username, password);
      checked.value = true;
    } catch (thrown) {
      error.value = describeError(thrown);
      throw thrown;
    }
  };

  const logout = async (): Promise<void> => {
    try {
      await cloudApi.logout();
    } catch {
      // Сеть недоступна или сессии уже нет — всё равно выходим локально.
    }
    player.value = null;
    checked.value = true;
  };

  return { player, loggedIn, checking, error, ensureChecked, register, login, logout };
});
