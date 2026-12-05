/**
 * Что это устройство знает о последней успешной синхронизации каждого слота с облаком —
 * ревизия облака и `savedAt` локального сохранения на тот момент. Хранится только локально
 * и никогда не синхронизируется сама — иначе `cloudSync.planSync` было бы нечем обнаруживать
 * ни изменения с другого устройства, ни новый локальный прогресс с момента последней отправки.
 */
export interface CloudSyncRecord {
  revision: number;
  localSavedAt: number;
}

const KEY = (slot: number): string => `stranger-walk:cloud-sync:${slot}`;

const isSyncRecord = (value: unknown): value is CloudSyncRecord =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Partial<CloudSyncRecord>).revision === 'number' &&
  typeof (value as Partial<CloudSyncRecord>).localSavedAt === 'number';

export const cloudSyncState = {
  get: (slot: number): CloudSyncRecord | null => {
    try {
      const raw = localStorage.getItem(KEY(slot));
      if (raw === null) return null;
      const parsed: unknown = JSON.parse(raw);
      return isSyncRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  },
  set: (slot: number, record: CloudSyncRecord): void => {
    try {
      localStorage.setItem(KEY(slot), JSON.stringify(record));
    } catch {
      // Хранилище недоступно — при следующей проверке просто не будет известной синхронизации.
    }
  },
  clear: (slot: number): void => {
    try {
      localStorage.removeItem(KEY(slot));
    } catch {
      // Нечего очищать.
    }
  },
};
