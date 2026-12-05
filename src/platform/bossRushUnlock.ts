import type { GameContent } from '@core/content/types';
import { SAVE_SLOT_COUNT, localSaveStorage } from './saveStorage';

/**
 * «Испытание боссов» доступно после финала — проверяем это по сохранениям, а не по отдельному
 * флагу: финал смотрит любой слот, где побеждён босс с `finale` (сейчас — только финальный).
 */
export const bossRushUnlocked = (content: GameContent): boolean => {
  const finalBossIds = Object.values(content.bosses)
    .filter((boss) => boss.finale)
    .map((boss) => boss.id);
  if (finalBossIds.length === 0) return false;
  for (let slot = 0; slot < SAVE_SLOT_COUNT; slot++) {
    const save = localSaveStorage.load(slot);
    if (save && finalBossIds.some((id) => save.defeatedBosses.includes(id))) return true;
  }
  return false;
};
