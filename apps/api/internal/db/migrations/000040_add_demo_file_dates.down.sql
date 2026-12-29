DROP INDEX demos_file_added_idx;
ALTER TABLE demos DROP COLUMN file_deleted_at;
ALTER TABLE demos DROP COLUMN file_added_at;
