/**
 * Что это устройство знает о последней успешной синхронизации настроек с облаком — та же
 * идея, что у `cloudSyncState.ts` для слотов сохранения, но слот один на игрока. Хранится
 * только локально и никогда не синхронизируется сама — см. `cloudSyncState.ts`.
 */
export interface SettingsSyncRecord {
  revision: number;
  /** `settingsUpdatedAt` стора настроек на момент этой синхронизации. */
  localUpdatedAt: number;
}

const KEY = 'stranger-walk:cloud-sync:settings';

const isSyncRecord = (value: unknown): value is SettingsSyncRecord =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Partial<SettingsSyncRecord>).revision === 'number' &&
  typeof (value as Partial<SettingsSyncRecord>).localUpdatedAt === 'number';

export const settingsSyncState = {
  get: (): SettingsSyncRecord | null => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw === null) return null;
      const parsed: unknown = JSON.parse(raw);
      return isSyncRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  },
  set: (record: SettingsSyncRecord): void => {
    try {
      localStorage.setItem(KEY, JSON.stringify(record));
    } catch {
      // Хранилище недоступно — при следующей проверке просто не будет известной синхронизации.
    }
  },
};
