-- round_seconds counts from the end of the freeze time. NULL on demos parsed
-- before these columns existed: whatever needs them skips those rows.
ALTER TABLE player_positions
    ADD COLUMN round_seconds DOUBLE PRECISION,
    ADD COLUMN callout TEXT;
