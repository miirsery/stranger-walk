<script setup lang="ts">
import type { MinigameDef } from '@core/content/types';
import type { LeaderboardEntry } from '@/platform/cloudApi';

const props = defineProps<{
  entries: LeaderboardEntry[];
  yourRank: number | null;
  /** Для формата счёта — время для catch/fishing, счётчик ошибок/промахов/ходов для остальных. */
  minigameType: MinigameDef['type'] | undefined;
  emptyText: string;
  /** Переопределяет формат счёта — для таблиц не по мини-игре (например, «Испытание боссов»). */
  formatScore?: (score: number) => string;
}>();

/** Счёт мини-игры — всегда «чем меньше, тем лучше» (см. ядро), но единицы разные для каждого типа. */
const displayScore = (score: number): string => {
  if (props.formatScore) return props.formatScore(score);
  switch (props.minigameType) {
    case 'catch':
    case 'fishing':
      return `${(score / 1000).toFixed(1)} сек`;
    case 'memory':
      return `${score} ош.`;
    case 'rhythm':
      return `${score} промах.`;
    case 'slide':
      return `${score} ход.`;
    default:
      return String(score);
  }
};
</script>

<template>
  <div class="leaderboard-list">
    <p v-if="entries.length === 0" class="leaderboard-list__muted">{{ emptyText }}</p>
    <ol v-else class="leaderboard-list__list">
      <li
        v-for="(entry, index) in entries"
        :key="entry.username"
        class="leaderboard-list__entry"
        :class="{ 'leaderboard-list__entry--you': entry.isYou }"
      >
        <span class="leaderboard-list__rank">{{ index + 1 }}</span>
        <span class="leaderboard-list__name">
          {{ entry.displayName }} <span class="leaderboard-list__muted">(@{{ entry.username }})</span>
        </span>
        <span class="leaderboard-list__score">{{ displayScore(entry.score) }}</span>
      </li>
    </ol>
    <p v-if="yourRank !== null" class="leaderboard-list__muted">Твоё место: {{ yourRank }}.</p>
  </div>
</template>

<style scoped>
.leaderboard-list {
  display: grid;
  gap: 8px;
}

.leaderboard-list__muted {
  font-size: 9px;
  color: var(--muted);
}

.leaderboard-list__list {
  display: grid;
  gap: 8px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.leaderboard-list__entry {
  display: grid;
  grid-template-columns: 24px 1fr auto;
  gap: 10px;
  align-items: baseline;
  padding: 6px 8px;
  font-size: 9px;
}

.leaderboard-list__entry--you {
  background: rgb(255 215 0 / 12%);
  border: var(--px) solid var(--gold);
}

.leaderboard-list__rank {
  color: var(--gold);
}
</style>
