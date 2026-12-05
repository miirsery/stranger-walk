<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { gameContent } from '@content/index';
import { BOSS_RUSH_LEADERBOARD_ID, decodeBossRushScore } from '@core/battle/bossRush';
import type { LeaderboardResponse } from '@/platform/cloudApi';
import { cloudApi } from '@/platform/cloudApi';
import { noopSaveStorage } from '@/platform/noopSaveStorage';
import { useGame } from '../composables/useGame';
import { useCloudStore } from '../stores/cloud';
import BattleOverlay from './BattleOverlay.vue';
import GameLoader from './GameLoader.vue';
import LeaderboardList from './LeaderboardList.vue';

const router = useRouter();
const container = ref<HTMLElement | null>(null);
const totalBosses = Object.keys(gameContent.bosses).length;

const game = useGame(container, { storage: noopSaveStorage, continueGame: false, slot: 0 });
const { session, battle, loading, bossRushProgress, bossRushResult } = game;
// Мир (скрытый за боем) грузится как обычно, но бой с первым боссом начинается сразу —
// в отличие от «Вызова дня», это не ломает смену сцен Phaser: бой не её режим, а оверлей Vue.
session.enterBossRush();

const cloud = useCloudStore();
const board = ref<LeaderboardResponse | null>(null);
const boardLoading = ref(false);
const boardError = ref<string | null>(null);

const loadBoard = async (): Promise<void> => {
  if (!cloud.loggedIn) return;
  boardLoading.value = true;
  boardError.value = null;
  try {
    board.value = await cloudApi.leaderboard(BOSS_RUSH_LEADERBOARD_ID, 'all');
  } catch {
    board.value = null;
    boardError.value = 'Не удалось загрузить таблицу — проверьте, что бэкенд запущен.';
  } finally {
    boardLoading.value = false;
  }
};

/** Счёт «Испытания» не привязан к мини-игре — таблица рекордов получает свой формат вместо общего. */
const formatScore = (score: number): string => {
  const { defeated, elapsedMs } = decodeBossRushScore(score, totalBosses);
  return `${defeated}/${totalBosses} · ${(elapsedMs / 1000).toFixed(1)} сек`;
};

let stopSessionEvents = (): void => {};

onMounted(async () => {
  await cloud.ensureChecked();
  stopSessionEvents = session.events.on((event) => {
    if (event.type !== 'bossRushFinished') return;
    void (async () => {
      if (cloud.loggedIn) {
        try {
          await cloudApi.putScore(BOSS_RUSH_LEADERBOARD_ID, event.score);
        } catch {
          // Облако недоступно — счёт просто не попадёт в таблицу, сам итог всё равно показан.
        }
      }
      await loadBoard();
    })();
  });
  if (cloud.loggedIn) void loadBoard();
});

onBeforeUnmount(() => stopSessionEvents());

const playAgain = (): void => {
  board.value = null;
  session.enterBossRush();
};

const exit = (): void => {
  void router.push('/');
};

const resultText = computed(() => {
  const result = bossRushResult.value;
  if (!result) return '';
  return `Повержено ${result.defeated} из ${result.total} боссов за ${(result.elapsedMs / 1000).toFixed(1)} сек.`;
});
</script>

<template>
  <main class="rush">
    <div ref="container" class="rush__canvas" />

    <div class="rush__ui ui-scale">
      <BattleOverlay v-if="battle" :session="session" :state="battle" />

      <p v-if="bossRushProgress" class="rush__progress">Босс {{ bossRushProgress.index + 1 }} из {{ bossRushProgress.total }}</p>

      <section v-if="bossRushResult" class="rush__result pixel-panel">
        <h2 class="rush__result-title">Испытание окончено</h2>
        <p>{{ resultText }}</p>

        <p v-if="boardLoading" class="rush__muted">Загружаем таблицу…</p>
        <p v-else-if="boardError" class="rush__error">{{ boardError }}</p>
        <p v-else-if="!cloud.loggedIn" class="rush__muted">Войди в облако («Облако» в меню), чтобы попасть в таблицу рекордов.</p>
        <LeaderboardList
          v-else-if="board"
          :entries="board.entries"
          :your-rank="board.yourRank"
          :minigame-type="undefined"
          :format-score="formatScore"
          empty-text="Пока никто не прошёл испытание."
        />

        <div class="rush__actions">
          <button type="button" class="pixel-button" @click="playAgain">Попробовать снова</button>
          <button type="button" class="pixel-button pixel-button--ghost" @click="exit">В меню</button>
        </div>
      </section>

      <Transition name="loader">
        <GameLoader v-if="loading" />
      </Transition>
    </div>
  </main>
</template>

<style scoped>
.rush {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--ink);
}

.rush__canvas {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}

.rush__canvas :deep(canvas) {
  display: block;
  image-rendering: pixelated;
}

.rush__ui {
  position: absolute;
  inset: 0;
  overflow: hidden;
}

.rush__progress {
  position: fixed;
  top: 8px;
  left: 8px;
  z-index: 10;
  padding: 6px 10px;
  font-size: 9px;
  color: var(--gold);
  background: var(--panel);
  border: var(--px) solid var(--ink);
}

.rush__result {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: grid;
  gap: 16px;
  align-content: center;
  justify-items: center;
  width: min(100%, 480px);
  margin: 0 auto;
  padding: 24px;
  text-align: center;
  background: rgb(20 18 31 / 94%);
}

.rush__result-title {
  font-size: 16px;
  color: var(--gold);
}

.rush__muted {
  font-size: 9px;
  color: var(--muted);
}

.rush__error {
  font-size: 9px;
  color: var(--red);
}

.rush__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: center;
}

.loader-leave-active {
  transition: opacity 0.3s steps(4);
}

.loader-leave-to {
  opacity: 0;
}
</style>
