-- Where a team wants its messages on Discord, and which ones.
CREATE TABLE team_discord (
    team_id BIGINT PRIMARY KEY REFERENCES teams (id) ON DELETE CASCADE,
    -- Whoever has the address can write in the channel: it is never shown again.
    webhook_url TEXT NOT NULL,
    demos BOOLEAN NOT NULL DEFAULT true,
    matches BOOLEAN NOT NULL DEFAULT true,
    notes BOOLEAN NOT NULL DEFAULT true,
    -- Nothing older than this is sent.
    since TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Set when Discord no longer accepts the address. Nothing is sent until the
    -- captain gives another one.
    refused BOOLEAN NOT NULL DEFAULT false
);

-- What was sent or tried, so that nothing is sent twice.
CREATE TABLE team_discord_messages (
    team_id BIGINT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('demo', 'match', 'notes')),
    -- The demo, the match or the week it is about.
    subject TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 1,
    tried_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at TIMESTAMPTZ,
    PRIMARY KEY (team_id, kind, subject)
);
