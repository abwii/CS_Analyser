-- The original file of a demo is only needed to process it again. It can go
-- before the demo does.
ALTER TABLE demos ADD COLUMN file_added_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE demos ADD COLUMN file_deleted_at TIMESTAMPTZ;
UPDATE demos SET file_added_at = created_at;
CREATE INDEX demos_file_added_idx ON demos (file_added_at) WHERE file_deleted_at IS NULL;
