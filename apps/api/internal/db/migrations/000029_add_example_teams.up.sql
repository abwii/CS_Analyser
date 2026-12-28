-- A team whose space anyone signed in can look at, to try the application.
ALTER TABLE teams ADD COLUMN example BOOLEAN NOT NULL DEFAULT false,
    ADD CONSTRAINT teams_example_check CHECK (NOT example OR owner_team_id IS NULL);

-- What can_see_demo was: the demos of the teams someone belongs to.
CREATE FUNCTION has_demo_access(BIGINT, BIGINT) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT $2 IS NULL OR EXISTS (
        SELECT 1
        FROM demo_access da
        JOIN team_members tm ON tm.team_id = da.team_id
        WHERE da.demo_id = $1 AND tm.steamid = $2 AND tm.role IS NOT NULL
    )
$$;

CREATE OR REPLACE FUNCTION can_see_demo(BIGINT, BIGINT) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT has_demo_access($1, $2) OR EXISTS (
        SELECT 1 FROM demo_access da JOIN teams t ON t.id = da.team_id WHERE da.demo_id = $1 AND t.example
    )
$$;
