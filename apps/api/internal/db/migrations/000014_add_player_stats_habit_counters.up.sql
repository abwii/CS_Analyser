-- Raw counts behind the habit rules. NULL on demos parsed before these
-- columns existed: rules that need them skip those matches.
ALTER TABLE player_stats
    ADD COLUMN rounds INTEGER,
    ADD COLUMN deaths INTEGER,
    ADD COLUMN traded_deaths INTEGER,
    ADD COLUMN opening_kills INTEGER,
    ADD COLUMN opening_deaths INTEGER;
