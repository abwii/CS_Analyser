ALTER TABLE competitive_maps
    DROP COLUMN lower_image_key,
    DROP COLUMN lower_image_content_type;
ALTER TABLE demo_rounds
    DROP COLUMN replay_offset,
    DROP COLUMN replay_length;
ALTER TABLE demos DROP COLUMN replay_key;
