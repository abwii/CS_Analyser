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
WHERE NOT EXISTS (
    SELECT 1
    FROM demo_teams manual
    WHERE manual.demo_id = matched.demo_id
      AND (manual.team_id = matched.team_id OR manual.team_number = matched.team_number)
);
DELETE FROM teams WHERE owner_team_id IS NOT NULL;
DELETE FROM demo_teams a USING demo_teams b
    WHERE a.demo_id = b.demo_id AND a.team_number = b.team_number AND a.team_id > b.team_id;
ALTER TABLE demo_teams ADD CONSTRAINT demo_teams_demo_id_team_number_key UNIQUE (demo_id, team_number);
DROP FUNCTION IF EXISTS can_see_demo(BIGINT, BIGINT);
DROP TABLE IF EXISTS player_settings;
DROP TABLE IF EXISTS team_invites;
ALTER TABLE demo_uploads DROP COLUMN IF EXISTS team_id;
DROP TABLE IF EXISTS demo_access;
DROP INDEX IF EXISTS teams_owner_name_idx;
ALTER TABLE teams DROP COLUMN IF EXISTS owner_team_id;
ALTER TABLE teams ADD CONSTRAINT teams_name_key UNIQUE (name);
ALTER TABLE team_members DROP COLUMN IF EXISTS role;
