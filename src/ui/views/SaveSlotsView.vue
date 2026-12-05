<script setup lang="ts">
import type { Difficulty, SaveData } from '@core/session/save';
import { parseSave } from '@core/session/save';
import type { SyncPlan } from '@core/session/cloudSync';
import { planSync } from '@core/session/cloudSync';
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { gameContent } from '@content/index';
import PageLayout from '../components/PageLayout.vue';
import { localSaveStorage, SAVE_SLOT_COUNT } from '@/platform/saveStorage';
import type { CloudSave, CloudSaveSummary } from '@/platform/cloudApi';
import { CloudConflictError, CloudUnavailableError, cloudApi } from '@/platform/cloudApi';
import { cloudSyncState } from '@/platform/cloudSyncState';
import { useCloudStore } from '../stores/cloud';

interface SlotView {
  index: number;
  save: SaveData | null;
}

const difficultyLabels: Record<Difficulty, string> = { easy: 'Лёгкая', normal: 'Обычная', hard: 'Высокая' };

// Слоты независимы — у каждого своё сохранение, можно вести несколько прохождений параллельно.
const slots = ref<SlotView[]>(
  Array.from({ length: SAVE_SLOT_COUNT }, (_, index) => ({ index, save: localSaveStorage.load(index) })),
);
// Слот, для которого только что нажали «Удалить» — второе нажатие подтверждает стирание.
const confirmingClear = ref<number | null>(null);

// --- Экспорт/импорт сохранения файлом: резервная копия и перенос между браузерами без облака. ---
const fileInput = ref<HTMLInputElement | null>(null);
/** Слот, для которого открыт выбор файла — пока пользователь не выбрал файл или не отменил. */
const importTargetSlot = ref<number | null>(null);
/** Разобранный файл, ждущий подтверждения замены — только если в слоте уже что-то было. */
const pendingImport = ref<Map<number, SaveData>>(new Map());
const importError = ref<string | null>(null);

const exportSlot = (save: SaveData, index: number): void => {
  const blob = new Blob([JSON.stringify(save, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `stranger-walk-slot-${index + 1}.json`;
  link.click();
  URL.revokeObjectURL(url);
};

const startImport = (index: number): void => {
  importError.value = null;
  importTargetSlot.value = index;
  fileInput.value?.click();
};

const applyImport = (index: number, data: SaveData): void => {
  localSaveStorage.save(index, data);
  slots.value = slots.value.map((item) => (item.index === index ? { index, save: data } : item));
  pendingImport.value.delete(index);
  pendingImport.value = new Map(pendingImport.value);
};

const cancelImport = (index: number): void => {
  pendingImport.value.delete(index);
  pendingImport.value = new Map(pendingImport.value);
};

const onFileSelected = async (event: Event): Promise<void> => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  const index = importTargetSlot.value;
  // Сбрасываем сразу — иначе повторный выбор того же файла не даст события `change`.
  input.value = '';
  importTargetSlot.value = null;
  if (!file || index === null) return;
  importError.value = null;
  try {
    const parsed = parseSave(JSON.parse(await file.text()));
    if (!parsed) throw new Error('формат не подходит');
    const existing = slots.value.find((item) => item.index === index)?.save;
    if (existing) {
      pendingImport.value.set(index, parsed);
      pendingImport.value = new Map(pendingImport.value);
    } else {
      applyImport(index, parsed);
    }
  } catch {
    importError.value = 'Не удалось прочитать файл — это не сохранение Stranger Walk или файл повреждён.';
  }
};

const levelName = (save: SaveData): string => gameContent.levels[save.levelId]?.name ?? save.levelId;
const cardTotal = (save: SaveData): number => Object.values(save.cards.owned).reduce((sum, count) => sum + count, 0);
const savedAtLabel = (ms: number): string => (ms > 0 ? new Date(ms).toLocaleString() : '');

const clearSlot = (index: number): void => {
  if (confirmingClear.value !== index) {
    confirmingClear.value = index;
    return;
  }
  localSaveStorage.clear(index);
  cloudSyncState.clear(index);
  slots.value = slots.value.map((slot) => (slot.index === index ? { index, save: null } : slot));
  confirmingClear.value = null;
};

const playQuery = (index: number): Record<string, string> => ({ continue: '1', slot: String(index) });
const newGameQuery = (index: number): Record<string, string> => ({ slot: String(index) });

// --- Синхронизация с облаком: необязательный слой поверх локальных слотов (см. cloudSync.ts). ---
const cloud = useCloudStore();
const cloudSummaries = ref<Map<number, CloudSaveSummary>>(new Map());
const conflicts = ref<Map<number, CloudSave>>(new Map());
const busySlot = ref<number | null>(null);
const syncError = ref<string | null>(null);

onMounted(async () => {
  await cloud.ensureChecked();
  if (cloud.loggedIn) await refreshCloudSummaries();
});

const refreshCloudSummaries = async (): Promise<void> => {
  try {
    const list = await cloudApi.listSaves();
    cloudSummaries.value = new Map(list.map((item) => [item.slot, item]));
  } catch {
    // Недоступность облака не должна ломать экран — просто скрываем статус синхронизации.
  }
};

const planFor = (slot: SlotView): SyncPlan => {
  const summary = cloudSummaries.value.get(slot.index);
  const synced = cloudSyncState.get(slot.index);
  return planSync(
    { savedAt: slot.save?.savedAt ?? null, syncedAt: synced?.localSavedAt ?? null, knownCloudRevision: synced?.revision ?? null },
    { exists: summary !== undefined, revision: summary?.revision ?? 0 },
  );
};

const syncLabel: Record<SyncPlan, string> = {
  noop: '',
  upload: 'Отправить в облако',
  download: 'Загрузить из облака',
  conflict: 'Разрешить конфликт',
};

const describeSyncError = (thrown: unknown): string =>
  thrown instanceof CloudUnavailableError
    ? 'Сервер недоступен — попробуйте позже.'
    : thrown instanceof Error
      ? thrown.message
      : 'Не удалось синхронизировать';

const applyCloudSave = (slot: number, cloudSave: CloudSave): void => {
  const parsed = parseSave(cloudSave.data);
  if (!parsed) throw new Error('В облаке повреждённые данные сохранения');
  localSaveStorage.save(slot, parsed);
  cloudSyncState.set(slot, { revision: cloudSave.revision, localSavedAt: parsed.savedAt });
  slots.value = slots.value.map((item) => (item.index === slot ? { index: slot, save: parsed } : item));
  cloudSummaries.value.set(slot, { slot, revision: cloudSave.revision, updatedAt: cloudSave.updatedAt });
};

const syncSlot = async (slot: SlotView): Promise<void> => {
  const plan = planFor(slot);
  if (plan === 'noop') return;
  busySlot.value = slot.index;
  syncError.value = null;
  try {
    if (plan === 'upload' && slot.save) {
      const result = await cloudApi.putSave(slot.index, slot.save, cloudSyncState.get(slot.index)?.revision ?? null);
      cloudSyncState.set(slot.index, { revision: result.revision, localSavedAt: slot.save.savedAt });
      cloudSummaries.value.set(slot.index, { slot: slot.index, revision: result.revision, updatedAt: result.updatedAt });
    } else if (plan === 'download') {
      applyCloudSave(slot.index, await cloudApi.getSave(slot.index));
    } else {
      // Конфликт: достаём актуальную версию облака и показываем выбор игроку, не решаем за него.
      conflicts.value.set(slot.index, await cloudApi.getSave(slot.index));
    }
  } catch (thrown) {
    if (thrown instanceof CloudConflictError) conflicts.value.set(slot.index, thrown.cloud);
    else syncError.value = describeSyncError(thrown);
  } finally {
    busySlot.value = null;
  }
};

/** Сохранение из конфликтной версии облака — для показа такой же сводки, как у локального слота. */
const conflictCloudSave = (slot: number): SaveData | null => {
  const cloudSave = conflicts.value.get(slot);
  return cloudSave ? parseSave(cloudSave.data) : null;
};

const resolveConflict = async (slot: number, choice: 'local' | 'cloud'): Promise<void> => {
  const cloudSave = conflicts.value.get(slot);
  const slotView = slots.value.find((item) => item.index === slot);
  if (!cloudSave) return;
  busySlot.value = slot;
  syncError.value = null;
  try {
    if (choice === 'cloud') {
      applyCloudSave(slot, cloudSave);
    } else if (slotView?.save) {
      const result = await cloudApi.putSave(slot, slotView.save, cloudSave.revision);
      cloudSyncState.set(slot, { revision: result.revision, localSavedAt: slotView.save.savedAt });
      cloudSummaries.value.set(slot, { slot, revision: result.revision, updatedAt: result.updatedAt });
    }
    conflicts.value.delete(slot);
  } catch (thrown) {
    if (thrown instanceof CloudConflictError) conflicts.value.set(slot, thrown.cloud);
    else syncError.value = describeSyncError(thrown);
  } finally {
    busySlot.value = null;
  }
};
</script>

<template>
  <PageLayout title="Сохранения">
    <section v-for="slot in slots" :key="slot.index" class="pixel-panel slot">
      <template v-if="slot.save">
        <div class="slot__info">
          <h2 class="slot__title">
            Слот {{ slot.index + 1 }}
            <span v-if="slot.save.newGamePlus > 0" class="slot__cycle">New Game+{{ slot.save.newGamePlus }}</span>
            <span v-if="slot.save.difficulty !== 'normal'" class="slot__cycle">{{ difficultyLabels[slot.save.difficulty] }}</span>
          </h2>
          <p class="slot__detail">{{ levelName(slot.save) }} · карт {{ cardTotal(slot.save) }}</p>
          <p class="slot__detail slot__detail--muted">{{ savedAtLabel(slot.save.savedAt) }}</p>
        </div>
        <div class="slot__actions">
          <RouterLink class="pixel-button" :to="{ path: '/play', query: playQuery(slot.index) }">Продолжить</RouterLink>
          <button type="button" class="pixel-button pixel-button--ghost" @click="exportSlot(slot.save, slot.index)">Скачать</button>
          <button type="button" class="pixel-button pixel-button--ghost" @click="startImport(slot.index)">Загрузить файлом</button>
          <button
            type="button"
            class="pixel-button"
            :class="confirmingClear === slot.index ? 'pixel-button--danger' : 'pixel-button--ghost'"
            @click="clearSlot(slot.index)"
          >
            {{ confirmingClear === slot.index ? 'Точно стереть?' : 'Удалить' }}
          </button>
        </div>
      </template>
      <template v-else>
        <div class="slot__info">
          <h2 class="slot__title">Слот {{ slot.index + 1 }}</h2>
          <p class="slot__detail slot__detail--muted">Пусто</p>
        </div>
        <div class="slot__actions">
          <RouterLink class="pixel-button" :to="{ path: '/new-game', query: newGameQuery(slot.index) }">Начать игру</RouterLink>
          <button type="button" class="pixel-button pixel-button--ghost" @click="startImport(slot.index)">Загрузить файлом</button>
        </div>
      </template>

      <div v-if="pendingImport.has(slot.index)" class="slot__cloud">
        <p class="slot__detail slot__detail--conflict">Заменить сохранение этого слота данными из файла?</p>
        <div class="slot__conflict">
          <div class="slot__conflict-side">
            <p class="slot__detail slot__detail--muted">Сейчас в слоте</p>
            <p class="slot__detail">{{ levelName(slot.save!) }} · карт {{ cardTotal(slot.save!) }}</p>
            <p class="slot__detail slot__detail--muted">{{ savedAtLabel(slot.save!.savedAt) }}</p>
          </div>
          <div class="slot__conflict-side">
            <p class="slot__detail slot__detail--muted">Из файла</p>
            <p class="slot__detail">
              {{ levelName(pendingImport.get(slot.index)!) }} · карт {{ cardTotal(pendingImport.get(slot.index)!) }}
            </p>
            <p class="slot__detail slot__detail--muted">{{ savedAtLabel(pendingImport.get(slot.index)!.savedAt) }}</p>
          </div>
        </div>
        <div class="slot__actions">
          <button type="button" class="pixel-button" @click="applyImport(slot.index, pendingImport.get(slot.index)!)">Заменить</button>
          <button type="button" class="pixel-button pixel-button--ghost" @click="cancelImport(slot.index)">Отмена</button>
        </div>
      </div>

      <div v-if="cloud.loggedIn" class="slot__cloud">
        <template v-if="conflicts.has(slot.index)">
          <p class="slot__detail slot__detail--conflict">Конфликт: сохранение изменили с другого устройства. Какую версию оставить?</p>
          <div class="slot__conflict">
            <div class="slot__conflict-side">
              <p class="slot__detail slot__detail--muted">На этом устройстве</p>
              <p v-if="slot.save" class="slot__detail">{{ levelName(slot.save) }} · карт {{ cardTotal(slot.save) }}</p>
              <p class="slot__detail slot__detail--muted">{{ slot.save ? savedAtLabel(slot.save.savedAt) : 'Пусто' }}</p>
            </div>
            <div class="slot__conflict-side">
              <p class="slot__detail slot__detail--muted">В облаке</p>
              <template v-if="conflictCloudSave(slot.index)">
                <p class="slot__detail">
                  {{ levelName(conflictCloudSave(slot.index)!) }} · карт {{ cardTotal(conflictCloudSave(slot.index)!) }}
                </p>
                <p class="slot__detail slot__detail--muted">{{ savedAtLabel(conflictCloudSave(slot.index)!.savedAt) }}</p>
              </template>
              <p v-else class="slot__detail slot__detail--conflict">Повреждённые данные</p>
            </div>
          </div>
          <div class="slot__actions">
            <button type="button" class="pixel-button" :disabled="busySlot === slot.index" @click="resolveConflict(slot.index, 'local')">
              Оставить локальное
            </button>
            <button
              type="button"
              class="pixel-button pixel-button--ghost"
              :disabled="busySlot === slot.index"
              @click="resolveConflict(slot.index, 'cloud')"
            >
              Загрузить из облака
            </button>
          </div>
        </template>
        <template v-else-if="syncLabel[planFor(slot)]">
          <button type="button" class="pixel-button pixel-button--ghost slot__sync" :disabled="busySlot === slot.index" @click="syncSlot(slot)">
            ☁ {{ busySlot === slot.index ? 'Синхронизируем…' : syncLabel[planFor(slot)] }}
          </button>
        </template>
        <p v-else class="slot__detail slot__detail--muted">☁ Синхронизировано</p>
      </div>
    </section>

    <p v-if="syncError" class="slot__error">{{ syncError }}</p>
    <p v-if="importError" class="slot__error">{{ importError }}</p>
    <input ref="fileInput" type="file" accept="application/json" class="import-input" @change="onFileSelected" />
  </PageLayout>
</template>

<style scoped>
.slot {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: center;
  justify-content: space-between;
}

.slot__info {
  display: grid;
  gap: 4px;
  min-width: 200px;
}

.slot__title {
  display: flex;
  gap: 10px;
  align-items: baseline;
  font-size: 12px;
  color: var(--gold);
}

.slot__cycle {
  font-size: 8px;
  color: var(--blue);
}

.slot__detail {
  font-size: 9px;
}

.slot__detail--muted {
  color: var(--muted);
}

.slot__detail--conflict {
  color: var(--red);
}

.slot__actions {
  display: flex;
  gap: 10px;
}

.slot__cloud {
  display: grid;
  flex-basis: 100%;
  gap: 8px;
  padding-top: 12px;
  margin-top: 4px;
  border-top: var(--px) solid var(--edge);
}

.slot__sync {
  justify-self: start;
}

.slot__conflict {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.slot__conflict-side {
  display: grid;
  gap: 2px;
}

.slot__error {
  font-size: 9px;
  color: var(--red);
}

.import-input {
  display: none;
}
</style>
