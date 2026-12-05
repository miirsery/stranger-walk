-- Облачные сохранения: по одной строке на (игрок, слот) — слоты те же, что во фронтенде (0..2).
-- `revision` — оптимистическая блокировка: клиент присылает последнюю известную ему версию,
-- несовпадение с текущей значит, что слот изменили с другого устройства после последней
-- синхронизации, и выбор (какую версию оставить) отдаётся игроку.
CREATE TABLE saves (
    player_id  UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    slot       SMALLINT    NOT NULL CHECK (slot BETWEEN 0 AND 2),
    data       JSONB       NOT NULL,
    revision   BIGINT      NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, slot)
);
