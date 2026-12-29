-- How a grenade was thrown, to do it again. NULL for the demos processed
-- before, and when the player threw it on the way down from somewhere.
ALTER TABLE demo_grenades
    ADD COLUMN throw_style TEXT CHECK (throw_style IN ('stand', 'run', 'jump', 'run_jump')),
    -- Left button, both, or right one. NULL when the grenade was not seen flying.
    ADD COLUMN throw_strength TEXT CHECK (throw_strength IN ('full', 'medium', 'light')),
    ADD COLUMN crouched BOOLEAN,
    -- Where the player stood before running or jumping.
    ADD COLUMN from_x DOUBLE PRECISION,
    ADD COLUMN from_y DOUBLE PRECISION,
    ADD COLUMN from_z DOUBLE PRECISION,
    -- Whether they stood still there.
    ADD COLUMN steady BOOLEAN,
    ADD COLUMN pitch DOUBLE PRECISION,
    ADD COLUMN yaw DOUBLE PRECISION;
