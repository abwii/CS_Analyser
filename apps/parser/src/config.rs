use std::env;

pub struct Config {
    pub aws_region: String,
    pub sqs_queue_url: String,
    pub database_url: String,
    pub redis_url: String,
    pub s3_force_path_style: bool,
}

impl Config {
    pub fn load() -> Result<Self, String> {
        dotenvy::dotenv().ok();
        Ok(Self {
            aws_region: require_env("AWS_REGION")?,
            sqs_queue_url: require_env("SQS_QUEUE_URL")?,
            database_url: require_env("DATABASE_URL")?,
            redis_url: require_env("REDIS_URL")?,
            s3_force_path_style: parse_force_path_style(env::var("S3_FORCE_PATH_STYLE").ok()),
        })
    }
}

fn require_env(key: &str) -> Result<String, String> {
    env::var(key).map_err(|_| format!("{key} is required"))
}

fn parse_force_path_style(value: Option<String>) -> bool {
    value.as_deref() == Some("true")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_force_path_style_is_true_only_for_the_literal_string_true() {
        assert!(parse_force_path_style(Some("true".to_string())));
        assert!(!parse_force_path_style(Some("false".to_string())));
        assert!(!parse_force_path_style(Some("TRUE".to_string())));
        assert!(!parse_force_path_style(Some("1".to_string())));
        assert!(!parse_force_path_style(None));
    }
}
