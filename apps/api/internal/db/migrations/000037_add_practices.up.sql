CREATE TABLE practices (
    id BIGSERIAL PRIMARY KEY,
    team_id BIGINT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    scheduled_at TIMESTAMPTZ NOT NULL,
    -- Often a team met once, which is not followed as an opponent.
    opponent TEXT NOT NULL DEFAULT '',
    map_name TEXT NOT NULL DEFAULT '',
    goal TEXT NOT NULL DEFAULT '',
    -- What tells whether the goal was reached: a measure of the team, or empty.
    measure TEXT NOT NULL DEFAULT '',
    -- The parts of the practice, in order, with the strats to play.
    program JSONB NOT NULL DEFAULT '[]',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX practices_team_idx ON practices (team_id, scheduled_at DESC);

CREATE TABLE practice_presence (
    practice_id BIGINT NOT NULL REFERENCES practices (id) ON DELETE CASCADE,
    steamid BIGINT NOT NULL,
    answer TEXT NOT NULL CHECK (answer IN ('yes', 'maybe', 'no')),
    PRIMARY KEY (practice_id, steamid)
);
