/**
 * «Вызов дня»: какая мини-игра сегодня и с каким сидом ГПСЧ — одно и то же для всех игроков
 * в этот день, независимо от часового пояса и момента запроса. Чистые функции от даты —
 * ни ввода-вывода, ни случайности после подстановки даты.
 */

/** Дата как YYYY-MM-DD в UTC. */
export const dailyKey = (date: Date): string => date.toISOString().slice(0, 10);

/** Детерминированный хэш строки в неотрицательное 32-битное число (FNV-1a). */
const hashString = (value: string): number => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

/**
 * Какая мини-игра сегодня. Сортирует id сама — так два места в коде, вызвавшие её с одним
 * и тем же набором id в разном порядке (например, из `Object.keys` без явной сортировки),
 * всё равно сойдутся на одном и том же выборе.
 */
export const dailyMinigameId = (date: Date, minigameIds: readonly string[]): string => {
  const sorted = [...minigameIds].sort();
  const id = sorted[hashString(`${dailyKey(date)}:minigame`) % sorted.length];
  if (id === undefined) throw new Error('нет ни одной мини-игры для «Вызова дня»');
  return id;
};

/** Сид ГПСЧ мини-игры на сегодня — тоже общий, чтобы расклад/спавны совпадали у всех. */
export const dailySeed = (date: Date): number => hashString(`${dailyKey(date)}:seed`);

/** Id для таблицы рекордов на бэкенде — отдельная от обычных рекордов мини-игр. */
export const dailyLeaderboardId = (date: Date): string => `daily_${dailyKey(date).replaceAll('-', '')}`;
