import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudConflictError, CloudUnavailableError, cloudApi } from './cloudApi';

const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('cloudApi', () => {
  it('возвращает распарсенное тело при успешном ответе', async () => {
    const player = { id: '1', username: 'hero', displayName: 'Герой' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, player)));

    await expect(cloudApi.me()).resolves.toEqual(player);
  });

  it('оборачивает сетевой сбой в CloudUnavailableError, не трогая саму игру', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    );

    await expect(cloudApi.me()).rejects.toBeInstanceOf(CloudUnavailableError);
  });

  it('считает ответ обратного прокси (502/503/504) недоступностью, а не ошибкой сервера', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Bad Gateway', { status: 502 })));

    await expect(cloudApi.me()).rejects.toBeInstanceOf(CloudUnavailableError);
  });

  it('читает сообщение об ошибке из тела ответа', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(401, { error: 'нужно войти в аккаунт' })));

    await expect(cloudApi.me()).rejects.toMatchObject({ message: 'нужно войти в аккаунт', status: 401 });
  });

  it('превращает 409 от putSave в CloudConflictError с содержимым облака', async () => {
    const cloud = { slot: 0, data: { levelId: 'fields' }, revision: 3, updatedAt: 1_767_225_600_000 };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(409, cloud)));

    const error = await cloudApi.putSave(0, { levelId: 'castle' }, 2).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(CloudConflictError);
    expect((error as CloudConflictError).cloud).toEqual(cloud);
  });

  it('отправляет результат мини-игры и возвращает текущий лучший счёт', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { score: 1200, achievedAt: 1_767_225_600_000 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(cloudApi.putScore('harvest', 1500)).resolves.toEqual({ score: 1200, achievedAt: 1_767_225_600_000 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/minigames/harvest/score');
    expect(init.method).toBe('PUT');
  });

  it('читает таблицу рекордов с учётом области видимости', async () => {
    const response = { entries: [{ username: 'hero', displayName: 'Герой', score: 900, achievedAt: 1, isYou: true }], yourRank: 1 };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, response));
    vi.stubGlobal('fetch', fetchMock);

    await expect(cloudApi.leaderboard('harvest', 'friends')).resolves.toEqual(response);
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toContain('/minigames/harvest/leaderboard?scope=friends');
  });

  it('добавляет друга по имени для входа', async () => {
    const friend = { username: 'ally', displayName: 'Союзник' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, friend)));

    await expect(cloudApi.addFriend('ally')).resolves.toEqual(friend);
  });

  it('читает «игрок не найден» при добавлении друга как обычную ошибку сервера', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(404, { error: 'игрок с таким именем для входа не найден' })));

    await expect(cloudApi.addFriend('ghost')).rejects.toMatchObject({ status: 404 });
  });

  it('создаёт ссылку на снимок боя и возвращает её id', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { id: 'abc123' }));
    vi.stubGlobal('fetch', fetchMock);
    const input = {
      bossId: 'keeper',
      bossName: 'Хранитель',
      heroName: 'Странник',
      turn: 12,
      heroHealth: 8,
      heroMaxHealth: 30,
      enemyHealth: 0,
      enemyMaxHealth: 60,
      log: ['Победитель: Странник'],
    };

    await expect(cloudApi.createBattleShare(input)).resolves.toEqual({ id: 'abc123' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/shares');
    expect(init.method).toBe('POST');
  });

  it('читает снимок боя по ссылке без входа в аккаунт', async () => {
    const share = {
      id: 'abc123',
      bossId: 'keeper',
      bossName: 'Хранитель',
      heroName: 'Странник',
      turn: 12,
      heroHealth: 8,
      heroMaxHealth: 30,
      enemyHealth: 0,
      enemyMaxHealth: 60,
      log: ['Победитель: Странник'],
      sharedBy: 'Герой',
      createdAt: 1_767_225_600_000,
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, share)));

    await expect(cloudApi.getBattleShare('abc123')).resolves.toEqual(share);
  });

  it('ссылка на несуществующий снимок — обычная ошибка 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(404, { error: 'ссылка не найдена' })));

    await expect(cloudApi.getBattleShare('missing')).rejects.toMatchObject({ status: 404 });
  });

  it('создаёт ссылку на снимок колоды и возвращает её id', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { id: 'deck123' }));
    vi.stubGlobal('fetch', fetchMock);
    const input = { heroName: 'Странник', cards: ['squire', 'squire', 'archer'] };

    await expect(cloudApi.createDeckShare(input)).resolves.toEqual({ id: 'deck123' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/deck-shares');
    expect(init.method).toBe('POST');
  });

  it('читает снимок колоды по ссылке без входа в аккаунт', async () => {
    const share = {
      id: 'deck123',
      heroName: 'Странник',
      cards: ['squire', 'squire', 'archer'],
      sharedBy: 'Герой',
      createdAt: 1_767_225_600_000,
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, share)));

    await expect(cloudApi.getDeckShare('deck123')).resolves.toEqual(share);
  });

  it('ссылка на несуществующий снимок колоды — обычная ошибка 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(404, { error: 'ссылка не найдена' })));

    await expect(cloudApi.getDeckShare('missing')).rejects.toMatchObject({ status: 404 });
  });
});
