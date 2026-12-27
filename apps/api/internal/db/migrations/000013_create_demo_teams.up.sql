-- Manual affiliation of a demo's side to a team. team_number is the side the
-- team ended the match on (2 = T, 3 = CT), like demos.players[].team_number.
CREATE TABLE demo_teams (
    demo_id BIGINT NOT NULL REFERENCES demos (id) ON DELETE CASCADE,
    team_id BIGINT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    team_number SMALLINT NOT NULL CHECK (team_number IN (2, 3)),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (demo_id, team_id),
    UNIQUE (demo_id, team_number)
);

CREATE INDEX demo_teams_team_id_idx ON demo_teams (team_id);

-- Which team played which side of a demo: manual tags first, otherwise any
-- team with at least 3 of its members on that side. Derived rather than
-- stored, so editing a roster applies to past demos right away.
CREATE VIEW demo_team_affiliations AS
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
WHERE NOT EXISTS (
    SELECT 1
    FROM demo_teams manual
    WHERE manual.demo_id = matched.demo_id
      AND (manual.team_id = matched.team_id OR manual.team_number = matched.team_number)
);
