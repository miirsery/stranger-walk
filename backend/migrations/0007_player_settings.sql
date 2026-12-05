CREATE TABLE player_settings (
    player_id  UUID        PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    data       JSONB       NOT NULL,
    revision   BIGINT      NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
