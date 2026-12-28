-- Keep the map if someone has set it up since.
DELETE FROM competitive_maps WHERE name = 'de_cache' AND image_key IS NULL AND bounds_min_x IS NULL;
