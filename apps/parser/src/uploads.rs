use crate::error::BoxError;
use crate::queue::UploadMessage;
use sha2::{Digest, Sha256};
use sqlx::{PgExecutor, PgPool};

/// Progress of an uploaded file, shown to the person who sent it.
#[derive(Debug, PartialEq)]
pub enum Status {
    /// Waiting for another attempt after a passing problem.
    Queued { last_error: String },
    Processing,
    Processed { demo_id: i64 },
    /// The same demo was already stored.
    Duplicate { demo_id: i64 },
    Failed { reason: String },
}

impl Status {
    pub fn damaged() -> Self {
        Status::Failed { reason: "the demo file is damaged or cut short".to_string() }
    }

    pub fn name(&self) -> &'static str {
        match self {
            Status::Queued { .. } => "queued",
            Status::Processing => "processing",
            Status::Processed { .. } => "processed",
            Status::Duplicate { .. } => "duplicate",
            Status::Failed { .. } => "failed",
        }
    }

    pub fn demo_id(&self) -> Option<i64> {
        match self {
            Status::Processed { demo_id } | Status::Duplicate { demo_id } => Some(*demo_id),
            _ => None,
        }
    }

    fn error(&self) -> Option<&str> {
        match self {
            Status::Queued { last_error: error } | Status::Failed { reason: error } => Some(error),
            _ => None,
        }
    }
}

/// Identifies a demo whatever its name or the archive it came in.
pub fn fingerprint(demo_bytes: &[u8]) -> String {
    Sha256::digest(demo_bytes).iter().map(|byte| format!("{byte:02x}")).collect()
}

/// The demo a file led to is kept when that file is parsed again and fails.
pub async fn set_status(pool: &PgPool, upload: &UploadMessage, status: Status) -> Result<(), BoxError> {
    sqlx::query(
        "UPDATE demo_uploads SET status = $3, error = $4, demo_id = coalesce($5, demo_id)
         WHERE s3_bucket = $1 AND s3_key = $2",
    )
    .bind(&upload.bucket)
    .bind(&upload.key)
    .bind(status.name())
    .bind(status.error())
    .bind(status.demo_id())
    .execute(pool)
    .await?;
    Ok(())
}

/// Gives a demo its original file back when that one was removed to make room.
/// The demo is then processed again from the new file.
pub async fn restore_file(pool: &PgPool, upload: &UploadMessage, fingerprint: &str) -> Result<(), BoxError> {
    sqlx::query(
        "UPDATE demos SET s3_bucket = $2, s3_key = $3, file_added_at = now(), file_deleted_at = NULL
         WHERE fingerprint = $1 AND file_deleted_at IS NOT NULL",
    )
    .bind(fingerprint)
    .bind(&upload.bucket)
    .bind(&upload.key)
    .execute(pool)
    .await?;
    Ok(())
}

/// Another file already stored with the same content.
pub async fn find_duplicate(pool: &PgPool, upload: &UploadMessage, fingerprint: &str) -> Result<Option<i64>, BoxError> {
    let demo_id = sqlx::query_scalar(
        "SELECT id FROM demos WHERE fingerprint = $1 AND (s3_bucket, s3_key) <> ($2, $3)",
    )
    .bind(fingerprint)
    .bind(&upload.bucket)
    .bind(&upload.key)
    .fetch_optional(pool)
    .await?;
    Ok(demo_id)
}

/// Lets the team the file was sent for see the demo.
pub async fn share<'c>(db: impl PgExecutor<'c>, bucket: &str, key: &str, demo_id: i64) -> Result<(), BoxError> {
    sqlx::query(
        "INSERT INTO demo_access (demo_id, team_id)
         SELECT $3, team_id FROM demo_uploads WHERE s3_bucket = $1 AND s3_key = $2 AND team_id IS NOT NULL
         ON CONFLICT DO NOTHING",
    )
    .bind(bucket)
    .bind(key)
    .bind(demo_id)
    .execute(db)
    .await?;
    Ok(())
}

/// Whether a stored demo still relies on this file.
pub async fn is_demo_file(pool: &PgPool, upload: &UploadMessage) -> Result<bool, BoxError> {
    let used = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM demos WHERE s3_bucket = $1 AND s3_key = $2)")
        .bind(&upload.bucket)
        .bind(&upload.key)
        .fetch_one(pool)
        .await?;
    Ok(used)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fingerprint_is_the_sha256_of_the_content() {
        assert_eq!(fingerprint(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_ne!(fingerprint(b"abc"), fingerprint(b"abd"));
    }

    #[test]
    fn only_finished_uploads_point_to_a_demo() {
        assert_eq!(Status::Processed { demo_id: 4 }.demo_id(), Some(4));
        assert_eq!(Status::Duplicate { demo_id: 4 }.demo_id(), Some(4));
        assert_eq!(Status::damaged().demo_id(), None);
        assert!(Status::damaged().error().is_some());
        assert_eq!(Status::Processing.error(), None);
    }
}
