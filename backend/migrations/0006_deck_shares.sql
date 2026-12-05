CREATE TABLE deck_shares (
    id         TEXT        PRIMARY KEY,
    player_id  UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    hero_name  TEXT        NOT NULL,
    cards      TEXT[]      NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
