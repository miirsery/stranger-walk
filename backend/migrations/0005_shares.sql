-- Снимок боя с боссом для шаринга — не раскрывает сохранение целиком, только исход
-- одного боя (имена, итоговое здоровье, число ходов и текстовый лог). Публично читается
-- без входа в аккаунт — ссылку открывают те, у кого аккаунта может и не быть.
CREATE TABLE battle_shares (
    id              TEXT        PRIMARY KEY,
    player_id       UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    boss_id         TEXT        NOT NULL,
    boss_name       TEXT        NOT NULL,
    hero_name       TEXT        NOT NULL,
    turn            INT         NOT NULL,
    hero_health     INT         NOT NULL,
    hero_max_health INT         NOT NULL,
    enemy_health    INT         NOT NULL,
    enemy_max_health INT        NOT NULL,
    log             TEXT[]      NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
