package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

type Config struct {
	Port             string
	Region           string
	Bucket           string
	QueueURL         string
	JWTSecret        []byte
	AllowedOrigins   []string
	DatabaseURL      string
	RedisURL         string
	S3ForcePathStyle bool
	FaceitAPIKey     string
	PublicBaseURL    string
	WebBaseURL       string
	SteamAPIKey      string
	TrustProxy       bool
	AdminEmail       string
	AdminPassword    string
	OpenTeamCreation bool
	// MapImagesURL is where the radar images of the game are read. Nothing is
	// imported when it is empty.
	MapImagesURL string
	// DemoRetentionDays is how long original demo files are kept, 0 for ever.
	DemoRetentionDays int
	// AlertWebhookURL is the Discord channel told when demos are no longer
	// processed. Alerts are only in the logs when it is empty.
	AlertWebhookURL string
}

const defaultMapImagesURL = "https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main"

func Load() (Config, error) {
	_ = godotenv.Load()

	cfg := Config{
		Port:             getEnv("PORT", "8080"),
		Region:           os.Getenv("AWS_REGION"),
		Bucket:           os.Getenv("S3_BUCKET"),
		QueueURL:         os.Getenv("SQS_QUEUE_URL"),
		JWTSecret:        []byte(os.Getenv("JWT_SECRET")),
		AllowedOrigins:   parseOriginList(os.Getenv("ALLOWED_ORIGINS")),
		DatabaseURL:      os.Getenv("DATABASE_URL"),
		RedisURL:         os.Getenv("REDIS_URL"),
		S3ForcePathStyle: os.Getenv("S3_FORCE_PATH_STYLE") == "true",
		FaceitAPIKey:     os.Getenv("FACEIT_API_KEY"),
		PublicBaseURL:    getEnv("PUBLIC_BASE_URL", "http://localhost:8080"),
		WebBaseURL:       getEnv("WEB_BASE_URL", "http://localhost:5173"),
		SteamAPIKey:      os.Getenv("STEAM_API_KEY"),
		TrustProxy:       os.Getenv("TRUST_PROXY") == "true",
		AdminEmail:       os.Getenv("ADMIN_EMAIL"),
		AdminPassword:    os.Getenv("ADMIN_PASSWORD"),
		OpenTeamCreation: os.Getenv("OPEN_TEAM_CREATION") == "true",
		MapImagesURL:     defaultMapImagesURL,
		AlertWebhookURL:  os.Getenv("ALERT_WEBHOOK_URL"),
	}
	if url, set := os.LookupEnv("MAP_IMAGES_URL"); set {
		cfg.MapImagesURL = strings.TrimSuffix(url, "/")
	}

	if days := os.Getenv("DEMO_RETENTION_DAYS"); days != "" {
		var err error
		if cfg.DemoRetentionDays, err = strconv.Atoi(days); err != nil || cfg.DemoRetentionDays < 0 {
			return Config{}, fmt.Errorf("DEMO_RETENTION_DAYS must be a number of days, or 0 to keep the files")
		}
	}

	if cfg.Region == "" {
		return Config{}, fmt.Errorf("AWS_REGION is required")
	}
	if cfg.Bucket == "" {
		return Config{}, fmt.Errorf("S3_BUCKET is required")
	}
	if cfg.QueueURL == "" {
		return Config{}, fmt.Errorf("SQS_QUEUE_URL is required")
	}
	if len(cfg.JWTSecret) < 32 {
		return Config{}, fmt.Errorf("JWT_SECRET is required and must be at least 32 characters")
	}
	if len(cfg.AllowedOrigins) == 0 {
		return Config{}, fmt.Errorf("ALLOWED_ORIGINS is required")
	}
	if cfg.DatabaseURL == "" {
		return Config{}, fmt.Errorf("DATABASE_URL is required")
	}
	if cfg.RedisURL == "" {
		return Config{}, fmt.Errorf("REDIS_URL is required")
	}

	return cfg, nil
}

func parseOriginList(raw string) []string {
	if raw == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	origins := make([]string, 0, len(parts))
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed != "" {
			origins = append(origins, trimmed)
		}
	}
	return origins
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
