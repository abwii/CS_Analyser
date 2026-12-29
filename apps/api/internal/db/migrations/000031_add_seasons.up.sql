-- A competition over some dates, such as a league season or a tournament.
CREATE TABLE seasons (
    id BIGSERIAL PRIMARY KEY,
    team_id BIGINT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    competition TEXT NOT NULL,
    -- Tells one season of a competition from another. Empty for a single event.
    name TEXT NOT NULL DEFAULT '',
    starts_on DATE NOT NULL,
    ends_on DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (ends_on >= starts_on),
    UNIQUE (team_id, competition, name)
);

CREATE TABLE demo_seasons (
    demo_id BIGINT NOT NULL REFERENCES demos (id) ON DELETE CASCADE,
    season_id BIGINT NOT NULL REFERENCES seasons (id) ON DELETE CASCADE,
    PRIMARY KEY (demo_id, season_id)
);

CREATE INDEX demo_seasons_season_id_idx ON demo_seasons (season_id);

ALTER TABLE team_matches ADD COLUMN season_id BIGINT REFERENCES seasons (id) ON DELETE SET NULL;
ALTER TABLE demo_uploads ADD COLUMN season_id BIGINT REFERENCES seasons (id) ON DELETE SET NULL;

-- A file sent for a season puts its demo there, whether it is new or already
-- known. Only the first time: a demo taken out of a season stays out when it
-- is processed again.
CREATE FUNCTION file_demo_in_season() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO demo_seasons (demo_id, season_id) VALUES (NEW.demo_id, NEW.season_id) ON CONFLICT DO NOTHING;
    RETURN NULL;
END
$$;

CREATE TRIGGER demo_uploads_season AFTER UPDATE OF demo_id ON demo_uploads
    FOR EACH ROW WHEN (OLD.demo_id IS NULL AND NEW.demo_id IS NOT NULL AND NEW.season_id IS NOT NULL)
    EXECUTE FUNCTION file_demo_in_season();

-- The demos behind the numbers of a team, with the side it ended each on.
-- viewer is the second argument of can_see_demo. An empty map, a NULL or a 0
-- leave the matching condition out.
CREATE FUNCTION team_demos(
    team BIGINT, viewer BIGINT, types TEXT[], map TEXT, season BIGINT, since TIMESTAMPTZ, before TIMESTAMPTZ, latest INTEGER
) RETURNS TABLE (demo_id BIGINT, team_number SMALLINT) LANGUAGE sql STABLE AS $$
    SELECT id, number
    FROM (
        SELECT d.id, a.team_number AS number, dense_rank() OVER (ORDER BY d.played_at DESC, d.id DESC) AS place
        FROM demo_team_affiliations a
        JOIN demos d ON d.id = a.demo_id
        WHERE a.team_id = $1 AND can_see_demo(d.id, $2) AND d.match_type = ANY($3) AND ($4 = '' OR d.map_name = $4)
            AND ($5 IS NULL OR EXISTS (SELECT 1 FROM demo_seasons s WHERE s.demo_id = d.id AND s.season_id = $5))
            AND ($6 IS NULL OR d.played_at >= $6) AND ($7 IS NULL OR d.played_at < $7)
    ) AS found
    WHERE $8 = 0 OR place <= $8
$$;
