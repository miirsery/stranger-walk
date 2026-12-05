import { describe, expect, it } from 'vitest';
import { BOSS_RUSH_TIME_BUDGET_MS, bossRushScore, decodeBossRushScore } from './bossRush';

describe('bossRushScore', () => {
  it('больше побеждённых боссов всегда лучше (ниже), чем меньше, независимо от времени', () => {
    const fewerFast = bossRushScore(1, 4, 1000);
    const moreSlow = bossRushScore(2, 4, BOSS_RUSH_TIME_BUDGET_MS - 1);
    expect(moreSlow).toBeLessThan(fewerFast);
  });

  it('при равном числе побед быстрее — лучше (ниже)', () => {
    expect(bossRushScore(3, 4, 5000)).toBeLessThan(bossRushScore(3, 4, 9000));
  });

  it('полный зачистка всех боссов даёт наименьший возможный счёт при данном времени', () => {
    expect(bossRushScore(4, 4, 1234)).toBe(1234);
  });
});

describe('decodeBossRushScore', () => {
  it('восстанавливает число побед и время из счёта', () => {
    const score = bossRushScore(2, 4, 45_678);
    expect(decodeBossRushScore(score, 4)).toEqual({ defeated: 2, elapsedMs: 45_678 });
  });
});
