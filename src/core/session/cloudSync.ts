/**
 * Чистая логика выбора действия при синхронизации слота сохранения с облаком — без сети
 * и localStorage, чтобы разрешение конфликтов было легко проверить юнит-тестами. Реальные
 * HTTP-запросы и чтение локального слота делает платформенный слой, который доверяет
 * этому решению.
 */
export type SyncPlan = 'noop' | 'upload' | 'download' | 'conflict';

export interface LocalSlotState {
  /** `savedAt` текущего локального сохранения, или `null`, если слот пуст. */
  savedAt: number | null;
  /** `savedAt` локального сохранения на момент последней успешной синхронизации, или `null`,
   *  если это устройство никогда не синхронизировало слот. */
  syncedAt: number | null;
  /** Ревизия облака на тот же момент последней синхронизации, или `null`. */
  knownCloudRevision: number | null;
}

export interface CloudSlotState {
  /** Есть ли сохранение в облаке для этого слота. */
  exists: boolean;
  revision: number;
}

/**
 * - Ни локального, ни облачного сохранения — ничего делать не нужно.
 * - Есть только локальное — закачать его в облако.
 * - Есть только облачное — скачать на устройство.
 * - Есть оба, и облачная ревизия выросла с последней синхронизации — слот изменили
 *   с другого устройства; какую версию оставить, решает игрок.
 * - Есть оба, облако не менялось, а локальное сохранение с последней синхронизации
 *   тоже не изменилось — уже синхронизировано, делать ничего не нужно.
 * - Есть оба, облако не менялось, а локальное сохранение продвинулось дальше —
 *   можно спокойно отправить его в облако.
 */
export const planSync = (local: LocalSlotState, cloud: CloudSlotState): SyncPlan => {
  if (local.savedAt === null && !cloud.exists) return 'noop';
  if (local.savedAt !== null && !cloud.exists) return 'upload';
  if (local.savedAt === null && cloud.exists) return 'download';
  if (local.knownCloudRevision !== cloud.revision) return 'conflict';
  return local.savedAt === local.syncedAt ? 'noop' : 'upload';
};
