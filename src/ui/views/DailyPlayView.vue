<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { gameContent } from '@content/index';
import { dailyKey, dailyLeaderboardId, dailyMinigameId, dailySeed } from '@core/daily/dailyChallenge';
import type { LeaderboardResponse } from '@/platform/cloudApi';
import { cloudApi } from '@/platform/cloudApi';
import { noopSaveStorage } from '@/platform/noopSaveStorage';
import DailyMinigameHud from '../components/DailyMinigameHud.vue';
import GameLoader from '../components/GameLoader.vue';
import MemoryBoard from '../components/MemoryBoard.vue';
import SlideBoard from '../components/SlideBoard.vue';
import TouchControls from '../components/TouchControls.vue';
import { useGame } from '../composables/useGame';
import { useCloudStore } from '../stores/cloud';
import { useSettingsStore } from '../stores/settings';

const router = useRouter();
const container = ref<HTMLElement | null>(null);

const today = new Date();
const todayMinigameId = dailyMinigameId(today, Object.keys(gameContent.minigames));
const leaderboardId = dailyLeaderboardId(today);
const dailyLabel = `Вызов дня · ${dailyKey(today)}`;

const game = useGame(container, {
  storage: noopSaveStorage,
  continueGame: false,
  slot: 0,
  seed: dailySeed(today),
  dailyMode: true,
});
const { session, input, minigameType, minigamePhase, loading } = game;

// Мир грузится как обычно (и на миг виден под загрузчиком), но едва готов — сразу подменяется
// мини-игрой: мир «Вызова дня» — не настоящий, сессия одноразовая и нигде не сохраняется.
// Сделать это раньше, до готовности Phaser, нельзя: сцена мини-игры переключается по событию
// `modeChanged`, а подписка на него (`createGame.ts`) появляется только при самой загрузке.
let entered = false;
const stopWatchLoading = watch(loading, (isLoading) => {
  if (isLoading || entered) return;
  entered = true;
  session.enterMinigame(todayMinigameId);
  game.refresh();
});

const cloud = useCloudStore();
const settings = useSettingsStore();
const board = ref<LeaderboardResponse | null>(null);
const boardLoading = ref(false);
const boardError = ref<string | null>(null);

const loadBoard = async (): Promise<void> => {
  if (!cloud.loggedIn) return;
  boardLoading.value = true;
  boardError.value = null;
  try {
    board.value = await cloudApi.leaderboard(leaderboardId, 'all');
  } catch {
    board.value = null;
    boardError.value = 'Не удалось загрузить таблицу — проверьте, что бэкенд запущен.';
  } finally {
    boardLoading.value = false;
  }
};

let stopSessionEvents = (): void => {};

onMounted(async () => {
  await cloud.ensureChecked();
  stopSessionEvents = session.events.on((event) => {
    if (event.type !== 'minigameFinished') return;
    void (async () => {
      if (event.won && event.score !== undefined && cloud.loggedIn) {
        try {
          await cloudApi.putScore(leaderboardId, event.score);
        } catch {
          // Облако недоступно — счёт просто не попадёт в таблицу, сама мини-игра не ломается.
        }
      }
      await loadBoard();
    })();
  });
  if (cloud.loggedIn) void loadBoard();
});

onBeforeUnmount(() => {
  stopWatchLoading();
  stopSessionEvents();
});

const exit = (): void => {
  void router.push('/');
};

const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
const showTouch = computed(
  () =>
    (minigameType.value === 'catch' || minigameType.value === 'fishing' || minigameType.value === 'rhythm') &&
    minigamePhase.value === 'playing' &&
    !loading.value &&
    (settings.touchControls === 'on' || (settings.touchControls === 'auto' && coarsePointer)),
);
</script>

<template>
  <main class="daily">
    <div ref="container" class="daily__canvas" />

    <div class="daily__ui ui-scale">
      <MemoryBoard v-if="minigameType === 'memory' && minigamePhase !== 'intro'" :session="session" />
      <SlideBoard v-if="minigameType === 'slide' && minigamePhase !== 'intro'" :session="session" />
      <DailyMinigameHud
        v-if="minigamePhase"
        :session="session"
        :phase="minigamePhase"
        :daily-label="dailyLabel"
        :board="board"
        :board-loading="boardLoading"
        :board-error="boardError"
        @exit="exit"
      />
      <TouchControls v-if="showTouch" :input="input" />

      <Transition name="loader">
        <GameLoader v-if="loading" />
      </Transition>
    </div>
  </main>
</template>

<style scoped>
.daily {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--ink);
}

.daily__canvas {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}

.daily__canvas :deep(canvas) {
  display: block;
  image-rendering: pixelated;
}

.daily__ui {
  position: absolute;
  inset: 0;
  overflow: hidden;
}

.loader-leave-active {
  transition: opacity 0.3s steps(4);
}

.loader-leave-to {
  opacity: 0;
}
</style>
