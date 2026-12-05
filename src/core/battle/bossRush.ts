/** Таблица рекордов «Испытания боссов» — переиспользует бэкенд рекордов мини-игр под отдельным id. */
export const BOSS_RUSH_LEADERBOARD_ID = 'boss_rush';

/** Запас времени на один забег — больше, чем может занять любая реальная попытка. */
export const BOSS_RUSH_TIME_BUDGET_MS = 24 * 60 * 60 * 1000;

/**
 * Счёт «Испытания боссов» — как и у мини-игр, «чем меньше, тем лучше» (см. `minigameScore`),
 * чтобы переиспользовать тот же бэкенд без изменений: больше побеждённых боссов всегда лучше
 * меньшего числа независимо от времени, а при равном числе побед быстрее — лучше.
 */
export const bossRushScore = (defeated: number, total: number, elapsedMs: number): number =>
  (total - defeated) * BOSS_RUSH_TIME_BUDGET_MS + Math.round(elapsedMs);

/** Разбирает счёт обратно на число побеждённых боссов и время — для показа в таблице рекордов. */
export const decodeBossRushScore = (score: number, total: number): { defeated: number; elapsedMs: number } => ({
  defeated: total - Math.floor(score / BOSS_RUSH_TIME_BUDGET_MS),
  elapsedMs: score % BOSS_RUSH_TIME_BUDGET_MS,
});
