-- played_at and match_type come from the person who uploads the demo: the file
-- itself holds neither. Demos already stored keep their processing date.
ALTER TABLE demos
    ADD COLUMN played_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN match_type TEXT NOT NULL DEFAULT 'official' CHECK (match_type IN ('official', 'scrim', 'matchmaking')),
    -- SHA-256 of the unpacked demo. Null until a demo is processed again.
    ADD COLUMN fingerprint TEXT UNIQUE;

UPDATE demos SET played_at = created_at;

-- One row per file sent, kept when it fails so that the reason can be shown.
CREATE TABLE demo_uploads (
    id BIGSERIAL PRIMARY KEY,
    s3_bucket TEXT NOT NULL,
    s3_key TEXT NOT NULL,
    file_name TEXT NOT NULL,
    played_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    match_type TEXT NOT NULL DEFAULT 'official' CHECK (match_type IN ('official', 'scrim', 'matchmaking')),
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'processed', 'duplicate', 'failed')),
    error TEXT,
    -- The demo made from the file, or the existing one when it is a duplicate.
    demo_id BIGINT REFERENCES demos (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (s3_bucket, s3_key)
);

CREATE INDEX demo_uploads_demo_id_idx ON demo_uploads (demo_id);
