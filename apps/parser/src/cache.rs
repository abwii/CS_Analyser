use redis::AsyncCommands;

/// Mirrors the key format used by the Go API (`apps/api/internal/players/handler.go`).
pub fn player_profile_key(steamid: u64) -> String {
    format!("player-profile:{steamid}")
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn player_profile_key_matches_api_format() {
        assert_eq!(player_profile_key(76561198000000000), "player-profile:76561198000000000");
    }
}
