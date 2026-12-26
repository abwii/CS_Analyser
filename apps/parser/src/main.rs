use aws_config::BehaviorVersion;
use aws_sdk_s3::Client as S3Client;
use aws_sdk_sqs::Client as SqsClient;
use parser::config::Config;
use parser::error::BoxError;
use parser::{cache, db, demo, queue, spatial, stats, storage, validation};
use redis::Client as RedisClient;
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;

const TICK_RATE: f64 = 64.0;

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

async fn process(
    s3_client: &S3Client,
    pool: &PgPool,
    redis_client: &RedisClient,
    upload: &queue::UploadMessage,
) -> Result<(), BoxError> {
    let raw_bytes = storage::download(s3_client, &upload.bucket, &upload.key).await?;
    let demo_bytes = validation::extract_demo_bytes(raw_bytes)?;
    let data = demo::extract(&demo_bytes)?;

    let demo_id = db::insert_demo(pool, &upload.bucket, &upload.key, &data).await?;

    let player_stats = stats::compute_player_stats(&data.match_events);
    db::insert_player_stats(pool, demo_id, &player_stats).await?;

    if let Err(err) =
        cache::invalidate_player_profiles(redis_client, player_stats.iter().map(|s| s.player_id)).await
    {
        eprintln!("failed to invalidate player profile cache: {err}");
    }

    let mut sampled_positions = spatial::positions_at_interval(
        &data.positions,
        spatial::Team::Defense,
        spatial::POSITION_SAMPLE_INTERVAL_SECONDS,
        TICK_RATE,
    );
    sampled_positions.extend(spatial::positions_at_interval(
        &data.positions,
        spatial::Team::Attack,
        spatial::POSITION_SAMPLE_INTERVAL_SECONDS,
        TICK_RATE,
    ));

    db::insert_positions(pool, demo_id, &sampled_positions).await?;

    let event = cache::DemoProcessedEvent {
        demo_id: demo_id.to_string(),
        bucket: upload.bucket.clone(),
        key: upload.key.clone(),
        map_name: data.map_name.clone(),
        player_count: player_stats.len(),
    };
    if let Err(err) = cache::publish_demo_processed(redis_client, &event).await {
        eprintln!("failed to publish demo-processed event: {err}");
    }

    println!(
        "processed {}/{}: {} players, {} position samples",
        upload.bucket,
        upload.key,
        player_stats.len(),
        sampled_positions.len(),
    );

    Ok(())
}
