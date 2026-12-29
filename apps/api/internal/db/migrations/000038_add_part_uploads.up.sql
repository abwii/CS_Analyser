-- Demos being sent in parts, so that a cut connection only loses the part on its way.
CREATE TABLE part_uploads (
    -- Random, so that nobody can guess the upload of someone else.
    id TEXT PRIMARY KEY,
    -- Null for an administrator.
    steamid BIGINT,
    s3_bucket TEXT NOT NULL,
    s3_key TEXT NOT NULL,
    s3_upload_id TEXT NOT NULL,
    part_count INTEGER NOT NULL,
    file_name TEXT NOT NULL,
    played_at TIMESTAMPTZ NOT NULL,
    match_type TEXT NOT NULL,
    team_id BIGINT REFERENCES teams (id) ON DELETE SET NULL,
    season_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ
);
CREATE INDEX part_uploads_created_idx ON part_uploads (created_at);

CREATE TABLE part_upload_parts (
    upload_id TEXT NOT NULL REFERENCES part_uploads (id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    etag TEXT NOT NULL,
    PRIMARY KEY (upload_id, number)
);
