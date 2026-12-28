DROP TABLE IF EXISTS demo_uploads;
ALTER TABLE demos
    DROP COLUMN IF EXISTS fingerprint,
    DROP COLUMN IF EXISTS match_type,
    DROP COLUMN IF EXISTS played_at;
