ALTER TABLE competitive_maps
    ADD COLUMN image_key TEXT,
    ADD COLUMN image_content_type TEXT,
    ADD COLUMN bounds_min_x DOUBLE PRECISION,
    ADD COLUMN bounds_max_x DOUBLE PRECISION,
    ADD COLUMN bounds_min_y DOUBLE PRECISION,
    ADD COLUMN bounds_max_y DOUBLE PRECISION;
