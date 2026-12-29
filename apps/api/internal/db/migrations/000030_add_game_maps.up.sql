-- What the game itself says of a map, kept apart from what an administrator
-- uploads or calibrates, which comes first.
CREATE TABLE game_maps (
    name TEXT PRIMARY KEY,
    -- World coordinates of the upper left corner of the radar image, and world
    -- units per pixel. NULL when the game does not place the map on its radar.
    pos_x DOUBLE PRECISION,
    pos_y DOUBLE PRECISION,
    scale DOUBLE PRECISION,
    -- Altitude under which the lower level starts, on a map with two levels.
    lower_below DOUBLE PRECISION,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE game_map_images (
    map_name TEXT NOT NULL REFERENCES game_maps (name) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('radar', 'lower', 'photo')),
    image_key TEXT NOT NULL,
    content_type TEXT NOT NULL,
    -- Changes with the image, so that a browser never keeps an old one.
    version TEXT NOT NULL,
    -- Given back to the source, which then only sends an image that changed.
    source_path TEXT NOT NULL,
    source_etag TEXT NOT NULL,
    PRIMARY KEY (map_name, kind)
);
