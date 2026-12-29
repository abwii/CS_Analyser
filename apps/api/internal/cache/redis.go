package cache

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
)

func Connect(redisURL string) (*redis.Client, error) {
	opts, err := redis.ParseURL(redisURL)
	if err != nil {
		return nil, err
	}
	return redis.NewClient(opts), nil
}

func GetJSON[T any](ctx context.Context, client *redis.Client, key string) (T, bool, error) {
	var value T

	raw, err := client.Get(ctx, key).Bytes()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return value, false, nil
		}
		return value, false, err
	}

	if err := json.Unmarshal(raw, &value); err != nil {
		return value, false, err
	}

	return value, true, nil
}

func SetJSON(ctx context.Context, client *redis.Client, key string, value interface{}, ttl time.Duration) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return client.Set(ctx, key, raw, ttl).Err()
}

// ForgetPlayer drops every page about a player. The keys are a name, then the
// SteamID, then what else the page depends on.
func ForgetPlayer(ctx context.Context, client *redis.Client, steamID int64) error {
	keys := client.Scan(ctx, 0, fmt.Sprintf("*:%d*", steamID), 1000).Iterator()
	for key := range keys.Vals(ctx) {
		if err := client.Del(ctx, key).Err(); err != nil {
			return err
		}
	}
	return keys.Err()
}
