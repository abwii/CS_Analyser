-- How a player aims in a round. Empty for a demo processed before, or when it
-- is not precise enough to tell.
ALTER TABLE demo_player_rounds
    ADD COLUMN bursts INTEGER,
    ADD COLUMN still_bursts INTEGER,
    ADD COLUMN sights INTEGER,
    ADD COLUMN level_sights INTEGER;
