use crate::error::BoxError;
use redis::AsyncCommands;
use serde::Serialize;

/// Pub/Sub channel the API subscribes to for its /demos/events SSE stream.
pub const DEMO_PROCESSED_CHANNEL: &str = "demo-processed";

/// Mirrors the key format used by the Go API (`apps/api/internal/players/handler.go`).
pub fn player_profile_key(steamid: u64) -> String {
    format!("player-profile:{steamid}")
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoProcessedEvent {
    /// Final state of the upload, as stored in `demo_uploads`.
    pub status: &'static str,
    pub demo_id: Option<String>,
    pub bucket: String,
    pub key: String,
    pub map_name: Option<String>,
    pub player_count: usize,
}

pub async fn connect(redis_url: &str) -> Result<redis::Client, redis::RedisError> {
    redis::Client::open(redis_url)
}

/// Invalidates the cached player profile for every steamid so the next read
/// through the API recomputes it from the freshly inserted `player_stats` row.
pub async fn invalidate_player_profiles(
    client: &redis::Client,
    steamids: impl IntoIterator<Item = u64>,
) -> Result<(), redis::RedisError> {
    let mut conn = client.get_multiplexed_async_connection().await?;
    let keys: Vec<String> = steamids.into_iter().map(player_profile_key).collect();
    if keys.is_empty() {
        return Ok(());
    }
    conn.del::<_, ()>(keys).await
}

/// Publishes a demo-processed notification so the API's SSE endpoint can
/// push it to connected frontends in real time, instead of them having to
/// poll /demos on a fixed interval.
pub async fn publish_demo_processed(client: &redis::Client, event: &DemoProcessedEvent) -> Result<(), BoxError> {
    let mut conn = client.get_multiplexed_async_connection().await?;
    let payload = serde_json::to_string(event)?;
    conn.publish::<_, _, ()>(DEMO_PROCESSED_CHANNEL, payload).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn player_profile_key_matches_api_format() {
        assert_eq!(player_profile_key(76561198000000000), "player-profile:76561198000000000");
    }

    #[test]
    fn demo_processed_event_serializes_as_camel_case() {
        let event = DemoProcessedEvent {
            status: "processed",
            demo_id: Some("42".to_string()),
            bucket: "cs-analyser-demos".to_string(),
            key: "uploads/match.dem".to_string(),
            map_name: Some("de_mirage".to_string()),
            player_count: 10,
        };

        let json = serde_json::to_string(&event).unwrap();

        assert_eq!(
            json,
            r#"{"status":"processed","demoId":"42","bucket":"cs-analyser-demos","key":"uploads/match.dem","mapName":"de_mirage","playerCount":10}"#
        );
    }
}
