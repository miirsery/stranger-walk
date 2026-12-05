import { createRouter, createWebHashHistory } from 'vue-router';
import MainMenuView from './views/MainMenuView.vue';

// Hash-история работает без сервера — пригодится при упаковке в Capacitor/Tauri.
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'menu', component: MainMenuView },
    { path: '/new-game', name: 'new-game', component: () => import('./views/ChooseDeckView.vue') },
    { path: '/slots', name: 'slots', component: () => import('./views/SaveSlotsView.vue') },
    // Игра (и Phaser) подгружается отдельным чанком только при старте.
    { path: '/play', name: 'play', component: () => import('./views/GameView.vue') },
    { path: '/controls', name: 'controls', component: () => import('./views/ControlsView.vue') },
    { path: '/story', name: 'story', component: () => import('./views/StoryView.vue') },
    { path: '/hints', name: 'hints', component: () => import('./views/HintsView.vue') },
    { path: '/settings', name: 'settings', component: () => import('./views/SettingsView.vue') },
    { path: '/cloud', name: 'cloud', component: () => import('./views/CloudAccountView.vue') },
    { path: '/leaderboard', name: 'leaderboard', component: () => import('./views/LeaderboardView.vue') },
    { path: '/daily', name: 'daily', component: () => import('./views/DailyPlayView.vue') },
    { path: '/share/:id', name: 'share', component: () => import('./views/ShareBattleView.vue') },
    { path: '/deck/:id', name: 'deck-share', component: () => import('./views/ShareDeckView.vue') },
    { path: '/boss-rush', name: 'boss-rush', component: () => import('./views/BossRushView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
