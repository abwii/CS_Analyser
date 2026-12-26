-- player_stats only had a (demo_id, steamid) composite index, which
-- can't serve a plain "WHERE steamid = $1" filter efficiently (demo_id is
-- its leading column). Every player profile and match-history load does
-- exactly that filter (see players.loadProfile and
-- players.loadMatchPerformances), so without this index each one is a
-- sequential scan over the whole table.
CREATE INDEX player_stats_steamid_idx ON player_stats (steamid);
