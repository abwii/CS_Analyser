DROP FUNCTION team_demos(BIGINT, BIGINT, TEXT[], TEXT, BIGINT, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER);
DROP TRIGGER demo_uploads_season ON demo_uploads;
DROP FUNCTION file_demo_in_season();
ALTER TABLE demo_uploads DROP COLUMN season_id;
ALTER TABLE team_matches DROP COLUMN season_id;
DROP TABLE demo_seasons;
DROP TABLE seasons;
