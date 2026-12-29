use aws_config::BehaviorVersion;
use aws_sdk_s3::Client as S3Client;
use aws_sdk_sqs::Client as SqsClient;
use parser::config::Config;
use parser::error::BoxError;
use parser::uploads::{self, Status};
use parser::{cache, db, demo, queue, stats, storage, validation};
use redis::Client as RedisClient;
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use std::time::Duration;

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let cfg = Config::load()?;

    let aws_cfg = aws_config::defaults(BehaviorVersion::latest())
        .region(aws_config::Region::new(cfg.aws_region.clone()))
        .load()
        .await;

    let s3_config = aws_sdk_s3::config::Builder::from(&aws_cfg)
        .force_path_style(cfg.s3_force_path_style)
        .build();
    let s3_client = S3Client::from_conf(s3_config);
    let sqs_client = SqsClient::new(&aws_cfg);

    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&cfg.database_url)
        .await?;

    let redis_client = cache::connect(&cfg.redis_url).await?;

    tokio::spawn(say_running(pool.clone()));

    loop {
        let messages = queue::poll(&sqs_client, &cfg.sqs_queue_url).await?;
        for message in messages {
            if let Err(err) = process(&s3_client, &pool, &redis_client, &message.upload).await {
                eprintln!("failed to process {}/{}: {err}", message.upload.bucket, message.upload.key);
                continue;
            }
            if let Err(err) = queue::delete(&sqs_client, &cfg.sqs_queue_url, &message.receipt_handle).await {
                eprintln!("failed to delete message: {err}");
            }
        }
    }
}

/// Tells every minute that the worker runs. The API sends an alert when it no
/// longer does.
async fn say_running(pool: PgPool) {
    let mut every_minute = tokio::time::interval(Duration::from_secs(60));
    loop {
        every_minute.tick().await;
        if let Err(err) = db::say_running(&pool).await {
            eprintln!("failed to say that the worker runs: {err}");
        }
    }
}

/// Handles one uploaded file. An error means that it may work later, so the
/// message stays in the queue; a file that can never work is marked as failed.
async fn process(
    s3_client: &S3Client,
    pool: &PgPool,
    redis_client: &RedisClient,
    upload: &queue::UploadMessage,
) -> Result<(), BoxError> {
    uploads::set_status(pool, upload, Status::Processing).await?;
    let result = parse_and_save(s3_client, pool, redis_client, upload).await;
    let outcome = match result {
        Ok(outcome) => outcome,
        Err(err) => {
            uploads::set_status(pool, upload, Status::Queued { last_error: err.to_string() }).await?;
            return Err(err);
        }
    };

    let event = cache::DemoProcessedEvent {
        status: outcome.status.name(),
        demo_id: outcome.status.demo_id().map(|id| id.to_string()),
        bucket: upload.bucket.clone(),
        key: upload.key.clone(),
        map_name: outcome.map_name,
        player_count: outcome.player_count,
    };
    println!("{}/{}: {:?}", upload.bucket, upload.key, outcome.status);
    let useless = matches!(outcome.status, Status::Duplicate { .. } | Status::Failed { .. });
    if useless && !uploads::is_demo_file(pool, upload).await? {
        storage::delete(s3_client, &upload.bucket, &upload.key).await?;
    }
    uploads::set_status(pool, upload, outcome.status).await?;
    if let Err(err) = cache::publish_demo_processed(redis_client, &event).await {
        eprintln!("failed to publish demo-processed event: {err}");
    }
    Ok(())
}

struct Outcome {
    status: Status,
    map_name: Option<String>,
    player_count: usize,
}

impl From<Status> for Outcome {
    fn from(status: Status) -> Self {
        Outcome { status, map_name: None, player_count: 0 }
    }
}

struct ParsedDemo {
    fingerprint: String,
    data: demo::DemoData,
}

async fn parse_and_save(
    s3_client: &S3Client,
    pool: &PgPool,
    redis_client: &RedisClient,
    upload: &queue::UploadMessage,
) -> Result<Outcome, BoxError> {
    let raw_bytes = storage::download(s3_client, &upload.bucket, &upload.key).await?;

    // The parser panics on some damaged files, which a task turns into an error.
    let unpacked = tokio::task::spawn_blocking(move || {
        let bytes = validation::extract_demo_bytes(raw_bytes).map_err(|err| err.to_string())?;
        Ok::<_, String>((uploads::fingerprint(&bytes), bytes))
    })
    .await;
    let (fingerprint, demo_bytes) = match unpacked {
        Ok(Ok(unpacked)) => unpacked,
        Ok(Err(reason)) => return Ok(Status::Failed { reason }.into()),
        Err(_) => return Ok(Status::damaged().into()),
    };

    uploads::restore_file(pool, upload, &fingerprint).await?;
    if let Some(demo_id) = uploads::find_duplicate(pool, upload, &fingerprint).await? {
        uploads::share(pool, &upload.bucket, &upload.key, demo_id).await?;
        return Ok(Status::Duplicate { demo_id }.into());
    }

    let parsed = tokio::task::spawn_blocking(move || {
        let data = demo::extract(&demo_bytes).map_err(|err| err.to_string())?;
        Ok::<_, String>(ParsedDemo { fingerprint, data })
    })
    .await;
    let ParsedDemo { fingerprint, mut data } = match parsed {
        Ok(Ok(parsed)) => parsed,
        Ok(Err(reason)) => return Ok(Status::Failed { reason }.into()),
        Err(_) => return Ok(Status::damaged().into()),
    };
    // Player names are read at the end of the file: none means the end is missing.
    if data.players.is_empty() {
        return Ok(Status::damaged().into());
    }
    if data.rounds.is_empty() {
        return Ok(Status::Failed { reason: "the demo has no completed round".to_string() }.into());
    }

    let player_stats = stats::compute_player_stats(&data.match_events);
    let erased = db::erased_players(pool, &data.players).await?;
    if !erased.is_empty() {
        data.replay.replace_players(&erased)?;
    }
    // Named after its content, so that the file in use is never overwritten.
    let replay_key = format!("replays/{}", uploads::fingerprint(&data.replay.bytes));
    storage::upload(s3_client, &upload.bucket, &replay_key, data.replay.bytes.clone()).await?;
    let demo = db::DemoFile { bucket: &upload.bucket, key: &upload.key, fingerprint: &fingerprint, replay_key: &replay_key };
    let saved = db::save_demo(pool, &demo, &data, &player_stats).await?;
    if let Some(key) = saved.previous_replay_key.filter(|previous| *previous != replay_key) {
        if let Err(err) = storage::delete(s3_client, &upload.bucket, &key).await {
            eprintln!("failed to delete previous replay {key}: {err}");
        }
    }

    if let Err(err) =
        cache::invalidate_player_profiles(redis_client, player_stats.iter().map(|s| s.player_id)).await
    {
        eprintln!("failed to invalidate player profile cache: {err}");
    }

    Ok(Outcome { status: Status::Processed { demo_id: saved.demo_id }, map_name: data.map_name, player_count: player_stats.len() })
}
