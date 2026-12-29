-- When each step of a demo started. A demo sent before this one has none.
ALTER TABLE demo_uploads
    ADD COLUMN queued_at TIMESTAMPTZ,
    ADD COLUMN started_at TIMESTAMPTZ,
    ADD COLUMN finished_at TIMESTAMPTZ;
CREATE INDEX demo_uploads_finished_at_idx ON demo_uploads (finished_at);

CREATE FUNCTION time_demo_upload() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'queued' THEN
        -- Another attempt after a problem: it has been waiting since the first.
        IF TG_OP = 'INSERT' OR OLD.status <> 'processing' OR OLD.queued_at IS NULL THEN
            NEW.queued_at = now();
        END IF;
        NEW.finished_at = NULL;
    ELSIF NEW.status = 'processing' THEN
        NEW.started_at = now();
        NEW.finished_at = NULL;
    ELSIF TG_OP = 'INSERT' OR OLD.status IN ('queued', 'processing') THEN
        NEW.finished_at = now();
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER demo_uploads_time BEFORE INSERT OR UPDATE OF status ON demo_uploads
    FOR EACH ROW EXECUTE FUNCTION time_demo_upload();

-- The worker writes here every minute.
CREATE TABLE worker_heartbeat (
    only_one BOOLEAN PRIMARY KEY DEFAULT true CHECK (only_one),
    seen_at TIMESTAMPTZ NOT NULL
);

-- What is wrong now, and whether someone was told.
CREATE TABLE alerts (
    kind TEXT PRIMARY KEY CHECK (kind IN ('worker_stopped', 'queue_stuck', 'many_failures')),
    since TIMESTAMPTZ NOT NULL DEFAULT now(),
    told_at TIMESTAMPTZ
);
