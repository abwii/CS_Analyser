package config

import "testing"

const validJWTSecret = "12345678901234567890123456789012" // 32 chars, the minimum Load() enforces

func setRequiredEnv(t *testing.T) {
	t.Helper()
	t.Setenv("AWS_REGION", "eu-west-1")
	t.Setenv("S3_BUCKET", "cs-analyser-demos")
	t.Setenv("SQS_QUEUE_URL", "https://sqs.example.com/queue")
	t.Setenv("JWT_SECRET", validJWTSecret)
	t.Setenv("ALLOWED_ORIGINS", "https://app.example.com")
	t.Setenv("DATABASE_URL", "postgres://localhost/cs_analyser")
	t.Setenv("REDIS_URL", "redis://localhost:6379")
}

func TestLoadSucceedsWithAllRequiredEnvSet(t *testing.T) {
	setRequiredEnv(t)

	cfg, err := Load()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.Region != "eu-west-1" {
		t.Fatalf("unexpected region: %s", cfg.Region)
	}
	if cfg.Port != "8080" {
		t.Fatalf("expected default port 8080, got %s", cfg.Port)
	}
	if cfg.PublicBaseURL != "http://localhost:8080" {
		t.Fatalf("expected default public base url, got %s", cfg.PublicBaseURL)
	}
}

func TestLoadFailsWhenARequiredVarIsMissing(t *testing.T) {
	cases := []string{
		"AWS_REGION",
		"S3_BUCKET",
		"SQS_QUEUE_URL",
		"JWT_SECRET",
		"ALLOWED_ORIGINS",
		"DATABASE_URL",
		"REDIS_URL",
	}

	for _, missing := range cases {
		t.Run(missing, func(t *testing.T) {
			setRequiredEnv(t)
			t.Setenv(missing, "")

			if _, err := Load(); err == nil {
				t.Fatalf("expected an error when %s is missing", missing)
			}
		})
	}
}

func TestLoadRejectsAShortJWTSecret(t *testing.T) {
	setRequiredEnv(t)
	t.Setenv("JWT_SECRET", "too-short")

	if _, err := Load(); err == nil {
		t.Fatal("expected an error for a JWT secret under 32 characters")
	}
}

func TestParseOriginList(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want []string
	}{
		{"empty", "", nil},
		{"single", "https://app.example.com", []string{"https://app.example.com"}},
		{
			"multiple with whitespace",
			" https://app.example.com , https://admin.example.com ",
			[]string{"https://app.example.com", "https://admin.example.com"},
		},
		{"skips empty entries from stray commas", "https://app.example.com,,", []string{"https://app.example.com"}},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := parseOriginList(c.raw)
			if len(got) != len(c.want) {
				t.Fatalf("got %v, want %v", got, c.want)
			}
			for i := range got {
				if got[i] != c.want[i] {
					t.Fatalf("got %v, want %v", got, c.want)
				}
			}
		})
	}
}

func TestGetEnv(t *testing.T) {
	t.Setenv("CONFIG_TEST_VAR", "set-value")
	if got := getEnv("CONFIG_TEST_VAR", "fallback"); got != "set-value" {
		t.Fatalf("expected set-value, got %s", got)
	}

	t.Setenv("CONFIG_TEST_UNSET_VAR", "")
	if got := getEnv("CONFIG_TEST_UNSET_VAR", "fallback"); got != "fallback" {
		t.Fatalf("expected fallback, got %s", got)
	}
}

func TestMapImagesURL(t *testing.T) {
	setRequiredEnv(t)
	load := func() string {
		t.Helper()
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		return cfg.MapImagesURL
	}

	if got := load(); got != defaultMapImagesURL {
		t.Errorf("unexpected default: %q", got)
	}
	t.Setenv("MAP_IMAGES_URL", "https://images.example.com/")
	if got := load(); got != "https://images.example.com" {
		t.Errorf("unexpected address: %q", got)
	}
	t.Setenv("MAP_IMAGES_URL", "")
	if got := load(); got != "" {
		t.Errorf("expected an empty value to turn the import off, got %q", got)
	}
}
