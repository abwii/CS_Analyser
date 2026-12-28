-- Matches a team prepares.
CREATE TABLE team_matches (
    id BIGSERIAL PRIMARY KEY,
    team_id BIGINT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    opponent_id BIGINT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    scheduled_at TIMESTAMPTZ NOT NULL,
    format TEXT NOT NULL CHECK (format IN ('BO1', 'BO3')),
    veto_order TEXT NOT NULL CHECK (veto_order IN ('alternate', 'esl', 'major')),
    -- Whether the team makes the first move of the veto.
    starts_veto BOOLEAN NOT NULL,
    -- Maps to play, in order. Empty until they are known.
    maps TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (team_id <> opponent_id)
);

CREATE INDEX team_matches_team_id_idx ON team_matches (team_id, scheduled_at DESC);

CREATE TABLE team_match_instructions (
    match_id BIGINT NOT NULL REFERENCES team_matches (id) ON DELETE CASCADE,
    side TEXT NOT NULL CHECK (side IN ('t', 'ct')),
    position SMALLINT NOT NULL CHECK (position BETWEEN 1 AND 3),
    text TEXT NOT NULL,
    -- Told after the match. NULL until then.
    followed BOOLEAN,
    PRIMARY KEY (match_id, side, position)
);
