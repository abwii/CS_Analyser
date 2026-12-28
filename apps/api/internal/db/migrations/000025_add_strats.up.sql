-- The strat book of a team. What an opponent plays is kept in the book of that
-- opponent, which belongs to the team that follows it.
CREATE TABLE strats (
    id BIGSERIAL PRIMARY KEY,
    team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    map_name TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('t', 'ct')),
    type TEXT NOT NULL CHECK (type IN ('default', 'execute', 'split', 'rush', 'fake', 'retake', 'anti_eco')),
    -- NULL for any buy.
    buy TEXT CHECK (buy IN ('pistol', 'eco', 'force', 'full')),
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    -- What each player does, with places, times and grenades.
    roles JSONB NOT NULL DEFAULT '[]',
    -- The round it was written from, if any.
    source_demo_id BIGINT REFERENCES demos(id) ON DELETE SET NULL,
    source_round INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX strats_team_idx ON strats (team_id, map_name, side);
