DROP TABLE alerts;
DROP TABLE worker_heartbeat;
DROP TRIGGER demo_uploads_time ON demo_uploads;
DROP FUNCTION time_demo_upload();
DROP INDEX demo_uploads_finished_at_idx;
ALTER TABLE demo_uploads
    DROP COLUMN queued_at,
    DROP COLUMN started_at,
    DROP COLUMN finished_at;
