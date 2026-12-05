<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { gameContent } from '@content/index';
import type { CardDef } from '@core/content/types';
import type { DeckShare } from '@/platform/cloudApi';
import { CloudApiError, CloudUnavailableError, cloudApi } from '@/platform/cloudApi';
import CardFace from '../components/CardFace.vue';
import PageLayout from '../components/PageLayout.vue';

const route = useRoute();

const share = ref<DeckShare | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

// `watch` с `immediate`, а не `onMounted` — та же причина, что у ShareBattleView:
// переход на другую ссылку-снимок внутри SPA-сеанса не размонтирует компонент.
watch(
  () => route.params.id,
  async (id) => {
    share.value = null;
    error.value = null;
    loading.value = true;
    try {
      share.value = await cloudApi.getDeckShare(typeof id === 'string' ? id : '');
    } catch (thrown) {
      if (thrown instanceof CloudUnavailableError) error.value = 'Сервер недоступен — проверьте, что бэкенд запущен.';
      else if (thrown instanceof CloudApiError) error.value = thrown.message;
      else error.value = 'Не удалось загрузить ссылку';
    } finally {
      loading.value = false;
    }
  },
  { immediate: true },
);

const tintFor = (card: CardDef): number => gameContent.settings[card.setting]?.backgroundColor ?? 0;

/** Карточки колоды без повторов, со счётчиком — в порядке первого появления в колоде. */
const cards = computed((): { card: CardDef; count: number }[] => {
  const counts = new Map<string, number>();
  for (const cardId of share.value?.cards ?? []) counts.set(cardId, (counts.get(cardId) ?? 0) + 1);
  const result: { card: CardDef; count: number }[] = [];
  for (const [cardId, count] of counts) {
    const card = gameContent.cards[cardId];
    // Карта могла исчезнуть из контента после того, как ссылка была создана — молча пропускаем.
    if (card) result.push({ card, count });
  }
  return result;
});
</script>

<template>
  <PageLayout title="Снимок колоды">
    <section class="pixel-panel deck-share">
      <p v-if="loading" class="deck-share__muted">Загружаем…</p>
      <p v-else-if="error" class="deck-share__error">{{ error }}</p>
      <template v-else-if="share">
        <h2 class="deck-share__title">Колода «{{ share.heroName }}»</h2>
        <p class="deck-share__muted">
          Поделился(ась) {{ share.sharedBy }} · {{ new Date(share.createdAt).toLocaleString() }} · карт: {{ share.cards.length }}
        </p>
        <ul class="deck-share__cards">
          <li v-for="{ card, count } in cards" :key="card.id" class="deck-share__card">
            <CardFace :card="card" :tint="tintFor(card)" compact />
            <span v-if="count > 1" class="deck-share__count">×{{ count }}</span>
          </li>
        </ul>
      </template>
    </section>
    <RouterLink class="pixel-button" to="/">Попробовать игру</RouterLink>
  </PageLayout>
</template>

<style scoped>
.deck-share {
  display: grid;
  gap: 14px;
  margin-bottom: 16px;
}

.deck-share__title {
  font-size: 13px;
  color: var(--gold);
}

.deck-share__muted {
  font-size: 9px;
  color: var(--muted);
}

.deck-share__error {
  font-size: 9px;
  color: var(--red);
}

.deck-share__cards {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  padding: 10px 0 0;
  margin: 0;
  list-style: none;
}

.deck-share__card {
  position: relative;
}

.deck-share__count {
  position: absolute;
  right: -6px;
  bottom: -6px;
  padding: 2px 6px;
  font-size: 9px;
  color: var(--text);
  background: var(--panel);
  border: var(--px) solid var(--ink);
}
</style>
