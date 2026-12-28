-- A member with a role can open the team's pages; without one, they are only
-- a name in the roster, used to recognise the team in demos.
ALTER TABLE team_members ADD COLUMN role TEXT CHECK (role IN ('captain', 'coach', 'player'));

-- An opponent followed by a team belongs to it: only that team sees it. Two
-- teams may follow the same opponent under the same name.
ALTER TABLE teams ADD COLUMN owner_team_id BIGINT REFERENCES teams (id) ON DELETE CASCADE;
ALTER TABLE teams DROP CONSTRAINT teams_name_key;
CREATE UNIQUE INDEX teams_owner_name_idx ON teams (coalesce(owner_team_id, 0), name);

-- Teams that can see a demo. Demos already stored are shared with nobody: an
-- administrator decides, since the roster of an opponent is not a permission.
CREATE TABLE demo_access (
    demo_id BIGINT NOT NULL REFERENCES demos (id) ON DELETE CASCADE,
    team_id BIGINT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (demo_id, team_id)
);

CREATE INDEX demo_access_team_id_idx ON demo_access (team_id);

ALTER TABLE demo_uploads ADD COLUMN team_id BIGINT REFERENCES teams (id) ON DELETE SET NULL;

CREATE TABLE team_invites (
    -- SHA-256 of the token in the link, so that reading the table is not
    -- enough to join a team.
    token_hash TEXT PRIMARY KEY,
    team_id BIGINT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('captain', 'coach', 'player')),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Choices of the players themselves. No row means a private profile.
CREATE TABLE player_settings (
    steamid BIGINT PRIMARY KEY,
    profile_public BOOLEAN NOT NULL DEFAULT false
);

-- Whether someone can see a demo through one of their teams. A null steamid
-- stands for an administrator, who sees everything.
CREATE FUNCTION can_see_demo(BIGINT, BIGINT) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT $2 IS NULL OR EXISTS (
        SELECT 1
        FROM demo_access da
        JOIN team_members tm ON tm.team_id = da.team_id
        WHERE da.demo_id = $1 AND tm.steamid = $2 AND tm.role IS NOT NULL
    )
$$;

-- Teams of different owners may now tag the same side of a demo.
ALTER TABLE demo_teams DROP CONSTRAINT demo_teams_demo_id_team_number_key;

-- Same as before, except that a manual tag only replaces what is detected for
-- teams of the same owner.
CREATE OR REPLACE VIEW demo_team_affiliations AS
SELECT demo_id, team_id, team_number::int AS team_number, 'manual' AS source
FROM demo_teams
UNION ALL
SELECT matched.demo_id, matched.team_id, matched.team_number, 'roster' AS source
FROM (
    SELECT d.id AS demo_id, tm.team_id, (p.value ->> 'team_number')::int AS team_number
    FROM demos d
    CROSS JOIN LATERAL jsonb_array_elements(d.players) AS p (value)
    JOIN team_members tm ON tm.steamid = (p.value ->> 'steamid')::bigint
    WHERE (p.value ->> 'team_number')::int IN (2, 3)
    GROUP BY d.id, tm.team_id, (p.value ->> 'team_number')::int
    HAVING count(*) >= 3
) AS matched
JOIN teams t ON t.id = matched.team_id
WHERE NOT EXISTS (
    SELECT 1
    FROM demo_teams manual
    JOIN teams other ON other.id = manual.team_id
    WHERE manual.demo_id = matched.demo_id
      AND (manual.team_id = matched.team_id
        OR (manual.team_number = matched.team_number AND other.owner_team_id IS NOT DISTINCT FROM t.owner_team_id))
);
