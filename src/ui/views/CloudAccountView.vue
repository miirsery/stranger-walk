<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { SyncPlan } from '@core/session/cloudSync';
import { planSync } from '@core/session/cloudSync';
import type { CloudSettings } from '@/platform/cloudApi';
import { CloudApiError, CloudSettingsConflictError, CloudUnavailableError, cloudApi } from '@/platform/cloudApi';
import { settingsSyncState } from '@/platform/settingsSyncState';
import PageLayout from '../components/PageLayout.vue';
import { parseSyncedSettings, useSettingsStore } from '../stores/settings';
import type { SyncedSettings } from '../stores/settings';
import { useCloudStore } from '../stores/cloud';

const cloud = useCloudStore();
onMounted(() => void cloud.ensureChecked());

// --- Синхронизация настроек: управление, контрастность, скорость текста (см. settings.ts). ---
const settings = useSettingsStore();
const cloudSettingsSummary = ref<{ revision: number; updatedAt: number } | null>(null);
const settingsConflict = ref<CloudSettings | null>(null);
const settingsBusy = ref(false);
const settingsError = ref<string | null>(null);

const refreshCloudSettings = async (): Promise<void> => {
  try {
    const result = await cloudApi.getSettings();
    cloudSettingsSummary.value = { revision: result.revision, updatedAt: result.updatedAt };
  } catch (thrown) {
    // 404 — ещё ни разу не синхронизировали: в облаке точно пусто. Любая другая ошибка —
    // облако сейчас просто недоступно, прежний известный статус синхронизации не трогаем.
    if (thrown instanceof CloudApiError && thrown.status === 404) cloudSettingsSummary.value = null;
  }
};

watch(
  () => cloud.loggedIn,
  (loggedIn) => {
    if (loggedIn) void refreshCloudSettings();
  },
  { immediate: true },
);

const plan = computed<SyncPlan>(() => {
  const synced = settingsSyncState.get();
  return planSync(
    { savedAt: settings.settingsUpdatedAt, syncedAt: synced?.localUpdatedAt ?? null, knownCloudRevision: synced?.revision ?? null },
    { exists: cloudSettingsSummary.value !== null, revision: cloudSettingsSummary.value?.revision ?? 0 },
  );
});

const planLabel: Record<SyncPlan, string> = {
  noop: '',
  upload: 'Отправить в облако',
  download: 'Загрузить из облака',
  conflict: 'Разрешить конфликт',
};

const describeSettingsError = (thrown: unknown): string =>
  thrown instanceof CloudUnavailableError
    ? 'Сервер недоступен — попробуйте позже.'
    : thrown instanceof Error
      ? thrown.message
      : 'Не удалось синхронизировать';

const syncedData = (): SyncedSettings => ({
  keyBindings: settings.keyBindings,
  padActionButton: settings.padActionButton,
  textSpeed: settings.textSpeed,
  highContrast: settings.highContrast,
});

const applyCloudSettings = (cloudSettings: CloudSettings): void => {
  const parsed = parseSyncedSettings(cloudSettings.data);
  if (!parsed) {
    settingsError.value = 'В облаке повреждённые данные настроек';
    return;
  }
  settings.applySyncedSettings(parsed, cloudSettings.updatedAt);
  settingsSyncState.set({ revision: cloudSettings.revision, localUpdatedAt: cloudSettings.updatedAt });
  cloudSettingsSummary.value = { revision: cloudSettings.revision, updatedAt: cloudSettings.updatedAt };
  settingsConflict.value = null;
};

const syncSettings = async (): Promise<void> => {
  const currentPlan = plan.value;
  if (currentPlan === 'noop') return;
  settingsBusy.value = true;
  settingsError.value = null;
  try {
    if (currentPlan === 'upload') {
      const result = await cloudApi.putSettings(syncedData(), settingsSyncState.get()?.revision ?? null);
      settingsSyncState.set({ revision: result.revision, localUpdatedAt: settings.settingsUpdatedAt ?? result.updatedAt });
      cloudSettingsSummary.value = { revision: result.revision, updatedAt: result.updatedAt };
    } else if (currentPlan === 'download') {
      applyCloudSettings(await cloudApi.getSettings());
    } else {
      // Конфликт: достаём актуальную версию облака и показываем выбор игроку, не решаем за него.
      settingsConflict.value = await cloudApi.getSettings();
    }
  } catch (thrown) {
    if (thrown instanceof CloudSettingsConflictError) settingsConflict.value = thrown.cloud;
    else settingsError.value = describeSettingsError(thrown);
  } finally {
    settingsBusy.value = false;
  }
};

const resolveSettingsConflict = async (choice: 'local' | 'cloud'): Promise<void> => {
  if (!settingsConflict.value) return;
  settingsBusy.value = true;
  settingsError.value = null;
  try {
    if (choice === 'cloud') {
      applyCloudSettings(settingsConflict.value);
    } else {
      const result = await cloudApi.putSettings(syncedData(), settingsConflict.value.revision);
      settingsSyncState.set({ revision: result.revision, localUpdatedAt: settings.settingsUpdatedAt ?? result.updatedAt });
      cloudSettingsSummary.value = { revision: result.revision, updatedAt: result.updatedAt };
      settingsConflict.value = null;
    }
  } catch (thrown) {
    if (thrown instanceof CloudSettingsConflictError) settingsConflict.value = thrown.cloud;
    else settingsError.value = describeSettingsError(thrown);
  } finally {
    settingsBusy.value = false;
  }
};

const mode = ref<'login' | 'register'>('login');
const username = ref('');
const password = ref('');
const displayName = ref('');
const submitting = ref(false);

const resetForm = (): void => {
  username.value = '';
  password.value = '';
  displayName.value = '';
};

const submit = async (): Promise<void> => {
  submitting.value = true;
  try {
    if (mode.value === 'login') await cloud.login(username.value, password.value);
    else await cloud.register(username.value, password.value, displayName.value);
    resetForm();
  } catch {
    // Сообщение уже в cloud.error — форма просто остаётся заполненной для повторной попытки.
  } finally {
    submitting.value = false;
  }
};

const logout = async (): Promise<void> => {
  submitting.value = true;
  try {
    await cloud.logout();
  } finally {
    submitting.value = false;
  }
};
</script>

<template>
  <PageLayout title="Облако">
    <section v-if="cloud.checking" class="pixel-panel account">
      <p>Проверяем сессию…</p>
    </section>

    <section v-else-if="cloud.loggedIn && cloud.player" class="pixel-panel account">
      <p class="account__status">
        Вы вошли как <strong>{{ cloud.player.displayName }}</strong> <span class="account__muted">(@{{ cloud.player.username }})</span>
      </p>
      <p class="account__note">
        Синхронизация сохранений — на экране «Сохранения»: там можно отправить слот в облако или загрузить из него.
      </p>

      <div class="account__sync">
        <h2 class="account__sync-title">Настройки</h2>
        <p class="account__note">
          Управление, контрастность и скорость текста — не громкость и не тач-управление, они зависят от устройства
          и остаются только в этом браузере.
        </p>

        <template v-if="settingsConflict">
          <p class="account__sync-conflict">Настройки изменили с другого устройства — какие оставить?</p>
          <p class="account__muted">
            На этом устройстве: {{ settings.settingsUpdatedAt ? new Date(settings.settingsUpdatedAt).toLocaleString() : 'не менялись' }}
          </p>
          <p class="account__muted">В облаке: {{ new Date(settingsConflict.updatedAt).toLocaleString() }}</p>
          <div class="account__sync-actions">
            <button type="button" class="pixel-button" :disabled="settingsBusy" @click="resolveSettingsConflict('local')">
              Оставить локальные
            </button>
            <button type="button" class="pixel-button pixel-button--ghost" :disabled="settingsBusy" @click="resolveSettingsConflict('cloud')">
              Загрузить из облака
            </button>
          </div>
        </template>
        <button v-else-if="planLabel[plan]" type="button" class="pixel-button pixel-button--ghost" :disabled="settingsBusy" @click="syncSettings">
          ☁ {{ settingsBusy ? 'Синхронизируем…' : planLabel[plan] }}
        </button>
        <p v-else class="account__muted">☁ Синхронизировано</p>

        <p v-if="settingsError" class="account__error">{{ settingsError }}</p>
      </div>

      <button type="button" class="pixel-button pixel-button--ghost" :disabled="submitting" @click="logout">Выйти</button>
    </section>

    <section v-else class="pixel-panel account">
      <div class="account__tabs" role="tablist">
        <button
          type="button"
          class="pixel-button"
          :class="{ 'pixel-button--ghost': mode !== 'login' }"
          :aria-pressed="mode === 'login'"
          @click="mode = 'login'"
        >
          Войти
        </button>
        <button
          type="button"
          class="pixel-button"
          :class="{ 'pixel-button--ghost': mode !== 'register' }"
          :aria-pressed="mode === 'register'"
          @click="mode = 'register'"
        >
          Зарегистрироваться
        </button>
      </div>

      <form class="account__form" @submit.prevent="submit">
        <label class="account__row">
          <span>Имя для входа</span>
          <input v-model="username" class="account__input" type="text" autocomplete="username" required />
        </label>
        <label v-if="mode === 'register'" class="account__row">
          <span>Отображаемое имя</span>
          <input v-model="displayName" class="account__input" type="text" required />
        </label>
        <label class="account__row">
          <span>Пароль</span>
          <input
            v-model="password"
            class="account__input"
            type="password"
            :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
            required
          />
        </label>
        <button type="submit" class="pixel-button account__submit" :disabled="submitting">
          {{ mode === 'login' ? 'Войти' : 'Зарегистрироваться' }}
        </button>
      </form>

      <p v-if="cloud.error" class="account__error">{{ cloud.error }}</p>
      <p class="account__note">
        Облако — необязательная надстройка. Без него игра работает как раньше, прогресс хранится в этом браузере.
      </p>
    </section>
  </PageLayout>
</template>

<style scoped>
.account {
  display: grid;
  gap: 16px;
}

.account__status {
  font-size: 10px;
}

.account__muted {
  color: var(--muted);
}

.account__tabs {
  display: flex;
  gap: 10px;
}

.account__form {
  display: grid;
  gap: 12px;
}

.account__row {
  display: grid;
  gap: 6px;
  font-size: 9px;
}

.account__input {
  padding: 10px;
  font: inherit;
  color: var(--text);
  background: var(--night);
  border: var(--px) solid var(--edge);
}

.account__submit {
  justify-self: start;
  margin-top: 4px;
}

.account__error {
  font-size: 9px;
  color: var(--red);
}

.account__note {
  font-size: 9px;
  color: var(--muted);
}

.account__sync {
  display: grid;
  gap: 8px;
  padding-top: 12px;
  margin-top: 4px;
  border-top: var(--px) solid var(--edge);
}

.account__sync-title {
  font-size: 11px;
  color: var(--gold);
}

.account__sync-conflict {
  font-size: 9px;
  color: var(--red);
}

.account__sync-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
</style>
