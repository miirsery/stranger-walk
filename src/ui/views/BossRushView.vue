<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { gameContent } from '@content/index';
import { bossRushUnlocked } from '@/platform/bossRushUnlock';
import BossRushGame from '../components/BossRushGame.vue';
import PageLayout from '../components/PageLayout.vue';

// Проверяется один раз при входе на страницу: открывать Phaser и сессию незачем, если
// забег всё равно недоступен — экран тогда просто объясняет условие открытия.
const unlocked = bossRushUnlocked(gameContent);
</script>

<template>
  <BossRushGame v-if="unlocked" />
  <PageLayout v-else title="Испытание боссов">
    <section class="pixel-panel locked">
      <p>Испытание откроется после финала игры — победи финального босса хотя бы раз в обычной кампании.</p>
      <RouterLink class="pixel-button" to="/slots">Играть</RouterLink>
    </section>
  </PageLayout>
</template>

<style scoped>
.locked {
  display: grid;
  gap: 16px;
  text-align: center;
}
</style>
