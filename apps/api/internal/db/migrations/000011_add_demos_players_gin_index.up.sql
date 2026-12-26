-- players.findPlayerNameAndMap runs "WHERE players @> $1::jsonb" against
-- demos.players on every player profile load (cache miss), with no index
-- to back it - a full scan + JSONB containment check on every demos row.
-- A GIN index on the column is the standard way to make jsonb @> fast.
CREATE INDEX demos_players_gin_idx ON demos USING GIN (players);
