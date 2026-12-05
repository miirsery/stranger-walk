import { describe, expect, it } from 'vitest';
import type { CatchMinigameDef, FishingMinigameDef, MemoryMinigameDef, RhythmMinigameDef, SlideMinigameDef } from '../content/types';
import { createRng } from '../util/rng';
import { CatchGame } from './catchGame';
import { FishingGame } from './fishingGame';
import { MemoryGame } from './memoryGame';
import { minigameScore } from './minigame';
import { RhythmGame } from './rhythmGame';
import { SlideGame } from './slideGame';

describe('minigameScore', () => {
  it('catch и fishing: время, прошедшее до победы (меньше — лучше)', () => {
    const catchDef: CatchMinigameDef = {
      id: 'test',
      type: 'catch',
      name: 'Тест',
      instructions: '',
      durationMs: 10_000,
      targetScore: 3,
      spawnIntervalMs: 500,
      fallSpeed: 100,
      hazardChance: 0,
      maxMisses: 2,
      music: 'none',
      rewardCards: [],
    };
    const catchGame = new CatchGame(catchDef, createRng(1));
    catchGame.timeLeftMs = 7_000;
    expect(minigameScore(catchGame)).toBe(3_000);

    // Реальные кадры идут не ровно по 16мс — результат должен округляться до целого (бэкенд ждёт i64).
    catchGame.timeLeftMs = 7_000.4;
    expect(minigameScore(catchGame)).toBe(3_000);
    expect(Number.isInteger(minigameScore(catchGame))).toBe(true);

    const fishingDef: FishingMinigameDef = {
      id: 'test',
      type: 'fishing',
      name: 'Тест',
      instructions: '',
      durationMs: 20_000,
      reelSpeed: 1,
      gravity: 1,
      fishSpeed: 1,
      fishTurnChance: 0,
      catchRate: 1,
      escapeRate: 1,
      music: 'none',
      rewardCards: [],
    };
    const fishingGame = new FishingGame(fishingDef, createRng(1));
    fishingGame.timeLeftMs = 12_000;
    expect(minigameScore(fishingGame)).toBe(8_000);
  });

  it('memory: число ошибок', () => {
    const def: MemoryMinigameDef = {
      id: 'test',
      type: 'memory',
      name: 'Тест',
      instructions: '',
      cards: ['fox'],
      maxMistakes: 8,
      revealMs: 500,
      music: 'none',
      rewardCards: [],
    };
    const game = new MemoryGame(def, createRng(1));
    game.mistakes = 4;
    expect(minigameScore(game)).toBe(4);
  });

  it('rhythm: число промахов', () => {
    const def: RhythmMinigameDef = {
      id: 'test',
      type: 'rhythm',
      name: 'Тест',
      instructions: '',
      bpm: 120,
      pattern: 'X - - -',
      hitWindowMs: 100,
      maxMisses: 8,
      music: 'none',
      rewardCards: [],
    };
    const game = new RhythmGame(def);
    game.misses = 2;
    expect(minigameScore(game)).toBe(2);
  });

  it('slide: число ходов', () => {
    const def: SlideMinigameDef = {
      id: 'test',
      type: 'slide',
      name: 'Тест',
      instructions: '',
      size: 3,
      maxMoves: 60,
      music: 'none',
      rewardCards: [],
    };
    const game = new SlideGame(def, createRng(1));
    game.moves = 17;
    expect(minigameScore(game)).toBe(17);
  });
});
