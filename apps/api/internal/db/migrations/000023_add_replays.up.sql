-- One file per demo, next to it in storage, with the rounds one after the other.
ALTER TABLE demos ADD COLUMN replay_key TEXT;
ALTER TABLE demo_rounds
    ADD COLUMN replay_offset INTEGER,
    ADD COLUMN replay_length INTEGER;

-- Some maps have a level under another: each needs its own radar image.
ALTER TABLE competitive_maps
    ADD COLUMN lower_image_key TEXT,
    ADD COLUMN lower_image_content_type TEXT;
