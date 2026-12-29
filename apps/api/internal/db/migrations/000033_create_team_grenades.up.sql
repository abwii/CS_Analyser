-- Grenades a team wants to know. Each one is copied from a demo, so that it
-- outlives it.
CREATE TABLE team_grenades (
    id BIGSERIAL PRIMARY KEY,
    team_id BIGINT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    map_name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('smoke', 'flash', 'he', 'molotov')),
    side TEXT NOT NULL CHECK (side IN ('t', 'ct')),
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    throw_style TEXT NOT NULL,
    throw_strength TEXT,
    crouched BOOLEAN NOT NULL,
    steady BOOLEAN NOT NULL,
    from_x DOUBLE PRECISION NOT NULL,
    from_y DOUBLE PRECISION NOT NULL,
    from_z DOUBLE PRECISION NOT NULL,
    from_callout TEXT NOT NULL DEFAULT '',
    pitch DOUBLE PRECISION NOT NULL,
    yaw DOUBLE PRECISION NOT NULL,
    landed_x DOUBLE PRECISION NOT NULL,
    landed_y DOUBLE PRECISION NOT NULL,
    landed_z DOUBLE PRECISION NOT NULL,
    landed_callout TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX team_grenades_team_id_idx ON team_grenades (team_id, map_name);
