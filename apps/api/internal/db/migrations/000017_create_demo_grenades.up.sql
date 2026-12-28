-- Grenades thrown in the rounds that count. Times are in seconds since the end
-- of the freeze time. The thrown_ columns are NULL when the grenade fell from
-- the hand of a dying player, the landed_ ones when it never went off.
CREATE TABLE demo_grenades (
    demo_id BIGINT NOT NULL REFERENCES demos (id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    round INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('smoke', 'flash', 'he', 'molotov')),
    steamid BIGINT NOT NULL,
    team TEXT NOT NULL CHECK (team IN ('attack', 'defense')),
    thrown_seconds DOUBLE PRECISION,
    thrown_x DOUBLE PRECISION,
    thrown_y DOUBLE PRECISION,
    thrown_z DOUBLE PRECISION,
    thrown_callout TEXT,
    landed_seconds DOUBLE PRECISION,
    landed_x DOUBLE PRECISION,
    landed_y DOUBLE PRECISION,
    landed_z DOUBLE PRECISION,
    landed_callout TEXT,
    -- Health taken from enemies.
    damage INTEGER NOT NULL,
    PRIMARY KEY (demo_id, number)
);

CREATE INDEX demo_grenades_steamid_idx ON demo_grenades (steamid);

CREATE TABLE demo_grenade_blinds (
    demo_id BIGINT NOT NULL,
    number INTEGER NOT NULL,
    steamid BIGINT NOT NULL,
    seconds DOUBLE PRECISION NOT NULL,
    enemy BOOLEAN NOT NULL,
    PRIMARY KEY (demo_id, number, steamid),
    FOREIGN KEY (demo_id, number) REFERENCES demo_grenades (demo_id, number) ON DELETE CASCADE
);
