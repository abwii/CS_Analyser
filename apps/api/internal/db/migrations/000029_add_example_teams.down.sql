CREATE OR REPLACE FUNCTION can_see_demo(BIGINT, BIGINT) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT $2 IS NULL OR EXISTS (
        SELECT 1
        FROM demo_access da
        JOIN team_members tm ON tm.team_id = da.team_id
        WHERE da.demo_id = $1 AND tm.steamid = $2 AND tm.role IS NOT NULL
    )
$$;

DROP FUNCTION has_demo_access;

ALTER TABLE teams DROP COLUMN example;
