import { describe, expect, it } from 'vitest';
import { dailyKey, dailyLeaderboardId, dailyMinigameId, dailySeed } from './dailyChallenge';

const MINIGAME_IDS = ['harvest', 'cargo_sort', 'submarine_fishing', 'meadow_rhythm', 'forest_puzzle', 'cave_memory'];

describe('dailyChallenge', () => {
  it('dailyKey: одна и та же дата в любой час UTC даёт один и тот же ключ', () => {
    expect(dailyKey(new Date('2026-11-29T00:00:00Z'))).toBe('2026-11-29');
    expect(dailyKey(new Date('2026-11-29T23:59:59Z'))).toBe('2026-11-29');
  });

  it('dailyMinigameId: один день — один и тот же результат у всех (детерминизм)', () => {
    const date = new Date('2026-11-29T12:00:00Z');
    const first = dailyMinigameId(date, MINIGAME_IDS);
    const second = dailyMinigameId(new Date('2026-11-29T03:00:00Z'), MINIGAME_IDS);
    expect(first).toBe(second);
    expect(MINIGAME_IDS).toContain(first);
  });

  it('dailyMinigameId: разные дни обычно выбирают разные мини-игры', () => {
    const picks = new Set<string>();
    for (let day = 1; day <= 10; day += 1) picks.add(dailyMinigameId(new Date(`2026-11-${String(day).padStart(2, '0')}T00:00:00Z`), MINIGAME_IDS));
    expect(picks.size).toBeGreaterThan(1);
  });

  it('dailySeed: детерминирован и отличается от сида соседнего дня (обычно)', () => {
    const today = dailySeed(new Date('2026-11-29T00:00:00Z'));
    expect(dailySeed(new Date('2026-11-29T18:00:00Z'))).toBe(today);
    expect(dailySeed(new Date('2026-11-30T00:00:00Z'))).not.toBe(today);
  });

  it('dailyLeaderboardId: отдельный от обычных id мини-игр формат, годится как id на бэкенде', () => {
    const id = dailyLeaderboardId(new Date('2026-11-29T00:00:00Z'));
    expect(id).toBe('daily_20261129');
    expect(id).toMatch(/^[a-z0-9_]{1,40}$/);
  });
});
