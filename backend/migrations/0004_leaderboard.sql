-- Таблица рекордов мини-игр: лучший результат игрока по каждой мини-игре.
-- `score` — всегда «чем меньше, тем лучше» (см. `minigameScore` на фронтенде),
-- так что обновление строки всегда берёт минимум, а не последнее значение.
CREATE TABLE minigame_scores (
    player_id   UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    minigame_id TEXT        NOT NULL,
    score       BIGINT      NOT NULL,
    achieved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, minigame_id)
);

CREATE INDEX minigame_scores_leaderboard_idx ON minigame_scores (minigame_id, score);

-- Список «друзей» — однонаправленный: кого я добавил сам, без запроса подтверждения
-- с другой стороны (проще инфраструктуры уведомлений, которой пока нет).
CREATE TABLE friendships (
    player_id  UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    friend_id  UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, friend_id),
    CHECK (player_id <> friend_id)
);
