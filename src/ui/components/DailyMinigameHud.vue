<script setup lang="ts">
import type { AnyMinigame } from '@core/minigames/minigame';
import type { MinigamePhase, GameSession } from '@core/session/gameSession';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { LeaderboardResponse } from '@/platform/cloudApi';
import LeaderboardList from './LeaderboardList.vue';

/**
 * «Вызов дня» показывает ту же мини-игру, что и обычный HUD (`MinigameHud.vue`), но это
 * отдельная одноразовая сессия вне кампании: тут нет наград и карт, зато на экране итога —
 * таблица «Вызова дня». Поэтому «Выйти»/«В меню» просят родителя увести со страницы
 * (`emit('exit')`), а не идут в мир сессии через `session.quitMinigame()` — мира, который
 * стоит за этим экраном, игрок никогда не должен увидеть.
 */
const props = defineProps<{
  session: GameSession;
  phase: MinigamePhase;
  dailyLabel: string;
  board: LeaderboardResponse | null;
  boardLoading: boolean;
  boardError: string | null;
}>();

const emit = defineEmits<{ exit: [] }>();

interface Stat {
  text: string;
  tone?: 'bad';
}

/** Статистика по кадру для текущей мини-игры — та же логика, что и в обычном HUD. */
const statsFor = (game: AnyMinigame): Stat[] => {
  switch (game.type) {
    case 'catch':
      return [
        { text: `Счёт ${game.score}/${game.def.targetScore}` },
        { text: `Промахи ${game.misses}/${game.def.maxMisses}`, tone: 'bad' },
        { text: `Время ${Math.ceil(game.timeLeftMs / 1000)}` },
      ];
    case 'fishing':
      return [{ text: `Поимка ${Math.round(game.progress)}%` }, { text: `Время ${Math.ceil(game.timeLeftMs / 1000)}` }];
    case 'rhythm':
      return [
        { text: `Ноты ${game.hits}/${game.notes.length}` },
        { text: `Промахи ${game.misses}/${game.def.maxMisses}`, tone: 'bad' },
      ];
    case 'memory':
      return [
        { text: `Пары ${game.matchedPairs}/${game.totalPairs}` },
        { text: `Ошибки ${game.mistakes}/${game.def.maxMistakes}`, tone: 'bad' },
      ];
    case 'slide':
      return [{ text: `Ходы ${game.moves}/${game.def.maxMoves}`, tone: game.moves >= game.def.maxMoves * 0.8 ? 'bad' : undefined }];
  }
};

const stats = ref<Stat[]>([]);
let frame = 0;
let signature = '';

const info = computed(() => {
  void props.phase;
  const mode = props.session.mode;
  if (mode.kind !== 'minigame') return null;
  return { name: mode.def.name, instructions: mode.def.instructions, won: mode.game.status === 'won' };
});

const tick = (): void => {
  const mode = props.session.mode;
  if (mode.kind === 'minigame') {
    const next = statsFor(mode.game);
    const nextSignature = next.map((stat) => stat.text).join('|');
    if (nextSignature !== signature) {
      signature = nextSignature;
      stats.value = next;
    }
  }
  frame = requestAnimationFrame(tick);
};

onMounted(tick);
onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>

<template>
  <div v-if="info" class="minigame">
    <div class="minigame__bar pixel-panel">
      <span class="minigame__name">{{ dailyLabel }}</span>
      <span v-for="stat in stats" :key="stat.text" :class="{ 'minigame__bad': stat.tone === 'bad' }">{{ stat.text }}</span>
      <span v-if="phase === 'playing'" class="minigame__buttons">
        <button type="button" class="pixel-button pixel-button--ghost minigame__small" @click="session.restartMinigame()">
          Заново
        </button>
        <button type="button" class="pixel-button pixel-button--ghost minigame__small" @click="emit('exit')">Выйти</button>
      </span>
    </div>

    <div v-if="phase === 'intro'" class="minigame__overlay" role="dialog" aria-modal="true" :aria-label="info.name">
      <div class="pixel-panel minigame__box">
        <p class="minigame__kicker">{{ dailyLabel }}</p>
        <h2 class="minigame__title">{{ info.name }}</h2>
        <p>{{ info.instructions }}</p>
        <p class="minigame__note">Результат попадёт в отдельную таблицу «Вызова дня» — не в обычные рекорды этой мини-игры.</p>
        <div class="minigame__actions">
          <button type="button" class="pixel-button" autofocus @click="session.startMinigame()">Начать</button>
          <button type="button" class="pixel-button pixel-button--ghost" @click="emit('exit')">Выйти</button>
        </div>
      </div>
    </div>

    <div v-if="phase === 'finished'" class="minigame__overlay" role="dialog" aria-modal="true" aria-label="Итог «Вызова дня»">
      <div class="pixel-panel minigame__box minigame__box--wide">
        <h2 class="minigame__title" :class="info.won ? 'minigame__title--won' : 'minigame__title--lost'">
          {{ info.won ? 'Победа!' : 'Не вышло' }}
        </h2>
        <p v-if="info.won">Результат учтён в таблице ниже.</p>
        <p v-else>Не страшно — список ниже, можно попробовать ещё раз.</p>

        <p v-if="boardLoading" class="minigame__note">Обновляем таблицу…</p>
        <p v-else-if="boardError" class="minigame__error">{{ boardError }}</p>
        <LeaderboardList
          v-else-if="board"
          :entries="board.entries"
          :your-rank="board.yourRank"
          :minigame-type="session.mode.kind === 'minigame' ? session.mode.def.type : undefined"
          empty-text="Пока никто не прошёл сегодняшний вызов."
        />

        <div class="minigame__actions">
          <button type="button" class="pixel-button" autofocus @click="session.restartMinigame()">Сыграть ещё</button>
          <button type="button" class="pixel-button pixel-button--ghost" @click="emit('exit')">В меню</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.minigame {
  position: absolute;
  inset: 0;
  font-size: 9px;
  pointer-events: none;
}

.minigame__bar {
  position: absolute;
  top: 12px;
  left: 50%;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  justify-content: center;
  width: max-content;
  max-width: calc(100% - 24px);
  padding: 10px 12px;
  transform: translateX(-50%);
}

.minigame__name {
  color: var(--gold);
}

.minigame__bad {
  color: var(--red);
}

.minigame__buttons {
  display: flex;
  gap: 8px;
  pointer-events: auto;
}

.minigame__small {
  padding: 6px 10px;
  font-size: 8px;
}

.minigame__overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 16px;
  overflow-y: auto;
  pointer-events: auto;
  background: rgb(20 18 31 / 78%);
}

.minigame__box {
  display: grid;
  gap: 14px;
  width: min(100%, 420px);
  padding: 24px;
  font-size: 10px;
  text-align: center;
}

.minigame__box--wide {
  width: min(100%, 480px);
  text-align: left;
}

.minigame__box--wide .minigame__title,
.minigame__box--wide > p:not(.minigame__note):not(.minigame__error) {
  text-align: center;
}

.minigame__kicker {
  font-size: 9px;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 1px;
}

.minigame__title {
  font-size: 16px;
  color: var(--gold);
}

.minigame__title--won {
  color: var(--green);
}

.minigame__title--lost {
  color: var(--red);
}

.minigame__note {
  font-size: 9px;
  color: var(--muted);
}

.minigame__error {
  font-size: 9px;
  color: var(--red);
}

.minigame__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: center;
}
</style>
