/**
 * Клиент HTTP API бэкенда (`backend/`). Запросы идут на `/api/v1` — в dev это проксируется
 * на локальный Rust-сервис (см. `vite.config.ts`), в проде достаточно развернуть фронтенд
 * и бэкенд за одним origin либо задать `VITE_API_BASE_URL`. Облако — опциональный слой
 * поверх локальных сохранений: любая сетевая ошибка оборачивается в `CloudUnavailableError`
 * и не должна ронять игру, только отражаться в UI.
 */
const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1';

export interface CloudPlayer {
  id: string;
  username: string;
  displayName: string;
}

export interface CloudSaveSummary {
  slot: number;
  revision: number;
  /** Мс от эпохи (`Date.now()`) — так его отдаёт бэкенд, независимо от часового пояса. */
  updatedAt: number;
}

export interface CloudSave {
  slot: number;
  data: unknown;
  revision: number;
  updatedAt: number;
}

/** Та же схема, что у `CloudSave`, но слот один на игрока — настройки, а не прогресс. */
export interface CloudSettings {
  data: unknown;
  revision: number;
  updatedAt: number;
}

export interface CloudFriend {
  username: string;
  displayName: string;
}

export interface LeaderboardEntry {
  username: string;
  displayName: string;
  /** Чем меньше, тем лучше — см. `minigameScore` в ядре. */
  score: number;
  achievedAt: number;
  isYou: boolean;
}

export interface LeaderboardResponse {
  entries: LeaderboardEntry[];
  yourRank: number | null;
}

export type LeaderboardScope = 'all' | 'friends';

/** Снимок боя с боссом для шаринга — не всё сохранение, только исход одного боя. */
export interface BattleShareInput {
  bossId: string;
  bossName: string;
  heroName: string;
  turn: number;
  heroHealth: number;
  heroMaxHealth: number;
  enemyHealth: number;
  enemyMaxHealth: number;
  log: string[];
}

export interface BattleShare extends BattleShareInput {
  id: string;
  sharedBy: string;
  createdAt: number;
}

/** Снимок активной колоды для шаринга — список id карт как есть, с повторами. */
export interface DeckShareInput {
  heroName: string;
  cards: string[];
}

export interface DeckShare extends DeckShareInput {
  id: string;
  sharedBy: string;
  createdAt: number;
}

const isCloudSave = (value: unknown): value is CloudSave =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Partial<CloudSave>).slot === 'number' &&
  typeof (value as Partial<CloudSave>).revision === 'number';

const isCloudSettings = (value: unknown): value is CloudSettings =>
  typeof value === 'object' && value !== null && typeof (value as Partial<CloudSettings>).revision === 'number';

/** Осознанный ответ сервера с ошибкой (401/404/400/409/500...). */
export class CloudApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: unknown = null,
  ) {
    super(message);
  }
}

/** Бэкенд не запущен или недоступен по сети — отличаем от ответа сервера, его может не быть вовсе. */
export class CloudUnavailableError extends Error {}

/** В облаке есть более новая версия слота — `cloud` отдана целиком, второго запроса не нужно. */
export class CloudConflictError extends Error {
  constructor(public readonly cloud: CloudSave) {
    super('сохранение в облаке изменилось на другом устройстве');
  }
}

/** То же самое для настроек (см. `CloudConflictError`). */
export class CloudSettingsConflictError extends Error {
  constructor(public readonly cloud: CloudSettings) {
    super('настройки в облаке изменились на другом устройстве');
  }
}

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    });
  } catch (error) {
    throw new CloudUnavailableError(error instanceof Error ? error.message : 'сеть недоступна');
  }

  // Обратный прокси (dev-proxy Vite, nginx...) отвечает так сам, когда бэкенд не поднят —
  // это недоступность инфраструктуры, а не осознанный ответ нашего сервера.
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    throw new CloudUnavailableError(`прокси вернул ${response.status}`);
  }

  if (response.status === 204) return undefined as T;
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      body !== null && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string'
        ? (body as { error: string }).error
        : `ошибка сервера (${response.status})`;
    throw new CloudApiError(message, response.status, body);
  }
  return body as T;
};

export const cloudApi = {
  register: (username: string, password: string, displayName: string): Promise<CloudPlayer> =>
    request('/auth/register', { method: 'POST', body: JSON.stringify({ username, password, displayName }) }),
  login: (username: string, password: string): Promise<CloudPlayer> =>
    request('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: (): Promise<void> => request('/auth/logout', { method: 'POST' }),
  me: (): Promise<CloudPlayer> => request('/auth/me'),

  listSaves: (): Promise<CloudSaveSummary[]> => request('/saves'),
  getSave: (slot: number): Promise<CloudSave> => request(`/saves/${slot}`),
  deleteSave: (slot: number): Promise<void> => request(`/saves/${slot}`, { method: 'DELETE' }),

  putSave: async (slot: number, data: unknown, knownRevision: number | null): Promise<CloudSave> => {
    try {
      return await request<CloudSave>(`/saves/${slot}`, {
        method: 'PUT',
        body: JSON.stringify({ data, knownRevision }),
      });
    } catch (error) {
      if (error instanceof CloudApiError && error.status === 409 && isCloudSave(error.body)) throw new CloudConflictError(error.body);
      throw error;
    }
  },

  getSettings: (): Promise<CloudSettings> => request('/settings'),
  putSettings: async (data: unknown, knownRevision: number | null): Promise<CloudSettings> => {
    try {
      return await request<CloudSettings>('/settings', { method: 'PUT', body: JSON.stringify({ data, knownRevision }) });
    } catch (error) {
      if (error instanceof CloudApiError && error.status === 409 && isCloudSettings(error.body)) throw new CloudSettingsConflictError(error.body);
      throw error;
    }
  },

  listFriends: (): Promise<CloudFriend[]> => request('/friends'),
  addFriend: (username: string): Promise<CloudFriend> =>
    request('/friends', { method: 'POST', body: JSON.stringify({ username }) }),
  removeFriend: (username: string): Promise<void> => request(`/friends/${encodeURIComponent(username)}`, { method: 'DELETE' }),

  putScore: (minigameId: string, score: number): Promise<{ score: number; achievedAt: number }> =>
    request(`/minigames/${encodeURIComponent(minigameId)}/score`, { method: 'PUT', body: JSON.stringify({ score }) }),
  leaderboard: (minigameId: string, scope: LeaderboardScope): Promise<LeaderboardResponse> =>
    request(`/minigames/${encodeURIComponent(minigameId)}/leaderboard?scope=${scope}`),

  createBattleShare: (input: BattleShareInput): Promise<{ id: string }> =>
    request('/shares', { method: 'POST', body: JSON.stringify(input) }),
  /** Публичный маршрут — читает кто угодно, даже без входа в аккаунт. */
  getBattleShare: (id: string): Promise<BattleShare> => request(`/shares/${encodeURIComponent(id)}`),

  createDeckShare: (input: DeckShareInput): Promise<{ id: string }> =>
    request('/deck-shares', { method: 'POST', body: JSON.stringify(input) }),
  /** Публичный маршрут — читает кто угодно, даже без входа в аккаунт. */
  getDeckShare: (id: string): Promise<DeckShare> => request(`/deck-shares/${encodeURIComponent(id)}`),
};
