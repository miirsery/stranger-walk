<script setup lang="ts">
import { ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import type { BattleShare } from '@/platform/cloudApi';
import { CloudApiError, CloudUnavailableError, cloudApi } from '@/platform/cloudApi';
import PageLayout from '../components/PageLayout.vue';

const route = useRoute();

const share = ref<BattleShare | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

// `watch` с `immediate`, а не `onMounted`: переход на другую ссылку-снимок внутри того же
// SPA-сеанса меняет только параметр маршрута, без размонтирования — иначе остался бы снимок прошлой ссылки.
watch(
  () => route.params.id,
  async (id) => {
    share.value = null;
    error.value = null;
    loading.value = true;
    try {
      share.value = await cloudApi.getBattleShare(typeof id === 'string' ? id : '');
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
</script>

<template>
  <PageLayout title="Снимок боя">
    <section class="pixel-panel share">
      <p v-if="loading" class="share__muted">Загружаем…</p>
      <p v-else-if="error" class="share__error">{{ error }}</p>
      <template v-else-if="share">
        <h2 class="share__title">Победа над «{{ share.bossName }}»</h2>
        <p class="share__muted">
          Поделился(ась) {{ share.sharedBy }} · {{ new Date(share.createdAt).toLocaleString() }} · ходов: {{ share.turn }}
        </p>
        <div class="share__healthbars">
          <p>{{ share.heroName }}: {{ share.heroHealth }}/{{ share.heroMaxHealth }} ЗД</p>
          <p>{{ share.bossName }}: {{ share.enemyHealth }}/{{ share.enemyMaxHealth }} ЗД</p>
        </div>
        <ol v-if="share.log.length > 0" class="share__log">
          <li v-for="(line, index) in share.log" :key="index">{{ line }}</li>
        </ol>
      </template>
    </section>
    <RouterLink class="pixel-button" to="/">Попробовать игру</RouterLink>
  </PageLayout>
</template>

<style scoped>
.share {
  display: grid;
  gap: 14px;
  margin-bottom: 16px;
}

.share__title {
  font-size: 13px;
  color: var(--gold);
}

.share__muted {
  font-size: 9px;
  color: var(--muted);
}

.share__error {
  font-size: 9px;
  color: var(--red);
}

.share__healthbars {
  display: grid;
  gap: 4px;
  font-size: 10px;
}

.share__log {
  display: grid;
  gap: 4px;
  padding: 12px 12px 12px 28px;
  margin: 0;
  font-size: 9px;
  color: var(--muted);
  background: var(--night);
  border: var(--px) solid var(--edge);
}
</style>
