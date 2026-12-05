import type { SaveStorage } from './saveStorage';

/**
 * Хранилище-пустышка для «Вызова дня»: сессия там одноразовая и не должна трогать
 * настоящие слоты сохранения игрока, поэтому `save`/`clear` ничего не делают.
 */
export const noopSaveStorage: SaveStorage = {
  load: () => null,
  save: () => {},
  clear: () => {},
  exists: () => false,
};
