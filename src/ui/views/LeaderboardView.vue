<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { BOSS_RUSH_LEADERBOARD_ID, decodeBossRushScore } from '@core/battle/bossRush';
import { dailyKey, dailyLeaderboardId, dailyMinigameId } from '@core/daily/dailyChallenge';
import { gameContent } from '@content/index';
import type { CloudFriend, LeaderboardResponse, LeaderboardScope } from '@/platform/cloudApi';
import { CloudApiError, CloudUnavailableError, cloudApi } from '@/platform/cloudApi';
import LeaderboardList from '../components/LeaderboardList.vue';
import PageLayout from '../components/PageLayout.vue';
import { useCloudStore } from '../stores/cloud';

const cloud = useCloudStore();
onMounted(() => void cloud.ensureChecked());

const describeError = (thrown: unknown): string => {
  if (thrown instanceof CloudUnavailableError) return 'Сервер недоступен — проверьте, что бэкенд запущен.';
  if (thrown instanceof CloudApiError) return thrown.message;
  return 'Неизвестная ошибка';
};

// «Вызов дня» — отдельная таблица (см. `core/daily`), но смотреть её удобнее отсюда же,
// одним пунктом в том же списке, а не на отдельном экране.
const today = new Date();
const todayMinigame = gameContent.minigames[dailyMinigameId(today, Object.keys(gameContent.minigames))];
const dailyOption = { id: dailyLeaderboardId(today), name: `Вызов дня (${todayMinigame?.name ?? ''}, ${dailyKey(today)})`, type: todayMinigame?.type };

// «Испытание боссов» — та же схема: отдельная таблица, но смотрится из общего списка.
const totalBosses = Object.keys(gameContent.bosses).length;
const bossRushOption = { id: BOSS_RUSH_LEADERBOARD_ID, name: 'Испытание боссов' };

const minigames = Object.values(gameContent.minigames);
const selectedId = ref(dailyOption.id);
const selectedType = computed(() => (selectedId.value === dailyOption.id ? dailyOption.type : gameContent.minigames[selectedId.value]?.type));
const formatScore = computed(() =>
  selectedId.value === bossRushOption.id
    ? (score: number): string => {
        const { defeated, elapsedMs } = decodeBossRushScore(score, totalBosses);
        return `${defeated}/${totalBosses} · ${(elapsedMs / 1000).toFixed(1)} сек`;
      }
    : undefined,
);
const scope = ref<LeaderboardScope>('all');

const board = ref<LeaderboardResponse | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

const loadBoard = async (): Promise<void> => {
  if (!cloud.loggedIn || !selectedId.value) return;
  loading.value = true;
  error.value = null;
  try {
    board.value = await cloudApi.leaderboard(selectedId.value, scope.value);
  } catch (thrown) {
    board.value = null;
    error.value = describeError(thrown);
  } finally {
    loading.value = false;
  }
};

const friends = ref<CloudFriend[]>([]);
const newFriendUsername = ref('');
const friendBusy = ref(false);
const friendError = ref<string | null>(null);

const loadFriends = async (): Promise<void> => {
  try {
    friends.value = await cloudApi.listFriends();
  } catch {
    // Облако недоступно — список друзей просто не покажем, экран рекордов этим не ломаем.
  }
};

const addFriend = async (): Promise<void> => {
  const username = newFriendUsername.value.trim();
  if (!username) return;
  friendBusy.value = true;
  friendError.value = null;
  try {
    await cloudApi.addFriend(username);
    newFriendUsername.value = '';
    await loadFriends();
    if (scope.value === 'friends') await loadBoard();
  } catch (thrown) {
    friendError.value = describeError(thrown);
  } finally {
    friendBusy.value = false;
  }
};

const removeFriend = async (username: string): Promise<void> => {
  friendBusy.value = true;
  friendError.value = null;
  try {
    await cloudApi.removeFriend(username);
    await loadFriends();
    if (scope.value === 'friends') await loadBoard();
  } catch (thrown) {
    friendError.value = describeError(thrown);
  } finally {
    friendBusy.value = false;
  }
};

watch([selectedId, scope], loadBoard);
watch(
  () => cloud.loggedIn,
  (loggedIn) => {
    if (loggedIn) {
      void loadBoard();
      void loadFriends();
    }
  },
  { immediate: true },
);
</script>

<template>
  <PageLayout title="Рекорды">
    <section v-if="cloud.checking" class="pixel-panel board">
      <p>Проверяем сессию…</p>
    </section>

    <section v-else-if="!cloud.loggedIn" class="pixel-panel board">
      <p>Рекорды доступны после входа в облако — без этого мини-игры работают как обычно, просто без таблицы.</p>
      <RouterLink class="pixel-button" to="/cloud">Войти в облако</RouterLink>
    </section>

    <template v-else>
      <section class="pixel-panel board">
        <div class="board__controls">
          <label class="board__row">
            <span>Мини-игра</span>
            <select v-model="selectedId" class="board__select">
              <option :value="dailyOption.id">{{ dailyOption.name }}</option>
              <option :value="bossRushOption.id">{{ bossRushOption.name }}</option>
              <option v-for="def in minigames" :key="def.id" :value="def.id">{{ def.name }}</option>
            </select>
          </label>
          <div class="board__scope" role="tablist">
            <button
              type="button"
              class="pixel-button"
              :class="{ 'pixel-button--ghost': scope !== 'all' }"
              :aria-pressed="scope === 'all'"
              @click="scope = 'all'"
            >
              Все
            </button>
            <button
              type="button"
              class="pixel-button"
              :class="{ 'pixel-button--ghost': scope !== 'friends' }"
              :aria-pressed="scope === 'friends'"
              @click="scope = 'friends'"
            >
              Друзья
            </button>
          </div>
        </div>

        <RouterLink v-if="selectedId === dailyOption.id" class="pixel-button daily-link" to="/daily">Играть в «Вызов дня»</RouterLink>
        <RouterLink v-else-if="selectedId === bossRushOption.id" class="pixel-button daily-link" to="/boss-rush">Играть в «Испытание боссов»</RouterLink>

        <p v-if="loading" class="board__muted">Загружаем…</p>
        <p v-else-if="error" class="board__error">{{ error }}</p>
        <LeaderboardList
          v-else-if="board"
          :entries="board.entries"
          :your-rank="board.yourRank"
          :minigame-type="selectedType"
          :format-score="formatScore"
          :empty-text="scope === 'friends' ? 'Ни у кого из друзей пока нет результата в этой мини-игре.' : 'Пока никто не сыграл эту мини-игру.'"
        />
      </section>

      <section class="pixel-panel board">
        <h2 class="board__title">Друзья</h2>
        <p class="board__muted">Список для фильтра «Друзья» — добавить можно по имени для входа, подтверждение не требуется.</p>
        <form class="board__add" @submit.prevent="addFriend">
          <input v-model="newFriendUsername" class="board__input" type="text" placeholder="имя для входа" :disabled="friendBusy" />
          <button type="submit" class="pixel-button" :disabled="friendBusy">Добавить</button>
        </form>
        <p v-if="friendError" class="board__error">{{ friendError }}</p>
        <ul v-if="friends.length > 0" class="board__friends">
          <li v-for="friend in friends" :key="friend.username" class="board__friend">
            <span>{{ friend.displayName }} <span class="board__muted">(@{{ friend.username }})</span></span>
            <button type="button" class="pixel-button pixel-button--ghost board__small" :disabled="friendBusy" @click="removeFriend(friend.username)">
              Убрать
            </button>
          </li>
        </ul>
        <p v-else class="board__muted">Пока никого не добавил.</p>
      </section>
    </template>
  </PageLayout>
</template>

<style scoped>
.board {
  display: grid;
  gap: 14px;
  margin-bottom: 16px;
}

.board__controls {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: end;
  justify-content: space-between;
}

.board__row {
  display: grid;
  gap: 6px;
  font-size: 9px;
}

.board__select {
  padding: 10px;
  font: inherit;
  color: var(--text);
  background: var(--night);
  border: var(--px) solid var(--edge);
}

.board__scope {
  display: flex;
  gap: 10px;
}

.board__title {
  font-size: 11px;
  color: var(--gold);
}

.board__muted {
  font-size: 9px;
  color: var(--muted);
}

.board__error {
  font-size: 9px;
  color: var(--red);
}

.daily-link {
  justify-self: start;
}

.board__add {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.board__input {
  flex: 1;
  min-width: 160px;
  padding: 10px;
  font: inherit;
  color: var(--text);
  background: var(--night);
  border: var(--px) solid var(--edge);
}

.board__friends {
  display: grid;
  gap: 8px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.board__friend {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
  font-size: 9px;
}

.board__small {
  padding: 6px 10px;
  font-size: 8px;
}
</style>
