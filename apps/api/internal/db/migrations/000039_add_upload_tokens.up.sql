-- What the program that watches a folder signs in with. It can only send demos,
-- for one team.
CREATE TABLE upload_tokens (
    id BIGSERIAL PRIMARY KEY,
    -- Null for an administrator.
    steamid BIGINT,
    name TEXT NOT NULL,
    -- The token itself is shown once and never stored.
    token_hash BYTEA NOT NULL UNIQUE,
    team_id BIGINT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    match_type TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ
);
CREATE INDEX upload_tokens_steamid_idx ON upload_tokens (steamid);
